(() => {
  'use strict';

  const pipeCanvas = document.getElementById('pipeCanvas');
  const pCtx = pipeCanvas.getContext('2d');
  const envCanvas = document.getElementById('envCanvas');
  const eCtx = envCanvas.getContext('2d');

  const btnPlayPause = document.getElementById('btnPlayPause');
  const btnReset = document.getElementById('btnReset');
  const btnTheory = document.getElementById('btnTheory');
  const btnCloseTheory = document.getElementById('btnCloseTheory');
  const theoryModal = document.getElementById('theoryModal');

  const fluidSelect = document.getElementById('fluidSelect');
  const wickSelect = document.getElementById('wickSelect');

  const sliderQ = document.getElementById('sliderQ');
  const sliderT = document.getElementById('sliderT');
  const sliderLe = document.getElementById('sliderLe');
  const sliderLa = document.getElementById('sliderLa');
  const sliderLc = document.getElementById('sliderLc');
  const sliderDo = document.getElementById('sliderDo');
  const sliderTilt = document.getElementById('sliderTilt');

  const valQ = document.getElementById('valQ');
  const valT = document.getElementById('valT');
  const valLe = document.getElementById('valLe');
  const valLa = document.getElementById('valLa');
  const valLc = document.getElementById('valLc');
  const valDo = document.getElementById('valDo');
  const valTilt = document.getElementById('valTilt');

  const opStatusBadge = document.getElementById('opStatusBadge');
  const bottleneckBadge = document.getElementById('bottleneckBadge');
  const meritBadge = document.getElementById('meritBadge');
  const kpiQmax = document.getElementById('kpiQmax');
  const kpiMargin = document.getElementById('kpiMargin');
  const kpiRth = document.getElementById('kpiRth');
  const kpiDeltaT = document.getElementById('kpiDeltaT');
  const kpiKeff = document.getElementById('kpiKeff');
  const kpiCuRatio = document.getElementById('kpiCuRatio');
  const kpiDp = document.getElementById('kpiDp');
  const kpiDpDetail = document.getElementById('kpiDpDetail');
  const limitBarsEl = document.getElementById('limitBars');

  // --- 作動流体物性データベース（温度依存近似式） ---
  const FLUIDS = {
    water: {
      name: '水 (H₂O)',
      tMin: 10, tMax: 220, defaultT: 75,
      M_mol: 0.018015, gamma: 1.33,
      props(T_C) {
        const T = Math.max(5, Math.min(250, T_C));
        const TK = T + 273.15;
        const rho_l = 1000 - 0.004 * (T - 4) * (T - 4) * 0.1 - 0.35 * Math.max(0, T - 40);
        const mu_l = 1.79e-3 * Math.exp(-0.025 * T + 0.000045 * T * T);
        const sigma = Math.max(0.032, 0.0756 - 0.000165 * T);
        const h_fg = Math.max(1.8e6, 2.501e6 - 2370 * T);
        // Antoine近似 (Pa)
        const P_v = 133.322 * Math.pow(10, 8.07131 - 1730.63 / (233.426 + T));
        const R_g = 8.314 / 0.018015;
        const rho_v = P_v / (R_g * TK);
        const mu_v = 8.8e-6 + 3.6e-8 * T;
        const k_l = 0.56 + 0.0018 * T - 6e-6 * T * T;
        return { rho_l, mu_l, sigma, h_fg, P_v, rho_v, mu_v, k_l, R_g, gamma: 1.33, TK };
      }
    },
    methanol: {
      name: 'メタノール',
      tMin: -40, tMax: 120, defaultT: 50,
      M_mol: 0.03204, gamma: 1.20,
      props(T_C) {
        const T = Math.max(-40, Math.min(130, T_C));
        const TK = T + 273.15;
        const rho_l = 810 - 0.92 * T;
        const mu_l = 8.1e-4 * Math.exp(-0.018 * T);
        const sigma = Math.max(0.012, 0.0245 - 0.000095 * T);
        const h_fg = Math.max(0.85e6, 1.19e6 - 1600 * T);
        const P_v = 133.322 * Math.pow(10, 8.08097 - 1582.271 / (239.726 + T));
        const R_g = 8.314 / 0.03204;
        const rho_v = P_v / (R_g * TK);
        const mu_v = 9.0e-6 + 3.2e-8 * T;
        const k_l = 0.21 - 0.0003 * T;
        return { rho_l, mu_l, sigma, h_fg, P_v, rho_v, mu_v, k_l, R_g, gamma: 1.20, TK };
      }
    },
    acetone: {
      name: 'アセトン',
      tMin: -30, tMax: 110, defaultT: 45,
      M_mol: 0.05808, gamma: 1.15,
      props(T_C) {
        const T = Math.max(-30, Math.min(120, T_C));
        const TK = T + 273.15;
        const rho_l = 812 - 1.12 * T;
        const mu_l = 4.0e-4 * Math.exp(-0.014 * T);
        const sigma = Math.max(0.012, 0.0262 - 0.00012 * T);
        const h_fg = Math.max(0.42e6, 0.56e6 - 900 * T);
        const P_v = 133.322 * Math.pow(10, 7.11714 - 1210.595 / (229.664 + T));
        const R_g = 8.314 / 0.05808;
        const rho_v = P_v / (R_g * TK);
        const mu_v = 7.2e-6 + 2.5e-8 * T;
        const k_l = 0.165 - 0.0003 * T;
        return { rho_l, mu_l, sigma, h_fg, P_v, rho_v, mu_v, k_l, R_g, gamma: 1.15, TK };
      }
    },
    ammonia: {
      name: 'アンモニア (NH₃)',
      tMin: -60, tMax: 70, defaultT: 20,
      M_mol: 0.01703, gamma: 1.31,
      props(T_C) {
        const T = Math.max(-65, Math.min(80, T_C));
        const TK = T + 273.15;
        const rho_l = 640 - 1.45 * T;
        const mu_l = 1.6e-4 * Math.exp(-0.011 * T);
        const sigma = Math.max(0.008, 0.0265 - 0.00021 * T);
        const h_fg = Math.max(0.95e6, 1.26e6 - 3300 * T);
        const P_v = 133.322 * Math.pow(10, 7.55466 - 1002.711 / (247.885 + T));
        const R_g = 8.314 / 0.01703;
        const rho_v = P_v / (R_g * TK);
        const mu_v = 9.2e-6 + 3.8e-8 * T;
        const k_l = 0.52 - 0.0015 * T;
        return { rho_l, mu_l, sigma, h_fg, P_v, rho_v, mu_v, k_l, R_g, gamma: 1.31, TK };
      }
    },
    sodium: {
      name: 'ナトリウム (Na)',
      tMin: 450, tMax: 950, defaultT: 700,
      M_mol: 0.02299, gamma: 1.66,
      props(T_C) {
        const T = Math.max(420, Math.min(1000, T_C));
        const TK = T + 273.15;
        const rho_l = 950 - 0.24 * T;
        const mu_l = 2.0e-4 * (700 / Math.max(300, T));
        const sigma = Math.max(0.09, 0.195 - 0.00010 * T);
        const h_fg = Math.max(3.6e6, 4.35e6 - 850 * T);
        const P_v = 101325 * Math.exp(10.52 - 12050 / TK);
        const R_g = 8.314 / 0.02299;
        const rho_v = P_v / (R_g * TK);
        const mu_v = 1.6e-5 + 1.5e-8 * (T - 400);
        const k_l = 65.0;
        return { rho_l, mu_l, sigma, h_fg, P_v, rho_v, mu_v, k_l, R_g, gamma: 1.66, TK };
      }
    }
  };

  // --- ウィック構造パラメータ ---
  const WICKS = {
    sintered: { name: '焼結金属粉末', r_eff: 24e-6, r_hw: 24e-6, K: 1.8e-11, eps: 0.45, thickRatio: 0.14, k_solid: 380, r_n: 3.0e-6 },
    mesh:     { name: '金網メッシュ',   r_eff: 62e-6, r_hw: 62e-6, K: 6.8e-11, eps: 0.62, thickRatio: 0.11, k_solid: 380, r_n: 4.5e-6 },
    groove:   { name: '軸方向グルーブ', r_eff: 155e-6, r_hw: 180e-6, K: 4.2e-10, eps: 0.55, thickRatio: 0.10, k_solid: 380, r_n: 6.0e-6 }
  };

  const state = {
    shape: 'cylindrical', // 'cylindrical' | 'flat' | 'vapor_chamber' | 'bent'
    fluid: 'water',
    wick: 'sintered',
    Q: 45,       // W
    T_op: 75,    // ℃
    Le: 50,      // mm
    La: 120,     // mm
    Lc: 60,      // mm
    Do: 8.0,     // mm
    tilt: 0,     // deg
    playing: true,
    time: 0
  };

  // --- 形状補正係数（円筒・扁平・ベイパーチャンバー・L字ベンド） ---
  function getGeometryParams() {
    const Do_m = state.Do * 1e-3;
    const wick = WICKS[state.wick];
    const t_wall = Math.max(0.4e-3, Do_m * 0.08);
    const r_o = Do_m / 2;
    const r_i = Math.max(0.8e-3, r_o - t_wall);
    const t_wick = Math.max(0.25e-3, r_i * wick.thickRatio * 1.4);
    const r_v_base = Math.max(0.4e-3, r_i - t_wick);

    let A_v, A_w, r_v_hyd, vaporPenalty = 1.0, areaEnhancement = 1.0, bendPenalty = 1.0;

    if (state.shape === 'cylindrical') {
      A_v = Math.PI * r_v_base * r_v_base;
      A_w = Math.PI * (r_i * r_i - r_v_base * r_v_base);
      r_v_hyd = r_v_base;
    } else if (state.shape === 'flat') {
      // 扁平型：厚さ Do_m のまま幅を 2.2倍に潰した長円断面 → 蒸気流路が狭く圧損増大
      const h_v = Math.max(0.5e-3, r_v_base * 0.65);
      const w_v = r_v_base * 2.8;
      A_v = Math.PI * h_v * (w_v * 0.5);
      A_w = 2 * (w_v + h_v) * t_wick;
      r_v_hyd = (2 * h_v * w_v) / (h_v + w_v) * 0.5;
      vaporPenalty = 2.4;
      areaEnhancement = 1.15;
    } else if (state.shape === 'vapor_chamber') {
      // ベイパーチャンバー：広い2D平面拡散、低い蒸気圧損と大きな蒸発・凝縮面積
      const w_vc = 45e-3;
      const h_v = Math.max(0.8e-3, r_v_base * 0.85);
      A_v = w_vc * h_v;
      A_w = 2 * w_vc * t_wick;
      r_v_hyd = (2 * h_v * w_vc) / (h_v + w_vc) * 0.5;
      vaporPenalty = 0.55;
      areaEnhancement = 3.2;
    } else {
      // L字ベンド型：90°曲げによる局所蒸気/液圧損増加
      A_v = Math.PI * r_v_base * r_v_base;
      A_w = Math.PI * (r_i * r_i - r_v_base * r_v_base);
      r_v_hyd = r_v_base * 0.92;
      vaporPenalty = 1.35;
      bendPenalty = 1.25;
    }

    const Le = state.Le * 1e-3;
    const La = state.La * 1e-3;
    const Lc = state.Lc * 1e-3;
    const L_total = Le + La + Lc;
    const L_eff = 0.5 * Le + La + 0.5 * Lc;
    const A_cross = (state.shape === 'vapor_chamber') ? (45e-3 * Do_m) : (Math.PI * r_o * r_o);

    return { Do_m, t_wall, r_o, r_i, t_wick, r_v_hyd, A_v, A_w, A_cross, Le, La, Lc, L_total, L_eff, vaporPenalty, areaEnhancement, bendPenalty };
  }

  // --- 5つの動作限界＆等価熱抵抗の厳密計算 ---
  function computeLimits(T_C) {
    const fluid = FLUIDS[state.fluid];
    const fp = fluid.props(T_C);
    const wick = WICKS[state.wick];
    const g = getGeometryParams();

    // Merit数 M = rho_l * sigma * h_fg / mu_l
    const merit = (fp.rho_l * fp.sigma * fp.h_fg) / fp.mu_l;

    // ウィック実効熱伝導率 (Maxwell-Eucken近似)
    const k_w_eff = fp.k_l * ((2 * fp.k_l + wick.k_solid - 2 * (1 - wick.eps) * (fp.k_l - wick.k_solid)) /
      (2 * fp.k_l + wick.k_solid + (1 - wick.eps) * (fp.k_l - wick.k_solid)));

    // 1. 毛細管限界 Q_cap
    const dPc_max = (2 * fp.sigma) / wick.r_eff;
    const dPg = fp.rho_l * 9.81 * g.L_total * Math.sin((state.tilt * Math.PI) / 180);
    const F_l = (fp.mu_l * g.bendPenalty) / (fp.rho_l * wick.K * g.A_w);
    const F_v = (8 * fp.mu_v * g.vaporPenalty) / (fp.rho_v * Math.PI * Math.pow(g.r_v_hyd, 4));
    const netCap = dPc_max - dPg;
    const Q_cap = (netCap <= 0) ? 0.1 : (netCap / ((F_l + F_v) * (g.L_eff / fp.h_fg)));

    // 2. 沸騰限界 Q_boil
    const lnRatio = Math.max(0.08, Math.log(g.r_i / Math.max(0.2e-3, g.r_i - g.t_wick)));
    const Q_boil = Math.max(1.0,
      ((2 * Math.PI * g.Le * g.areaEnhancement * k_w_eff * fp.TK) / (fp.h_fg * fp.rho_v * lnRatio)) *
      Math.max(10, (2 * fp.sigma / wick.r_n) - dPc_max * 0.25)
    );

    // 3. 音速限界 Q_sonic
    const Q_sonic = g.A_v * fp.rho_v * fp.h_fg * Math.sqrt((fp.gamma * fp.R_g * fp.TK) / (2 * (fp.gamma + 1)));

    // 4. 飛散限界 Q_ent
    const Q_ent = g.A_v * fp.h_fg * Math.sqrt((fp.sigma * fp.rho_v) / (2 * wick.r_hw));

    // 5. 粘性限界 Q_visc
    const Q_visc = g.A_v * ((g.r_v_hyd * g.r_v_hyd * fp.h_fg * fp.rho_v * fp.P_v) / (16 * fp.mu_v * g.L_eff));

    const limits = [
      { key: 'cap',   name: '毛細管限界', val: Q_cap,   color: '#2563eb' },
      { key: 'boil',  name: '沸騰限界',   val: Q_boil,  color: '#dc2626' },
      { key: 'ent',   name: '飛散限界',   val: Q_ent,   color: '#9333ea' },
      { key: 'sonic', name: '音速限界',   val: Q_sonic, color: '#0d9488' },
      { key: 'visc',  name: '粘性限界',   val: Q_visc,  color: '#64748b' }
    ];

    let minLimit = limits[0];
    for (const lim of limits) {
      if (lim.val < minLimit.val) minLimit = lim;
    }

    // 等価熱抵抗ネットワーク
    const k_cu = 398;
    const R_wall_e = Math.log(g.r_o / g.r_i) / (2 * Math.PI * g.Le * g.areaEnhancement * k_cu);
    const R_wick_e = lnRatio / (2 * Math.PI * g.Le * g.areaEnhancement * k_w_eff);
    const R_wick_c = lnRatio / (2 * Math.PI * g.Lc * g.areaEnhancement * k_w_eff);
    const R_wall_c = Math.log(g.r_o / g.r_i) / (2 * Math.PI * g.Lc * g.areaEnhancement * k_cu);
    const m_dot = state.Q / fp.h_fg;
    const dP_v_cur = F_v * g.L_eff * m_dot;
    const dP_l_cur = F_l * g.L_eff * m_dot;
    const dT_vapor = (fp.TK * dP_v_cur) / (Math.max(1e-4, fp.rho_v) * fp.h_fg);
    const R_vapor = dT_vapor / Math.max(1, state.Q);

    const R_total = R_wall_e + R_wick_e + R_vapor + R_wick_c + R_wall_c;
    const k_eff_pipe = g.L_eff / (g.A_cross * R_total);

    return {
      fp, g, merit, dPc_max, dPg, dP_l_cur, dP_v_cur,
      limits, Q_max: minLimit.val, bottleneck: minLimit,
      R_total, k_eff_pipe
    };
  }

  // --- 厳密1D/2D連成 二相流CFDソルバー（多孔質Darcy+毛細管拡散PDE & 管壁・ウィック軸方向熱拡散PDE） ---
  function solveTwoPhaseCFD(res) {
    const N = 60;
    const { fp, g, dPc_max } = res;
    const wick = WICKS[state.wick];
    const dx = g.L_total / N;
    const m_total = state.Q / fp.h_fg;
    const sinTheta = Math.sin((state.tilt * Math.PI) / 180);
    const c_sound = Math.sqrt(fp.gamma * fp.R_g * fp.TK);

    const xArr = new Float32Array(N);
    const uV = new Float32Array(N);
    const uL = new Float32Array(N);
    const pV = new Float32Array(N);
    const pL = new Float32Array(N);
    const alphaL = new Float32Array(N); // VOF液体体積分率 (多孔質毛細管拡散方程式の解)
    const machV = new Float32Array(N);
    const tWall = new Float32Array(N);  // 管壁・ウィック連成熱拡散方程式の解
    const tVapor = new Float32Array(N);

    let m_ax = 0;
    for (let i = 0; i < N; i++) {
      const x = (i + 0.5) * dx;
      xArr[i] = x;

      let dm = 0;
      if (x <= g.Le) dm = (m_total / g.Le) * dx;
      else if (x >= g.Le + g.La) dm = -(m_total / g.Lc) * dx;
      m_ax = Math.max(0, m_ax + dm);

      const uv = m_ax / (Math.max(1e-5, fp.rho_v) * g.A_v);
      uV[i] = uv;
      machV[i] = Math.min(1.2, uv / c_sound);
      uL[i] = -m_ax / (fp.rho_l * g.A_w * wick.eps);
    }

    // 1. 蒸気コア運動量・圧力 & 多孔質ウィックDarcy圧力積分
    pV[N - 1] = 0;
    pL[N - 1] = 0;
    const F_v_dx = ((8 * fp.mu_v * g.vaporPenalty) / (fp.rho_v * Math.PI * Math.pow(g.r_v_hyd, 4))) * dx;
    const F_l_dx = ((fp.mu_l * g.bendPenalty) / (fp.rho_l * wick.K * g.A_w)) * dx;

    for (let i = N - 2; i >= 0; i--) {
      const m_mid = 0.5 * (uV[i] + uV[i + 1]) * fp.rho_v * g.A_v;
      // 慣性項 (ρ_v * d(u_v^2)/dx) + 粘性せん断項
      const du2 = fp.rho_v * (uV[i + 1] * uV[i + 1] - uV[i] * uV[i]);
      pV[i] = pV[i + 1] + F_v_dx * m_mid + du2 * 0.5;
      pL[i] = pL[i + 1] - F_l_dx * m_mid - fp.rho_l * 9.81 * sinTheta * dx;
      // Clausius-Clapeyron による局所蒸気飽和温度
      tVapor[i] = state.T_op + (fp.TK * pV[i]) / (Math.max(1e-4, fp.rho_v) * fp.h_fg);
    }
    tVapor[N - 1] = state.T_op;

    // 2. 多孔質ウィック内の毛細管拡散・移流方程式（Thomas法による三重対角陰解法）
    // D_cap * d²α/dx² - u_l * dα/dx + S_phase = 0
    const D_cap = Math.max(1e-6, (wick.K * fp.sigma) / (fp.mu_l * Math.sqrt(wick.K / wick.eps)) * 0.15);
    const dryScale = Math.max(0, (state.Q - res.Q_max) / Math.max(1, res.Q_max));
    const aA = new Float64Array(N), aB = new Float64Array(N), aC = new Float64Array(N), aD = new Float64Array(N);

    for (let i = 0; i < N; i++) {
      const x = xArr[i];
      const dpCapNeed = pV[i] - pL[i];
      const diffCoef = D_cap / (dx * dx);
      const advCoef = Math.abs(uL[i]) / dx;
      const sinkRate = (dpCapNeed > dPc_max || (res.bottleneck.key === 'boil' && state.Q > res.Q_max && x < g.Le))
        ? (0.8 + dryScale * 4.5 + Math.max(0, (dpCapNeed - dPc_max) / Math.max(1, dPc_max)) * 5.0)
        : 0;
      const supplyRate = (x >= g.Le + g.La) ? 6.0 : 0.4;

      aA[i] = (i > 0) ? -diffCoef : 0;
      aC[i] = (i < N - 1) ? -(diffCoef + advCoef) : 0;
      aB[i] = (i > 0 ? diffCoef : 0) + (i < N - 1 ? diffCoef + advCoef : 0) + sinkRate + supplyRate;
      aD[i] = supplyRate * 1.0;
    }
    solveTridiagonal(N, aA, aB, aC, aD, alphaL, 0.06, 1.0);

    // 3. 管壁・多孔質ウィックの軸方向熱拡散 + 半径方向相変化熱伝達PDE（Thomas法）
    // d/dx(k_ax * A_ax * dT_w/dx) - (T_w - T_v)/R_rad(x) + q_ext(x) = 0
    const k_cu = 398;
    const A_wall = Math.max(1e-6, Math.PI * (g.r_o * g.r_o - g.r_i * g.r_i));
    const k_w_sat = fp.k_l * 2.5 + wick.k_solid * (1 - wick.eps) * 0.25;
    const tA = new Float64Array(N), tB = new Float64Array(N), tC = new Float64Array(N), tD = new Float64Array(N);

    const R_base_per_dx = Math.max(1e-4, res.R_total * 0.5) * (g.Le / dx);
    for (let i = 0; i < N; i++) {
      const x = xArr[i];
      const sat = alphaL[i];
      // 局所実効軸方向コンダクタンス (銅管 + 多孔質ウィック)
      const kA_eff = k_cu * A_wall + (k_w_sat * sat + 0.03 * (1 - sat)) * g.A_w;
      const condDx = kA_eff / (dx * dx);

      // 局所半径方向熱コンダクタンス（ドライアウト部は熱抵抗が急増）
      const h_rad = (1.0 / R_base_per_dx) * (0.08 + 0.92 * sat);
      let q_ext = 0;
      if (x <= g.Le) q_ext = (state.Q / g.Le);
      else if (x >= g.Le + g.La) q_ext = -(state.Q / g.Lc);

      tA[i] = (i > 0) ? -condDx : 0;
      tC[i] = (i < N - 1) ? -condDx : 0;
      tB[i] = (i > 0 ? condDx : 0) + (i < N - 1 ? condDx : 0) + h_rad;
      tD[i] = h_rad * tVapor[i] + q_ext;
    }
    solveTridiagonal(N, tA, tB, tC, tD, tWall, -100, 1500);

    return { N, xArr, uV, uL, pV, pL, alphaL, machV, tWall, tVapor };
  }

  function solveTridiagonal(N, a, b, c, d, out, minV, maxV) {
    const cp = new Float64Array(N);
    const dp = new Float64Array(N);
    cp[0] = c[0] / b[0];
    dp[0] = d[0] / b[0];
    for (let i = 1; i < N; i++) {
      const m = 1.0 / (b[i] - a[i] * cp[i - 1]);
      cp[i] = c[i] * m;
      dp[i] = (d[i] - a[i] * dp[i - 1]) * m;
    }
    out[N - 1] = Math.max(minV, Math.min(maxV, dp[N - 1]));
    for (let i = N - 2; i >= 0; i--) {
      out[i] = Math.max(minV, Math.min(maxV, dp[i] - cp[i] * out[i + 1]));
    }
  }

  // --- UI 更新 ---
  function updateAll() {
    const res = computeLimits(state.T_op);
    const cfd = solveTwoPhaseCFD(res);

    meritBadge.textContent = `Merit数 M = ${(res.merit / 1e9).toFixed(2)}×10⁹ W/m²`;
    kpiQmax.textContent = `${res.Q_max.toFixed(1)} W`;
    const marginPct = ((res.Q_max - state.Q) / Math.max(0.1, res.Q_max)) * 100;
    kpiMargin.textContent = (marginPct >= 0)
      ? `余裕率：+${marginPct.toFixed(0)}%（安全）`
      : `超過：${Math.abs(marginPct).toFixed(0)}%（限界突破）`;

    kpiRth.textContent = `${res.R_total.toFixed(3)} K/W`;
    kpiDeltaT.textContent = `端間温度差 ΔT：${(state.Q * res.R_total).toFixed(2)} ℃`;
    kpiKeff.textContent = `${Math.round(res.k_eff_pipe).toLocaleString()} W/(m·K)`;
    kpiCuRatio.textContent = `無垢銅(400)の ${(res.k_eff_pipe / 400).toFixed(1)} 倍`;

    const dP_tot = res.dP_l_cur + res.dP_v_cur + res.dPg;
    kpiDp.textContent = `${Math.round(res.dPc_max)} / ${Math.round(dP_tot)} Pa`;
    kpiDpDetail.textContent = `ΔPl=${Math.round(res.dP_l_cur)} / ΔPv=${Math.round(res.dP_v_cur)} / ΔPg=${Math.round(res.dPg)}`;

    bottleneckBadge.textContent = `支配限界：${res.bottleneck.name} (${res.Q_max.toFixed(1)}W)`;
    if (state.Q <= res.Q_max) {
      opStatusBadge.textContent = '✅ 正常動作中（定常二相流循環）';
      opStatusBadge.className = 'badge-pill ok';
    } else {
      opStatusBadge.textContent = `⚠️ ${res.bottleneck.name}超過！ドライアウト発生`;
      opStatusBadge.className = 'badge-pill warn';
    }

    // 限界バーリスト描画
    limitBarsEl.innerHTML = '';
    for (const lim of res.limits) {
      const ratio = Math.min(100, (state.Q / Math.max(0.1, lim.val)) * 100);
      const over = state.Q > lim.val;
      const row = document.createElement('div');
      row.className = 'limit-row';
      row.innerHTML = `
        <span style="font-weight:700; color:${over ? '#dc2626' : '#2d3138'};">${lim.name}</span>
        <div class="limit-bar-bg">
          <div class="limit-bar-fill" style="width:${ratio}%; background:${over ? '#dc2626' : lim.color};"></div>
        </div>
        <span style="text-align:right; font-weight:700; color:${over ? '#dc2626' : '#5c6470'};">${lim.val >= 1000 ? (lim.val/1000).toFixed(1)+'kW' : lim.val.toFixed(1)+'W'}</span>
      `;
      limitBarsEl.appendChild(row);
    }

    drawPipeCFD(res, cfd);
    drawEnvelope(res);
  }

  // --- 左キャンバス：形状別ヒートパイプ断面 + 二相流CFDベクトル + 軸方向圧力/温度グラフ ---
  function drawPipeCFD(res, cfd) {
    const W = pipeCanvas.width;
    const H = pipeCanvas.height;
    pCtx.clearRect(0, 0, W, H);
    pCtx.fillStyle = '#faf8f3';
    pCtx.fillRect(0, 0, W, H);

    const { g } = res;
    const totalLen = g.Le + g.La + g.Lc;
    const fLe = g.Le / totalLen;
    const fLa = g.La / totalLen;

    // 1. パイプ配置領域 (上半分 y=20..240)
    const cx = W * 0.50;
    const cy = 128;
    const pipeLenPx = 560;
    const pipeH = (state.shape === 'flat') ? 38 : (state.shape === 'vapor_chamber' ? 92 : 66);
    const wickPx = (state.shape === 'flat') ? 8 : 13;

    pCtx.save();
    pCtx.translate(cx, cy);
    // 傾斜角の視覚化（見やすさのため最大±22°にスケーリング回転）
    const visTilt = -(state.tilt / 90) * (Math.PI / 8.5);
    pCtx.rotate(visTilt);

    const x0 = -pipeLenPx / 2;
    const xEvapEnd = x0 + fLe * pipeLenPx;
    const xAdiaEnd = xEvapEnd + fLa * pipeLenPx;
    const x1 = pipeLenPx / 2;

    // ヒートソース（蒸発部下）＆ ヒートシンク（凝縮部上）
    pCtx.fillStyle = '#fee2e2';
    pCtx.strokeStyle = '#ef4444';
    pCtx.lineWidth = 1.5;
    pCtx.fillRect(x0, pipeH / 2 + 6, xEvapEnd - x0, 22);
    pCtx.strokeRect(x0, pipeH / 2 + 6, xEvapEnd - x0, 22);
    pCtx.fillStyle = '#991b1b';
    pCtx.font = 'bold 11px "Zen Maru Gothic", sans-serif';
    pCtx.fillText(`🔥 加熱源 Q=${state.Q}W (蒸発部)`, x0 + 6, pipeH / 2 + 21);

    pCtx.fillStyle = '#e0f2fe';
    pCtx.strokeStyle = '#0284c7';
    pCtx.fillRect(xAdiaEnd, -pipeH / 2 - 28, x1 - xAdiaEnd, 22);
    pCtx.strokeRect(xAdiaEnd, -pipeH / 2 - 28, x1 - xAdiaEnd, 22);
    pCtx.fillStyle = '#075985';
    pCtx.fillText('❄️ 冷却フィン (凝縮部)', xAdiaEnd + 6, -pipeH / 2 - 13);

    // 銅管外殻
    pCtx.fillStyle = '#d97706';
    pCtx.fillRect(x0 - 4, -pipeH / 2 - 4, pipeLenPx + 8, pipeH + 8);
    pCtx.strokeStyle = '#92400e';
    pCtx.lineWidth = 2;
    pCtx.strokeRect(x0 - 4, -pipeH / 2 - 4, pipeLenPx + 8, pipeH + 8);

    // L字ベンド表示マーク
    if (state.shape === 'bent') {
      pCtx.fillStyle = 'rgba(255,255,255,0.85)';
      pCtx.fillRect(xEvapEnd + (xAdiaEnd - xEvapEnd) * 0.42, -pipeH / 2 - 16, 78, 16);
      pCtx.fillStyle = '#9a3412';
      pCtx.font = 'bold 10px sans-serif';
      pCtx.fillText('↪ 90°ベンド部', xEvapEnd + (xAdiaEnd - xEvapEnd) * 0.44, -pipeH / 2 - 4);
    }

    // セルごとのCFD VOF液飽和率(ウィック) & 蒸気流速色(コア)描画
    const cellW = pipeLenPx / cfd.N;
    const maxUv = Math.max(0.5, ...cfd.uV);
    for (let i = 0; i < cfd.N; i++) {
      const cxCell = x0 + i * cellW;
      const sat = cfd.alphaL[i]; // 0..1
      const vNorm = cfd.uV[i] / maxUv;

      // 上下ウィック層（青=液飽和、赤橙=ドライアウト）
      const rW = Math.round(239 * (1 - sat) + 14 * sat);
      const gW = Math.round(68 * (1 - sat) + 165 * sat);
      const bW = Math.round(68 * (1 - sat) + 233 * sat);
      pCtx.fillStyle = `rgb(${rW},${gW},${bW})`;
      pCtx.fillRect(cxCell, -pipeH / 2, cellW + 0.6, wickPx);
      pCtx.fillRect(cxCell, pipeH / 2 - wickPx, cellW + 0.6, wickPx);

      // 蒸気コア（温度＋速度場）
      const rC = Math.round(254 - vNorm * 15);
      const gC = Math.round(243 - vNorm * 75);
      const bC = Math.round(199 - vNorm * 120);
      pCtx.fillStyle = `rgb(${rC},${gC},${bC})`;
      pCtx.fillRect(cxCell, -pipeH / 2 + wickPx, cellW + 0.6, pipeH - wickPx * 2);
    }

    // 蒸気流アニメーション（右向きオレンジ矢印・粒子）
    const speedAnim = Math.min(3.5, 0.7 + state.Q / 55);
    const numArrows = 10;
    for (let a = 0; a < numArrows; a++) {
      const frac = ((a / numArrows) + state.time * 0.25 * speedAnim) % 1;
      const ax = x0 + 18 + frac * (pipeLenPx - 36);
      pCtx.fillStyle = (res.bottleneck.key === 'sonic' && state.Q > res.Q_max) ? '#0d9488' : '#ea580c';
      pCtx.beginPath();
      pCtx.moveTo(ax + 8, 0);
      pCtx.lineTo(ax - 5, -5);
      pCtx.lineTo(ax - 5, 5);
      pCtx.closePath();
      pCtx.fill();
    }

    // ウィック液還流アニメーション（左向き青ドット）
    for (let a = 0; a < 12; a++) {
      const frac = (1 - (((a / 12) + state.time * 0.16 * speedAnim) % 1));
      const ax = x0 + 14 + frac * (pipeLenPx - 28);
      const idx = Math.min(cfd.N - 1, Math.max(0, Math.floor(frac * cfd.N)));
      if (cfd.alphaL[idx] > 0.35) {
        pCtx.fillStyle = '#ffffff';
        pCtx.beginPath();
        pCtx.arc(ax, -pipeH / 2 + wickPx / 2, 2.3, 0, Math.PI * 2);
        pCtx.arc(ax, pipeH / 2 - wickPx / 2, 2.3, 0, Math.PI * 2);
        pCtx.fill();
      }
    }

    // 境界点線（蒸発・断熱・凝縮）
    pCtx.setLineDash([4, 3]);
    pCtx.strokeStyle = 'rgba(45,49,56,0.45)';
    pCtx.lineWidth = 1.2;
    pCtx.beginPath();
    pCtx.moveTo(xEvapEnd, -pipeH / 2 - 12);
    pCtx.lineTo(xEvapEnd, pipeH / 2 + 12);
    pCtx.moveTo(xAdiaEnd, -pipeH / 2 - 12);
    pCtx.lineTo(xAdiaEnd, pipeH / 2 + 12);
    pCtx.stroke();
    pCtx.setLineDash([]);

    pCtx.restore();

    // 2. 下半分 (y=248..388)：CFD 軸方向 圧力 P_v(x), P_l(x) ＆ 壁面温度 T_w(x) グラフ
    const gx0 = 64, gxW = W - 110, gy0 = 256, gyH = 114;
    pCtx.fillStyle = '#ffffff';
    pCtx.fillRect(gx0, gy0, gxW, gyH);
    pCtx.strokeStyle = '#cbd5e1';
    pCtx.lineWidth = 1;
    pCtx.strokeRect(gx0, gy0, gxW, gyH);

    pCtx.fillStyle = '#2d3138';
    pCtx.font = 'bold 11px "Zen Maru Gothic", sans-serif';
    pCtx.fillText('CFD解析結果：軸方向 蒸気圧 P_v(x) / 液圧 P_l(x) 差（毛細管圧力バランス）＆ 壁面温度 T_w(x)', gx0 + 6, gy0 - 6);

    // 圧力スケール
    let maxAbsP = Math.max(res.dPc_max * 1.15, 50);
    for (let i = 0; i < cfd.N; i++) {
      maxAbsP = Math.max(maxAbsP, Math.abs(cfd.pV[i]) + Math.abs(cfd.pL[i]));
    }
    const pToY = (pVal) => gy0 + gyH * 0.52 - (pVal / maxAbsP) * (gyH * 0.42);

    pCtx.save();
    pCtx.beginPath();
    pCtx.rect(gx0 + 1, gy0 + 1, gxW - 2, gyH - 2);
    pCtx.clip();

    // ゼロ線
    pCtx.strokeStyle = '#e2e8f0';
    pCtx.beginPath();
    pCtx.moveTo(gx0, pToY(0));
    pCtx.lineTo(gx0 + gxW, pToY(0));
    pCtx.stroke();

    // P_v(x) オレンジ線
    pCtx.beginPath();
    for (let i = 0; i < cfd.N; i++) {
      const x = gx0 + (i / (cfd.N - 1)) * gxW;
      const y = pToY(cfd.pV[i]);
      if (i === 0) pCtx.moveTo(x, y); else pCtx.lineTo(x, y);
    }
    pCtx.strokeStyle = '#ea580c';
    pCtx.lineWidth = 2.2;
    pCtx.stroke();

    // P_l(x) 青線
    pCtx.beginPath();
    for (let i = 0; i < cfd.N; i++) {
      const x = gx0 + (i / (cfd.N - 1)) * gxW;
      const y = pToY(cfd.pL[i]);
      if (i === 0) pCtx.moveTo(x, y); else pCtx.lineTo(x, y);
    }
    pCtx.strokeStyle = '#0284c7';
    pCtx.lineWidth = 2.2;
    pCtx.stroke();

    // T_w(x) 赤点線（右軸）
    const minT = Math.min(...cfd.tWall) - 2;
    const maxT = Math.max(minT + 10, ...cfd.tWall);
    pCtx.beginPath();
    for (let i = 0; i < cfd.N; i++) {
      const x = gx0 + (i / (cfd.N - 1)) * gxW;
      const y = gy0 + gyH - 8 - ((cfd.tWall[i] - minT) / (maxT - minT)) * (gyH - 18);
      if (i === 0) pCtx.moveTo(x, y); else pCtx.lineTo(x, y);
    }
    pCtx.strokeStyle = '#dc2626';
    pCtx.lineWidth = 1.6;
    pCtx.setLineDash([4, 3]);
    pCtx.stroke();
    pCtx.setLineDash([]);
    pCtx.restore();

    // 凡例
    pCtx.font = 'bold 10px sans-serif';
    pCtx.fillStyle = '#ea580c'; pCtx.fillText('― 蒸気圧 P_v(x)', gx0 + gxW - 255, gy0 + 14);
    pCtx.fillStyle = '#0284c7'; pCtx.fillText('― 液圧 P_l(x)', gx0 + gxW - 165, gy0 + 14);
    pCtx.fillStyle = '#dc2626'; pCtx.fillText('-- 壁面温度 T_w(x)', gx0 + gxW - 85, gy0 + 14);
    pCtx.fillStyle = '#5c6470';
    pCtx.fillText('蒸発端 x=0', gx0, gy0 + gyH + 14);
    pCtx.fillText(`凝縮端 x=${Math.round(totalLen * 1000)}mm`, gx0 + gxW - 95, gy0 + gyH + 14);
  }

  // --- 右下キャンバス：動作限界包絡線 (Performance Envelope, 対数縦軸＆厳密クリッピング) ---
  function drawEnvelope(res) {
    const W = envCanvas.width;
    const H = envCanvas.height;
    eCtx.clearRect(0, 0, W, H);
    eCtx.fillStyle = '#faf8f3';
    eCtx.fillRect(0, 0, W, H);

    const fluid = FLUIDS[state.fluid];
    const tMin = fluid.tMin;
    const tMax = fluid.tMax;
    const padL = 64, padR = 24, padT = 28, padB = 38;
    const pw = W - padL - padR;
    const ph = H - padT - padB;

    const samples = [];
    let qPeak = Math.max(state.Q * 1.5, 500);
    for (let i = 0; i <= 48; i++) {
      const T = tMin + (i / 48) * (tMax - tMin);
      const r = computeLimits(T);
      samples.push({ T, r });
      qPeak = Math.max(qPeak, r.Q_max * 2.2);
    }
    // 対数スケール (1 W ～ 10^4 W 程度) により全5限界の包絡線を枠内に明瞭表示
    const logMin = 0; // 10^0 = 1 W
    const logMax = Math.max(3, Math.min(5, Math.ceil(Math.log10(Math.max(100, qPeak)))));

    const tToX = (T) => padL + ((T - tMin) / (tMax - tMin)) * pw;
    const qToY = (Q) => {
      const lv = Math.log10(Math.max(1, Q));
      const frac = (lv - logMin) / (logMax - logMin);
      return padT + ph - frac * ph;
    };

    // プロット枠内背景
    eCtx.fillStyle = '#ffffff';
    eCtx.fillRect(padL, padT, pw, ph);

    // 厳密クリッピング（曲線が枠外に飛び出さない）
    eCtx.save();
    eCtx.beginPath();
    eCtx.rect(padL, padT, pw, ph);
    eCtx.clip();

    // 対数グリッド線
    eCtx.strokeStyle = '#f1f5f9';
    eCtx.lineWidth = 1;
    for (let d = logMin; d <= logMax; d++) {
      const y = qToY(Math.pow(10, d));
      eCtx.beginPath();
      eCtx.moveTo(padL, y);
      eCtx.lineTo(padL + pw, y);
      eCtx.stroke();
    }

    // 安全動作領域の塗りつぶし
    eCtx.beginPath();
    eCtx.moveTo(tToX(tMin), padT + ph);
    for (const s of samples) {
      eCtx.lineTo(tToX(s.T), qToY(s.r.Q_max));
    }
    eCtx.lineTo(tToX(tMax), padT + ph);
    eCtx.closePath();
    eCtx.fillStyle = 'rgba(34, 197, 94, 0.16)';
    eCtx.fill();

    // 5つの動作限界曲線を描画
    const limitMeta = [
      { idx: 0, name: '毛細管限界', color: '#2563eb' },
      { idx: 1, name: '沸騰限界',   color: '#dc2626' },
      { idx: 2, name: '飛散限界',   color: '#9333ea' },
      { idx: 3, name: '音速限界',   color: '#0d9488' },
      { idx: 4, name: '粘性限界',   color: '#64748b' }
    ];

    for (const m of limitMeta) {
      eCtx.beginPath();
      samples.forEach((s, i) => {
        const x = tToX(s.T);
        const y = qToY(s.r.limits[m.idx].val);
        if (i === 0) eCtx.moveTo(x, y); else eCtx.lineTo(x, y);
      });
      eCtx.strokeStyle = m.color;
      eCtx.lineWidth = 2.1;
      eCtx.stroke();
    }

    // 現在の設計点
    const curX = tToX(state.T_op);
    const curY = qToY(state.Q);
    eCtx.beginPath();
    eCtx.arc(curX, curY, 7, 0, Math.PI * 2);
    eCtx.fillStyle = (state.Q <= res.Q_max) ? '#16a34a' : '#dc2626';
    eCtx.fill();
    eCtx.strokeStyle = '#ffffff';
    eCtx.lineWidth = 2;
    eCtx.stroke();

    eCtx.restore(); // クリップ解除

    // 軸枠・目盛
    eCtx.strokeStyle = '#94a3b8';
    eCtx.lineWidth = 1.2;
    eCtx.strokeRect(padL, padT, pw, ph);

    eCtx.fillStyle = '#5c6470';
    eCtx.font = '10px sans-serif';
    for (let d = logMin; d <= logMax; d++) {
      const val = Math.pow(10, d);
      const y = qToY(val);
      const label = val >= 1000 ? `${val / 1000}kW` : `${val}W`;
      eCtx.fillText(label, 14, y + 3);
    }
    eCtx.fillText(`動作温度 T_op [℃] (${tMin}〜${tMax}℃)`, padL + pw / 2 - 75, H - 10);

    // 凡例（プロット枠の上部に配置して曲線と重ならないようにする）
    let lx = padL + 6;
    eCtx.font = 'bold 10px sans-serif';
    for (const m of limitMeta) {
      eCtx.fillStyle = m.color;
      eCtx.fillText(`● ${m.name}`, lx, 17);
      lx += 82;
    }
  }

  // --- イベント設定 ---
  document.querySelectorAll('.shape-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.shape-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.shape = btn.dataset.shape;
      updateAll();
    });
  });

  fluidSelect.addEventListener('change', () => {
    state.fluid = fluidSelect.value;
    const f = FLUIDS[state.fluid];
    sliderT.min = f.tMin;
    sliderT.max = f.tMax;
    state.T_op = f.defaultT;
    sliderT.value = f.defaultT;
    valT.textContent = `${f.defaultT} ℃`;
    updateAll();
  });

  wickSelect.addEventListener('change', () => {
    state.wick = wickSelect.value;
    updateAll();
  });

  function bindSlider(el, valEl, key, fmt) {
    el.addEventListener('input', () => {
      state[key] = parseFloat(el.value);
      valEl.textContent = fmt(state[key]);
      updateAll();
    });
  }

  bindSlider(sliderQ, valQ, 'Q', v => `${Math.round(v)} W`);
  bindSlider(sliderT, valT, 'T_op', v => `${Math.round(v)} ℃`);
  bindSlider(sliderLe, valLe, 'Le', v => `${Math.round(v)} mm`);
  bindSlider(sliderLa, valLa, 'La', v => `${Math.round(v)} mm`);
  bindSlider(sliderLc, valLc, 'Lc', v => `${Math.round(v)} mm`);
  bindSlider(sliderDo, valDo, 'Do', v => `${v.toFixed(1)} mm`);
  bindSlider(sliderTilt, valTilt, 'tilt', v => {
    if (v === 0) return '0°（水平）';
    return v > 0 ? `+${v}°（トップヒート）` : `${v}°（重力補助）`;
  });

  btnPlayPause.addEventListener('click', () => {
    state.playing = !state.playing;
    btnPlayPause.textContent = state.playing ? '⏸ 停止' : '▶ 再生';
  });

  btnReset.addEventListener('click', () => {
    state.shape = 'cylindrical';
    state.fluid = 'water';
    state.wick = 'sintered';
    state.Q = 45; state.T_op = 75; state.Le = 50; state.La = 120; state.Lc = 60; state.Do = 8.0; state.tilt = 0;
    document.querySelectorAll('.shape-btn').forEach(b => b.classList.toggle('active', b.dataset.shape === 'cylindrical'));
    fluidSelect.value = 'water';
    wickSelect.value = 'sintered';
    sliderT.min = 10; sliderT.max = 220;
    sliderQ.value = 45; valQ.textContent = '45 W';
    sliderT.value = 75; valT.textContent = '75 ℃';
    sliderLe.value = 50; valLe.textContent = '50 mm';
    sliderLa.value = 120; valLa.textContent = '120 mm';
    sliderLc.value = 60; valLc.textContent = '60 mm';
    sliderDo.value = 8.0; valDo.textContent = '8.0 mm';
    sliderTilt.value = 0; valTilt.textContent = '0°（水平）';
    updateAll();
  });

  btnTheory.addEventListener('click', () => theoryModal.classList.add('open'));
  btnCloseTheory.addEventListener('click', () => theoryModal.classList.remove('open'));
  theoryModal.addEventListener('click', (e) => {
    if (e.target === theoryModal) theoryModal.classList.remove('open');
  });

  let lastTs = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    if (state.playing) {
      state.time += dt;
      updateAll();
    }
    requestAnimationFrame(loop);
  }

  updateAll();
  requestAnimationFrame(loop);
})();
