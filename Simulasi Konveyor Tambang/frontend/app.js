(() => {
  "use strict";

  const simCanvas = document.getElementById("sim-canvas");
  const canvasWrap = document.getElementById("canvas-wrap");
  const canvasLoading = document.getElementById("canvas-loading");
  const slipAlarm = document.getElementById("slip-alarm");
  const errorBanner = document.getElementById("error-banner");
  const errorMessage = document.getElementById("error-message");
  const connStatus = document.getElementById("conn-status");
  const connLabel = document.getElementById("conn-label");

  const btnPlayPause = document.getElementById("btn-play-pause");
  const iconPause = document.getElementById("icon-pause");
  const iconPlay = document.getElementById("icon-play");
  const labelPlayPause = document.getElementById("label-play-pause");
  const btnReset = document.getElementById("btn-reset");
  const btnReconnect = document.getElementById("btn-reconnect");
  const btnSnapshot = document.getElementById("btn-snapshot");
  const selectTimescale = document.getElementById("select-timescale");
  const chkResetOnPreset = document.getElementById("chk-reset-on-preset");
  const presetButtons = Array.from(document.querySelectorAll(".btn-preset"));
  const sliderInputs = Array.from(document.querySelectorAll('input[type="range"][data-param]'));

  const tabButtons = Array.from(document.querySelectorAll('[role="tab"]'));
  const tabPanels = Array.from(document.querySelectorAll('[role="tabpanel"]'));

  const studyCaseListEl = document.getElementById("study-case-list");
  const btnOpenCaseDialog = document.getElementById("btn-open-case-dialog");
  const studyCaseDialog = document.getElementById("study-case-dialog");
  const dialogCaseTitle = document.getElementById("dialog-case-title");
  const btnCloseCaseDialog = document.getElementById("btn-close-case-dialog");
  const btnCancelCaseDialog = document.getElementById("btn-cancel-case-dialog");
  const studyCaseForm = document.getElementById("study-case-form");
  const scIdInput = document.getElementById("sc-id");
  const scNameInput = document.getElementById("sc-name");
  const scDescInput = document.getElementById("sc-desc");
  const scParamInputs = Array.from(document.querySelectorAll(".sc-param-input"));
  const btnScFillCurrent = document.getElementById("btn-sc-fill-current");
  const btnScClear = document.getElementById("btn-sc-clear");
  const btnScSavePlay = document.getElementById("btn-sc-save-play");
  const scStatusMsg = document.getElementById("sc-status-msg");

  const hudTime = document.getElementById("hud-time");
  const hudPhase = document.getElementById("hud-phase");
  const hudPreset = document.getElementById("hud-preset");
  const hudJsys = document.getElementById("hud-jsys");
  const hudSag = document.getElementById("hud-sag");
  const footerFps = document.getElementById("footer-fps");

  const kpiVbelt = document.getElementById("kpi-vbelt");
  const kpiOmegap = document.getElementById("kpi-omegap");
  const kpiPmotor = document.getElementById("kpi-pmotor");
  const kpiTaum = document.getElementById("kpi-taum");
  const kpiSfCard = document.getElementById("kpi-sf-card");
  const kpiSf = document.getElementById("kpi-sf");
  const kpiSfStatus = document.getElementById("kpi-sf-status");
  const kpiFe = document.getElementById("kpi-fe");
  const kpiFsplit = document.getElementById("kpi-fsplit");
  const kpiMdot = document.getElementById("kpi-mdot");
  const kpiPslip = document.getElementById("kpi-pslip");

  const chartValSpeed = document.getElementById("chart-val-speed");
  const chartValPower = document.getElementById("chart-val-power");
  const chartValForces = document.getElementById("chart-val-forces");
  const chartValSf = document.getElementById("chart-val-sf");

  const chartCanvases = {
    speed: document.getElementById("chart-speed"),
    power: document.getElementById("chart-power"),
    forces: document.getElementById("chart-forces"),
    sf: document.getElementById("chart-sf"),
  };

  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const canvasState = new Map();
  const bgCacheCanvas = document.createElement("canvas");
  const bgCacheCtx = bgCacheCanvas.getContext("2d");
  let bgCacheKey = "";
  let cachedGeom = null;

  const MAX_SAMPLES = 1920;
  const ROLLING_WINDOW_SEC = 30.0;
  const ringT = new Float64Array(MAX_SAMPLES);
  const ringVbelt = new Float32Array(MAX_SAMPLES);
  const ringV0 = new Float32Array(MAX_SAMPLES);
  const ringPmotor = new Float32Array(MAX_SAMPLES);
  const ringFe = new Float32Array(MAX_SAMPLES);
  const ringFg = new Float32Array(MAX_SAMPLES);
  const ringFf = new Float32Array(MAX_SAMPLES);
  const ringSf = new Float32Array(MAX_SAMPLES);
  let ringHead = 0;
  let ringCount = 0;
  let ringLastT = -1;

  function resetRingBuffer() {
    ringHead = 0;
    ringCount = 0;
    ringLastT = -1;
  }

  function pushRingSample(t, tel) {
    if (ringCount > 0 && t <= ringLastT + 1e-5) return;
    ringT[ringHead] = t;
    ringVbelt[ringHead] = tel.v_belt;
    ringV0[ringHead] = tel.v_0;
    ringPmotor[ringHead] = tel.P_motor;
    ringFe[ringHead] = tel.F_e;
    ringFg[ringHead] = tel.F_g;
    ringFf[ringHead] = tel.F_f_idler;
    ringSf[ringHead] = tel.SF_slip;
    ringHead = (ringHead + 1) % MAX_SAMPLES;
    if (ringCount < MAX_SAMPLES) ringCount += 1;
    ringLastT = t;
  }

  let ws = null;
  let reconnectTimer = null;
  let reconnectDelayMs = 1000;
  let latestFrame = null;
  let latestConfig = null;
  let activeStudyCaseId = null;
  let studyCases = [];
  let isPlaying = true;
  let isDraggingSlider = false;

  let baseBeltTravel = 0;
  let baseBulkTravel = 0;
  let lastSimTime = null;
  let lastServerFramePerf = 0;

  let canvasDirty = true;
  let chartsDirty = true;
  let hudDirty = false;
  let lastHudPerf = 0;
  let lastChartPerf = 0;

  let fpsFrames = 0;
  let fpsLastPerf = performance.now();

  const lastDomText = new Map();
  function setTextFast(el, val) {
    if (lastDomText.get(el) === val) return;
    lastDomText.set(el, val);
    el.textContent = val;
  }

  function activateTab(targetBtn) {
    tabButtons.forEach((btn) => {
      const selected = btn === targetBtn;
      btn.classList.toggle("active", selected);
      btn.setAttribute("aria-selected", String(selected));
      btn.tabIndex = selected ? 0 : -1;
    });
    tabPanels.forEach((panel) => {
      panel.hidden = panel.id !== targetBtn.getAttribute("aria-controls");
    });
  }

  tabButtons.forEach((btn, idx) => {
    btn.addEventListener("click", () => activateTab(btn));
    btn.addEventListener("keydown", (e) => {
      let nextIdx = idx;
      if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabButtons.length;
      else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabButtons.length) % tabButtons.length;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = tabButtons.length - 1;
      else return;
      e.preventDefault();
      activateTab(tabButtons[nextIdx]);
      tabButtons[nextIdx].focus();
    });
  });

  function updateCanvasMetrics(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const targetW = Math.max(1, Math.round(w * dpr));
    const targetH = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    canvasState.set(canvas, { ctx, w, h, dpr });
  }

  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === canvasWrap) {
        updateCanvasMetrics(simCanvas);
        bgCacheKey = "";
        canvasDirty = true;
      } else {
        updateCanvasMetrics(entry.target);
        chartsDirty = true;
      }
    }
  });

  updateCanvasMetrics(simCanvas);
  resizeObserver.observe(canvasWrap);
  Object.values(chartCanvases).forEach((c) => {
    updateCanvasMetrics(c);
    resizeObserver.observe(c);
  });

  function getWebSocketUrl() {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/ws`;
  }

  function setConnectionState(state, text) {
    connStatus.classList.remove("connected", "error");
    if (state === "connected") {
      connStatus.classList.add("connected");
      errorBanner.hidden = true;
    } else if (state === "error") {
      connStatus.classList.add("error");
      errorBanner.hidden = false;
      errorMessage.textContent = text;
    }
    setTextFast(connLabel, text);
  }

  function sendCommand(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  function connectWebSocket() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    setConnectionState("connecting", "Menghubungkan...");
    ws = new WebSocket(getWebSocketUrl());

    ws.onopen = () => {
      reconnectDelayMs = 1000;
      setConnectionState("connected", "Live 60 Hz");
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "error") {
          errorBanner.hidden = false;
          errorMessage.textContent = `Validasi server: ${msg.message}`;
          return;
        }
        if (msg.type === "frame") {
          handleFrame(msg);
        }
      } catch (err) {
        console.error(err);
      }
    };

    ws.onerror = () => {
      setConnectionState("error", "Koneksi gagal. Menyambung ulang...");
    };

    ws.onclose = () => {
      setConnectionState("error", "Terputus dari server fisika.");
      reconnectTimer = setTimeout(() => {
        reconnectDelayMs = Math.min(8000, reconnectDelayMs * 1.5);
        connectWebSocket();
      }, reconnectDelayMs);
    };
  }

  function updatePlayButtonUI(playing) {
    iconPause.hidden = !playing;
    iconPlay.hidden = playing;
    setTextFast(labelPlayPause, playing ? "Pause" : "Play");
    btnPlayPause.setAttribute("aria-pressed", String(playing));
  }

  function handleFrame(frame) {
    if (!canvasLoading.hidden) {
      canvasLoading.hidden = true;
    }

    const prevPhase = latestFrame ? latestFrame.phase : null;
    const prevPreset = latestFrame ? latestFrame.preset : null;

    if (lastSimTime !== null && frame.t < lastSimTime - 0.05) {
      resetRingBuffer();
      baseBeltTravel = 0;
      baseBulkTravel = 0;
    } else if (lastSimTime !== null && frame.t >= lastSimTime) {
      const dtSim = frame.t - lastSimTime;
      baseBeltTravel += frame.telemetry.v_belt * dtSim;
      baseBulkTravel += frame.telemetry.v_bulk * dtSim;
    }

    lastSimTime = frame.t;
    lastServerFramePerf = performance.now();
    latestFrame = frame;

    const nextPlaying = Boolean(frame.playing);
    if (nextPlaying !== isPlaying) {
      isPlaying = nextPlaying;
      updatePlayButtonUI(isPlaying);
    }

    if (frame.time_scale !== undefined) {
      const tsStr = String(Number(frame.time_scale));
      if (selectTimescale.value !== tsStr && Array.from(selectTimescale.options).some((o) => o.value === tsStr)) {
        selectTimescale.value = tsStr;
      }
    }

    if (prevPreset !== frame.preset || frame.active_study_case_id !== activeStudyCaseId) {
      activeStudyCaseId = frame.active_study_case_id || null;
      presetButtons.forEach((btn) => {
        const active = !activeStudyCaseId && btn.dataset.preset === frame.preset;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", String(active));
      });
      highlightActiveStudyCase();
    }

    if (frame.config) {
      latestConfig = frame.config;
      if (!isDraggingSlider) {
        syncSlidersFromConfig(frame.config);
      }
    }

    pushRingSample(frame.t, frame.telemetry);

    canvasDirty = true;
    chartsDirty = true;
    hudDirty = true;

    if (prevPhase !== frame.phase || prevPreset !== frame.preset) {
      updateHudReadouts(frame);
      lastHudPerf = lastServerFramePerf;
      hudDirty = false;
    }
  }

  function syncSlidersFromConfig(cfg) {
    sliderInputs.forEach((input) => {
      const key = input.dataset.param;
      if (Object.prototype.hasOwnProperty.call(cfg, key)) {
        input.value = cfg[key];
        updateSliderOutput(input);
      }
    });
  }

  function updateSliderOutput(input) {
    const out = document.getElementById(`val-${input.dataset.param}`);
    if (!out) return;
    const dec = Number(input.dataset.dec || 0);
    const unit = input.dataset.unit || "";
    const formatted = Number(input.value).toFixed(dec);
    setTextFast(out, unit ? `${formatted} ${unit}` : formatted);
  }

  const phaseLabels = {
    startup: "Start-up",
    steady: "Tunak",
    decelerating: "Deselerasi",
  };

  function updateHudReadouts(frame) {
    const tel = frame.telemetry;
    setTextFast(hudTime, `${frame.t.toFixed(2)} s`);
    setTextFast(hudPhase, phaseLabels[frame.phase] || frame.phase);
    setTextFast(hudPreset, frame.preset);
    setTextFast(hudJsys, `${tel.J_sys.toFixed(1)} kg·m²`);
    setTextFast(hudSag, `${(tel.sag_max_m * 1000).toFixed(1)} mm`);

    setTextFast(kpiVbelt, `${tel.v_belt.toFixed(2)} m/s`);
    setTextFast(kpiOmegap, `${tel.omega_p.toFixed(2)} rad/s · ${tel.alpha_p.toFixed(2)} rad/s²`);
    setTextFast(kpiPmotor, `${tel.P_motor.toFixed(1)} kW`);
    setTextFast(kpiTaum, `${tel.tau_m.toFixed(1)} N·m`);
    setTextFast(kpiSf, tel.SF_slip.toFixed(3));
    setTextFast(kpiSfStatus, tel.pulley_slipping ? "SELIP (SF < 1.0)" : "Aman (SF >= 1.0)");
    setTextFast(kpiFe, `${tel.F_e.toFixed(2)} kN`);
    setTextFast(kpiFsplit, `${tel.F_g.toFixed(1)} / ${tel.F_f_idler.toFixed(1)} kN`);
    setTextFast(kpiMdot, `${tel.m_dot_aktual.toFixed(1)} kg/s`);
    setTextFast(kpiPslip, tel.material_slipping ? "Back-Slip (tan θ > μ_pb)" : "Grip Normal");

    setTextFast(chartValSpeed, `${tel.v_belt.toFixed(2)} m/s`);
    setTextFast(chartValPower, `${tel.P_motor.toFixed(1)} kW`);
    setTextFast(chartValForces, `${tel.F_e.toFixed(1)} kN`);
    setTextFast(chartValSf, tel.SF_slip.toFixed(2));

    const slipActive = tel.pulley_slipping || tel.SF_slip < 1.0;
    if (slipAlarm.hidden === slipActive) {
      slipAlarm.hidden = !slipActive;
    }
    kpiSfCard.classList.toggle("kpi-alert", slipActive);
  }

  function setStudyCaseStatus(text, isError = false) {
    scStatusMsg.textContent = text;
    scStatusMsg.classList.toggle("is-error", isError);
  }

  function clearInvalidMarks() {
    scNameInput.removeAttribute("aria-invalid");
    scParamInputs.forEach((input) => input.removeAttribute("aria-invalid"));
  }

  function highlightActiveStudyCase() {
    const cards = studyCaseListEl.querySelectorAll(".study-case-card");
    cards.forEach((card) => {
      card.classList.toggle("active", card.dataset.caseId === activeStudyCaseId);
    });
  }

  function fillFormFromParams(paramsObj) {
    if (!paramsObj) return;
    scParamInputs.forEach((input) => {
      const key = input.dataset.scParam;
      if (Object.prototype.hasOwnProperty.call(paramsObj, key)) {
        input.value = paramsObj[key];
      }
    });
  }

  function resetStudyCaseForm() {
    scIdInput.value = "";
    scNameInput.value = "";
    scDescInput.value = "";
    clearInvalidMarks();
    if (latestConfig) {
      fillFormFromParams(latestConfig);
    }
    setStudyCaseStatus("");
  }

  function openCaseDialog(editCase = null) {
    clearInvalidMarks();
    if (editCase) {
      dialogCaseTitle.textContent = `Edit: ${editCase.name}`;
      scIdInput.value = editCase.id;
      scNameInput.value = editCase.name;
      scDescInput.value = editCase.description || "";
      fillFormFromParams(editCase.params);
      setStudyCaseStatus("");
    } else {
      dialogCaseTitle.textContent = "Buat Template Study Case";
      resetStudyCaseForm();
    }
    studyCaseDialog.showModal();
    scNameInput.focus();
  }

  function closeCaseDialog() {
    if (studyCaseDialog.open) {
      studyCaseDialog.close();
    }
  }

  btnOpenCaseDialog.addEventListener("click", () => openCaseDialog(null));
  btnCloseCaseDialog.addEventListener("click", closeCaseDialog);
  btnCancelCaseDialog.addEventListener("click", closeCaseDialog);
  studyCaseDialog.addEventListener("click", (e) => {
    if (e.target === studyCaseDialog) closeCaseDialog();
  });

  function playStudyCase(caseId) {
    const reset = Boolean(chkResetOnPreset.checked);
    if (reset) {
      resetRingBuffer();
      baseBeltTravel = 0;
      baseBulkTravel = 0;
      lastSimTime = null;
    }
    sendCommand({
      type: "load_study_case",
      case_id: caseId,
      reset,
      auto_play: true,
    });
  }

  function renderStudyCaseList() {
    const frag = document.createDocumentFragment();
    if (!studyCases.length) {
      const empty = document.createElement("p");
      empty.className = "group-note";
      empty.textContent = "Belum ada template tersimpan. Klik Baru untuk membuat.";
      frag.appendChild(empty);
      studyCaseListEl.replaceChildren(frag);
      return;
    }

    studyCases.forEach((sc) => {
      const card = document.createElement("div");
      card.className = "study-case-card";
      card.dataset.caseId = sc.id;
      if (sc.id === activeStudyCaseId) {
        card.classList.add("active");
      }

      const meta = document.createElement("div");
      meta.className = "study-case-meta";

      const title = document.createElement("strong");
      title.textContent = sc.name;
      meta.appendChild(title);

      if (sc.description) {
        const desc = document.createElement("p");
        desc.textContent = sc.description;
        meta.appendChild(desc);
      }

      const p = sc.params || {};
      const specs = document.createElement("div");
      specs.className = "study-case-specs";
      specs.textContent =
        `L=${p.L ?? 250}m · θ=${p.theta_deg ?? 12}° · Q=${p.Q ?? 600}t/h · v0=${p.v_0 ?? 2.5}m/s`;

      const actions = document.createElement("div");
      actions.className = "study-case-actions";

      const btnPlay = document.createElement("button");
      btnPlay.type = "button";
      btnPlay.className = "btn btn-primary btn-xs";
      btnPlay.textContent = "Play";
      btnPlay.addEventListener("click", () => playStudyCase(sc.id));

      const btnEdit = document.createElement("button");
      btnEdit.type = "button";
      btnEdit.className = "btn btn-xs";
      btnEdit.textContent = "Edit";
      btnEdit.addEventListener("click", () => openCaseDialog(sc));

      const btnDel = document.createElement("button");
      btnDel.type = "button";
      btnDel.className = "btn btn-danger btn-xs";
      btnDel.textContent = "Hapus";
      btnDel.addEventListener("click", async () => {
        if (!window.confirm(`Hapus template "${sc.name}"?`)) return;
        await deleteStudyCaseById(sc.id);
      });

      actions.append(btnPlay, btnEdit, btnDel);
      card.append(meta, specs, actions);
      frag.appendChild(card);
    });

    studyCaseListEl.replaceChildren(frag);
  }

  async function fetchStudyCases() {
    try {
      const res = await fetch("/api/study-cases");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      studyCases = Array.isArray(data.study_cases) ? data.study_cases : [];
      renderStudyCaseList();
    } catch {
      const msg = document.createElement("p");
      msg.className = "group-note";
      msg.textContent = "Gagal memuat daftar study case.";
      studyCaseListEl.replaceChildren(msg);
    }
  }

  async function saveCurrentForm(playImmediately) {
    clearInvalidMarks();
    const name = scNameInput.value.trim();
    if (!name) {
      scNameInput.setAttribute("aria-invalid", "true");
      setStudyCaseStatus("Nama study case wajib diisi.", true);
      scNameInput.focus();
      return;
    }

    const params = latestConfig ? { ...latestConfig } : {};
    delete params.time_scale;

    for (const input of scParamInputs) {
      const val = parseFloat(input.value);
      const min = parseFloat(input.min);
      const max = parseFloat(input.max);
      if (Number.isNaN(val) || val < min || val > max) {
        input.setAttribute("aria-invalid", "true");
        setStudyCaseStatus(`Nilai ${input.dataset.scParam} harus antara ${min} dan ${max}.`, true);
        input.focus();
        return;
      }
      params[input.dataset.scParam] = val;
    }

    const payload = {
      id: scIdInput.value || null,
      name,
      description: scDescInput.value.trim(),
      params,
    };

    try {
      const res = await fetch("/api/study-cases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setStudyCaseStatus(data.detail || "Gagal menyimpan study case.", true);
        return;
      }

      studyCases = Array.isArray(data.study_cases) ? data.study_cases : [];
      const saved = data.study_case;
      renderStudyCaseList();
      closeCaseDialog();

      if (playImmediately && saved && saved.id) {
        playStudyCase(saved.id);
      }
    } catch {
      setStudyCaseStatus("Gagal terhubung ke server saat menyimpan.", true);
    }
  }

  async function deleteStudyCaseById(caseId) {
    try {
      const res = await fetch(`/api/study-cases/${encodeURIComponent(caseId)}`, {
        method: "DELETE",
      });
      if (!res.ok) return;
      const data = await res.json();
      studyCases = Array.isArray(data.study_cases) ? data.study_cases : [];
      renderStudyCaseList();
    } catch {
      setStudyCaseStatus("Gagal menghapus template.", true);
    }
  }

  studyCaseForm.addEventListener("submit", (e) => {
    e.preventDefault();
    saveCurrentForm(false);
  });

  btnScSavePlay.addEventListener("click", () => saveCurrentForm(true));

  btnScFillCurrent.addEventListener("click", () => {
    if (latestConfig) {
      fillFormFromParams(latestConfig);
      setStudyCaseStatus("Parameter diisi dari kondisi simulasi aktif.");
    }
  });

  btnScClear.addEventListener("click", resetStudyCaseForm);

  function computePulleyTangents(Lvis, Rtail, Rp) {
    const dy = Rtail - Rp;
    const dist = Math.hypot(Lvis, dy);
    const phiC = Math.atan2(dy, Lvis);
    const sinGamma = Math.max(-0.99, Math.min(0.99, (Rp - Rtail) / Math.max(0.01, dist)));
    const gamma = Math.asin(sinGamma);
    const alphaTop = Math.PI * 0.5 + phiC + gamma;
    const alphaBot = -Math.PI * 0.5 + phiC - gamma;
    return {
      alphaTop,
      alphaBot,
      tailTop: [Rtail * Math.cos(alphaTop), -Rtail + Rtail * Math.sin(alphaTop)],
      driveTop: [Lvis + Rp * Math.cos(alphaTop), -Rp + Rp * Math.sin(alphaTop)],
      tailBot: [Rtail * Math.cos(alphaBot), -Rtail + Rtail * Math.sin(alphaBot)],
      driveBot: [Lvis + Rp * Math.cos(alphaBot), -Rp + Rp * Math.sin(alphaBot)],
    };
  }

  function ensureBackgroundCache(w, h, dpr, kin) {
    const key = `${w.toFixed(0)}x${h.toFixed(0)}@${dpr}|${kin.theta_deg}|${kin.L_vis}|${kin.R_p}|${kin.R_tail}|${kin.R_i}|${kin.s_i}`;
    if (bgCacheKey === key && cachedGeom) return cachedGeom;

    const thetaRad = (kin.theta_deg * Math.PI) / 180.0;
    const cosTh = Math.cos(thetaRad);
    const sinTh = Math.sin(thetaRad);
    const Lvis = kin.L_vis;
    const Rp = kin.R_p;
    const Rtail = kin.R_tail;
    const Ri = kin.R_i;
    const si = kin.s_i;

    const toWorld = (xl, yl) => [xl * cosTh - yl * sinTh, xl * sinTh + yl * cosTh];
    const tangents = computePulleyTangents(Lvis, Rtail, Rp);

    const feedPointW = toWorld(0.22, 0.02);
    const hopper = {
      cx: feedPointW[0] - 0.14,
      yBot: feedPointW[1] + 0.14,
      yMid: feedPointW[1] + 0.54,
      yTop: feedPointW[1] + 0.96,
      halfTop: 0.44,
      halfMid: 0.36,
      halfBot: 0.13,
      feedPointW,
    };

    const corners = [
      [hopper.cx - 0.72, hopper.yTop + 0.14],
      toWorld(-0.45, -2 * Rtail - 0.45),
      toWorld(Lvis + Rp + 0.25, 0.58),
      toWorld(Lvis + 2.25, -1.55),
    ];

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [wx, wy] of corners) {
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wy < minY) minY = wy;
      if (wy > maxY) maxY = wy;
    }

    const worldW = Math.max(2.0, maxX - minX);
    const worldH = Math.max(2.0, maxY - minY);
    const padPx = 24;
    const scale = Math.min((w - 2 * padPx) / worldW, (h - 2 * padPx) / worldH);
    const cxWorld = 0.5 * (minX + maxX);
    const cyWorld = 0.5 * (minY + maxY);

    const px = (wx, wy) => [w * 0.5 + (wx - cxWorld) * scale, h * 0.5 - (wy - cyWorld) * scale];
    const lpx = (xl, yl) => {
      const wx = xl * cosTh - yl * sinTh;
      const wy = xl * sinTh + yl * cosTh;
      return [w * 0.5 + (wx - cxWorld) * scale, h * 0.5 - (wy - cyWorld) * scale];
    };

    bgCacheCanvas.width = Math.max(1, Math.round(w * dpr));
    bgCacheCanvas.height = Math.max(1, Math.round(h * dpr));
    bgCacheCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    bgCacheCtx.fillStyle = "#080C11";
    bgCacheCtx.fillRect(0, 0, w, h);

    bgCacheCtx.strokeStyle = "rgba(148, 163, 184, 0.08)";
    bgCacheCtx.lineWidth = 1;
    bgCacheCtx.font = "10px ui-monospace, Menlo, Consolas, monospace";
    bgCacheCtx.fillStyle = "#56687E";

    bgCacheCtx.beginPath();
    for (let gx = Math.floor(minX); gx <= Math.ceil(maxX); gx += 1) {
      const [sx0, sy0] = px(gx, minY);
      const [sx1, sy1] = px(gx, maxY);
      bgCacheCtx.moveTo(sx0, sy0);
      bgCacheCtx.lineTo(sx1, sy1);
      bgCacheCtx.fillText(`${gx}m`, sx0 + 3, h - 5);
    }
    for (let gy = Math.floor(minY); gy <= Math.ceil(maxY); gy += 1) {
      const [sx0, sy0] = px(minX, gy);
      const [sx1, sy1] = px(maxX, gy);
      bgCacheCtx.moveTo(sx0, sy0);
      bgCacheCtx.lineTo(sx1, sy1);
      bgCacheCtx.fillText(`${gy}m`, 5, sy0 - 3);
    }
    bgCacheCtx.stroke();

    const frameTopY = -0.14;
    const frameBotY = -0.34;
    const f0 = lpx(-0.08, frameTopY);
    const f1 = lpx(Lvis + 0.08, frameTopY);
    const f2 = lpx(Lvis + 0.08, frameBotY);
    const f3 = lpx(-0.08, frameBotY);

    bgCacheCtx.fillStyle = "rgba(23, 32, 44, 0.85)";
    bgCacheCtx.strokeStyle = "#2E3F54";
    bgCacheCtx.lineWidth = 1.2;
    bgCacheCtx.beginPath();
    bgCacheCtx.moveTo(f0[0], f0[1]);
    bgCacheCtx.lineTo(f1[0], f1[1]);
    bgCacheCtx.lineTo(f2[0], f2[1]);
    bgCacheCtx.lineTo(f3[0], f3[1]);
    bgCacheCtx.closePath();
    bgCacheCtx.fill();
    bgCacheCtx.stroke();

    bgCacheCtx.strokeStyle = "#3E526A";
    bgCacheCtx.lineWidth = 1.4;
    bgCacheCtx.beginPath();
    for (let xIdler = si; xIdler < Lvis - 0.15; xIdler += si) {
      const [ax, ay] = lpx(xIdler, -Ri - 0.01);
      const [bx, by] = lpx(xIdler, frameBotY);
      bgCacheCtx.moveTo(ax, ay);
      bgCacheCtx.lineTo(bx, by);
    }
    bgCacheCtx.stroke();

    const [headWx, headWy] = toWorld(Lvis, -Rp);
    const [bLeft, bTop] = px(headWx + 0.16, headWy - 0.04);
    const [bRight, bBot] = px(headWx + 2.15, headWy - 1.38);
    bgCacheCtx.fillStyle = "rgba(18, 25, 36, 0.55)";
    bgCacheCtx.fillRect(bLeft, bTop, bRight - bLeft, bBot - bTop);
    bgCacheCtx.strokeStyle = "#33445B";
    bgCacheCtx.lineWidth = 1.25;
    bgCacheCtx.setLineDash([4, 4]);
    bgCacheCtx.strokeRect(bLeft, bTop, bRight - bLeft, bBot - bTop);
    bgCacheCtx.setLineDash([]);
    bgCacheCtx.fillStyle = "#8B9BB0";
    bgCacheCtx.fillText("Discharge", bLeft + 7, bBot - 7);

    const colX = hopper.cx - 0.56;
    const beamTopY = hopper.yMid - 0.04;
    const beamBotY = hopper.yMid - 0.13;
    const legBotY = hopper.yBot - 0.42;

    bgCacheCtx.fillStyle = "#17202C";
    bgCacheCtx.strokeStyle = "#D97706";
    bgCacheCtx.lineWidth = 1.4;

    const [c0x, c0y] = px(colX - 0.05, beamTopY + 0.06);
    const [c1x, c1y] = px(colX + 0.05, legBotY);
    bgCacheCtx.fillRect(c0x, c0y, c1x - c0x, c1y - c0y);
    bgCacheCtx.strokeRect(c0x, c0y, c1x - c0x, c1y - c0y);

    const [hb0x, hb0y] = px(colX - 0.05, beamTopY);
    const [hb1x, hb1y] = px(hopper.cx - hopper.halfMid + 0.02, beamBotY);
    bgCacheCtx.fillRect(hb0x, hb0y, hb1x - hb0x, hb1y - hb0y);
    bgCacheCtx.strokeRect(hb0x, hb0y, hb1x - hb0x, hb1y - hb0y);

    const bracePts = [
      px(colX + 0.05, beamBotY),
      px(colX + 0.24, beamBotY),
      px(colX + 0.05, beamBotY - 0.22),
    ];
    bgCacheCtx.beginPath();
    bgCacheCtx.moveTo(bracePts[0][0], bracePts[0][1]);
    bgCacheCtx.lineTo(bracePts[1][0], bracePts[1][1]);
    bgCacheCtx.lineTo(bracePts[2][0], bracePts[2][1]);
    bgCacheCtx.closePath();
    bgCacheCtx.fill();
    bgCacheCtx.stroke();

    const hopperShell = [
      px(hopper.cx - hopper.halfTop, hopper.yTop),
      px(hopper.cx + hopper.halfTop, hopper.yTop),
      px(hopper.cx + hopper.halfMid, hopper.yMid),
      px(hopper.cx + hopper.halfBot, hopper.yBot),
      px(hopper.cx - hopper.halfBot, hopper.yBot),
      px(hopper.cx - hopper.halfMid, hopper.yMid),
    ];

    bgCacheCtx.fillStyle = "rgba(22, 32, 48, 0.85)";
    bgCacheCtx.strokeStyle = "#F59E0B";
    bgCacheCtx.lineWidth = 1.6;
    bgCacheCtx.beginPath();
    hopperShell.forEach(([hx, hy], i) => {
      if (i === 0) bgCacheCtx.moveTo(hx, hy);
      else bgCacheCtx.lineTo(hx, hy);
    });
    bgCacheCtx.closePath();
    bgCacheCtx.fill();
    bgCacheCtx.stroke();

    const [rimL0, rimL1] = px(hopper.cx - hopper.halfTop - 0.04, hopper.yTop);
    const [rimR0, rimR1] = px(hopper.cx + hopper.halfTop + 0.04, hopper.yTop);
    bgCacheCtx.lineWidth = 2.4;
    bgCacheCtx.beginPath();
    bgCacheCtx.moveTo(rimL0, rimL1);
    bgCacheCtx.lineTo(rimR0, rimR1);
    bgCacheCtx.stroke();

    const [tailCenterX, tailCenterY] = lpx(0, -Rtail);
    const refY = tailCenterY + Rtail * scale + 13;
    const refX0 = tailCenterX - 10;
    const refX1 = tailCenterX + 68;
    bgCacheCtx.strokeStyle = "#475569";
    bgCacheCtx.lineWidth = 1;
    bgCacheCtx.setLineDash([3, 3]);
    bgCacheCtx.beginPath();
    bgCacheCtx.moveTo(refX0, refY);
    bgCacheCtx.lineTo(refX1, refY);
    bgCacheCtx.stroke();
    bgCacheCtx.setLineDash([]);

    if (Math.abs(kin.theta_deg) > 0.2) {
      const arcR = 34;
      bgCacheCtx.strokeStyle = "#38BDF8";
      bgCacheCtx.lineWidth = 1.2;
      bgCacheCtx.beginPath();
      if (thetaRad >= 0) {
        bgCacheCtx.arc(refX0 + 8, refY, arcR, -thetaRad, 0);
      } else {
        bgCacheCtx.arc(refX0 + 8, refY, arcR, 0, -thetaRad);
      }
      bgCacheCtx.stroke();
    }

    bgCacheCtx.fillStyle = "#CBD5E1";
    bgCacheCtx.font = "600 11px ui-monospace, Menlo, Consolas, monospace";
    bgCacheCtx.fillText(`θ = ${kin.theta_deg.toFixed(1)}°`, refX0 + 48, refY - 4);

    bgCacheKey = key;
    cachedGeom = {
      thetaRad,
      cosTh,
      sinTh,
      scale,
      w,
      h,
      px,
      lpx,
      toWorld,
      tangents,
      hopper,
      dischargeBox: { bLeft, bTop, bRight, bBot, headWx, headWy },
    };
    return cachedGeom;
  }

  function renderSimulationCanvas(now) {
    const st = canvasState.get(simCanvas);
    if (!st) return;
    const { ctx, w, h, dpr } = st;

    if (!latestFrame) {
      ctx.fillStyle = "#080C11";
      ctx.fillRect(0, 0, w, h);
      return;
    }

    const kin = latestFrame.kinematics;
    const tel = latestFrame.telemetry;
    const geom = ensureBackgroundCache(w, h, dpr, kin);
    const { thetaRad, cosTh, sinTh, scale, px, lpx, toWorld, tangents, hopper, dischargeBox } = geom;

    ctx.drawImage(bgCacheCanvas, 0, 0, w, h);

    const interpSec =
      isPlaying && !prefersReducedMotion.matches
        ? Math.min(0.05, Math.max(0, (now - lastServerFramePerf) / 1000)) * (latestFrame.time_scale || 1)
        : 0;

    const beltTravel = baseBeltTravel + tel.v_belt * interpSec;
    const bulkTravel = baseBulkTravel + tel.v_bulk * interpSec;
    const thetaP = kin.theta_p + tel.omega_p * interpSec;
    const thetaTail = kin.theta_tail + tel.omega_tail * interpSec;

    const Lvis = kin.L_vis;
    const Rp = kin.R_p;
    const Rtail = kin.R_tail;
    const Ri = kin.R_i;
    const si = kin.s_i;

    const sagVis = Math.min(0.06, Math.max(0.004, kin.sag_max_m * 7.5));
    const beltSagY = (xl) => {
      if (xl <= 0.1 || xl >= Lvis - 0.1) return 0;
      const xi = (((xl % si) + si) % si) / si;
      return -sagVis * 4.0 * xi * (1.0 - xi);
    };

    const qVal = latestConfig && latestConfig.Q ? latestConfig.Q : 600;
    const v0Val = latestConfig && latestConfig.v_0 ? latestConfig.v_0 : 2.5;
    const loadDensity = (qVal / 3.6) / Math.max(0.4, v0Val);
    const bedHeight = Math.min(0.24, Math.max(0.08, 0.085 + loadDensity * 0.0011));

    const hopperFillPts = [
      px(hopper.cx - hopper.halfMid * 0.92, hopper.yMid + 0.14),
      px(hopper.cx + hopper.halfMid * 0.55, hopper.yMid - 0.04),
      px(hopper.cx + hopper.halfBot * 0.88, hopper.yBot),
      px(hopper.cx + hopper.halfBot * 0.88, hopper.yBot - 0.24),
      px(hopper.cx - hopper.halfBot * 0.88, hopper.yBot - 0.28),
      px(hopper.cx - hopper.halfBot * 0.88, hopper.yBot),
      px(hopper.cx - hopper.halfMid * 0.92, hopper.yMid),
    ];
    ctx.fillStyle = "rgba(180, 132, 62, 0.62)";
    ctx.beginPath();
    hopperFillPts.forEach(([hx, hy], idx) => {
      if (idx === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    });
    ctx.closePath();
    ctx.fill();

    const skirtStart = 0.04;
    const skirtEnd = Math.min(2.05, Lvis * 0.36);

    const streamTopGrad = ctx.createLinearGradient(
      ...lpx(skirtStart, 0),
      ...lpx(Lvis + 0.6, 0)
    );
    if (tel.material_slipping) {
      streamTopGrad.addColorStop(0, "rgba(185, 118, 56, 0.72)");
      streamTopGrad.addColorStop(0.22, "rgba(239, 68, 68, 0.68)");
      streamTopGrad.addColorStop(1, "rgba(239, 68, 68, 0.72)");
    } else {
      streamTopGrad.addColorStop(0, "rgba(185, 132, 62, 0.72)");
      streamTopGrad.addColorStop(0.25, "rgba(16, 185, 129, 0.62)");
      streamTopGrad.addColorStop(0.92, "rgba(16, 185, 129, 0.68)");
      streamTopGrad.addColorStop(1, "rgba(217, 119, 6, 0.82)");
    }

    const wrapAngle = tel.v_bulk > 0.15 ? Math.min(0.46, 0.18 + tel.v_bulk * 0.06) : 0.12;
    const crownSteps = 10;

    ctx.fillStyle = streamTopGrad;
    ctx.beginPath();
    const startXl = 0.08;
    const bedSamples = 56;
    for (let i = 0; i <= bedSamples; i++) {
      const xl = startXl + ((Lvis - startXl) * i) / bedSamples;
      const heapBoost = xl < 0.55 ? 0.045 * Math.cos(((xl - 0.22) / 0.35) * (Math.PI * 0.5)) : 0;
      const [bx, by] = lpx(xl, beltSagY(xl) + bedHeight + Math.max(0, heapBoost));
      if (i === 0) ctx.moveTo(bx, by);
      else ctx.lineTo(bx, by);
    }

    for (let s = 1; s <= crownSteps; s++) {
      const a = Math.PI * 0.5 - (wrapAngle * s) / crownSteps;
      const rOuter = Rp + bedHeight * (1 - 0.12 * (s / crownSteps));
      const [wx, wy] = lpx(Lvis + rOuter * Math.cos(a), -Rp + rOuter * Math.sin(a));
      ctx.lineTo(wx, wy);
    }

    for (let s = crownSteps; s >= 0; s--) {
      const a = Math.PI * 0.5 - (wrapAngle * s) / crownSteps;
      const [wx, wy] = lpx(Lvis + Rp * Math.cos(a), -Rp + Rp * Math.sin(a));
      ctx.lineTo(wx, wy);
    }

    for (let i = bedSamples; i >= 0; i--) {
      const xl = startXl + ((Lvis - startXl) * i) / bedSamples;
      const [bx, by] = lpx(xl, beltSagY(xl));
      ctx.lineTo(bx, by);
    }
    ctx.closePath();
    ctx.fill();

    const stripePitch = 0.45;
    const stripeOffset = ((bulkTravel % stripePitch) + stripePitch) % stripePitch;
    ctx.strokeStyle = tel.material_slipping ? "rgba(254, 202, 202, 0.65)" : "rgba(167, 243, 208, 0.55)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let xl = skirtEnd * 0.65 + stripeOffset; xl < Lvis - 0.05; xl += stripePitch) {
      const y0 = beltSagY(xl) + 0.02;
      const [xBot, yBot] = lpx(xl, y0);
      const [xTop, yTop] = lpx(xl + 0.07, y0 + bedHeight - 0.035);
      ctx.moveTo(xBot, yBot);
      ctx.lineTo(xTop, yTop);
    }
    ctx.stroke();

    if (tel.v_bulk > 0.15) {
      const sepLocalAngle = Math.PI * 0.5 - wrapAngle;
      const rInner = Rp;
      const rOuter = Rp + bedHeight * 0.88;
      const [inLx, inLy] = [Lvis + rInner * Math.cos(sepLocalAngle), -Rp + rInner * Math.sin(sepLocalAngle)];
      const [outLx, outLy] = [Lvis + rOuter * Math.cos(sepLocalAngle), -Rp + rOuter * Math.sin(sepLocalAngle)];
      const [inWx, inWy] = toWorld(inLx, inLy);
      const [outWx, outWy] = toWorld(outLx, outLy);

      const tangentWorldAngle = thetaRad - wrapAngle;
      const vxW = tel.v_bulk * Math.cos(tangentWorldAngle);
      const vyW = tel.v_bulk * Math.sin(tangentWorldAngle);

      const fallSteps = 18;
      const maxDt = 0.56;
      const upperPts = [];
      const lowerPts = [];

      for (let s = 0; s <= fallSteps; s++) {
        const dtFall = (maxDt * s) / fallSteps;
        const dx = vxW * dtFall;
        const dy = vyW * dtFall - 0.5 * 9.81 * dtFall * dtFall;
        const spread = 0.08 * (s / fallSteps);
        upperPts.push(px(outWx + dx + spread, outWy + dy));
        lowerPts.push(px(inWx + dx - spread * 0.35, inWy + dy));
      }

      const plumeGrad = ctx.createLinearGradient(upperPts[0][0], upperPts[0][1], upperPts[fallSteps][0], upperPts[fallSteps][1]);
      plumeGrad.addColorStop(0, "rgba(217, 119, 6, 0.85)");
      plumeGrad.addColorStop(0.55, "rgba(245, 158, 11, 0.65)");
      plumeGrad.addColorStop(1, "rgba(245, 158, 11, 0.14)");

      ctx.fillStyle = plumeGrad;
      ctx.beginPath();
      upperPts.forEach(([ux, uy], idx) => {
        if (idx === 0) ctx.moveTo(ux, uy);
        else ctx.lineTo(ux, uy);
      });
      for (let s = fallSteps; s >= 0; s--) {
        ctx.lineTo(lowerPts[s][0], lowerPts[s][1]);
      }
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = "rgba(251, 191, 36, 0.65)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      upperPts.forEach(([ux, uy], idx) => {
        if (idx === 0) ctx.moveTo(ux, uy);
        else ctx.lineTo(ux, uy);
      });
      ctx.stroke();

      const { bLeft, bRight, bBot } = dischargeBox;
      const pileCx = Math.min(bRight - 36, Math.max(bLeft + 36, 0.5 * (upperPts[fallSteps][0] + lowerPts[fallSteps][0])));
      const pileGrad = ctx.createRadialGradient(pileCx, bBot - 2, 4, pileCx, bBot - 2, 46);
      pileGrad.addColorStop(0, "rgba(245, 158, 11, 0.42)");
      pileGrad.addColorStop(1, "rgba(245, 158, 11, 0)");
      ctx.fillStyle = pileGrad;
      ctx.beginPath();
      ctx.arc(pileCx, bBot - 2, 46, Math.PI, 0);
      ctx.fill();
    }

    const skirtH = 0.25;
    const skPts = [
      lpx(skirtStart, 0.02),
      lpx(skirtEnd, 0.02),
      lpx(skirtEnd, skirtH),
      lpx(skirtStart, skirtH),
    ];
    ctx.fillStyle = "rgba(26, 36, 50, 0.88)";
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(skPts[0][0], skPts[0][1]);
    ctx.lineTo(skPts[1][0], skPts[1][1]);
    ctx.lineTo(skPts[2][0], skPts[2][1]);
    ctx.lineTo(skPts[3][0], skPts[3][1]);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const [skTop0x, skTop0y] = lpx(skirtStart, skirtH);
    const [skTop1x, skTop1y] = lpx(skirtEnd, skirtH);
    ctx.strokeStyle = "#F59E0B";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(skTop0x, skTop0y);
    ctx.lineTo(skTop1x, skTop1y);
    ctx.stroke();

    ctx.fillStyle = "#94A3B8";
    for (let xr = skirtStart + 0.22; xr < skirtEnd - 0.1; xr += 0.45) {
      const [rx, ry] = lpx(xr, skirtH * 0.56);
      ctx.beginPath();
      ctx.arc(rx, ry, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const [tailCenterPx, tailCenterPy] = lpx(0, -Rtail);
    const [driveCenterPx, driveCenterPy] = lpx(Lvis, -Rp);
    const rTailPx = Rtail * scale;
    const rDrivePx = Rp * scale;

    ctx.strokeStyle = "#94A3B8";
    ctx.lineWidth = Math.max(3.5, 0.042 * scale);
    ctx.beginPath();
    const beltSamples = 72;
    for (let i = 0; i <= beltSamples; i++) {
      const xl = (Lvis * i) / beltSamples;
      const [bx, by] = lpx(xl, beltSagY(xl));
      if (i === 0) ctx.moveTo(bx, by);
      else ctx.lineTo(bx, by);
    }
    ctx.arc(
      driveCenterPx,
      driveCenterPy,
      rDrivePx,
      -tangents.alphaTop - thetaRad,
      -tangents.alphaBot - thetaRad,
      false
    );
    const [tailBotPx, tailBotPy] = lpx(tangents.tailBot[0], tangents.tailBot[1]);
    ctx.lineTo(tailBotPx, tailBotPy);
    ctx.arc(
      tailCenterPx,
      tailCenterPy,
      rTailPx,
      -tangents.alphaBot - thetaRad,
      -tangents.alphaTop - thetaRad,
      false
    );
    ctx.stroke();

    const nCleats = 16;
    const cleatPitch = Lvis / nCleats;
    const offsetCleat = ((beltTravel % cleatPitch) + cleatPitch) % cleatPitch;
    ctx.fillStyle = "#E2E8F0";
    for (let k = 0; k < nCleats; k++) {
      const xl = k * cleatPitch + offsetCleat;
      if (xl > Lvis) continue;
      const [cx, cy] = lpx(xl, beltSagY(xl) + 0.011);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-thetaRad);
      ctx.fillRect(-2.5, -1.5, 5, 3);
      ctx.restore();
    }

    const idlerTheta = beltTravel / Math.max(0.02, Ri);
    const irPx = Ri * scale;
    const spokeCos = Math.cos(-idlerTheta + thetaRad);
    const spokeSin = Math.sin(-idlerTheta + thetaRad);

    for (let xIdler = si; xIdler < Lvis - 0.15; xIdler += si) {
      const [ix, iy] = lpx(xIdler, -Ri - 0.01);
      ctx.fillStyle = "#162030";
      ctx.strokeStyle = "#94A3B8";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(ix, iy, irPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = "#CBD5E1";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(ix, iy);
      ctx.lineTo(ix + irPx * spokeCos, iy - irPx * spokeSin);
      ctx.stroke();

      ctx.fillStyle = "#94A3B8";
      ctx.beginPath();
      ctx.arc(ix, iy, Math.max(1.8, irPx * 0.22), 0, Math.PI * 2);
      ctx.fill();
    }

    const drawPulley = (xl, yl, radius, rotAngle, rimColor, spokeColor, showLagging) => {
      const [pxc, pyc] = lpx(xl, yl);
      const rPx = radius * scale;

      ctx.fillStyle = "#111822";
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(pxc, pyc, rPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(pxc, pyc, rPx * 0.82, 0, Math.PI * 2);
      ctx.stroke();

      if (showLagging) {
        const ticks = 16;
        ctx.strokeStyle = rimColor;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        for (let t = 0; t < ticks; t++) {
          const ang = -rotAngle + (t * Math.PI * 2) / ticks;
          ctx.moveTo(pxc + rPx * 0.84 * Math.cos(ang), pyc - rPx * 0.84 * Math.sin(ang));
          ctx.lineTo(pxc + rPx * 0.96 * Math.cos(ang), pyc - rPx * 0.96 * Math.sin(ang));
        }
        ctx.stroke();
      }

      ctx.strokeStyle = spokeColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < 4; k++) {
        const ang = -rotAngle + (k * Math.PI) / 2;
        ctx.moveTo(pxc, pyc);
        ctx.lineTo(pxc + rPx * 0.82 * Math.cos(ang), pyc - rPx * 0.82 * Math.sin(ang));
      }
      ctx.stroke();

      ctx.fillStyle = "#1E293B";
      ctx.strokeStyle = spokeColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pxc, pyc, Math.max(4.5, rPx * 0.22), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#F1F5F9";
      ctx.beginPath();
      ctx.arc(pxc, pyc, Math.max(2, rPx * 0.09), 0, Math.PI * 2);
      ctx.fill();
    };

    drawPulley(0, -Rtail, Rtail, thetaTail, "#38BDF8", "#7DD3FC", false);
    const driveRim = tel.pulley_slipping ? "#EF4444" : "#F97316";
    const driveSpoke = tel.pulley_slipping ? "#FCA5A5" : "#FDBA74";
    drawPulley(Lvis, -Rp, Rp, thetaP, driveRim, driveSpoke, true);
  }

  function drawChart(canvas, seriesList, yMinFixed, yMaxFixed, criticalLine) {
    const st = canvasState.get(canvas);
    if (!st) return;
    const { ctx, w, h } = st;

    ctx.fillStyle = "#080C11";
    ctx.fillRect(0, 0, w, h);

    if (ringCount < 2) {
      ctx.fillStyle = "#7D8FA6";
      ctx.font = "11px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Menunggu telemetri...", w * 0.5, h * 0.52);
      ctx.textAlign = "left";
      return;
    }

    const padL = 36;
    const padR = 8;
    const padT = 16;
    const padB = 18;
    const plotW = Math.max(10, w - padL - padR);
    const plotH = Math.max(10, h - padT - padB);

    const lastIdx = (ringHead - 1 + MAX_SAMPLES) % MAX_SAMPLES;
    const tMax = ringT[lastIdx];
    const tMin = Math.max(0, tMax - ROLLING_WINDOW_SEC);
    const tSpan = Math.max(1.0, tMax - tMin);

    const startPos = (ringHead - ringCount + MAX_SAMPLES) % MAX_SAMPLES;
    let firstValidOffset = 0;
    while (firstValidOffset < ringCount - 1) {
      const idx = (startPos + firstValidOffset) % MAX_SAMPLES;
      if (ringT[idx] >= tMin) break;
      firstValidOffset += 1;
    }

    const visibleCount = ringCount - firstValidOffset;
    if (visibleCount < 2) return;

    let yMin = yMinFixed !== null ? yMinFixed : Infinity;
    let yMax = yMaxFixed !== null ? yMaxFixed : -Infinity;
    const step = Math.max(1, Math.floor(visibleCount / 180));

    for (const s of seriesList) {
      const arr = s.arr;
      for (let k = firstValidOffset; k < ringCount; k += step) {
        const v = arr[(startPos + k) % MAX_SAMPLES];
        if (yMinFixed === null && v < yMin) yMin = v;
        if (yMaxFixed === null && v > yMax) yMax = v;
      }
      const lv = arr[lastIdx];
      if (yMinFixed === null && lv < yMin) yMin = lv;
      if (yMaxFixed === null && lv > yMax) yMax = lv;
    }

    if (criticalLine !== null) {
      yMin = Math.min(yMin, criticalLine - 0.2);
      yMax = Math.max(yMax, criticalLine + 0.3);
    }
    if (!Number.isFinite(yMin) || !Number.isFinite(yMax) || yMax <= yMin) {
      yMin = 0;
      yMax = 1;
    } else {
      yMax *= 1.08;
    }
    const ySpan = Math.max(1e-4, yMax - yMin);

    ctx.strokeStyle = "rgba(148, 163, 184, 0.13)";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#7D8FA6";
    ctx.font = "10px ui-monospace, Menlo, Consolas, monospace";
    ctx.beginPath();
    for (let i = 0; i <= 2; i++) {
      const frac = i / 2;
      const py = padT + plotH * (1 - frac);
      const val = yMin + ySpan * frac;
      ctx.moveTo(padL, py);
      ctx.lineTo(padL + plotW, py);
      ctx.fillText(val.toFixed(val >= 100 ? 0 : 1), 3, py + 3);
    }
    ctx.stroke();

    ctx.fillText(`${tMin.toFixed(0)}s`, padL, h - 4);
    ctx.textAlign = "right";
    ctx.fillText(`${tMax.toFixed(0)}s`, padL + plotW, h - 4);
    ctx.textAlign = "left";

    if (criticalLine !== null && criticalLine >= yMin && criticalLine <= yMax) {
      const cy = padT + plotH * (1 - (criticalLine - yMin) / ySpan);
      ctx.strokeStyle = "#EF4444";
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(padL, cy);
      ctx.lineTo(padL + plotW, cy);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    let legendX = padL;
    for (const s of seriesList) {
      const arr = s.arr;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.6;
      if (s.dashed) ctx.setLineDash([4, 3]);
      ctx.beginPath();
      let started = false;
      for (let k = firstValidOffset; k < ringCount; k += step) {
        const idx = (startPos + k) % MAX_SAMPLES;
        const pxPos = padL + ((ringT[idx] - tMin) / tSpan) * plotW;
        const pyPos = padT + plotH * (1 - (arr[idx] - yMin) / ySpan);
        if (!started) {
          ctx.moveTo(pxPos, pyPos);
          started = true;
        } else {
          ctx.lineTo(pxPos, pyPos);
        }
      }
      ctx.lineTo(padL + plotW, padT + plotH * (1 - (arr[lastIdx] - yMin) / ySpan));
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = s.color;
      ctx.fillText(s.label, legendX, 11);
      legendX += s.label.length * 6.5 + 10;
    }
  }

  const speedSeries = [
    { arr: ringVbelt, label: "v_belt", color: "#38BDF8", dashed: false },
    { arr: ringV0, label: "v_0", color: "#F59E0B", dashed: true },
  ];
  const powerSeries = [
    { arr: ringPmotor, label: "kW", color: "#F59E0B", dashed: false },
  ];
  const forceSeries = [
    { arr: ringFe, label: "F_e", color: "#F1F5F9", dashed: false },
    { arr: ringFg, label: "F_g", color: "#34D399", dashed: false },
    { arr: ringFf, label: "F_f", color: "#38BDF8", dashed: true },
  ];
  const sfSeries = [
    { arr: ringSf, label: "SF", color: "#34D399", dashed: false },
  ];

  function animationLoop(now) {
    fpsFrames += 1;
    if (now - fpsLastPerf >= 1000) {
      const fps = Math.round((fpsFrames * 1000) / (now - fpsLastPerf));
      setTextFast(footerFps, `${fps} FPS`);
      fpsFrames = 0;
      fpsLastPerf = now;
    }

    if (latestFrame && (isPlaying || canvasDirty)) {
      renderSimulationCanvas(now);
      canvasDirty = false;
    }

    if (hudDirty && latestFrame && now - lastHudPerf >= 75) {
      updateHudReadouts(latestFrame);
      lastHudPerf = now;
      hudDirty = false;
    }

    if (chartsDirty && now - lastChartPerf >= 66) {
      drawChart(chartCanvases.speed, speedSeries, 0, null, null);
      drawChart(chartCanvases.power, powerSeries, 0, null, null);
      drawChart(chartCanvases.forces, forceSeries, 0, null, null);
      drawChart(chartCanvases.sf, sfSeries, 0, null, 1.0);
      lastChartPerf = now;
      chartsDirty = false;
    }

    requestAnimationFrame(animationLoop);
  }

  btnPlayPause.addEventListener("click", () => {
    sendCommand({ type: "playback", action: isPlaying ? "pause" : "play" });
  });

  function triggerReset() {
    resetRingBuffer();
    baseBeltTravel = 0;
    baseBulkTravel = 0;
    lastSimTime = null;
    sendCommand({ type: "playback", action: "reset" });
  }

  btnReset.addEventListener("click", triggerReset);

  selectTimescale.addEventListener("change", () => {
    sendCommand({
      type: "playback",
      action: isPlaying ? "play" : "pause",
      time_scale: Number(selectTimescale.value),
    });
  });

  presetButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = btn.dataset.preset;
      const reset = Boolean(chkResetOnPreset.checked);
      if (reset) {
        resetRingBuffer();
        baseBeltTravel = 0;
        baseBulkTravel = 0;
        lastSimTime = null;
      }
      sendCommand({ type: "set_preset", preset, reset });
    });
  });

  let sliderThrottleTimer = null;
  const pendingParamUpdates = {};

  function flushParamUpdates() {
    if (Object.keys(pendingParamUpdates).length === 0) return;
    sendCommand({ type: "update_params", params: { ...pendingParamUpdates } });
    for (const k of Object.keys(pendingParamUpdates)) {
      delete pendingParamUpdates[k];
    }
  }

  sliderInputs.forEach((input) => {
    updateSliderOutput(input);

    input.addEventListener("pointerdown", () => {
      isDraggingSlider = true;
    });
    input.addEventListener("pointerup", () => {
      isDraggingSlider = false;
    });
    input.addEventListener("blur", () => {
      isDraggingSlider = false;
    });

    input.addEventListener("input", () => {
      updateSliderOutput(input);
      pendingParamUpdates[input.dataset.param] = parseFloat(input.value);
      if (!sliderThrottleTimer) {
        sliderThrottleTimer = setTimeout(() => {
          sliderThrottleTimer = null;
          flushParamUpdates();
        }, 30);
      }
    });

    input.addEventListener("change", () => {
      isDraggingSlider = false;
      pendingParamUpdates[input.dataset.param] = parseFloat(input.value);
      flushParamUpdates();
    });
  });

  btnReconnect.addEventListener("click", () => {
    reconnectDelayMs = 1000;
    connectWebSocket();
  });

  btnSnapshot.addEventListener("click", () => {
    const link = document.createElement("a");
    const stamp = latestFrame ? latestFrame.t.toFixed(1) : "0.0";
    link.download = `conveyor_snapshot_t${stamp}s.png`;
    link.href = simCanvas.toDataURL("image/png");
    link.click();
  });

  window.addEventListener("keydown", (e) => {
    if (studyCaseDialog.open) return;
    const tag = document.activeElement ? document.activeElement.tagName : "";
    if (["INPUT", "SELECT", "BUTTON", "A", "TEXTAREA"].includes(tag)) return;
    if (e.code === "Space") {
      e.preventDefault();
      sendCommand({ type: "playback", action: isPlaying ? "pause" : "play" });
    } else if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      triggerReset();
    }
  });

  fetchStudyCases();
  connectWebSocket();
  requestAnimationFrame(animationLoop);
})();