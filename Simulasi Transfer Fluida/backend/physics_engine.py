from __future__ import annotations

import math
from typing import Any, Dict, List

from backend.config import FluidTransferConfig


class CoreFluidTransferEngine:
    def __init__(self, cfg: FluidTransferConfig | None = None, preset: str = "normal") -> None:
        self.cfg = cfg or FluidTransferConfig()
        self.preset = preset
        self._refresh_geometry()
        self.reset()

    def _refresh_geometry(self) -> None:
        cfg = self.cfg
        self.A_tank1 = 0.25 * math.pi * (cfg.D_tank ** 2)
        self.A_tanker = cfg.A_tanker
        self.A_pipe = 0.25 * math.pi * (cfg.D_pipe ** 2)
        self.d_throat = cfg.beta * cfg.D_pipe
        self.A_throat = 0.25 * math.pi * (self.d_throat ** 2)
        self.E_velocity_approach = 1.0 / math.sqrt(max(1e-6, 1.0 - cfg.beta ** 4))

        self.nu_m2s = cfg.nu_cst * 1e-6
        self.mu_pas = cfg.rho * self.nu_m2s

        angle_factor = math.sin(math.radians(cfg.arm_angle_deg)) / math.sin(math.radians(72.0))
        self.z_apex_eff = min(23.5, max(cfg.z_tanker_inlet + 1.0, cfg.z_arm_apex * angle_factor))

    def _friction_factor(self, Re: float) -> float:
        if Re < 1.0:
            return 0.0
        if Re < 2300.0:
            return 64.0 / Re
        rel_rough = (self.cfg.eps_mm / 1000.0) / self.cfg.D_pipe
        denom = math.log10(rel_rough / 3.7 + 5.74 / (Re ** 0.9))
        return 0.25 / max(1e-6, denom * denom)

    def _solve_steady_target_flow(self) -> float:
        cfg = self.cfg
        speed_ratio = cfg.pump_speed_pct / 100.0
        valve_frac = cfg.valve_open_pct / 100.0

        if speed_ratio <= 0.005 or valve_frac <= 0.005:
            return 0.0

        Q_rated_m3s = cfg.Q_pump_rated_m3h / 3600.0
        H_shutoff = cfg.H_pump_rated * (speed_ratio ** 2)

        z_discharge = max(cfg.z_tanker_inlet, self.h2)
        H_static = max(0.0, z_discharge - self.h1)

        if H_shutoff <= H_static:
            return 0.0

        K_valve = 0.25 / max(1e-4, valve_frac ** 3)
        K_fittings = 2.8 + 0.10 * (1.0 - cfg.beta ** 4) / max(0.05, cfg.beta ** 4)

        def net_head(Q_val: float) -> float:
            v = Q_val / self.A_pipe
            Re = (cfg.rho * v * cfg.D_pipe) / max(1e-9, self.mu_pas)
            f_d = self._friction_factor(Re)
            v_head = (v * v) / (2.0 * cfg.g)
            h_f_pipe = f_d * (cfg.L_pipe / cfg.D_pipe) * v_head
            h_minor = (K_valve + K_fittings) * v_head
            H_sys = H_static + h_f_pipe + h_minor
            H_pump = H_shutoff - 0.30 * cfg.H_pump_rated * ((Q_val / max(1e-4, Q_rated_m3s)) ** 2)
            return H_pump - H_sys

        lo = 0.0
        hi = Q_rated_m3s * max(1.0, speed_ratio) * 1.45
        for _ in range(36):
            mid = 0.5 * (lo + hi)
            if net_head(mid) > 0.0:
                lo = mid
            else:
                hi = mid
        return 0.5 * (lo + hi)

    def _compute_hydraulics(self, dQ_dt: float = 0.0) -> None:
        cfg = self.cfg
        rho_g = cfg.rho * cfg.g
        p_atm_pa = cfg.p_atm_kpa * 1000.0
        p_vap_pa = cfg.p_vap_kpa * 1000.0

        self.p_tank1_barg = (rho_g * self.h1) / 1e5
        self.p_tanker_barg = (rho_g * self.h2) / 1e5

        self.Q_m3s = max(0.0, self.Q_m3s)
        self.Q_m3h = self.Q_m3s * 3600.0
        self.m_dot = cfg.rho * self.Q_m3s
        self.v_pipe = self.Q_m3s / self.A_pipe
        self.v_throat = self.Q_m3s / self.A_throat
        self.a_pipe = dQ_dt / self.A_pipe
        self.Re = (cfg.rho * self.v_pipe * cfg.D_pipe) / max(1e-9, self.mu_pas)
        self.f_darcy = self._friction_factor(self.Re)

        if self.Re < 10.0:
            self.flow_regime = "Diam (Zero Flow)"
        elif self.Re < 2300.0:
            self.flow_regime = "Laminar"
        elif self.Re <= 4000.0:
            self.flow_regime = "Transisi"
        else:
            self.flow_regime = "Turbulen"

        denom_v = cfg.C_d * self.A_throat * self.E_velocity_approach
        self.dp_venturi_pa = 0.5 * cfg.rho * ((self.Q_m3s / max(1e-9, denom_v)) ** 2)
        self.dp_venturi_kpa = self.dp_venturi_pa / 1000.0

        v_head = (self.v_pipe ** 2) / (2.0 * cfg.g)
        self.hL_pipe = self.f_darcy * (cfg.L_pipe / cfg.D_pipe) * v_head
        valve_frac = max(0.02, cfg.valve_open_pct / 100.0)
        K_valve = 0.25 / (valve_frac ** 3)
        self.hL_valve = K_valve * v_head
        self.hL_venturi_perm = 0.10 * (self.dp_venturi_pa / rho_g)
        self.hL_total = self.hL_pipe + self.hL_valve + self.hL_venturi_perm + 2.8 * v_head

        self.dp_surge_pa = max(-1.2e5, min(5.5e5, -cfg.rho * (cfg.L_pipe * 0.45) * self.a_pipe))
        self.surge_active = self.dp_surge_pa > 4.5e4

        z_discharge = max(cfg.z_tanker_inlet, self.h2)
        speed_ratio = cfg.pump_speed_pct / 100.0
        Q_rated_m3s = cfg.Q_pump_rated_m3h / 3600.0

        if speed_ratio > 0.01:
            H_curve = cfg.H_pump_rated * (speed_ratio ** 2) - 0.30 * cfg.H_pump_rated * (
                (self.Q_m3s / max(1e-4, Q_rated_m3s)) ** 2
            )
            self.H_pump = max(0.0, H_curve)
        else:
            self.H_pump = 0.0

        p_suction_gauge_pa = max(0.0, rho_g * (self.h1 - 2.0))
        p_discharge_gauge_pa = p_suction_gauge_pa + rho_g * self.H_pump
        self.p_pump_barg = p_discharge_gauge_pa / 1e5

        p_pt101_gauge_pa = max(
            0.0,
            p_discharge_gauge_pa - rho_g * (0.18 * self.hL_pipe) + max(0.0, self.dp_surge_pa),
        )
        self.p_pt101_barg = p_pt101_gauge_pa / 1e5

        p_throat_gauge_pa = p_pt101_gauge_pa - self.dp_venturi_pa
        p_throat_abs_pa = max(1000.0, p_throat_gauge_pa + p_atm_pa)
        self.p_throat_abs_kpa = p_throat_abs_pa / 1000.0
        self.p_throat_bara = p_throat_abs_pa / 1e5
        self.venturi_cavitation_risk = p_throat_abs_pa <= p_vap_pa

        p_downstream_valve_pa = max(
            0.0,
            p_pt101_gauge_pa - rho_g * (self.hL_venturi_perm + self.hL_valve + 0.55 * self.hL_pipe),
        )
        p_pt102_gauge_pa = p_downstream_valve_pa - rho_g * (self.z_apex_eff - 2.2)
        p_pt102_abs_pa = max(1000.0, p_pt102_gauge_pa + p_atm_pa)
        self.p_pt102_barg = max(0.0, p_pt102_gauge_pa) / 1e5
        self.p_pt102_bara = p_pt102_abs_pa / 1e5
        self.arm_cavitation_risk = p_pt102_abs_pa <= p_vap_pa

        self.P_hydraulic_kw = (rho_g * self.Q_m3s * self.H_pump) / 1000.0

        v_head_throat = (self.v_throat ** 2) / (2.0 * cfg.g)
        hgl_0 = self.h1
        hgl_pump = p_discharge_gauge_pa / rho_g + 2.0
        hgl_pt101 = p_pt101_gauge_pa / rho_g + 2.2
        hgl_throat = max(0.0, p_throat_gauge_pa / rho_g + 2.2)
        hgl_pt102 = max(self.z_apex_eff - 8.0, p_pt102_gauge_pa / rho_g + self.z_apex_eff)
        hgl_end = z_discharge

        self.hgl_profile: List[Dict[str, float]] = [
            {"x": 0.0, "hgl": round(hgl_0, 2), "egl": round(hgl_0, 2)},
            {"x": round(0.15 * cfg.L_pipe, 1), "hgl": round(hgl_pump, 2), "egl": round(hgl_pump + v_head, 2)},
            {"x": round(0.28 * cfg.L_pipe, 1), "hgl": round(hgl_pt101, 2), "egl": round(hgl_pt101 + v_head, 2)},
            {"x": round(0.35 * cfg.L_pipe, 1), "hgl": round(hgl_throat, 2), "egl": round(hgl_throat + v_head_throat, 2)},
            {"x": round(0.75 * cfg.L_pipe, 1), "hgl": round(hgl_pt102, 2), "egl": round(hgl_pt102 + v_head, 2)},
            {"x": round(cfg.L_pipe, 1), "hgl": round(hgl_end, 2), "egl": round(hgl_end + v_head, 2)},
        ]

    def reset(self) -> None:
        self.t = 0.0
        self.h1 = self.cfg.h1_init
        self.h2 = self.cfg.h2_init
        self.s_pipe = 0.0
        self.s_throat = 0.0
        self.theta_pump = 0.0
        self.a_pipe = 0.0
        self._refresh_geometry()
        self.Q_target_m3s = self._solve_steady_target_flow()
        self.Q_m3s = 0.0
        self.phase = "startup"
        self._compute_hydraulics(dQ_dt=0.0)

    def update_config(self, new_cfg: FluidTransferConfig, preset_name: str = "custom") -> None:
        self.cfg = new_cfg
        self.preset = preset_name
        self._refresh_geometry()
        self.Q_target_m3s = self._solve_steady_target_flow()
        self._compute_hydraulics(dQ_dt=0.0)

    def step_substep(self, dt: float) -> None:
        cfg = self.cfg
        self.Q_target_m3s = self._solve_steady_target_flow()

        if self.h1 <= 0.40 or self.h2 >= cfg.H_tanker_max - 0.15:
            self.Q_target_m3s = 0.0

        tau = max(0.25, cfg.tau_inertial)
        dQ_dt = (self.Q_target_m3s - self.Q_m3s) / tau
        self.Q_m3s = max(0.0, self.Q_m3s + dQ_dt * dt)

        v_curr = self.Q_m3s / self.A_pipe
        v_th_curr = self.Q_m3s / self.A_throat
        omega_pump = (cfg.pump_speed_pct / 100.0) * 14.0

        self.s_pipe += v_curr * dt
        self.s_throat += v_th_curr * dt
        self.theta_pump += omega_pump * dt

        self.h1 = max(0.40, self.h1 - (self.Q_m3s / self.A_tank1) * dt)
        self.h2 = min(cfg.H_tanker_max, self.h2 + (self.Q_m3s / self.A_tanker) * dt)
        self.t += dt

        rel_err = abs(self.Q_target_m3s - self.Q_m3s) / max(0.05, self.Q_target_m3s)
        if self.Q_m3s < 0.01 and self.Q_target_m3s < 0.01:
            self.phase = "stopped"
        elif rel_err < 0.025:
            self.phase = "steady"
        elif dQ_dt >= 0.0:
            self.phase = "startup"
        else:
            self.phase = "decelerating"

        self._compute_hydraulics(dQ_dt=dQ_dt)

    def step_frame(self, frame_dt: float = 1.0 / 60.0) -> None:
        scaled_dt = frame_dt * self.cfg.time_scale
        n_sub = 10
        dt_sub = scaled_dt / n_sub
        for _ in range(n_sub):
            self.step_substep(dt_sub)

    def get_frame_payload(self, include_config: bool = False) -> Dict[str, Any]:
        cfg = self.cfg
        tank1_pct = (self.h1 / cfg.H_tank_max) * 100.0
        tanker_pct = (self.h2 / cfg.H_tanker_max) * 100.0
        tanker_vol_m3 = self.h2 * cfg.A_tanker
        tanker_cap_m3 = cfg.H_tanker_max * cfg.A_tanker

        payload: Dict[str, Any] = {
            "type": "frame",
            "t": round(self.t, 4),
            "phase": self.phase,
            "preset": self.preset,
            "time_scale": cfg.time_scale,
            "telemetry": {
                "Q_m3h": round(self.Q_m3h, 1),
                "Q_target_m3h": round(self.Q_target_m3s * 3600.0, 1),
                "m_dot": round(self.m_dot, 2),
                "v_pipe": round(self.v_pipe, 3),
                "v_throat": round(self.v_throat, 3),
                "Re": round(self.Re, 0),
                "flow_regime": self.flow_regime,
                "p_pump_barg": round(self.p_pump_barg, 3),
                "H_pump": round(self.H_pump, 2),
                "p_pt101_barg": round(self.p_pt101_barg, 3),
                "p_pt102_barg": round(self.p_pt102_barg, 3),
                "p_pt102_bara": round(self.p_pt102_bara, 3),
                "dp_venturi_kpa": round(self.dp_venturi_kpa, 2),
                "p_throat_abs_kpa": round(self.p_throat_abs_kpa, 2),
                "p_vap_kpa": round(cfg.p_vap_kpa, 2),
                "hL_total": round(self.hL_total, 2),
                "P_hydraulic_kw": round(self.P_hydraulic_kw, 1),
                "h1": round(self.h1, 3),
                "h2": round(self.h2, 3),
                "tank1_pct": round(tank1_pct, 2),
                "tanker_pct": round(tanker_pct, 2),
                "tanker_vol_m3": round(tanker_vol_m3, 0),
                "tanker_cap_m3": round(tanker_cap_m3, 0),
                "surge_active": bool(self.surge_active),
                "venturi_cavitation_risk": bool(self.venturi_cavitation_risk),
                "arm_cavitation_risk": bool(self.arm_cavitation_risk),
                "hgl_profile": self.hgl_profile,
            },
            "hydraulics": {
                "rho": cfg.rho,
                "nu_cst": cfg.nu_cst,
                "beta": cfg.beta,
                "arm_angle_deg": cfg.arm_angle_deg,
                "valve_open_pct": cfg.valve_open_pct,
                "pump_speed_pct": cfg.pump_speed_pct,
                "tank1_frac": round(min(1.0, max(0.0, self.h1 / cfg.H_tank_max)), 4),
                "tanker_frac": round(min(1.0, max(0.0, self.h2 / cfg.H_tanker_max)), 4),
                "s_pipe": round(self.s_pipe, 4),
                "s_throat": round(self.s_throat, 4),
                "theta_pump": round(self.theta_pump, 4),
                "a_pipe": round(self.a_pipe, 4),
                "p_tank1_barg": round(self.p_tank1_barg, 3),
                "p_tanker_barg": round(self.p_tanker_barg, 3),
                "p_throat_bara": round(self.p_throat_bara, 3),
                "z_apex_eff": round(self.z_apex_eff, 2),
            },
        }
        if include_config:
            payload["config"] = cfg.model_dump()
        return payload