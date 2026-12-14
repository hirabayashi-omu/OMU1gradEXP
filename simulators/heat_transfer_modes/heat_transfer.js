// ============================================================
// ㉛ 伝熱の三態シミュレータ（伝導・対流・放射 × ミクロ物理）
// ============================================================

const CONST = {
  kB: 1.380649e-23,      // ボルツマン定数 [J/K]
  me: 9.1093837e-31,     // 電子質量 [kg]
  R: 8.3144626,          // 気体定数 [J/(mol·K)]
  M_H2O: 0.01801528,     // 水のモル質量 [kg/mol]
  NA: 6.02214076e23,     // アボガドロ定数 [1/mol]
  sigma: 5.670374e-8,    // ステファン・ボルツマン定数 [W/(m^2·K^4)]
  h: 6.62607015e-34,     // プランク定数 [J·s]
  c: 2.99792458e8,       // 光速 [m/s]
  wien: 2897.771955,     // ウィーンの変位定数 [μm·K]
  g: 9.80665,            // 重力加速度 [m/s^2]
  h_fg: 2.257e6          // 水の蒸発潜熱 [J/kg]
};
CONST.m_H2O = CONST.M_H2O / CONST.NA;

const MATERIALS = {
  sus304: { name: 'SUS304', k: 16.3, rho: 7930, cp: 500, eDensity: 0.65, color: '#94a3b8' },
  aluminum: { name: 'Al', k: 237.0, rho: 2700, cp: 900, eDensity: 0.85, color: '#cbd5e1' },
  copper: { name: 'Cu', k: 398.0, rho: 8960, cp: 385, eDensity: 1.00, color: '#d97706' }
};

const PRESETS = {
  low:    { power: 450,  material: 'sus304', emissivity: 0.35, waterMass: 1.2, ambientC: 20 },
  medium: { power: 1500, material: 'sus304', emissivity: 0.35, waterMass: 1.2, ambientC: 20 },
  high:   { power: 2800, material: 'sus304', emissivity: 0.35, waterMass: 1.0, ambientC: 20 },
  dry:    { power: 2600, material: 'sus304', emissivity: 0.55, waterMass: 0.0, ambientC: 20 }
};

// シミュレーション状態
const state = {
  running: true,
  focus: 'all', // 'all' | 'conduction' | 'convection' | 'radiation'
  compareBulb: false,
  compareSun: false,
  power: 1500,
  material: 'sus304',
  emissivity: 0.35,
  waterMass: 1.2,
  ambientC: 20,

  // 温度状態 [K]
  T_flame: 1350,
  T_bottom: 375,
  T_wall: 345,
  T_water: 335,
  T_steam: 340,

  // 導出物理量
  q_cond: 0,
  q_conv: 0,
  q_rad: 0,
  Q_in_bot: 0,
  Q_flame_rad: 0,
  Q_flame_conv: 0,
  Q_conv_water: 0,
  Q_conv_air: 0,
  Q_rad_bot: 0,
  Q_rad_wall: 0,
  R_cond: 0,
  R_conv_w: 0,
  R_conv_air: 0,
  R_rad_bot: 0,
  R_rad_wall: 0,
  R_total: 0,
  C_bot_phys: 0,
  C_wall_phys: 0,
  C_water_phys: 0,
  Q_store_bot: 0,
  Q_store_wall: 0,
  Q_store_water: 0,
  Q_evap: 0,
  k_c: 0,
  Sh: 0,
  Sc: 0,
  Ra: 0,
  Nu: 0,
  h_conv: 0,
  m_evap: 0,
  v_e_th: 0,
  v_water_rms: 0,
  v_steam_rms: 0,
  lambda_pot: 8.0,
  lambda_flame: 2.1,
  E_pot: 0,

  time: 0
};

// DOM要素
const el = {};
const canvases = {};
const ctxs = {};

// 粒子プール
const waterParticles = [];
const steamParticles = [];
const bubbleParticles = [];
const latticeIons = [];
const freeElectrons = [];
const microLiquids = [];
const microGases = [];

// ------------------------------------------------------------
// 初期化
// ------------------------------------------------------------
function init() {
  const ids = [
    'btnPlayPause', 'btnReset', 'btnTheory', 'btnCloseTheory', 'theoryModal',
    'powerSlider', 'powerVal', 'flameTempLabel', 'materialSelect',
    'emissivitySlider', 'emissivityVal', 'waterMassSlider', 'waterMassVal',
    'ambientSlider', 'ambientVal', 'boilingBadge', 'badgeTotalR', 'btnRefillWater',
    'cardConduction', 'cardConvection', 'cardRadiation',
    'qCondW', 'qConvW', 'qRadW', 'barCond', 'barConv', 'barRad', 'physicsInsight',
    'badgeCondSpeed', 'valElectronV', 'valThermalK', 'valQCond',
    'badgeFluidVel', 'lblMicroFluid1', 'lblMicroFluid2', 'noteConvection', 'valWaterRms', 'valSteamRms', 'valConvH', 'valMassTrans',
    'badgeRadPeak', 'valLambdaPot', 'valLambdaFlame', 'valStefanPot',
    'chkCompareBulb', 'chkCompareSun', 'radSourcesList'
  ];
  ids.forEach(id => { el[id] = document.getElementById(id); });

  ['macroCanvas', 'circuitCanvas', 'conductionCanvas', 'convectionMicroCanvas', 'mbDistCanvas', 'radiationCanvas'].forEach(id => {
    const c = document.getElementById(id);
    if (c) {
      canvases[id] = c;
      ctxs[id] = c.getContext('2d');
    }
  });

  initParticles();
  bindEvents();
  resetThermalState('medium');
  requestAnimationFrame(loop);
}

function initParticles() {
  // マクロ水分子トレーサー
  waterParticles.length = 0;
  for (let i = 0; i < 130; i++) {
    waterParticles.push({
      u: Math.random(), // 0..1 横位置
      v: Math.random(), // 0..1 縦位置
      phase: Math.random() * Math.PI * 2
    });
  }

  // マクロ水蒸気分子
  steamParticles.length = 0;
  for (let i = 0; i < 75; i++) {
    steamParticles.push({
      x: 0.25 + Math.random() * 0.5,
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.1,
      vy: -0.2 - Math.random() * 0.3,
      life: Math.random()
    });
  }

  // 沸騰気泡
  bubbleParticles.length = 0;
  for (let i = 0; i < 36; i++) {
    bubbleParticles.push({
      u: 0.1 + Math.random() * 0.8,
      v: 0.95 - Math.random() * 0.8,
      r: 2 + Math.random() * 3.5,
      active: false
    });
  }

  // ミクロ結晶格子（6列 x 4行）
  latticeIons.length = 0;
  const cols = 7, rows = 4;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      latticeIons.push({
        bx: 42 + c * 49 + (r % 2) * 14,
        by: 42 + r * 48,
        row: r,
        phaseX: Math.random() * Math.PI * 2,
        phaseY: Math.random() * Math.PI * 2
      });
    }
  }

  // ミクロ自由電子
  freeElectrons.length = 0;
  for (let i = 0; i < 42; i++) {
    const ang = Math.random() * Math.PI * 2;
    freeElectrons.push({
      x: 20 + Math.random() * 340,
      y: 20 + Math.random() * 190,
      dx: Math.cos(ang),
      dy: Math.sin(ang),
      energy: Math.random() // 0(低温)〜1(高温)
    });
  }

  // ミクロ対流：液体分子（左半分 x: 10..180）
  microLiquids.length = 0;
  for (let i = 0; i < 65; i++) {
    microLiquids.push({
      x: 16 + Math.random() * 160,
      y: 24 + Math.random() * 98,
      ang: Math.random() * Math.PI * 2
    });
  }

  // ミクロ対流：気体分子（右半分 x: 200..370）
  microGases.length = 0;
  for (let i = 0; i < 22; i++) {
    const ang = Math.random() * Math.PI * 2;
    microGases.push({
      x: 204 + Math.random() * 162,
      y: 24 + Math.random() * 98,
      dx: Math.cos(ang),
      dy: Math.sin(ang)
    });
  }
}

function bindEvents() {
  el.btnPlayPause.addEventListener('click', () => {
    state.running = !state.running;
    el.btnPlayPause.textContent = state.running ? '⏸ 停止' : '▶ 再開';
  });

  el.btnReset.addEventListener('click', () => {
    applyPreset('medium');
    resetThermalState('medium');
  });

  el.btnTheory.addEventListener('click', () => el.theoryModal.classList.remove('hidden'));
  el.btnCloseTheory.addEventListener('click', () => el.theoryModal.classList.add('hidden'));
  el.theoryModal.addEventListener('click', (e) => {
    if (e.target === el.theoryModal) el.theoryModal.classList.add('hidden');
  });

  if (el.chkCompareBulb) {
    el.chkCompareBulb.addEventListener('change', () => { state.compareBulb = el.chkCompareBulb.checked; });
  }
  if (el.chkCompareSun) {
    el.chkCompareSun.addEventListener('change', () => { state.compareSun = el.chkCompareSun.checked; });
  }

  document.querySelectorAll('.focus-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.focus-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.focus = btn.dataset.focus;
      updateFocusCards();
    });
  });

  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      applyPreset(btn.dataset.preset);
    });
  });

  el.powerSlider.addEventListener('input', () => {
    state.power = parseFloat(el.powerSlider.value);
    clearActivePreset();
    syncInputsUI();
  });

  el.materialSelect.addEventListener('change', () => {
    state.material = el.materialSelect.value;
    clearActivePreset();
  });

  el.emissivitySlider.addEventListener('input', () => {
    state.emissivity = parseFloat(el.emissivitySlider.value);
    clearActivePreset();
    syncInputsUI();
  });

  el.waterMassSlider.addEventListener('input', () => {
    state.waterMass = parseFloat(el.waterMassSlider.value);
    clearActivePreset();
    syncInputsUI();
  });

  if (el.btnRefillWater) {
    el.btnRefillWater.addEventListener('click', () => {
      state.waterMass = 1.2;
      state.T_water = Math.min(state.T_water, 330);
      el.waterMassSlider.value = 1.2;
      syncInputsUI();
    });
  }

  el.ambientSlider.addEventListener('input', () => {
    state.ambientC = parseFloat(el.ambientSlider.value);
    clearActivePreset();
    syncInputsUI();
  });
}

function clearActivePreset() {
  document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
}

function updateFocusCards() {
  const f = state.focus;
  const map = [
    { el: el.cardConduction, mode: 'conduction', cls: 'focused-cond' },
    { el: el.cardConvection, mode: 'convection', cls: 'focused-conv' },
    { el: el.cardRadiation,  mode: 'radiation',  cls: 'focused-rad' }
  ];
  map.forEach(({ el: card, mode, cls }) => {
    if (!card) return;
    card.classList.remove('focused-cond', 'focused-conv', 'focused-rad', 'dimmed');
    if (f !== 'all') {
      if (f === mode) card.classList.add(cls);
      else card.classList.add('dimmed');
    }
  });
}

function applyPreset(name) {
  const p = PRESETS[name];
  if (!p) return;
  document.querySelectorAll('.preset-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.preset === name);
  });
  state.power = p.power;
  state.material = p.material;
  state.emissivity = p.emissivity;
  state.waterMass = p.waterMass;
  state.ambientC = p.ambientC;

  el.powerSlider.value = p.power;
  el.materialSelect.value = p.material;
  el.emissivitySlider.value = p.emissivity;
  el.waterMassSlider.value = p.waterMass;
  el.ambientSlider.value = p.ambientC;
  syncInputsUI();
}

function resetThermalState(presetName) {
  const T_amb = state.ambientC + 273.15;
  if (presetName === 'dry') {
    state.T_bottom = 920;
    state.T_wall = 720;
    state.T_water = T_amb;
    state.T_steam = T_amb + 120;
  } else {
    state.T_bottom = T_amb + 65;
    state.T_wall = T_amb + 42;
    state.T_water = T_amb + 38;
    state.T_steam = T_amb + 45;
  }
  syncInputsUI();
}

function syncInputsUI() {
  el.powerVal.textContent = `${state.power} W`;
  const T_amb = state.ambientC + 273.15;
  const Tf = state.power > 0 ? 850 + 1050 * Math.pow(state.power / 3000, 0.6) : T_amb;
  el.flameTempLabel.textContent = `${Math.round(Tf)} K (${Math.round(Tf - 273.15)} ℃)`;
  el.emissivityVal.textContent = state.emissivity.toFixed(2);
  el.waterMassVal.textContent = state.waterMass > 0.01
    ? `${state.waterMass.toFixed(2)} kg (${state.waterMass.toFixed(2)} L)`
    : '0.00 kg（空焚き）';
  el.ambientVal.textContent = `${state.ambientC} ℃ (${Math.round(T_amb)} K)`;
}

// ------------------------------------------------------------
// 物理モデル計算（熱回路 + 自然対流 + ステファン・ボルツマン則）
// ------------------------------------------------------------
function stepPhysics(dt) {
  const mat = MATERIALS[state.material];
  const T_amb = state.ambientC + 273.15;

  // 鍋の幾何寸法
  const D = 0.22;                     // 鍋底直径 [m]
  const A_bot = Math.PI * (D / 2) ** 2; // 鍋底面積 ~0.0380 m^2
  const H_pot = 0.11;                 // 鍋高さ [m]
  const A_wall = Math.PI * D * H_pot; // 側面面積 ~0.0760 m^2
  const L_wall = 0.06;                // 底から側面代表点までの伝導距離 [m]
  const t_metal = 0.002;              // 板厚 [m]
  const A_cross = Math.PI * D * t_metal; // 側面断面積 [m^2]

  // 炎温度 [K]
  state.T_flame = state.power > 0
    ? 850 + 1050 * Math.pow(state.power / 3000, 0.6)
    : T_amb;

  // 鍋底・側面の熱容量 [J/K]（応答を見やすくするため適度にスケーリング）
  const C_bot = 0.14 * mat.rho * mat.cp * (A_bot * t_metal * 4);
  const C_wall = 0.14 * mat.rho * mat.cp * (A_wall * t_metal * 4);
  const C_water = state.waterMass > 0 ? Math.max(220, state.waterMass * 4184 * 0.032) : 100;

  const subSteps = 6;
  const h_dt = dt / subSteps;

  for (let s = 0; s < subSteps; s++) {
    // 1. 炎から鍋底への入熱（火炎放射 + 火炎対流）
    const Q_in_bot = state.power * 0.68;
    const eps_flame = state.power > 10 ? 0.032 : 0;
    const Q_flame_rad = state.power > 10
      ? Math.min(Q_in_bot * 0.45, Math.max(0, eps_flame * CONST.sigma * A_bot * (Math.pow(state.T_flame, 4) - Math.pow(state.T_bottom, 4))))
      : 0;
    const Q_flame_conv = Math.max(0, Q_in_bot - Q_flame_rad);

    // 2. 鍋底 → 鍋側面への熱伝導（フーリエの法則）
    const G_cond = (mat.k * A_cross / L_wall) * 8.5;
    const Q_cond = G_cond * (state.T_bottom - state.T_wall);

    // 3. 鍋底 → 水（または空焚き時は鍋内空気）への自然対流
    const hasWater = state.waterMass > 0.01;
    let Q_conv_water = 0;
    let Ra = 0, Nu = 1, h_conv = 10;
    if (hasWater) {
      const dT_w = Math.max(0.1, state.T_bottom - state.T_water);
      const T_film = Math.min(373, 0.5 * (state.T_bottom + state.T_water));
      const beta = 2.1e-4 + 4.5e-6 * Math.max(0, T_film - 293);
      const nu = Math.max(2.9e-7, 1.0e-6 - 1.0e-8 * (T_film - 293));
      const alpha = 1.5e-7;
      const k_water = 0.64;
      const L_char = D / 4;

      Ra = (CONST.g * beta * dT_w * Math.pow(L_char, 3)) / (nu * alpha);
      Nu = Ra < 1e7 ? 0.54 * Math.pow(Math.max(1, Ra), 0.25) : 0.15 * Math.pow(Ra, 1 / 3);
      h_conv = (Nu * k_water) / L_char;

      if (state.T_water >= 371.5 && state.T_bottom > 373.15) {
        const superheat = state.T_bottom - 373.15;
        h_conv += 180 * Math.pow(superheat, 1.3);
      }
      Q_conv_water = h_conv * A_bot * (state.T_bottom - state.T_water);
    } else {
      const dT_a = Math.max(0.1, state.T_bottom - T_amb);
      Ra = 1.2e6 * (dT_a / 100);
      Nu = 0.54 * Math.pow(Math.max(1, Ra), 0.25);
      h_conv = Math.min(28, (Nu * 0.03) / 0.055);
      Q_conv_water = h_conv * A_bot * (state.T_bottom - T_amb);
    }

    // 4. 鍋側面からの周囲空気への自然対流放熱
    const h_air = 8 + 0.03 * Math.max(0, state.T_wall - T_amb);
    const Q_conv_air = h_air * A_wall * (state.T_wall - T_amb);

    // 5. 熱放射（ステファン・ボルツマン則：鍋底放射・鍋壁放射を分離）
    const Q_rad_bot = Math.max(0, state.emissivity * CONST.sigma * A_bot * (Math.pow(state.T_bottom, 4) - Math.pow(T_amb, 4)));
    const Q_rad_wall = Math.max(0, state.emissivity * CONST.sigma * A_wall * (Math.pow(state.T_wall, 4) - Math.pow(T_amb, 4)));
    const Q_rad_total = Q_rad_bot + Q_rad_wall;

    // 6. 水の蒸発物質移動（Sh, Sc, k_c）と潜熱消費・水量減少
    let m_evap = 0;
    let Q_evap = 0;
    let Q_sens_surf = 0;
    let k_c = 0, Sh = 0, Sc = 0.6;
    if (state.waterMass > 0.01) {
      const L_char_m = D / 4;
      const T_film_g = 0.5 * (state.T_water + T_amb);
      const D_AB = 2.50e-5 * Math.pow(T_film_g / 298.15, 1.75); // 水蒸気-空気拡散係数 [m^2/s]
      const nu_air = 1.51e-5 * Math.pow(T_film_g / 293.15, 1.7); // 空気動粘度 [m^2/s]
      Sc = nu_air / D_AB;

      // Tetens式による飽和水蒸気圧 [Pa]
      const Tc = Math.min(100, state.T_water - 273.15);
      const P_sat = 610.78 * Math.exp((17.27 * Tc) / (Tc + 237.3));
      const P_amb_v = 610.78 * Math.exp((17.27 * state.ambientC) / (state.ambientC + 237.3)) * 0.5;

      // 温度差＋組成差（水蒸気M=18 < 空気M=29）による自然対流浮力
      const drho_rho = Math.max(
        0.002,
        (state.T_water - T_amb) / T_amb + (28.97 / 18.015 - 1) * Math.max(0, P_sat - P_amb_v) / 101325
      );
      const Gr_m = (CONST.g * drho_rho * Math.pow(L_char_m, 3)) / (nu_air * nu_air);
      const Ra_m = Gr_m * Sc;
      Sh = Ra_m < 1e7 ? 0.54 * Math.pow(Math.max(1, Ra_m), 0.25) : 0.15 * Math.pow(Ra_m, 1 / 3);
      k_c = (Sh * D_AB) / L_char_m;

      const surfaceEvap = Math.max(0, k_c * A_bot * (CONST.M_H2O / (CONST.R * T_film_g)) * (P_sat - P_amb_v));
      const Q_evap_surf = surfaceEvap * CONST.h_fg;
      Q_sens_surf = 8.0 * A_bot * (state.T_water - T_amb);

      if (state.T_water >= 373.15 && Q_conv_water > 0) {
        // 沸騰時は余剰熱がすべて潜熱へ
        Q_evap = Math.max(Q_evap_surf, Q_conv_water - Q_sens_surf);
        m_evap = Q_evap / CONST.h_fg;
      } else {
        m_evap = surfaceEvap;
        Q_evap = Q_evap_surf;
      }

      // 水量減少（観察しやすいよう12倍速の時間スケールで減量を連成）
      state.waterMass = Math.max(0, state.waterMass - m_evap * h_dt * 12.0);
    }

    // 温度更新（各ノードで流入 = 流出 + 蓄熱 の熱バランスを厳密維持）
    const Q_net_bot = Q_in_bot - Q_cond - Q_conv_water - Q_rad_bot;
    const Q_net_wall = Q_cond - Q_conv_air - Q_rad_wall;
    const dT_bot = Q_net_bot / C_bot;
    const dT_wall = Q_net_wall / C_wall;

    state.T_bottom = Math.max(T_amb, Math.min(1450, state.T_bottom + dT_bot * h_dt));
    state.T_wall   = Math.max(T_amb, Math.min(1300, state.T_wall   + dT_wall * h_dt));

    let Q_net_water = 0;
    if (state.waterMass > 0.01) {
      const Q_water_loss = Q_sens_surf + Q_evap;
      Q_net_water = Q_conv_water - Q_water_loss;
      const dT_water = Q_net_water / C_water;
      const prevTw = state.T_water;
      state.T_water = Math.max(T_amb, Math.min(373.15, state.T_water + dT_water * h_dt));
      if (state.T_water >= 373.15 && prevTw >= 373.15) Q_net_water = 0;
      state.T_steam = state.T_water + 4 + 0.08 * Math.max(0, state.T_bottom - state.T_water);
    } else {
      state.waterMass = 0;
      state.T_water = T_amb;
      state.T_steam = T_amb + 0.45 * (state.T_bottom - T_amb);
    }

    // 状態保存
    state.q_cond = Math.max(0, Q_cond);
    state.q_conv = Math.max(0, Q_conv_water + Q_conv_air);
    state.q_rad = Q_rad_total;
    state.Q_in_bot = Q_in_bot;
    state.Q_flame_rad = Q_flame_rad;
    state.Q_flame_conv = Q_flame_conv;
    state.Q_conv_water = Math.max(0, Q_conv_water);
    state.Q_conv_air = Math.max(0, Q_conv_air);
    state.Q_rad_bot = Q_rad_bot;
    state.Q_rad_wall = Q_rad_wall;
    state.Q_evap = Q_evap;
    state.k_c = k_c;
    state.Sh = Sh;
    state.Sc = Sc;
    state.R_cond = 1 / G_cond;
    state.R_conv_w = 1 / Math.max(1e-4, h_conv * A_bot);
    state.R_conv_air = 1 / Math.max(1e-4, h_air * A_wall);
    state.R_rad_bot = Q_rad_bot > 0.05 ? (state.T_bottom - T_amb) / Q_rad_bot : 99.9;
    state.R_rad_wall = Q_rad_wall > 0.05 ? (state.T_wall - T_amb) / Q_rad_wall : 99.9;
    const Q_total_out = Math.max(1e-3, state.Q_conv_water + state.Q_conv_air + Q_rad_total);
    state.R_total = Math.max(0, (state.T_bottom - T_amb) / Q_total_out);
    state.C_bot_phys = mat.rho * mat.cp * (A_bot * t_metal);
    state.C_wall_phys = mat.rho * mat.cp * (A_wall * t_metal);
    state.C_water_phys = state.waterMass > 0 ? state.waterMass * 4184 : 0;
    state.Q_store_bot = Q_net_bot;
    state.Q_store_wall = Q_net_wall;
    state.Q_store_water = Q_net_water;
    state.Ra = Ra;
    state.Nu = Nu;
    state.h_conv = h_conv;
    state.m_evap = m_evap;
  }

  // ミクロ物理量計算
  // 1. 自由電子の熱速度 v_th = sqrt(3 kB T / me) [km/s]
  const T_metal_avg = 0.5 * (state.T_bottom + state.T_wall);
  state.v_e_th = Math.sqrt((3 * CONST.kB * T_metal_avg) / CONST.me) / 1000; // km/s

  // 2. 水分子（液体）/ 水蒸気（気体）または空焚き空気（M_air=0.02897）のRMS速度 [m/s]
  const M_air = 0.02897;
  if (state.waterMass > 0.01) {
    state.v_water_rms = Math.sqrt((3 * CONST.R * state.T_water) / CONST.M_H2O);
    state.v_steam_rms = Math.sqrt((3 * CONST.R * state.T_steam) / CONST.M_H2O);
  } else {
    state.v_water_rms = Math.sqrt((3 * CONST.R * T_amb) / M_air);
    state.v_steam_rms = Math.sqrt((3 * CONST.R * state.T_steam) / M_air);
  }

  // 3. ウィーンの変位則ピーク波長 [μm] & ステファン・ボルツマン放射強度 [W/m^2]
  state.lambda_pot = CONST.wien / T_metal_avg;
  state.lambda_flame = CONST.wien / state.T_flame;
  state.E_pot = state.emissivity * CONST.sigma * Math.pow(T_metal_avg, 4);
}

// ------------------------------------------------------------
// 色マッピングヘルパー
// ------------------------------------------------------------
function tempToColor(T, Tmin = 293, Tmax = 950) {
  const t = Math.max(0, Math.min(1, (T - Tmin) / (Tmax - Tmin)));
  // 青/銀グレー -> 橙 -> 赤 -> 白黄
  if (t < 0.35) {
    const k = t / 0.35;
    const r = Math.round(148 + k * 75);
    const g = Math.round(163 - k * 20);
    const b = Math.round(184 - k * 90);
    return `rgb(${r},${g},${b})`;
  } else if (t < 0.75) {
    const k = (t - 0.35) / 0.40;
    const r = Math.round(223 + k * 32);
    const g = Math.round(143 - k * 85);
    const b = Math.round(94 - k * 70);
    return `rgb(${r},${g},${b})`;
  } else {
    const k = (t - 0.75) / 0.25;
    const r = 255;
    const g = Math.round(58 + k * 155);
    const b = Math.round(24 + k * 90);
    return `rgb(${r},${g},${b})`;
  }
}

function waterTempColor(T) {
  const t = Math.max(0, Math.min(1, (T - 293) / 80));
  const r = Math.round(30 + t * 210);
  const g = Math.round(135 + (1 - Math.abs(t - 0.5) * 2) * 35 - t * 30);
  const b = Math.round(235 - t * 175);
  return `rgb(${r},${g},${b})`;
}

// ------------------------------------------------------------
// 1. マクロ鍋キャンバス描画
// ------------------------------------------------------------
function drawMacro(dt) {
  const ctx = ctxs.macroCanvas;
  const W = canvases.macroCanvas.width;
  const H = canvases.macroCanvas.height;
  ctx.clearRect(0, 0, W, H);

  // 背景グラデーション
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#f8fafc');
  bg.addColorStop(1, '#f1efe8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const potX = 250, potW = 400, potY = 140, potH = 195;
  const wallT = 14;
  const focus = state.focus;

  // --- コンロ台・五徳 ---
  ctx.fillStyle = '#334155';
  ctx.fillRect(potX - 30, potY + potH + 34, potW + 60, 14);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(potX + 95, potY + potH + 22, potW - 190, 14);
  // 五徳の爪
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(potX + 35, potY + potH + 34);
  ctx.lineTo(potX + 60, potY + potH + 2);
  ctx.moveTo(potX + potW - 35, potY + potH + 34);
  ctx.lineTo(potX + potW - 60, potY + potH + 2);
  ctx.stroke();

  // --- ガス炎 ---
  if (state.power > 10) {
    const pRatio = state.power / 3000;
    const flameCount = 11;
    for (let i = 0; i < flameCount; i++) {
      const fx = potX + 108 + (i / (flameCount - 1)) * (potW - 216);
      const fh = (12 + 24 * pRatio) * (0.85 + 0.25 * Math.sin(state.time * 16 + i * 1.7));
      const fw = 8 + 5 * pRatio;

      const grad = ctx.createRadialGradient(fx, potY + potH + 22, 1, fx, potY + potH + 22 - fh * 0.4, fh);
      grad.addColorStop(0, 'rgba(96, 165, 250, 0.95)');
      grad.addColorStop(0.55, 'rgba(59, 130, 246, 0.75)');
      grad.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(fx - fw, potY + potH + 22);
      ctx.quadraticCurveTo(fx, potY + potH + 22 - fh * 1.4, fx + fw, potY + potH + 22);
      ctx.closePath();
      ctx.fill();
    }
  }

  // --- 鍋内の水 ---
  if (state.waterMass > 0.01) {
    const waterFillRatio = 0.32 + 0.52 * (state.waterMass / 2.5);
    const waterTop = potY + potH - wallT - (potH - wallT - 12) * waterFillRatio;
    const waterBot = potY + potH - wallT;
    const waterLeft = potX + wallT;
    const waterRight = potX + potW - wallT;
    const waterW = waterRight - waterLeft;
    const waterH = waterBot - waterTop;

    const wGrad = ctx.createLinearGradient(0, waterBot, 0, waterTop);
    wGrad.addColorStop(0, 'rgba(239, 68, 68, 0.22)');
    wGrad.addColorStop(0.45, 'rgba(14, 165, 233, 0.24)');
    wGrad.addColorStop(1, 'rgba(56, 189, 248, 0.20)');
    ctx.fillStyle = wGrad;
    ctx.fillRect(waterLeft, waterTop, waterW, waterH);

    // 対流アニメーション（自然対流ロール）
    const convAlpha = (focus === 'all' || focus === 'convection') ? 1.0 : 0.2;
    ctx.save();
    ctx.globalAlpha = convAlpha;

    const convSpeed = 0.08 + 0.55 * Math.min(1, Math.pow(Math.max(1, state.Ra) / 1e7, 0.25));

    // 2つの対流ロール流線矢印
    drawConvectionLoop(ctx, waterLeft + waterW * 0.26, waterTop + waterH * 0.52, waterW * 0.17, waterH * 0.34, true, state.time * convSpeed * 2.5);
    drawConvectionLoop(ctx, waterLeft + waterW * 0.74, waterTop + waterH * 0.52, waterW * 0.17, waterH * 0.34, false, state.time * convSpeed * 2.5);

    // 水分子トレーサー更新＆描画
    for (const p of waterParticles) {
      // Boussinesq対流ロール速度場（中央上昇・壁側下降）
      const cx = p.u - 0.5; // -0.5..0.5
      const cy = p.v - 0.5;
      const sign = cx >= 0 ? 1 : -1;
      const rx = Math.abs(cx) * 2; // 0..1
      // 渦速度
      const vu = sign * Math.sin(Math.PI * rx) * Math.cos(Math.PI * (p.v)) * 0.45;
      const vv = -Math.cos(Math.PI * rx) * Math.sin(Math.PI * p.v) * 0.55;

      p.u += vu * convSpeed * dt * 1.4;
      p.v += vv * convSpeed * dt * 1.4;
      if (p.u < 0.02) p.u = 0.02 + Math.random() * 0.03;
      if (p.u > 0.98) p.u = 0.98 - Math.random() * 0.03;
      if (p.v < 0.03) p.v = 0.03 + Math.random() * 0.03;
      if (p.v > 0.97) p.v = 0.97 - Math.random() * 0.03;

      const px = waterLeft + p.u * waterW;
      const py = waterTop + p.v * waterH;
      const localT = state.T_water + (p.v - 0.5) * (state.T_bottom - state.T_water) * 0.7;
      ctx.fillStyle = waterTempColor(localT);
      ctx.beginPath();
      ctx.arc(px, py, 3.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // 沸騰気泡
    const boilIntensity = state.T_water >= 365 ? Math.min(1, (state.T_water - 365) / 8 + state.m_evap * 400) : 0;
    for (const b of bubbleParticles) {
      if (boilIntensity > 0.05) {
        b.v -= (0.35 + boilIntensity * 0.7) * dt;
        if (b.v < 0.02) {
          b.v = 0.96;
          b.u = 0.08 + Math.random() * 0.84;
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.fillStyle = 'rgba(224,242,254,0.6)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(waterLeft + b.u * waterW, waterTop + b.v * waterH, b.r * (0.5 + 0.6 * boilIntensity), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 水面の波線
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = waterLeft; x <= waterRight; x += 8) {
      const wave = Math.sin(x * 0.06 + state.time * 5) * (1.2 + boilIntensity * 2.5);
      if (x === waterLeft) ctx.moveTo(x, waterTop + wave);
      else ctx.lineTo(x, waterTop + wave);
    }
    ctx.stroke();
    ctx.restore();
  }

  // --- 水蒸気（気体対流プルーム） ---
  if (state.waterMass > 0.01) {
    const convAlpha = (focus === 'all' || focus === 'convection') ? 1.0 : 0.2;
    const evapVisual = Math.min(1, 0.12 + (state.T_water - 293) / 80 + state.m_evap * 600);
    ctx.save();
    ctx.globalAlpha = convAlpha * evapVisual;
    for (const s of steamParticles) {
      const riseSpeed = 0.22 + 0.55 * evapVisual;
      s.y -= riseSpeed * dt;
      s.x += Math.sin(state.time * 3 + s.y * 12) * 0.05 * dt;
      if (s.y < 0.05) {
        s.y = 0.98;
        s.x = 0.28 + Math.random() * 0.44;
      }
      const sx = potX + s.x * potW;
      const sy = 16 + s.y * (potY + 25);
      const fade = Math.sin(s.y * Math.PI);
      ctx.fillStyle = `rgba(13, 148, 136, ${0.65 * fade})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2 + (1 - s.y) * 3.0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // --- ステンレス鍋本体（断面表現） ---
  const cBot = tempToColor(state.T_bottom);
  const cWall = tempToColor(state.T_wall);
  const potGrad = ctx.createLinearGradient(0, potY + potH, 0, potY);
  potGrad.addColorStop(0, cBot);
  potGrad.addColorStop(0.35, cWall);
  potGrad.addColorStop(1, '#94a3b8');

  ctx.fillStyle = potGrad;
  // 左壁
  ctx.fillRect(potX, potY, wallT, potH);
  // 右壁
  ctx.fillRect(potX + potW - wallT, potY, wallT, potH);
  // 底面
  ctx.fillRect(potX, potY + potH - wallT, potW, wallT);

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.strokeRect(potX, potY, wallT, potH);
  ctx.strokeRect(potX + potW - wallT, potY, wallT, potH);
  ctx.strokeRect(potX, potY + potH - wallT, potW, potH);

  // 取っ手
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(potX, potY + 24);
  ctx.lineTo(potX - 42, potY + 14);
  ctx.moveTo(potX + potW, potY + 24);
  ctx.lineTo(potX + potW + 42, potY + 14);
  ctx.stroke();

  // --- 伝導矢印（鍋壁を上る熱流） ---
  const condAlpha = (focus === 'all' || focus === 'conduction') ? 1.0 : 0.2;
  if (state.q_cond > 2) {
    ctx.save();
    ctx.globalAlpha = condAlpha;
    const flowPhase = (state.time * (0.8 + Math.min(2.5, state.q_cond / 400))) % 1;
    [potX + wallT / 2, potX + potW - wallT / 2].forEach(wx => {
      for (let k = 0; k < 3; k++) {
        const t = (flowPhase + k / 3) % 1;
        const ay = potY + potH - 18 - t * (potH - 36);
        ctx.fillStyle = '#fef08a';
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(wx, ay - 7);
        ctx.lineTo(wx - 5, ay + 4);
        ctx.lineTo(wx + 5, ay + 4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    });
    ctx.restore();
  }

  // --- 熱放射（電磁波：温度に応じた波長と強度） ---
  const radAlpha = (focus === 'all' || focus === 'radiation') ? 1.0 : 0.18;
  ctx.save();
  ctx.globalAlpha = radAlpha;
  const T_avg = 0.5 * (state.T_bottom + state.T_wall);
  const radNorm = Math.min(1, Math.pow(T_avg / 850, 2)); // 視覚的強度
  const waveFreq = 0.12 + 0.28 * Math.min(1, (T_avg - 293) / 700); // 温度が高いほど短波長（密な波）
  const waveAmp = 4 + 7 * radNorm;
  const radColor = T_avg > 780 ? '#f97316' : (T_avg > 450 ? '#ef4444' : '#a855f7');

  const rayYs = [potY + 45, potY + 100, potY + 150];
  rayYs.forEach((ry, idx) => {
    // 左向き放射波
    drawRadiationWave(ctx, potX - 10, ry, -1, 130, waveFreq, waveAmp, radColor, state.time * 6 + idx);
    // 右向き放射波
    drawRadiationWave(ctx, potX + potW + 10, ry, 1, 130, waveFreq, waveAmp, radColor, state.time * 6 + idx);
  });
  ctx.restore();

  // --- ラベル注釈 ---
  ctx.font = '700 13px "Zen Maru Gothic", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#b91c1c';
  ctx.fillText(`⚡ 伝導 (自由電子)`, 24, potY + potH - 12);
  ctx.font = '500 11px "Zen Maru Gothic", sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText(`k = ${MATERIALS[state.material].k} W/(m·K)`, 24, potY + potH + 5);

  ctx.font = '700 13px "Zen Maru Gothic", sans-serif';
  ctx.fillStyle = '#0369a1';
  ctx.textAlign = 'center';
  ctx.fillText(state.waterMass > 0.01 ? '🌀 自然対流（液体：水分子循環）' : '⚠️ 空焚き状態（空気対流のみ）', potX + potW / 2, potY + potH - 22);

  ctx.fillStyle = '#0d9488';
  ctx.fillText(state.waterMass > 0.01 ? '☁️ 気体対流（蒸発・水蒸気上昇）' : '高温上昇気流', potX + potW / 2, 34);

  ctx.font = '700 13px "Zen Maru Gothic", sans-serif';
  ctx.fillStyle = radColor;
  ctx.textAlign = 'right';
  ctx.fillText('☀️ 熱放射（電磁波）', W - 22, potY + 28);
  ctx.font = '500 11px "Zen Maru Gothic", sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText(`λ_max = ${state.lambda_pot.toFixed(1)} μm`, W - 22, potY + 45);

  // --- 図中の状態別温度＆蒸発速度ラベルバッジ ---
  const hasWaterNow = state.waterMass > 0.01;
  const drawTag = (cx, cy, text, borderColor, bgColor, textColor) => {
    ctx.font = '700 11.5px "Zen Maru Gothic", sans-serif';
    const tw = ctx.measureText(text).width;
    const bw = tw + 18, bh = 23;
    ctx.fillStyle = bgColor;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(cx - bw / 2, cy - bh / 2, bw, bh, 999);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + 0.5);
    ctx.textBaseline = 'alphabetic';
  };

  // 鍋上（水蒸気 or 乾燥上昇気流）
  if (hasWaterNow) {
    drawTag(
      potX + potW / 2, 56,
      `水蒸気 ${Math.round(state.T_steam - 273.15)}℃ (${Math.round(state.T_steam)}K) ｜ 蒸発 ${(state.m_evap * 1000).toFixed(2)} g/s`,
      '#0d9488', 'rgba(240, 253, 250, 0.94)', '#0f766e'
    );
  } else {
    drawTag(
      potX + potW / 2, 56,
      `乾燥上昇気流 ${Math.round(state.T_steam - 273.15)}℃ (${Math.round(state.T_steam)}K) ｜ 蒸発なし`,
      '#ea580c', 'rgba(255, 247, 237, 0.94)', '#c2410c'
    );
  }

  // 鍋内（水温 or 空焚き）
  if (hasWaterNow) {
    drawTag(
      potX + potW / 2, potY + potH * 0.48,
      `水温 ${Math.round(state.T_water - 273.15)}℃ (${Math.round(state.T_water)}K) ｜ ${state.waterMass.toFixed(2)} L`,
      '#0284c7', 'rgba(240, 249, 255, 0.92)', '#0369a1'
    );
  } else {
    drawTag(
      potX + potW / 2, potY + potH * 0.48,
      '水なし（空焚き状態）',
      '#dc2626', 'rgba(254, 242, 242, 0.94)', '#b91c1c'
    );
  }

  // 下部：鍋底・炎・鍋壁の温度タグ（引き出し線付き）
  const yTagBot = 406;
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(potX + 32, potY + potH);
  ctx.lineTo(220, yTagBot - 12);
  ctx.moveTo(potX + potW - 7, potY + potH * 0.55);
  ctx.lineTo(680, yTagBot - 12);
  ctx.stroke();

  drawTag(
    220, yTagBot,
    `鍋底 ${Math.round(state.T_bottom - 273.15)}℃ (${Math.round(state.T_bottom)}K)`,
    '#dc2626', '#fef2f2', '#b91c1c'
  );
  drawTag(
    450, yTagBot,
    state.power > 10 ? `🔥 炎 ${Math.round(state.T_flame - 273.15)}℃ (${Math.round(state.T_flame)}K)` : '🔥 炎 消火',
    '#f97316', '#fff7ed', '#c2410c'
  );
  drawTag(
    680, yTagBot,
    `鍋側面 ${Math.round(state.T_wall - 273.15)}℃ (${Math.round(state.T_wall)}K)`,
    '#ea580c', '#fff7ed', '#c2410c'
  );
}

function drawConvectionLoop(ctx, cx, cy, rx, ry, clockwise, phase) {
  ctx.strokeStyle = 'rgba(2, 132, 199, 0.45)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([7, 6]);
  ctx.lineDashOffset = clockwise ? -phase * 14 : phase * 14;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawRadiationWave(ctx, startX, y, dir, len, freq, amp, color, phase) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (let d = 0; d <= len; d += 3) {
    const px = startX + dir * d;
    const py = y + Math.sin(d * freq - phase) * amp * Math.min(1, d / 20);
    if (d === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // 先端矢印
  const endX = startX + dir * (len + 6);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(endX, y);
  ctx.lineTo(endX - dir * 9, y - 5);
  ctx.lineTo(endX - dir * 9, y + 5);
  ctx.closePath();
  ctx.fill();
}

// ------------------------------------------------------------
// 2. ミクロ伝導（金属結晶格子と自由電子）
// ------------------------------------------------------------
function drawConductionMicro(dt) {
  const ctx = ctxs.conductionCanvas;
  const W = canvases.conductionCanvas.width;
  const H = canvases.conductionCanvas.height;
  ctx.clearRect(0, 0, W, H);

  // 背景温度グラデーション（下：高温鍋底、上：低温鍋壁）
  const bg = ctx.createLinearGradient(0, H, 0, 0);
  bg.addColorStop(0, '#fff1f2');
  bg.addColorStop(1, '#f8fafc');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const T_bot = state.T_bottom;
  const T_wall = state.T_wall;
  const mat = MATERIALS[state.material];

  // 結晶格子（陽イオン）の熱振動
  for (const ion of latticeIons) {
    const frac = ion.row / 3; // 0(上) .. 1(下:高温)
    const T_local = T_wall + frac * (T_bot - T_wall);
    const vibAmp = 1.2 + 5.5 * Math.min(1, (T_local - 290) / 600);
    const vx = Math.sin(state.time * 18 + ion.phaseX) * vibAmp;
    const vy = Math.cos(state.time * 21 + ion.phaseY) * vibAmp;

    ctx.fillStyle = tempToColor(T_local, 293, 900);
    ctx.strokeStyle = 'rgba(30,41,59,0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(ion.bx + vx, ion.by + vy, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fff';
    ctx.font = '700 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('+', ion.bx + vx, ion.by + vy);
  }

  // 自由電子の運動（速度は sqrt(T) に比例、さらに熱流束による上向きエネルギー輸送）
  const speedFactor = (state.v_e_th / 115) * (0.7 + 0.6 * mat.eDensity);
  const activeCount = Math.round(freeElectrons.length * mat.eDensity);
  const driftUp = Math.min(0.45, state.q_cond / 2500);

  for (let i = 0; i < activeCount; i++) {
    const e = freeElectrons[i];
    const spd = (95 + 110 * e.energy) * speedFactor;
    e.x += e.dx * spd * dt;
    e.y += (e.dy - driftUp * e.energy) * spd * dt;

    // 境界反射＋熱交換
    if (e.x < 10) { e.x = 10; e.dx = Math.abs(e.dx); }
    if (e.x > W - 10) { e.x = W - 10; e.dx = -Math.abs(e.dx); }
    if (e.y < 14) {
      e.y = 14;
      e.dy = Math.abs(e.dy);
      e.energy = Math.max(0.1, e.energy * 0.45); // 上端で熱を渡して冷える
    }
    if (e.y > H - 14) {
      e.y = H - 14;
      e.dy = -Math.abs(e.dy);
      e.energy = Math.min(1.0, 0.55 + 0.45 * Math.min(1, (T_bot - 293) / 400)); // 下端で熱を受け取る
    }

    // ランダム散乱（格子散乱：SUSは散乱が多い）
    const scatterProb = state.material === 'sus304' ? 0.08 : 0.025;
    if (Math.random() < scatterProb) {
      const ang = Math.random() * Math.PI * 2;
      e.dx = Math.cos(ang);
      e.dy = Math.sin(ang);
    }

    ctx.fillStyle = e.energy > 0.6 ? '#ef4444' : '#2563eb';
    ctx.beginPath();
    ctx.arc(e.x, e.y, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // 速度ベクトル尾
    ctx.strokeStyle = e.energy > 0.6 ? 'rgba(239,68,68,0.45)' : 'rgba(37,99,235,0.4)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(e.x, e.y);
    ctx.lineTo(e.x - e.dx * 8 * speedFactor, e.y - e.dy * 8 * speedFactor);
    ctx.stroke();
  }

  // ラベル
  ctx.textBaseline = 'alphabetic';
  ctx.font = '700 10px "Zen Maru Gothic", sans-serif';
  ctx.fillStyle = '#1e293b';
  ctx.textAlign = 'left';
  ctx.fillText('▲ 低温側（鍋壁上）', 8, 13);
  ctx.fillStyle = '#b91c1c';
  ctx.fillText('▼ 高温側（鍋底・炎）', 8, H - 5);
}

// ------------------------------------------------------------
// 3. ミクロ対流（液体 vs 気体分子運動 & Maxwell-Boltzmann分布）
// ------------------------------------------------------------
function drawConvectionMicro(dt) {
  const ctx = ctxs.convectionMicroCanvas;
  const W = canvases.convectionMicroCanvas.width;
  const H = canvases.convectionMicroCanvas.height;
  ctx.clearRect(0, 0, W, H);

  const hasWater = state.waterMass > 0.01;
  const T_amb = state.ambientC + 273.15;

  // 左：液体領域(または室温空気)、右：気体領域(水蒸気または加熱空気)
  ctx.fillStyle = hasWater ? '#eff6ff' : '#f8fafc';
  ctx.fillRect(0, 0, W / 2, H);
  ctx.fillStyle = hasWater ? '#f0fdfa' : '#fff7ed';
  ctx.fillRect(W / 2, 0, W / 2, H);

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(W / 2, 0);
  ctx.lineTo(W / 2, H);
  ctx.stroke();

  if (hasWater) {
    // 液体分子（密で振動・短い自由行程）
    const liqSpd = (state.v_water_rms / 650) * 42;
    for (const m of microLiquids) {
      m.ang += (Math.random() - 0.5) * 1.4; // 頻繁な衝突
      m.x += Math.cos(m.ang) * liqSpd * dt;
      m.y += (Math.sin(m.ang) * liqSpd - 6) * dt;
      if (m.x < 8) m.x = W / 2 - 10;
      if (m.x > W / 2 - 8) m.x = 10;
      if (m.y < 20) m.y = H - 8;
      if (m.y > H - 6) m.y = 22;

      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.arc(m.x, m.y, 4.0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // 空焚き時：左半分は室温空気（低密度気体）
    const airAmbSpd = (state.v_water_rms / 500) * 115;
    for (let i = 0; i < 20; i++) {
      const m = microLiquids[i];
      m.x += Math.cos(m.ang) * airAmbSpd * dt;
      m.y += Math.sin(m.ang) * airAmbSpd * dt;
      if (m.x < 8) { m.x = 8; m.ang = Math.PI - m.ang; }
      if (m.x > W / 2 - 8) { m.x = W / 2 - 8; m.ang = Math.PI - m.ang; }
      if (m.y < 22) { m.y = 22; m.ang = -m.ang; }
      if (m.y > H - 8) { m.y = H - 8; m.ang = -m.ang; }

      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.arc(m.x, m.y, 3.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 右半分：気体分子（水蒸気 or 加熱空気）
  const gasSpd = (state.v_steam_rms / 650) * 165;
  const gasColor = hasWater ? '#0d9488' : '#ea580c';
  const tailColor = hasWater ? 'rgba(13,148,136,0.35)' : 'rgba(234,88,12,0.38)';
  for (const g of microGases) {
    g.x += g.dx * gasSpd * dt;
    g.y += g.dy * gasSpd * dt;
    if (g.x < W / 2 + 8) { g.x = W / 2 + 8; g.dx = Math.abs(g.dx); }
    if (g.x > W - 8) { g.x = W - 8; g.dx = -Math.abs(g.dx); }
    if (g.y < 22) { g.y = 22; g.dy = Math.abs(g.dy); }
    if (g.y > H - 8) { g.y = H - 8; g.dy = -Math.abs(g.dy); }

    ctx.strokeStyle = tailColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(g.x, g.y);
    ctx.lineTo(g.x - g.dx * 12, g.y - g.dy * 12);
    ctx.stroke();

    ctx.fillStyle = gasColor;
    ctx.beginPath();
    ctx.arc(g.x, g.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.font = '700 11px "Zen Maru Gothic", sans-serif';
  ctx.textAlign = 'left';
  if (hasWater) {
    ctx.fillStyle = '#0369a1';
    ctx.fillText(`液体（水 ${Math.round(state.T_water - 273.15)}℃）高密度`, 8, 14);
    ctx.fillStyle = '#0f766e';
    ctx.fillText(`気体（水蒸気 ${Math.round(state.T_steam - 273.15)}℃）高速`, W / 2 + 8, 14);
  } else {
    ctx.fillStyle = '#475569';
    ctx.fillText(`気体（室温空気 ${Math.round(T_amb - 273.15)}℃）`, 8, 14);
    ctx.fillStyle = '#c2410c';
    ctx.fillText(`気体（加熱空気 ${Math.round(state.T_steam - 273.15)}℃）高速`, W / 2 + 8, 14);
  }

  // --- Maxwell-Boltzmann 速度分布グラフ ---
  drawMBDistribution();
}

function drawMBDistribution() {
  const ctx = ctxs.mbDistCanvas;
  const W = canvases.mbDistCanvas.width;
  const H = canvases.mbDistCanvas.height;
  ctx.clearRect(0, 0, W, H);

  const hasWater = state.waterMass > 0.01;
  const T_amb = state.ambientC + 273.15;
  const M_mol = hasWater ? CONST.M_H2O : 0.02897;
  const m_mol = M_mol / CONST.NA;

  const padL = 32, padR = 12, padT = 16, padB = 20;
  const gw = W - padL - padR;
  const gh = H - padT - padB;
  const vMax = 1800; // m/s

  // 軸
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, padT);
  ctx.lineTo(padL, padT + gh);
  ctx.lineTo(padL + gw, padT + gh);
  ctx.stroke();

  const mb = (v, T) => {
    const a = m_mol / (2 * CONST.kB * T);
    return 4 * Math.PI * Math.pow(a / Math.PI, 1.5) * v * v * Math.exp(-a * v * v);
  };

  const fPeakRef = mb(Math.sqrt((2 * CONST.R * 293) / M_mol), 293);

  const plotCurve = (T, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 80; i++) {
      const v = (i / 80) * vMax;
      const val = mb(v, T) / fPeakRef;
      const px = padL + (v / vMax) * gw;
      const py = padT + gh - Math.min(1.05, val) * gh * 0.88;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // v_rms 縦線
    const vrms = Math.sqrt((3 * CONST.R * T) / M_mol);
    const vx = padL + (vrms / vMax) * gw;
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(vx, padT);
    ctx.lineTo(vx, padT + gh);
    ctx.stroke();
    ctx.restore();
  };

  if (hasWater) {
    plotCurve(state.T_water, '#0284c7');
    plotCurve(state.T_steam, '#0d9488');
  } else {
    plotCurve(T_amb, '#64748b');
    plotCurve(state.T_steam, '#ea580c');
  }

  ctx.font = '700 10px "Zen Maru Gothic", sans-serif';
  ctx.fillStyle = '#475569';
  ctx.textAlign = 'left';
  ctx.fillText(hasWater ? 'Maxwell-Boltzmann 分子速度分布 (H₂O) [m/s]' : 'Maxwell-Boltzmann 分子速度分布 (空気) [m/s]', padL + 4, 11);
  ctx.textAlign = 'center';
  [0, 600, 1200, 1800].forEach(v => {
    const px = padL + (v / vMax) * gw;
    ctx.fillText(`${v}`, px, H - 5);
  });
}

// ------------------------------------------------------------
// 4. 熱放射スペクトル（プランクの法則・帯域分類・黒体発光色）
// ------------------------------------------------------------
function planckRadiance(lam_um, T) {
  const lam = lam_um * 1e-6;
  const c1 = 2 * CONST.h * CONST.c * CONST.c;
  const c2 = (CONST.h * CONST.c) / (lam * CONST.kB * T);
  if (c2 > 700) return 0;
  return (c1 / Math.pow(lam, 5)) / (Math.exp(c2) - 1) * 1e-6;
}

function computeBandRatios(T) {
  // 0.05 〜 80 μm を対数刻みで数値積分
  const N = 120;
  const lMin = Math.log(0.05), lMax = Math.log(80);
  const dl = (lMax - lMin) / N;
  let uv = 0, vis = 0, nir = 0, mir = 0, fir = 0, total = 0;
  for (let i = 0; i < N; i++) {
    const lam = Math.exp(lMin + (i + 0.5) * dl);
    const dLam = lam * dl;
    const e = planckRadiance(lam, T) * dLam;
    total += e;
    if (lam < 0.38) uv += e;
    else if (lam < 0.78) vis += e;
    else if (lam < 3.0) nir += e;
    else if (lam < 8.0) mir += e;
    else fir += e;
  }
  if (total <= 0) return { uv: 0, vis: 0, nir: 0, mir: 0, fir: 100 };
  return {
    uv: (uv / total) * 100,
    vis: (vis / total) * 100,
    nir: (nir / total) * 100,
    mir: (mir / total) * 100,
    fir: (fir / total) * 100
  };
}

function blackbodyColorInfo(T) {
  if (T < 750) return { css: '#1e293b', name: '不可視(暗)' };
  if (T < 1150) {
    const t = (T - 750) / 400;
    const r = Math.round(90 + t * 155);
    const g = Math.round(10 + t * 35);
    return { css: `rgb(${r},${g},10)`, name: t < 0.45 ? '暗赤色' : '赤色' };
  }
  // 1150K〜6500K 黒体色温度近似
  const temp = T / 100;
  const r = temp <= 66 ? 255 : Math.max(0, Math.min(255, Math.round(329.7 * Math.pow(temp - 60, -0.1332))));
  const g = temp <= 66
    ? Math.max(0, Math.min(255, Math.round(99.47 * Math.log(temp) - 161.12)))
    : Math.max(0, Math.min(255, Math.round(288.12 * Math.pow(temp - 60, -0.0755))));
  const b = temp >= 66 ? 255 : (temp <= 19 ? 0 : Math.max(0, Math.min(255, Math.round(138.52 * Math.log(temp - 10) - 305.04))));
  const name = T < 1500 ? '赤橙色' : (T < 2300 ? '橙黄色' : (T < 4200 ? '電球色' : '白色'));
  return { css: `rgb(${r},${g},${b})`, name };
}

function drawRadiationSpectrum() {
  const ctx = ctxs.radiationCanvas;
  const W = canvases.radiationCanvas.width;
  const H = canvases.radiationCanvas.height;
  ctx.clearRect(0, 0, W, H);

  const padL = 36, padR = 14, padT = 24, padB = 26;
  const gw = W - padL - padR;
  const gh = H - padT - padB;

  const lamMin = 0.25; // μm (UV端含む)
  const lamMax = 14.0; // μm

  // 可視光帯（0.38〜0.78 μm）をレインボー表示
  const visX1 = padL + ((0.38 - lamMin) / (lamMax - lamMin)) * gw;
  const visX2 = padL + ((0.78 - lamMin) / (lamMax - lamMin)) * gw;
  const visGrad = ctx.createLinearGradient(visX1, 0, visX2, 0);
  visGrad.addColorStop(0, 'rgba(139, 92, 246, 0.42)');
  visGrad.addColorStop(0.3, 'rgba(59, 130, 246, 0.42)');
  visGrad.addColorStop(0.55, 'rgba(34, 197, 94, 0.42)');
  visGrad.addColorStop(0.8, 'rgba(234, 179, 8, 0.42)');
  visGrad.addColorStop(1, 'rgba(239, 68, 68, 0.52)');
  ctx.fillStyle = visGrad;
  ctx.fillRect(visX1, padT, Math.max(8, visX2 - visX1), gh);

  // 電磁波帯域境界線（NIR 3μm, MIR 8μm）
  const x3 = padL + ((3.0 - lamMin) / (lamMax - lamMin)) * gw;
  const x8 = padL + ((8.0 - lamMin) / (lamMax - lamMin)) * gw;
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(x3, padT); ctx.lineTo(x3, padT + gh);
  ctx.moveTo(x8, padT); ctx.lineTo(x8, padT + gh);
  ctx.stroke();
  ctx.restore();

  ctx.font = '700 9px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#b91c1c';
  ctx.fillText('可視', (visX1 + visX2) / 2, padT - 6);
  ctx.fillStyle = '#64748b';
  ctx.fillText('近赤外(NIR)', (visX2 + x3) / 2, padT - 6);
  ctx.fillText('中赤外(MIR)', (x3 + x8) / 2, padT - 6);
  ctx.fillText('遠赤外(FIR)', (x8 + padL + gw) / 2, padT - 6);

  // 軸
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, padT);
  ctx.lineTo(padL, padT + gh);
  ctx.lineTo(padL + gw, padT + gh);
  ctx.stroke();

  const planck = planckRadiance;

  // 対数スケール（10^-1.2 〜 10^6.5 W/(m^2·sr·μm)）で室温〜太陽まで表示
  const logMin = -1.2;
  const logMax = (state.compareSun || state.compareBulb) ? 6.8 : 5.3;

  const drawCurve = (T, color, width, label, dashed = false, fillColor = null) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (dashed) ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (let i = 0; i <= 110; i++) {
      const lam = lamMin + (i / 110) * (lamMax - lamMin);
      const B = planck(lam, T);
      const logB = B > 1e-2 ? Math.log10(B) : logMin;
      const norm = Math.max(0, Math.min(1, (logB - logMin) / (logMax - logMin)));
      const px = padL + (i / 110) * gw;
      const py = padT + gh - norm * gh;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    if (fillColor) {
      ctx.lineTo(padL + gw, padT + gh);
      ctx.lineTo(padL, padT + gh);
      ctx.closePath();
      ctx.fillStyle = fillColor;
      ctx.fill();
    }
    ctx.restore();

    // ピークマーカー（ウィーンの変位則）
    const lamPeak = CONST.wien / T;
    if (lamPeak >= lamMin && lamPeak <= lamMax) {
      const Bp = planck(lamPeak, T);
      const logBp = Bp > 1e-2 ? Math.log10(Bp) : logMin;
      const normP = Math.max(0, Math.min(1, (logBp - logMin) / (logMax - logMin)));
      const px = padL + ((lamPeak - lamMin) / (lamMax - lamMin)) * gw;
      const py = padT + gh - normP * gh;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, 3.8, 0, Math.PI * 2);
      ctx.fill();
      if (label) {
        ctx.font = '700 10px "Zen Maru Gothic", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(label, Math.min(W - 80, px + 5), Math.max(padT + 11, py - 4));
      }
    }
  };

  // 室温基準 (300K)
  drawCurve(300, '#94a3b8', 1.4, '室温300K', true, null);
  // 鍋壁温度
  drawCurve(state.T_wall, '#f59e0b', 1.8, `壁 ${Math.round(state.T_wall)}K`, false, null);
  // 鍋底温度（塗りつぶし付きで温度変化を強調）
  drawCurve(state.T_bottom, '#ea580c', 2.4, `鍋底 ${Math.round(state.T_bottom)}K`, false, 'rgba(234, 88, 12, 0.14)');
  // 炎温度
  if (state.power > 10) {
    drawCurve(state.T_flame, '#dc2626', 1.8, `炎 ${Math.round(state.T_flame)}K`, true, null);
  }
  if (state.compareBulb) {
    drawCurve(2800, '#ca8a04', 1.7, '電球2800K', true, null);
  }
  if (state.compareSun) {
    drawCurve(5800, '#0284c7', 1.7, '太陽5800K', true, null);
  }

  // 右上にステファン・ボルツマン則 T^4 強度倍率表示
  const ratioT4 = Math.pow(state.T_bottom / 300, 4);
  ctx.font = '700 10px "Zen Maru Gothic", sans-serif';
  ctx.fillStyle = '#c2410c';
  ctx.textAlign = 'right';
  ctx.fillText(`鍋底放射 (T/300)⁴ = ${ratioT4.toFixed(1)}倍`, W - 16, padT + 12);

  // X軸目盛り
  ctx.font = '600 10px sans-serif';
  ctx.fillStyle = '#475569';
  ctx.textAlign = 'center';
  [1, 3, 6, 9, 12].forEach(lam => {
    const px = padL + ((lam - lamMin) / (lamMax - lamMin)) * gw;
    ctx.fillText(`${lam}μm`, px, H - 7);
  });

  ctx.save();
  ctx.translate(12, padT + gh / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('放射強度 (対数)', 0, 0);
  ctx.restore();
}

// ------------------------------------------------------------
// 5. 鍋モデルの熱等価回路（温度＝電位・熱流＝電流・熱抵抗）
// ------------------------------------------------------------
function drawEquivalentCircuit() {
  const ctx = ctxs.circuitCanvas;
  if (!ctx || !canvases.circuitCanvas) return;
  const W = canvases.circuitCanvas.width;
  const H = canvases.circuitCanvas.height;
  ctx.clearRect(0, 0, W, H);

  ctx.fillStyle = '#fcfbf8';
  ctx.fillRect(0, 0, W, H);

  const T_amb = state.ambientC + 273.15;
  const fmtR = (r) => r >= 99 ? '>99' : (r >= 10 ? r.toFixed(1) : r.toFixed(3));

  // 主要座標（配線交差ゼロ・重なりゼロ配置）
  const xSrc = 78, yMid = 158;
  const xBot = 245;
  const yTop = 44, yWallRad = 98, yBot = 266;
  const xWater = 560;
  const xWall = 530;
  const xAmb = 815;

  const modeAlpha = (mode) => {
    if (state.focus === 'all' || mode === 'src') return 1.0;
    return state.focus === mode ? 1.0 : 0.22;
  };
  const modeHighlight = (mode) => state.focus !== 'all' && state.focus === mode;

  // --- 配線と熱流ドット ---
  const drawBranch = (pts, qVal, color, mode = 'src') => {
    ctx.save();
    ctx.globalAlpha = modeAlpha(mode);
    const hl = modeHighlight(mode);
    ctx.strokeStyle = hl ? color : '#94a3b8';
    ctx.lineWidth = hl ? 3.8 : 2.2;
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // 熱流ドットアニメーション
    if (qVal > 1) {
      let totalLen = 0;
      const segs = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const dx = pts[i + 1][0] - pts[i][0];
        const dy = pts[i + 1][1] - pts[i][1];
        const len = Math.hypot(dx, dy);
        segs.push({ x1: pts[i][0], y1: pts[i][1], dx, dy, len });
        totalLen += len;
      }
      const speed = 28 + Math.min(140, qVal * 0.08);
      const count = Math.max(2, Math.min(8, Math.round(totalLen / 75)));
      for (let k = 0; k < count; k++) {
        const dist = ((state.time * speed + (k * totalLen) / count) % totalLen);
        let acc = 0;
        for (const s of segs) {
          if (dist <= acc + s.len) {
            const t = (dist - acc) / s.len;
            const px = s.x1 + s.dx * t;
            const py = s.y1 + s.dy * t;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(px, py, hl ? 4.6 : 3.6, 0, Math.PI * 2);
            ctx.fill();
            break;
          }
          acc += s.len;
        }
      }
    }
    ctx.restore();
  };

  // 抵抗記号描画（ギザギザ）
  const drawResistor = (cx, cy, color, labelTop, labelBot, mode = 'src') => {
    ctx.save();
    ctx.globalAlpha = modeAlpha(mode);
    const hl = modeHighlight(mode);
    const rw = 64, rh = 11;
    ctx.fillStyle = '#fcfbf8';
    ctx.fillRect(cx - rw / 2 - 4, cy - rh - 2, rw + 8, rh * 2 + 4);

    ctx.strokeStyle = color;
    ctx.lineWidth = hl ? 3.2 : 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - rw / 2 - 4, cy);
    ctx.lineTo(cx - rw / 2, cy);
    const teeth = 6;
    for (let i = 0; i < teeth; i++) {
      const tx = cx - rw / 2 + ((i + 0.5) / teeth) * rw;
      const ty = cy + (i % 2 === 0 ? -rh : rh);
      ctx.lineTo(tx, ty);
    }
    ctx.lineTo(cx + rw / 2, cy);
    ctx.lineTo(cx + rw / 2 + 4, cy);
    ctx.stroke();

    ctx.font = '700 11px "Zen Maru Gothic", sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.fillText(labelTop, cx, cy - 16);
    ctx.font = '600 10.5px "Zen Maru Gothic", sans-serif';
    ctx.fillStyle = '#334155';
    ctx.fillText(labelBot, cx, cy + 23);
    ctx.restore();
  };

  const hasWater = state.waterMass > 0.01;

  // 配線ルート
  // 火炎→鍋底：対流パス（上）と放射パス（下）の2並列
  drawBranch([[xSrc + 22, yMid - 10], [xBot - 42, yMid - 10]], state.Q_flame_conv, '#0284c7', 'convection');
  drawBranch([[xSrc + 22, yMid + 10], [xBot - 42, yMid + 10]], state.Q_flame_rad, '#ea580c', 'radiation');
  // 上段：対流（水あり: 鍋底→水→周囲 / 空焚き: 鍋底→空気→周囲）
  if (hasWater) {
    drawBranch([[xBot, yMid], [xBot, yTop], [xWater, yTop], [xAmb, yTop], [xAmb, yMid]], state.Q_conv_water, '#0284c7', 'convection');
  } else {
    drawBranch([[xBot, yMid], [xBot, yTop], [xAmb, yTop], [xAmb, yMid]], state.Q_conv_water, '#64748b', 'convection');
  }
  // 中上段：鍋壁からの放射（鍋壁→周囲、交差なし）
  drawBranch([[xWall, yMid], [xWall, yWallRad], [xAmb, yWallRad], [xAmb, yMid]], state.Q_rad_wall, '#f59e0b', 'radiation');
  // 中段：伝導（鍋底→鍋壁）＋空気対流（鍋壁→周囲）
  drawBranch([[xBot, yMid], [xWall, yMid]], state.q_cond, '#dc2626', 'conduction');
  drawBranch([[xWall, yMid], [xAmb, yMid]], state.Q_conv_air, '#0d9488', 'convection');
  // 下段：鍋底からの放射（鍋底→周囲）
  drawBranch([[xBot, yMid], [xBot, yBot], [xAmb, yBot], [xAmb, yMid]], state.Q_rad_bot, '#ea580c', 'radiation');

  // 抵抗記号配置
  if (hasWater) {
    drawResistor(
      (xBot + xWater) / 2 - 14, yTop, '#0284c7',
      `R_conv = ${fmtR(state.R_conv_w)} K/W`,
      `水対流 Q = ${Math.round(state.Q_conv_water)} W`,
      'convection'
    );
  } else {
    drawResistor(
      (xBot + xAmb) / 2, yTop, '#64748b',
      `R_conv,dry = ${fmtR(state.R_conv_w)} K/W`,
      `空焚き対流 Q = ${Math.round(state.Q_conv_water)} W`,
      'convection'
    );
  }
  drawResistor(
    (xWall + xAmb) / 2, yWallRad, '#d97706',
    `R_rad,wall = ${fmtR(state.R_rad_wall)} K/W`,
    `鍋壁放射 Q = ${Math.round(state.Q_rad_wall)} W`,
    'radiation'
  );
  drawResistor(
    (xBot + xWall) / 2, yMid, '#dc2626',
    `R_cond = ${fmtR(state.R_cond)} K/W`,
    `伝導 Q = ${Math.round(state.q_cond)} W`,
    'conduction'
  );
  drawResistor(
    (xWall + xAmb) / 2, yMid, '#0d9488',
    `R_air = ${fmtR(state.R_conv_air)} K/W`,
    `空冷 Q = ${Math.round(state.Q_conv_air)} W`,
    'convection'
  );
  drawResistor(
    (xBot + xAmb) / 2, yBot, '#ea580c',
    `R_rad,bot = ${fmtR(state.R_rad_bot)} K/W`,
    `底面放射 Q = ${Math.round(state.Q_rad_bot)} W`,
    'radiation'
  );

  // 熱源シンボル（左端）
  ctx.fillStyle = '#fff7ed';
  ctx.strokeStyle = '#f97316';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(xSrc, yMid, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#c2410c';
  ctx.font = '700 11px "Zen Maru Gothic", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('炎熱源', xSrc, yMid - 4);
  ctx.font = '700 10.5px sans-serif';
  ctx.fillText(`${Math.round(state.Q_in_bot)} W`, xSrc, yMid + 11);
  ctx.fillStyle = '#64748b';
  ctx.font = '600 9.5px sans-serif';
  ctx.fillText(`T_flame=${Math.round(state.T_flame)}K`, xSrc, yMid + 37);

  // ノード描画ヘルパー
  const drawNode = (x, y, title, T_k, borderColor, bgColor) => {
    ctx.fillStyle = bgColor;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(x - 42, y - 19, 84, 38, 9);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    ctx.font = '700 10.5px "Zen Maru Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, x, y - 3);
    ctx.fillStyle = borderColor;
    ctx.font = '700 11px sans-serif';
    ctx.fillText(`${Math.round(T_k - 273.15)}℃ (${Math.round(T_k)}K)`, x, y + 12);
  };

  drawNode(xBot, yMid, '鍋底 T_bot', state.T_bottom, '#dc2626', '#fef2f2');
  drawNode(xWall, yMid, '鍋壁 T_wall', state.T_wall, '#ea580c', '#fff7ed');
  if (hasWater) {
    drawNode(xWater, yTop, '水 T_water', state.T_water, '#0284c7', '#f0f9ff');
  }
  drawNode(xAmb, yMid, '室温 T_∞', T_amb, '#475569', '#f1f5f9');

  // --- 熱コンデンサ（熱容量 C_th = m c_p）描画ヘルパー ---
  const drawCapacitor = (cx, yStart, yCap, color, labelC, qStore, mode = 'src') => {
    ctx.save();
    ctx.globalAlpha = modeAlpha(mode);
    // 縦線
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, yStart);
    ctx.lineTo(cx, yCap - 4);
    ctx.moveTo(cx, yCap + 4);
    ctx.lineTo(cx, yCap + 22);
    ctx.stroke();

    // コンデンサ平行極板 ――||――
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(cx - 14, yCap - 4);
    ctx.lineTo(cx + 14, yCap - 4);
    ctx.moveTo(cx - 14, yCap + 4);
    ctx.lineTo(cx + 14, yCap + 4);
    ctx.stroke();

    // グラウンド記号 (GND)
    const gy = yCap + 22;
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - 11, gy);
    ctx.lineTo(cx + 11, gy);
    ctx.moveTo(cx - 7, gy + 4);
    ctx.lineTo(cx + 7, gy + 4);
    ctx.moveTo(cx - 3, gy + 8);
    ctx.lineTo(cx + 3, gy + 8);
    ctx.stroke();

    // ラベル
    ctx.textAlign = 'left';
    ctx.font = '700 10px "Zen Maru Gothic", sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(labelC, cx + 17, yCap - 1);
    ctx.font = '600 9.5px sans-serif';
    ctx.fillStyle = '#475569';
    const sign = qStore >= 0.5 ? '+' : '';
    ctx.fillText(`蓄熱速度 ${sign}${Math.round(qStore)}W`, cx + 17, yCap + 11);
    ctx.restore();
  };

  // 各ノードへの熱コンデンサ接続（配線と重ならない配置）
  drawCapacitor(xBot + 48, yMid, 202, '#dc2626', `C_bot=${Math.round(state.C_bot_phys)} J/K`, state.Q_store_bot, 'conduction');
  ctx.save();
  ctx.globalAlpha = modeAlpha('conduction');
  ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(xBot + 42, yMid); ctx.lineTo(xBot + 48, yMid); ctx.stroke();
  ctx.restore();

  drawCapacitor(xWall, yMid + 19, 202, '#ea580c', `C_wall=${Math.round(state.C_wall_phys)} J/K`, state.Q_store_wall, 'conduction');

  if (hasWater) {
    drawCapacitor(xWater - 68, yTop, 74, '#0284c7', `C_water=${(state.C_water_phys / 1000).toFixed(2)} kJ/K`, state.Q_store_water, 'convection');
    // 蒸発潜熱シンク表示（水→周囲）
    ctx.save();
    ctx.globalAlpha = modeAlpha('convection');
    ctx.fillStyle = '#0f766e';
    ctx.font = '700 10.5px "Zen Maru Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`潜熱 Q_evap = ${Math.round(state.Q_evap)} W →`, (xWater + xAmb) / 2 + 12, yTop - 10);
    ctx.restore();
  }

  // 入力ラベル（火炎対流・火炎放射それぞれで連動ハイライト）
  const xInMid = (xSrc + 22 + xBot - 42) / 2;
  ctx.save();
  ctx.globalAlpha = modeAlpha('convection');
  ctx.fillStyle = '#0369a1';
  ctx.font = '700 10px "Zen Maru Gothic", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`火炎対流 ${Math.round(state.Q_flame_conv)}W →`, xInMid, yMid - 18);
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = modeAlpha('radiation');
  ctx.fillStyle = '#c2410c';
  ctx.font = '700 10px "Zen Maru Gothic", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`火炎放射 ${Math.round(state.Q_flame_rad)}W →`, xInMid, yMid + 24);
  ctx.restore();
}

// ------------------------------------------------------------
// UI数値更新
// ------------------------------------------------------------
function updateReadouts() {
  // 沸騰バッジ
  if (state.waterMass <= 0.01) {
    el.boilingBadge.textContent = '⚠️ 空焚き高温';
    el.boilingBadge.className = 'badge-pill boil';
  } else if (state.T_water >= 372.0) {
    el.boilingBadge.textContent = '♨️ 沸騰・活発蒸発中';
    el.boilingBadge.className = 'badge-pill boil';
  } else {
    el.boilingBadge.textContent = '🌀 自然対流加熱中';
    el.boilingBadge.className = 'badge-pill conv';
  }

  // 伝熱バランスバー
  const qSum = Math.max(1, state.q_cond + state.q_conv + state.q_rad);
  el.qCondW.textContent = `${Math.round(state.q_cond)} W`;
  el.qConvW.textContent = `${Math.round(state.q_conv)} W`;
  el.qRadW.textContent  = `${Math.round(state.q_rad)} W`;
  el.barCond.style.width = `${Math.min(100, (state.q_cond / qSum) * 100)}%`;
  el.barConv.style.width = `${Math.min(100, (state.q_conv / qSum) * 100)}%`;
  el.barRad.style.width  = `${Math.min(100, (state.q_rad  / qSum) * 100)}%`;

  // ミクロ指標
  if (el.badgeTotalR) el.badgeTotalR.textContent = `合成熱抵抗 R_total = ${state.R_total >= 99 ? '>99' : state.R_total.toFixed(3)} K/W`;
  el.badgeCondSpeed.textContent = `v_th = ${state.v_e_th.toFixed(1)} km/s`;
  el.valElectronV.textContent = `${state.v_e_th.toFixed(1)} km/s`;
  el.valThermalK.textContent = `${MATERIALS[state.material].k} W/(m·K)`;
  el.valQCond.textContent = `${Math.round(state.q_cond)} W`;

  el.badgeFluidVel.textContent = `Ra = ${state.Ra.toExponential(1)}`;
  const hasWaterUI = state.waterMass > 0.01;
  if (el.lblMicroFluid1) el.lblMicroFluid1.textContent = hasWaterUI ? '水分子 RMS速度（液）' : '室温空気 RMS速度（気）';
  if (el.lblMicroFluid2) el.lblMicroFluid2.textContent = hasWaterUI ? '水蒸気 RMS速度（気）' : '加熱空気 RMS速度（気）';
  if (el.noteConvection) {
    el.noteConvection.textContent = hasWaterUI
      ? '液体は密に衝突しつつ浮力で循環し、高温分子が気相へ蒸発してさらに高速で上昇します。'
      : '空焚き時は鍋底で温められた空気の流塊が浮力で上昇し、室温空気と混ざりながら対流します。';
  }
  el.valWaterRms.textContent = `${Math.round(state.v_water_rms)} m/s`;
  el.valSteamRms.textContent = `${Math.round(state.v_steam_rms)} m/s`;
  el.valConvH.textContent = `${Math.round(state.h_conv)} W/(m²·K) / Nu=${state.Nu.toFixed(1)}`;
  if (el.valMassTrans) {
    el.valMassTrans.textContent = state.waterMass > 0.01
      ? `${(state.k_c * 1000).toFixed(1)} mm/s / Sh=${state.Sh.toFixed(1)}`
      : '--';
  }
  if (el.waterMassSlider && document.activeElement !== el.waterMassSlider) {
    el.waterMassSlider.value = state.waterMass.toFixed(2);
  }
  if (el.waterMassVal) {
    el.waterMassVal.textContent = state.waterMass > 0.01
      ? `${state.waterMass.toFixed(2)} kg (${state.waterMass.toFixed(2)} L)`
      : '0.00 kg（空焚き）';
  }

  el.badgeRadPeak.textContent = `λ_max = ${state.lambda_pot.toFixed(2)} μm`;
  el.valLambdaPot.textContent = `${state.lambda_pot.toFixed(2)} μm`;
  el.valLambdaFlame.textContent = state.power > 0 ? `${state.lambda_flame.toFixed(2)} μm` : '--';
  el.valStefanPot.textContent = `${Math.round(state.E_pot)} W/m²`;

  // 各放射源の色・電磁波帯域シミュレーションリスト更新
  if (el.radSourcesList) {
    const T_amb = state.ambientC + 273.15;
    const sources = [
      { label: `鍋底 (${Math.round(state.T_bottom)}K)`, T: state.T_bottom },
      { label: `鍋壁 (${Math.round(state.T_wall)}K)`, T: state.T_wall }
    ];
    if (state.power > 10) {
      sources.push({ label: `炎 (${Math.round(state.T_flame)}K)`, T: state.T_flame, isFlame: true });
    }
    sources.push({ label: `室温 (${Math.round(T_amb)}K)`, T: T_amb });
    if (state.compareBulb) sources.push({ label: '電球 (2800K)', T: 2800 });
    if (state.compareSun)  sources.push({ label: '太陽 (5800K)', T: 5800 });

    const key = sources.map(s => `${s.label}`).join('|');
    if (el.radSourcesList.dataset.lastKey !== key) {
      el.radSourcesList.dataset.lastKey = key;
      el.radSourcesList.innerHTML = sources.map(s => {
        const col = blackbodyColorInfo(s.T);
        const b = computeBandRatios(s.T);
        const parts = [];
        if (b.uv >= 1) parts.push(`UV ${Math.round(b.uv)}%`);
        if (b.vis >= 0.5) parts.push(`可視 ${b.vis >= 1 ? Math.round(b.vis) : b.vis.toFixed(1)}%`);
        if (b.nir >= 1) parts.push(`近IR ${Math.round(b.nir)}%`);
        if (b.mir >= 1) parts.push(`中IR ${Math.round(b.mir)}%`);
        if (b.fir >= 1) parts.push(`遠IR ${Math.round(b.fir)}%`);
        const colorTxt = s.isFlame ? `${col.name}(+青化学発光)` : col.name;
        return `<div class="rad-src-row">`
          + `<span class="rad-swatch" style="background:${col.css};" title="${colorTxt}"></span>`
          + `<span class="rad-src-name">${s.label} · ${colorTxt}</span>`
          + `<span class="rad-src-band">${parts.join(' / ')}</span>`
          + `</div>`;
      }).join('');
    }
  }

  // 物理インサイト
  if (state.waterMass <= 0.01 && state.T_bottom > 700) {
    el.physicsInsight.textContent = '🔆 空焚きにより鍋温が急上昇し、T⁴則で熱放射が急増！プランク曲線が短波長側（可視光の赤）へ伸びています。';
  } else if (state.T_water >= 372) {
    el.physicsInsight.textContent = '♨️ 水が沸点に達し、対流熱伝達が潜熱（水蒸気生成）へ転換。水蒸気分子は液体より高速かつ低密度で上昇対流します。';
  } else {
    el.physicsInsight.textContent = `⚡ ${MATERIALS[state.material].name}鍋の自由電子が鍋底から壁へ熱を運び、底面の浮力で2つの自然対流ロールが駆動されています。`;
  }
}

// ------------------------------------------------------------
// メインループ
// ------------------------------------------------------------
let lastTs = 0;
function loop(ts) {
  const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
  lastTs = ts;

  if (state.running) {
    state.time += dt;
    stepPhysics(dt);
  }

  drawMacro(state.running ? dt : 0);
  drawEquivalentCircuit();
  drawConductionMicro(state.running ? dt : 0);
  drawConvectionMicro(state.running ? dt : 0);
  drawRadiationSpectrum();
  updateReadouts();

  requestAnimationFrame(loop);
}

window.addEventListener('DOMContentLoaded', init);
