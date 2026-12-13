(() => {
  'use strict';

  const pipe3dContainer = document.getElementById('pipe3dContainer');
  const wickLoupeCanvas = document.getElementById('wickLoupeCanvas');
  const wCtx = wickLoupeCanvas ? wickLoupeCanvas.getContext('2d') : null;
  const wickLoupeTitle = document.getElementById('wickLoupeTitle');
  const wickLoupeSpec = document.getElementById('wickLoupeSpec');
  const cfdProfileCanvas = document.getElementById('cfdProfileCanvas') || document.getElementById('pipeCanvas');
  const pCtx = cfdProfileCanvas ? cfdProfileCanvas.getContext('2d') : null;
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
  const envelopeInterpret = document.getElementById('envelopeInterpret');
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

    drawCFDProfile(res, cfd);
    update3DPipeScene(res, cfd);
    drawWickLoupe();
    drawEnvelope(res);
  }

  function drawWickLoupe() {
    if (!wCtx || !wickLoupeCanvas) return;
    const W = wickLoupeCanvas.width;
    const H = wickLoupeCanvas.height;
    const wick = WICKS[state.wick];
    if (wickLoupeTitle) wickLoupeTitle.textContent = `ウィック：${wick.name}`;
    if (wickLoupeSpec) wickLoupeSpec.textContent = `r_eff=${Math.round(wick.r_eff * 1e6)}μm / K=${wick.K.toExponential(1)}`;

    wCtx.clearRect(0, 0, W, H);
    // 液相（青背景）
    wCtx.fillStyle = '#bae6fd';
    wCtx.fillRect(0, 0, W, H);
    // 銅外壁（底部）
    wCtx.fillStyle = '#d97706';
    wCtx.fillRect(0, H - 14, W, 14);

    if (state.wick === 'sintered') {
      // 焼結金属粉末（密集した銅粒子とメニスカス）
      const coords = [
        [14, 62], [32, 60], [50, 63], [68, 61], [86, 62], [102, 60],
        [22, 46], [41, 45], [59, 47], [77, 46], [95, 47],
        [15, 31], [34, 30], [52, 32], [70, 30], [89, 31]
      ];
      for (const [px, py] of coords) {
        const g = wCtx.createRadialGradient(px - 3, py - 3, 1, px, py, 9.5);
        g.addColorStop(0, '#fde68a');
        g.addColorStop(0.6, '#d97706');
        g.addColorStop(1, '#78350f');
        wCtx.fillStyle = g;
        wCtx.beginPath(); wCtx.arc(px, py, 9.2, 0, Math.PI * 2); wCtx.fill();
      }
      wCtx.fillStyle = '#0369a1';
      wCtx.font = 'bold 9px sans-serif';
      wCtx.fillText('微細空隙(高毛細管力)', 6, 13);
    } else if (state.wick === 'mesh') {
      // 金網スクリーンメッシュ（織り線断面）
      wCtx.fillStyle = '#e0f2fe';
      wCtx.fillRect(0, 0, W, 18);
      for (let row = 0; row < 2; row++) {
        const y = 32 + row * 22;
        wCtx.strokeStyle = '#92400e';
        wCtx.lineWidth = 4;
        wCtx.beginPath();
        for (let x = 0; x <= W; x += 12) {
          const yy = y + (Math.floor(x / 12) % 2 === 0 ? -4 : 4);
          if (x === 0) wCtx.moveTo(x, yy); else wCtx.lineTo(x, yy);
        }
        wCtx.stroke();
        for (let x = 10; x < W; x += 22) {
          wCtx.fillStyle = '#b45309';
          wCtx.beginPath(); wCtx.arc(x, y, 5.5, 0, Math.PI * 2); wCtx.fill();
        }
      }
      wCtx.fillStyle = '#0369a1';
      wCtx.font = 'bold 9px sans-serif';
      wCtx.fillText('積層メッシュ(標準)', 12, 13);
    } else {
      // 軸方向グルーブ（長方形溝と凹メニスカス）
      wCtx.fillStyle = '#fef3c7';
      wCtx.fillRect(0, 0, W, 24);
      for (let x = 4; x < W; x += 22) {
        wCtx.fillStyle = '#d97706';
        wCtx.fillRect(x, 22, 8, H - 36);
        // メニスカス
        wCtx.fillStyle = '#38bdf8';
        wCtx.beginPath();
        wCtx.moveTo(x + 8, 26);
        wCtx.quadraticCurveTo(x + 15, 34, x + 22, 26);
        wCtx.lineTo(x + 22, H - 14);
        wCtx.lineTo(x + 8, H - 14);
        wCtx.closePath();
        wCtx.fill();
      }
      wCtx.fillStyle = '#0369a1';
      wCtx.font = 'bold 9px sans-serif';
      wCtx.fillText('軸溝流路(低圧損)', 14, 13);
    }
  }

  // --- Three.js 3D ヒートパイプ断面モデル＆二相流パーティクル ---
  const threeState = {
    initialized: false,
    scene: null, camera: null, renderer: null, controls: null,
    pipeGroup: null,
    wickMesh: null, wallMesh: null, vaporParticles: null, liquidParticles: null,
    heatBlockMat: null,
    lastGeoKey: '',
    curve3D: null,
    totalLen3D: 6.0,
    wickRadius3D: 0.35
  };

  function init3DScene() {
    if (threeState.initialized || typeof THREE === 'undefined' || !pipe3dContainer) return;
    const w = pipe3dContainer.clientWidth || 780;
    const h = pipe3dContainer.clientHeight || 310;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xfaf8f3);

    const camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 60);
    camera.position.set(0.2, 2.1, 6.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    pipe3dContainer.insertBefore(renderer.domElement, pipe3dContainer.firstChild);

    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 0.1, 0);

    scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const key = new THREE.DirectionalLight(0xfffaf0, 1.15);
    key.position.set(4, 7, 5);
    key.castShadow = true;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdbeafe, 0.65);
    fill.position.set(-4, 2, -4);
    scene.add(fill);

    const grid = new THREE.GridHelper(12, 24, 0xcbd5e1, 0xe7e2d8);
    grid.position.y = -2.1;
    scene.add(grid);

    const pipeGroup = new THREE.Group();
    scene.add(pipeGroup);

    threeState.scene = scene;
    threeState.camera = camera;
    threeState.renderer = renderer;
    threeState.controls = controls;
    threeState.pipeGroup = pipeGroup;
    threeState.initialized = true;

    window.addEventListener('resize', () => {
      if (!pipe3dContainer) return;
      const nw = pipe3dContainer.clientWidth || 780;
      const nh = pipe3dContainer.clientHeight || 310;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
  }

  // --- 3D ラベルスプライト & 多孔質体プロシージャルテクスチャ生成 ---
  function createTextSprite(text, bgColor, borderColor, textColor) {
    const c = document.createElement('canvas');
    c.width = 340;
    c.height = 68;
    const ctx = c.getContext('2d');
    ctx.fillStyle = bgColor;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(4, 4, 332, 60, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = textColor;
    ctx.font = 'bold 24px "Zen Maru Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 170, 35);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(1.65, 0.33, 1);
    return sp;
  }

  function createPorousTextures(wickType) {
    const size = 256;
    const cMap = document.createElement('canvas');
    const cBump = document.createElement('canvas');
    cMap.width = cBump.width = size;
    cMap.height = cBump.height = size;
    const mCtx = cMap.getContext('2d');
    const bCtx = cBump.getContext('2d');

    mCtx.fillStyle = '#cbd5e1';
    mCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#404040';
    bCtx.fillRect(0, 0, size, size);

    if (wickType === 'sintered') {
      // 焼結金属粉末：密集した球状粒子と微細空隙ネットワーク
      for (let i = 0; i < 620; i++) {
        const x = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1 * size;
        const y = ((Math.sin(i * 78.233) * 24634.6345) % 1 + 1) % 1 * size;
        const r = 4.5 + (i % 5) * 1.1;
        const g = mCtx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0.5, x, y, r);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.7, '#94a3b8');
        g.addColorStop(1, '#334155');
        mCtx.fillStyle = g;
        mCtx.beginPath(); mCtx.arc(x, y, r, 0, Math.PI * 2); mCtx.fill();

        const bg = bCtx.createRadialGradient(x, y, 0.5, x, y, r);
        bg.addColorStop(0, '#ffffff');
        bg.addColorStop(1, '#101010');
        bCtx.fillStyle = bg;
        bCtx.beginPath(); bCtx.arc(x, y, r, 0, Math.PI * 2); bCtx.fill();
      }
    } else if (wickType === 'mesh') {
      // 金網スクリーンメッシュ：縦横の織り線と正方形細孔
      mCtx.fillStyle = '#475569';
      mCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#181818';
      bCtx.fillRect(0, 0, size, size);
      const step = 16;
      for (let k = 0; k < size; k += step) {
        mCtx.fillStyle = '#f8fafc';
        mCtx.fillRect(k, 0, 5, size);
        mCtx.fillRect(0, k, size, 5);
        bCtx.fillStyle = '#f0f0f0';
        bCtx.fillRect(k, 0, 5, size);
        bCtx.fillRect(0, k, size, 5);
      }
    } else {
      // 軸方向グルーブ：パイプ軸方向に並ぶ微細溝とフィン壁
      const step = 14;
      for (let y = 0; y < size; y += step) {
        mCtx.fillStyle = '#334155';
        mCtx.fillRect(0, y, size, 6);
        mCtx.fillStyle = '#f8fafc';
        mCtx.fillRect(0, y + 6, size, step - 6);
        bCtx.fillStyle = '#151515';
        bCtx.fillRect(0, y, size, 6);
        bCtx.fillStyle = '#f5f5f5';
        bCtx.fillRect(0, y + 6, size, step - 6);
      }
    }

    const mapTex = new THREE.CanvasTexture(cMap);
    const bumpTex = new THREE.CanvasTexture(cBump);
    mapTex.wrapS = mapTex.wrapT = THREE.RepeatWrapping;
    bumpTex.wrapS = bumpTex.wrapT = THREE.RepeatWrapping;
    mapTex.repeat.set(4, 2);
    bumpTex.repeat.set(4, 2);
    return { mapTex, bumpTex };
  }

  function rebuild3DPipeGeometry(res) {
    if (!threeState.initialized) return;
    const geoKey = `${state.shape}|${state.wick}|${state.Le}|${state.La}|${state.Lc}|${state.Do}`;
    if (threeState.lastGeoKey === geoKey) return;
    threeState.lastGeoKey = geoKey;

    const grp = threeState.pipeGroup;
    while (grp.children.length > 0) {
      const ch = grp.children[0];
      grp.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
    }

    // 3Dスケール (全長230mm -> 約 5.4 units)
    const totalMm = state.Le + state.La + state.Lc;
    const scaleL = Math.max(3.6, Math.min(7.2, totalMm / 42));
    threeState.totalLen3D = scaleL;
    const fLe = state.Le / totalMm;
    const fLa = state.La / totalMm;

    const rOuter = Math.max(0.24, Math.min(0.64, state.Do * 0.046));
    const rWickOuter = rOuter * 0.90;
    const rWickInner = rOuter * 0.72; // 多孔質ウィック層の厚みを明確に表現
    threeState.wickRadius3D = rWickInner;

    const x0 = -scaleL / 2;
    const xEvapEnd = x0 + fLe * scaleL;
    const xAdiaEnd = xEvapEnd + fLa * scaleL;
    const x1 = scaleL / 2;

    // 形状に応じた中心線カーブ (蒸気・液粒子もこのカーブに沿って移動)
    let curve;
    if (state.shape === 'bent') {
      const midX = (xEvapEnd + xAdiaEnd) * 0.5;
      curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x0, -0.5, 0),
        new THREE.Vector3(midX - 0.35, -0.5, 0),
        new THREE.Vector3(midX + 0.15, -0.15, 0),
        new THREE.Vector3(midX + 0.35, 0.55, 0),
        new THREE.Vector3(midX + 0.35, 1.55, 0)
      ]);
    } else {
      curve = new THREE.LineCurve3(
        new THREE.Vector3(x0, 0, 0),
        new THREE.Vector3(x1, 0, 0)
      );
    }
    threeState.curve3D = curve;

    // --- 1. 銅外殻 + 3D多孔質ウィック層 (焼結粉末/金網/グルーブ凹凸表現) ---
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xd97706, roughness: 0.32, metalness: 0.72, side: THREE.DoubleSide
    });
    const porousTex = createPorousTextures(state.wick);
    const wickMat = new THREE.MeshStandardMaterial({
      map: porousTex.mapTex,
      bumpMap: porousTex.bumpTex,
      bumpScale: 0.055,
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.14,
      side: THREE.DoubleSide
    });

    if (state.shape === 'vapor_chamber') {
      const vcW = 2.4;
      const vcH = rOuter * 1.15;
      // 底板・奥側壁・左右壁
      const baseMesh = new THREE.Mesh(new THREE.BoxGeometry(scaleL, 0.08, vcW), wallMat);
      baseMesh.position.set(0, -vcH / 2, 0);
      grp.add(baseMesh);
      const backMesh = new THREE.Mesh(new THREE.BoxGeometry(scaleL, vcH, 0.08), wallMat);
      backMesh.position.set(0, 0, -vcW / 2);
      grp.add(backMesh);

      // 多孔質ウィック層 (頂点カラー対応)
      const wickGeo = new THREE.BoxGeometry(scaleL - 0.06, 0.10, vcW - 0.12, 40, 1, 8);
      const wPos = wickGeo.attributes.position;
      const wCols = new Float32Array(wPos.count * 3);
      wickGeo.setAttribute('color', new THREE.BufferAttribute(wCols, 3));
      const wickMesh = new THREE.Mesh(wickGeo, wickMat);
      wickMesh.position.set(0, -vcH / 2 + 0.09, 0);
      grp.add(wickMesh);
      threeState.wickMesh = wickMesh;

      // 内部銅ピラー
      for (let px = x0 + 0.6; px < x1 - 0.4; px += 0.9) {
        for (let pz = -0.6; pz <= 0.6; pz += 0.6) {
          const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, vcH - 0.12, 10), wallMat);
          pil.position.set(px, 0, pz);
          grp.add(pil);
        }
      }
    } else if (state.shape === 'bent') {
      const wallGeo = new THREE.TubeGeometry(curve, 48, rOuter, 16, false);
      const wallTransMat = new THREE.MeshStandardMaterial({
        color: 0xd97706, roughness: 0.3, metalness: 0.68, transparent: true, opacity: 0.38, side: THREE.DoubleSide
      });
      const wallMesh = new THREE.Mesh(wallGeo, wallTransMat);
      grp.add(wallMesh);

      const wickGeo = new THREE.TubeGeometry(curve, 48, rWickOuter, 16, false);
      const wPos = wickGeo.attributes.position;
      wickGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(wPos.count * 3), 3));
      const wickMesh = new THREE.Mesh(wickGeo, wickMat);
      grp.add(wickMesh);
      threeState.wickMesh = wickMesh;
    } else {
      // 円筒型 / 扁平型：正面〜上側(+Z/+Y)を大きく開口し、U字型の断面溝をカメラ側へ向ける
      // θ=0.12π(前下)→0.5π(底)→π(奥)→1.34π(奥上) を残し、前上側(-0.66π〜+0.12π)を開口
      const segX = 48;
      const thetaStart = Math.PI * 0.12;
      const thetaLen = Math.PI * 1.22;
      const wallGeo = new THREE.CylinderGeometry(rOuter, rOuter, scaleL, 28, segX, true, thetaStart, thetaLen);
      wallGeo.rotateZ(-Math.PI / 2);
      const wickGeo = new THREE.CylinderGeometry(rWickOuter, rWickOuter, scaleL - 0.04, 28, segX, true, thetaStart, thetaLen);
      wickGeo.rotateZ(-Math.PI / 2);
      const wickInnerGeo = new THREE.CylinderGeometry(rWickInner, rWickInner, scaleL - 0.04, 28, segX, true, thetaStart, thetaLen);
      wickInnerGeo.rotateZ(-Math.PI / 2);

      // 多孔質層の断面端面（カット縁に多孔質体の厚みを見せる）
      if (state.shape === 'flat') {
        wallGeo.scale(1, 0.56, 1.55);
        wickGeo.scale(1, 0.56, 1.55);
        wickInnerGeo.scale(1, 0.56, 1.55);
      }

      const wPos = wickInnerGeo.attributes.position;
      wickInnerGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(wPos.count * 3), 3));
      const wPosOut = wickGeo.attributes.position;
      wickGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(wPosOut.count * 3), 3));

      const wallMesh = new THREE.Mesh(wallGeo, wallMat);
      const wickMesh = new THREE.Mesh(wickInnerGeo, wickMat);
      const wickOuterMesh = new THREE.Mesh(wickGeo, wickMat);
      grp.add(wallMesh);
      grp.add(wickOuterMesh);
      grp.add(wickMesh);
      threeState.wickMesh = wickMesh;

      // カット断面沿いの焼結/多孔質粒子ビーズ（正面切断縁に配置）
      const poreBeadMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.6, metalness: 0.35 });
      const beadR = (rWickOuter - rWickInner) * 0.42;
      const beadGeo = new THREE.SphereGeometry(Math.max(0.015, beadR), 8, 6);
      const scaleY = (state.shape === 'flat') ? 0.56 : 1.0;
      const scaleZ = (state.shape === 'flat') ? 1.55 : 1.0;
      const midR = (rWickOuter + rWickInner) * 0.5;
      for (const edgeAng of [thetaStart, thetaStart + thetaLen]) {
        const ey = -Math.sin(edgeAng) * midR * scaleY;
        const ez = Math.cos(edgeAng) * midR * scaleZ;
        for (let bx = x0 + 0.1; bx <= x1 - 0.1; bx += Math.max(0.08, beadR * 2.1)) {
          const bead = new THREE.Mesh(beadGeo, poreBeadMat);
          bead.position.set(bx, ey, ez);
          grp.add(bead);
        }
      }

      // 両端キャップ
      for (const endX of [x0, x1]) {
        const capGeo = new THREE.CircleGeometry(rOuter, 24);
        capGeo.rotateY(endX < 0 ? -Math.PI / 2 : Math.PI / 2);
        if (state.shape === 'flat') capGeo.scale(1, 0.56, 1.55);
        const cap = new THREE.Mesh(capGeo, wallMat);
        cap.position.x = endX;
        grp.add(cap);
      }
    }

    // --- 2. 加熱部・多孔質体・冷却部の文字ラベル（形状を遮らないスッキリ表示） ---
    const evapCenter = curve.getPoint(fLe * 0.5);
    const adiaCenter = curve.getPoint(fLe + fLa * 0.5);
    const condCenter = curve.getPoint(fLe + fLa + (1 - fLe - fLa) * 0.5);

    const lblEvap = createTextSprite(`🔥 加熱部 Q=${state.Q}W`, '#fee2e2', '#ef4444', '#991b1b');
    lblEvap.position.set(evapCenter.x, evapCenter.y - rOuter - 0.52, 0);
    grp.add(lblEvap);

    const wickNames = { sintered: '焼結粉末', mesh: '金網メッシュ', groove: '軸グルーブ' };
    const lblWick = createTextSprite(`🧽 多孔質ウィック(${wickNames[state.wick]})`, '#eff6ff', '#3b82f6', '#1e40af');
    lblWick.position.set(adiaCenter.x - 0.3, adiaCenter.y + rOuter + 0.52, 0);
    grp.add(lblWick);

    const lblCond = createTextSprite('❄️ 冷却部（凝縮部）', '#e0f2fe', '#0284c7', '#075985');
    lblCond.position.set(condCenter.x + (state.shape === 'bent' ? 0.95 : -0.35), condCenter.y + (state.shape === 'bent' ? 0 : -rOuter - 0.52), 0);
    grp.add(lblCond);
    threeState.heatBlockMat = null;

    // --- 3. 熱の出入り 3D矢印（加熱部 Q_in: 赤橙上向き流入 / 冷却部 Q_out: 青上向き・外向き放熱） ---
    function addHeatArrow3D(origin, dir, len, colorHex) {
      const arrow = new THREE.ArrowHelper(dir.clone().normalize(), origin, len, colorHex, len * 0.36, len * 0.24);
      grp.add(arrow);
    }
    for (let k = 0; k < 3; k++) {
      const uE = ((k + 0.5) / 3) * fLe;
      const ptE = curve.getPoint(uE);
      addHeatArrow3D(new THREE.Vector3(ptE.x, ptE.y - rOuter - 0.38, 0), new THREE.Vector3(0, 1, 0), 0.34, 0xef4444);

      const uC = fLe + fLa + ((k + 0.5) / 3) * (1 - fLe - fLa);
      const ptC = curve.getPoint(Math.min(0.98, uC));
      if (state.shape === 'bent') {
        addHeatArrow3D(new THREE.Vector3(ptC.x + rOuter + 0.05, ptC.y, 0), new THREE.Vector3(1, 0, 0), 0.34, 0x0284c7);
      } else {
        addHeatArrow3D(new THREE.Vector3(ptC.x, ptC.y + rOuter + 0.04, 0), new THREE.Vector3(0, 1, 0), 0.34, 0x0284c7);
      }
    }

    // --- 4. 3D 二相流粒子（蒸気コア=オレンジ、ウィック液還流=シアン青） ---
    const pCount = 90;
    const vGeo = new THREE.BufferGeometry();
    vGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
    const vMat = new THREE.PointsMaterial({ color: 0xf97316, size: 0.09, transparent: true, opacity: 0.92 });
    const vPts = new THREE.Points(vGeo, vMat);
    grp.add(vPts);
    threeState.vaporParticles = vPts;

    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
    const lMat = new THREE.PointsMaterial({ color: 0x0284c7, size: 0.08, transparent: true, opacity: 0.90 });
    const lPts = new THREE.Points(lGeo, lMat);
    grp.add(lPts);
    threeState.liquidParticles = lPts;
  }

  function update3DPipeScene(res, cfd) {
    if (!threeState.initialized) init3DScene();
    if (!threeState.initialized) return;

    rebuild3DPipeGeometry(res);

    // 傾斜角反映
    threeState.pipeGroup.rotation.z = -(state.tilt * Math.PI) / 180;

    // 発熱ブロックの赤熱度（ドライアウト時に強く発光）
    if (threeState.heatBlockMat) {
      const dryAvg = 1.0 - cfd.alphaL[0];
      threeState.heatBlockMat.emissiveIntensity = 0.35 + Math.min(1.2, state.Q / 120 + dryAvg * 0.9);
    }

    // ウィック頂点カラーに CFD VOF液飽和率 α_l(x) をマッピング
    if (threeState.wickMesh) {
      const wGeo = threeState.wickMesh.geometry;
      const posAttr = wGeo.attributes.position;
      const colAttr = wGeo.attributes.color;
      const halfL = threeState.totalLen3D / 2;
      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i);
        const u = Math.max(0, Math.min(1, (vx + halfL) / threeState.totalLen3D));
        const idx = Math.min(cfd.N - 1, Math.floor(u * cfd.N));
        const sat = cfd.alphaL[idx];
        // 飽和=深い青 (0.05, 0.58, 0.92), ドライアウト=赤橙 (0.94, 0.25, 0.18)
        colAttr.setXYZ(i,
          0.94 * (1 - sat) + 0.05 * sat,
          0.25 * (1 - sat) + 0.58 * sat,
          0.18 * (1 - sat) + 0.92 * sat
        );
      }
      colAttr.needsUpdate = true;
    }

    // 3D 二相流粒子アニメーション
    if (threeState.curve3D && threeState.vaporParticles && threeState.liquidParticles) {
      const curve = threeState.curve3D;
      const vPos = threeState.vaporParticles.geometry.attributes.position;
      const lPos = threeState.liquidParticles.geometry.attributes.position;
      const n = vPos.count;
      const speedAnim = Math.min(3.0, 0.35 + state.Q / 70);
      const rCore = threeState.wickRadius3D * 0.55;
      const rWickPos = threeState.wickRadius3D * 0.92;

      for (let i = 0; i < n; i++) {
        // 蒸気粒子（蒸発部→凝縮部 +x）
        const uv = ((i / n) + state.time * 0.24 * speedAnim) % 1;
        const pV = curve.getPoint(uv);
        const ang = i * 2.39996;
        const rad = (0.2 + ((i * 17) % 10) * 0.07) * rCore;
        vPos.setXYZ(i, pV.x, pV.y + Math.sin(ang) * rad * 0.65, pV.z + Math.cos(ang) * rad);

        // 液還流粒子（凝縮部→蒸発部 -x、ウィック壁面に沿って戻る）
        const ul = (1 - (((i / n) + state.time * 0.15 * speedAnim) % 1));
        const pL = curve.getPoint(ul);
        const idx = Math.min(cfd.N - 1, Math.floor(ul * cfd.N));
        if (cfd.alphaL[idx] > 0.35) {
          const angL = Math.PI * (0.75 + ((i * 13) % 10) * 0.11);
          lPos.setXYZ(i, pL.x, pL.y + Math.sin(angL) * rWickPos * 0.7, pL.z + Math.cos(angL) * rWickPos);
        } else {
          lPos.setXYZ(i, 999, 999, 999);
        }
      }
      vPos.needsUpdate = true;
      lPos.needsUpdate = true;
    }

    threeState.controls.update();
    threeState.renderer.render(threeState.scene, threeState.camera);
  }

  // --- 左下キャンバス：CFD 軸方向 圧力 P_v(x), P_l(x) ＆ 壁面温度 T_w(x) グラフ ---
  function drawCFDProfile(res, cfd) {
    const W = cfdProfileCanvas.width;
    const H = cfdProfileCanvas.height;
    pCtx.clearRect(0, 0, W, H);
    pCtx.fillStyle = '#faf8f3';
    pCtx.fillRect(0, 0, W, H);

    const { g } = res;
    const totalLen = g.Le + g.La + g.Lc;
    const gx0 = 64, gxW = W - 110, gy0 = 24, gyH = H - 46;
    pCtx.fillStyle = '#ffffff';
    pCtx.fillRect(gx0, gy0, gxW, gyH);
    pCtx.strokeStyle = '#cbd5e1';
    pCtx.lineWidth = 1;
    pCtx.strokeRect(gx0, gy0, gxW, gyH);

    pCtx.fillStyle = '#2d3138';
    pCtx.font = 'bold 11px "Zen Maru Gothic", sans-serif';
    pCtx.fillText('CFD解析結果：軸方向 蒸気圧 P_v(x) / 液圧 P_l(x) 差（毛細管圧力バランス）＆ 壁面温度 T_w(x)', gx0 + 4, 15);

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

    // 領域の解釈ラベル（プロット内）
    eCtx.font = 'bold 12px "Zen Maru Gothic", sans-serif';
    eCtx.fillStyle = 'rgba(22, 101, 52, 0.88)';
    eCtx.fillText('✅ 安全動作領域（安定循環）', padL + 14, padT + ph - 14);

    eCtx.fillStyle = 'rgba(153, 27, 27, 0.82)';
    eCtx.fillText('⚠️ 動作限界超過領域（熱輸送破綻）', padL + pw - 230, padT + 22);

    // 現在の設計点＋解釈コールアウト
    const curX = tToX(state.T_op);
    const curY = qToY(state.Q);
    const isOk = state.Q <= res.Q_max;
    eCtx.beginPath();
    eCtx.arc(curX, curY, 7, 0, Math.PI * 2);
    eCtx.fillStyle = isOk ? '#16a34a' : '#dc2626';
    eCtx.fill();
    eCtx.strokeStyle = '#ffffff';
    eCtx.lineWidth = 2;
    eCtx.stroke();

    const dotLabel = isOk
      ? `現在 (${Math.round(state.T_op)}℃, ${state.Q}W): 正常`
      : `現在 (${Math.round(state.T_op)}℃, ${state.Q}W): ${res.bottleneck.name}超過`;
    eCtx.font = 'bold 11px "Zen Maru Gothic", sans-serif';
    const tw = eCtx.measureText(dotLabel).width + 14;
    const lxBox = Math.min(padL + pw - tw - 4, Math.max(padL + 4, curX + 10));
    const lyBox = Math.max(padT + 28, curY - 22);
    eCtx.fillStyle = isOk ? 'rgba(220, 252, 231, 0.94)' : 'rgba(254, 226, 226, 0.94)';
    eCtx.strokeStyle = isOk ? '#16a34a' : '#dc2626';
    eCtx.lineWidth = 1.2;
    eCtx.beginPath();
    eCtx.roundRect(lxBox, lyBox, tw, 20, 6);
    eCtx.fill();
    eCtx.stroke();
    eCtx.fillStyle = isOk ? '#166534' : '#991b1b';
    eCtx.fillText(dotLabel, lxBox + 7, lyBox + 14);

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

    // 動的解釈メッセージの更新
    if (envelopeInterpret) {
      const tips = {
        cap: 'パイプ径 D_o を太くする・断熱長 L_a を短くする・焼結粉末ウィックを選ぶと毛細管限界が向上します。',
        boil: '蒸発部長 L_e を長くして熱流束を下げる、または動作温度 T_op を下げると沸騰限界が上がります。',
        ent: '蒸気コア断面積（外径 D_o）を広げて蒸気流速を下げると飛散限界が改善します。',
        sonic: '低温起動域のため動作温度 T_op を上げるか、低沸点作動流体（メタノール等）を検討してください。',
        visc: '極低蒸気圧域です。動作温度 T_op を上げることで蒸気圧・輸送限界が急増します。'
      };
      envelopeInterpret.innerHTML = isOk
        ? `<strong>✅ 設計解釈：</strong>現在の動作点 (${Math.round(state.T_op)}℃, ${state.Q}W) は緑色の安全動作領域内にあり、支配限界は<strong>${res.bottleneck.name} (${res.Q_max.toFixed(1)}W)</strong>です。`
        : `<strong>⚠️ 設計解釈（${res.bottleneck.name}超過）：</strong>${tips[res.bottleneck.key]}`;
      envelopeInterpret.style.borderLeftColor = isOk ? '#16a34a' : '#dc2626';
    }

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
