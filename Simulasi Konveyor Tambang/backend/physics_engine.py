"""Analytical 1-DOF Rotational Dynamics & Continuum Bulk Conveyor Physics Engine.

Mengikuti turunan rumus pada laporan nasywan.tex:
1. Reduksi inersia rotasi (I_rot_eq) dan massa translasi (m_trans) ke poros drive pulley (J_sys).
2. Gaya hambat tunak:
   - F_g = m'_mat * L * g * sin(theta)
   - F_f = f * g * cos(theta) * L * (m'_mat + 2*m'_b + m'_i)
   - F_e_ss = F_g + F_f  (tanpa F_feed dan tanpa faktor cos^2(theta))
3. Profil start-up linear konstan (a_start, alpha_p = a_start / R_p) hingga v_0:
   - F_e(t) = F_e_ss + m_trans * a(t)
   - tau_m(t) = (F_e_ss * R_p + J_sys * alpha_p(t)) / (i_g * eta)
   - P_motor(t) = tau_m(t) * (i_g * omega_p(t)) / 1000  [kW]
4. Faktor keamanan selip Euler-Eytelwein:
   - SF_slip(t) = exp(mu_pulley * beta) / (1 + max(0, F_e(t)) / T2_pasang)
5. Pengecekan selip bidang miring sederhana (Fisika Dasar 1):
   - Material meluncur jika m*g*sin(theta) > mu_pb * m*g*cos(theta).
"""

from __future__ import annotations

import math
from typing import Any, Dict

from backend.config import ConveyorConfig


class CoreConveyorEngine:
    """1-DOF inverse-dynamics rotational conveyor engine aligned with nasywan.tex."""

    def __init__(self, cfg: ConveyorConfig | None = None, preset: str = "normal") -> None:
        self.cfg = cfg or ConveyorConfig()
        self.preset = preset
        self._refresh_caches()
        self.reset()

    def _refresh_caches(self) -> None:
        cfg = self.cfg
        th = math.radians(cfg.theta_deg)
        self._sin_th = math.sin(th)
        self._cos_th = math.cos(th)
        self._exp_mu_beta = math.exp(cfg.mu_pulley * math.radians(cfg.beta_deg))

        # 1. Massa material per meter & massa total
        self.m_mat_per_m = cfg.m_dot_target / max(0.2, cfg.v_0)
        self.m_mat_total = self.m_mat_per_m * cfg.L
        self.m_trans = self.m_mat_total + 2.0 * cfg.m_b * cfg.L

        # 2. Momen inersia rotasi ekuivalen pada poros drive pulley
        self.I_rot_drive = cfg.I_p + cfg.I_g + (cfg.i_g ** 2) * cfg.I_m
        self.I_rot_tail_idler = (
            cfg.I_tail * (cfg.R_p / cfg.R_tail) ** 2
            + cfg.N_i * cfg.I_i * (cfg.R_p / cfg.R_i) ** 2
        )
        self.I_rot_eq = self.I_rot_drive + self.I_rot_tail_idler

        # 3. Total inersia sistem tereduksi (J_sys)
        self.J_sys = self.I_rot_eq + self.m_trans * (cfg.R_p ** 2)

        # 4. Gaya gravitasi & gaya gesek gelinding idler (Pers. 3.5 nasywan.tex)
        self._F_g_ideal = self.m_mat_total * cfg.g * self._sin_th
        self._F_n_mat = self.m_mat_total * cfg.g * self._cos_th
        self._F_fric_max_mat = cfg.mu_pb * self._F_n_mat
        self._F_f_idler = (
            cfg.f_idler
            * cfg.g
            * self._cos_th
            * cfg.L
            * (self.m_mat_per_m + 2.0 * cfg.m_b + cfg.m_i)
        )

    def _compute_sag_amplitude(self, F_e_val: float) -> float:
        """Visual catenary sag approximation between idlers for canvas rendering."""
        cfg = self.cfg
        w_eff = (cfg.m_b + self.m_mat_per_m) * cfg.g * self._cos_th
        t_avg = max(1000.0, cfg.T2_pasang + 0.5 * max(0.0, F_e_val))
        return (w_eff * (cfg.s_i ** 2)) / (8.0 * t_avg)

    def _compute_kinetics(self, a_curr: float, dt: float = 0.0) -> None:
        cfg = self.cfg

        # Cek kondisi bidang miring sederhana (mg sin(theta) > mu_pb * mg cos(theta))
        if self._F_g_ideal > self._F_fric_max_mat:
            self.material_slipping = True
            self.F_g = self._F_fric_max_mat
            self.slip_ratio_part = 100.0
            a_bulk = cfg.g * (cfg.mu_pb * self._cos_th - self._sin_th)
            self.v_bulk = max(-3.0, min(self.v_belt, self.v_bulk + a_bulk * dt))
        else:
            self.material_slipping = False
            self.F_g = self._F_g_ideal
            self.slip_ratio_part = 0.0
            self.v_bulk = self.v_belt

        self.F_f_idler = self._F_f_idler
        self.F_e_ss = self.F_g + self.F_f_idler

        # Gaya inersia translasi & gaya tarik efektif dinamis (nasywan.tex)
        self.F_in_trans = self.m_trans * a_curr
        self.F_e = self.F_e_ss + self.F_in_trans

        # Dinamika rotasi 1-DOF pada poros drive pulley (Pers. 3.1 nasywan.tex)
        self.alpha_p = a_curr / cfg.R_p
        tau_shaft = self.F_e_ss * cfg.R_p + self.J_sys * self.alpha_p
        self.tau_m = tau_shaft / (cfg.i_g * cfg.eta)
        self.P_motor = (self.tau_m * (cfg.i_g * self.omega_p)) / 1000.0

        # Batas traksi Euler-Eytelwein (Pers. 3.7 nasywan.tex)
        self.SF_slip = self._exp_mu_beta / (1.0 + max(0.0, self.F_e) / max(1.0, cfg.T2_pasang))
        self.pulley_slipping = self.SF_slip < 1.0

        # Laju aliran massa aktual
        self.m_dot_aktual = self.m_mat_per_m * max(0.0, self.v_bulk)
        self.sag_max_m = self._compute_sag_amplitude(self.F_e)

    def reset(self) -> None:
        self.t = 0.0
        self.v_belt = 0.0
        self.v_bulk = 0.0
        self.omega_p = 0.0
        self.alpha_p = 0.0
        self.theta_p = 0.0
        self.theta_tail = 0.0
        self.phase = "startup"
        self._refresh_caches()
        self._compute_kinetics(a_curr=self.cfg.a_start, dt=0.0)

    def update_config(self, new_cfg: ConveyorConfig, preset_name: str = "custom") -> None:
        self.cfg = new_cfg
        self.preset = preset_name
        self._refresh_caches()
        a_now = 0.0 if abs(self.cfg.v_0 - self.v_belt) <= 1e-6 else (
            self.cfg.a_start if self.v_belt < self.cfg.v_0 else -self.cfg.a_start
        )
        self._compute_kinetics(a_curr=a_now, dt=0.0)

    def step_substep(self, dt: float) -> None:
        cfg = self.cfg
        dv = cfg.v_0 - self.v_belt

        if abs(dv) <= 1e-6:
            a_curr = 0.0
            self.v_belt = cfg.v_0
            self.phase = "steady"
        elif dv > 0.0:
            a_curr = cfg.a_start
            self.v_belt = min(cfg.v_0, self.v_belt + a_curr * dt)
            self.phase = "startup"
        else:
            a_curr = -cfg.a_start
            self.v_belt = max(cfg.v_0, self.v_belt + a_curr * dt)
            self.phase = "decelerating"

        # Kinematika rotasi terkunci (v = omega_p * R_p) sesuai nasywan.tex
        self.omega_p = self.v_belt / cfg.R_p
        self.theta_p += self.omega_p * dt
        self.theta_tail += (self.v_belt / cfg.R_tail) * dt
        self.t += dt

        self._compute_kinetics(a_curr=a_curr, dt=dt)

    def step_frame(self, frame_dt: float = 1.0 / 60.0) -> None:
        """Advance simulation by one 60 Hz frame with 10 crisp sub-steps."""
        scaled_dt = frame_dt * self.cfg.time_scale
        n_sub = 10
        dt_sub = scaled_dt / n_sub
        for _ in range(n_sub):
            self.step_substep(dt_sub)

    def get_frame_payload(self, include_config: bool = False) -> Dict[str, Any]:
        """Build a compact JSON-serializable state snapshot for 60 Hz WebSocket streaming."""
        cfg = self.cfg
        payload: Dict[str, Any] = {
            "type": "frame",
            "t": round(self.t, 4),
            "phase": self.phase,
            "preset": self.preset,
            "time_scale": cfg.time_scale,
            "telemetry": {
                "v_belt": round(self.v_belt, 4),
                "v_bulk": round(self.v_bulk, 4),
                "v_0": round(cfg.v_0, 4),
                "omega_p": round(self.omega_p, 4),
                "omega_tail": round(self.v_belt / cfg.R_tail, 4),
                "alpha_p": round(self.alpha_p, 4),
                "tau_m": round(self.tau_m, 2),
                "P_motor": round(self.P_motor, 3),
                "F_g": round(self.F_g / 1000.0, 3),
                "F_f_idler": round(self.F_f_idler / 1000.0, 3),
                "F_in_trans": round(self.F_in_trans / 1000.0, 3),
                "F_e": round(self.F_e / 1000.0, 3),
                "I_rot_eq": round(self.I_rot_eq, 2),
                "J_sys": round(self.J_sys, 2),
                "SF_slip": round(self.SF_slip, 4),
                "slip_ratio_part": round(self.slip_ratio_part, 2),
                "m_dot_aktual": round(self.m_dot_aktual, 2),
                "pulley_slipping": bool(self.pulley_slipping),
                "material_slipping": bool(self.material_slipping),
                "sag_max_m": round(self.sag_max_m, 5),
            },
            "kinematics": {
                "theta_deg": cfg.theta_deg,
                "theta_p": round(self.theta_p, 4),
                "theta_tail": round(self.theta_tail, 4),
                "L_vis": cfg.L_vis,
                "R_p": cfg.R_p,
                "R_tail": cfg.R_tail,
                "R_i": cfg.R_i,
                "s_i": cfg.s_i,
                "sag_max_m": round(self.sag_max_m, 5),
            },
        }
        if include_config:
            payload["config"] = cfg.model_dump()
        return payload