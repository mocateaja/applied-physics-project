"""FastAPI 60 Hz WebSocket streaming server for the Fluid Mechanics Transfer Simulator."""

from __future__ import annotations

import asyncio
import csv
import io
import json
import threading
import time
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Deque, Dict, Tuple

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError

from backend.config import FluidTransferConfig, PRESETS, get_preset_config
from backend.physics_engine import CoreFluidTransferEngine
from backend.study_cases import (
    delete_study_case,
    get_study_case,
    list_study_cases,
    save_study_case,
)


PROJECT_ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = PROJECT_ROOT / "frontend"
TARGET_FPS = 60.0
FRAME_DT = 1.0 / TARGET_FPS
MAX_HISTORY_FRAMES = 10800
SEND_TIMEOUT_SEC = 0.50


class StudyCaseRequest(BaseModel):
    id: str | None = Field(default=None)
    name: str = Field(..., min_length=1, max_length=64)
    description: str = Field(default="", max_length=180)
    params: Dict[str, Any] = Field(default_factory=dict)


def _dump_compact(payload: Dict[str, Any]) -> str:
    return json.dumps(payload, separators=(",", ":"))


class SimulationManager:
    def __init__(self) -> None:
        self.config = get_preset_config("normal")
        self.engine = CoreFluidTransferEngine(self.config, preset="normal")
        self.playing: bool = True
        self.active_study_case_id: str | None = None
        self.client_queues: Dict[WebSocket, asyncio.Queue[Tuple[str, bool]]] = {}
        self.history: Deque[Dict[str, Any]] = deque(maxlen=MAX_HISTORY_FRAMES)
        self._engine_lock = threading.Lock()
        self._config_dirty: bool = True
        self._loop_task: asyncio.Task[None] | None = None
        self._running: bool = False

    def record_history(self, frame: Dict[str, Any]) -> None:
        tel = frame["telemetry"]
        self.history.append(
            {
                "t": frame["t"],
                "phase": frame["phase"],
                "Q_m3h": tel["Q_m3h"],
                "m_dot_kgs": tel["m_dot"],
                "v_pipe_ms": tel["v_pipe"],
                "v_throat_ms": tel["v_throat"],
                "Re": tel["Re"],
                "p_pump_barg": tel["p_pump_barg"],
                "H_pump_m": tel["H_pump"],
                "p_pt101_barg": tel["p_pt101_barg"],
                "p_pt102_barg": tel["p_pt102_barg"],
                "p_pt102_bara": tel["p_pt102_bara"],
                "dp_venturi_kpa": tel["dp_venturi_kpa"],
                "p_throat_abs_kpa": tel["p_throat_abs_kpa"],
                "hL_total_m": tel["hL_total"],
                "P_hydraulic_kw": tel["P_hydraulic_kw"],
                "tank1_pct": tel["tank1_pct"],
                "tanker_pct": tel["tanker_pct"],
                "venturi_cavitation_risk": tel["venturi_cavitation_risk"],
                "arm_cavitation_risk": tel["arm_cavitation_risk"],
                "preset": frame["preset"],
            }
        )

    def _step_and_snapshot(self, include_config: bool) -> Dict[str, Any]:
        with self._engine_lock:
            self.engine.step_frame(FRAME_DT)
            payload = self.engine.get_frame_payload(include_config=include_config)
            active_sc = self.active_study_case_id
        payload["playing"] = self.playing
        payload["active_study_case_id"] = active_sc
        return payload

    def current_snapshot(self, include_config: bool = False) -> Dict[str, Any]:
        with self._engine_lock:
            payload = self.engine.get_frame_payload(include_config=include_config)
            active_sc = self.active_study_case_id
        payload["playing"] = self.playing
        payload["active_study_case_id"] = active_sc
        return payload

    def apply_params(self, updates: Dict[str, Any]) -> Dict[str, Any]:
        with self._engine_lock:
            merged = self.config.model_dump()
            merged.update(updates)
            new_cfg = FluidTransferConfig(**merged)
            self.config = new_cfg
            self.active_study_case_id = None
            self.engine.update_config(new_cfg, preset_name="custom")
            self._config_dirty = True
            return new_cfg.model_dump()

    def set_preset(self, preset_name: str, reset: bool = False) -> Dict[str, Any]:
        with self._engine_lock:
            new_cfg = get_preset_config(preset_name, base=self.config)
            self.config = new_cfg
            self.active_study_case_id = None
            if reset:
                self.engine = CoreFluidTransferEngine(new_cfg, preset=preset_name)
                self.history.clear()
            else:
                self.engine.update_config(new_cfg, preset_name=preset_name)
            self._config_dirty = True
            return new_cfg.model_dump()

    def load_study_case(
        self,
        case_id: str,
        reset: bool = True,
        auto_play: bool = True,
    ) -> Dict[str, Any]:
        case = get_study_case(case_id)
        with self._engine_lock:
            merged = FluidTransferConfig().model_dump()
            merged.update(case["params"])
            merged["time_scale"] = self.config.time_scale
            new_cfg = FluidTransferConfig(**merged)
            self.config = new_cfg
            self.active_study_case_id = case["id"]
            label = f"Case: {case['name']}"
            if reset:
                self.engine = CoreFluidTransferEngine(new_cfg, preset=label)
                self.history.clear()
            else:
                self.engine.update_config(new_cfg, preset_name=label)
            if auto_play:
                self.playing = True
            self._config_dirty = True
        return case

    def handle_playback(self, action: str, time_scale: float | None = None) -> None:
        with self._engine_lock:
            if time_scale is not None:
                merged = self.config.model_dump()
                merged["time_scale"] = time_scale
                self.config = FluidTransferConfig(**merged)
                self.engine.update_config(self.config, preset_name=self.engine.preset)
                self._config_dirty = True

            if action == "play":
                self.playing = True
            elif action == "pause":
                self.playing = False
            elif action == "reset":
                self.engine.reset()
                self.history.clear()
                self._config_dirty = True

    def enqueue_client(self, ws: WebSocket, raw: str, has_config: bool) -> None:
        q = self.client_queues.get(ws)
        if q is None:
            return
        if q.full():
            try:
                old_raw, old_cfg = q.get_nowait()
                if old_cfg and not has_config:
                    q.put_nowait((old_raw, True))
                    return
            except asyncio.QueueEmpty:
                pass
        try:
            q.put_nowait((raw, has_config))
        except asyncio.QueueFull:
            pass

    def broadcast_nowait(self, message: Dict[str, Any], has_config: bool = False) -> None:
        if not self.client_queues:
            return
        raw = _dump_compact(message)
        for ws in list(self.client_queues.keys()):
            self.enqueue_client(ws, raw, has_config)

    async def client_writer(
        self,
        ws: WebSocket,
        queue: asyncio.Queue[Tuple[str, bool]],
    ) -> None:
        try:
            while True:
                raw, _ = await queue.get()
                await asyncio.wait_for(ws.send_text(raw), timeout=SEND_TIMEOUT_SEC)
        except (asyncio.CancelledError, WebSocketDisconnect, Exception):
            pass

    async def run_loop(self) -> None:
        self._running = True
        next_tick = time.perf_counter()
        while self._running:
            if self.playing:
                include_cfg = self._config_dirty
                self._config_dirty = False
                frame = self._step_and_snapshot(include_cfg)
                self.record_history(frame)
                self.broadcast_nowait(frame, has_config=include_cfg)
            elif self._config_dirty:
                frame = self.current_snapshot(include_config=True)
                self._config_dirty = False
                self.broadcast_nowait(frame, has_config=True)

            next_tick += FRAME_DT
            sleep_s = next_tick - time.perf_counter()
            if sleep_s > 0.0:
                await asyncio.sleep(sleep_s)
            else:
                next_tick = time.perf_counter()
                await asyncio.sleep(0.001)

    def start(self) -> None:
        if self._loop_task is None or self._loop_task.done():
            self._loop_task = asyncio.create_task(self.run_loop())

    async def stop(self) -> None:
        self._running = False
        if self._loop_task is not None:
            self._loop_task.cancel()
            try:
                await self._loop_task
            except asyncio.CancelledError:
                pass


sim_manager = SimulationManager()


@asynccontextmanager
async def lifespan(_: FastAPI):
    sim_manager.start()
    try:
        yield
    finally:
        await sim_manager.stop()


app = FastAPI(
    title="Skematik Simulasi Mekanika Fluida — Modul Fisika Terapan Part 2",
    version="1.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "model": "1D Bernoulli + Hydrostatic + Venturi ISO 5167-4 (ISA-5.1)",
        "playing": sim_manager.playing,
        "t": round(sim_manager.engine.t, 3),
        "phase": sim_manager.engine.phase,
        "preset": sim_manager.engine.preset,
        "active_study_case_id": sim_manager.active_study_case_id,
        "clients": len(sim_manager.client_queues),
    }


@app.get("/api/config")
async def get_config() -> JSONResponse:
    return JSONResponse(
        {
            "config": sim_manager.config.model_dump(),
            "preset": sim_manager.engine.preset,
            "presets": PRESETS,
        }
    )


@app.get("/api/presets")
async def get_presets() -> JSONResponse:
    return JSONResponse({"presets": PRESETS})


@app.get("/api/study-cases")
async def api_list_study_cases() -> JSONResponse:
    return JSONResponse({"study_cases": list_study_cases()})


@app.post("/api/study-cases")
async def api_save_study_case(req: StudyCaseRequest) -> JSONResponse:
    try:
        saved = save_study_case(
            name=req.name,
            description=req.description,
            params=req.params,
            case_id=req.id,
        )
    except (ValidationError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return JSONResponse({"study_case": saved, "study_cases": list_study_cases()})


@app.delete("/api/study-cases/{case_id}")
async def api_delete_study_case(case_id: str) -> JSONResponse:
    deleted = delete_study_case(case_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Study case tidak ditemukan.")
    if sim_manager.active_study_case_id == case_id:
        sim_manager.active_study_case_id = None
    return JSONResponse({"deleted": case_id, "study_cases": list_study_cases()})


@app.get("/export/csv")
async def export_csv() -> Response:
    output = io.StringIO()
    fieldnames = [
        "t",
        "phase",
        "Q_m3h",
        "m_dot_kgs",
        "v_pipe_ms",
        "v_throat_ms",
        "Re",
        "p_pump_barg",
        "H_pump_m",
        "p_pt101_barg",
        "p_pt102_barg",
        "p_pt102_bara",
        "dp_venturi_kpa",
        "p_throat_abs_kpa",
        "hL_total_m",
        "P_hydraulic_kw",
        "tank1_pct",
        "tanker_pct",
        "venturi_cavitation_risk",
        "arm_cavitation_risk",
        "preset",
    ]
    writer = csv.DictWriter(output, fieldnames=fieldnames)
    writer.writeheader()
    for row in list(sim_manager.history):
        writer.writerow(row)

    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="fluid_transfer_telemetry.csv"'},
    )


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket) -> None:
    await ws.accept()
    queue: asyncio.Queue[Tuple[str, bool]] = asyncio.Queue(maxsize=1)
    sim_manager.client_queues[ws] = queue
    writer_task = asyncio.create_task(sim_manager.client_writer(ws, queue))
    try:
        initial = sim_manager.current_snapshot(include_config=True)
        sim_manager.enqueue_client(ws, _dump_compact(initial), True)

        while True:
            raw_msg = await ws.receive_text()
            try:
                cmd = json.loads(raw_msg)
            except json.JSONDecodeError:
                sim_manager.enqueue_client(
                    ws,
                    _dump_compact({"type": "error", "message": "Invalid JSON payload"}),
                    True,
                )
                continue

            msg_type = cmd.get("type")
            if msg_type == "ack":
                continue

            try:
                if msg_type == "update_params":
                    params = cmd.get("params", {})
                    if isinstance(params, dict):
                        sim_manager.apply_params(params)
                elif msg_type == "playback":
                    action = str(cmd.get("action", "play"))
                    time_scale = cmd.get("time_scale")
                    sim_manager.handle_playback(action, time_scale=time_scale)
                elif msg_type == "set_preset":
                    preset = str(cmd.get("preset", "normal"))
                    reset = bool(cmd.get("reset", False))
                    sim_manager.set_preset(preset, reset=reset)
                elif msg_type == "load_study_case":
                    case_id = str(cmd.get("case_id", ""))
                    reset = bool(cmd.get("reset", True))
                    auto_play = bool(cmd.get("auto_play", True))
                    sim_manager.load_study_case(case_id, reset=reset, auto_play=auto_play)
                elif msg_type == "get_state":
                    pass
                else:
                    sim_manager.enqueue_client(
                        ws,
                        _dump_compact({"type": "error", "message": f"Unknown message type: {msg_type}"}),
                        True,
                    )
                    continue

                snap = sim_manager.current_snapshot(include_config=True)
                sim_manager.broadcast_nowait(snap, has_config=True)
            except (ValidationError, ValueError) as exc:
                sim_manager.enqueue_client(
                    ws,
                    _dump_compact({"type": "error", "message": str(exc)}),
                    True,
                )
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        sim_manager.client_queues.pop(ws, None)
        writer_task.cancel()
        try:
            await writer_task
        except asyncio.CancelledError:
            pass


if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("backend.server:app", host="0.0.0.0", port=8000, reload=False)