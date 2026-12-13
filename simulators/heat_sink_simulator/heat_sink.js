(() => {
  'use strict';

  const sink3dContainer = document.getElementById('sink3dContainer');
  const fvmProfileCanvas = document.getElementById('fvmProfileCanvas');
  const pCtx = fvmProfileCanvas.getContext('2d');
  const gaCanvas = document.getElementById('gaCanvas');
  const gCtx = gaCanvas.getContext('2d');

  const btnRunGA = document.getElementById('btnRunGA');
  const btnStartGA2 = document.getElementById('btnStartGA2');
  const btnReset = document.getElementById('btnReset');
  const btnTheory = document.getElementById('btnTheory');
  const btnCloseTheory = document.getElementById('btnCloseTheory');
  const theoryModal = document.getElementById('theoryModal');

  const matSelect = document.getElementById('matSelect');
  const convSelect = document.getElementById('convSelect');
  const gaGoalSelect = document.getElementById('gaGoalSelect');
  const cutAxisSelect = document.getElementById('cutAxisSelect');
  const cutPosSlider = document.getElementById('cutPosSlider');
  const cutPosVal = document.getElementById('cutPosVal');

  const sliderTsrc = document.getElementById('sliderTsrc');
  const sliderTamb = document.getElementById('sliderTamb');
  const sliderVel = document.getElementById('sliderVel');
  const sliderThick = document.getElementById('sliderThick');
  const sliderHeight = document.getElementById('sliderHeight');
  const sliderDensity = document.getElementById('sliderDensity');
  const fractalControls = document.getElementById('fractalControls');
  const sliderBeta = document.getElementById('sliderBeta');
  const sliderTipTaper = document.getElementById('sliderTipTaper');
  const sliderSpread = document.getElementById('sliderSpread');
  const sliderBranchProb = document.getElementById('sliderBranchProb');
  const chkLockBranchProb100 = document.getElementById('chkLockBranchProb100');
  const sliderBranchWays = document.getElementById('sliderBranchWays');
  const sliderDepth = document.getElementById('sliderDepth');
  const valBeta = document.getElementById('valBeta');
  const valTipTaper = document.getElementById('valTipTaper');
  const valSpread = document.getElementById('valSpread');
  const valBranchProb = document.getElementById('valBranchProb');
  const valBranchWays = document.getElementById('valBranchWays');
  const valDepth = document.getElementById('valDepth');
  const fractalThickSummary = document.getElementById('fractalThickSummary');

  const valTsrc = document.getElementById('valTsrc');
  const valTamb = document.getElementById('valTamb');
  const valVel = document.getElementById('valVel');
  const valThick = document.getElementById('valThick');
  const valHeight = document.getElementById('valHeight');
  const valDensity = document.getElementById('valDensity');

  const fvmBadge = document.getElementById('fvmBadge');
  const gaStatusBadge = document.getElementById('gaStatusBadge');
  const gaResultNote = document.getElementById('gaResultNote');
  const scaleMin = document.getElementById('scaleMin');
  const scaleMax = document.getElementById('scaleMax');

  const kpiQ = document.getElementById('kpiQ');
  const kpiEff = document.getElementById('kpiEff');
  const kpiRth = document.getElementById('kpiRth');
  const kpiHconv = document.getElementById('kpiHconv');
  const kpiDp = document.getElementById('kpiDp');
  const kpiUch = document.getElementById('kpiUch');
  const kpiArea = document.getElementById('kpiArea');
  const kpiMass = document.getElementById('kpiMass');

  const MATERIALS = {
    al: { name: 'アルミニウム', k: 205, rho: 2700 },
    cu: { name: '銅', k: 398, rho: 8960 }
  };

  const state = {
    layout: 'plate', // 'plate' | 'pin_inline' | 'pin_staggered'
    mat: 'al',
    conv: 'forced',
    T_src: 85,
    T_amb: 25,
    vel: 2.5,
    thick: 1.6,   // mm
    height: 28,   // mm
    density: 11,  // count along Z
    branchRatio: 0.76,  // 分岐ごとの太さ変化比 β
    branchTipTaper: 0.75, // 枝内テーパー率 γ_tip
    branchSpread: 0.34, // フラクタル広がり α
    branchProb: 1.00,   // 枝の発生確率 P_branch
    branchWays: 2,      // 分岐数 (2..4)
    fractalDepth: 3,    // フラクタル段数 (2..5)
    gaGoal: 'max_q',
    cutAxis: 'off', // 'off' | 'z' | 'x' | 'y'
    cutPos: 50,     // 5..95 (%)
    gaRunning: false,
    gaHistory: [],
    time: 0
  };

  // --- 有限体積法 (FVM) 熱流体連成ソルバー ---
  // ベースプレート 60mm x 60mm x 4mm を NX x NZ の検査体積に分割し、
  // フィン高さ方向 NY_F セル + 流路空気温度 T_air(x) を連成求解する
  function solveFVM(cfg) {
    const W_mm = 60, L_mm = 60, tBase_mm = 4.0;
    const W = W_mm * 1e-3, L = L_mm * 1e-3, tBase = tBase_mm * 1e-3;
    const tFin = Math.max(0.5e-3, cfg.thick * 1e-3);
    const H = Math.max(8e-3, cfg.height * 1e-3);
    const Nz = Math.max(3, Math.round(cfg.density));
    const mat = MATERIALS[cfg.mat || state.mat];

    // 空気物性 (平均温度近似)
    const T_film = 0.5 * (cfg.T_src + cfg.T_amb);
    const rho_a = 101325 / (287.05 * (T_film + 273.15));
    const cp_a = 1007;
    const mu_a = 1.85e-5 * Math.pow((T_film + 273.15) / 298.15, 0.7);
    const k_a = 0.0262 * Math.pow((T_film + 273.15) / 298.15, 0.8);
    const Pr = 0.71;

    // 幾何チェック：フィン隙間 S_gap（隙間が狭すぎると流路閉塞）
    const pitchZ = W / Nz;
    const rawGap = pitchZ - tFin;
    const isBlocked = (rawGap < 0.8e-3);
    const S_gap = Math.max(0.4e-3, rawGap);
    const openFrac = isBlocked ? 0.02 : Math.max(0.08, rawGap / pitchZ);

    // 1. 流路内圧力損失 ΔP & 実効風速 u_ch の算出（ファン特性曲線とのバランス）
    const U_inf = (cfg.conv === 'natural')
      ? Math.max(0.22, 0.45 * Math.pow(Math.max(5, cfg.T_src - cfg.T_amb) / 60, 0.35) * Math.pow(H / 0.03, 0.25))
      : cfg.vel;

    // ファン静圧能力 P_fan_max に応じて狭い隙間ほど u_ch が低下する現実的結合
    const P_fan_max = (cfg.conv === 'natural') ? 2.5 : (18.0 * Math.pow(U_inf / 2.5, 1.8));
    let u_ch = U_inf / Math.max(0.35, openFrac * 0.8 + 0.2);

    let dP = 0;
    let h_conv = 25;
    let Nx_pins = Nz; // 剣山状のX方向列数
    let effGap = rawGap;
    let isTreeBlocked = false;

    if (isBlocked) {
      dP = 250.0;
      u_ch = 0.02;
      h_conv = 2.0;
    } else if (cfg.layout === 'plate') {
      const Dh = (2 * S_gap * H) / (S_gap + H);
      for (let it = 0; it < 5; it++) {
        const Re = Math.max(10, (rho_a * u_ch * Dh) / mu_a);
        const f_app = (Re < 2300) ? (24 / Re + 0.65 / Math.sqrt(Re * (Dh / L))) : (0.079 / Math.pow(Re, 0.25));
        dP = (f_app * (L / Dh) + 0.4) * 0.5 * rho_a * u_ch * u_ch;
        const ratio = Math.min(0.92, dP / (P_fan_max + dP + 1e-6));
        u_ch = Math.max(0.15, (U_inf / Math.max(0.25, openFrac)) * (1 - ratio * 0.78));
      }
      const Re_final = Math.max(10, (rho_a * u_ch * Dh) / mu_a);
      const Gz = Re_final * Pr * (Dh / L);
      const Nu = Math.pow(Math.pow(7.54, 3) + Math.pow(1.841 * Math.pow(Gz, 1 / 3), 3), 1 / 3);
      h_conv = Math.min(180, (Nu * k_a) / Math.max(2e-3, Dh));
    } else if (cfg.layout === 'tree_plate') {
      // 枝分かれ板状フィン（樹木曲線を気流X方向に押し出した平板分岐流路）
      const nTreeZ = Math.max(2, Math.min(8, Math.round(Nz * 0.45)));
      const pitchT = W / nTreeZ;
      const beta = cfg.branchRatio ?? state.branchRatio;
      const spread = cfg.branchSpread ?? state.branchSpread;
      const prob = cfg.branchProb ?? state.branchProb;
      const ways = cfg.branchWays ?? state.branchWays;
      const depth = cfg.fractalDepth ?? state.fractalDepth;
      const effTips = Math.max(1, Math.pow(ways * prob, depth - 1));
      const tTip = tFin * Math.pow(beta, depth - 1);
      const rawTreeGap = (pitchT / effTips) * (1.15 - spread * 0.45) - tTip;
      effGap = rawTreeGap;
      if (rawTreeGap < 1.0e-3) {
        isTreeBlocked = true;
        dP = 260.0;
        u_ch = 0.02;
        h_conv = 2.0;
      } else {
        const avgGap = rawTreeGap;
        const openTree = Math.max(0.16, Math.min(0.85, avgGap / (avgGap + tFin)));
        const Dh = (2 * avgGap * H) / (avgGap + H);
        for (let it = 0; it < 5; it++) {
          const Re = Math.max(10, (rho_a * u_ch * Dh) / mu_a);
          const f_app = (Re < 2300) ? (24 / Re + 0.72 / Math.sqrt(Re * (Dh / L))) : (0.085 / Math.pow(Re, 0.25));
          dP = (f_app * (L / Dh) + 0.55) * 0.5 * rho_a * u_ch * u_ch;
          const ratio = Math.min(0.92, dP / (P_fan_max + dP + 1e-6));
          u_ch = Math.max(0.16, (U_inf / Math.max(0.25, openTree)) * (1 - ratio * 0.75));
        }
        const Re_final = Math.max(10, (rho_a * u_ch * Dh) / mu_a);
        const Gz = Re_final * Pr * (Dh / L);
        const Nu = Math.pow(Math.pow(7.54, 3) + Math.pow(1.95 * Math.pow(Gz, 1 / 3), 3), 1 / 3);
        h_conv = Math.min(230, (Nu * k_a) / Math.max(1.4e-3, Dh));
      }
    } else if (cfg.layout === 'tree_wire') {
      // 線状樹木フィン（マレーの法則・3D樹枝状フラクタル分岐）
      const nTreeAxis = Math.max(2, Math.min(6, Math.round(Nz * 0.36)));
      Nx_pins = nTreeAxis;
      const pitchT = W / nTreeAxis;
      const beta = cfg.branchRatio ?? state.branchRatio;
      const spread = cfg.branchSpread ?? state.branchSpread;
      const prob = cfg.branchProb ?? state.branchProb;
      const ways = cfg.branchWays ?? state.branchWays;
      const depth = cfg.fractalDepth ?? state.fractalDepth;
      const d0 = tFin * 1.15;
      const effTips = Math.max(1, Math.pow(ways * prob, depth - 1));
      const dTip = d0 * Math.pow(beta, depth - 1);
      const rawTreeGap = (pitchT / Math.sqrt(effTips)) - dTip;
      effGap = rawTreeGap;
      if (rawTreeGap < 1.0e-3) {
        isTreeBlocked = true;
        dP = 260.0;
        u_ch = 0.02;
        h_conv = 2.0;
      } else {
        const canopySpread = Math.min(pitchT * 0.98, d0 * 2.5 + H * spread * (depth * 0.36));
        const effBlockFrac = Math.min(0.90, (canopySpread * (0.28 + depth * 0.06) * (0.5 + 0.5 * prob) * (0.7 + ways * 0.15)) / pitchT);
        const u_max = u_ch / Math.max(0.14, 1 - effBlockFrac);
        const d_eff = d0 * Math.pow(beta, (depth - 1) * 0.5);
        const Re_d = Math.max(10, (rho_a * u_max * d_eff) / mu_a);
        dP = nTreeAxis * (0.55 + 12 / Re_d) * (0.22 + depth * 0.05) * (0.6 + 0.4 * prob) * 0.5 * rho_a * u_max * u_max;
        const ratio = Math.min(0.92, dP / (P_fan_max + dP + 1e-6));
        u_ch = Math.max(0.14, (U_inf / Math.max(0.24, 1 - effBlockFrac * 0.6)) * (1 - ratio * 0.72));
        const Nu_d = 0.38 * Math.pow(Re_d, 0.58) * Math.pow(Pr, 0.36);
        h_conv = Math.min(280, (Nu_d * k_a) / Math.max(0.7e-3, d_eff));
      }
    } else {
      // 剣山状 (Pin Fin: Inline / Staggered)
      const isStag = (cfg.layout === 'pin_staggered');
      Nx_pins = Math.max(3, Math.round(Nz * (L / W)));
      const pitchX = L / Nx_pins;
      const rawDiagGap = Math.hypot(pitchX * 0.5, pitchZ * 0.5) - tFin;
      if (isStag && rawDiagGap < 0.7e-3) {
        dP = 220.0;
        u_ch = 0.03;
        h_conv = 3.0;
      } else {
        const u_max_ratio = isStag
          ? Math.max(0.14, Math.min(rawGap, Math.max(0.5e-3, 2 * rawDiagGap)) / pitchZ)
          : openFrac;

        for (let it = 0; it < 5; it++) {
          const u_max = u_ch / Math.max(0.14, u_max_ratio);
          const Re_d = Math.max(10, (rho_a * u_max * tFin) / mu_a);
          const Eu = isStag
            ? (1.1 + 18 / Re_d) * 0.36
            : (0.75 + 14 / Re_d) * 0.28;
          dP = Nx_pins * Eu * 0.5 * rho_a * u_max * u_max;
          const ratio = Math.min(0.94, dP / (P_fan_max + dP + 1e-6));
          u_ch = Math.max(0.12, (U_inf / Math.max(0.25, openFrac)) * (1 - ratio * 0.80));
        }
        const u_max = u_ch / Math.max(0.14, u_max_ratio);
        const Re_d = Math.max(10, (rho_a * u_max * tFin) / mu_a);
        const C_zuk = isStag ? 0.35 : 0.27;
        const m_zuk = isStag ? 0.60 : 0.63;
        const Nu_d = C_zuk * Math.pow(Re_d, m_zuk) * Math.pow(Pr, 0.36);
        h_conv = Math.min(220, (Nu_d * k_a) / Math.max(1.2e-3, tFin));
      }
    }

    // 2. 横方向気流からの流体抗力 F_D と 抗力係数 C_D の算出
    const A_frontal = W * H;
    const A_proj_fins = (cfg.layout === 'pin_staggered')
      ? Math.min(A_frontal, Nz * 1.65 * tFin * H)
      : (cfg.layout === 'tree_plate')
        ? Math.min(A_frontal, Math.max(2, Math.round(Nz * 0.45)) * tFin * H * 1.35)
        : Math.min(A_frontal, Nz * tFin * H);
    const A_proj = Math.max(1e-5, A_proj_fins + W * tBase);
    // 圧力抗力 (ΔP * 投影流路断面積) + 表面摩擦抗力 (τ_w * 濡れ面積)
    const q_dyn_inf = Math.max(0.01, 0.5 * rho_a * U_inf * U_inf);
    const q_dyn_ch = 0.5 * rho_a * u_ch * u_ch;
    const Re_L = Math.max(50, (rho_a * u_ch * L) / mu_a);
    const Cf_lam = 1.328 / Math.sqrt(Re_L);
    const F_friction = Cf_lam * q_dyn_ch * ((cfg.layout === 'plate' || cfg.layout === 'tree_plate') ? (Nz * 2 * L * H) : (Nz * Nx_pins * Math.PI * tFin * H * 0.35));
    const F_pressure = dP * (W * H * 0.85);
    const F_drag = F_pressure + F_friction;
    const C_D = Math.min(25.0, F_drag / (q_dyn_inf * A_proj));

    // 3. 有限体積法 (FVM) 2D基板 + 1Dフィン高さ + 空気流路エネルギー連成ソルバ
    const NX = 12, NZ = 12, NY = 6;
    const dx = L / NX, dz = W / NZ, dy = H / NY;
    const T_base = new Float32Array(NX * NZ);
    const T_finTip = new Float32Array(NX * NZ);
    const T_air = new Float32Array(NX);

    for (let i = 0; i < NX; i++) {
      T_air[i] = cfg.T_amb;
      for (let j = 0; j < NZ; j++) {
        T_base[i * NZ + j] = 0.5 * (cfg.T_src + cfg.T_amb);
        T_finTip[i * NZ + j] = cfg.T_amb + 10;
      }
    }

    // 1制御体積あたりのフィン表面積と有効伝熱面積
    let totalFinArea = 0;
    const betaTree = cfg.branchRatio ?? state.branchRatio;
    const tipTaper = cfg.branchTipTaper ?? state.branchTipTaper;
    const probTree = cfg.branchProb ?? state.branchProb;
    const waysTree = cfg.branchWays ?? state.branchWays;
    const depthTree = cfg.fractalDepth ?? state.fractalDepth;
    let totalMass = rho_mat_vol(mat.rho, W, L, tBase, H, tFin, Nz, Nx_pins, cfg.layout, betaTree, depthTree, tipTaper, probTree, waysTree);
    let baseOccupied = 0;
    if (cfg.layout === 'plate') {
      totalFinArea = Nz * (2 * L * H + tFin * L);
      baseOccupied = Nz * tFin * L;
    } else if (cfg.layout === 'tree_plate') {
      const nTreeZ = Math.max(2, Math.min(8, Math.round(Nz * 0.45)));
      let singlePlateBranchArea = 0;
      const lenScale = H / depthTree;
      for (let k = 0; k < depthTree; k++) {
        const Lk = lenScale * (1.2 - k * 0.12);
        const countK = (k === 0) ? 1 : Math.pow(waysTree * probTree, k);
        singlePlateBranchArea += countK * (2 * L * Lk);
      }
      totalFinArea = nTreeZ * singlePlateBranchArea;
      baseOccupied = nTreeZ * tFin * L;
    } else if (cfg.layout === 'tree_wire') {
      const nTreeAxis = Math.max(2, Math.min(6, Math.round(Nz * 0.36)));
      const nTrees = nTreeAxis * nTreeAxis;
      const d0 = tFin * 1.15;
      let singleTreeArea = 0;
      const lenScale = H / depthTree;
      for (let k = 0; k < depthTree; k++) {
        const dk = d0 * Math.pow(betaTree, k) * (0.5 + 0.5 * tipTaper);
        const Lk = lenScale * (1.2 - k * 0.12);
        const countK = (k === 0) ? 1 : Math.pow(waysTree * probTree, k);
        singleTreeArea += countK * Math.PI * dk * Lk;
      }
      totalFinArea = nTrees * singleTreeArea;
      baseOccupied = nTrees * 0.25 * Math.PI * d0 * d0;
    } else {
      totalFinArea = Nz * Nx_pins * (Math.PI * tFin * H + 0.25 * Math.PI * tFin * tFin);
      baseOccupied = Nz * Nx_pins * 0.25 * Math.PI * tFin * tFin;
    }
    const baseExposedArea = Math.max(0, W * L - baseOccupied);
    // 重なり閉塞時は有効伝熱面積も外周包絡面に制限
    const effectiveFinArea = isTreeBlocked ? Math.min(totalFinArea, 2 * (W + L) * H) : totalFinArea;
    const totalArea = effectiveFinArea + baseExposedArea;

    // フィン効率（枝分かれごとの太さ変化 β・枝内テーパー γ_tip による実効厚さを反映）
    const tEffFin = (cfg.layout === 'tree_plate' || cfg.layout === 'tree_wire')
      ? tFin * Math.pow(betaTree, (depthTree - 1) * 0.45) * (0.5 + 0.5 * tipTaper)
      : tFin;
    const m_fin = (cfg.layout === 'plate' || cfg.layout === 'tree_plate')
      ? Math.sqrt((2 * h_conv) / (mat.k * tEffFin))
      : Math.sqrt((4 * h_conv) / (mat.k * tEffFin));
    const mH = m_fin * H;
    const eta_fin = (mH < 1e-4) ? 1.0 : (Math.tanh(mH) / mH);

    // FVM 連成反復 (12回)
    const condX = (mat.k * tBase * dz) / dx;
    const condZ = (mat.k * tBase * dx) / dz;
    const hSrc = 12000; // 熱源接触コンダクタンス (W/m^2K)
    const m_dot_air = Math.max(1e-4, rho_a * u_ch * (W * openFrac * H));
    const cellSurfArea = totalArea / (NX * NZ);
    const ua_eff_cell = h_conv * (baseExposedArea / totalArea + eta_fin * (totalFinArea / totalArea)) * cellSurfArea;

    for (let sweep = 0; sweep < 18; sweep++) {
      // A. 空気温度の無条件安定NTUエネルギー保存FVM (x = 0 -> NX-1)
      let T_a_cur = cfg.T_amb;
      for (let ix = 0; ix < NX; ix++) {
        let Tb_row = 0;
        for (let iz = 0; iz < NZ; iz++) Tb_row += T_base[ix * NZ + iz];
        Tb_row /= NZ;

        const ntuRow = Math.min(3.0, (ua_eff_cell * NZ) / (m_dot_air * cp_a));
        const T_a_next = Tb_row - (Tb_row - T_a_cur) * Math.exp(-ntuRow);
        T_air[ix] = 0.5 * (T_a_cur + T_a_next);
        T_a_cur = T_a_next;
      }

      // B. 基板2D FVM (Gauss-Seidel)
      for (let ix = 0; ix < NX; ix++) {
        for (let iz = 0; iz < NZ; iz++) {
          const idx = ix * NZ + iz;
          let sumNb = 0, sumCond = 0;
          if (ix > 0)      { sumNb += condX * T_base[(ix - 1) * NZ + iz]; sumCond += condX; }
          if (ix < NX - 1) { sumNb += condX * T_base[(ix + 1) * NZ + iz]; sumCond += condX; }
          if (iz > 0)      { sumNb += condZ * T_base[ix * NZ + (iz - 1)]; sumCond += condZ; }
          if (iz < NZ - 1) { sumNb += condZ * T_base[ix * NZ + (iz + 1)]; sumCond += condZ; }

          const inChip = (ix >= 3 && ix <= 8 && iz >= 3 && iz <= 8);
          const gSrc = inChip ? (hSrc * dx * dz) : 0;

          T_base[idx] = (sumNb + gSrc * cfg.T_src + ua_eff_cell * T_air[ix]) / (sumCond + gSrc + ua_eff_cell);
        }
      }
    }

    // 総放熱量 Q_total とフィン先端温度の確定
    let Q_total = 0;
    for (let ix = 0; ix < NX; ix++) {
      for (let iz = 0; iz < NZ; iz++) {
        const idx = ix * NZ + iz;
        const Tb = T_base[idx];
        const Ta = T_air[ix];
        const ua_eff = h_conv * (baseExposedArea / totalArea + eta_fin * (totalFinArea / totalArea)) * cellSurfArea;
        Q_total += ua_eff * (Tb - Ta);
        // 1DフィンFVM解（cosh比）によるフィン先端温度
        T_finTip[idx] = Ta + (Tb - Ta) / Math.max(1.0, Math.cosh(mH));
      }
    }

    const R_th = Math.max(0.01, (cfg.T_src - cfg.T_amb) / Math.max(0.1, Q_total));

    return {
      NX, NZ, NY, T_base, T_finTip, T_air,
      Q_total, R_th, h_conv, eta_fin, dP, u_ch,
      F_drag, C_D, U_inf,
      totalArea, totalMass, openFrac, S_gap, effGap, isTreeBlocked
    };
  }

  function rho_mat_vol(rho, W, L, tBase, H, tFin, Nz, Nx_pins, layout, betaTree = 0.76, depthTree = 3, tipTaper = 0.75, probTree = 0.88, waysTree = 2) {
    const vBase = W * L * tBase;
    let vFins = 0;
    const taperAvg = 0.5 * (1 + tipTaper);
    if (layout === 'plate') {
      vFins = Nz * tFin * L * H;
    } else if (layout === 'tree_plate') {
      const nTreeZ = Math.max(2, Math.min(8, Math.round(Nz * 0.45)));
      let singleVol = 0;
      const lenScale = H / depthTree;
      for (let k = 0; k < depthTree; k++) {
        const tk = tFin * Math.pow(betaTree, k) * taperAvg;
        const Lk = lenScale * (1.2 - k * 0.12);
        const countK = (k === 0) ? 1 : Math.pow(waysTree * probTree, k);
        singleVol += countK * tk * L * Lk;
      }
      vFins = nTreeZ * singleVol;
    } else if (layout === 'tree_wire') {
      const nTreeAxis = Math.max(2, Math.min(6, Math.round(Nz * 0.36)));
      const d0 = tFin * 1.15;
      let singleTreeVol = 0;
      const lenScale = H / depthTree;
      for (let k = 0; k < depthTree; k++) {
        const dk = d0 * Math.pow(betaTree, k) * taperAvg;
        const Lk = lenScale * (1.2 - k * 0.12);
        const countK = (k === 0) ? 1 : Math.pow(waysTree * probTree, k);
        singleTreeVol += countK * 0.25 * Math.PI * dk * dk * Lk;
      }
      vFins = nTreeAxis * nTreeAxis * singleTreeVol;
    } else {
      vFins = Nz * Nx_pins * 0.25 * Math.PI * tFin * tFin * H;
    }
    return (vBase + vFins) * rho * 1000; // g
  }

  // --- 遺伝的アルゴリズム (GA) 適合度関数 ---
  function evaluateFitness(gene, goal) {
    const cfg = {
      layout: gene.layout,
      mat: state.mat,
      conv: state.conv,
      T_src: state.T_src,
      T_amb: state.T_amb,
      vel: state.vel,
      thick: gene.thick,
      height: gene.height,
      density: gene.density,
      branchRatio: gene.branchRatio ?? state.branchRatio,
      branchTipTaper: gene.branchTipTaper ?? state.branchTipTaper,
      branchSpread: gene.branchSpread ?? state.branchSpread,
      branchProb: gene.branchProb ?? state.branchProb,
      branchWays: gene.branchWays ?? state.branchWays,
      fractalDepth: gene.fractalDepth ?? state.fractalDepth
    };
    const r = solveFVM(cfg);
    // 隙間が狭すぎて固まり（上層枝の重なり・閉塞）になる場合は強いペナルティ
    const gapMm = r.effGap * 1e3;
    const blockPenalty = (r.isTreeBlocked || r.openFrac <= 0.05 || gapMm < 1.2) ? 1200 : 0;

    if (goal === 'max_q') {
      return { fit: r.Q_total - r.dP * 0.05 - r.C_D * 0.4 - blockPenalty, r };
    } else if (goal === 'space_saving') {
      // 省スペース優先：占有高さ・包絡体積を抑えつつ単位体積あたりの放熱量を最大化
      return { fit: r.Q_total / Math.pow(Math.max(10, gene.height + 4), 0.48) - r.dP * 0.14 - r.C_D * 0.6 - blockPenalty, r };
    } else if (goal === 'lightweight') {
      return { fit: r.Q_total / Math.pow(Math.max(20, r.totalMass), 0.38) - r.dP * 0.12 - r.C_D * 0.8 - blockPenalty, r };
    } else if (goal === 'low_drag') {
      return { fit: r.Q_total - r.C_D * 6.5 - r.F_drag * 120 - r.dP * 0.25 - blockPenalty, r };
    } else {
      // バランス最適：高放熱 + 低抗力(C_D) + 低圧損 + 適正質量
      return { fit: r.Q_total - r.C_D * 3.2 - r.dP * 0.30 - r.totalMass * 0.045 - blockPenalty, r };
    }
  }

  function runGA() {
    if (state.gaRunning) return;
    state.gaRunning = true;
    state.gaHistory = [];
    // 現在選択されている形状（板状 / 剣山並列 / 剣山千鳥）を固定して、その形状内で最適化する
    const fixedLayout = state.layout;
    gaStatusBadge.textContent = '🧬 進化計算実行中...';
    btnRunGA.disabled = true;
    btnStartGA2.disabled = true;

    const POP = 32;
    const GENS = 40;
    const goal = state.gaGoal;
    const lockProb100 = chkLockBranchProb100 ? chkLockBranchProb100.checked : true;

    const randGene = () => {
      const density = 4 + Math.floor(Math.random() * 19); // 4..22
      const maxThick = Math.max(0.6, Math.min(4.8, (60 / density) - 1.4));
      return {
        layout: fixedLayout,
        thick: 0.6 + Math.random() * (maxThick - 0.6),
        height: 10 + Math.random() * 50,
        density,
        branchRatio: 0.45 + Math.random() * 0.60,
        branchTipTaper: 0.45 + Math.random() * 0.55,
        branchSpread: 0.15 + Math.random() * 0.40,
        branchProb: lockProb100 ? 1.00 : (0.40 + Math.random() * 0.60),
        branchWays: 2 + Math.floor(Math.random() * 3),
        fractalDepth: 2 + Math.floor(Math.random() * 4)
      };
    };

    let pop = Array.from({ length: POP }, randGene);
    let gen = 0;

    function stepGen() {
      const scored = pop.map(g => {
        const ev = evaluateFitness(g, goal);
        const fit = Number.isFinite(ev.fit) ? ev.fit : -1e9;
        return { gene: g, fit, res: ev.r };
      }).sort((a, b) => b.fit - a.fit);

      const best = scored[0];
      state.gaHistory.push({ gen: gen + 1, bestQ: best.res.Q_total, bestFit: best.fit, bestR: best.res.R_th });

      // UIと3Dモデルを現世代ベスト個体にリアルタイム同期
      applyGeneToState(best.gene);
      updateAllUI(best.res);
      drawGAChart();

      gaStatusBadge.textContent = `🧬 第 ${gen + 1} / ${GENS} 世代 (Q=${best.res.Q_total.toFixed(1)}W)`;

      gen++;
      if (gen >= GENS) {
        state.gaRunning = false;
        btnRunGA.disabled = false;
        btnStartGA2.disabled = false;
        const lName = { plate: '板状フィン', pin_inline: '剣山状(並列)', pin_staggered: '剣山状(千鳥)', tree_plate: '枝分かれ板状(樹木投影)', tree_wire: '線状樹木(3Dフラクタル)' }[best.gene.layout];
        gaStatusBadge.textContent = `✅ 最適解収束 (${lName})`;
        const fracNote = (best.gene.layout === 'tree_plate' || best.gene.layout === 'tree_wire')
          ? `, フラクタル(太さ比β=${best.gene.branchRatio.toFixed(2)}, テーパーγ=${best.gene.branchTipTaper.toFixed(2)}, α=${best.gene.branchSpread.toFixed(2)}, 確率=${Math.round(best.gene.branchProb * 100)}%, ${best.gene.branchWays}分岐×${best.gene.fractalDepth}段)`
          : '';
        const volCm3 = (6.0 * 6.0 * (0.4 + best.gene.height * 0.1)).toFixed(1);
        gaResultNote.innerHTML = `<strong>🏆 GA最適解：</strong>配置=<strong>${lName}</strong>, 厚さ/径=<strong>${best.gene.thick.toFixed(1)}mm</strong>, 長さ=<strong>${Math.round(best.gene.height)}mm</strong>, 密度=<strong>${Math.round(best.gene.density)}列</strong>${fracNote}（放熱量 <strong>${best.res.Q_total.toFixed(1)}W</strong>, 熱抵抗 <strong>${best.res.R_th.toFixed(2)}K/W</strong>, 圧損 <strong>${best.res.dP.toFixed(1)}Pa</strong>, 抗力係数 <strong>C_D=${best.res.C_D.toFixed(2)}</strong>, 占有体積 <strong>${volCm3}cm³</strong>）`;
        return;
      }

      // 次世代生成（エリート2個体 + トーナメント選択 + BLX交叉 + 突然変異）
      const nextPop = [scored[0].gene, scored[1].gene];
      const pick = () => {
        const a = scored[Math.floor(Math.random() * POP)];
        const b = scored[Math.floor(Math.random() * POP)];
        return (a.fit > b.fit) ? a.gene : b.gene;
      };

      while (nextPop.length < POP) {
        const p1 = pick(), p2 = pick();
        const alpha = Math.random();
        let child = {
          layout: fixedLayout,
          thick: alpha * p1.thick + (1 - alpha) * p2.thick,
          height: alpha * p1.height + (1 - alpha) * p2.height,
          density: Math.round(alpha * p1.density + (1 - alpha) * p2.density),
          branchRatio: alpha * p1.branchRatio + (1 - alpha) * p2.branchRatio,
          branchTipTaper: alpha * p1.branchTipTaper + (1 - alpha) * p2.branchTipTaper,
          branchSpread: alpha * p1.branchSpread + (1 - alpha) * p2.branchSpread,
          branchProb: lockProb100 ? 1.00 : (alpha * p1.branchProb + (1 - alpha) * p2.branchProb),
          branchWays: (Math.random() < 0.5) ? p1.branchWays : p2.branchWays,
          fractalDepth: (Math.random() < 0.5) ? p1.fractalDepth : p2.fractalDepth
        };
        if (Math.random() < 0.25) child.thick += (Math.random() - 0.5) * 1.1;
        if (Math.random() < 0.25) child.height += (Math.random() - 0.5) * 12;
        if (Math.random() < 0.25) child.density += Math.round((Math.random() - 0.5) * 5);
        if (Math.random() < 0.25) child.branchRatio += (Math.random() - 0.5) * 0.16;
        if (Math.random() < 0.25) child.branchTipTaper += (Math.random() - 0.5) * 0.14;
        if (Math.random() < 0.25) child.branchSpread += (Math.random() - 0.5) * 0.14;
        if (!lockProb100 && Math.random() < 0.25) child.branchProb += (Math.random() - 0.5) * 0.20;
        if (Math.random() < 0.18) child.branchWays = 2 + Math.floor(Math.random() * 3);
        if (Math.random() < 0.18) child.fractalDepth = 2 + Math.floor(Math.random() * 4);

        child.density = Math.max(4, Math.min(22, child.density));
        const maxT = Math.max(0.6, Math.min(5.0, (60 / child.density) - 1.3));
        child.thick = Math.max(0.6, Math.min(maxT, child.thick));
        child.height = Math.max(10, Math.min(60, child.height));
        child.branchRatio = Math.max(0.40, Math.min(1.10, child.branchRatio));
        child.branchTipTaper = Math.max(0.45, Math.min(1.00, child.branchTipTaper));
        child.branchSpread = Math.max(0.15, Math.min(0.55, child.branchSpread));
        child.branchProb = Math.max(0.30, Math.min(1.00, child.branchProb));
        child.branchWays = Math.max(2, Math.min(4, child.branchWays));
        child.fractalDepth = Math.max(2, Math.min(5, child.fractalDepth));
        nextPop.push(child);
      }
      pop = nextPop;
      setTimeout(() => requestAnimationFrame(stepGen), 45);
    }

    requestAnimationFrame(stepGen);
  }

  function formatDensityLabel(nzVal) {
    const nz = Math.round(nzVal);
    if (state.layout === 'tree_plate') {
      const nTreeZ = Math.max(2, Math.min(8, Math.round(nz * 0.45)));
      return `${nz} (${nTreeZ} 本 / 幹列)`;
    }
    if (state.layout === 'tree_wire') {
      const nA = Math.max(2, Math.min(6, Math.round(nz * 0.36)));
      return `${nz} (${nA}×${nA}=${nA * nA} 本)`;
    }
    return `${nz} 列`;
  }

  function applyGeneToState(g) {
    state.layout = g.layout;
    state.thick = g.thick;
    state.height = g.height;
    state.density = Math.round(g.density);
    if (typeof g.branchRatio === 'number') state.branchRatio = g.branchRatio;
    if (typeof g.branchTipTaper === 'number') state.branchTipTaper = g.branchTipTaper;
    if (typeof g.branchSpread === 'number') state.branchSpread = g.branchSpread;
    if (typeof g.branchProb === 'number') state.branchProb = g.branchProb;
    if (typeof g.branchWays === 'number') state.branchWays = g.branchWays;
    if (typeof g.fractalDepth === 'number') state.fractalDepth = g.fractalDepth;

    document.querySelectorAll('.layout-btn').forEach(b => b.classList.toggle('active', b.dataset.layout === state.layout));
    if (fractalControls) fractalControls.style.display = (state.layout === 'tree_plate' || state.layout === 'tree_wire') ? 'block' : 'none';
    sliderThick.value = state.thick;
    valThick.textContent = `${state.thick.toFixed(1)} mm`;
    sliderHeight.value = Math.round(state.height);
    valHeight.textContent = `${Math.round(state.height)} mm`;
    sliderDensity.value = state.density;
    valDensity.textContent = formatDensityLabel(state.density);
    if (sliderBeta) { sliderBeta.value = state.branchRatio; valBeta.textContent = state.branchRatio.toFixed(2); }
    if (sliderTipTaper) { sliderTipTaper.value = state.branchTipTaper; valTipTaper.textContent = state.branchTipTaper.toFixed(2); }
    if (sliderSpread) { sliderSpread.value = state.branchSpread; valSpread.textContent = state.branchSpread.toFixed(2); }
    if (sliderBranchProb) { sliderBranchProb.value = state.branchProb; valBranchProb.textContent = `${Math.round(state.branchProb * 100)} %`; }
    if (sliderBranchWays) { sliderBranchWays.value = state.branchWays; valBranchWays.textContent = `${state.branchWays} 分岐`; }
    if (sliderDepth) { sliderDepth.value = state.fractalDepth; valDepth.textContent = `${state.fractalDepth} 段`; }
    updateFractalSummary();
  }

  function updateFractalSummary() {
    if (!fractalThickSummary) return;
    const parts = [];
    for (let k = 0; k < state.fractalDepth; k++) {
      const tk = state.thick * Math.pow(state.branchRatio, k);
      parts.push(`t${k}=${tk.toFixed(2)}`);
    }
    fractalThickSummary.textContent = `各段の根元太さ：${parts.join(' → ')} mm（先端テーパー ×${state.branchTipTaper.toFixed(2)}）`;
  }

  // --- 熱カラーマップ (青 -> 緑 -> 黄 -> 赤) ---
  function getThermalRGB(temp, tMin, tMax) {
    const norm = Math.max(0, Math.min(1, (temp - tMin) / Math.max(1, tMax - tMin)));
    const r = Math.max(0, Math.min(1, 1.6 * norm - 0.45));
    const g = Math.max(0, Math.min(1, 1.0 - Math.abs(norm - 0.5) * 1.9));
    const b = Math.max(0, Math.min(1, 1.0 - 1.7 * norm));
    return { r, g, b };
  }

  // --- Three.js 3D FVM ヒートシンク可視化 ---
  const threeState = {
    initialized: false,
    scene: null, camera: null, renderer: null, controls: null,
    sinkGroup: null,
    baseMesh: null,
    finMeshes: [],
    airParticles: null,
    clipPlane: null,
    cutSliceMesh: null,
    cutOutline: null,
    cutCapsGroup: null,
    clipMaterials: [],
    lastGeoKey: ''
  };

  function init3DScene() {
    if (threeState.initialized || typeof THREE === 'undefined' || !sink3dContainer) return;
    const w = sink3dContainer.clientWidth || 780;
    const h = sink3dContainer.clientHeight || 330;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xfaf8f3);

    const camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 60);
    camera.position.set(3.2, 3.0, 4.4);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.localClippingEnabled = true;
    sink3dContainer.insertBefore(renderer.domElement, sink3dContainer.firstChild);

    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 0.4, 0);

    scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const key = new THREE.DirectionalLight(0xfffaf0, 1.1);
    key.position.set(5, 8, 5);
    key.castShadow = true;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdbeafe, 0.65);
    fill.position.set(-4, 3, -4);
    scene.add(fill);

    const grid = new THREE.GridHelper(10, 20, 0xcbd5e1, 0xe7e2d8);
    grid.position.y = -0.35;
    scene.add(grid);

    const sinkGroup = new THREE.Group();
    scene.add(sinkGroup);

    // 気流パーティクル
    const pCount = 140;
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
    const pMat = new THREE.PointsMaterial({ size: 0.085, vertexColors: true, transparent: true, opacity: 0.85 });
    const airPts = new THREE.Points(pGeo, pMat);
    scene.add(airPts);

    threeState.scene = scene;
    threeState.camera = camera;
    threeState.renderer = renderer;
    threeState.controls = controls;
    threeState.sinkGroup = sinkGroup;
    threeState.airParticles = airPts;
    threeState.clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 10);

    // 断面カット位置のガイド枠線（空間を塞がずカット位置のみを示す）＋ 金属実体断面キャップグループ
    const sliceGeo = new THREE.PlaneGeometry(3.4, 3.4, 20, 20);
    sliceGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(sliceGeo.attributes.position.count * 3), 3));
    const sliceMat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false
    });
    const cutSliceMesh = new THREE.Mesh(sliceGeo, sliceMat);
    cutSliceMesh.visible = false;
    scene.add(cutSliceMesh);
    threeState.cutSliceMesh = cutSliceMesh;

    const outlineGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(3.2, 3.2));
    const cutOutline = new THREE.LineSegments(
      outlineGeo,
      new THREE.LineBasicMaterial({ color: 0x0284c7, transparent: true, opacity: 0.55 })
    );
    cutOutline.visible = false;
    scene.add(cutOutline);
    threeState.cutOutline = cutOutline;

    const cutCapsGroup = new THREE.Group();
    scene.add(cutCapsGroup);
    threeState.cutCapsGroup = cutCapsGroup;

    threeState.initialized = true;

    window.addEventListener('resize', () => {
      if (!sink3dContainer) return;
      const nw = sink3dContainer.clientWidth || 780;
      const nh = sink3dContainer.clientHeight || 330;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
  }

  function rebuild3DHeatsink() {
    if (!threeState.initialized) return;
    const geoKey = `${state.layout}|${state.thick.toFixed(1)}|${Math.round(state.height)}|${Math.round(state.density)}|${state.branchRatio.toFixed(2)}|${state.branchTipTaper.toFixed(2)}|${state.branchSpread.toFixed(2)}|${state.branchProb.toFixed(2)}|${state.branchWays}|${state.fractalDepth}`;
    if (threeState.lastGeoKey === geoKey) return;
    threeState.lastGeoKey = geoKey;

    const grp = threeState.sinkGroup;
    while (grp.children.length > 0) {
      const ch = grp.children[0];
      grp.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
    }
    threeState.finMeshes = [];
    threeState.clipMaterials = [];

    // 3Dスケール: 60mm -> 3.0 units (1mm = 0.05 units)
    const S = 0.05;
    const W3 = 60 * S;
    const L3 = 60 * S;
    const tB3 = 4 * S;
    const H3 = state.height * S;
    const tF3 = state.thick * S;
    const Nz = Math.round(state.density);

    // フィン高さが大きく成長した場合にカメラ距離と注視点を自動調整（現在の回転角は維持）
    if (threeState.controls && threeState.camera) {
      const targetY = H3 * 0.45;
      const desiredDist = Math.max(4.8, 3.6 + H3 * 1.25);
      const dir = threeState.camera.position.clone().sub(threeState.controls.target);
      if (dir.lengthSq() > 1e-4) {
        dir.normalize();
        threeState.controls.target.set(0, targetY, 0);
        threeState.camera.position.copy(threeState.controls.target).addScaledVector(dir, desiredDist);
      }
    }

    const activePlanes = (state.cutAxis !== 'off' && threeState.clipPlane) ? [threeState.clipPlane] : [];

    // 熱源チップ（中央下部）
    const chipGeo = new THREE.BoxGeometry(28 * S, 0.14, 28 * S);
    const chipMat = new THREE.MeshStandardMaterial({
      color: 0xef4444, emissive: 0x991b1b, emissiveIntensity: 0.55,
      side: THREE.DoubleSide, clippingPlanes: activePlanes
    });
    const chip = new THREE.Mesh(chipGeo, chipMat);
    chip.position.set(0, -tB3 - 0.07, 0);
    grp.add(chip);

    // ベースプレート（頂点カラーでFVM温度表示）
    const baseGeo = new THREE.BoxGeometry(L3, tB3, W3, 11, 1, 11);
    const bPos = baseGeo.attributes.position;
    baseGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(bPos.count * 3), 3));
    const baseMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.4, metalness: 0.35,
      side: THREE.DoubleSide, clippingPlanes: activePlanes
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.set(0, -tB3 / 2, 0);
    grp.add(baseMesh);
    threeState.baseMesh = baseMesh;

    const finMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.38, metalness: 0.35,
      side: THREE.DoubleSide, clippingPlanes: activePlanes
    });
    threeState.clipMaterials.push(chipMat, baseMat, finMat);

    if (state.layout === 'plate') {
      const pitchZ = W3 / Nz;
      for (let iz = 0; iz < Nz; iz++) {
        const zPos = -W3 / 2 + (iz + 0.5) * pitchZ;
        const fGeo = new THREE.BoxGeometry(L3, H3, tF3, 11, 4, 1);
        fGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(fGeo.attributes.position.count * 3), 3));
        const mesh = new THREE.Mesh(fGeo, finMat);
        mesh.position.set(0, H3 / 2, zPos);
        grp.add(mesh);
        threeState.finMeshes.push({ mesh, xNorm: null, zNorm: (iz + 0.5) / Nz, isPlate: true, H3 });
      }
    } else if (state.layout === 'tree_plate') {
      // 枝分かれ板状フィン（樹木曲線を気流X方向に押し出した平板Y字分岐フィン・段ごとに太さ変化）
      const nTreeZ = Math.max(2, Math.min(8, Math.round(Nz * 0.45)));
      const pitch = W3 / nTreeZ;
      const beta = state.branchRatio;
      const spreadFrac = state.branchSpread;
      const maxDepth = state.fractalDepth;

      function addPlateBranch(y0, z0, y1, z1, thick, zNorm) {
        const dy = y1 - y0, dz = z1 - z0;
        const len = Math.hypot(dy, dz);
        const angle = Math.atan2(dz, dy);
        const pGeo = new THREE.BoxGeometry(L3, len, Math.max(0.012, thick), 11, 3, 1);
        const pPos = pGeo.attributes.position;
        for (let i = 0; i < pPos.count; i++) {
          const yf = (pPos.getY(i) + len * 0.5) / Math.max(0.001, len);
          const taper = 1.0 - (1.0 - state.branchTipTaper) * yf;
          pPos.setZ(i, pPos.getZ(i) * taper);
        }
        pGeo.computeVertexNormals();
        pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pPos.count * 3), 3));
        const mesh = new THREE.Mesh(pGeo, finMat);
        mesh.position.set(0, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
        mesh.rotation.x = angle;
        grp.add(mesh);
        threeState.finMeshes.push({ mesh, xNorm: null, zNorm, isPlate: true, H3, isTiltedPlate: true, cy: (y0 + y1) * 0.5 });
      }

      function branchHash(seed) {
        const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
        return s - Math.floor(s);
      }

      function growPlateBranch(y0, z0, level, thick, dy, dzBase, zNorm, seed) {
        const y1 = y0 + dy, z1 = z0 + dzBase;
        addPlateBranch(y0, z0, y1, z1, thick, zNorm);
        if (level >= maxDepth - 1) return;
        const nextThick = thick * beta;
        const nextDy = dy * 0.84;
        const sp = Math.min(pitch * 0.52, H3 * spreadFrac * 0.65 * Math.pow(0.68, level));
        const ways = state.branchWays;
        const offsets = (ways === 2) ? [-1, 1] : (ways === 3 ? [-1, 0, 1] : [-1, -0.35, 0.35, 1]);
        offsets.forEach((s, idx) => {
          const childSeed = seed * 7 + level * 13 + idx + 1;
          if (branchHash(childSeed) <= state.branchProb) {
            growPlateBranch(y1, z1, level + 1, nextThick, nextDy, s * sp, zNorm, childSeed);
          }
        });
      }

      const baseDy = (H3 / maxDepth) * 1.18;
      for (let iz = 0; iz < nTreeZ; iz++) {
        const zPos = -W3 / 2 + (iz + 0.5) * pitch;
        growPlateBranch(0, zPos, 0, tF3, baseDy, 0, (iz + 0.5) / nTreeZ, iz + 1);
      }
    } else if (state.layout === 'tree_wire') {
      // 樹木曲線アルゴリズム（再帰的フラクタル分岐：段数・細り比・広がりをGA最適化可能）
      const nTreeAxis = Math.max(2, Math.min(6, Math.round(Nz * 0.36)));
      const pitch = W3 / nTreeAxis;
      const r0 = Math.max(0.018, tF3 * 0.58);
      const beta = state.branchRatio;
      const spreadFrac = state.branchSpread;
      const maxDepth = state.fractalDepth;

      function addSolidBranchSegment(pStart, pEnd, radBase, radTip, xNorm, zNorm) {
        const dir = new THREE.Vector3().subVectors(pEnd, pStart);
        const len = dir.length();
        if (len < 1e-4) return;
        // 中空Tubeではなく、両端の閉じた中実テーパー円柱（緻密体）で構築
        const bGeo = new THREE.CylinderGeometry(Math.max(0.006, radTip), Math.max(0.008, radBase), len, 10, 4, false);
        bGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(bGeo.attributes.position.count * 3), 3));
        const mesh = new THREE.Mesh(bGeo, finMat);
        mesh.position.copy(pStart).addScaledVector(dir, 0.5);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
        grp.add(mesh);
        threeState.finMeshes.push({
          mesh, xNorm, zNorm, isPlate: false, H3,
          yMin: Math.min(pStart.y, pEnd.y), yMax: Math.max(pStart.y, pEnd.y)
        });
      }

      function addCurvedSolidBranch(pStart, pCtrl, pEnd, radBase, radTip, xNorm, zNorm) {
        // 2次ベジェ曲線に沿って2区間の緻密体テーパー円柱＋節点球を接続
        const curve = new THREE.QuadraticBezierCurve3(pStart, pCtrl, pEnd);
        const pMid = curve.getPoint(0.5);
        const radMid = 0.5 * (radBase + radTip);
        addSolidBranchSegment(pStart, pMid, radBase, radMid, xNorm, zNorm);
        addSolidBranchSegment(pMid, pEnd, radMid, radTip, xNorm, zNorm);
        const jGeo = new THREE.SphereGeometry(Math.max(0.008, radTip * 1.02), 8, 6);
        jGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(jGeo.attributes.position.count * 3), 3));
        const jMesh = new THREE.Mesh(jGeo, finMat);
        jMesh.position.copy(pEnd);
        grp.add(jMesh);
        threeState.finMeshes.push({ mesh: jMesh, xNorm, zNorm, isPlate: false, H3, yMin: pEnd.y, yMax: pEnd.y });
      }

      function branchHash3D(seed) {
        const s = Math.sin(seed * 19.19 + 41.7) * 29431.73;
        return s - Math.floor(s);
      }

      function growBranch(pStart, level, rad, dy, dxBase, dzBase, xNorm, zNorm, seed) {
        const pEnd = new THREE.Vector3(pStart.x + dxBase, pStart.y + dy, pStart.z + dzBase);
        const pCtrl = new THREE.Vector3(pStart.x + dxBase * 0.35, pStart.y + dy * 0.62, pStart.z + dzBase * 0.35);
        const radTip = rad * state.branchTipTaper;
        if (level <= 1) {
          addCurvedSolidBranch(pStart, pCtrl, pEnd, rad, radTip, xNorm, zNorm);
        } else {
          // 細分化された上位枝は軽量1区間の中実テーパー円柱で60fps維持
          addSolidBranchSegment(pStart, pEnd, rad, radTip, xNorm, zNorm);
        }
        if (level >= maxDepth - 1) return;

        const nextRad = Math.max(0.006, rad * beta);
        const nextDy = dy * 0.84;
        const sp = Math.min(pitch * 0.55, H3 * spreadFrac * 0.65 * Math.pow(0.68, level));
        const ways = state.branchWays;
        const baseRot = level * (Math.PI / ways);
        for (let w = 0; w < ways; w++) {
          const childSeed = seed * 11 + level * 17 + w + 1;
          if (branchHash3D(childSeed) <= state.branchProb) {
            const ang = baseRot + (w / ways) * Math.PI * 2;
            growBranch(pEnd, level + 1, nextRad, nextDy, Math.cos(ang) * sp, Math.sin(ang) * sp, xNorm, zNorm, childSeed);
          }
        }
      }

      const baseDy = (H3 / maxDepth) * 1.18;
      for (let ix = 0; ix < nTreeAxis; ix++) {
        for (let iz = 0; iz < nTreeAxis; iz++) {
          const xPos = -L3 / 2 + (ix + 0.5) * pitch;
          const zPos = -W3 / 2 + (iz + 0.5) * pitch;
          const xn = (xPos + L3 / 2) / L3;
          const zn = (zPos + W3 / 2) / W3;
          growBranch(new THREE.Vector3(xPos, 0, zPos), 0, r0, baseDy, 0, 0, xn, zn, ix * 13 + iz + 1);
        }
      }
    } else {
      const isStag = (state.layout === 'pin_staggered');
      const Nx = Nz;
      const pitchZ = W3 / Nz;
      const pitchX = L3 / Nx;
      const pinGeoBase = new THREE.CylinderGeometry(tF3 * 0.5, tF3 * 0.5, H3, 10, 4);
      for (let ix = 0; ix < Nx; ix++) {
        for (let iz = 0; iz < Nz; iz++) {
          const offsetZ = (isStag && (ix % 2 === 1)) ? pitchZ * 0.45 : 0;
          const xPos = -L3 / 2 + (ix + 0.5) * pitchX;
          let zPos = -W3 / 2 + (iz + 0.5) * pitchZ + offsetZ;
          if (zPos > W3 / 2 - tF3 * 0.5) zPos -= W3;
          const pGeo = pinGeoBase.clone();
          pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pGeo.attributes.position.count * 3), 3));
          const mesh = new THREE.Mesh(pGeo, finMat);
          mesh.position.set(xPos, H3 / 2, zPos);
          grp.add(mesh);
          threeState.finMeshes.push({
            mesh,
            xNorm: (xPos + L3 / 2) / L3,
            zNorm: (zPos + W3 / 2) / W3,
            isPlate: false
          });
        }
      }
      pinGeoBase.dispose();
    }
  }

  function update3DScene(res) {
    if (!threeState.initialized) init3DScene();
    if (!threeState.initialized) return;

    rebuild3DHeatsink();

    const { NX, NZ, T_base, T_finTip, T_air } = res;
    const tMin = state.T_amb;
    const tMax = state.T_src;
    const S = 0.05;
    const L3 = 60 * S, W3 = 60 * S, H3 = state.height * S;

    // ベースプレートFVM温度マッピング
    if (threeState.baseMesh) {
      const pos = threeState.baseMesh.geometry.attributes.position;
      const col = threeState.baseMesh.geometry.attributes.color;
      for (let i = 0; i < pos.count; i++) {
        const u = Math.max(0, Math.min(0.999, (pos.getX(i) + L3 / 2) / L3));
        const v = Math.max(0, Math.min(0.999, (pos.getZ(i) + W3 / 2) / W3));
        const ix = Math.floor(u * NX);
        const iz = Math.floor(v * NZ);
        const rgb = getThermalRGB(T_base[ix * NZ + iz], tMin, tMax);
        col.setXYZ(i, rgb.r, rgb.g, rgb.b);
      }
      col.needsUpdate = true;
    }

    // フィンFVM温度マッピング (各ピン・各フラクタル枝のワールドY位置に基づく連続温度勾配)
    const _vTmp = new THREE.Vector3();
    for (const f of threeState.finMeshes) {
      const pos = f.mesh.geometry.attributes.position;
      const col = f.mesh.geometry.attributes.color;
      const iz = Math.min(NZ - 1, Math.max(0, Math.floor(f.zNorm * NZ)));
      for (let i = 0; i < pos.count; i++) {
        _vTmp.set(pos.getX(i), pos.getY(i), pos.getZ(i));
        if (state.layout === 'tree_wire' || f.isTiltedPlate) {
          _vTmp.applyQuaternion(f.mesh.quaternion).add(f.mesh.position);
        } else {
          _vTmp.y += f.mesh.position.y;
          _vTmp.x += f.mesh.position.x;
        }
        const yFrac = Math.max(0, Math.min(1, _vTmp.y / Math.max(0.01, H3)));
        const u = f.isPlate ? Math.max(0, Math.min(0.999, (_vTmp.x + L3 / 2) / L3)) : f.xNorm;
        const ix = Math.min(NX - 1, Math.max(0, Math.floor(u * NX)));
        const Tb = T_base[ix * NZ + iz];
        const Tt = T_finTip[ix * NZ + iz];
        const Tlocal = Tb * (1 - yFrac) + Tt * yFrac;
        const rgb = getThermalRGB(Tlocal, tMin, tMax);
        col.setXYZ(i, rgb.r, rgb.g, rgb.b);
      }
      col.needsUpdate = true;
    }

    // 3D気流パーティクル（左 -X から流入し、フィン間を抜けて右 +X へ排気されつつ昇温）
    if (threeState.airParticles) {
      const pos = threeState.airParticles.geometry.attributes.position;
      const col = threeState.airParticles.geometry.attributes.color;
      const n = pos.count;
      const speedAnim = Math.min(3.5, 0.35 + res.u_ch * 0.35);
      for (let i = 0; i < n; i++) {
        const u = ((i / n) + state.time * 0.28 * speedAnim) % 1;
        const x = -2.1 + u * 4.2;
        const z = (((i * 37) % 23) / 23 - 0.5) * W3 * 0.92;
        const y = 0.08 + (((i * 19) % 11) / 11) * H3 * 0.88;
        pos.setXYZ(i, x, y, z);

        const ix = Math.min(NX - 1, Math.max(0, Math.floor(((x + L3 / 2) / L3) * NX)));
        const Ta = (x < -L3 / 2) ? state.T_amb : T_air[ix];
        const rgb = getThermalRGB(Ta, tMin, tMax);
        col.setXYZ(i, rgb.r, rgb.g, rgb.b);
      }
      pos.needsUpdate = true;
      col.needsUpdate = true;
    }

    threeState.controls.update();
    updateCutSlice(res, L3, W3, H3, 4 * S);
    threeState.renderer.render(threeState.scene, threeState.camera);
  }

  function updateCutSlice(res, L3, W3, H3, tB3) {
    if (!threeState.clipPlane || !threeState.cutSliceMesh) return;
    const axis = state.cutAxis;
    const frac = state.cutPos / 100;
    const planes = (axis === 'off') ? [] : [threeState.clipPlane];
    for (const m of threeState.clipMaterials) {
      if (m.clippingPlanes.length !== planes.length) {
        m.clippingPlanes = planes;
        m.needsUpdate = true;
      }
    }

    const slice = threeState.cutSliceMesh;
    const outline = threeState.cutOutline;
    const capsGrp = threeState.cutCapsGroup;
    if (capsGrp) {
      while (capsGrp.children.length > 0) {
        const ch = capsGrp.children[0];
        capsGrp.remove(ch);
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material) ch.material.dispose();
      }
    }

    if (axis === 'off') {
      slice.visible = false;
      if (outline) outline.visible = false;
      return;
    }

    // 針状(pin)や3Dフラクタル(tree_wire)の場合は空間を塞ぐ半透明面を出さず、
    // ベースプレート断面と切断された各針・各枝の実体断面キャップ上にのみ温度分布を表示する
    const isSparse3D = (state.layout === 'pin_inline' || state.layout === 'pin_staggered' || state.layout === 'tree_wire');
    slice.visible = !isSparse3D;
    if (outline) outline.visible = true;

    const { NX, NZ, T_base, T_finTip, T_air } = res;
    const tMin = state.T_amb, tMax = state.T_src;
    const pos = slice.geometry.attributes.position;
    const col = slice.geometry.attributes.color;

    if (axis === 'z') {
      const zCut = (frac - 0.5) * W3;
      threeState.clipPlane.set(new THREE.Vector3(0, 0, -1), zCut);
      slice.rotation.set(0, 0, 0);
      slice.position.set(0, (H3 - tB3) * 0.5, zCut);
      slice.scale.set(L3 / 3.4, (H3 + tB3) / 3.4, 1);
      if (outline) {
        outline.rotation.set(0, 0, 0);
        outline.position.set(0, (H3 - tB3) * 0.5, zCut);
        outline.scale.set(L3 / 3.2, (H3 + tB3) / 3.2, 1);
      }
      const iz = Math.min(NZ - 1, Math.max(0, Math.floor(frac * NZ)));
      if (isSparse3D && capsGrp) {
        // ベースプレート切断面の温度分布キャップ
        const bCapGeo = new THREE.PlaneGeometry(L3, tB3, 11, 1);
        const bp = bCapGeo.attributes.position;
        const bc = new Float32Array(bp.count * 3);
        for (let i = 0; i < bp.count; i++) {
          const u = Math.max(0, Math.min(0.999, (bp.getX(i) + L3 / 2) / L3));
          const ix = Math.floor(u * NX);
          const rgb = getThermalRGB(T_base[ix * NZ + iz], tMin, tMax);
          bc[i * 3] = rgb.r; bc[i * 3 + 1] = rgb.g; bc[i * 3 + 2] = rgb.b;
        }
        bCapGeo.setAttribute('color', new THREE.BufferAttribute(bc, 3));
        const bCap = new THREE.Mesh(bCapGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        bCap.position.set(0, -tB3 / 2, zCut + 0.002);
        capsGrp.add(bCap);
      } else {
        for (let i = 0; i < pos.count; i++) {
          const u = Math.max(0, Math.min(0.999, (pos.getX(i) + 1.7) / 3.4));
          const v = Math.max(0, Math.min(1, (pos.getY(i) + 1.7) / 3.4));
          const ix = Math.floor(u * NX);
          const Tb = T_base[ix * NZ + iz], Tt = T_finTip[ix * NZ + iz];
          const Tloc = (v < 0.15) ? Tb : (Tb * (1 - v) + Tt * v * 0.65 + T_air[ix] * v * 0.35);
          const rgb = getThermalRGB(Tloc, tMin, tMax);
          col.setXYZ(i, rgb.r, rgb.g, rgb.b);
        }
      }
    } else if (axis === 'x') {
      const xCut = (frac - 0.5) * L3;
      threeState.clipPlane.set(new THREE.Vector3(-1, 0, 0), xCut);
      slice.rotation.set(0, Math.PI / 2, 0);
      slice.position.set(xCut, (H3 - tB3) * 0.5, 0);
      slice.scale.set(W3 / 3.4, (H3 + tB3) / 3.4, 1);
      if (outline) {
        outline.rotation.set(0, Math.PI / 2, 0);
        outline.position.set(xCut, (H3 - tB3) * 0.5, 0);
        outline.scale.set(W3 / 3.2, (H3 + tB3) / 3.2, 1);
      }
      const ix = Math.min(NX - 1, Math.max(0, Math.floor(frac * NX)));
      if (isSparse3D && capsGrp) {
        const bCapGeo = new THREE.PlaneGeometry(W3, tB3, 11, 1);
        const bp = bCapGeo.attributes.position;
        const bc = new Float32Array(bp.count * 3);
        for (let i = 0; i < bp.count; i++) {
          const u = Math.max(0, Math.min(0.999, (bp.getX(i) + W3 / 2) / W3));
          const iz = Math.floor(u * NZ);
          const rgb = getThermalRGB(T_base[ix * NZ + iz], tMin, tMax);
          bc[i * 3] = rgb.r; bc[i * 3 + 1] = rgb.g; bc[i * 3 + 2] = rgb.b;
        }
        bCapGeo.setAttribute('color', new THREE.BufferAttribute(bc, 3));
        const bCap = new THREE.Mesh(bCapGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        bCap.rotation.y = Math.PI / 2;
        bCap.position.set(xCut + 0.002, -tB3 / 2, 0);
        capsGrp.add(bCap);
      } else {
        for (let i = 0; i < pos.count; i++) {
          const u = Math.max(0, Math.min(0.999, (pos.getX(i) + 1.7) / 3.4));
          const v = Math.max(0, Math.min(1, (pos.getY(i) + 1.7) / 3.4));
          const iz = Math.floor(u * NZ);
          const Tb = T_base[ix * NZ + iz], Tt = T_finTip[ix * NZ + iz];
          const Tloc = (v < 0.15) ? Tb : (Tb * (1 - v) + Tt * v * 0.65 + T_air[ix] * v * 0.35);
          const rgb = getThermalRGB(Tloc, tMin, tMax);
          col.setXYZ(i, rgb.r, rgb.g, rgb.b);
        }
      }
    } else {
      const yCut = -tB3 + frac * (H3 + tB3);
      threeState.clipPlane.set(new THREE.Vector3(0, -1, 0), yCut);
      slice.rotation.set(-Math.PI / 2, 0, 0);
      slice.position.set(0, yCut, 0);
      slice.scale.set(L3 / 3.4, W3 / 3.4, 1);
      if (outline) {
        outline.rotation.set(-Math.PI / 2, 0, 0);
        outline.position.set(0, yCut, 0);
        outline.scale.set(L3 / 3.2, W3 / 3.2, 1);
      }
      const yFinFrac = Math.max(0, Math.min(1, yCut / Math.max(0.01, H3)));
      if (isSparse3D && capsGrp) {
        if (yCut <= 0) {
          // ベースプレート水平断面
          const bCapGeo = new THREE.PlaneGeometry(L3, W3, 11, 11);
          const bp = bCapGeo.attributes.position;
          const bc = new Float32Array(bp.count * 3);
          for (let i = 0; i < bp.count; i++) {
            const u = Math.max(0, Math.min(0.999, (bp.getX(i) + L3 / 2) / L3));
            const v = Math.max(0, Math.min(0.999, (bp.getY(i) + W3 / 2) / W3));
            const ix = Math.floor(u * NX), iz = Math.floor(v * NZ);
            const rgb = getThermalRGB(T_base[ix * NZ + iz], tMin, tMax);
            bc[i * 3] = rgb.r; bc[i * 3 + 1] = rgb.g; bc[i * 3 + 2] = rgb.b;
          }
          bCapGeo.setAttribute('color', new THREE.BufferAttribute(bc, 3));
          const bCap = new THREE.Mesh(bCapGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
          bCap.rotation.x = -Math.PI / 2;
          bCap.position.set(0, yCut + 0.002, 0);
          capsGrp.add(bCap);
        } else {
          // 各針・各フラクタル枝の切断面円形キャップ（その針・枝固有の温度で着色）
          const diskR = Math.max(0.014, state.thick * 0.025);
          for (const f of threeState.finMeshes) {
            const yMinF = (f.yMin !== undefined) ? f.yMin : 0;
            const yMaxF = (f.yMax !== undefined) ? f.yMax : H3;
            if (yCut < yMinF || yCut > yMaxF) continue;
            const tSeg = (yMaxF > yMinF + 1e-4) ? ((yCut - yMinF) / (yMaxF - yMinF)) : 0.5;
            const px = f.mesh.position.x;
            const pz = f.mesh.position.z;
            const ix = Math.min(NX - 1, Math.max(0, Math.floor(f.xNorm * NX)));
            const iz = Math.min(NZ - 1, Math.max(0, Math.floor(f.zNorm * NZ)));
            const Tloc = T_base[ix * NZ + iz] * (1 - yFinFrac) + T_finTip[ix * NZ + iz] * yFinFrac;
            const rgb = getThermalRGB(Tloc, tMin, tMax);
            const dGeo = new THREE.CircleGeometry(diskR * (1 - 0.15 * tSeg), 10);
            const dMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(rgb.r, rgb.g, rgb.b), side: THREE.DoubleSide });
            const disk = new THREE.Mesh(dGeo, dMat);
            disk.rotation.x = -Math.PI / 2;
            disk.position.set(px, yCut + 0.002, pz);
            capsGrp.add(disk);
          }
        }
      } else {
        for (let i = 0; i < pos.count; i++) {
          const u = Math.max(0, Math.min(0.999, (pos.getX(i) + 1.7) / 3.4));
          const v = Math.max(0, Math.min(0.999, (pos.getY(i) + 1.7) / 3.4));
          const ix = Math.floor(u * NX), iz = Math.floor(v * NZ);
          const Tb = T_base[ix * NZ + iz], Tt = T_finTip[ix * NZ + iz];
          const Tloc = Tb * (1 - yFinFrac) + Tt * yFinFrac;
          const rgb = getThermalRGB(Tloc, tMin, tMax);
          col.setXYZ(i, rgb.r, rgb.g, rgb.b);
        }
      }
    }
    col.needsUpdate = true;
  }

  // --- FVM軸方向温度プロファイル ＋ 横方向気流CFD流速場・抗力係数描画 ---
  function drawFVMProfile(res) {
    const W = fvmProfileCanvas.width;
    const H = fvmProfileCanvas.height;
    pCtx.clearRect(0, 0, W, H);
    pCtx.fillStyle = '#faf8f3';
    pCtx.fillRect(0, 0, W, H);

    // 左半分: 軸方向FVM温度分布
    const gx0 = 52, gxW = 390, gy0 = 24, gyH = H - 44;
    pCtx.fillStyle = '#ffffff';
    pCtx.fillRect(gx0, gy0, gxW, gyH);
    pCtx.strokeStyle = '#cbd5e1';
    pCtx.strokeRect(gx0, gy0, gxW, gyH);

    pCtx.fillStyle = '#2d3138';
    pCtx.font = 'bold 11px "Zen Maru Gothic", sans-serif';
    pCtx.fillText('FVM軸方向 温度分布 (基板・先端・空気流)', gx0 + 4, 15);

    const tMin = state.T_amb - 2;
    const tMax = state.T_src + 4;
    const tToY = (t) => gy0 + gyH - ((t - tMin) / Math.max(5, tMax - tMin)) * gyH;

    pCtx.save();
    pCtx.beginPath();
    pCtx.rect(gx0 + 1, gy0 + 1, gxW - 2, gyH - 2);
    pCtx.clip();

    const midZ = Math.floor(res.NZ / 2);
    const drawLine = (getter, color, dash = []) => {
      pCtx.beginPath();
      for (let ix = 0; ix < res.NX; ix++) {
        const x = gx0 + (ix / (res.NX - 1)) * gxW;
        const y = tToY(getter(ix));
        if (ix === 0) pCtx.moveTo(x, y); else pCtx.lineTo(x, y);
      }
      pCtx.strokeStyle = color;
      pCtx.lineWidth = 2.0;
      pCtx.setLineDash(dash);
      pCtx.stroke();
      pCtx.setLineDash([]);
    };

    drawLine(ix => res.T_base[ix * res.NZ + midZ], '#dc2626');
    drawLine(ix => res.T_finTip[ix * res.NZ + midZ], '#ea580c', [5, 3]);
    drawLine(ix => res.T_air[ix], '#0284c7');
    pCtx.restore();

    pCtx.font = 'bold 9.5px sans-serif';
    pCtx.fillStyle = '#dc2626'; pCtx.fillText('― 基板', gx0 + gxW - 145, gy0 + 13);
    pCtx.fillStyle = '#ea580c'; pCtx.fillText('-- 先端', gx0 + gxW - 98, gy0 + 13);
    pCtx.fillStyle = '#0284c7'; pCtx.fillText('― 空気', gx0 + gxW - 48, gy0 + 13);

    pCtx.fillStyle = '#5c6470';
    pCtx.font = '10px sans-serif';
    pCtx.fillText(`${Math.round(state.T_src)}℃`, 14, tToY(state.T_src) + 3);
    pCtx.fillText(`${Math.round(state.T_amb)}℃`, 14, tToY(state.T_amb) + 3);
    pCtx.fillText('流入 x=0', gx0, gy0 + gyH + 14);
    pCtx.fillText('排気 x=60mm', gx0 + gxW - 66, gy0 + gyH + 14);

    // 右半分: 横方向(x-z平面) 気流CFD流速場・伴流・抗力係数 C_D
    const fx0 = 470, fxW = W - fx0 - 16, fy0 = 24, fyH = gyH;
    pCtx.fillStyle = '#ffffff';
    pCtx.fillRect(fx0, fy0, fxW, fyH);
    pCtx.strokeStyle = '#cbd5e1';
    pCtx.strokeRect(fx0, fy0, fxW, fyH);

    pCtx.fillStyle = '#075985';
    pCtx.font = 'bold 11px "Zen Maru Gothic", sans-serif';
    pCtx.fillText(`横方向気流CFD (x-z断面)  C_D = ${res.C_D.toFixed(2)}  /  F_D = ${res.F_drag.toFixed(3)} N`, fx0 + 4, 15);

    pCtx.save();
    pCtx.beginPath();
    pCtx.rect(fx0 + 1, fy0 + 1, fxW - 2, fyH - 2);
    pCtx.clip();

    // 流路流速場シェーディング (流入青 -> 流路加速シアン -> 後流減速薄グレー)
    const flowGrad = pCtx.createLinearGradient(fx0, 0, fx0 + fxW, 0);
    flowGrad.addColorStop(0, 'rgba(56, 189, 248, 0.20)');
    flowGrad.addColorStop(0.5, 'rgba(14, 165, 233, 0.34)');
    flowGrad.addColorStop(1, 'rgba(148, 163, 184, 0.25)');
    pCtx.fillStyle = flowGrad;
    pCtx.fillRect(fx0, fy0, fxW, fyH);

    const Nz = Math.round(state.density);
    const padX = fxW * 0.16;
    const coreW = fxW - padX * 2;
    const S_scale = coreW / 60;
    const tPx = Math.max(2, state.thick * S_scale);

    // 流線矢印（横方向 +X）
    const numStreams = Math.min(12, Nz + 1);
    for (let s = 0; s < numStreams; s++) {
      const sy = fy0 + ((s + 0.5) / numStreams) * fyH;
      pCtx.strokeStyle = 'rgba(2, 132, 199, 0.55)';
      pCtx.lineWidth = 1.1;
      pCtx.beginPath();
      pCtx.moveTo(fx0 + 6, sy);
      for (let k = 1; k <= 12; k++) {
        const sx = fx0 + 6 + (k / 12) * (fxW - 14);
        const wave = (state.layout === 'pin_staggered') ? Math.sin(k * 1.3 + s) * 2.5 : 0;
        pCtx.lineTo(sx, sy + wave);
      }
      pCtx.stroke();
    }

    // フィン/ピン断面と後流(Wake)描画
    if (state.layout === 'plate' || state.layout === 'tree_plate') {
      const countZ = (state.layout === 'tree_plate') ? Math.max(2, Math.min(8, Math.round(Nz * 0.45))) : Nz;
      const pitchY = fyH / countZ;
      for (let iz = 0; iz < countZ; iz++) {
        const y = fy0 + (iz + 0.5) * pitchY - tPx / 2;
        pCtx.fillStyle = (state.layout === 'tree_plate') ? '#1e40af' : '#475569';
        pCtx.fillRect(fx0 + padX, y, coreW, tPx);
        if (state.layout === 'tree_plate') {
          pCtx.fillStyle = 'rgba(59, 130, 246, 0.35)';
          pCtx.fillRect(fx0 + padX, y - pitchY * 0.22, coreW, pitchY * 0.44 + tPx);
        }
      }
    } else if (state.layout === 'tree_wire') {
      const nTreeAxis = Math.max(2, Math.min(6, Math.round(Nz * 0.36)));
      const pitchY = fyH / nTreeAxis;
      const pitchX = coreW / nTreeAxis;
      for (let ix = 0; ix < nTreeAxis; ix++) {
        for (let iz = 0; iz < nTreeAxis; iz++) {
          const cx = fx0 + padX + (ix + 0.5) * pitchX;
          const cy = fy0 + (iz + 0.5) * pitchY;
          pCtx.strokeStyle = '#334155';
          pCtx.lineWidth = Math.max(1.5, tPx * 0.45);
          pCtx.beginPath();
          pCtx.moveTo(cx, cy - pitchY * 0.25);
          pCtx.lineTo(cx, cy + pitchY * 0.25);
          pCtx.moveTo(cx - pitchX * 0.22, cy - pitchY * 0.25);
          pCtx.lineTo(cx + pitchX * 0.22, cy - pitchY * 0.25);
          pCtx.moveTo(cx - pitchX * 0.22, cy + pitchY * 0.25);
          pCtx.lineTo(cx + pitchX * 0.22, cy + pitchY * 0.25);
          pCtx.stroke();
          pCtx.fillStyle = '#1e293b';
          pCtx.beginPath();
          pCtx.arc(cx, cy, Math.max(2.2, tPx * 0.55), 0, Math.PI * 2);
          pCtx.fill();
        }
      }
    } else {
      const isStag = (state.layout === 'pin_staggered');
      const pitchY = fyH / Nz;
      const pitchX = coreW / Nz;
      for (let ix = 0; ix < Nz; ix++) {
        for (let iz = 0; iz < Nz; iz++) {
          const cx = fx0 + padX + (ix + 0.5) * pitchX;
          let cy = fy0 + (iz + 0.5) * pitchY + ((isStag && ix % 2 === 1) ? pitchY * 0.45 : 0);
          if (cy > fy0 + fyH - 2) cy -= fyH;
          // ピン背後の伴流ウェイク
          pCtx.fillStyle = 'rgba(100, 116, 139, 0.25)';
          pCtx.beginPath();
          pCtx.moveTo(cx, cy - tPx * 0.45);
          pCtx.lineTo(cx + pitchX * 0.8, cy);
          pCtx.lineTo(cx, cy + tPx * 0.45);
          pCtx.closePath();
          pCtx.fill();

          pCtx.fillStyle = '#334155';
          pCtx.beginPath();
          pCtx.arc(cx, cy, Math.max(1.8, tPx * 0.5), 0, Math.PI * 2);
          pCtx.fill();
        }
      }
    }
    pCtx.restore();

    pCtx.fillStyle = '#5c6470';
    pCtx.font = '10px sans-serif';
    pCtx.fillText(`流入 U∞=${res.U_inf.toFixed(1)}m/s →`, fx0, fy0 + fyH + 14);
    pCtx.fillText(`→ 排気 (u_ch=${res.u_ch.toFixed(2)}m/s)`, fx0 + fxW - 125, fy0 + fyH + 14);
  }

  // --- GA進化曲線描画 ---
  function drawGAChart() {
    const W = gaCanvas.width;
    const H = gaCanvas.height;
    gCtx.clearRect(0, 0, W, H);
    gCtx.fillStyle = '#faf8f3';
    gCtx.fillRect(0, 0, W, H);

    const padL = 58, padR = 24, padT = 24, padB = 34;
    const pw = W - padL - padR, ph = H - padT - padB;
    gCtx.fillStyle = '#ffffff';
    gCtx.fillRect(padL, padT, pw, ph);
    gCtx.strokeStyle = '#cbd5e1';
    gCtx.strokeRect(padL, padT, pw, ph);

    if (state.gaHistory.length === 0) {
      gCtx.fillStyle = '#64748b';
      gCtx.font = '12px "Zen Maru Gothic", sans-serif';
      gCtx.fillText('「GA最適化を実行」を押すと、世代ごとの最良放熱量 Q [W] の進化曲線が表示されます', padL + 110, padT + ph / 2);
      return;
    }

    const qVals = state.gaHistory.map(h => h.bestQ);
    const qMin = Math.min(...qVals) * 0.92;
    const qMax = Math.max(...qVals) * 1.05;

    gCtx.save();
    gCtx.beginPath();
    gCtx.rect(padL + 1, padT + 1, pw - 2, ph - 2);
    gCtx.clip();

    gCtx.beginPath();
    state.gaHistory.forEach((h, i) => {
      const x = padL + ((h.gen - 1) / 39) * pw;
      const y = padT + ph - ((h.bestQ - qMin) / Math.max(1, qMax - qMin)) * ph;
      if (i === 0) gCtx.moveTo(x, y); else gCtx.lineTo(x, y);
    });
    gCtx.strokeStyle = '#16a34a';
    gCtx.lineWidth = 2.5;
    gCtx.stroke();
    gCtx.restore();

    gCtx.fillStyle = '#166534';
    gCtx.font = 'bold 11px sans-serif';
    gCtx.fillText(`最良放熱量 Q_total 推移 (${qMin.toFixed(1)}W 〜 ${qMax.toFixed(1)}W)`, padL + 8, 16);
    gCtx.fillStyle = '#5c6470';
    gCtx.font = '10px sans-serif';
    gCtx.fillText('第1世代', padL, H - 10);
    gCtx.fillText('第40世代', padL + pw - 44, H - 10);
  }

  function updateAllUI(preRes) {
    const res = preRes || solveFVM(state);
    fvmBadge.textContent = `R_th = ${res.R_th.toFixed(2)} K/W`;
    scaleMin.textContent = `${Math.round(state.T_amb)}℃`;
    scaleMax.textContent = `${Math.round(state.T_src)}℃`;

    kpiQ.textContent = `${res.Q_total.toFixed(1)} W`;
    kpiEff.textContent = `フィン効率 η_f：${Math.round(res.eta_fin * 100)} %`;
    kpiRth.textContent = `${res.R_th.toFixed(2)} K/W`;
    kpiHconv.textContent = `対流熱伝達率 h：${Math.round(res.h_conv)} W/(m²·K)`;
    kpiDp.textContent = `${res.dP.toFixed(1)} Pa / C_D=${res.C_D.toFixed(2)}`;
    kpiUch.textContent = `抗力 F_D：${res.F_drag.toFixed(3)} N / 風速：${res.u_ch.toFixed(2)} m/s`;
    kpiArea.textContent = `${(res.totalArea * 1e4).toFixed(1)} cm²`;
    kpiMass.textContent = `質量：${Math.round(res.totalMass)} g`;
    updateFractalSummary();

    drawFVMProfile(res);
    update3DScene(res);
  }

  // --- イベント設定 ---
  document.querySelectorAll('.layout-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.layout-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.layout = btn.dataset.layout;
      if (fractalControls) fractalControls.style.display = (state.layout === 'tree_plate' || state.layout === 'tree_wire') ? 'block' : 'none';
      valDensity.textContent = formatDensityLabel(state.density);
      updateAllUI();
    });
  });

  matSelect.addEventListener('change', () => { state.mat = matSelect.value; updateAllUI(); });
  convSelect.addEventListener('change', () => { state.conv = convSelect.value; updateAllUI(); });
  gaGoalSelect.addEventListener('change', () => { state.gaGoal = gaGoalSelect.value; });

  if (cutAxisSelect && cutPosSlider) {
    cutAxisSelect.addEventListener('change', () => {
      state.cutAxis = cutAxisSelect.value;
      cutPosSlider.disabled = (state.cutAxis === 'off');
      updateAllUI();
    });
    cutPosSlider.addEventListener('input', () => {
      state.cutPos = parseFloat(cutPosSlider.value);
      if (cutPosVal) cutPosVal.textContent = `${Math.round(state.cutPos)}%`;
      updateAllUI();
    });
  }

  function bindSlider(el, valEl, key, fmt) {
    el.addEventListener('input', () => {
      state[key] = parseFloat(el.value);
      valEl.textContent = fmt(state[key]);
      updateAllUI();
    });
  }
  bindSlider(sliderTsrc, valTsrc, 'T_src', v => `${Math.round(v)} ℃`);
  bindSlider(sliderTamb, valTamb, 'T_amb', v => `${Math.round(v)} ℃`);
  bindSlider(sliderVel, valVel, 'vel', v => `${v.toFixed(1)} m/s`);
  bindSlider(sliderThick, valThick, 'thick', v => `${v.toFixed(1)} mm`);
  bindSlider(sliderHeight, valHeight, 'height', v => `${Math.round(v)} mm`);
  bindSlider(sliderDensity, valDensity, 'density', v => formatDensityLabel(v));
  if (sliderBeta) bindSlider(sliderBeta, valBeta, 'branchRatio', v => v.toFixed(2));
  if (sliderTipTaper) bindSlider(sliderTipTaper, valTipTaper, 'branchTipTaper', v => v.toFixed(2));
  if (sliderSpread) bindSlider(sliderSpread, valSpread, 'branchSpread', v => v.toFixed(2));
  if (sliderBranchProb) bindSlider(sliderBranchProb, valBranchProb, 'branchProb', v => `${Math.round(v * 100)} %`);
  if (sliderBranchWays) bindSlider(sliderBranchWays, valBranchWays, 'branchWays', v => `${Math.round(v)} 分岐`);
  if (sliderDepth) bindSlider(sliderDepth, valDepth, 'fractalDepth', v => `${Math.round(v)} 段`);

  btnRunGA.addEventListener('click', runGA);
  btnStartGA2.addEventListener('click', runGA);

  btnReset.addEventListener('click', () => {
    state.layout = 'plate'; state.mat = 'al'; state.conv = 'forced';
    state.T_src = 85; state.T_amb = 25; state.vel = 2.5;
    state.thick = 1.6; state.height = 28; state.density = 11;
    state.gaHistory = [];
    document.querySelectorAll('.layout-btn').forEach(b => b.classList.toggle('active', b.dataset.layout === 'plate'));
    matSelect.value = 'al'; convSelect.value = 'forced';
    sliderTsrc.value = 85; valTsrc.textContent = '85 ℃';
    sliderTamb.value = 25; valTamb.textContent = '25 ℃';
    sliderVel.value = 2.5; valVel.textContent = '2.5 m/s';
    sliderThick.value = 1.6; valThick.textContent = '1.6 mm';
    sliderHeight.value = 28; valHeight.textContent = '28 mm';
    sliderDensity.value = 11; valDensity.textContent = '11 列';
    gaStatusBadge.textContent = '待機中（手動設定可）';
    drawGAChart();
    updateAllUI();
  });

  btnTheory.addEventListener('click', () => theoryModal.classList.add('open'));
  btnCloseTheory.addEventListener('click', () => theoryModal.classList.remove('open'));
  theoryModal.addEventListener('click', (e) => { if (e.target === theoryModal) theoryModal.classList.remove('open'); });

  let lastTs = performance.now();
  let cachedRes = solveFVM(state);
  function animate(now) {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    state.time += dt;
    if (!state.gaRunning) {
      cachedRes = solveFVM(state);
      update3DScene(cachedRes);
    }
    requestAnimationFrame(animate);
  }

  drawGAChart();
  updateAllUI(cachedRes);
  requestAnimationFrame(animate);
})();
