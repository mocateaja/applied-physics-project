"""Persistent JSON storage and validation for custom Fluid Transfer Study Case templates."""

from __future__ import annotations

import json
import re
import threading
import uuid
from pathlib import Path
from typing import Any, Dict, List

from backend.config import FluidTransferConfig


PROJECT_ROOT = Path(__file__).resolve().parent.parent
STUDY_CASES_FILE = PROJECT_ROOT / "fluid_study_cases.json"
_file_lock = threading.Lock()


def _validate_params(raw_params: Dict[str, Any]) -> Dict[str, Any]:
    merged = FluidTransferConfig().model_dump()
    for key, val in raw_params.items():
        if key in merged and key != "time_scale":
            merged[key] = val
    validated = FluidTransferConfig(**merged).model_dump()
    validated.pop("time_scale", None)
    return validated


def _default_study_cases() -> List[Dict[str, Any]]:
    return [
        {
            "id": "case-crude-baseline",
            "name": "Crude Oil 32 cSt (Operasi Normal)",
            "description": "Transfer standar rho = 870 kg/m^3, beta = 0.60, kecepatan pipa ~ 2.4 m/s, bebas kavitasi.",
            "params": _validate_params({"rho": 870.0, "nu_cst": 32.0, "beta": 0.60, "pump_speed_pct": 65.0, "valve_open_pct": 85.0}),
        },
        {
            "id": "case-air-bersih-20c",
            "name": "Air Bersih 20°C (Acuan Modul Part 2)",
            "description": "Fluida acuan modul rho = 998 kg/m^3, viskositas 1.004 cSt, p_uap = 2.34 kPa.",
            "params": _validate_params({"rho": 998.0, "nu_cst": 1.004, "p_vap_kpa": 2.34, "beta": 0.60, "pump_speed_pct": 65.0}),
        },
        {
            "id": "case-stress-venturi",
            "name": "Stress Test Kavitasi Venturi (beta = 0.38)",
            "description": "Uji batas ekstrem: penyempitan leher beta = 0.38 dan pompa 105% hingga p_leher_abs <= p_uap.",
            "params": _validate_params({"beta": 0.38, "pump_speed_pct": 105.0, "valve_open_pct": 100.0, "p_vap_kpa": 18.0}),
        },
    ]


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug[:36] or "fluid-case"


def _read_all_unlocked() -> List[Dict[str, Any]]:
    if not STUDY_CASES_FILE.exists():
        defaults = _default_study_cases()
        _write_all_unlocked(defaults)
        return defaults
    try:
        data = json.loads(STUDY_CASES_FILE.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return data
    except (json.JSONDecodeError, OSError):
        pass
    defaults = _default_study_cases()
    _write_all_unlocked(defaults)
    return defaults


def _write_all_unlocked(cases: List[Dict[str, Any]]) -> None:
    STUDY_CASES_FILE.write_text(
        json.dumps(cases, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )


def list_study_cases() -> List[Dict[str, Any]]:
    with _file_lock:
        return _read_all_unlocked()


def get_study_case(case_id: str) -> Dict[str, Any]:
    with _file_lock:
        for item in _read_all_unlocked():
            if item.get("id") == case_id:
                return item
    raise ValueError(f"Study case '{case_id}' tidak ditemukan.")


def save_study_case(
    name: str,
    params: Dict[str, Any],
    description: str = "",
    case_id: str | None = None,
) -> Dict[str, Any]:
    clean_name = name.strip()
    if not clean_name:
        raise ValueError("Nama study case wajib diisi.")

    validated_params = _validate_params(params)

    with _file_lock:
        cases = _read_all_unlocked()
        if case_id:
            for idx, existing in enumerate(cases):
                if existing.get("id") == case_id:
                    updated = {
                        "id": case_id,
                        "name": clean_name,
                        "description": description.strip(),
                        "params": validated_params,
                    }
                    cases[idx] = updated
                    _write_all_unlocked(cases)
                    return updated

        new_id = f"{_slugify(clean_name)}-{uuid.uuid4().hex[:6]}"
        created = {
            "id": new_id,
            "name": clean_name,
            "description": description.strip(),
            "params": validated_params,
        }
        cases.append(created)
        _write_all_unlocked(cases)
        return created


def delete_study_case(case_id: str) -> bool:
    with _file_lock:
        cases = _read_all_unlocked()
        filtered = [c for c in cases if c.get("id") != case_id]
        if len(filtered) == len(cases):
            return False
        _write_all_unlocked(filtered)
        return True