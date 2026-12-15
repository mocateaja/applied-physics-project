"""Validated configuration schema and engineering presets for the Fluid Transfer Simulator.

Aligned with Modul Fisika Terapan - Part 2 (Mekanika Fluida), ISA-5.1, and ISO 5167-4:
- Hydrostatics: p_gauge = rho * g * h, p_abs = p_gauge + p_atm
- Continuity: Q = A_1 * v_1 = A_2 * v_2
- Venturi Flowmeter (ISO 5167-4): Q = C_d * A_2 * (1 - beta^4)^(-1/2) * sqrt(2 * dp / rho)
- Dual cavitation safety check:
    1. Venturi throat acceleration cavitation: p_throat_abs > p_vap
    2. Marine Loading Arm apex hydrostatic vapor lock: p_apex_abs > p_vap
"""

from __future__ import annotations

from typing import Any, Dict, Literal
from pydantic import BaseModel, Field


PresetName = Literal["normal", "venturi_cavitation", "arm_apex", "heavy_crude", "custom"]


class FluidTransferConfig(BaseModel):
    """Validated physical parameters for Tangki Darat -> Marine Loading Arm -> Tanker Ship."""

    # 1. Fluid Properties (Tabel 1.1 & Catatan Modul Part 2)
    rho: float = Field(870.0, ge=600.0, le=1400.0, description="Fluid density rho (kg/m^3)")
    nu_cst: float = Field(32.0, ge=0.5, le=250.0, description="Kinematic viscosity (cSt)")
    p_vap_kpa: float = Field(12.5, ge=0.5, le=95.0, description="Saturation vapor pressure p_uap (kPa abs)")
    p_atm_kpa: float = Field(101.325, ge=85.0, le=110.0, description="Atmospheric pressure p_atm (kPa)")
    g: float = Field(9.81, ge=1.0, le=20.0, description="Gravitational acceleration g (m/s^2)")

    # 2. Storage Tank & Tanker Hull Geometry (Pers. 1.10 & 1.49)
    D_tank: float = Field(24.0, ge=5.0, le=60.0, description="Onshore storage tank diameter (m)")
    H_tank_max: float = Field(20.0, ge=5.0, le=40.0, description="Storage tank max height (m)")
    h1_init: float = Field(14.5, ge=0.5, le=38.0, description="Initial onshore tank level h1 (m)")
    A_tanker: float = Field(2250.0, ge=200.0, le=10000.0, description="Tanker hull horizontal area (m^2)")
    H_tanker_max: float = Field(20.0, ge=5.0, le=35.0, description="Tanker cargo hold height (m)")
    h2_init: float = Field(8.5, ge=0.0, le=30.0, description="Initial tanker level h2 (m)")

    # 3. Pipeline, Venturi Flowmeter & Marine Loading Arm Geometry (Pers. 1.30 & 1.46)
    D_pipe: float = Field(0.60, ge=0.10, le=1.50, description="Main transfer pipe inner diameter D (m)")
    beta: float = Field(0.60, ge=0.25, le=0.80, description="Venturi throat ratio beta = d/D (-)")
    C_d: float = Field(0.985, ge=0.55, le=0.995, description="Venturi discharge coefficient C_d (-)")
    L_pipe: float = Field(100.0, ge=20.0, le=500.0, description="Total equivalent pipe + arm length L (m)")
    eps_mm: float = Field(0.045, ge=0.001, le=2.0, description="Pipe wall roughness epsilon (mm)")
    z_arm_apex: float = Field(15.0, ge=4.0, le=25.0, description="Loading arm apex elevation z_apex (m)")
    z_tanker_inlet: float = Field(12.0, ge=3.0, le=22.0, description="Tanker manifold inlet elevation z_2 (m)")
    arm_angle_deg: float = Field(72.0, ge=35.0, le=88.0, description="Articulated loading arm angle (deg)")

    # 4. Pump & Control Valve Actuation (Baseline pipe velocity ~ 2.2 - 2.6 m/s)
    pump_speed_pct: float = Field(65.0, ge=0.0, le=110.0, description="Centrifugal pump speed/capacity (%)")
    H_pump_rated: float = Field(85.0, ge=20.0, le=250.0, description="Rated shutoff pump head at 100% (m)")
    Q_pump_rated_m3h: float = Field(3800.0, ge=500.0, le=15000.0, description="Rated pump flow capacity (m^3/h)")
    valve_open_pct: float = Field(85.0, ge=0.0, le=100.0, description="Control valve opening (%)")
    tau_inertial: float = Field(2.4, ge=0.2, le=15.0, description="Fluid column inertial time constant (s)")

    # 5. Playback Controls
    time_scale: float = Field(1.0, ge=0.1, le=4.0, description="Simulation playback speed multiplier (-)")


PRESETS: Dict[str, Dict[str, Any]] = {
    "normal": {
        "label": "Normal Loading (Baseline)",
        "description": "Transfer tunak Crude Oil (32 cSt), pompa 65%, beta = 0.60, v_pipa ~ 2.4 m/s, aman dari kavitasi.",
        "params": {
            "rho": 870.0,
            "nu_cst": 32.0,
            "p_vap_kpa": 12.5,
            "beta": 0.60,
            "C_d": 0.985,
            "pump_speed_pct": 65.0,
            "valve_open_pct": 85.0,
            "arm_angle_deg": 72.0,
            "tau_inertial": 2.4,
        },
    },
    "venturi_cavitation": {
        "label": "Uji Batas Kavitasi Venturi",
        "description": "Stress test: beta sempit (0.38) & pompa 105% -> lonjakan kecepatan leher memicu p_leher_abs <= p_uap.",
        "params": {
            "rho": 870.0,
            "nu_cst": 32.0,
            "p_vap_kpa": 18.0,
            "beta": 0.38,
            "C_d": 0.980,
            "pump_speed_pct": 105.0,
            "valve_open_pct": 100.0,
            "arm_angle_deg": 74.0,
            "tau_inertial": 1.8,
        },
    },
    "arm_apex": {
        "label": "Sudut Arm Ekstrem (Elevasi Tinggi)",
        "description": "Sudut artikulasi 86 deg & level tangki rendah -> penurunan tekanan hidrostatik puncak arm (PT-102).",
        "params": {
            "rho": 870.0,
            "nu_cst": 32.0,
            "p_vap_kpa": 24.0,
            "beta": 0.60,
            "pump_speed_pct": 48.0,
            "valve_open_pct": 60.0,
            "arm_angle_deg": 86.0,
            "tau_inertial": 2.0,
        },
    },
    "heavy_crude": {
        "label": "Minyak Viskositas Tinggi",
        "description": "Heavy crude (rho = 945 kg/m^3, viskositas 180 cSt) -> peningkatan rugi gesek Darcy-Weisbach h_L.",
        "params": {
            "rho": 945.0,
            "nu_cst": 180.0,
            "p_vap_kpa": 8.0,
            "beta": 0.60,
            "pump_speed_pct": 78.0,
            "valve_open_pct": 90.0,
            "arm_angle_deg": 72.0,
            "tau_inertial": 2.6,
        },
    },
}


def get_preset_config(name: str, base: FluidTransferConfig | None = None) -> FluidTransferConfig:
    """Return a validated FluidTransferConfig with a named engineering preset applied."""
    if name not in PRESETS:
        raise ValueError(f"Unknown preset '{name}'. Available: {list(PRESETS.keys())}")
    data = (base or FluidTransferConfig()).model_dump()
    data.update(PRESETS[name]["params"])
    return FluidTransferConfig(**data)