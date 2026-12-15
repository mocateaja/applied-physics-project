"""Validated configuration schema and engineering presets following nasywan.tex (1-DOF Continuum model)."""

from __future__ import annotations

from typing import Any, Dict, Literal
from pydantic import BaseModel, Field


PresetName = Literal["normal", "avalanche", "pulley_slip", "overload", "custom"]


class ConveyorConfig(BaseModel):
    """Validated physical, rotational dynamics, and tribology parameters (nasywan.tex)."""

    # 1. Conveyor Geometry & Layout
    L: float = Field(250.0, ge=20.0, le=2000.0, description="Total conveyor length (m)")
    L_vis: float = Field(6.5, ge=2.5, le=20.0, description="2D visualization window length (m)")
    theta_deg: float = Field(12.0, ge=-15.0, le=35.0, description="Inclination angle (deg)")
    R_p: float = Field(0.40, ge=0.15, le=1.20, description="Drive pulley radius (m)")
    R_tail: float = Field(0.32, ge=0.10, le=1.00, description="Tail pulley radius (m)")
    R_i: float = Field(0.08, ge=0.03, le=0.25, description="Idler roller radius (m)")
    s_i: float = Field(1.25, ge=0.50, le=4.00, description="Idler spacing (m)")
    beta_deg: float = Field(210.0, ge=90.0, le=270.0, description="Belt wrap angle on drive pulley (deg)")

    # 2. Mass, Capacity & Moments of Inertia
    Q: float = Field(600.0, ge=50.0, le=3000.0, description="Target bulk capacity (ton/h)")
    v_0: float = Field(2.50, ge=0.50, le=6.00, description="Nominal belt speed (m/s)")
    a_start: float = Field(0.20, ge=0.05, le=1.00, description="Constant linear start-up acceleration (m/s^2)")
    m_b: float = Field(32.0, ge=5.0, le=100.0, description="Belt unit mass (kg/m)")
    m_i: float = Field(18.0, ge=2.0, le=60.0, description="Idler rotating unit mass (kg/m)")
    I_p: float = Field(45.0, ge=1.0, le=500.0, description="Drive pulley inertia (kg*m^2)")
    I_tail: float = Field(25.0, ge=1.0, le=500.0, description="Tail pulley inertia (kg*m^2)")
    I_i: float = Field(0.04, ge=0.001, le=1.0, description="Single idler roller inertia (kg*m^2)")
    I_g: float = Field(8.0, ge=0.5, le=100.0, description="Gearbox inertia (kg*m^2)")
    I_m: float = Field(2.2, ge=0.1, le=50.0, description="Motor rotor inertia (kg*m^2)")

    # 3. Transmission, Macroscopic Friction & Tensioning
    i_g: float = Field(25.0, ge=5.0, le=80.0, description="Gearbox reduction ratio (-)")
    eta: float = Field(0.90, ge=0.50, le=1.00, description="Mechanical transmission efficiency (-)")
    f_idler: float = Field(0.022, ge=0.005, le=0.120, description="Idler rolling resistance coefficient (-)")
    mu_pulley: float = Field(0.35, ge=0.05, le=0.80, description="Pulley lagging static friction (-)")
    mu_pb: float = Field(0.52, ge=0.05, le=1.20, description="Material-belt static friction for incline slip check (-)")
    T2_pasang: float = Field(35000.0, ge=2000.0, le=150000.0, description="Counterweight take-up tension T2 (N)")
    g: float = Field(9.81, ge=1.0, le=20.0, description="Gravitational acceleration (m/s^2)")

    # 4. Playback Controls
    time_scale: float = Field(1.0, ge=0.1, le=4.0, description="Simulation playback speed multiplier (-)")

    @property
    def m_dot_target(self) -> float:
        """Target mass flow rate in kg/s."""
        return self.Q / 3.6

    @property
    def N_i(self) -> int:
        """Total number of carrying idler rollers along length L."""
        return max(1, int(self.L // self.s_i))


PRESETS: Dict[str, Dict[str, Any]] = {
    "normal": {
        "label": "Normal Operation",
        "description": "Baseline nasywan.tex: 12 deg, 600 t/h, v0 2.5 m/s, a_start 0.20 m/s^2.",
        "params": {
            "theta_deg": 12.0,
            "Q": 600.0,
            "v_0": 2.50,
            "a_start": 0.20,
            "mu_pb": 0.52,
            "mu_pulley": 0.35,
            "T2_pasang": 35000.0,
            "f_idler": 0.022,
        },
    },
    "avalanche": {
        "label": "Material Back-Slip",
        "description": "Sudut curam 24 deg dengan gesekan material rendah (tan(theta) > mu_pb).",
        "params": {
            "theta_deg": 24.0,
            "Q": 700.0,
            "v_0": 2.50,
            "a_start": 0.20,
            "mu_pb": 0.22,
            "mu_pulley": 0.42,
            "T2_pasang": 45000.0,
            "f_idler": 0.022,
        },
    },
    "pulley_slip": {
        "label": "Pulley Lagging Slip",
        "description": "Lagging aus (mu = 0.14) & T2 rendah (14 kN) -> melanggar batas Euler-Eytelwein (SF < 1).",
        "params": {
            "theta_deg": 14.0,
            "Q": 650.0,
            "v_0": 2.50,
            "a_start": 0.20,
            "mu_pb": 0.52,
            "mu_pulley": 0.14,
            "T2_pasang": 14000.0,
            "f_idler": 0.024,
        },
    },
    "overload": {
        "label": "Heavy Bulk Overload",
        "description": "Beban tinggi 1450 t/h di kemiringan 16 deg untuk uji lonjakan torsi & daya start-up.",
        "params": {
            "theta_deg": 16.0,
            "Q": 1450.0,
            "v_0": 2.50,
            "a_start": 0.25,
            "mu_pb": 0.48,
            "mu_pulley": 0.40,
            "T2_pasang": 48000.0,
            "f_idler": 0.025,
        },
    },
}


def get_preset_config(name: str, base: ConveyorConfig | None = None) -> ConveyorConfig:
    """Return a validated ConveyorConfig with a named engineering preset applied."""
    if name not in PRESETS:
        raise ValueError(f"Unknown preset '{name}'. Available: {list(PRESETS.keys())}")
    data = (base or ConveyorConfig()).model_dump()
    data.update(PRESETS[name]["params"])
    return ConveyorConfig(**data)