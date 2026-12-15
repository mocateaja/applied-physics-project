"""Persistent JSON storage and validation for custom conveyor Study Case templates."""

from __future__ import annotations

import json
import re
import threading
import uuid
from pathlib import Path
from typing import Any, Dict, List

from backend.config import ConveyorConfig


PROJECT_ROOT = Path(__file__).resolve().parent.parent
STUDY_CASES_FILE = PROJECT_ROOT / "study_cases.json"
_file_lock = threading.Lock()


def _validate_params(raw_params: Dict[str, Any]) -> Dict[str, Any]:
    """Merge partial params with ConveyorConfig defaults, validate, and drop playback-only fields."""
    merged = ConveyorConfig().model_dump()
    for key, val in raw_params.items():
        if key in merged and key != "time_scale":
            merged[key] = val
    validated = ConveyorConfig(**merged).model_dump()
    validated.pop("time_scale", None)
    return validated


def _default_study_cases() -> List[Dict[str, Any]]:
    """Initial templates derived from Table 4 sensitivity cases in nasywan.tex."""
    return [
        {
            "id": "case-q300-ringan",
            "name": "Uji Q = 300 t/h (Beban Ringan)",
            "description": "Uji sensitivitas kapasitas rendah nasywan.tex (P_ss ~ 64,1 kW, SF_ss ~ 2,17).",
            "params": _validate_params({"Q": 300.0, "theta_deg": 12.0, "f_idler": 0.022}),
        },
        {
            "id": "case-q900-berat",
            "name": "Uji Q = 900 t/h (Beban Berat)",
            "description": "Uji sensitivitas kapasitas tinggi nasywan.tex (P_ss ~ 168,3 kW, SF_ss ~ 1,32).",
            "params": _validate_params({"Q": 900.0, "theta_deg": 12.0, "f_idler": 0.022}),
        },
        {
            "id": "case-f030-gesekan",
            "name": "Uji Idler Aus (f = 0,030)",
            "description": "Uji hambatan gelinding tinggi nasywan.tex (P_ss ~ 124,1 kW, Q = 600 t/h).",
            "params": _validate_params({"Q": 600.0, "theta_deg": 12.0, "f_idler": 0.030}),
        },
    ]


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug[:36] or "study-case"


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