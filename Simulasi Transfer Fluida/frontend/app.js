(() => {
  "use strict";

  const simCanvas = document.getElementById("sim-canvas");
  const canvasWrap = document.getElementById("canvas-wrap");
  const canvasLoading = document.getElementById("canvas-loading");
  const surgeAlarm = document.getElementById("surge-alarm");
  const alarmText = document.getElementById("alarm-text");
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
  const hudFluid = document.getElementById("hud-fluid");
  const hudVpipe = document.getElementById("hud-vpipe");
  const footerFps = document.getElementById("footer-fps");

  const kpiQ = document.getElementById("kpi-q");
  const kpiRe = document.getElementById("kpi-re");
  const kpiPpump = document.getElementById("kpi-ppump");
  const kpiHpump = document.getElementById("kpi-hpump");
  const kpiVenturiCard = document.getElementById("kpi-venturi-card");
  const kpiPt101 = document.getElementById("kpi-pt101");
  const kpiVenturiDp = document.getElementById("kpi-venturi-dp");
  const kpiArmCard = document.getElementById("kpi-arm-card");
  const kpiPt102 = document.getElementById("kpi-pt102");
  const kpiArmStatus = document.getElementById("kpi-arm-status");
  const kpiTankerPct = document.getElementById("kpi-tanker-pct");
  const kpiTankerVol = document.getElementById("kpi-tanker-vol");

  const chartValFlow = document.getElementById("chart-val-flow");
  const chartValPressure = document.getElementById("chart-val-pressure");
  const chartValHgl = document.getElementById("chart-val-hgl");
  const chartValLevels = document.getElementById("chart-val-levels");

  const chartCanvases = {
    flow: document.getElementById("chart-flow"),
    pressure: document.getElementById("chart-pressure"),
    hgl: document.getElementById("chart-hgl"),
    levels: document.getElementById("chart-levels"),
  };

  const canvasState = new Map();
  const bgCacheCanvas = document.createElement("canvas");
  const bgCacheCtx = bgCacheCanvas.getContext("2d");
  let bgCacheKey = "";
  let cachedGeom = null;

  const MAX_SAMPLES = 1920;
  const ROLLING_WINDOW_SEC = 30.0;
  const ringT = new Float64Array(MAX_SAMPLES);
  const ringQ = new Float32Array(MAX_SAMPLES);
  const ringQTarget = new Float32Array(MAX_SAMPLES);
  const ringPt101 = new Float32Array(MAX_SAMPLES);
  const ringPt102 = new Float32Array(MAX_SAMPLES);
  const ringTankPct = new Float32Array(MAX_SAMPLES);
  const ringTankerPct = new Float32Array(MAX_SAMPLES);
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
    ringQ[ringHead] = tel.Q_m3h;
    ringQTarget[ringHead] = tel.Q_target_m3h;
    ringPt101[ringHead] = tel.p_pt101_barg;
    ringPt102[ringHead] = tel.p_pt102_barg;
    ringTankPct[ringHead] = tel.tank1_pct;
    ringTankerPct[ringHead] = tel.tanker_pct;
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

  let flowTravel = 0;
  let venturiTravel = 0;
  let impellerAngle = 0;
  let wavePhase = 0;
  let lastAnimPerf = performance.now();

  let canvasDirty = true;
  let chartsDirty = true;
  let hudDirty = false;
  let lastHudPerf = 0;
  let lastChartPerf = 0;

  let fpsFrames = 0;
  let fpsLastPerf = performance.now();

  const lastDomText = new Map();
  function setTextFast(el, val) {
    if (!el || lastDomText.get(el) === val) return;
    lastDomText.set(el, val);
    el.textContent = val;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function pressureToColor(barg, isDanger, alpha = 1) {
    if (isDanger) {
      return `rgba(239, 68, 68, ${alpha})`;
    }
    const u = clamp(barg / 7.5, 0, 1);
    let r;
    let g;
    let b;
    if (u < 0.5) {
      const k = u * 2;
      r = Math.round(lerp(14, 16, k));
      g = Math.round(lerp(165, 185, k));
      b = Math.round(lerp(233, 129, k));
    } else {
      const k = (u - 0.5) * 2;
      r = Math.round(lerp(16, 245, k));
      g = Math.round(lerp(185, 158, k));
      b = Math.round(lerp(129, 11, k));
    }
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function drawRoundedRect(ctx, x, y, w, h, radii) {
    let rTL = 0;
    let rTR = 0;
    let rBR = 0;
    let rBL = 0;
    if (typeof radii === "number") {
      rTL = rTR = rBR = rBL = radii;
    } else if (Array.isArray(radii)) {
      rTL = radii[0] || 0;
      rTR = radii[1] || 0;
      rBR = radii[2] || 0;
      rBL = radii[3] || 0;
    }
    const maxR = Math.min(Math.abs(w) * 0.5, Math.abs(h) * 0.5);
    rTL = Math.min(rTL, maxR);
    rTR = Math.min(rTR, maxR);
    rBR = Math.min(rBR, maxR);
    rBL = Math.min(rBL, maxR);

    ctx.beginPath();
    ctx.moveTo(x + rTL, y);
    ctx.lineTo(x + w - rTR, y);
    ctx.arcTo(x + w, y, x + w, y + rTR, rTR);
    ctx.lineTo(x + w, y + h - rBR);
    ctx.arcTo(x + w, y + h, x + w - rBR, y + h, rBR);
    ctx.lineTo(x + rBL, y + h);
    ctx.arcTo(x, y + h, x, y + h - rBL, rBL);
    ctx.lineTo(x, y + rTL);
    ctx.arcTo(x, y, x + rTL, y, rTL);
    ctx.closePath();
  }

  function activateTab(targetBtn) {
    tabButtons.forEach(btn => {
      const selected = btn === targetBtn;
      btn.classList.toggle("active", selected);
      btn.setAttribute("aria-selected", String(selected));
      btn.tabIndex = selected ? 0 : -1;
    });
    tabPanels.forEach(panel => {
      panel.hidden = panel.id !== targetBtn.getAttribute("aria-controls");
    });
  }

  tabButtons.forEach((btn, idx) => {
    btn.addEventListener("click", () => activateTab(btn));
    btn.addEventListener("keydown", e => {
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
    if (!canvas) return;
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

  const resizeObserver = new ResizeObserver(entries => {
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

  if (simCanvas && canvasWrap) {
    updateCanvasMetrics(simCanvas);
    resizeObserver.observe(canvasWrap);
  }
  Object.values(chartCanvases).forEach(c => {
    if (!c) return;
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

    ws.onmessage = event => {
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
      setConnectionState("error", "Terputus dari server hidrolika.");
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
    if (
      !frame ||
      !frame.telemetry ||
      !frame.hydraulics ||
      typeof frame.telemetry.v_pipe !== "number"
    ) {
      errorBanner.hidden = false;
      errorMessage.textContent = "Format telemetri backend tidak sesuai. Pastikan server fluida yang berjalan.";
      return;
    }

    if (!canvasLoading.hidden) {
      canvasLoading.hidden = true;
    }

    const prevPhase = latestFrame ? latestFrame.phase : null;
    const prevPreset = latestFrame ? latestFrame.preset : null;

    if (latestFrame && frame.t < latestFrame.t - 0.05) {
      resetRingBuffer();
      flowTravel = 0;
      venturiTravel = 0;
      impellerAngle = 0;
      wavePhase = 0;
    }

    latestFrame = frame;

    const nextPlaying = Boolean(frame.playing);
    if (nextPlaying !== isPlaying) {
      isPlaying = nextPlaying;
      updatePlayButtonUI(isPlaying);
    }

    if (frame.time_scale !== undefined) {
      const tsStr = String(Number(frame.time_scale));
      if (selectTimescale.value !== tsStr && Array.from(selectTimescale.options).some(o => o.value === tsStr)) {
        selectTimescale.value = tsStr;
      }
    }

    if (prevPreset !== frame.preset || frame.active_study_case_id !== activeStudyCaseId) {
      activeStudyCaseId = frame.active_study_case_id || null;
      presetButtons.forEach(btn => {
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
      lastHudPerf = performance.now();
      hudDirty = false;
    }
  }

  function syncSlidersFromConfig(cfg) {
    sliderInputs.forEach(input => {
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
    startup: "Start-up Pompa",
    steady: "Aliran Tunak",
    decelerating: "Deselerasi Aliran",
    stopped: "Aliran Berhenti",
  };

  function updateHudReadouts(frame) {
    const tel = frame.telemetry;
    const hyd = frame.hydraulics;
    const pThroatBara = tel.p_throat_abs_kpa / 100.0;
    const pVapBara = tel.p_vap_kpa / 100.0;

    setTextFast(hudTime, `${frame.t.toFixed(2)} s`);
    setTextFast(hudPhase, phaseLabels[frame.phase] || frame.phase);
    setTextFast(hudPreset, frame.preset);
    setTextFast(hudFluid, `${hyd.nu_cst.toFixed(1)} cSt · ${hyd.rho.toFixed(0)} kg/m³`);
    setTextFast(hudVpipe, `${tel.v_pipe.toFixed(2)} m/s`);

    setTextFast(kpiQ, `${Math.round(tel.Q_m3h).toLocaleString("en-US")} m³/h`);
    setTextFast(
      kpiRe,
      `Target: ${Math.round(tel.Q_target_m3h).toLocaleString("en-US")} m³/h · Re: ${Math.round(tel.Re).toLocaleString("en-US")}`,
    );

    setTextFast(kpiPpump, `${tel.p_pump_barg.toFixed(2)} barg`);
    setTextFast(kpiHpump, `Head Pompa H_p: ${tel.H_pump.toFixed(1)} m`);

    setTextFast(kpiPt101, `${tel.p_pt101_barg.toFixed(2)} barg`);
    const venturiStatus = tel.venturi_cavitation_risk
      ? `KAVITASI LEHER (${pThroatBara.toFixed(2)} <= ${pVapBara.toFixed(2)} bara)`
      : `Δp: ${tel.dp_venturi_kpa.toFixed(1)} kPa · p_leher: ${pThroatBara.toFixed(2)} bara`;
    setTextFast(kpiVenturiDp, venturiStatus);
    kpiVenturiCard.classList.toggle("kpi-alert", Boolean(tel.venturi_cavitation_risk));

    setTextFast(kpiPt102, `${tel.p_pt102_barg.toFixed(2)} barg`);
    const armStatus = tel.arm_cavitation_risk
      ? `VAPOR LOCK (${tel.p_pt102_bara.toFixed(2)} <= ${pVapBara.toFixed(2)} bara)`
      : `p_abs: ${tel.p_pt102_bara.toFixed(2)} bara (Aman)`;
    setTextFast(kpiArmStatus, armStatus);
    kpiArmCard.classList.toggle("kpi-alert", Boolean(tel.arm_cavitation_risk));

    setTextFast(kpiTankerPct, `${tel.tanker_pct.toFixed(1)}%`);
    setTextFast(
      kpiTankerVol,
      `${Math.round(tel.tanker_vol_m3).toLocaleString("en-US")} m³ / ${Math.round(tel.tanker_cap_m3).toLocaleString("en-US")} m³`,
    );

    setTextFast(chartValFlow, `${Math.round(tel.Q_m3h).toLocaleString("en-US")} m³/h`);
    setTextFast(chartValPressure, `${tel.p_pt101_barg.toFixed(2)} / ${tel.p_pt102_barg.toFixed(2)} barg`);
    setTextFast(chartValHgl, `hL: ${tel.hL_total.toFixed(1)} m`);
    setTextFast(chartValLevels, `${tel.tank1_pct.toFixed(1)}% / ${tel.tanker_pct.toFixed(1)}%`);

    const alarms = [];
    if (tel.venturi_cavitation_risk) alarms.push("KAVITASI LEHER VENTURI (PDT-101)");
    if (tel.arm_cavitation_risk) alarms.push("VAPOR LOCK PUNCAK ARM (PT-102)");
    if (tel.surge_active) alarms.push("SURGE TEKANAN (PT-101)");

    if (surgeAlarm) {
      if (alarms.length > 0) {
        setTextFast(alarmText, alarms.join(" · "));
        if (surgeAlarm.hidden) surgeAlarm.hidden = false;
      } else if (!surgeAlarm.hidden) {
        surgeAlarm.hidden = true;
      }
    }
  }

  function setStudyCaseStatus(text, isError = false) {
    scStatusMsg.textContent = text;
    scStatusMsg.classList.toggle("is-error", isError);
  }

  function clearInvalidMarks() {
    scNameInput.removeAttribute("aria-invalid");
    scParamInputs.forEach(input => input.removeAttribute("aria-invalid"));
  }

  function highlightActiveStudyCase() {
    const cards = studyCaseListEl.querySelectorAll(".study-case-card");
    cards.forEach(card => {
      card.classList.toggle("active", card.dataset.caseId === activeStudyCaseId);
    });
  }

  function fillFormFromParams(paramsObj) {
    if (!paramsObj) return;
    scParamInputs.forEach(input => {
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
  studyCaseDialog.addEventListener("click", e => {
    if (e.target === studyCaseDialog) closeCaseDialog();
  });

  function playStudyCase(caseId) {
    const reset = Boolean(chkResetOnPreset.checked);
    if (reset) {
      resetRingBuffer();
      flowTravel = 0;
      venturiTravel = 0;
      impellerAngle = 0;
      wavePhase = 0;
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

    studyCases.forEach(sc => {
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
      specs.textContent = `D=${p.D_pipe ?? 0.6}m · β=${p.beta ?? 0.60} · Pompa=${p.pump_speed_pct ?? 65}% · Arm=${p.arm_angle_deg ?? 72}°`;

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

  studyCaseForm.addEventListener("submit", e => {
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

  function ensureBackgroundCache(w, h, dpr) {
    const key = `${w.toFixed(0)}x${h.toFixed(0)}@${dpr}`;
    if (bgCacheKey === key && cachedGeom) return cachedGeom;

    const minX = -1.5;
    const maxX = 51.5;
    const minY = -5.5;
    const maxY = 26.0;
    const worldW = maxX - minX;
    const worldH = maxY - minY;
    const padPx = 22;
    const scale = Math.min((w - 2 * padPx) / worldW, (h - 2 * padPx) / worldH);
    const cxWorld = 0.5 * (minX + maxX);
    const cyWorld = 0.5 * (minY + maxY);

    const px = (wx, wy) => [w * 0.5 + (wx - cxWorld) * scale, h * 0.5 - (wy - cyWorld) * scale];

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
    for (let gx = 0; gx <= 50; gx += 5) {
      const [sx0, sy0] = px(gx, minY);
      const [sx1, sy1] = px(gx, maxY);
      bgCacheCtx.moveTo(sx0, sy0);
      bgCacheCtx.lineTo(sx1, sy1);
      bgCacheCtx.fillText(`${gx}m`, sx0 + 3, h - 5);
    }
    for (let gy = -5; gy <= 25; gy += 5) {
      const [sx0, sy0] = px(minX, gy);
      const [sx1, sy1] = px(maxX, gy);
      bgCacheCtx.moveTo(sx0, sy0);
      bgCacheCtx.lineTo(sx1, sy1);
      bgCacheCtx.fillText(`${gy}m`, 5, sy0 - 3);
    }
    bgCacheCtx.stroke();

    const [seaL, seaTop] = px(28.0, 0.0);
    const [seaR, seaBot] = px(maxX, minY);
    const seaGrad = bgCacheCtx.createLinearGradient(0, seaTop, 0, seaBot);
    seaGrad.addColorStop(0, "rgba(14, 116, 144, 0.28)");
    seaGrad.addColorStop(1, "rgba(8, 47, 73, 0.55)");
    bgCacheCtx.fillStyle = seaGrad;
    bgCacheCtx.fillRect(seaL, seaTop, seaR - seaL, seaBot - seaTop);

    bgCacheCtx.strokeStyle = "#0284C7";
    bgCacheCtx.lineWidth = 1.4;
    bgCacheCtx.beginPath();
    bgCacheCtx.moveTo(seaL, seaTop);
    bgCacheCtx.lineTo(seaR, seaTop);
    bgCacheCtx.stroke();

    const [jettyL, jettyTop] = px(minX, 0.0);
    const [jettyR, jettyBot] = px(32.5, minY);
    bgCacheCtx.fillStyle = "#111822";
    bgCacheCtx.fillRect(jettyL, jettyTop, jettyR - jettyL, jettyBot - jettyTop);
    bgCacheCtx.strokeStyle = "#2E3F54";
    bgCacheCtx.lineWidth = 1.4;
    bgCacheCtx.beginPath();
    bgCacheCtx.moveTo(jettyL, jettyTop);
    bgCacheCtx.lineTo(jettyR, jettyTop);
    bgCacheCtx.lineTo(jettyR, jettyBot);
    bgCacheCtx.stroke();

    const drawZoneBox = (wx0, wy0, wx1, wy1, label, labelBottom) => {
      const [x0, y0] = px(wx0, wy1);
      const [x1, y1] = px(wx1, wy0);
      bgCacheCtx.strokeStyle = "rgba(148, 163, 184, 0.34)";
      bgCacheCtx.lineWidth = 1.2;
      bgCacheCtx.setLineDash([5, 4]);
      bgCacheCtx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      bgCacheCtx.setLineDash([]);
      bgCacheCtx.fillStyle = "#94A3B8";
      bgCacheCtx.font = "600 10px Inter, system-ui, sans-serif";
      bgCacheCtx.textAlign = "center";
      bgCacheCtx.fillText(label, 0.5 * (x0 + x1), labelBottom ? y1 - 7 : y0 + 13);
      bgCacheCtx.textAlign = "left";
    };

    drawZoneBox(1.2, -3.6, 12.6, 21.0, "STORAGE TANK", true);
    drawZoneBox(23.8, -3.6, 36.8, 21.0, "MARINE LOADING ARMS", true);
    drawZoneBox(37.4, -3.6, 50.2, 22.8, "TANKER SHIP", false);

    bgCacheKey = key;
    cachedGeom = { scale, w, h, px };
    return cachedGeom;
  }

  function buildPolylineMetrics(pts) {
    const segs = [];
    let totalLen = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const x0 = pts[i][0];
      const y0 = pts[i][1];
      const x1 = pts[i + 1][0];
      const y1 = pts[i + 1][1];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      const tx = len > 1e-4 ? dx / len : 1;
      const ty = len > 1e-4 ? dy / len : 0;
      segs.push({ x0, y0, x1, y1, len, start: totalLen, end: totalLen + len, tx, ty, nx: -ty, ny: tx });
      totalLen += len;
    }
    return { segs, totalLen };
  }

  function samplePolyline(metrics, dist, normalOffset) {
    const d = clamp(dist, 0, metrics.totalLen);
    const segs = metrics.segs;
    let s = segs[segs.length - 1];
    for (let i = 0; i < segs.length; i++) {
      if (d <= segs[i].end || i === segs.length - 1) {
        s = segs[i];
        break;
      }
    }
    const frac = s.len > 1e-4 ? (d - s.start) / s.len : 0;
    const x = s.x0 + (s.x1 - s.x0) * frac + s.nx * normalOffset;
    const y = s.y0 + (s.y1 - s.y0) * frac + s.ny * normalOffset;
    return { x, y, tx: s.tx, ty: s.ty };
  }

  function drawHydrodynamicStreamlines(ctx, metrics, travelPx, pipeR, vPipe, reVal, phaseTime) {
    if (metrics.totalLen < 6 || vPipe <= 0.015) return;

    const vNorm = clamp(vPipe / 3.0, 0, 1.5);
    const isTurbulent = reVal >= 2300;
    const outerSpeedRatio = isTurbulent ? 0.86 : 0.56;
    const lanes = [
      { offset: -pipeR * 0.44, speed: outerSpeedRatio, width: 1.15, alpha: 0.52 },
      { offset: 0, speed: 1.0, width: 1.85, alpha: 0.88 },
      { offset: pipeR * 0.44, speed: outerSpeedRatio, width: 1.15, alpha: 0.52 },
    ];

    const streakLen = 5 + vNorm * 19;
    const spacing = Math.max(streakLen + 10, 34 - vNorm * 6);
    const visAlpha = clamp(0.18 + vNorm * 0.78, 0.15, 0.96);

    ctx.lineCap = "round";
    for (let lIdx = 0; lIdx < lanes.length; lIdx++) {
      const lane = lanes[lIdx];
      const laneTravel = travelPx * lane.speed + lIdx * (spacing * 0.37);
      const startOffset = ((laneTravel % spacing) + spacing) % spacing;

      ctx.strokeStyle =
        lIdx === 1
          ? `rgba(241, 245, 249, ${(lane.alpha * visAlpha).toFixed(3)})`
          : `rgba(186, 230, 253, ${(lane.alpha * visAlpha).toFixed(3)})`;
      ctx.lineWidth = lane.width * (0.85 + 0.25 * Math.min(1, vNorm));

      ctx.beginPath();
      for (let d = startOffset - streakLen; d < metrics.totalLen; d += spacing) {
        const d0 = Math.max(0, d);
        const d1 = Math.min(metrics.totalLen, d + streakLen);
        if (d1 - d0 < 1.5) continue;

        const subSteps = 4;
        for (let k = 0; k <= subSteps; k++) {
          const ds = d0 + ((d1 - d0) * k) / subSteps;
          const turbWobble = isTurbulent
            ? Math.sin(ds * 0.14 - phaseTime * 2.4 + lIdx * 2.1) * pipeR * 0.12 * Math.min(1, vNorm)
            : 0;
          const p = samplePolyline(metrics, ds, lane.offset + turbWobble);
          if (k === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
      }
      ctx.stroke();
    }

    const chevSpacing = Math.max(28, 48 - vNorm * 12);
    const chevOffset = ((travelPx % chevSpacing) + chevSpacing) % chevSpacing;
    const chevSize = Math.max(3.0, pipeR * (0.42 + 0.18 * Math.min(1, vNorm)));
    const chevStretch = 1.2 + vNorm * 0.85;
    ctx.fillStyle = `rgba(254, 249, 195, ${clamp(0.22 + vNorm * 0.72, 0.2, 0.95).toFixed(3)})`;

    for (let d = chevOffset; d < metrics.totalLen - 4; d += chevSpacing) {
      const p = samplePolyline(metrics, d, 0);
      const ang = Math.atan2(p.ty, p.tx);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(chevSize * chevStretch, 0);
      ctx.lineTo(-chevSize * 0.85, -chevSize * 0.78);
      ctx.lineTo(-chevSize * 0.3, 0);
      ctx.lineTo(-chevSize * 0.85, chevSize * 0.78);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  function drawSensorCallout(ctx, anchorX, anchorY, boxX, boxY, tag, subLine, alertState) {
    ctx.strokeStyle = alertState === "danger" ? "#EF4444" : alertState === "warn" ? "#F59E0B" : "#475569";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(anchorX, anchorY);
    ctx.lineTo(boxX + 52, boxY + 15);
    ctx.stroke();

    ctx.fillStyle = alertState === "danger" ? "#EF4444" : alertState === "warn" ? "#F59E0B" : "#38BDF8";
    ctx.beginPath();
    ctx.arc(anchorX, anchorY, 3.2, 0, Math.PI * 2);
    ctx.fill();

    const boxW = 106;
    const boxH = 30;
    ctx.fillStyle =
      alertState === "danger"
        ? "rgba(42, 16, 22, 0.94)"
        : alertState === "warn"
          ? "rgba(38, 29, 13, 0.94)"
          : "rgba(17, 23, 32, 0.92)";
    ctx.strokeStyle = alertState === "danger" ? "#EF4444" : alertState === "warn" ? "#F59E0B" : "#3A4C64";
    ctx.lineWidth = 1.2;
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 4);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#A8B6C8";
    ctx.font = "600 9px ui-monospace, Menlo, Consolas, monospace";
    ctx.fillText(tag, boxX + boxW * 0.5, boxY + 11);

    ctx.fillStyle = alertState === "danger" ? "#FCA5A5" : alertState === "warn" ? "#FDE68A" : "#F1F5F9";
    ctx.font = "700 10px ui-monospace, Menlo, Consolas, monospace";
    ctx.fillText(subLine, boxX + boxW * 0.5, boxY + 23);
    ctx.textAlign = "left";
  }

  function renderSimulationCanvas() {
    const st = canvasState.get(simCanvas);
    if (!st) return;
    const { ctx, w, h, dpr } = st;

    if (!latestFrame || !latestFrame.telemetry || !latestFrame.hydraulics) {
      ctx.fillStyle = "#080C11";
      ctx.fillRect(0, 0, w, h);
      return;
    }

    const tel = latestFrame.telemetry;
    const hyd = latestFrame.hydraulics;
    const gVal = latestConfig && typeof latestConfig.g === "number" ? latestConfig.g : 9.81;
    const pTank1Barg = typeof hyd.p_tank1_barg === "number" ? hyd.p_tank1_barg : (hyd.rho * gVal * tel.h1) / 1e5;
    const pTankerBarg = typeof hyd.p_tanker_barg === "number" ? hyd.p_tanker_barg : (hyd.rho * gVal * tel.h2) / 1e5;
    const venturiCav = Boolean(tel.venturi_cavitation_risk);
    const armCav = Boolean(tel.arm_cavitation_risk);
    const vPipe = Math.max(0, tel.v_pipe);
    const vThroat = Math.max(0, tel.v_throat);
    const vNorm = clamp(vPipe / 3.0, 0, 1.5);
    const pipeTravelPx = typeof hyd.s_pipe === "number" ? hyd.s_pipe * 40.0 : flowTravel;
    const throatTravelPx = typeof hyd.s_throat === "number" ? hyd.s_throat * 28.0 : venturiTravel;
    const pumpAngleRad = typeof hyd.theta_pump === "number" ? hyd.theta_pump : impellerAngle;
    const { scale, px } = ensureBackgroundCache(w, h, dpr);

    ctx.drawImage(bgCacheCanvas, 0, 0, w, h);

    const pipeY = 2.2;
    const zShipNozzle = 9.0;

    const tankX0 = 2.6;
    const tankX1 = 11.2;
    const tankY0 = 0.0;
    const tankY1 = 17.5;
    const [txL, tyTop] = px(tankX0, tankY1);
    const [txR, tyBot] = px(tankX1, tankY0);
    const tankW = txR - txL;
    const tankH = tyBot - tyTop;
    const ellRy = Math.max(6, 0.72 * scale);

    ctx.fillStyle = "rgba(23, 32, 44, 0.72)";
    ctx.fillRect(txL, tyTop, tankW, tankH);

    const fillRatioTank = clamp(tel.tank1_pct / 100, 0.02, 0.98);
    const liqTopY = tankY0 + fillRatioTank * (tankY1 - 0.6);
    const [, lyTop] = px(tankX0, liqTopY);

    const oilGrad = ctx.createLinearGradient(0, lyTop, 0, tyBot);
    oilGrad.addColorStop(0, "rgba(217, 119, 6, 0.82)");
    oilGrad.addColorStop(0.55, "rgba(180, 120, 48, 0.76)");
    oilGrad.addColorStop(1, "rgba(14, 116, 144, 0.74)");
    ctx.fillStyle = oilGrad;
    ctx.fillRect(txL + 1, lyTop, tankW - 2, tyBot - lyTop);

    if (vPipe > 0.05) {
      const [outX, outY] = px(tankX1 - 0.2, pipeY);
      const suctionR = tankW * (0.36 + 0.18 * Math.min(1, vNorm));
      const suctionGrad = ctx.createRadialGradient(outX, outY, 2, outX, outY, suctionR);
      suctionGrad.addColorStop(0, `rgba(56, 189, 248, ${(0.22 + 0.34 * Math.min(1, vNorm)).toFixed(2)})`);
      suctionGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
      ctx.fillStyle = suctionGrad;
      ctx.beginPath();
      ctx.arc(outX, outY, suctionR, Math.PI * 0.5, Math.PI * 1.5);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.rect(txL + 2, lyTop + 2, tankW - 4, tyBot - lyTop - 4);
      ctx.clip();
      ctx.strokeStyle = `rgba(186, 230, 253, ${(0.18 + 0.38 * Math.min(1, vNorm)).toFixed(2)})`;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4 + vNorm * 6, 8]);
      ctx.lineDashOffset = -pipeTravelPx * 0.55;
      [-2.2, -0.9, 0.5, 1.8].forEach(offsetY => {
        const sy = outY + offsetY * scale * 0.85;
        ctx.beginPath();
        ctx.moveTo(txL + tankW * 0.25, sy);
        ctx.quadraticCurveTo(txL + tankW * 0.72, sy, outX, outY);
        ctx.stroke();
      });
      ctx.setLineDash([]);
      ctx.restore();
    }

    const tankWaveAmp = vPipe > 0.05 ? 0.5 + Math.min(2.2, vPipe * 0.65) : 0.15;
    const tankWaveY = lyTop + Math.sin(wavePhase * 0.9) * tankWaveAmp;
    ctx.fillStyle = "rgba(245, 158, 11, 0.56)";
    ctx.strokeStyle = "#FBBF24";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0.5 * (txL + txR), tankWaveY, tankW * 0.5 - 1, ellRy * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = "#94A3B8";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(txL, tyTop);
    ctx.lineTo(txL, tyBot);
    ctx.ellipse(0.5 * (txL + txR), tyBot, tankW * 0.5, ellRy, 0, Math.PI, 0, true);
    ctx.lineTo(txR, tyTop);
    ctx.stroke();

    ctx.fillStyle = "#162030";
    ctx.strokeStyle = "#94A3B8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0.5 * (txL + txR), tyTop, tankW * 0.5, ellRy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#F1F5F9";
    ctx.font = "700 11px Inter, system-ui, sans-serif";
    ctx.fillText("TANGKI DARAT", 0.5 * (txL + txR), 0.5 * (lyTop + tyBot) - 6);
    ctx.font = "700 13px ui-monospace, Menlo, Consolas, monospace";
    ctx.fillText(`${tel.tank1_pct.toFixed(1)}%`, 0.5 * (txL + txR), 0.5 * (lyTop + tyBot) + 11);
    ctx.font = "600 9px ui-monospace, Menlo, Consolas, monospace";
    ctx.fillStyle = "#CBD5E1";
    ctx.fillText(`LT-101 · ${pTank1Barg.toFixed(2)} barg`, 0.5 * (txL + txR), tyBot - 8);
    ctx.textAlign = "left";

    const hullX0 = 39.2;
    const hullX1 = 49.4;
    const hullY0 = -1.6;
    const hullY1 = 10.6;
    const [hxL, hyTop] = px(hullX0, hullY1);
    const [hxR, hyBot] = px(hullX1, hullY0);
    const hullW = hxR - hxL;
    const hullH = hyBot - hyTop;

    const [supL, supTop] = px(40.2, 16.5);
    const [supR, supBot] = px(48.4, 10.6);
    ctx.fillStyle = "#1E293B";
    ctx.strokeStyle = "#64748B";
    ctx.lineWidth = 1.6;
    ctx.fillRect(supL, supTop, supR - supL, supBot - supTop);
    ctx.strokeRect(supL, supTop, supR - supL, supBot - supTop);

    const [brL, brTop] = px(39.4, 17.8);
    const [brR, brBot] = px(49.2, 16.5);
    ctx.fillStyle = "#334155";
    ctx.fillRect(brL, brTop, brR - brL, brBot - brTop);
    ctx.strokeRect(brL, brTop, brR - brL, brBot - brTop);

    ctx.fillStyle = "#38BDF8";
    for (let wx = 41.2; wx <= 47.2; wx += 1.5) {
      for (let wy = 12.2; wy <= 14.8; wy += 2.0) {
        const [winX, winY] = px(wx, wy);
        ctx.fillRect(winX - 3, winY - 3, 6, 6);
      }
    }

    ctx.fillStyle = "#111822";
    drawRoundedRect(ctx, hxL, hyTop, hullW, hullH, [4, 4, 16, 16]);
    ctx.fill();

    const fillShip = clamp(tel.tanker_pct / 100, 0.03, 0.96);
    const shipLiqY = hullY0 + fillShip * (hullY1 - hullY0 - 0.5);
    const [, slyTop] = px(hullX0, shipLiqY);

    ctx.save();
    drawRoundedRect(ctx, hxL + 2, hyTop + 2, hullW - 4, hullH - 4, [3, 3, 14, 14]);
    ctx.clip();

    const shipOilGrad = ctx.createLinearGradient(0, slyTop, 0, hyBot);
    shipOilGrad.addColorStop(0, "rgba(217, 119, 6, 0.86)");
    shipOilGrad.addColorStop(1, "rgba(14, 116, 144, 0.76)");
    ctx.fillStyle = shipOilGrad;
    ctx.beginPath();
    ctx.moveTo(hxL, hyBot);
    const waveAmp = 0.35 + Math.min(4.2, vPipe * 1.15);
    for (let i = 0; i <= 28; i++) {
      const fx = hxL + (hullW * i) / 28;
      const dyWave =
        Math.sin(wavePhase + i * 0.5) * waveAmp +
        Math.cos(wavePhase * 1.6 - i * 0.85) * waveAmp * 0.32;
      ctx.lineTo(fx, slyTop + dyWave);
    }
    ctx.lineTo(hxR, hyBot);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(251, 191, 36, 0.72)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i <= 28; i++) {
      const fx = hxL + (hullW * i) / 28;
      const dyWave =
        Math.sin(wavePhase + i * 0.5) * waveAmp +
        Math.cos(wavePhase * 1.6 - i * 0.85) * waveAmp * 0.32;
      if (i === 0) ctx.moveTo(fx, slyTop + dyWave);
      else ctx.lineTo(fx, slyTop + dyWave);
    }
    ctx.stroke();

    const pipeR = Math.max(5.5, 0.44 * scale);
    const [jetX0, jetY0] = px(39.25, zShipNozzle);

    if (vPipe > 0.025) {
      const throwPx = Math.min(hullW * 0.68, 12 + vPipe * 16.5);
      const impactX = Math.min(hxR - 8, jetX0 + throwPx);
      const impactY = Math.max(jetY0 + 6, slyTop);
      const jetWidth = Math.max(2.6, pipeR * (0.45 + 0.78 * Math.min(1.15, vNorm)));

      const drawJetCurve = (wLine, style, dash, dashOff) => {
        ctx.strokeStyle = style;
        ctx.lineWidth = wLine;
        ctx.lineCap = "round";
        if (dash) {
          ctx.setLineDash(dash);
          ctx.lineDashOffset = dashOff;
        }
        ctx.beginPath();
        const steps = 16;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = jetX0 + (impactX - jetX0) * u;
          const y = jetY0 + (impactY - jetY0) * u * u;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        if (dash) ctx.setLineDash([]);
      };

      drawJetCurve(jetWidth + 2, "rgba(217, 119, 6, 0.34)", null, 0);
      drawJetCurve(jetWidth, "rgba(245, 158, 11, 0.90)", null, 0);
      drawJetCurve(
        Math.max(1.6, jetWidth * 0.36),
        `rgba(254, 243, 199, ${clamp(0.4 + vNorm * 0.5, 0.35, 0.95).toFixed(2)})`,
        [5 + vNorm * 7, 7],
        -pipeTravelPx * 1.35,
      );

      for (let r = 0; r < 2; r++) {
        const phaseR = ((pipeTravelPx * 0.42 + r * 9) % 18) / 18;
        const splashRx = (4 + phaseR * (10 + vNorm * 10));
        const splashAlpha = (1 - phaseR) * clamp(0.35 + vNorm * 0.55, 0.25, 0.9);
        ctx.strokeStyle = `rgba(253, 224, 71, ${splashAlpha.toFixed(2)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(impactX, impactY, splashRx, splashRx * 0.28, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      const dropCount = Math.min(7, 2 + Math.floor(vPipe * 1.8));
      ctx.fillStyle = "rgba(251, 191, 36, 0.85)";
      for (let d = 0; d < dropCount; d++) {
        const cycle = ((pipeTravelPx * 0.045 + d * 0.29) % 1 + 1) % 1;
        const dir = d % 2 === 0 ? 1 : -1;
        const spread = (6 + d * 3.2) * Math.min(1.3, 0.5 + vNorm * 0.7);
        const dx = impactX + dir * spread * cycle;
        const jumpH = (7 + vPipe * 3.8) * (4 * cycle * (1 - cycle));
        const dy = impactY - jumpH;
        const rad = Math.max(1.2, (2.2 - cycle * 1.1) * Math.min(1.2, 0.7 + vNorm * 0.4));
        ctx.beginPath();
        ctx.arc(dx, dy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();

    ctx.strokeStyle = "#94A3B8";
    ctx.lineWidth = 2.4;
    drawRoundedRect(ctx, hxL, hyTop, hullW, hullH, [4, 4, 16, 16]);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#F1F5F9";
    ctx.font = "700 10px Inter, system-ui, sans-serif";
    ctx.fillText("TANKER SHIP HULL", 0.5 * (hxL + hxR), hyTop + 18);
    ctx.fillText("FOR OIL STORAGE", 0.5 * (hxL + hxR), hyTop + 31);
    ctx.font = "700 13px ui-monospace, Menlo, Consolas, monospace";
    ctx.fillText(`${tel.tanker_pct.toFixed(1)}%`, 0.5 * (hxL + hxR), hyBot - 18);
    ctx.font = "600 9px ui-monospace, Menlo, Consolas, monospace";
    ctx.fillStyle = "#CBD5E1";
    ctx.fillText(`LT-102 · ${pTankerBarg.toFixed(2)} barg`, 0.5 * (hxL + hxR), hyBot - 6);
    ctx.textAlign = "left";

    const armAngleRad = (hyd.arm_angle_deg * Math.PI) / 180;
    const baseSwivel = [28.2, pipeY];
    const inboardLen = 9.2;
    const apexJoint = [
      baseSwivel[0] + inboardLen * Math.cos(armAngleRad),
      baseSwivel[1] + inboardLen * Math.sin(armAngleRad),
    ];
    const outboardJoint = [37.4, zShipNozzle];
    const nozzleTip = [39.25, zShipNozzle];

    const pipePts = [
      px(11.2, pipeY),
      px(14.5, pipeY),
      px(18.5, pipeY),
      px(21.5, pipeY),
      px(25.2, pipeY),
      px(baseSwivel[0], baseSwivel[1]),
      px(apexJoint[0], apexJoint[1]),
      px(outboardJoint[0], outboardJoint[1]),
      px(nozzleTip[0], nozzleTip[1]),
    ];

    ctx.lineCap = "butt";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = pipeR * 2 + 4;
    ctx.beginPath();
    pipePts.forEach(([pxX, pxY], idx) => {
      if (idx === 0) ctx.moveTo(pxX, pxY);
      else ctx.lineTo(pxX, pxY);
    });
    ctx.stroke();

    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = pipeR * 2 - 1;
    ctx.beginPath();
    pipePts.forEach(([pxX, pxY], idx) => {
      if (idx === 0) ctx.moveTo(pxX, pxY);
      else ctx.lineTo(pxX, pxY);
    });
    ctx.stroke();

    const pThroatGauge = Math.max(0, tel.p_throat_abs_kpa / 100.0 - 1.013);
    const coreGrad = ctx.createLinearGradient(pipePts[0][0], 0, pipePts[pipePts.length - 1][0], 0);
    coreGrad.addColorStop(0.0, pressureToColor(pTank1Barg, false, 0.92));
    coreGrad.addColorStop(0.14, pressureToColor(tel.p_pump_barg, false, 0.94));
    coreGrad.addColorStop(0.24, pressureToColor(tel.p_pt101_barg, tel.surge_active, 0.95));
    coreGrad.addColorStop(0.32, pressureToColor(pThroatGauge, venturiCav, 0.94));
    coreGrad.addColorStop(0.55, pressureToColor(tel.p_pt102_barg + 0.8, false, 0.92));
    coreGrad.addColorStop(0.78, pressureToColor(tel.p_pt102_barg, armCav, 0.92));
    coreGrad.addColorStop(1.0, pressureToColor(0.6 + vNorm * 1.8, false, 0.92));

    ctx.strokeStyle = coreGrad;
    ctx.lineWidth = Math.max(4, pipeR * 1.62);
    ctx.beginPath();
    pipePts.forEach(([pxX, pxY], idx) => {
      if (idx === 0) ctx.moveTo(pxX, pxY);
      else ctx.lineTo(pxX, pxY);
    });
    ctx.stroke();

    const pipeMetrics = buildPolylineMetrics(pipePts);
    drawHydrodynamicStreamlines(ctx, pipeMetrics, pipeTravelPx, pipeR, vPipe, tel.Re, wavePhase);

    const [flangeX, flangeY] = px(nozzleTip[0], nozzleTip[1]);
    ctx.fillStyle = "#334155";
    ctx.strokeStyle = "#94A3B8";
    ctx.lineWidth = 1.5;
    ctx.fillRect(flangeX - 3, flangeY - pipeR - 4, 6, pipeR * 2 + 8);
    ctx.strokeRect(flangeX - 3, flangeY - pipeR - 4, 6, pipeR * 2 + 8);

    const [vInX, vY] = px(18.6, pipeY);
    const [vThX] = px(20.0, pipeY);
    const [vOutX] = px(21.4, pipeY);
    const throatHalf = Math.max(2.6, pipeR * hyd.beta);

    ctx.fillStyle = "#1E293B";
    ctx.strokeStyle = venturiCav ? "#EF4444" : "#94A3B8";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(vInX, vY - pipeR - 2);
    ctx.lineTo(vThX, vY - throatHalf - 2);
    ctx.lineTo(vOutX, vY - pipeR - 2);
    ctx.lineTo(vOutX, vY + pipeR + 2);
    ctx.lineTo(vThX, vY + throatHalf + 2);
    ctx.lineTo(vInX, vY + pipeR + 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(vInX, vY - pipeR + 1);
    ctx.lineTo(vThX, vY - throatHalf + 1);
    ctx.lineTo(vOutX, vY - pipeR + 1);
    ctx.lineTo(vOutX, vY + pipeR - 1);
    ctx.lineTo(vThX, vY + throatHalf - 1);
    ctx.lineTo(vInX, vY + pipeR - 1);
    ctx.closePath();
    ctx.clip();

    const ventGrad = ctx.createLinearGradient(vInX, 0, vOutX, 0);
    ventGrad.addColorStop(0, pressureToColor(tel.p_pt101_barg, false, 0.92));
    ventGrad.addColorStop(0.5, pressureToColor(pThroatGauge, venturiCav, 0.95));
    ventGrad.addColorStop(1, pressureToColor(Math.max(0, tel.p_pt101_barg - 0.5), false, 0.92));
    ctx.fillStyle = ventGrad;
    ctx.fillRect(vInX, vY - pipeR - 2, vOutX - vInX, pipeR * 2 + 4);

    if (vPipe > 0.02) {
      const vThNorm = clamp(vThroat / 8.0, 0, 1.5);
      const dashLen = 4 + vThNorm * 12;
      ctx.strokeStyle = `rgba(254, 249, 195, ${clamp(0.3 + vThNorm * 0.65, 0.25, 0.95).toFixed(2)})`;
      ctx.lineWidth = 1.15;
      ctx.setLineDash([dashLen, 5]);
      ctx.lineDashOffset = -throatTravelPx;
      [-0.72, -0.36, 0, 0.36, 0.72].forEach(lane => {
        ctx.beginPath();
        ctx.moveTo(vInX, vY + lane * (pipeR - 1.5));
        ctx.quadraticCurveTo(vThX, vY + lane * (throatHalf - 1.2), vOutX, vY + lane * (pipeR - 1.5));
        ctx.stroke();
      });
      ctx.setLineDash([]);
    }

    if (venturiCav) {
      for (let b = 0; b < 11; b++) {
        const prog = ((throatTravelPx * 0.02 + b * 0.17) % 1 + 1) % 1;
        const bx = vThX + prog * Math.max(12, vOutX - vThX);
        const by = vY + Math.sin(b * 2.3 + wavePhase * 3.4) * (throatHalf + prog * (pipeR - throatHalf)) * 0.65;
        const br = 1.4 + Math.sin(prog * Math.PI) * 2.2;
        ctx.fillStyle = `rgba(254, 202, 202, ${(0.9 - prog * 0.6).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    const [pumpX, pumpY] = px(14.5, pipeY);
    const pumpR = Math.max(13, 1.15 * scale);
    const pumpActiveFrac = clamp(hyd.pump_speed_pct / 100, 0, 1.1);

    if (pumpActiveFrac > 0.05) {
      const glow = ctx.createRadialGradient(pumpX, pumpY, pumpR * 0.3, pumpX, pumpY, pumpR * 1.45);
      glow.addColorStop(0, `rgba(56, 189, 248, ${(0.22 * pumpActiveFrac).toFixed(2)})`);
      glow.addColorStop(1, "rgba(56, 189, 248, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(pumpX, pumpY, pumpR * 1.45, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#162030";
    ctx.strokeStyle = pumpActiveFrac > 0.02 ? "#38BDF8" : "#64748B";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(pumpX, pumpY, pumpR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = pumpActiveFrac > 0.02 ? "#7DD3FC" : "#64748B";
    ctx.lineWidth = 1.8;
    for (let k = 0; k < 6; k++) {
      const a0 = pumpAngleRad + (k * Math.PI) / 3;
      const aMid = a0 + 0.34;
      const aTip = a0 + 0.16;
      ctx.beginPath();
      ctx.moveTo(pumpX + pumpR * 0.18 * Math.cos(a0), pumpY + pumpR * 0.18 * Math.sin(a0));
      ctx.quadraticCurveTo(
        pumpX + pumpR * 0.52 * Math.cos(aMid),
        pumpY + pumpR * 0.52 * Math.sin(aMid),
        pumpX + pumpR * 0.78 * Math.cos(aTip),
        pumpY + pumpR * 0.78 * Math.sin(aTip),
      );
      ctx.stroke();
    }

    ctx.fillStyle = "#38BDF8";
    ctx.beginPath();
    ctx.arc(pumpX, pumpY, Math.max(2.6, pumpR * 0.2), 0, Math.PI * 2);
    ctx.fill();

    const [valveX, valveY] = px(25.2, pipeY);
    const valveOpenFrac = clamp(hyd.valve_open_pct / 100, 0, 1);
    const closedDepth = (1 - valveOpenFrac) * (pipeR - 1);

    if (closedDepth > 0.5) {
      ctx.fillStyle = valveOpenFrac < 0.12 ? "#EF4444" : "#334155";
      ctx.fillRect(valveX - 2.5, valveY - pipeR + 1, 5, closedDepth);
      ctx.fillRect(valveX - 2.5, valveY + pipeR - 1 - closedDepth, 5, closedDepth);
    }

    ctx.fillStyle = "rgba(30, 41, 59, 0.88)";
    ctx.strokeStyle = valveOpenFrac < 0.12 ? "#EF4444" : "#F59E0B";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(valveX - 9, valveY - 8);
    ctx.lineTo(valveX + 9, valveY + 8);
    ctx.lineTo(valveX + 9, valveY - 8);
    ctx.lineTo(valveX - 9, valveY + 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(valveX, valveY - 8);
    ctx.lineTo(valveX, valveY - 14 - valveOpenFrac * 5);
    ctx.moveTo(valveX - 6, valveY - 14 - valveOpenFrac * 5);
    ctx.lineTo(valveX + 6, valveY - 14 - valveOpenFrac * 5);
    ctx.stroke();

    const drawSwivel = (wx, wy, highlight) => {
      const [sx, sy] = px(wx, wy);
      ctx.fillStyle = "#1E293B";
      ctx.strokeStyle = highlight ? "#F59E0B" : "#CBD5E1";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };
    drawSwivel(baseSwivel[0], baseSwivel[1], false);
    drawSwivel(apexJoint[0], apexJoint[1], armCav);
    drawSwivel(outboardJoint[0], outboardJoint[1], false);

    if (armCav) {
      const [ax, ay] = px(apexJoint[0], apexJoint[1]);
      for (let b = 0; b < 6; b++) {
        const ang = (b / 6) * Math.PI * 2 + wavePhase * 1.4;
        const rad = 5 + ((b * 2.1 + wavePhase * 2) % 7);
        ctx.fillStyle = "rgba(253, 230, 138, 0.78)";
        ctx.beginPath();
        ctx.arc(ax + Math.cos(ang) * rad, ay + Math.sin(ang) * rad * 0.65, 2.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const [pt101X, pt101Y] = px(17.2, pipeY + 0.5);
    drawSensorCallout(
      ctx,
      pt101X,
      pt101Y,
      pt101X - 53,
      pt101Y - 56,
      "PT-101 (Hulu)",
      `${tel.p_pt101_barg.toFixed(2)} barg`,
      tel.surge_active ? "danger" : "normal",
    );

    drawSensorCallout(
      ctx,
      vThX,
      vY + pipeR + 2,
      vThX - 53,
      vY + pipeR + 22,
      "PDT-101 / FT-101",
      `Δp ${tel.dp_venturi_kpa.toFixed(1)} kPa`,
      venturiCav ? "danger" : "normal",
    );

    const [apexPxX, apexPxY] = px(apexJoint[0], apexJoint[1]);
    drawSensorCallout(
      ctx,
      apexPxX,
      apexPxY - 6,
      apexPxX - 53,
      Math.max(44, apexPxY - 56),
      "PT-102 (Puncak Arm)",
      `${tel.p_pt102_barg.toFixed(2)} barg`,
      armCav ? "warn" : "normal",
    );

    ctx.lineCap = "butt";
    ctx.lineJoin = "miter";
  }

  function drawRollingChart(canvas, seriesList, yMinFixed, yMaxFixed, criticalLine) {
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

    const padL = 38;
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
      yMin = Math.min(yMin, 0);
      yMax = Math.max(yMax, criticalLine + 0.5);
    }
    if (!Number.isFinite(yMin) || !Number.isFinite(yMax) || yMax <= yMin) {
      yMin = 0;
      yMax = 1;
    } else if (yMaxFixed === null) {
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
      legendX += s.label.length * 6.2 + 9;
    }
  }

  function drawHglProfileChart(canvas) {
    const st = canvasState.get(canvas);
    if (!st) return;
    const { ctx, w, h } = st;

    ctx.fillStyle = "#080C11";
    ctx.fillRect(0, 0, w, h);

    const pts = latestFrame && latestFrame.telemetry ? latestFrame.telemetry.hgl_profile : null;
    if (!Array.isArray(pts) || pts.length < 2) {
      return;
    }

    const padL = 36;
    const padR = 8;
    const padT = 16;
    const padB = 18;
    const plotW = Math.max(10, w - padL - padR);
    const plotH = Math.max(10, h - padT - padB);

    const xMax = Math.max(1e-6, pts[pts.length - 1].x);
    let yMin = 0;
    let yMax = 35;
    for (const p of pts) {
      if (p.hgl < yMin) yMin = Math.floor(p.hgl - 2);
      if (p.egl > yMax) yMax = Math.ceil(p.egl + 4);
    }
    const ySpan = Math.max(5, yMax - yMin);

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
      ctx.fillText(val.toFixed(0), 4, py + 3);
    }
    ctx.stroke();

    ctx.fillText("0m", padL, h - 4);
    ctx.textAlign = "right";
    ctx.fillText(`${xMax.toFixed(0)}m`, padL + plotW, h - 4);
    ctx.textAlign = "left";

    const plotLine = (key, color, dashed) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      if (dashed) ctx.setLineDash([4, 3]);
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const pxPos = padL + (p.x / xMax) * plotW;
        const pyPos = padT + plotH * (1 - (p[key] - yMin) / ySpan);
        if (idx === 0) ctx.moveTo(pxPos, pyPos);
        else ctx.lineTo(pxPos, pyPos);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    };

    plotLine("hgl", "#38BDF8", false);
    plotLine("egl", "#F59E0B", true);

    ctx.fillStyle = "#38BDF8";
    ctx.fillText("HGL", padL, 11);
    ctx.fillStyle = "#F59E0B";
    ctx.fillText("EGL", padL + 28, 11);
  }

  const flowSeries = [
    { arr: ringQ, label: "Q (m³/h)", color: "#38BDF8", dashed: false },
    { arr: ringQTarget, label: "Target", color: "#94A3B8", dashed: true },
  ];
  const pressureSeries = [
    { arr: ringPt101, label: "PT-101", color: "#38BDF8", dashed: false },
    { arr: ringPt102, label: "PT-102", color: "#F59E0B", dashed: false },
  ];
  const levelSeries = [
    { arr: ringTankPct, label: "Darat", color: "#38BDF8", dashed: false },
    { arr: ringTankerPct, label: "Tanker", color: "#F59E0B", dashed: false },
  ];

  function animationLoop(now) {
    requestAnimationFrame(animationLoop);

    const dtRaf = Math.min(0.1, Math.max(0, (now - lastAnimPerf) / 1000));
    lastAnimPerf = now;

    fpsFrames += 1;
    if (now - fpsLastPerf >= 1000) {
      const fps = Math.round((fpsFrames * 1000) / (now - fpsLastPerf));
      setTextFast(footerFps, `${fps} FPS`);
      fpsFrames = 0;
      fpsLastPerf = now;
    }

    if (latestFrame && latestFrame.telemetry && latestFrame.hydraulics) {
      const tel = latestFrame.telemetry;
      const hyd = latestFrame.hydraulics;
      const scaleMult = latestFrame.time_scale || 1;
      if (isPlaying) {
        flowTravel += Math.max(0, tel.v_pipe) * 40.0 * dtRaf * scaleMult;
        venturiTravel += Math.max(0, tel.v_throat) * 28.0 * dtRaf * scaleMult;
        impellerAngle += (Math.max(0, hyd.pump_speed_pct) / 100) * 14.0 * dtRaf * scaleMult;
        wavePhase += (1.6 + Math.max(0, tel.v_pipe) * 1.4) * dtRaf * scaleMult;
      }

      if (isPlaying || canvasDirty) {
        try {
          renderSimulationCanvas();
        } catch (err) {
          console.error(err);
        }
        canvasDirty = false;
      }
    }

    if (hudDirty && latestFrame && now - lastHudPerf >= 75) {
      updateHudReadouts(latestFrame);
      lastHudPerf = now;
      hudDirty = false;
    }

    if (chartsDirty && now - lastChartPerf >= 66) {
      drawRollingChart(chartCanvases.flow, flowSeries, 0, null, null);
      drawRollingChart(chartCanvases.pressure, pressureSeries, 0, null, null);
      drawHglProfileChart(chartCanvases.hgl);
      drawRollingChart(chartCanvases.levels, levelSeries, 0, 100, null);
      lastChartPerf = now;
      chartsDirty = false;
    }
  }

  btnPlayPause.addEventListener("click", () => {
    sendCommand({ type: "playback", action: isPlaying ? "pause" : "play" });
  });

  function triggerReset() {
    resetRingBuffer();
    flowTravel = 0;
    venturiTravel = 0;
    impellerAngle = 0;
    wavePhase = 0;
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

  presetButtons.forEach(btn => {
    btn.addEventListener("click", () => {
      const preset = btn.dataset.preset;
      const reset = Boolean(chkResetOnPreset.checked);
      if (reset) {
        resetRingBuffer();
        flowTravel = 0;
        venturiTravel = 0;
        impellerAngle = 0;
        wavePhase = 0;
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

  sliderInputs.forEach(input => {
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
    link.download = `mekanika_fluida_t${stamp}s.png`;
    link.href = simCanvas.toDataURL("image/png");
    link.click();
  });

  window.addEventListener("keydown", e => {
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