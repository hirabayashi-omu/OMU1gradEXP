// ============================================================
// ㉜ 炭酸飲料の発泡メカニズム・噴流CFD ＆ ノズルGA最適化
// ============================================================

const PHYS = {
  R: 8.3144626,
  M_CO2: 0.04401,
  P_atm: 101325,       // [Pa]
  rho_w: 998,          // [kg/m^3]
  rho_air: 1.20,       // [kg/m^3]
  g: 9.80665,
  H0_CO2: 3.4e-4,      // 298.15KでのCO2ヘンリー定数 [mol/(m^3·Pa)]
  dH_sol_R: 2400,      // -ΔH_sol / R [K]
  V_bottle: 0.0015,    // 1.5 L [m^3]
  V_liq0: 0.00140      // 初期液量 1.40 L [m^3]
};

const MATERIALS = {
  mentos: {
    name: 'メントス（多孔質＋界面活性）',
    siteDensity: 1.00,
    surfTensionFactor: 0.55, // 界面活性剤で表面張力低下→臨界核半径小
    muStatic: 0.14,
    muDynamic: 0.10,
    color: '#fef08a'
  },
  wood: {
    name: '木製マドラー（多孔質）',
    siteDensity: 0.45,
    surfTensionFactor: 1.00,
    muStatic: 0.62,
    muDynamic: 0.45,
    color: '#d97706'
  },
  plastic: {
    name: 'プラスチック片（滑面）',
    siteDensity: 0.14,
    surfTensionFactor: 1.00,
    muStatic: 0.28,
    muDynamic: 0.12,
    color: '#38bdf8'
  },
  stainless: {
    name: 'ステンレス棒（平滑金属）',
    siteDensity: 0.07,
    surfTensionFactor: 1.00,
    muStatic: 0.72,
    muDynamic: 0.65,
    color: '#94a3b8'
  }
};

const state = {
  running: true,
  dropped: false,
  capMode: 'seal', // 'seal' | 'open' | 'nozzle'
  tempC: 25,
  sugarPct: 0,
  sealPressureMPa: 0.42,
  material: 'mentos',
  mentosCount: 5,

  // ノズル設計変数 (GA自由進化染色体：出口径・長さ・多点流路プロファイル)
  nozzleDiaMm: 12.0,
  nozzleAngleDeg: 25,
  nozzleLenMm: 20,
  nozzleR1: 0.72, // 入口側中間流路比 (0.25..1.15)
  nozzleR2: 0.48, // 出口側中間流路比 (0.18..1.10)
  turbIntensityPct: 3.0,
  showMesh: true,

  // ボトル物理状態
  time: 0,
  V_liq: PHYS.V_liq0,
  C_CO2: 140,          // 溶存CO2濃度 [mol/m^3]
  n_gas: 0.004,        // ヘッドスペース内CO2モル数 [mol]
  n_CO2_init: 0.20,    // 初期全CO2モル数 [mol]
  n_CO2_out: 0.0,      // 累積噴出CO2モル数 [mol]
  P_bottle: PHYS.P_atm,
  voidFrac: 0.0,       // ボイド率 α
  v_exit: 0,
  dP_loss: 0,
  jetHeight: 0,
  maxJetHeight: 0,
  V_puddle: 0,
  puddleRadiusPx: 0,
  jetFlightTimer: 0,
  H_henry: 3.4e-4,
  D_CO2: 1.92e-9,
  sigma_liq: 0.072,
  mu_liq: 0.00089,
  rho_liq: 998,
  r_crit_um: 1.0,
  supersat: 0,

  // 時系列ログ
  history: [],
  // GA状態
  gaRunning: false,
  gaGen: 0,
  gaMaxGen: 28,
  gaPop: [],
  gaBestHistory: [],
  gaAvgHistory: [],
  gaBest: null
};

// 2D 格子CFD (Stam型安定流体)
const CFD = {
  nx: 52,
  ny: 68,
  u: null, v: null, u0: null, v0: null,
  p: null, div: null, dens: null, dens0: null,
  xNorm: null, yNorm: null,
  hFilm: null, qFilm: null, hFilm0: null, qFilm0: null
};

// 粒子プール（ボトル内気泡・ミクロ発泡・メントス）
const bottleBubbles = [];
const microBubbles = [];
const mentosDrops = [];

const el = {};
const canvases = {};
const ctxs = {};
const view = { zoom: 1.0, panX: 0, panY: 0, dragging: false, lastX: 0, lastY: 0 };

// ------------------------------------------------------------
// 初期化
// ------------------------------------------------------------
function init() {
  const ids = [
    'btnMentosDrop', 'btnModeOpen', 'btnModeNozzle', 'btnModeSeal', 'btnPlayPause', 'btnReset', 'btnTheory', 'btnCloseTheory', 'theoryModal',
    'statusBadge', 'heightBadge', 'pressureBadge', 'gaGenBadge',
    'nucleationDesc', 'nozzleDesc',
    'tempSlider', 'tempVal', 'sugarSlider', 'sugarVal', 'sealPressureSlider', 'sealPressureVal',
    'materialSelect', 'mentosCountSlider', 'mentosCountVal',
    'btnRunGA', 'btnStraightNozzle', 'nozzleDiaSlider', 'nozzleDiaVal', 'nozzleAngleSlider', 'nozzleAngleVal',
    'nozzleLenSlider', 'nozzleLenVal', 'turbIntensitySlider', 'turbIntensityVal', 'chkShowMesh',
    'btnZoomIn', 'btnZoomOut', 'btnZoomReset', 'zoomLabel',
    'valHenry', 'valSupersat', 'valViscosity', 'valVelocity', 'valLoss', 'valJetH', 'valMaxJetH', 'gaResultBox',
    'massBalanceBadge', 'valLiqBalance', 'barLiqRem', 'barLiqOut',
    'valCO2Balance', 'barCO2Diss', 'barCO2Head', 'barCO2Out', 'valCO2Detail'
  ];
  ids.forEach(id => { el[id] = document.getElementById(id); });

  ['cfdCanvas', 'nucleationCanvas', 'nozzleCanvas', 'timeChartCanvas', 'gaChartCanvas'].forEach(id => {
    const c = document.getElementById(id);
    if (c) {
      canvases[id] = c;
      ctxs[id] = c.getContext('2d');
    }
  });

  initCFDGrid();
  initMicroBubbles();
  resetBottle();
  bindEvents();
  requestAnimationFrame(loop);
}

function initCFDGrid() {
  const sz = CFD.nx * CFD.ny;
  CFD.u = new Float32Array(sz);
  CFD.v = new Float32Array(sz);
  CFD.u0 = new Float32Array(sz);
  CFD.v0 = new Float32Array(sz);
  CFD.p = new Float32Array(sz);
  CFD.div = new Float32Array(sz);
  CFD.dens = new Float32Array(sz);
  CFD.dens0 = new Float32Array(sz);
  CFD.hFilm = new Float32Array(CFD.nx);
  CFD.qFilm = new Float32Array(CFD.nx);
  CFD.hFilm0 = new Float32Array(CFD.nx);
  CFD.qFilm0 = new Float32Array(CFD.nx);

  // 非均等メッシュ：中心軸 (0.5) とノズル出口 (y=1.0) 周辺を高解像度化 (30D x 15D)
  CFD.xNorm = new Float32Array(CFD.nx + 1);
  const kx = 1.65;
  for (let i = 0; i <= CFD.nx; i++) {
    const xi = (i / CFD.nx) * 2 - 1; // -1..1
    const stretched = Math.sinh(kx * xi) / Math.sinh(kx);
    CFD.xNorm[i] = 0.5 * (1 + stretched);
  }
  CFD.yNorm = new Float32Array(CFD.ny + 1);
  const ky = 1.45;
  for (let j = 0; j <= CFD.ny; j++) {
    const eta = j / CFD.ny; // 0(上空遠方30D)..1(ノズル出口)
    const stretched = 1 - Math.sinh(ky * (1 - eta)) / Math.sinh(ky);
    CFD.yNorm[j] = stretched;
  }
}

function initMicroBubbles() {
  microBubbles.length = 0;
  for (let i = 0; i < 140; i++) {
    microBubbles.push({
      x: 34 + (i % 5) * 4,
      y: 22 + Math.random() * 170,
      r: 0.9 + Math.random() * 1.8,
      attached: true,
      vx: 0,
      vy: 0
    });
  }
  bottleBubbles.length = 0;
  for (let i = 0; i < 420; i++) {
    bottleBubbles.push({
      x: (Math.random() - 0.5) * 16,
      y: 0.92,
      vy: 0.35 + Math.random() * 0.45,
      r: 0.45 + Math.random() * 0.85,
      phase: Math.random() * Math.PI * 2,
      hostIdx: i % 10
    });
  }
}

function henryConstant(tempC, sugarPct = state.sugarPct) {
  const T = tempC + 273.15;
  const w = Math.max(0, Math.min(0.75, (sugarPct || 0) / 100));
  // van 't Hoff式 + スクロース添加によるSechenov溶解度低下効果
  return PHYS.H0_CO2 * Math.exp(PHYS.dH_sol_R * (1 / T - 1 / 298.15)) * Math.exp(-0.35 * w);
}

function liquidTransportProps(tempC, sugarPct = state.sugarPct) {
  const T = tempC + 273.15;
  const w = Math.max(0, Math.min(0.75, (sugarPct || 0) / 100));
  // 純水の密度 ρ_w(T) とスクロース水溶液密度 ρ(w, T) [kg/m^3]
  const rho_wT = 999.84 - 0.067 * tempC - 0.0045 * tempC * tempC;
  const rho = rho_wT * (1 + 0.386 * w + 0.14 * w * w);
  // 表面張力 σ(w, T) [N/m]
  const sigma = Math.max(0.055, 0.07275 * (1 - 0.00215 * (T - 293.15)) * (1 + 0.06 * w));
  // 純水粘度 μ_w(T) (Vogel式) と スクロース水溶液粘度 μ(w, T) (Génotelle 1978 相関式) [Pa·s]
  const mu_w = 2.414e-5 * Math.pow(10, 247.8 / (T - 140));
  const xSuc = (w / 342.3) / (w / 342.3 + (1 - w) / 18.01528);
  const phi = (30 - tempC) / (91 + tempC);
  const muGenoRatio = Math.pow(10, 22.46 * xSuc + phi * 43.1 * Math.pow(xSuc, 1.25));
  const mu = mu_w * muGenoRatio;
  const mu_ref = 2.414e-5 * Math.pow(10, 247.8 / (298.15 - 140));
  // Stokes-Einstein則による液相CO2拡散係数 D_CO2(w, T) [m^2/s]
  const D_CO2 = 1.92e-9 * (T / 298.15) * (mu_ref / mu);
  return { sigma, mu, rho, D_CO2 };
}

function resetBottle() {
  state.dropped = false;
  state.capMode = 'seal';
  state.time = 0;
  state.V_liq = PHYS.V_liq0;
  const props = liquidTransportProps(state.tempC, state.sugarPct);
  state.mu_liq = props.mu;
  state.rho_liq = props.rho;
  state.sigma_liq = props.sigma;
  state.D_CO2 = props.D_CO2;
  state.H_henry = henryConstant(state.tempC, state.sugarPct);
  const P_seal = state.sealPressureMPa * 1e6;
  state.C_CO2 = state.H_henry * P_seal;
  const T = state.tempC + 273.15;
  const V_head = PHYS.V_bottle - state.V_liq;
  state.n_gas = (P_seal * V_head) / (PHYS.R * T);
  state.n_CO2_init = state.C_CO2 * state.V_liq + state.n_gas;
  state.n_CO2_out = 0;
  state.P_bottle = P_seal;
  state.voidFrac = 0;
  state.v_exit = 0;
  state.dP_loss = 0;
  state.jetHeight = 0;
  state.maxJetHeight = 0;
  state.V_puddle = 0;
  state.puddleRadiusPx = 0;
  state.jetFlightTimer = 0;
  state.supersat = 0;
  state.history = [{ t: 0, P: P_seal / 1e6, H: 0, C: state.C_CO2 }];
  mentosDrops.length = 0;
  initCFDGrid();
  syncUI();
}

function spawnMentosDrops() {
  mentosDrops.length = 0;
  for (let i = 0; i < state.mentosCount; i++) {
    mentosDrops.push({
      xOff: (Math.random() - 0.5) * 14, // ボトル中心からの水平位置 [px]
      yRel: -0.08 - i * 0.055,          // 口元上から時間差で落下 (0=液面, 1=底)
      vy: 0.25,
      vx: (Math.random() - 0.5) * 6,
      angle: (Math.random() - 0.5) * 0.6,
      angVel: (Math.random() - 0.5) * 2.5,
      inLiquid: false
    });
  }
}

function bindEvents() {
  if (el.btnMentosDrop) {
    el.btnMentosDrop.addEventListener('click', () => {
      if (!state.dropped) {
        state.dropped = true;
        if (state.capMode === 'seal') state.capMode = 'nozzle';
        spawnMentosDrops();
        syncUI();
      } else {
        resetBottle();
        state.dropped = true;
        state.capMode = 'nozzle';
        spawnMentosDrops();
        syncUI();
      }
    });
  }
  if (el.btnModeOpen) {
    el.btnModeOpen.addEventListener('click', () => {
      state.capMode = 'open';
      syncUI();
    });
  }
  if (el.btnModeNozzle) {
    el.btnModeNozzle.addEventListener('click', () => {
      state.capMode = 'nozzle';
      syncUI();
    });
  }
  if (el.btnModeSeal) {
    el.btnModeSeal.addEventListener('click', () => {
      state.capMode = 'seal';
      syncUI();
    });
  }
  if (el.btnPlayPause) {
    el.btnPlayPause.addEventListener('click', () => {
      state.running = !state.running;
      el.btnPlayPause.textContent = state.running ? '⏸ 停止' : '▶ 再開';
    });
  }
  if (el.btnReset) el.btnReset.addEventListener('click', resetBottle);
  if (el.btnTheory) el.btnTheory.addEventListener('click', () => el.theoryModal.classList.remove('hidden'));
  if (el.btnCloseTheory) el.btnCloseTheory.addEventListener('click', () => el.theoryModal.classList.add('hidden'));
  if (el.theoryModal) {
    el.theoryModal.addEventListener('click', (e) => {
      if (e.target === el.theoryModal) el.theoryModal.classList.add('hidden');
    });
  }

  el.tempSlider.addEventListener('input', () => {
    state.tempC = parseFloat(el.tempSlider.value);
    if (!state.dropped) resetBottle();
    else syncUI();
  });
  if (el.sugarSlider) {
    el.sugarSlider.addEventListener('input', () => {
      state.sugarPct = parseFloat(el.sugarSlider.value);
      if (!state.dropped) resetBottle();
      else syncUI();
    });
  }
  el.sealPressureSlider.addEventListener('input', () => {
    state.sealPressureMPa = parseFloat(el.sealPressureSlider.value);
    if (!state.dropped) resetBottle();
    else syncUI();
  });
  el.materialSelect.addEventListener('change', () => {
    state.material = el.materialSelect.value;
    syncUI();
  });
  el.mentosCountSlider.addEventListener('input', () => {
    state.mentosCount = parseInt(el.mentosCountSlider.value, 10);
    syncUI();
  });
  el.nozzleDiaSlider.addEventListener('input', () => {
    state.nozzleDiaMm = parseFloat(el.nozzleDiaSlider.value);
    updateProfileFromSliders();
    syncUI();
  });
  el.nozzleAngleSlider.addEventListener('input', () => {
    state.nozzleAngleDeg = parseFloat(el.nozzleAngleSlider.value);
    updateProfileFromSliders();
    syncUI();
  });
  el.nozzleLenSlider.addEventListener('input', () => {
    state.nozzleLenMm = parseFloat(el.nozzleLenSlider.value);
    updateProfileFromSliders();
    syncUI();
  });
  if (el.turbIntensitySlider) {
    el.turbIntensitySlider.addEventListener('input', () => {
      state.turbIntensityPct = parseFloat(el.turbIntensitySlider.value);
      syncUI();
    });
  }
  if (el.chkShowMesh) {
    el.chkShowMesh.addEventListener('change', () => {
      state.showMesh = el.chkShowMesh.checked;
    });
  }
  if (el.btnRunGA) {
    el.btnRunGA.addEventListener('click', startGAOptimization);
  }
  if (el.btnStraightNozzle) {
    el.btnStraightNozzle.addEventListener('click', () => {
      state.nozzleDiaMm = 22.0;
      state.nozzleLenMm = 15;
      state.nozzleR1 = 1.0;
      state.nozzleR2 = 1.0;
      el.nozzleDiaSlider.value = 22.0;
      el.nozzleLenSlider.value = 15;
      syncUI();
    });
  }
  bindZoomEvents();
}

function applyZoom(factor, cx, cy) {
  const c = canvases.cfdCanvas;
  if (!c) return;
  const oldZ = view.zoom;
  const newZ = Math.max(1.0, Math.min(6.0, oldZ * factor));
  const px = cx !== undefined ? cx : c.width * 0.36;
  const py = cy !== undefined ? cy : c.height * 0.65;
  view.panX = px - (px - view.panX) * (newZ / oldZ);
  view.panY = py - (py - view.panY) * (newZ / oldZ);
  view.zoom = newZ;
  if (newZ <= 1.001) { view.zoom = 1.0; view.panX = 0; view.panY = 0; }
  if (el.zoomLabel) el.zoomLabel.textContent = `${view.zoom.toFixed(1)}x`;
}

function resetViewZoom() {
  view.zoom = 1.0; view.panX = 0; view.panY = 0;
  if (el.zoomLabel) el.zoomLabel.textContent = '1.0x';
}

function bindZoomEvents() {
  const c = canvases.cfdCanvas;
  if (!c) return;
  if (el.btnZoomIn) el.btnZoomIn.addEventListener('click', () => applyZoom(1.35));
  if (el.btnZoomOut) el.btnZoomOut.addEventListener('click', () => applyZoom(1 / 1.35));
  if (el.btnZoomReset) el.btnZoomReset.addEventListener('click', resetViewZoom);

  c.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = c.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * c.width;
    const cy = ((e.clientY - rect.top) / rect.height) * c.height;
    applyZoom(e.deltaY < 0 ? 1.18 : 1 / 1.18, cx, cy);
  }, { passive: false });

  c.addEventListener('mousedown', (e) => {
    view.dragging = true;
    view.lastX = e.clientX;
    view.lastY = e.clientY;
    c.style.cursor = 'grabbing';
  });
  window.addEventListener('mousemove', (e) => {
    if (!view.dragging) return;
    const rect = c.getBoundingClientRect();
    const sx = c.width / rect.width;
    const sy = c.height / rect.height;
    view.panX += (e.clientX - view.lastX) * sx;
    view.panY += (e.clientY - view.lastY) * sy;
    view.lastX = e.clientX;
    view.lastY = e.clientY;
  });
  window.addEventListener('mouseup', () => {
    if (view.dragging) {
      view.dragging = false;
      c.style.cursor = 'grab';
    }
  });
  c.addEventListener('dblclick', resetViewZoom);
}

function updateProfileFromSliders() {
  const rOutRatio = Math.max(0.11, state.nozzleDiaMm / 22.0);
  // θ=90° で出口径のままのストロー型 (r1 = r2 = rOutRatio)、θ小で緩やかテーパへ連続遷移
  const strawBlend = Math.max(0, Math.min(1, (state.nozzleAngleDeg - 5) / 85));
  const r1Taper = rOutRatio + (1.0 - rOutRatio) * 0.67;
  const r2Taper = rOutRatio + (1.0 - rOutRatio) * 0.33;
  state.nozzleR1 = r1Taper + (rOutRatio - r1Taper) * strawBlend;
  state.nozzleR2 = r2Taper + (rOutRatio - r2Taper) * strawBlend;
}

function syncUI() {
  const styleBtn = (btn, active, bg, bd, fg) => {
    if (!btn) return;
    btn.style.background = active ? bg : '';
    btn.style.borderColor = active ? bd : '';
    btn.style.color = active ? fg : '';
    btn.style.fontWeight = active ? '700' : '';
  };
  styleBtn(el.btnModeOpen,   state.capMode === 'open',   '#e0f2fe', '#0284c7', '#0369a1');
  styleBtn(el.btnModeNozzle, state.capMode === 'nozzle', '#dbeafe', '#2563eb', '#1d4ed8');
  styleBtn(el.btnModeSeal,   state.capMode === 'seal',   '#fef3c7', '#f59e0b', '#b45309');
  el.tempVal.textContent = `${state.tempC} ℃`;
  if (el.sugarVal) {
    const p = liquidTransportProps(state.tempC, state.sugarPct);
    const cp = p.mu * 1000;
    const cpStr = cp >= 100 ? cp.toFixed(0) : (cp >= 10 ? cp.toFixed(1) : cp.toFixed(2));
    el.sugarVal.textContent = `${state.sugarPct} wt% (μ=${cpStr} cP)`;
  }
  el.sealPressureVal.textContent = `${state.sealPressureMPa.toFixed(2)} MPa`;
  el.mentosCountVal.textContent = `${state.mentosCount} 粒`;
  el.nozzleDiaVal.textContent = `${state.nozzleDiaMm.toFixed(1)} mm`;
  el.nozzleAngleVal.textContent = `${state.nozzleAngleDeg}°`;
  el.nozzleLenVal.textContent = `${state.nozzleLenMm} mm`;
  if (el.turbIntensityVal) el.turbIntensityVal.textContent = `${state.turbIntensityPct.toFixed(1)} %`;
  if (el.nozzleDesc) {
    el.nozzleDesc.textContent = `出口 d=${state.nozzleDiaMm.toFixed(1)}mm / 流路比(${state.nozzleR1.toFixed(2)}, ${state.nozzleR2.toFixed(2)}) / L=${state.nozzleLenMm}mm`;
  }
}

// ------------------------------------------------------------
// 物理モデル（ヘンリー則 + 発泡核生成 + 内圧 + 自由形状ノズル損失）
// ------------------------------------------------------------
function nozzleLossCoeff(d_m, theta_deg, L_m, r1 = state.nozzleR1, r2 = state.nozzleR2, v_est = 6.0, mu_liq = state.mu_liq, rho_liq = state.rho_liq) {
  // 多点流路 [r0=1.0(22mm), r1, r2, r3=d/22mm] に沿った急縮小/急拡大剥離損失＋Re依存管摩擦損失
  const r3 = Math.max(0.10, d_m / 0.022);
  const pts = [1.0, r1, r2, r3];
  const ds = L_m / 3;
  const vRef = Math.max(0.5, v_est || 6.0);
  const muEff = Math.max(1e-4, mu_liq || 0.00089);
  const rhoEff = rho_liq || PHYS.rho_w;
  let K_total = 0;
  for (let i = 0; i < 3; i++) {
    const a1 = pts[i] * pts[i];
    const a2 = pts[i + 1] * pts[i + 1];
    const d_seg = Math.max(0.002, 0.022 * 0.5 * (pts[i] + pts[i + 1]));
    const v_seg = vRef * Math.pow(r3 / Math.max(0.1, 0.5 * (pts[i] + pts[i + 1])), 2);
    const Re_seg = Math.max(0.5, (rhoEff * v_seg * d_seg) / muEff);
    const f = Re_seg < 2100 ? (64 / Re_seg) : Math.max(0.024, 0.3164 * Math.pow(Re_seg, -0.25));
    const velRatioSq = Math.pow(r3 / Math.max(0.1, pts[i + 1]), 4); // 出口速度基準への換算

    if (a2 < a1) {
      // 縮小剥離損失（θ=90°ストロー型の急縮小 Kc = 0.5*(1 - a2/a1) と連続一致）
      const ratio = a2 / a1;
      const slope = (pts[i] - pts[i + 1]) * 0.011 / Math.max(0.002, ds);
      K_total += 0.50 * (1 - ratio) * Math.min(1.0, 0.20 + slope * 0.45) * velRatioSq;
    } else if (a2 > a1) {
      // 拡大損失（Borda-Carnot）
      K_total += Math.pow(1 - a1 / a2, 2) * velRatioSq;
    }
    K_total += f * (ds / d_seg) * velRatioSq;
  }
  return K_total;
}

function stepBottlePhysics(dt, simState = state, record = true) {
  const T = simState.tempC + 273.15;
  const sugarPct = simState.sugarPct !== undefined ? simState.sugarPct : state.sugarPct;
  const H = henryConstant(simState.tempC, sugarPct);
  const props = liquidTransportProps(simState.tempC, sugarPct);
  simState.H_henry = H;
  simState.D_CO2 = props.D_CO2;
  simState.sigma_liq = props.sigma;
  simState.mu_liq = props.mu;
  simState.rho_liq = props.rho;

  const mat = MATERIALS[simState.material];
  const d_m = simState.nozzleDiaMm / 1000;
  const L_m = simState.nozzleLenMm / 1000;
  const A_exit = Math.PI * (d_m / 2) ** 2;

  const sub = 5;
  const h = dt / sub;
  for (let s = 0; s < sub; s++) {
    const V_head = Math.max(1e-5, PHYS.V_bottle - simState.V_liq);
    const P_gas = Math.max(PHYS.P_atm, (simState.n_gas * PHYS.R * T) / V_head);
    simState.P_bottle = P_gas;

    const C_eq = H * P_gas;
    const S = Math.max(0, simState.C_CO2 / Math.max(1e-6, C_eq) - 1);
    simState.supersat = S;
    const dP_nuc = Math.max(1e3, S * P_gas);
    const sigma_eff = props.sigma * mat.surfTensionFactor;
    simState.r_crit_um = ((2 * sigma_eff) / dP_nuc) * 1e6;

    const mode = simState.capMode || 'nozzle';
    const isSealed = mode === 'seal';
    const isRemoved = mode === 'open';
    if ((simState.dropped || isRemoved) && simState.V_liq > 0.00015) {
      // 核生成・脱気速度 [mol/s]（メントス投入時は多孔質触媒発泡、未投入で開栓時は微弱な自然発泡）
      const diffRatio = props.D_CO2 / 1.92e-9;
      const sigmaRatioSq = Math.pow(0.072 / props.sigma, 2);
      const catFactor = simState.dropped
        ? (mat.siteDensity / mat.surfTensionFactor) * (0.45 + 0.16 * simState.mentosCount)
        : 0.04;
      const degasRate = 0.022 * catFactor * diffRatio * sigmaRatioSq * S * (simState.V_liq / PHYS.V_liq0);
      const dn = Math.min(degasRate * h, Math.max(0, (simState.C_CO2 - C_eq) * simState.V_liq));

      simState.C_CO2 -= dn / simState.V_liq;
      simState.n_gas += dn;

      // ボトル内ボイド率 α（気泡膨張：ボイルの法則により内圧上昇時は圧縮）
      const targetVoid = simState.dropped
        ? Math.min(0.45, 0.22 * catFactor * Math.min(2.0, S) * 0.35 * (PHYS.P_atm / P_gas))
        : Math.min(0.04, 0.015 * Math.min(2.0, S) * (PHYS.P_atm / P_gas));
      simState.voidFrac += (targetVoid - simState.voidFrac) * Math.min(1, h * 5);

      if (isSealed) {
        // 密閉栓装着中：流出ゼロ、発生したCO2がヘッドスペースへ蓄積し平衡圧 P_eq = C_CO2 / H へ連続収束
        simState.v_exit = 0;
        simState.dP_loss = 0;
        simState.jetHeight = 0;
        simState.jetFlightTimer = 0;
      } else {
        // ノズル装着(開)または密閉栓外し(22mm開放)：圧が外気へ逃げ、投入済みなら噴出
        const d_eff = isRemoved ? 0.022 : d_m;
        const A_eff = isRemoved ? (Math.PI * 0.011 * 0.011) : A_exit;
        const dP = Math.max(0, P_gas - PHYS.P_atm);
        const K_loss = isRemoved
          ? 0.05
          : nozzleLossCoeff(d_m, simState.nozzleAngleDeg, L_m, simState.nozzleR1, simState.nozzleR2, simState.v_exit || 4.0, props.mu, props.rho);
        const rho_mix = (1 - simState.voidFrac) * props.rho + simState.voidFrac * 2.0;

        const v_exit = simState.dropped ? Math.sqrt((2 * dP) / (rho_mix * (1 + K_loss))) : 0;
        simState.v_exit = v_exit;
        simState.dP_loss = simState.dropped ? dP * (K_loss / (1 + K_loss)) : 0;

        if (simState.dropped) {
          const Q_vol = A_eff * v_exit;
          const dV_liq = Math.min(simState.V_liq - 0.0001, Q_vol * (1 - simState.voidFrac) * h * 0.65);
          simState.V_liq -= dV_liq;
          simState.n_CO2_out = (simState.n_CO2_out || 0) + dV_liq * simState.C_CO2;
        }

        // CO2気相の圧縮性等エントロピー流出（γ=1.29, 臨界圧力比でチョーク判定）＋スリップ比 S_slip
        const gamma = 1.29;
        const pCritRatio = Math.pow(2 / (gamma + 1), gamma / (gamma - 1)); // ≈0.547
        const rp = Math.max(pCritRatio, PHYS.P_atm / Math.max(PHYS.P_atm, P_gas));
        const Cd_noz = 1 / Math.sqrt(1 + K_loss);
        const u_gas_comp = Cd_noz * Math.sqrt(
          ((2 * gamma) / (gamma - 1)) * (PHYS.R * T / PHYS.M_CO2) * Math.max(0, 1 - Math.pow(rp, (gamma - 1) / gamma))
        );
        const S_slip = 1.35 + 1.8 * simState.voidFrac;
        const alpha_eff = simState.dropped
          ? Math.max(0.08, (simState.voidFrac * S_slip) / (1 + simState.voidFrac * (S_slip - 1)))
          : 1.0;
        const u_gas_eff = simState.dropped ? Math.min(u_gas_comp, S_slip * v_exit) : u_gas_comp;
        const gasLeak = (P_gas / (PHYS.R * T)) * (A_eff * alpha_eff * u_gas_eff) * h * 1.45;
        const n_atm_min = (PHYS.P_atm * (PHYS.V_bottle - simState.V_liq)) / (PHYS.R * T);
        const n_gas_next = Math.max(n_atm_min, simState.n_gas - gasLeak);
        simState.n_CO2_out = (simState.n_CO2_out || 0) + Math.max(0, simState.n_gas - n_gas_next);
        simState.n_gas = n_gas_next;

        if (simState.dropped) {
          const I_turb = (simState.turbIntensityPct || 3.0) / 100;
          const dragTerm = 0.085 * (1 + 5.0 * I_turb) * (PHYS.rho_air / rho_mix) * (v_exit * v_exit) / (PHYS.g * Math.max(0.002, d_eff));
          const H_jet = (v_exit * v_exit) / (2 * PHYS.g * (1 + dragTerm));
          simState.jetHeight = H_jet;
          if (H_jet > simState.maxJetHeight) simState.maxJetHeight = H_jet;

          const totalOutLiq = Math.max(0, PHYS.V_liq0 - simState.V_liq);
          simState.jetFlightTimer = (simState.jetFlightTimer || 0) + h;
          const tFlight = Math.max(1.2, 2.0 * Math.sqrt((2 * Math.max(0.5, H_jet)) / PHYS.g));
          if (simState.jetFlightTimer >= tFlight) {
            simState.V_puddle += (totalOutLiq - simState.V_puddle) * Math.min(1, h / 1.4);
            simState.puddleRadiusPx = Math.min(145, Math.sqrt(simState.V_puddle / PHYS.V_liq0) * 140);
          }
        } else {
          simState.jetHeight = 0;
        }
      }
    } else {
      simState.v_exit = 0;
      simState.dP_loss = 0;
      simState.jetHeight = 0;
      simState.voidFrac *= 0.92;
      if (!isSealed && (simState.dropped || isRemoved) && P_gas > PHYS.P_atm) {
        const A_eff = isRemoved ? (Math.PI * 0.011 * 0.011) : A_exit;
        const K_loss = isRemoved ? 0.05 : nozzleLossCoeff(d_m, simState.nozzleAngleDeg, L_m, simState.nozzleR1, simState.nozzleR2, 4.0, props.mu, props.rho);
        const gamma = 1.29;
        const pCritRatio = Math.pow(2 / (gamma + 1), gamma / (gamma - 1));
        const rp = Math.max(pCritRatio, PHYS.P_atm / P_gas);
        const u_gas_comp = (1 / Math.sqrt(1 + K_loss)) * Math.sqrt(
          ((2 * gamma) / (gamma - 1)) * (PHYS.R * T / PHYS.M_CO2) * Math.max(0, 1 - Math.pow(rp, (gamma - 1) / gamma))
        );
        const gasLeak = (P_gas / (PHYS.R * T)) * (A_eff * u_gas_comp) * h * 1.45;
        const n_atm_min = (PHYS.P_atm * (PHYS.V_bottle - simState.V_liq)) / (PHYS.R * T);
        const n_gas_next = Math.max(n_atm_min, simState.n_gas - gasLeak);
        simState.n_CO2_out = (simState.n_CO2_out || 0) + Math.max(0, simState.n_gas - n_gas_next);
        simState.n_gas = n_gas_next;
      }
      const totalOutLiq = Math.max(0, PHYS.V_liq0 - simState.V_liq);
      if ((simState.jetFlightTimer || 0) >= 1.2) {
        simState.V_puddle += (totalOutLiq - simState.V_puddle) * Math.min(1, h / 1.4);
        simState.puddleRadiusPx = Math.min(145, Math.sqrt(simState.V_puddle / PHYS.V_liq0) * 140);
      }
    }
    simState.time += h;
  }

  if (record && (simState.history.length === 0 || simState.time - simState.history[simState.history.length - 1].t >= 0.08)) {
    simState.history.push({
      t: simState.time,
      P: simState.P_bottle / 1e6,
      H: simState.jetHeight,
      C: simState.C_CO2
    });
    if (simState.history.length > 160) simState.history.shift();
  }
}

// ------------------------------------------------------------
// 2D 格子 CFD ソルバー（Stam Stable Fluids 簡易版）
// ------------------------------------------------------------
function stepCFD(dt) {
  const nx = CFD.nx, ny = CFD.ny;
  const idx = (i, j) => i + j * nx;

  // ノズル出口（下端中央）に速度指定＋乱流強度I (1-5%) を注入（k-ω SST 境界条件）
  const I_turb = state.turbIntensityPct / 100;
  const cx = Math.floor(nx / 2);
  const halfW = state.nozzleDiaMm > 14 ? 1 : 0;
  const vScale = Math.min(28.0, 4.5 + Math.sqrt(Math.max(0, state.jetHeight)) * 7.8);
  const fillAlpha = Math.min(1.0, 0.78 + (state.nozzleDiaMm / 22) * 0.22);
  const injectInlet = () => {
    if (state.v_exit <= 0.2) return;
    for (let i = cx - halfW; i <= cx + halfW; i++) {
      if (i > 1 && i < nx - 2) {
        const turbFluct = (Math.random() - 0.5) * 0.25 * I_turb * vScale;
        CFD.u[idx(i, ny - 3)] += turbFluct;
        CFD.v[idx(i, ny - 3)] = -vScale * (1 + (Math.random() - 0.5) * 0.5 * I_turb);
        CFD.v[idx(i, ny - 4)] = -vScale * 0.98;
        CFD.v[idx(i, ny - 5)] = -vScale * 0.96;
        CFD.dens[idx(i, ny - 3)] = fillAlpha;
        CFD.dens[idx(i, ny - 4)] = fillAlpha;
        CFD.dens[idx(i, ny - 5)] = fillAlpha * 0.98;
      }
    }
  };
  injectInlet();

  // k-ω SST 渦粘性拡散＋実スケール座標(groundY基準)に厳密整合した重力・傘状広がり・VOF保持
  const nut_factor = 0.005 + 0.14 * I_turb;
  const groundY = 434, pxPerM = 48.0, nozY = groundY - 16 - 3, cfdY = 20, cfdH = nozY - cfdY;
  const targetH = Math.max(0.42, state.jetHeight);
  for (let j = 1; j < ny - 1; j++) {
    const yPx = cfdY + 0.5 * (CFD.yNorm[j] + CFD.yNorm[j + 1]) * cfdH;
    const yMeters = (groundY - yPx) / pxPerM;
    const aboveJet = yMeters > targetH;
    const nearTip = yMeters > targetH * 0.84 && yMeters <= targetH * 1.04;
    for (let i = 1; i < nx - 1; i++) {
      const k = idx(i, j);
      const lapU = 0.25 * (CFD.u[idx(i - 1, j)] + CFD.u[idx(i + 1, j)] + CFD.u[idx(i, j - 1)] + CFD.u[idx(i, j + 1)]) - CFD.u[k];
      const lapV = 0.25 * (CFD.v[idx(i - 1, j)] + CFD.v[idx(i + 1, j)] + CFD.v[idx(i, j - 1)] + CFD.v[idx(i, j + 1)]) - CFD.v[k];
      const hasLiquid = CFD.dens[k] > 0.04;
      const gravPull = hasLiquid ? (aboveJet ? 30.0 : (nearTip ? 6.0 : 0.10)) * dt : 0;
      const damp = hasLiquid ? (aboveJet ? 0.72 : 0.998) : (yMeters > targetH * 1.06 ? 0.72 : 0.88);
      CFD.u[k] = (CFD.u[k] + nut_factor * lapU) * damp;
      CFD.v[k] = (CFD.v[k] + nut_factor * lapV) * damp + gravPull;

      // 頂点付近の液相は連続の式により左右へ傘状に広がって重力落下する
      if (hasLiquid && nearTip && i !== cx) {
        const dir = i < cx ? -1 : 1;
        CFD.u[k] += dir * 1.8 * dt * Math.min(2.5, Math.abs(CFD.v[k]) * 0.2 + 0.8);
      }

      // 床面近傍 (j >= ny - 3) では落下フラックスを受け取りつつ過度な蓄積を防ぐ
      if (j >= ny - 3) {
        CFD.dens[k] = Math.min(1.0, CFD.dens[k] * 0.95);
      } else if (aboveJet) {
        CFD.dens[k] *= 0.35;
      } else {
        // 界面圧縮（MULES的シャープ化）：液柱コアを濃く保ち、希薄な霧を消す
        const a = CFD.dens[k];
        CFD.dens[k] = a > 0.15 ? Math.min(1.0, a * 1.02) : a * 0.82;
      }
    }
  }

  // 床面非透過壁境界条件 (v=0) により衝突圧力で左右へ広がる流れを生成
  for (let i = 0; i < nx; i++) {
    CFD.v[idx(i, ny - 1)] = 0;
    CFD.v[idx(i, 0)] = 0;
  }

  // --- 1D 浅水方程式（床面1列：落下液相フラックス α*v 流入 + 自重広がり + 底面摩擦） ---
  stepShallowWaterFloor(dt);

  // 射影法 (発散除去で渦・巻き込みを生成)
  for (let j = 1; j < ny - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      CFD.div[idx(i, j)] = -0.5 * (
        (CFD.u[idx(i + 1, j)] - CFD.u[idx(i - 1, j)]) / nx +
        (CFD.v[idx(i, j + 1)] - CFD.v[idx(i, j - 1)]) / ny
      );
      CFD.p[idx(i, j)] = 0;
    }
  }
  for (let k = 0; k < 12; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        CFD.p[idx(i, j)] = (CFD.div[idx(i, j)] +
          CFD.p[idx(i - 1, j)] + CFD.p[idx(i + 1, j)] +
          CFD.p[idx(i, j - 1)] + CFD.p[idx(i, j + 1)]) * 0.25;
      }
    }
  }
  for (let j = 1; j < ny - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      CFD.u[idx(i, j)] -= 0.5 * nx * (CFD.p[idx(i + 1, j)] - CFD.p[idx(i - 1, j)]);
      CFD.v[idx(i, j)] -= 0.5 * ny * (CFD.p[idx(i, j + 1)] - CFD.p[idx(i, j - 1)]);
    }
  }

  // 移流 (4サブステップ分割＋非均等メッシュの局所セル幅考慮 Semi-Lagrangian で連続液柱を保持)
  const advSub = 4;
  const adt = dt / advSub;
  for (let sub = 0; sub < advSub; sub++) {
    injectInlet();
    CFD.u0.set(CFD.u);
    CFD.v0.set(CFD.v);
    CFD.dens0.set(CFD.dens);
    const isLast = sub === advSub - 1;
    for (let j = 1; j < ny - 1; j++) {
      const dyCell = Math.max(0.32, (CFD.yNorm[j + 1] - CFD.yNorm[j]) * ny);
      const yPx = cfdY + 0.5 * (CFD.yNorm[j] + CFD.yNorm[j + 1]) * cfdH;
      const yMeters = (groundY - yPx) / pxPerM;
      const excess = yMeters - targetH;
      const capFactor = (isLast && excess > 0) ? Math.max(0.0, 1.0 - excess * 4.5) : 1.0;
      for (let i = 1; i < nx - 1; i++) {
        const dxCell = Math.max(0.32, (CFD.xNorm[i + 1] - CFD.xNorm[i]) * nx);
        let x = i - (adt * nx * 0.45 * CFD.u0[idx(i, j)]) / dxCell;
        let y = j - (adt * ny * 0.65 * CFD.v0[idx(i, j)]) / dyCell;
        x = Math.max(0.5, Math.min(nx - 1.5, x));
        y = Math.max(0.5, Math.min(ny - 1.5, y));
        const i0 = Math.floor(x), j0 = Math.floor(y);
        const s1 = x - i0, s0 = 1 - s1;
        const t1 = y - j0, t0 = 1 - t1;
        const bilerp = (arr) =>
          s0 * (t0 * arr[idx(i0, j0)] + t1 * arr[idx(i0, j0 + 1)]) +
          s1 * (t0 * arr[idx(i0 + 1, j0)] + t1 * arr[idx(i0 + 1, j0 + 1)]);
        CFD.u[idx(i, j)] = bilerp(CFD.u0);
        CFD.v[idx(i, j)] = bilerp(CFD.v0);
        CFD.dens[idx(i, j)] = bilerp(CFD.dens0) * capFactor;
      }
    }
  }
}

// ------------------------------------------------------------
// 1D 浅水方程式ソルバー（床面液膜：落下フラックス流入＋静水圧自重広がり＋床摩擦）
// ------------------------------------------------------------
function stepShallowWaterFloor(dt) {
  const nx = CFD.nx;
  const idx = (i, j) => i + j * nx;
  const wDomainM = 3.75; // 領域幅 [m]
  const gEff = 9.81;
  const subSteps = 4;
  const hdt = dt / subSteps;

  for (let s = 0; s < subSteps; s++) {
    CFD.hFilm0.set(CFD.hFilm);
    CFD.qFilm0.set(CFD.qFilm);

    for (let i = 1; i < nx - 1; i++) {
      const dx = Math.max(0.02, (CFD.xNorm[i + 1] - CFD.xNorm[i]) * wDomainM);
      const hL = CFD.hFilm0[i - 1], hC = CFD.hFilm0[i], hR = CFD.hFilm0[i + 1];
      const qL = CFD.qFilm0[i - 1], qC = CFD.qFilm0[i], qR = CFD.qFilm0[i + 1];

      // 上空CFDからの落下液相フラックス α * v (下向き v > 0.05 のときのみ流入)
      const alphaAir = CFD.dens[idx(i, CFD.ny - 3)];
      const vyAir = CFD.v[idx(i, CFD.ny - 3)];
      const fallFlux = (alphaAir > 0.02 && vyAir > 0.06 && state.jetFlightTimer >= 1.1)
        ? alphaAir * vyAir * 0.0022
        : 0;

      // 有限体積法フラックス (Lax-Friedrichs型安定化 + 静水圧 0.5*g*h^2)
      const fluxH_L = 0.5 * (qL + qC) - 0.5 * (dx / Math.max(0.002, hdt)) * 0.12 * (hC - hL);
      const fluxH_R = 0.5 * (qC + qR) - 0.5 * (dx / Math.max(0.002, hdt)) * 0.12 * (hR - hC);
      let hNew = hC - (hdt / dx) * (fluxH_R - fluxH_L) + fallFlux * hdt;
      if (hNew < 1e-6) hNew = 0;

      const mom = (h, q) => (h > 1e-5 ? (q * q) / h + 0.5 * gEff * h * h : 0);
      const fluxQ_L = 0.5 * (mom(hL, qL) + mom(hC, qC)) - 0.5 * (dx / Math.max(0.002, hdt)) * 0.14 * (qC - qL);
      const fluxQ_R = 0.5 * (mom(hC, qC) + mom(hR, qR)) - 0.5 * (dx / Math.max(0.002, hdt)) * 0.14 * (qR - qC);
      let qNew = qC - (hdt / dx) * (fluxQ_R - fluxQ_L);

      // 床面粘性・底面摩擦（粘度依存・濡れ先端では停止）
      if (hNew > 1e-5) {
        const muRatio = Math.min(40, Math.max(1.0, (state.mu_liq || 0.001) / 0.001));
        const friction = 1 + hdt * (3.5 + (0.015 * Math.sqrt(muRatio)) / Math.max(1e-4, hNew));
        qNew /= friction;
      } else {
        qNew = 0;
      }

      CFD.hFilm[i] = Math.min(0.06, hNew);
      CFD.qFilm[i] = qNew;
    }
    // 左右端は自由流出/壁
    CFD.hFilm[0] = CFD.hFilm[1] * 0.5;
    CFD.hFilm[nx - 1] = CFD.hFilm[nx - 2] * 0.5;
    CFD.qFilm[0] = 0;
    CFD.qFilm[nx - 1] = 0;
  }
}

// ------------------------------------------------------------
// 遺伝的アルゴリズム (GA) によるノズル形状最適化
// ------------------------------------------------------------
function evaluateNozzle(diaMm, angleDeg, lenMm, r1 = 0.72, r2 = 0.48) {
  const sim = {
    dropped: true,
    capMode: 'nozzle',
    tempC: state.tempC,
    sugarPct: state.sugarPct,
    sealPressureMPa: state.sealPressureMPa,
    material: state.material,
    mentosCount: state.mentosCount,
    nozzleDiaMm: diaMm,
    nozzleAngleDeg: angleDeg,
    nozzleLenMm: lenMm,
    nozzleR1: r1,
    nozzleR2: r2,
    time: 0,
    V_liq: PHYS.V_liq0,
    C_CO2: henryConstant(state.tempC, state.sugarPct) * (state.sealPressureMPa * 1e6),
    n_gas: (PHYS.P_atm * (PHYS.V_bottle - PHYS.V_liq0)) / (PHYS.R * (state.tempC + 273.15)),
    P_bottle: PHYS.P_atm,
    voidFrac: 0,
    v_exit: 0,
    dP_loss: 0,
    jetHeight: 0,
    maxJetHeight: 0,
    H_henry: 0,
    supersat: 0,
    history: []
  };
  for (let i = 0; i < 65; i++) {
    stepBottlePhysics(0.1, sim, false);
  }
  return sim.maxJetHeight;
}

function startGAOptimization() {
  state.gaRunning = true;
  state.gaGen = 0;
  state.gaBestHistory = [];
  state.gaAvgHistory = [];
  state.gaBest = null;

  const popSize = 26;
  state.gaPop = [];
  for (let i = 0; i < popSize; i++) {
    const ind = {
      d: 2.5 + Math.random() * 19.5,
      theta: 5 + Math.random() * 85,
      L: 2 + Math.random() * 148,
      r1: 0.25 + Math.random() * 0.90,
      r2: 0.18 + Math.random() * 0.92,
      fit: 0
    };
    ind.fit = evaluateNozzle(ind.d, ind.theta, ind.L, ind.r1, ind.r2);
    state.gaPop.push(ind);
  }
  el.btnRunGA.disabled = true;
  el.btnRunGA.textContent = '🧬 最適化中...';
}

function stepGA() {
  if (!state.gaRunning) return;
  const pop = state.gaPop;
  pop.sort((a, b) => b.fit - a.fit);
  const best = pop[0];
  const avg = pop.reduce((s, x) => s + x.fit, 0) / pop.length;
  state.gaBestHistory.push(best.fit);
  state.gaAvgHistory.push(avg);
  state.gaBest = { ...best };

  // 現在探索中の最良形状をノズル表示にリアルタイム反映
  state.nozzleDiaMm = Math.round(best.d * 2) / 2;
  state.nozzleAngleDeg = Math.round(best.theta);
  state.nozzleLenMm = Math.round(best.L);
  state.nozzleR1 = best.r1;
  state.nozzleR2 = best.r2;
  el.nozzleDiaSlider.value = state.nozzleDiaMm;
  el.nozzleAngleSlider.value = state.nozzleAngleDeg;
  el.nozzleLenSlider.value = state.nozzleLenMm;
  syncUI();

  state.gaGen++;
  el.gaGenBadge.textContent = `世代 ${state.gaGen}/${state.gaMaxGen} (H=${best.fit.toFixed(2)}m)`;

  if (state.gaGen >= state.gaMaxGen) {
    state.gaRunning = false;
    el.btnRunGA.disabled = false;
    el.btnRunGA.textContent = '🚀 GA最適化を実行';
    const hStraight = evaluateNozzle(22.0, 0, 15, 1.0, 1.0);
    const gainPct = hStraight > 0 ? ((best.fit - hStraight) / hStraight) * 100 : 0;
    el.gaResultBox.innerHTML = `✅ <strong>GA最適ノズル進化完了！</strong><br>`
      + `出口径 <b>${state.nozzleDiaMm.toFixed(1)} mm</b> / 長さ <b>${state.nozzleLenMm} mm</b> / 流路比(${best.r1.toFixed(2)}, ${best.r2.toFixed(2)})<br>`
      + `予測最大高さ：<b>${best.fit.toFixed(2)} m</b>（直管22mm: ${hStraight.toFixed(2)} m 比 <b>+${gainPct.toFixed(1)}%</b>）`;
    return;
  }

  // 次世代生成（エリート2体 + トーナメント選択 + BLX-α交叉 + 突然変異）
  const next = [{ ...pop[0] }, { ...pop[1] }];
  const pick = () => {
    const a = pop[Math.floor(Math.random() * pop.length)];
    const b = pop[Math.floor(Math.random() * pop.length)];
    return a.fit > b.fit ? a : b;
  };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  while (next.length < pop.length) {
    const p1 = pick(), p2 = pick();
    const child = {
      d: 0.5 * (p1.d + p2.d) + (Math.random() - 0.5) * Math.abs(p1.d - p2.d) * 1.1,
      theta: 0.5 * (p1.theta + p2.theta) + (Math.random() - 0.5) * Math.abs(p1.theta - p2.theta) * 1.1,
      L: 0.5 * (p1.L + p2.L) + (Math.random() - 0.5) * Math.abs(p1.L - p2.L) * 1.1,
      r1: 0.5 * (p1.r1 + p2.r1) + (Math.random() - 0.5) * Math.abs(p1.r1 - p2.r1) * 1.1,
      r2: 0.5 * (p1.r2 + p2.r2) + (Math.random() - 0.5) * Math.abs(p1.r2 - p2.r2) * 1.1,
      fit: 0
    };
    if (Math.random() < 0.25) child.d += (Math.random() - 0.5) * 4.0;
    if (Math.random() < 0.25) child.theta += (Math.random() - 0.5) * 12;
    if (Math.random() < 0.25) child.L += (Math.random() - 0.5) * 28;
    if (Math.random() < 0.25) child.r1 += (Math.random() - 0.5) * 0.28;
    if (Math.random() < 0.25) child.r2 += (Math.random() - 0.5) * 0.28;
    child.d = clamp(child.d, 2.5, 22.0);
    child.theta = clamp(child.theta, 5, 90);
    child.L = clamp(child.L, 2, 150);
    child.r1 = clamp(child.r1, 0.22, 1.15);
    child.r2 = clamp(child.r2, 0.15, 1.10);
    child.fit = evaluateNozzle(child.d, child.theta, child.L, child.r1, child.r2);
    next.push(child);
  }
  state.gaPop = next;
}

// ------------------------------------------------------------
// 描画
// ------------------------------------------------------------
function drawCFDScene(dt) {
  const ctx = ctxs.cfdCanvas;
  const W = canvases.cfdCanvas.width;
  const H = canvases.cfdCanvas.height;
  ctx.clearRect(0, 0, W, H);

  // 空背景
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#e0f2fe');
  sky.addColorStop(0.68, '#f8fafc');
  sky.addColorStop(1, '#ede9fe');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.translate(view.panX, view.panY);
  ctx.scale(view.zoom, view.zoom);

  // ==========================================================
  // 左側 (x: 0..445)：実スケール全体CFD噴流ビュー (0m〜8m, ボトル実寸0.30m)
  // ==========================================================
  const groundY = 434;
  const pxPerM = 48.0; // 1m = 48px (8m = 384px -> y=50)
  const realBottleH = 16; // 0.305m ≒ 15~16px
  const nozX = 235;
  const nozY = groundY - realBottleH - 3;

  const cfdX = 145, cfdW = 180, cfdY = 20, cfdH = nozY - cfdY;

  // CFD流速コンター・VOF・非均等メッシュ・ベクトル
  for (let j = 0; j < CFD.ny; j++) {
    const y0 = cfdY + CFD.yNorm[j] * cfdH;
    const ch = (CFD.yNorm[j + 1] - CFD.yNorm[j]) * cfdH;
    for (let i = 0; i < CFD.nx; i++) {
      const x0 = cfdX + CFD.xNorm[i] * cfdW;
      const cw = (CFD.xNorm[i + 1] - CFD.xNorm[i]) * cfdW;
      const k = i + j * CFD.nx;
      const spd = Math.hypot(CFD.u[k], CFD.v[k]);
      const d = CFD.dens[k];
      if (spd > 0.25 || d > 0.08) {
        if (d > 0.08) {
          // VOF液相（連続液柱コアは高不透明コーラ色、界面は泡フォーム混合）
          const dSharpened = Math.min(1.0, Math.pow(d, 0.72));
          const alphaC = Math.min(0.96, 0.42 + dSharpened * 0.56);
          const r = Math.round(128 + (1 - dSharpened) * 78);
          const g = Math.round(58 + (1 - dSharpened) * 74);
          const b = Math.round(14 + (1 - dSharpened) * 42);
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alphaC})`;
          ctx.fillRect(x0 - 0.3, y0 - 0.3, cw + 0.9, ch + 0.9);
        } else {
          // 周囲気流の速度場コンター
          const alpha = Math.min(0.24, spd * 0.06);
          ctx.fillStyle = spd > 2.5 ? `rgba(239, 68, 68, ${alpha})` : `rgba(14, 165, 233, ${alpha})`;
          ctx.fillRect(x0, y0, cw + 0.5, ch + 0.5);
        }
      }
      if (i % 2 === 0 && j % 2 === 0 && spd > 0.2) {
        const vx = x0 + cw * 0.5;
        const vy = y0 + ch * 0.5;
        ctx.strokeStyle = 'rgba(30, 41, 59, 0.32)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(vx, vy);
        ctx.lineTo(vx + CFD.u[k] * 5, vy + CFD.v[k] * 5);
        ctx.stroke();
      }
    }
  }

  // 非均等CFDメッシュ線オーバーレイ
  if (state.showMesh) {
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.10)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let i = 0; i <= CFD.nx; i++) {
      const xx = cfdX + CFD.xNorm[i] * cfdW;
      ctx.moveTo(xx, cfdY);
      ctx.lineTo(xx, cfdY + cfdH);
    }
    for (let j = 0; j <= CFD.ny; j++) {
      const yy = cfdY + CFD.yNorm[j] * cfdH;
      ctx.moveTo(cfdX, yy);
      ctx.lineTo(cfdX + cfdW, yy);
    }
    ctx.stroke();
  }

  // CFD条件オーバーレイバッジ
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(cfdX + 6, cfdY + 4, 305, 20, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#334155';
  ctx.font = '700 10px "Zen Maru Gothic", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`CFD: k-ω SST (I=${state.turbIntensityPct.toFixed(1)}%)｜interFoam｜30D×15D`, cfdX + 12, cfdY + 17);

  // 高さ目盛り (0m 〜 8m 実スケール)
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.35)';
  ctx.font = '600 10px sans-serif';
  ctx.fillStyle = '#475569';
  ctx.textAlign = 'left';
  for (let m = 0; m <= 8; m += 2) {
    const yy = groundY - m * pxPerM;
    ctx.setLineDash(m === 0 ? [] : [4, 4]);
    ctx.beginPath();
    ctx.moveTo(38, yy);
    ctx.lineTo(432, yy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillText(`${m} m`, 8, yy + 3);
  }

  // 1D 浅水方程式 (CFD.hFilm) に基づく床面液膜・泡広がり描画（噴出終了後も消えずに保持）
  for (let i = 1; i < CFD.nx - 1; i++) {
    const hVal = CFD.hFilm[i];
    if (hVal > 2e-5) {
      const x0 = cfdX + CFD.xNorm[i] * cfdW;
      const cw = (CFD.xNorm[i + 1] - CFD.xNorm[i]) * cfdW;
      const filmH = Math.min(8.5, 1.4 + Math.sqrt(hVal * 1000) * 1.35);
      ctx.fillStyle = 'rgba(138, 68, 18, 0.90)';
      ctx.fillRect(x0, groundY - filmH + 1, cw + 0.6, filmH);
      ctx.fillStyle = 'rgba(255, 248, 231, 0.85)';
      ctx.fillRect(x0, groundY - filmH + 1, cw + 0.6, 1.2);
    }
  }

  // 左側地面上の実寸1.5Lペットボトル (高さ16px ≒ 0.305m)
  ctx.fillStyle = '#92400e';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.2;
  ctx.fillRect(nozX - 3, groundY - realBottleH, 6, realBottleH);
  ctx.strokeRect(nozX - 3, groundY - realBottleH, 6, realBottleH);
  ctx.fillStyle = '#2563eb';
  ctx.fillRect(nozX - 2, nozY, 4, 3);

  // 実寸ボトルを囲む拡大ズーム枠
  ctx.strokeStyle = '#6366f1';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(nozX - 11, nozY - 4, 22, realBottleH + 10);
  ctx.beginPath();
  ctx.moveTo(nozX + 11, nozY - 4);
  ctx.lineTo(454, 155);
  ctx.moveTo(nozX + 11, groundY + 6);
  ctx.lineTo(454, 446);
  ctx.stroke();
  ctx.setLineDash([]);

  // 最大到達高さホールドマーカー（ピーク位置を保持表示）
  if (state.maxJetHeight > 0.05) {
    const maxMarkerY = Math.max(20, groundY - state.maxJetHeight * pxPerM);
    ctx.strokeStyle = '#7c3aed';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([7, 3, 2, 3]);
    ctx.beginPath();
    ctx.moveTo(nozX - 56, maxMarkerY);
    ctx.lineTo(nozX + 56, maxMarkerY);
    ctx.stroke();
    ctx.setLineDash([]);
    // 左端にピーク三角ピン
    ctx.fillStyle = '#7c3aed';
    ctx.beginPath();
    ctx.moveTo(nozX - 56, maxMarkerY);
    ctx.lineTo(nozX - 63, maxMarkerY - 4);
    ctx.lineTo(nozX - 63, maxMarkerY + 4);
    ctx.closePath();
    ctx.fill();
    ctx.font = '700 11px "Zen Maru Gothic", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`H_max = ${state.maxJetHeight.toFixed(2)} m`, nozX - 66, maxMarkerY + 4);
  }

  // 現在の噴流高さマーカー（実スケール一致）
  if (state.jetHeight > 0.05) {
    const markerY = Math.max(20, groundY - state.jetHeight * pxPerM);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.moveTo(nozX - 48, markerY);
    ctx.lineTo(nozX + 48, markerY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#dc2626';
    ctx.font = '700 11px "Zen Maru Gothic", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`H = ${state.jetHeight.toFixed(2)} m`, nozX + 52, markerY + 4);
  }

  // ==========================================================
  // 右側 (x: 454..650)：1.5Lペットボトル拡大断面ビュー（実寸比1:3.2 & ノズル寸法整合）
  // ==========================================================
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(454, 155, 196, 294, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#334155';
  ctx.font = '700 10.5px "Zen Maru Gothic", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('🔍 1.5Lボトル拡大 (0.305m)', 552, 173);

  const cx = 552;
  const byBot = 438, byBodyTop = 312, byShoulder = 282, byNeck = 268;
  const bodyHalfW = 28, neckHalfW = 10; // 口内径22mm ≒ 18px (1mm = 0.818px)

  const traceBottlePath = () => {
    ctx.beginPath();
    ctx.moveTo(cx - neckHalfW, byNeck);
    ctx.lineTo(cx - neckHalfW, byShoulder);
    ctx.bezierCurveTo(cx - neckHalfW - 3, byShoulder + 12, cx - bodyHalfW, byShoulder + 14, cx - bodyHalfW, byBodyTop);
    ctx.lineTo(cx - bodyHalfW, byBodyTop + 44);
    ctx.quadraticCurveTo(cx - bodyHalfW + 4, byBodyTop + 56, cx - bodyHalfW, byBodyTop + 68);
    ctx.lineTo(cx - bodyHalfW, byBot - 10);
    // ペタロイド底
    ctx.quadraticCurveTo(cx - bodyHalfW, byBot + 2, cx - 13, byBot);
    ctx.quadraticCurveTo(cx - 6, byBot - 4, cx, byBot);
    ctx.quadraticCurveTo(cx + 6, byBot - 4, cx + 13, byBot);
    ctx.quadraticCurveTo(cx + bodyHalfW, byBot + 2, cx + bodyHalfW, byBot - 10);
    // 右側面
    ctx.lineTo(cx + bodyHalfW, byBodyTop + 68);
    ctx.quadraticCurveTo(cx + bodyHalfW - 4, byBodyTop + 56, cx + bodyHalfW, byBodyTop + 44);
    ctx.lineTo(cx + bodyHalfW, byBodyTop);
    ctx.bezierCurveTo(cx + bodyHalfW, byShoulder + 14, cx + neckHalfW + 3, byShoulder + 12, cx + neckHalfW, byShoulder);
    ctx.lineTo(cx + neckHalfW, byNeck);
    ctx.closePath();
  };

  // ボトル内部クリップして液体・泡・メントスを描画
  ctx.save();
  traceBottlePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.fill();
  ctx.clip();

  // 炭酸飲料液体（コーラ色グラデーション）
  const fillRatio = Math.max(0.05, Math.min(0.95, state.V_liq / PHYS.V_bottle));
  const totalH = byBot - byNeck;
  const liqH = totalH * fillRatio * 0.88;
  const liqY = byBot - liqH;
  const colaGrad = ctx.createLinearGradient(cx - bodyHalfW, 0, cx + bodyHalfW, 0);
  colaGrad.addColorStop(0, 'rgba(120, 53, 15, 0.88)');
  colaGrad.addColorStop(0.45, 'rgba(180, 83, 9, 0.82)');
  colaGrad.addColorStop(1, 'rgba(120, 53, 15, 0.88)');
  ctx.fillStyle = colaGrad;
  ctx.fillRect(cx - bodyHalfW - 4, liqY, bodyHalfW * 2 + 8, liqH + 10);

  // 発泡時のボトル上部フォーム充填（細かい泡が液面〜首・口元まで充てん）
  if (state.dropped && (state.supersat > 0.05 || state.v_exit > 0.2)) {
    const foamStrength = Math.min(1, state.voidFrac * 4.2 + (state.v_exit > 0.3 ? 0.55 : 0));
    const foamTopY = liqY - (liqY - byNeck) * foamStrength;
    const foamH = Math.max(6, liqY - foamTopY);
    const foamGrad = ctx.createLinearGradient(0, foamTopY, 0, liqY + 8);
    foamGrad.addColorStop(0, 'rgba(255, 248, 231, 0.96)');
    foamGrad.addColorStop(0.5, 'rgba(236, 201, 148, 0.92)');
    foamGrad.addColorStop(1, 'rgba(180, 110, 48, 0.55)');
    ctx.fillStyle = foamGrad;
    ctx.fillRect(cx - bodyHalfW - 4, foamTopY, bodyHalfW * 2 + 8, foamH + 8);

    // 充てんされた細かい泡テクスチャ（微細バブル密集）
    for (let f = 0; f < 55; f++) {
      const fx = cx - bodyHalfW + 4 + ((f * 19 + Math.floor(state.time * 28)) % (bodyHalfW * 2 - 8));
      const fy = foamTopY + 2 + ((f * 13 + Math.floor(state.time * 36)) % Math.max(4, foamH));
      ctx.fillStyle = f % 2 === 0 ? 'rgba(255, 255, 255, 0.72)' : 'rgba(217, 155, 84, 0.35)';
      ctx.beginPath();
      ctx.arc(fx, fy, 0.6 + (f % 3) * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // リアルなメントスの落下・沈降・気泡浮遊揺動 ＆ 表面からの泡発生
  if (state.dropped) {
    const mat = MATERIALS[state.material];

    // メントス物理更新（重力・流体抗力・付着気泡による揺動）
    for (let mIdx = 0; mIdx < mentosDrops.length; mIdx++) {
      const m = mentosDrops[mIdx];
      if (state.running) {
        if (m.yRel < 0) {
          // 気相を自由落下
          m.vy += 2.2 * dt;
          m.yRel += m.vy * dt;
          if (m.yRel >= 0) {
            m.inLiquid = true;
            m.vy *= 0.45; // 着水減速
          }
        } else {
          // 液中で沈降（重力-浮力-抗力 + 気泡上昇によるわずかな浮き揺動）
          const drag = 3.2 * m.vy;
          const bubbleLift = state.supersat > 0.2 ? (0.18 + 0.16 * Math.sin(state.time * 7 + mIdx * 2.1)) : 0;
          const netAcc = 0.65 - drag - bubbleLift;
          m.vy += netAcc * dt;
          m.yRel += m.vy * dt;
          m.xOff += m.vx * dt + Math.sin(state.time * 5 + mIdx) * 3.0 * dt;
          m.angle += m.angVel * dt;
          m.angVel *= 0.96;

          if (m.yRel > 0.93) {
            m.yRel = 0.93;
            m.vy = -Math.abs(m.vy) * 0.2;
            m.vx *= 0.7;
          }
          if (m.xOff < -bodyHalfW + 10) { m.xOff = -bodyHalfW + 10; m.vx = Math.abs(m.vx) * 0.5; }
          if (m.xOff > bodyHalfW - 10) { m.xOff = bodyHalfW - 10; m.vx = -Math.abs(m.vx) * 0.5; }
        }
      }
    }
  }

  // リアルな気泡（開栓時は少しずつ発泡、メントス投入で極大、終盤も停止せず微弱に持続）
  const mat = MATERIALS[state.material];
  if (state.dropped || state.capMode !== 'seal') {
    const co2InitB = Math.max(1e-6, henryConstant(state.tempC, state.sugarPct) * (state.sealPressureMPa * 1e6));
    const co2RatioB = Math.max(0, Math.min(1, state.C_CO2 / co2InitB));
    const bubbleDensity = state.dropped
      ? (0.25 + 0.75 * mat.siteDensity) * Math.max(0.14, Math.min(1.0, (0.30 + 0.70 * co2RatioB) * (0.25 + 0.75 * Math.min(1, state.supersat / 1.4))))
      : 0.08;
    const activeBubbles = Math.max(24, Math.round(bottleBubbles.length * bubbleDensity));
    for (let i = 0; i < activeBubbles; i++) {
      const b = bottleBubbles[i];
      const host = (state.dropped && mentosDrops.length > 0) ? mentosDrops[b.hostIdx % mentosDrops.length] : null;
      if (state.running) {
        const riseRate = (0.38 + state.supersat * 0.35) * (0.75 + 0.55 * (1 - b.y));
        b.y -= riseRate * dt;
        b.x += Math.sin(state.time * 9 + b.phase) * 7.5 * dt;
        if (b.y < 0.01) {
          if (host && host.yRel >= 0) {
            b.y = Math.min(0.95, host.yRel);
            b.x = host.xOff + (Math.random() - 0.5) * 9;
          } else {
            b.y = 0.92;
            b.x = (Math.random() - 0.5) * 26;
          }
        }
      }
      const rGrow = b.r * (0.65 + 0.65 * (1 - b.y));
      const px = cx + b.x;
      const py = liqY + b.y * liqH;
      if (py >= liqY - 3 && py <= byBot - 3) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.beginPath();
        ctx.arc(px, py, rGrow, 0, Math.PI * 2);
        ctx.fill();
        if (rGrow > 1.2) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
          ctx.lineWidth = 0.5;
          ctx.stroke();
        }
      }
    }
  }

  // メントス/投入物の立体描画
  if (state.dropped) {
    for (const m of mentosDrops) {
      const mx = cx + m.xOff;
      const my = liqY + m.yRel * liqH;
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(m.angle);
      const grad = ctx.createRadialGradient(-1.5, -1, 0.5, 0, 0, 6);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(1, mat.color);
      ctx.fillStyle = grad;
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(0, 0, 5.5, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // PETボトル光沢ハイライト
  ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.fillRect(cx - bodyHalfW + 7, byBodyTop + 4, 7, byBot - byBodyTop - 18);
  ctx.restore();

  // ボトル輪郭＆ネックリング
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 2;
  traceBottlePath();
  ctx.stroke();
  // 首元のサポートリング（鍔）
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(cx - neckHalfW - 4, byNeck + 6, (neckHalfW + 4) * 2, 4);
  ctx.strokeRect(cx - neckHalfW - 4, byNeck + 6, (neckHalfW + 4) * 2, 4);

  // --- キャップ／ノズル描画（密閉キャップ / キャップ外し開栓 / ノズル装着） ---
  const mmToPx = (neckHalfW * 2) / 22.0; // 約 0.91 px/mm
  const capH = 10;
  const capW = neckHalfW + 3;

  if (state.capMode === 'open') {
    // 密閉栓を外して22mm口を開放（外したキャップを斜め横に描画）
    ctx.save();
    ctx.translate(cx + capW + 18, byNeck - 20);
    ctx.rotate(0.42);
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-capW * 0.8, -capH * 0.5, capW * 1.6, capH, 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#0284c7';
    ctx.font = '700 9.5px "Zen Maru Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🔓 開栓中 (22mm開放)', cx, byNeck - 8);
  } else if (state.capMode === 'seal' && !state.dropped) {
    // 新品ボトルの初期密閉栓
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(cx - capW, byNeck - capH + 2, capW * 2, capH + 1, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#b45309';
    ctx.font = '700 9.5px "Zen Maru Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🔒 密閉栓（初期）', cx, byNeck - capH - 3);
  } else {
    // 空いたままの改造ノズルキャップがそのまま装着されている状態（'nozzle' または投入後 'seal'）
    ctx.fillStyle = '#2563eb';
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(cx - capW, byNeck - capH + 3, capW * 2, capH, 2);
    ctx.fill();
    ctx.stroke();

    const coneBaseY = byNeck - capH + 3;
    const lenZoomPx = Math.max(3, Math.min(78, state.nozzleLenMm * mmToPx));
    const yZ1 = coneBaseY - lenZoomPx * 0.33;
    const yZ2 = coneBaseY - lenZoomPx * 0.67;
    const yZTop = coneBaseY - lenZoomPx;
    const hw1 = Math.max(2, state.nozzleR1 * neckHalfW);
    const hw2 = Math.max(1.5, state.nozzleR2 * neckHalfW);
    const hwOut = Math.max(1.5, (state.nozzleDiaMm / 2) * mmToPx);

    ctx.fillStyle = '#60a5fa';
    ctx.strokeStyle = '#1e40af';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - capW + 1, coneBaseY);
    ctx.lineTo(cx - hw1 - 2, yZ1);
    ctx.lineTo(cx - hw2 - 2, yZ2);
    ctx.lineTo(cx - hwOut - 1.5, yZTop);
    ctx.lineTo(cx + hwOut + 1.5, yZTop);
    ctx.lineTo(cx + hw2 + 2, yZ2);
    ctx.lineTo(cx + hw1 + 2, yZ1);
    ctx.lineTo(cx + capW - 1, coneBaseY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (state.capMode === 'seal') {
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(cx - hwOut - 4, yZTop - 5, (hwOut + 4) * 2, 6, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#b45309';
      ctx.font = '700 9.5px "Zen Maru Gothic", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔒 密閉平衡中', cx, yZTop - 9);
    }
  }
  ctx.restore();
}

function drawNucleationMicro(dt) {
  const ctx = ctxs.nucleationCanvas;
  if (!ctx) return;
  const W = canvases.nucleationCanvas.width, H = canvases.nucleationCanvas.height;
  ctx.clearRect(0, 0, W, H);

  // 溶存CO2残量に応じて背景の炭酸濃度感を変化
  const co2Init = Math.max(1e-6, henryConstant(state.tempC, state.sugarPct) * (state.sealPressureMPa * 1e6));
  const co2Ratio = Math.max(0, Math.min(1, state.C_CO2 / co2Init));
  const bgAlpha = (0.35 + 0.65 * co2Ratio).toFixed(2);
  ctx.fillStyle = `rgba(254, 243, 199, ${bgAlpha})`;
  ctx.fillRect(0, 0, W, H);

  // 左側：投入物表面（多孔質気孔）
  const mat = MATERIALS[state.material];
  ctx.fillStyle = state.dropped ? mat.color : '#e2e8f0';
  ctx.fillRect(0, 0, 34, H);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(34, 0); ctx.lineTo(34, H); ctx.stroke();

  // 微細気孔 (air pockets)
  ctx.fillStyle = state.dropped ? 'rgba(51, 65, 85, 0.38)' : 'rgba(100, 116, 139, 0.22)';
  const pores = Math.round(5 + 16 * mat.siteDensity);
  for (let p = 0; p < pores; p++) {
    ctx.beginPath();
    ctx.arc(31, 22 + (p / pores) * (H - 30), 2.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // メントス投入前(少しずつ発泡) → 投入時(極大) → 溶存CO2減少で徐々に減衰(停止しない)
  const baseActiveN = Math.round(28 + 110 * mat.siteDensity);
  let activeN = 4;
  const diffRatio = (state.D_CO2 || 1.92e-9) / 1.92e-9;
  const sigmaRatio = 0.072 / (state.sigma_liq || 0.072);
  let growthRate = 0.35;

  if (!state.dropped) {
    if (state.capMode === 'seal') {
      activeN = 4;
      growthRate = 0.25 * diffRatio;
    } else {
      activeN = Math.max(12, Math.round(baseActiveN * 0.18));
      growthRate = Math.max(0.65, (0.65 + state.supersat * 0.55) * diffRatio * sigmaRatio);
    }
  } else {
    const satTerm = 0.22 + 0.78 * Math.min(1, state.supersat / 1.4);
    const co2Term = 0.30 + 0.70 * co2Ratio;
    const decayFactor = Math.max(0.14, Math.min(1.0, satTerm * co2Term));
    activeN = Math.max(14, Math.round(baseActiveN * decayFactor));
    growthRate = Math.max(0.55, ((0.35 + state.supersat * 1.55) * diffRatio * sigmaRatio) / mat.surfTensionFactor);
  }

  for (let i = 0; i < baseActiveN; i++) {
    const b = microBubbles[i];
    const isActiveSite = i < activeN;
    if (state.running) {
      if (b.attached) {
        if (isActiveSite) {
          b.r += growthRate * 1.8 * dt;
          const detachR = 2.0 + mat.muStatic * 3.8;
          if (b.r >= detachR) {
            b.attached = false;
            b.vx = 20 + Math.random() * 34;
            b.vy = -52 - Math.random() * 44;
          }
        } else {
          b.r = Math.max(0, b.r - 1.5 * dt);
        }
      } else {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.r += growthRate * 0.45 * dt;
        if (b.y < -10 || b.x > W + 10) {
          if (isActiveSite) {
            b.x = 34;
            b.y = 24 + Math.random() * (H - 32);
            b.r = 1.0 + Math.random() * 0.6;
            b.attached = true;
          }
        }
      }
    }
    if (b.r > 0.35 && (isActiveSite || !b.attached)) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(b.x, b.y, Math.min(7.5, b.r), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // 上部情報帯（気泡と重ならないよう半透明背景）
  ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
  ctx.fillRect(35, 0, W - 35, 20);
  ctx.fillStyle = '#334155';
  ctx.font = '700 9.5px "Zen Maru Gothic", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`発泡数:${activeN}｜残CO₂:${Math.round(co2Ratio * 100)}%｜D=${((state.D_CO2 || 1.92e-9) * 1e9).toFixed(2)}e-9`, 39, 13);
  if (el.nucleationDesc) {
    el.nucleationDesc.textContent = `表面張力 σ=${((state.sigma_liq || 0.072) * 1000).toFixed(1)}mN/m / 臨界核半径 r*=${(state.r_crit_um || 1).toFixed(2)}μm`;
  }
}

function drawNozzleProfile() {
  const ctx = ctxs.nozzleCanvas;
  if (!ctx) return;
  const W = canvases.nozzleCanvas.width, H = canvases.nozzleCanvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, W, H);

  const cx = W / 2;
  // 縦横 1:1 等方スケール（L=150mm でも収まるよう自動スケール）
  const isoScale = Math.min(2.2, 110 / Math.max(40, state.nozzleLenMm));
  const rBottleNeck = 11.0 * isoScale; // ペットボトル口内径22mm (半径11mm)
  const r1 = Math.max(1.5, state.nozzleR1 * rBottleNeck);
  const r2 = Math.max(1.5, state.nozzleR2 * rBottleNeck);
  const rOut = Math.max(1.5, (state.nozzleDiaMm / 2) * isoScale);
  const lenPx = state.nozzleLenMm * isoScale;
  const yBot = H - 14;
  const yCapBot = yBot - Math.max(12, 10 * isoScale);
  const yTop = Math.max(16, yCapBot - lenPx);
  const y1 = yCapBot - lenPx * 0.33;
  const y2 = yCapBot - lenPx * 0.67;

  // ペットボトル口部（透明PETネック）
  ctx.fillStyle = 'rgba(203, 213, 225, 0.45)';
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 2;
  ctx.fillRect(cx - rBottleNeck - 6, yCapBot, 6, yBot - yCapBot);
  ctx.strokeRect(cx - rBottleNeck - 6, yCapBot, 6, yBot - yCapBot);
  ctx.fillRect(cx + rBottleNeck, yCapBot, 6, yBot - yCapBot);
  ctx.strokeRect(cx + rBottleNeck, yCapBot, 6, yBot - yCapBot);

  // 内部流路（自由進化多点プロファイル）
  ctx.fillStyle = '#e0f2fe';
  ctx.beginPath();
  ctx.moveTo(cx - rBottleNeck, yBot);
  ctx.lineTo(cx - rBottleNeck, yCapBot);
  ctx.lineTo(cx - r1, y1);
  ctx.lineTo(cx - r2, y2);
  ctx.lineTo(cx - rOut, yTop);
  ctx.lineTo(cx + rOut, yTop);
  ctx.lineTo(cx + r2, y2);
  ctx.lineTo(cx + r1, y1);
  ctx.lineTo(cx + rBottleNeck, yCapBot);
  ctx.lineTo(cx + rBottleNeck, yBot);
  ctx.closePath();
  ctx.fill();

  // 改造キャップの青い樹脂壁断面（左右）
  ctx.fillStyle = '#2563eb';
  ctx.strokeStyle = '#1e3a8a';
  ctx.lineWidth = 1.6;
  // 左壁
  ctx.beginPath();
  ctx.moveTo(cx - rBottleNeck - 10, yBot - 4);
  ctx.lineTo(cx - rBottleNeck - 10, yCapBot - 4);
  ctx.lineTo(cx - r1 - 6, y1);
  ctx.lineTo(cx - r2 - 6, y2);
  ctx.lineTo(cx - rOut - 5, yTop);
  ctx.lineTo(cx - rOut, yTop);
  ctx.lineTo(cx - r2, y2);
  ctx.lineTo(cx - r1, y1);
  ctx.lineTo(cx - rBottleNeck, yCapBot);
  ctx.lineTo(cx - rBottleNeck, yBot - 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 右壁
  ctx.beginPath();
  ctx.moveTo(cx + rBottleNeck + 10, yBot - 4);
  ctx.lineTo(cx + rBottleNeck + 10, yCapBot - 4);
  ctx.lineTo(cx + r1 + 6, y1);
  ctx.lineTo(cx + r2 + 6, y2);
  ctx.lineTo(cx + rOut + 5, yTop);
  ctx.lineTo(cx + rOut, yTop);
  ctx.lineTo(cx + r2, y2);
  ctx.lineTo(cx + r1, y1);
  ctx.lineTo(cx + rBottleNeck, yCapBot);
  ctx.lineTo(cx + rBottleNeck, yBot - 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 中心流線矢印
  ctx.strokeStyle = '#0284c7';
  ctx.lineWidth = 1.8;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(cx, yBot - 4);
  ctx.lineTo(cx, yTop + 4);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#0369a1';
  ctx.font = '700 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`改造キャップ出口 d=${state.nozzleDiaMm.toFixed(1)}mm`, cx, yTop - 4);
}

function drawTimeChart() {
  const ctx = ctxs.timeChartCanvas;
  if (!ctx) return;
  const W = canvases.timeChartCanvas.width, H = canvases.timeChartCanvas.height;
  ctx.clearRect(0, 0, W, H);
  const padL = 38, padR = 38, padT = 20, padB = 24;
  const gw = W - padL - padR, gh = H - padT - padB;

  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(padL, padT, gw, gh);

  const hist = state.history;
  if (hist.length < 2) return;
  const tMax = Math.max(4, hist[hist.length - 1].t);
  const tMin = Math.max(0, tMax - 12);

  const plot = (getter, maxVal, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    let started = false;
    for (const pt of hist) {
      if (pt.t < tMin) continue;
      const px = padL + ((pt.t - tMin) / Math.max(1, tMax - tMin)) * gw;
      const py = padT + gh - Math.min(1, getter(pt) / maxVal) * gh;
      if (!started) { ctx.moveTo(px, py); started = true; }
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  };

  plot(p => p.P, 0.50, '#dc2626');
  plot(p => p.H, 6.0, '#0284c7');

  ctx.font = '700 10px "Zen Maru Gothic", sans-serif';
  ctx.fillStyle = '#dc2626';
  ctx.textAlign = 'left';
  ctx.fillText('— 内圧 P [0~0.5 MPa]', padL + 4, 14);
  ctx.fillStyle = '#0284c7';
  ctx.textAlign = 'right';
  ctx.fillText('— 噴流高さ H [0~6 m]', W - padR - 4, 14);
}

function drawGAChart() {
  const ctx = ctxs.gaChartCanvas;
  if (!ctx) return;
  const W = canvases.gaChartCanvas.width, H = canvases.gaChartCanvas.height;
  ctx.clearRect(0, 0, W, H);
  const padL = 38, padR = 14, padT = 20, padB = 24;
  const gw = W - padL - padR, gh = H - padT - padB;

  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(padL, padT, gw, gh);

  if (state.gaBestHistory.length < 2) {
    ctx.fillStyle = '#64748b';
    ctx.font = '600 11px "Zen Maru Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('「🚀 GA最適化を実行」を押すと進化曲線が表示されます', W / 2, H / 2);
    return;
  }

  const maxH = Math.max(2, ...state.gaBestHistory) * 1.1;
  const plotArr = (arr, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    arr.forEach((v, i) => {
      const px = padL + (i / (state.gaMaxGen - 1)) * gw;
      const py = padT + gh - (v / maxH) * gh;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  };

  plotArr(state.gaAvgHistory, '#94a3b8');
  plotArr(state.gaBestHistory, '#7c3aed');

  ctx.font = '700 10px "Zen Maru Gothic", sans-serif';
  ctx.fillStyle = '#7c3aed';
  ctx.textAlign = 'left';
  ctx.fillText(`— 最良高さ H_max (最大 ${maxH.toFixed(1)}m)`, padL + 4, 14);
}

function updateReadouts() {
  el.statusBadge.textContent = !state.dropped
    ? (state.capMode === 'open' ? '🔓 密閉栓外し中（ガス逃げ・投入可）' : (state.capMode === 'seal' ? '🔒 密閉栓（平衡待機）' : '🚀 ノズル装着（未投入待機）'))
    : (state.capMode === 'seal'
      ? (state.supersat > 0.08 ? '🔒 密閉中（内圧上昇・平衡化中）' : '🔒 密閉中（内圧平衡到達）')
      : (state.v_exit > 0.2 ? (state.capMode === 'open' ? '🌊 22mm開放噴出中！（圧逃げ）' : '🚀 ノズル噴出中！（圧逃げ）') : '🫧 脱気完了（開放中）'));
  el.heightBadge.textContent = `最高噴流高さ: ${state.maxJetHeight.toFixed(2)} m`;
  el.pressureBadge.textContent = `P = ${(state.P_bottle / 1e6).toFixed(3)} MPa`;
  el.valHenry.textContent = `${(state.H_henry * 1e4).toFixed(2)}×10⁻⁴`;
  el.valSupersat.textContent = `${state.supersat.toFixed(2)}`;
  if (el.valViscosity) {
    const cp = (state.mu_liq || 0.00089) * 1000;
    const cpStr = cp >= 100 ? cp.toFixed(0) : (cp >= 10 ? cp.toFixed(1) : cp.toFixed(2));
    el.valViscosity.textContent = `${cpStr} cP / ${Math.round(state.rho_liq || 998)}`;
  }
  el.valVelocity.textContent = `${state.v_exit.toFixed(1)} m/s`;
  el.valLoss.textContent = `${(state.dP_loss / 1000).toFixed(1)} kPa`;
  el.valJetH.textContent = `${state.jetHeight.toFixed(2)} m`;
  el.valMaxJetH.textContent = `${state.maxJetHeight.toFixed(2)} m`;

  // 1.5Lボトル 物質収支表示
  if (el.massBalanceBadge) {
    const liqRemL = state.V_liq * 1000;
    const liqInitL = PHYS.V_liq0 * 1000;
    const liqOutL = Math.max(0, liqInitL - liqRemL);
    el.valLiqBalance.textContent = `残 ${liqRemL.toFixed(2)} L / 吹出 ${liqOutL.toFixed(2)} L`;
    el.barLiqRem.style.width = `${(liqRemL / liqInitL) * 100}%`;
    el.barLiqOut.style.width = `${(liqOutL / liqInitL) * 100}%`;

    const gPerMol = PHYS.M_CO2 * 1000;
    const mDiss = state.C_CO2 * state.V_liq * gPerMol;
    const mHead = state.n_gas * gPerMol;
    const mOut  = state.n_CO2_out * gPerMol;
    const mInit = Math.max(0.01, state.n_CO2_init * gPerMol);
    const stdVolL = state.n_CO2_init * 22.414;

    el.massBalanceBadge.textContent = `初期CO₂: ${mInit.toFixed(2)} g (${stdVolL.toFixed(1)} L換算)`;
    el.valCO2Balance.textContent = `計 ${(mDiss + mHead + mOut).toFixed(2)} g`;
    el.barCO2Diss.style.width = `${Math.min(100, (mDiss / mInit) * 100)}%`;
    el.barCO2Head.style.width = `${Math.min(100, (mHead / mInit) * 100)}%`;
    el.barCO2Out.style.width  = `${Math.min(100, (mOut  / mInit) * 100)}%`;
    el.valCO2Detail.textContent = `液中溶存 ${mDiss.toFixed(2)}g ｜ 気相 ${mHead.toFixed(2)}g ｜ 吹出 ${mOut.toFixed(2)}g`;
  }
}

// ------------------------------------------------------------
// メインループ
// ------------------------------------------------------------
let lastTs = 0;
function loop(ts) {
  const dt = lastTs ? Math.min(0.04, (ts - lastTs) / 1000) : 0.016;
  lastTs = ts;

  if (state.running) {
    stepBottlePhysics(dt);
    stepCFD(dt);
  }
  if (state.gaRunning) {
    stepGA();
  }

  drawCFDScene(state.running ? dt : 0);
  drawNucleationMicro(state.running ? dt : 0);
  drawNozzleProfile();
  drawTimeChart();
  drawGAChart();
  updateReadouts();

  requestAnimationFrame(loop);
}

window.addEventListener('DOMContentLoaded', init);
