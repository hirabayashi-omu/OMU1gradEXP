(() => {
  'use strict';

  const bedCanvas = document.getElementById('bedCanvas');
  const bCtx = bedCanvas.getContext('2d');
  const chartCanvas = document.getElementById('chartCanvas');
  const cCtx = chartCanvas.getContext('2d');

  const btnPlayPause = document.getElementById('btnPlayPause');
  const btnReset = document.getElementById('btnReset');
  const btnTheory = document.getElementById('btnTheory');
  const btnCloseTheory = document.getElementById('btnCloseTheory');
  const theoryModal = document.getElementById('theoryModal');
  const chkShowCfd = document.getElementById('chkShowCfd');

  const sliderU0 = document.getElementById('sliderU0');
  const sliderDp = document.getElementById('sliderDp');
  const sliderRhop = document.getElementById('sliderRhop');
  const sliderTin = document.getElementById('sliderTin');
  const sliderNp = document.getElementById('sliderNp');

  const valU0 = document.getElementById('valU0');
  const valDp = document.getElementById('valDp');
  const valRhop = document.getElementById('valRhop');
  const valTin = document.getElementById('valTin');
  const valNp = document.getElementById('valNp');

  const regimeBadge = document.getElementById('regimeBadge');
  const umfBadge = document.getElementById('umfBadge');
  const kpiUratio = document.getElementById('kpiUratio');
  const kpiBedH = document.getElementById('kpiBedH');
  const kpiDeltaP = document.getElementById('kpiDeltaP');
  const kpiVoid = document.getElementById('kpiVoid');
  const kpiMetricLabel = document.getElementById('kpiMetricLabel');
  const kpiMetricVal = document.getElementById('kpiMetricVal');
  const kpiMetricSub = document.getElementById('kpiMetricSub');
  const kpiDryVal = document.getElementById('kpiDryVal');
  const kpiDrySub = document.getElementById('kpiDrySub');

  // 流動層ジオメトリ & CFD格子（深い充填層で気泡の生成・上昇・合体を再現）
  const W_BED = 0.24;  // m
  const H_BED = 0.48;  // m
  const NX = 20;
  const NY = 38;
  const DX = W_BED / NX;
  const DY = H_BED / NY;
  const GRAV = 9.81;

  const state = {
    mode: 'mixing', // 'mixing' | 'drying'
    playing: true,
    showCfd: true,
    U0: 0.78,       // m/s
    dp_mm: 1.4,     // mm
    rhop: 1500,     // kg/m3
    T_in: 65,       // ℃
    Np: 6000,
    time: 0,
    history: []     // { t, mix, moist, dP }
  };

  // 粒子配列 (DEM)
  let px, py, vx, vy, fx, fy, species, pTemp, pMoist;
  let epsG = new Float32Array(NX * NY);
  let pGas = new Float32Array(NX * NY);
  let kPerm = new Float32Array(NX * NY);
  let ugX = new Float32Array(NX * NY);
  let ugY = new Float32Array(NX * NY);
  let tGas = new Float32Array(NY);
  let bubbles = []; // 独立上昇気泡（Davidson二相流理論：過剰ガス U0 - U_mf が気泡を形成）

  function getVisRadius() {
    return 0.0014 * Math.pow(state.dp_mm / 1.4, 0.35);
  }

  // 最小流動化速度 U_mf (Ergun方程式)
  function computeUmf(dp_m, rhop) {
    const rho_g = 1.10;
    const mu_g = 1.95e-5;
    const eps_mf = 0.42;
    const phi_s = 0.95;
    const Ar = (rho_g * (rhop - rho_g) * GRAV * Math.pow(dp_m, 3)) / (mu_g * mu_g);
    const A = 1.75 / (Math.pow(eps_mf, 3) * phi_s);
    const B = (150 * (1 - eps_mf)) / (Math.pow(eps_mf, 3) * phi_s * phi_s);
    const Re_mf = (-B + Math.sqrt(B * B + 4 * A * Ar)) / (2 * A);
    return Math.max(0.05, (Re_mf * mu_g) / (rho_g * dp_m));
  }

  // 初期充填層の生成（下半分: 青, 上半分: 黄）
  function initParticles() {
    const N = state.Np;
    px = new Float32Array(N);
    py = new Float32Array(N);
    vx = new Float32Array(N);
    vy = new Float32Array(N);
    fx = new Float32Array(N);
    fy = new Float32Array(N);
    species = new Uint8Array(N); // 0=青(下層), 1=黄(上層)
    pTemp = new Float32Array(N);
    pMoist = new Float32Array(N);

    const r = getVisRadius();
    const spacing = r * 2.08;
    const cols = Math.max(10, Math.floor((W_BED - 2 * r) / spacing));
    const startX = (W_BED - (cols - 1) * spacing) * 0.5;

    for (let i = 0; i < N; i++) {
      const row = Math.floor(i / cols);
      const col = i % cols;
      const jitter = (row % 2 === 1) ? spacing * 0.45 : 0;
      px[i] = Math.min(W_BED - r * 1.1, Math.max(r * 1.1, startX + col * spacing + jitter + (Math.random() - 0.5) * r * 0.25));
      py[i] = r * 1.1 + row * (spacing * 0.90);
      vx[i] = 0;
      vy[i] = 0;
      species[i] = Math.min(3, Math.floor((i / N) * 4)); // 4層トレーサー（気泡上昇と混合渦を鮮明に可視化）
      pTemp[i] = 25.0;
      pMoist[i] = 25.0; // 初期含水率 25%
    }
    state.time = 0;
    state.history = [];
    epsG.fill(1.0);
    tGas.fill(state.T_in);
    bubbles = [];
  }

  // Euler CFD 格子更新（空隙率 ε_g、気泡チャネル、Gidaspow抗力場）
  function updateCFDField(dt) {
    const N = state.Np;
    const r = getVisRadius();
    const cellArea = DX * DY;
    const pArea = Math.PI * r * r;

    // 1. 粒子体積のセル配分 → 局所空隙率 ε_g
    epsG.fill(1.0);
    for (let i = 0; i < N; i++) {
      const cx = Math.min(NX - 1, Math.max(0, Math.floor(px[i] / DX)));
      const cy = Math.min(NY - 1, Math.max(0, Math.floor(py[i] / DY)));
      epsG[cy * NX + cx] -= pArea / cellArea;
    }
    for (let k = 0; k < NX * NY; k++) {
      epsG[k] = Math.max(0.38, Math.min(1.0, epsG[k]));
    }

    // 2. 2D Darcy-Ergun 圧力ポアソン方程式 + Davidson 局所気泡モデル（プラグフロー/スラッギングを防止し、2次元的な流線と局所気泡を形成）
    const U0 = state.U0;
    const Umf = computeUmf(state.dp_mm * 1e-3, state.rhop);
    const uExcess = Math.max(0, U0 - Umf);

    // 気泡の生成（底部多孔分散板の複数ノズル位置から局所的に核生成；全幅を塞ぐスラッグ化を防止）
    if (uExcess > 0.02) {
      const spawnRate = Math.min(9.0, 2.8 + uExcess * 4.0);
      if (bubbles.length < 6 && Math.random() < spawnRate * dt) {
        const rb = 0.012 + Math.min(0.014, uExcess * 0.010) * (0.8 + Math.random() * 0.4);
        // 既存気泡と横方向に重なりにくい位置を選ぶ
        let bestX = rb * 1.5 + Math.random() * (W_BED - rb * 3.0);
        for (let tryN = 0; tryN < 4; tryN++) {
          const candX = rb * 1.5 + Math.random() * (W_BED - rb * 3.0);
          let tooClose = false;
          for (let b = 0; b < bubbles.length; b++) {
            if (bubbles[b].y < 0.10 && Math.abs(bubbles[b].x - candX) < rb * 2.4) { tooClose = true; break; }
          }
          if (!tooClose) { bestX = candX; break; }
        }
        bubbles.push({
          x: bestX,
          y: rb * 0.9,
          r: rb,
          vy: 0.71 * Math.sqrt(GRAV * (2 * rb)) * (0.9 + uExcess * 0.3)
        });
      }
    }

    // 気泡の上昇・成長・層表面での破裂
    let bedTopY = 0.22;
    for (let j = NY - 1; j >= 0; j--) {
      let rowSolid = 0;
      for (let i = 0; i < NX; i++) rowSolid += (1.0 - epsG[j * NX + i]);
      if (rowSolid / NX > 0.20) { bedTopY = (j + 1) * DY; break; }
    }
    for (let b = bubbles.length - 1; b >= 0; b--) {
      const bub = bubbles[b];
      bub.y += bub.vy * dt;
      bub.r = Math.min(0.026, bub.r + uExcess * 0.004 * dt);
      if (bub.y > bedTopY || uExcess <= 0.01) {
        bubbles.splice(b, 1);
      }
    }

    // 2D 透水係数場 kPerm（空隙・気泡内は高透水性、濃厚乳化相は低透水性 → ガスが気泡へ集中し2D流線を描く）
    for (let j = 0; j < NY; j++) {
      const cy = (j + 0.5) * DY;
      for (let i = 0; i < NX; i++) {
        const cx = (i + 0.5) * DX;
        const idx = j * NX + i;
        const eg = epsG[idx];
        let k = Math.pow(eg, 3) / Math.max(0.02, Math.pow(1.0 - eg, 2));
        for (let b = 0; b < bubbles.length; b++) {
          const bub = bubbles[b];
          const d = Math.hypot(cx - bub.x, cy - bub.y);
          if (d < bub.r * 1.4) {
            k += 18.0 * Math.max(0, 1.0 - d / (bub.r * 1.4));
          }
        }
        kPerm[idx] = Math.min(40.0, Math.max(0.08, k));
      }
    }

    // 2D 圧力ポアソン方程式 ∇·(k ∇P) = 0 (Gauss-Seidel 12反復)
    // 底部に離散ノズル流入＋上部大気圧 P=0 境界
    for (let iter = 0; iter < 12; iter++) {
      for (let j = 0; j < NY; j++) {
        for (let i = 0; i < NX; i++) {
          const idx = j * NX + i;
          if (j === NY - 1) { pGas[idx] = 0; continue; }
          const kC = kPerm[idx];
          const kL = (i > 0) ? 0.5 * (kC + kPerm[idx - 1]) : 0;
          const kR = (i < NX - 1) ? 0.5 * (kC + kPerm[idx + 1]) : 0;
          const kD = (j > 0) ? 0.5 * (kC + kPerm[idx - NX]) : 0;
          const kU = 0.5 * (kC + kPerm[idx + NX]);

          const pL = (i > 0) ? pGas[idx - 1] : 0;
          const pR = (i < NX - 1) ? pGas[idx + 1] : 0;
          const pU = pGas[idx + NX];
          let rhs = kL * pL + kR * pR + kU * pU;
          let diag = kL + kR + kU;

          if (j === 0) {
            // 底部多孔分散板：ノズル位置ごとの不均一流入（プラグフロー防止）
            const nozzleMod = 0.72 + 0.56 * Math.pow(Math.sin((i + 0.5) * Math.PI * 0.45 + state.time * 1.8), 2);
            rhs += U0 * nozzleMod * DY;
          } else {
            rhs += kD * pGas[idx - NX];
            diag += kD;
          }
          pGas[idx] = rhs / Math.max(1e-5, diag);
        }
      }
    }

    // 圧力勾配から 2D ガス速度場 (ugX, ugY) を算出（気泡への回り込み・収束・発散を表現）
    const uEmulsion = (U0 <= Umf) ? U0 : (Umf * 0.98);
    for (let j = 0; j < NY; j++) {
      const cy = (j + 0.5) * DY;
      for (let i = 0; i < NX; i++) {
        const cx = (i + 0.5) * DX;
        const idx = j * NX + i;
        const eg = epsG[idx];

        const dPdx = (i > 0 && i < NX - 1) ? (pGas[idx + 1] - pGas[idx - 1]) / (2 * DX) :
                     (i === 0 ? (pGas[idx + 1] - pGas[idx]) / DX : (pGas[idx] - pGas[idx - 1]) / DX);
        const dPdy = (j > 0 && j < NY - 1) ? (pGas[idx + NX] - pGas[idx - NX]) / (2 * DY) :
                     (j === 0 ? (pGas[idx + NX] - pGas[idx]) / DY : -pGas[idx] / DY);

        let vxCell = -kPerm[idx] * dPdx * 0.85;
        let vyCell = (eg >= 0.88) ? (U0 * 0.65) : Math.min(uEmulsion / Math.max(0.42, eg) * 1.05, Math.max(0.05, -kPerm[idx] * dPdy * 0.45 + uEmulsion / Math.max(0.42, eg) * 0.7));

        for (let b = 0; b < bubbles.length; b++) {
          const bub = bubbles[b];
          const dxB = cx - bub.x;
          const dyB = cy - bub.y;
          const dist = Math.hypot(dxB, dyB);
          if (dist < bub.r * 2.1 && dist > 1e-5) {
            const strength = Math.max(0, 1.0 - dist / (bub.r * 2.1));
            if (dist < bub.r * 1.1) {
              vxCell += (dxB / dist) * bub.vy * 0.9 * strength;
              vyCell += bub.vy * 0.85 * strength;
            } else if (dyB < 0 && Math.abs(dxB) < bub.r * 0.9) {
              vxCell -= (dxB / dist) * bub.vy * 0.5 * strength;
              vyCell += bub.vy * 0.95 * strength;
            } else {
              vyCell -= bub.vy * 0.45 * strength;
            }
          }
        }

        ugX[idx] = vxCell;
        ugY[idx] = vyCell;
      }
    }

    // 3. 気相エネルギー方程式（ガス温度 T_gas(y) の高さ方向分布）
    const rho_g = 1.10;
    const cp_g = 1007;
    let Tg = state.T_in;
    for (let j = 0; j < NY; j++) {
      tGas[j] = Tg;
      let sumTp = 0, cnt = 0;
      for (let i = 0; i < NX; i++) {
        if (epsG[j * NX + i] < 0.95) cnt++;
      }
      if (cnt > 0) {
        // 流動層内で粒子群へ熱伝達してガス温度が低下
        Tg = Math.max(25, Tg - (Tg - 32) * 0.09 * Math.min(1, 0.5 / Math.max(0.2, U0)));
      }
    }
  }

  // DEM-CFD 1ステップ積分（高解像度空間ハッシュ衝突 + Gidaspow流体抗力 + 熱・乾燥）
  const HASH_NX = 60;
  const HASH_NY = 120;
  const HASH_DX = W_BED / HASH_NX;
  const HASH_DY = H_BED / HASH_NY;
  const hashHeads = new Int32Array(HASH_NX * HASH_NY);
  let hashNext = new Int32Array(6000);

  function stepPhysics(dt) {
    const N = state.Np;
    if (hashNext.length < N) hashNext = new Int32Array(N);

    updateCFDField(dt);

    const r = getVisRadius();
    const dp_m = state.dp_mm * 1e-3;
    const rho_g = 1.10;
    const mu_g = 1.95e-5;
    const rhop = state.rhop;
    const gravEff = GRAV * (1.0 - rho_g / rhop);

    const subSteps = 2;
    const subDt = dt / subSteps;
    const minDist = 2 * r;
    const minDist2 = minDist * minDist;
    const Umf = computeUmf(dp_m, rhop);
    const isFluidized = state.U0 > Umf;
    const uRatio = isFluidized ? Math.min(1.0, (state.U0 - Umf) / Math.max(0.1, Umf)) : 0;
    const fricCoeff = isFluidized ? 0.04 : 0.25; // 流動化時は固体摩擦が低下し液体のように流動

    for (let step = 0; step < subSteps; step++) {
      // A. CFD流体抗力係数 (Ergun/Wen-Yu 正確な間隙速度形) + サブグリッドDavidson気泡流
      for (let i = 0; i < N; i++) {
        const cx = Math.min(NX - 1, Math.max(0, Math.floor(px[i] / DX)));
        const cy = Math.min(NY - 1, Math.max(0, Math.floor(py[i] / DY)));
        const idx = cy * NX + cx;
        const eg = epsG[idx];

        // 乳化相ベース流速（0.98 * Umf に保ち、層全体の自重潰れもプラグ状持ち上がりも両方防ぐ）
        const baseUgY = (eg >= 0.88) ? (state.U0 * 0.65) : (((isFluidized ? Umf * 0.98 : state.U0) / Math.max(0.42, eg)));
        let localUgX = ugX[idx] * 0.45;
        let localUgY = baseUgY;

        // 粒子位置におけるサブグリッド気泡のポテンシャル流＋ウェイク混合＋側面下降流
        let bubPushX = 0, bubPushY = 0;
        for (let b = 0; b < bubbles.length; b++) {
          const bub = bubbles[b];
          const dxB = px[i] - bub.x;
          const dyB = py[i] - bub.y;
          const dist = Math.hypot(dxB, dyB);
          if (dist < bub.r * 2.3 && dist > 1e-5) {
            const nxB = dxB / dist;
            const nyB = dyB / dist;
            if (dist < bub.r * 1.05) {
              // 気泡内部の粒子をドーム側面へ押し出し、明瞭な白抜きの気泡空隙を形成
              const push = (1.0 - dist / (bub.r * 1.05)) * 1.8;
              const sideDir = (Math.abs(dxB) < 0.002) ? ((i % 2 === 0) ? 1 : -1) : Math.sign(dxB);
              bubPushX += sideDir * push * 0.85;
              bubPushY += (nyB > 0 ? 0.35 : -0.45) * push * 0.6;
              localUgX += sideDir * bub.vy * 1.3;
              localUgY += bub.vy * 0.4;
            } else if (dyB < -bub.r * 0.1 && Math.abs(dxB) < bub.r * 0.95) {
              // 気泡ウェイク（直下）：粒子を中央へ吸い寄せて上へ持ち上げる（マッシュルーム混合）
              const wStr = Math.max(0, 1.0 - (dist - bub.r * 0.95) / (bub.r * 1.2));
              localUgX -= nxB * bub.vy * 0.75 * wStr;
              localUgY += bub.vy * 1.25 * wStr;
            } else {
              // 気泡側方・外周：周囲粒子が気泡の脇を下向きに回り込む局所循環流
              const sStr = Math.max(0, 1.0 - (dist - bub.r) / (bub.r * 1.3));
              localUgY -= bub.vy * 0.55 * sStr;
              localUgX += nxB * bub.vy * 0.25 * sStr;
            }
          }
        }

        const dvx = localUgX - vx[i];
        const dvy = localUgY - vy[i];
        const vRel = Math.hypot(dvx, dvy) + 1e-5;

        let beta;
        if (eg < 0.80) {
          // Interstitial Ergun drag: 1/eg^2 and 1/eg so U_mf balances particle weight accurately
          beta = (150 * (1 - eg) * (1 - eg) * mu_g) / (eg * eg * dp_m * dp_m) +
                 (1.75 * (1 - eg) * rho_g * vRel) / (eg * dp_m);
        } else {
          const Re_p = Math.max(0.1, (eg * rho_g * vRel * dp_m) / mu_g);
          const Cd = (Re_p < 1000) ? (24 / Re_p) * (1 + 0.15 * Math.pow(Re_p, 0.687)) : 0.44;
          beta = (0.75 * Cd * eg * (1 - eg) * rho_g * vRel * Math.pow(eg, -2.65)) / dp_m;
        }

        const dragFactor = beta / (rhop * Math.max(0.05, 1 - eg));
        const da = Math.min(35.0, dragFactor * subDt);

        // 医薬品乾燥モード：熱・物質移動
        if (step === 0 && state.mode === 'drying') {
          const Tg = tGas[cy];
          const Re_th = Math.max(1, (rho_g * vRel * dp_m) / mu_g);
          const Nu = 2.0 + 0.6 * Math.sqrt(Re_th) * 0.89;
          const k_ht = (Nu * 0.028) / dp_m;
          const tauTh = (rhop * 1100 * dp_m) / (6 * k_ht);
          pTemp[i] += ((Tg - pTemp[i]) / Math.max(0.3, tauTh)) * dt * 1.4;
          if (pTemp[i] > 32 && pMoist[i] > 1.5) {
            const evapRate = 0.045 * Math.max(0, pTemp[i] - 30) * (pMoist[i] / 25.0);
            pMoist[i] = Math.max(1.5, pMoist[i] - evapRate * dt);
          }
        }

        // 流動化時の微細な顆粒温度ゆらぎ（固着防止）＋陰的流体抗力＋重力更新
        const jitterX = isFluidized ? (Math.random() - 0.5) * 0.08 * uRatio : 0;
        const jitterY = isFluidized ? (Math.random() - 0.5) * 0.05 * uRatio : 0;
        vx[i] = (vx[i] + da * localUgX) / (1.0 + da) + bubPushX * subDt * 3.5 + jitterX;
        vy[i] = (vy[i] + da * localUgY - gravEff * subDt) / (1.0 + da) + bubPushY * subDt * 3.5 + jitterY;
        if (!Number.isFinite(vx[i]) || !Number.isFinite(vy[i])) { vx[i] = 0; vy[i] = 0; }
        const spd = Math.hypot(vx[i], vy[i]);
        if (spd > 2.0) { vx[i] *= 2.0 / spd; vy[i] *= 2.0 / spd; }

        px[i] += vx[i] * subDt;
        py[i] += vy[i] * subDt;
      }

      // B. 剛体球DEM接触解決（位置ベースPBD射影 6反復＋低摩擦流動化インパルス）
      for (let iter = 0; iter < 6; iter++) {
        hashHeads.fill(-1);
        for (let i = 0; i < N; i++) {
          px[i] = Math.max(r, Math.min(W_BED - r, px[i]));
          py[i] = Math.max(r, Math.min(H_BED - r, py[i]));
          const cx = Math.min(HASH_NX - 1, Math.max(0, Math.floor(px[i] / HASH_DX)));
          const cy = Math.min(HASH_NY - 1, Math.max(0, Math.floor(py[i] / HASH_DY)));
          const cell = cy * HASH_NX + cx;
          hashNext[i] = hashHeads[cell];
          hashHeads[cell] = i;
        }

        for (let i = 0; i < N; i++) {
          const cx = Math.min(HASH_NX - 1, Math.max(0, Math.floor(px[i] / HASH_DX)));
          const cy = Math.min(HASH_NY - 1, Math.max(0, Math.floor(py[i] / HASH_DY)));
          for (let oy = -1; oy <= 1; oy++) {
            const ny = cy + oy;
            if (ny < 0 || ny >= HASH_NY) continue;
            for (let ox = -1; ox <= 1; ox++) {
              const nx = cx + ox;
              if (nx < 0 || nx >= HASH_NX) continue;
              let j = hashHeads[ny * HASH_NX + nx];
              while (j !== -1) {
                if (j > i) {
                  const dxp = px[j] - px[i];
                  const dyp = py[j] - py[i];
                  const d2 = dxp * dxp + dyp * dyp;
                  if (d2 < minDist2) {
                    const d = Math.sqrt(d2);
                    const nxu = (d > 1e-6) ? (dxp / d) : 0;
                    const nyu = (d > 1e-6) ? (dyp / d) : 1;
                    const corr = 0.5 * (minDist - d);
                    px[i] -= nxu * corr; py[i] -= nyu * corr;
                    px[j] += nxu * corr; py[j] += nyu * corr;

                    if (iter === 0) {
                      const rvx = vx[j] - vx[i];
                      const rvy = vy[j] - vy[i];
                      const vn = rvx * nxu + rvy * nyu;
                      if (vn < 0) {
                        const jn = -0.68 * vn;
                        const vt = rvx * (-nyu) + rvy * nxu;
                        const jt = Math.max(-fricCoeff * jn, Math.min(fricCoeff * jn, -0.25 * vt));
                        const ixImp = jn * nxu - jt * nyu;
                        const iyImp = jn * nyu + jt * nxu;
                        vx[i] -= ixImp; vy[i] -= iyImp;
                        vx[j] += ixImp; vy[j] += iyImp;
                      }
                    }
                  }
                }
                j = hashNext[j];
              }
            }
          }
        }

        // 壁面境界拘束
        for (let i = 0; i < N; i++) {
          if (px[i] < r) { px[i] = r; if (vx[i] < 0) vx[i] = -0.3 * vx[i]; }
          else if (px[i] > W_BED - r) { px[i] = W_BED - r; if (vx[i] > 0) vx[i] = -0.3 * vx[i]; }
          if (py[i] < r) { py[i] = r; if (vy[i] < 0) vy[i] = -0.25 * vy[i]; vx[i] *= (isFluidized ? 0.98 : 0.90); }
          else if (py[i] > H_BED - r) { py[i] = H_BED - r; if (vy[i] > 0) vy[i] = -0.25 * vy[i]; }
        }
      }
    }
  }

  // 圧力損失 ΔP(U0) の理論計算（Ergun曲線比較用）
  function computePressureDrop(U0) {
    const dp_m = state.dp_mm * 1e-3;
    const Umf = computeUmf(dp_m, state.rhop);
    const rho_g = 1.10;
    const mu_g = 1.95e-5;
    const eps_mf = 0.42;
    const r = getVisRadius();
    // 粒子層の充填高さ
    const H0 = Math.min(H_BED * 0.75, (state.Np * Math.PI * r * r) / (W_BED * (1 - eps_mf)));
    const dP_max = (1 - eps_mf) * (state.rhop - rho_g) * GRAV * H0;

    if (U0 >= Umf) return dP_max;
    const ergunSlope = (150 * Math.pow(1 - eps_mf, 2) * mu_g * U0) / (Math.pow(eps_mf, 3) * dp_m * dp_m) +
                       (1.75 * (1 - eps_mf) * rho_g * U0 * U0) / (Math.pow(eps_mf, 3) * dp_m);
    return Math.min(dP_max, ergunSlope * H0);
  }

  // Lacey 混合度 & 統計算出
  function computeStats() {
    const N = state.Np;
    let sumY = 0, sumT = 0, sumM = 0;
    for (let i = 0; i < N; i++) {
      sumY += py[i];
      sumT += pTemp[i];
      sumM += pMoist[i];
    }
    const avgY = sumY / N;
    const maxH = Math.max(0.05, avgY * 2.0);

    // セルごとの青・黄比率分散から Lacey 混合度 M (0..100%)
    const cTot = new Int32Array(NX * NY);
    const cSp1 = new Int32Array(NX * NY);
    for (let i = 0; i < N; i++) {
      const cx = Math.min(NX - 1, Math.max(0, Math.floor(px[i] / DX)));
      const cy = Math.min(NY - 1, Math.max(0, Math.floor(py[i] / DY)));
      const k = cy * NX + cx;
      cTot[k]++;
      if (species[i] === 1) cSp1[k]++;
    }
    const pBar = 0.48;
    const s02 = pBar * (1 - pBar);
    let sumVar = 0, cells = 0, sumEps = 0;
    for (let k = 0; k < NX * NY; k++) {
      if (cTot[k] >= 3) {
        const pk = cSp1[k] / cTot[k];
        sumVar += (pk - pBar) * (pk - pBar);
        cells++;
        sumEps += epsG[k];
      }
    }
    const s2 = (cells > 0) ? (sumVar / cells) : s02;
    const sr2 = s02 / 10;
    const lacey = Math.max(0, Math.min(100, ((s02 - s2) / Math.max(1e-5, s02 - sr2)) * 100));

    return {
      avgVoid: (cells > 0) ? (sumEps / cells) : 0.45,
      bedExpansion: (maxH / (H_BED * 0.48)).toFixed(2),
      lacey,
      avgTemp: sumT / N,
      avgMoist: sumM / N
    };
  }

  // --- 左メインキャンバス：流動層断面描画 ---
  function drawBed() {
    const W = bedCanvas.width;
    const H = bedCanvas.height;
    bCtx.clearRect(0, 0, W, H);
    bCtx.fillStyle = '#faf8f3';
    bCtx.fillRect(0, 0, W, H);

    const padX = 72, padTop = 26, padBot = 62;
    const bw = W - padX * 2;
    const bh = H - padTop - padBot;

    const xToPx = (x) => padX + (x / W_BED) * bw;
    const yToPx = (y) => padTop + bh - (y / H_BED) * bh;

    // 塔外枠
    bCtx.fillStyle = '#ffffff';
    bCtx.fillRect(padX, padTop, bw, bh);

    // 1. CFD 気相空隙率 ε_g コンター & ガス流速ベクトル
    if (state.showCfd) {
      const cw = bw / NX;
      const ch = bh / NY;
      for (let j = 0; j < NY; j++) {
        for (let i = 0; i < NX; i++) {
          const eg = epsG[j * NX + i];
          const pxCell = padX + i * cw;
          const pyCell = padTop + bh - (j + 1) * ch;
          // 空隙率が高い気泡・フリーボード領域を淡いシアンで表現
          const alpha = (eg > 0.68) ? Math.min(0.28, (eg - 0.55) * 0.45) : 0.05;
          bCtx.fillStyle = `rgba(14, 165, 233, ${alpha})`;
          bCtx.fillRect(pxCell, pyCell, cw + 0.5, ch + 0.5);

          if (i % 2 === 0 && j % 2 === 1) {
            const idx = j * NX + i;
            const ax = pxCell + cw * 0.5;
            const ay = pyCell + ch * 0.5;
            const vyLen = Math.min(16, ugY[idx] * 5.5);
            const vxLen = Math.max(-8, Math.min(8, ugX[idx] * 6.0));
            bCtx.strokeStyle = 'rgba(2, 132, 199, 0.35)';
            bCtx.lineWidth = 1.1;
            bCtx.beginPath();
            bCtx.moveTo(ax, ay);
            bCtx.lineTo(ax + vxLen, ay - vyLen);
            bCtx.stroke();
          }
        }
      }
    }

    // 2. DEM 顆粒粒子描画（種別・含水率ビンごとのバッチ描画で数千粒子も60fps維持）
    const rPx = Math.max(1.3, (getVisRadius() / W_BED) * bw);
    if (state.mode === 'mixing') {
      const spColors = [
        ['#26269e', '#181866'], // 第1層: 濃青
        ['#16a34a', '#14532d'], // 第2層: 緑
        ['#c2c91c', '#71780e'], // 第3層: 黄緑
        ['#c026d3', '#701a75']  // 第4層: マゼンタ
      ];
      for (let sp = 0; sp < 4; sp++) {
        bCtx.fillStyle = spColors[sp][0];
        bCtx.strokeStyle = spColors[sp][1];
        bCtx.lineWidth = 0.45;
        bCtx.beginPath();
        let hasAny = false;
        for (let i = 0; i < state.Np; i++) {
          if (species[i] !== sp) continue;
          const cx = xToPx(px[i]);
          const cy = yToPx(py[i]);
          bCtx.moveTo(cx + rPx, cy);
          bCtx.arc(cx, cy, rPx, 0, Math.PI * 2);
          hasAny = true;
        }
        if (hasAny) {
          bCtx.fill();
          bCtx.stroke();
        }
      }
    } else {
      const BINS = 12;
      for (let b = 0; b < BINS; b++) {
        const dryFrac = b / (BINS - 1);
        const rr = Math.round(30 + dryFrac * 215);
        const gg = Math.round(130 + dryFrac * 45);
        const bb = Math.round(230 - dryFrac * 195);
        bCtx.fillStyle = `rgb(${rr},${gg},${bb})`;
        bCtx.beginPath();
        let hasAny = false;
        for (let i = 0; i < state.Np; i++) {
          const df = Math.max(0, Math.min(0.999, (25.0 - pMoist[i]) / 23.0));
          if (Math.floor(df * BINS) !== b) continue;
          const cx = xToPx(px[i]);
          const cy = yToPx(py[i]);
          bCtx.moveTo(cx + rPx, cy);
          bCtx.arc(cx, cy, rPx, 0, Math.PI * 2);
          hasAny = true;
        }
        if (hasAny) bCtx.fill();
      }
    }

    // 塔壁・多孔分散板・熱風流入矢印
    bCtx.strokeStyle = '#475569';
    bCtx.lineWidth = 3;
    bCtx.strokeRect(padX, padTop, bw, bh);

    // 多孔分散板 (破線プレート)
    bCtx.fillStyle = '#94a3b8';
    bCtx.fillRect(padX, padTop + bh, bw, 7);
    bCtx.fillStyle = '#ffffff';
    for (let x = padX + 12; x < padX + bw - 8; x += 18) {
      bCtx.fillRect(x, padTop + bh, 6, 7);
    }

    // 下部温風矢印
    bCtx.fillStyle = '#ea580c';
    bCtx.strokeStyle = '#ea580c';
    bCtx.lineWidth = 2;
    const animOff = (state.time * 24) % 14;
    for (let x = padX + 24; x < padX + bw - 14; x += 42) {
      const yBase = padTop + bh + 34 - animOff * 0.4;
      bCtx.beginPath();
      bCtx.moveTo(x, yBase);
      bCtx.lineTo(x, padTop + bh + 12);
      bCtx.stroke();
      bCtx.beginPath();
      bCtx.moveTo(x, padTop + bh + 9);
      bCtx.lineTo(x - 4, padTop + bh + 16);
      bCtx.lineTo(x + 4, padTop + bh + 16);
      bCtx.closePath();
      bCtx.fill();
    }

    bCtx.fillStyle = '#9a3412';
    bCtx.font = 'bold 12px "Zen Maru Gothic", sans-serif';
    bCtx.fillText(`🔥 乾燥熱風ガス流入 U₀=${state.U0.toFixed(2)} m/s, T_in=${state.T_in}℃`, padX + 36, H - 8);

    // 凡例（上部）
    bCtx.font = 'bold 11px "Zen Maru Gothic", sans-serif';
    if (state.mode === 'mixing') {
      bCtx.fillStyle = '#c026d3'; bCtx.fillText('● 第4層', padX, 16);
      bCtx.fillStyle = '#c2c91c'; bCtx.fillText('● 第3層', padX + 62, 16);
      bCtx.fillStyle = '#16a34a'; bCtx.fillText('● 第2層', padX + 124, 16);
      bCtx.fillStyle = '#26269e'; bCtx.fillText('● 第1層', padX + 186, 16);
    } else {
      bCtx.fillStyle = '#1e82e6'; bCtx.fillText('● 湿潤 (25%)', padX, 16);
      bCtx.fillStyle = '#ea7b23'; bCtx.fillText('● 乾燥済 (<4%)', padX + 95, 16);
    }
  }

  // --- 右下キャンバス：Ergun流動化曲線 & 時系列推移 ---
  function drawCharts(curDP) {
    const W = chartCanvas.width;
    const H = chartCanvas.height;
    cCtx.clearRect(0, 0, W, H);
    cCtx.fillStyle = '#faf8f3';
    cCtx.fillRect(0, 0, W, H);

    // 左：Ergun流動化曲線 (ΔP vs U0)
    const lx0 = 52, lxW = 225, ly0 = 24, lyH = H - 54;
    cCtx.fillStyle = '#ffffff';
    cCtx.fillRect(lx0, ly0, lxW, lyH);
    cCtx.strokeStyle = '#cbd5e1';
    cCtx.strokeRect(lx0, ly0, lxW, lyH);

    const Umf = computeUmf(state.dp_mm * 1e-3, state.rhop);
    const maxDP = Math.max(100, computePressureDrop(2.4) * 1.25);

    cCtx.save();
    cCtx.beginPath();
    cCtx.rect(lx0 + 1, ly0 + 1, lxW - 2, lyH - 2);
    cCtx.clip();

    cCtx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const u = (i / 40) * 2.4;
      const dp = computePressureDrop(u);
      const x = lx0 + (u / 2.4) * lxW;
      const y = ly0 + lyH - (dp / maxDP) * lyH;
      if (i === 0) cCtx.moveTo(x, y); else cCtx.lineTo(x, y);
    }
    cCtx.strokeStyle = '#0284c7';
    cCtx.lineWidth = 2.2;
    cCtx.stroke();

    // U_mf 縦破線
    const xUmf = lx0 + (Umf / 2.4) * lxW;
    cCtx.setLineDash([4, 3]);
    cCtx.strokeStyle = '#d97706';
    cCtx.beginPath();
    cCtx.moveTo(xUmf, ly0);
    cCtx.lineTo(xUmf, ly0 + lyH);
    cCtx.stroke();
    cCtx.setLineDash([]);

    // 現在点
    const curX = lx0 + (state.U0 / 2.4) * lxW;
    const curY = ly0 + lyH - (curDP / maxDP) * lyH;
    cCtx.beginPath();
    cCtx.arc(curX, curY, 5.5, 0, Math.PI * 2);
    cCtx.fillStyle = '#dc2626';
    cCtx.fill();
    cCtx.restore();

    cCtx.fillStyle = '#2d3138';
    cCtx.font = 'bold 10.5px sans-serif';
    cCtx.fillText('Ergun 流動化曲線 ΔP vs U₀', lx0 + 4, 15);
    cCtx.fillStyle = '#5c6470';
    cCtx.font = '9.5px sans-serif';
    cCtx.fillText(`U_mf=${Umf.toFixed(2)}`, Math.min(lx0 + lxW - 50, xUmf + 3), ly0 + 14);
    cCtx.fillText('空塔速度 U₀ [m/s]', lx0 + 68, H - 10);

    // 右：混合度 / 含水率 時系列グラフ
    const rx0 = 315, rxW = W - rx0 - 16, ry0 = 24, ryH = lyH;
    cCtx.fillStyle = '#ffffff';
    cCtx.fillRect(rx0, ry0, rxW, ryH);
    cCtx.strokeStyle = '#cbd5e1';
    cCtx.strokeRect(rx0, ry0, rxW, ryH);

    cCtx.fillStyle = '#2d3138';
    cCtx.font = 'bold 10.5px sans-serif';
    cCtx.fillText(state.mode === 'mixing' ? 'Lacey 混合度推移 [%]' : '平均含水率推移 [%]', rx0 + 4, 15);

    if (state.history.length > 1) {
      cCtx.save();
      cCtx.beginPath();
      cCtx.rect(rx0 + 1, ry0 + 1, rxW - 2, ryH - 2);
      cCtx.clip();

      cCtx.beginPath();
      state.history.forEach((h, idx) => {
        const x = rx0 + (idx / Math.max(1, state.history.length - 1)) * rxW;
        const val = (state.mode === 'mixing') ? h.mix : (h.moist * 3.8);
        const y = ry0 + ryH - (Math.min(100, Math.max(0, val)) / 100) * ryH;
        if (idx === 0) cCtx.moveTo(x, y); else cCtx.lineTo(x, y);
      });
      cCtx.strokeStyle = (state.mode === 'mixing') ? '#16a34a' : '#ea580c';
      cCtx.lineWidth = 2.2;
      cCtx.stroke();
      cCtx.restore();
    }
    cCtx.fillStyle = '#5c6470';
    cCtx.font = '9.5px sans-serif';
    cCtx.fillText('経過時間 [s]', rx0 + rxW * 0.4, H - 10);
  }

  function updateUI() {
    const Umf = computeUmf(state.dp_mm * 1e-3, state.rhop);
    const ratio = state.U0 / Umf;
    const dP = computePressureDrop(state.U0);
    const st = computeStats();

    umfBadge.textContent = `U_mf = ${Umf.toFixed(2)} m/s`;
    kpiUratio.textContent = `${ratio.toFixed(2)} × U_mf`;
    kpiBedH.textContent = `層膨張率：${st.bedExpansion} 倍`;
    kpiDeltaP.textContent = `${Math.round(dP)} Pa`;
    kpiVoid.textContent = `平均空隙率 ε_g：${st.avgVoid.toFixed(2)}`;

    if (ratio < 0.95) {
      regimeBadge.textContent = '固定層 (Fixed Bed)';
      regimeBadge.className = 'badge-pill warn';
    } else if (ratio < 3.0) {
      regimeBadge.textContent = '気泡流動層 (Bubbling)';
      regimeBadge.className = 'badge-pill ok';
    } else {
      regimeBadge.textContent = '乱流流動層 (Turbulent)';
      regimeBadge.className = 'badge-pill';
    }

    if (state.mode === 'mixing') {
      kpiMetricLabel.textContent = 'Lacey 混合度 M';
      kpiMetricVal.textContent = `${st.lacey.toFixed(1)} %`;
      kpiMetricSub.textContent = '上下2層の均一混合度';
    } else {
      kpiMetricLabel.textContent = '乾燥進行度';
      const prog = Math.max(0, Math.min(100, ((25.0 - st.avgMoist) / 23.0) * 100));
      kpiMetricVal.textContent = `${prog.toFixed(1)} %`;
      kpiMetricSub.textContent = '目標含水率 2.0%';
    }
    kpiDryVal.textContent = `${st.avgTemp.toFixed(1)} ℃ / ${st.avgMoist.toFixed(1)} %`;
    kpiDrySub.textContent = `熱風 ${state.T_in}℃ 対流伝熱`;

    if (state.playing) {
      state.history.push({ t: state.time, mix: st.lacey, moist: st.avgMoist, dP });
      if (state.history.length > 160) state.history.shift();
    }
    drawCharts(dP);
  }

  // --- イベント ---
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.mode = btn.dataset.mode;
      initParticles();
      updateUI();
    });
  });

  chkShowCfd.addEventListener('change', () => { state.showCfd = chkShowCfd.checked; });
  btnPlayPause.addEventListener('click', () => {
    state.playing = !state.playing;
    btnPlayPause.textContent = state.playing ? '⏸ 停止' : '▶ 再生';
  });
  btnReset.addEventListener('click', () => { initParticles(); updateUI(); });
  btnTheory.addEventListener('click', () => theoryModal.classList.add('open'));
  btnCloseTheory.addEventListener('click', () => theoryModal.classList.remove('open'));
  theoryModal.addEventListener('click', (e) => { if (e.target === theoryModal) theoryModal.classList.remove('open'); });

  function bindSlider(el, valEl, key, fmt, reinit = false) {
    el.addEventListener('input', () => {
      state[key] = parseFloat(el.value);
      valEl.textContent = fmt(state[key]);
      if (reinit) initParticles();
      updateUI();
    });
  }
  bindSlider(sliderU0, valU0, 'U0', v => `${v.toFixed(2)} m/s`);
  bindSlider(sliderDp, valDp, 'dp_mm', v => `${v.toFixed(1)} mm`, true);
  bindSlider(sliderRhop, valRhop, 'rhop', v => `${Math.round(v)} kg/m³`);
  bindSlider(sliderTin, valTin, 'T_in', v => `${Math.round(v)} ℃`);
  bindSlider(sliderNp, valNp, 'Np', v => `${Math.round(v)} 個`, true);

  initParticles();
  let lastTs = performance.now();
  let uiAccum = 0;

  function loop(now) {
    const dt = Math.min(0.025, (now - lastTs) / 1000);
    lastTs = now;

    if (state.playing) {
      state.time += dt;
      stepPhysics(dt);
      uiAccum += dt;
      if (uiAccum > 0.08) {
        uiAccum = 0;
        updateUI();
      }
    }
    drawBed();
    requestAnimationFrame(loop);
  }

  updateUI();
  requestAnimationFrame(loop);
})();
