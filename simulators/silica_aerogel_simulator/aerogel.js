(() => {
  'use strict';

  const view3dCanvas = document.getElementById('view3dCanvas');
  const ctx3d = view3dCanvas.getContext('2d');
  const sectionCanvas = document.getElementById('sectionCanvas');
  const ctxSec = sectionCanvas.getContext('2d');
  const nanoCanvas = document.getElementById('nanoCanvas');
  const ctxNano = nanoCanvas ? nanoCanvas.getContext('2d') : null;

  // Controls
  const matBtns = document.querySelectorAll('.mat-btn');
  const viewTabs = document.querySelectorAll('.view-tab');
  const flameSlider = document.getElementById('flameSlider');
  const jetSlider = document.getElementById('jetSlider');
  const thickSlider = document.getElementById('thickSlider');
  const poreSlider = document.getElementById('poreSlider');
  const sliceSlider = document.getElementById('sliceSlider');

  const flameVal = document.getElementById('flameVal');
  const jetVal = document.getElementById('jetVal');
  const thickVal = document.getElementById('thickVal');
  const poreVal = document.getElementById('poreVal');
  const sliceVal = document.getElementById('sliceVal');

  // KPIs
  const kpiTbot = document.getElementById('kpiTbot');
  const kpiTtop = document.getElementById('kpiTtop');
  const kpiKeff = document.getElementById('kpiKeff');
  const kpiKn = document.getElementById('kpiKn');
  const simTimeBadge = document.getElementById('simTimeBadge');
  const flowerStatus = document.getElementById('flowerStatus');

  const btnPlayPause = document.getElementById('btnPlayPause');
  const btnReset = document.getElementById('btnReset');
  const btnTheory = document.getElementById('btnTheory');
  const btnCloseTheory = document.getElementById('btnCloseTheory');
  const theoryModal = document.getElementById('theoryModal');

  // Materials database
  const MATERIALS = {
    aerogel: {
      name: 'シリカエアロゲル',
      porosity: 0.95,
      rho: 110,     // kg/m3
      cp: 840,      // J/(kg*K)
      kSolid: 0.0045,
      useKnudsen: true,
      radBeta: 35,
      baseColor: [186, 230, 253]
    },
    glasswool: {
      name: 'グラスウール',
      porosity: 0.96,
      rho: 48,
      cp: 840,
      kSolid: 0.012,
      useKnudsen: false,
      kGasFixed: 0.026,
      radBeta: 18,
      baseColor: [253, 230, 138]
    },
    glass: {
      name: '緻密シリカガラス',
      porosity: 0.0,
      rho: 2200,
      cp: 740,
      kSolid: 1.15,
      useKnudsen: false,
      kGasFixed: 0.0,
      radBeta: 1e6,
      baseColor: [203, 213, 225]
    },
    aluminum: {
      name: 'アルミニウム板',
      porosity: 0.0,
      rho: 2700,
      cp: 900,
      kSolid: 180.0,
      useKnudsen: false,
      kGasFixed: 0.0,
      radBeta: 1e6,
      baseColor: [226, 232, 240]
    }
  };

  // 3D Grid dimensions
  const NX = 19;
  const NY = 19;
  const NZ = 11;
  const LX = 0.12; // 12 cm width
  const LY = 0.12; // 12 cm depth
  const T_AMB = 22.0;

  const state = {
    running: true,
    material: 'aerogel',
    viewMode: 'surface', // 'surface' | 'slice' | 'cfd'
    tFlame: 1250,        // deg C
    uJet: 4.5,           // m/s
    thicknessMm: 20,     // mm
    poreNm: 20,          // nm
    sliceYIdx: 9,        // 0..NY-1
    simTime: 0,
    phase: 0,
    yaw: -0.62,
    pitch: 0.38,
    dragging: false,
    lastMouse: { x: 0, y: 0 },
    T: new Float32Array(NX * NY * NZ),
    Tnext: new Float32Array(NX * NY * NZ),
    streamlines: [],
    lastTime: performance.now()
  };

  function idx(i, j, k) {
    return (k * NY + j) * NX + i;
  }

  function resetField() {
    state.T.fill(T_AMB);
    state.Tnext.fill(T_AMB);
    state.simTime = 0;
    // Pre-warm so the vertical & radial 3D thermal gradient is immediately visible
    const preSteps = state.material === 'aerogel' ? 55 : 14;
    for (let w = 0; w < preSteps; w++) {
      stepThermal3D(0.22);
    }
  }

  // Knudsen & Effective Thermal Conductivity at temperature T_C
  function getEffectiveK(T_C) {
    const mat = MATERIALS[state.material];
    const T_K = T_C + 273.15;
    const kAir = 0.026 * Math.pow(T_K / 300, 0.8);
    const lambdaMfp = 68e-9 * (T_K / 300); // air mean free path ~68 nm at 300 K
    const dPore = state.poreNm * 1e-9;
    const Kn = lambdaMfp / dPore;

    let kGas = 0;
    if (mat.useKnudsen) {
      // Kaganer / Knudsen suppression in nanopores
      const beta = 1.95;
      kGas = (mat.porosity * kAir) / (1 + 2 * beta * Kn);
    } else if (mat.kGasFixed) {
      kGas = mat.kGasFixed * (T_K / 300);
    }

    // Rosseland radiative conductivity at high temp
    const sigma = 5.670374e-8;
    const kRad = mat.radBeta < 1e5 ? (16 * sigma * Math.pow(T_K, 3)) / (3 * mat.radBeta * mat.rho) : 0;

    return {
      kEff: mat.kSolid + kGas + kRad,
      Kn
    };
  }

  // Impinging Jet CFD model below z = 0
  // Returns gas velocity (ur, uz), gas temperature Tgas, and convective h(r)
  function evalJetAtBottom(x, y) {
    const r = Math.hypot(x, y);
    const D_noz = 0.014; // 14 mm burner nozzle
    const H_gap = 0.045; // 45 mm gap from nozzle to aerogel bottom
    const rHalf = 0.014 + 0.008 * (H_gap / D_noz);

    // Gas temperature radially along bottom plate
    const T_gas = T_AMB + (state.tFlame - T_AMB) * Math.exp(-Math.pow(r / rHalf, 1.8));

    // Stagnation Nusselt -> convective heat transfer coefficient h(r)
    const nuAir = 6.5e-5;
    const kGas = 0.055;
    const Re = (state.uJet * D_noz) / nuAir;
    const Nu0 = 0.65 * Math.pow(Re, 0.55);
    const h0 = (Nu0 * kGas) / D_noz;
    const h = 12 + h0 * Math.exp(-Math.pow(r / (1.35 * rHalf), 1.6));

    return { T_gas, h };
  }

  // Advance 3D Heat Conduction PDE
  function stepThermal3D(dtReal) {
    const mat = MATERIALS[state.material];
    const dx = LX / (NX - 1);
    const dy = LY / (NY - 1);
    const Lz = state.thicknessMm / 1000;
    const dz = Lz / (NZ - 1);

    // Use max diffusivity at flame temperature so explicit FDM satisfies CFL stability everywhere
    const { kEff: kMax } = getEffectiveK(state.tFlame);
    const alphaMax = kMax / (mat.rho * mat.cp);
    const invDx2 = 1 / (dx * dx);
    const invDy2 = 1 / (dy * dy);
    const invDz2 = 1 / (dz * dz);

    const dtStable = 0.22 / (alphaMax * (invDx2 + invDy2 + invDz2));
    const targetSimDt = dtReal * 45.0; // Accelerated so 3D thermal diffusion is clearly observable
    const subSteps = Math.min(80, Math.max(1, Math.ceil(targetSimDt / dtStable)));
    const dt = Math.min(dtStable, targetSimDt / subSteps);

    const hTop = 10.0; // natural convection top + sides
    const eps = 0.85;
    const sigma = 5.670374e-8;

    for (let s = 0; s < subSteps; s++) {
      for (let k = 0; k < NZ; k++) {
        for (let j = 0; j < NY; j++) {
          const y = (j / (NY - 1) - 0.5) * LY;
          for (let i = 0; i < NX; i++) {
            const x = (i / (NX - 1) - 0.5) * LX;
            const c = idx(i, j, k);
            const Tc = state.T[c];
            const { kEff } = getEffectiveK(Tc);
            const alpha = kEff / (mat.rho * mat.cp);

            // Neighbors (adiabatic/convective on sides)
            const TxP = i < NX - 1 ? state.T[idx(i + 1, j, k)] : Tc - (hTop * dx / kEff) * (Tc - T_AMB);
            const TxM = i > 0 ? state.T[idx(i - 1, j, k)] : Tc - (hTop * dx / kEff) * (Tc - T_AMB);
            const TyP = j < NY - 1 ? state.T[idx(i, j + 1, k)] : Tc - (hTop * dy / kEff) * (Tc - T_AMB);
            const TyM = j > 0 ? state.T[idx(i, j - 1, k)] : Tc - (hTop * dy / kEff) * (Tc - T_AMB);

            let TzP, TzM;
            if (k === 0) {
              // Bottom surface heated by burner impinging jet
              const jet = evalJetAtBottom(x, y);
              const qRad = eps * sigma * (Math.pow(jet.T_gas + 273.15, 4) - Math.pow(Tc + 273.15, 4)) * 0.12;
              const qBot = jet.h * (jet.T_gas - Tc) + qRad;
              TzP = state.T[idx(i, j, 1)];
              TzM = TzP + (2 * dz * qBot) / kEff;
            } else if (k === NZ - 1) {
              // Top surface cooled by ambient air + radiation
              const qLoss = hTop * (Tc - T_AMB) + eps * sigma * (Math.pow(Tc + 273.15, 4) - Math.pow(T_AMB + 273.15, 4));
              TzM = state.T[idx(i, j, NZ - 2)];
              TzP = TzM - (2 * dz * qLoss) / kEff;
            } else {
              TzP = state.T[idx(i, j, k + 1)];
              TzM = state.T[idx(i, j, k - 1)];
            }

            const lap =
              (TxP - 2 * Tc + TxM) * invDx2 +
              (TyP - 2 * Tc + TyM) * invDy2 +
              (TzP - 2 * Tc + TzM) * invDz2;

            state.Tnext[c] = Math.max(T_AMB, Math.min(state.tFlame, Tc + alpha * dt * lap));
          }
        }
      }
      // Swap
      const tmp = state.T;
      state.T = state.Tnext;
      state.Tnext = tmp;
      state.simTime += dt;
    }
  }

  // Smooth CFD Streamline Ribbons (replacing dot-like particles)
  function initJetParticles() {
    state.streamlines = [];
    const numAngles = 14;
    for (let a = 0; a < numAngles; a++) {
      state.streamlines.push({
        angle: (a / numAngles) * Math.PI * 2 + (a % 2) * 0.12,
        rFrac: 0.25 + (a % 3) * 0.28,
        phase: Math.random()
      });
    }
  }

  // Voss-McCartney 1/f Pink Noise Generator for natural flame flicker
  function createPinkNoise() {
    const octaves = 6;
    const rows = new Float32Array(octaves);
    for (let i = 0; i < octaves; i++) rows[i] = Math.random() * 2 - 1;
    return { rows, counter: 0, val: 0, smooth: 0 };
  }
  const pinkX = createPinkNoise();
  const pinkY = createPinkNoise();
  const pinkS = createPinkNoise();

  function nextPink(pn, lerp = 0.35) {
    pn.counter = (pn.counter + 1) & 63;
    let c = pn.counter;
    let sum = 0;
    for (let i = 0; i < pn.rows.length; i++) {
      if ((c & 1) === 1 || pn.counter === 0) {
        pn.rows[i] = Math.random() * 2 - 1;
      }
      sum += pn.rows[i];
      c >>= 1;
    }
    pn.val = (sum / pn.rows.length) * 2.2;
    pn.smooth += (pn.val - pn.smooth) * lerp;
    return pn.smooth;
  }

  function stepJetParticles(dt) {
    if (!state.running) return;
    state.phase += dt;
    nextPink(pinkX, 0.30);
    nextPink(pinkY, 0.36);
    nextPink(pinkS, 0.25);
    state.streamlines.forEach(s => {
      s.phase = (s.phase + dt * (0.45 + state.uJet * 0.08)) % 1;
    });
  }

  function getFieldMaxTemp() {
    let tmax = T_AMB + 50;
    for (let i = 0; i < state.T.length; i++) {
      if (state.T[i] > tmax) tmax = state.T[i];
    }
    return tmax;
  }

  // Thermal colormap (Cool Aerogel Blue -> Cyan -> Green -> Yellow -> Orange -> Hot Red)
  function tempToColor(T_C, alpha = 1, tMaxScale = null) {
    const maxT = tMaxScale || getFieldMaxTemp();
    const t = Math.max(0, Math.min(1, (T_C - T_AMB) / Math.max(40, maxT - T_AMB)));
    let r, g, b;
    if (t < 0.20) {
      const u = t / 0.20;
      r = Math.round(56 - u * 10);
      g = Math.round(189 + u * 35);
      b = Math.round(248 - u * 45);
    } else if (t < 0.45) {
      const u = (t - 0.20) / 0.25;
      r = Math.round(46 + u * 188);
      g = Math.round(224 + u * 12);
      b = Math.round(203 - u * 165);
    } else if (t < 0.72) {
      const u = (t - 0.45) / 0.27;
      r = Math.round(234 + u * 21);
      g = Math.round(236 - u * 126);
      b = Math.round(38 - u * 24);
    } else {
      const u = (t - 0.72) / 0.28;
      r = Math.round(255 - u * 25);
      g = Math.round(110 - u * 85);
      b = Math.round(14 + u * 10);
    }
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function drawCallout(ctx, tx, ty, lx, ly, text, color = '#1a2118', bg = 'rgba(255, 253, 246, 0.94)') {
    ctx.save();
    // Leader line with arrow tip at target (tx, ty)
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    const ang = Math.atan2(ty - ly, tx - lx);
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - 7 * Math.cos(ang - 0.4), ty - 7 * Math.sin(ang - 0.4));
    ctx.lineTo(tx - 7 * Math.cos(ang + 0.4), ty - 7 * Math.sin(ang + 0.4));
    ctx.closePath();
    ctx.fill();

    // Label pill
    ctx.font = '700 11px "Zen Maru Gothic", sans-serif';
    const tw = ctx.measureText(text).width;
    const padX = 7;
    const bw = tw + padX * 2;
    const bh = 20;
    const bx = lx >= tx ? lx : lx - bw;
    const by = ly - bh / 2;

    ctx.fillStyle = bg;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1a2118';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + padX, ly + 0.5);
    ctx.restore();
  }

  // 3D Projection helper
  function project3D(x, y, z, cx, cy, scale) {
    const cosY = Math.cos(state.yaw);
    const sinY = Math.sin(state.yaw);
    const cosP = Math.cos(state.pitch);
    const sinP = Math.sin(state.pitch);

    const x1 = x * cosY - y * sinY;
    const y1 = x * sinY + y * cosY;
    const z1 = z;

    const y2 = y1 * cosP - z1 * sinP;
    const z2 = y1 * sinP + z1 * cosP;

    return {
      sx: cx + x1 * scale,
      sy: cy - z2 * scale,
      depth: y2
    };
  }

  function drawFlower3D(ctx, cx, cy, scale, Lz, T_top) {
    const wilt = Math.max(0, Math.min(1, (T_top - 55) / 90)); // 0=fresh, 1=wilted
    // Project calyx, blossom center, stem, and each petal in 3D space so the flower rotates naturally with yaw/pitch
    const calyx3D = { x: 0.004, y: 0.0, z: Lz + 0.003 };
    const blossom3D = { x: -0.011, y: -0.002, z: Lz + 0.011 - wilt * 0.005 };
    const stemEnd3D = { x: 0.044, y: 0.006, z: Lz + 0.002 };
    const leafCtrl3D = { x: 0.024, y: -0.009, z: Lz + 0.006 };

    const calyx = project3D(calyx3D.x, calyx3D.y, calyx3D.z, cx, cy, scale);
    const blossom = project3D(blossom3D.x, blossom3D.y, blossom3D.z, cx, cy, scale);
    const stemEnd = project3D(stemEnd3D.x, stemEnd3D.y, stemEnd3D.z, cx, cy, scale);
    const leafCtrl = project3D(leafCtrl3D.x, leafCtrl3D.y, leafCtrl3D.z, cx, cy, scale);
    const shadowPos = project3D(-0.002, 0.0, Lz + 0.001, cx, cy, scale);

    ctx.save();
    // Soft shadow on aerogel top
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.beginPath();
    ctx.ellipse(shadowPos.sx, shadowPos.sy, 38, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Green stem starting directly from calyx in 3D
    ctx.strokeStyle = wilt > 0.65 ? '#78716c' : '#3f6212';
    ctx.lineWidth = 6.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(calyx.sx, calyx.sy);
    ctx.quadraticCurveTo(
      (calyx.sx + stemEnd.sx) * 0.5,
      (calyx.sy + stemEnd.sy) * 0.5 + 3,
      stemEnd.sx,
      stemEnd.sy
    );
    ctx.stroke();

    // Leaf attached to stem in 3D
    ctx.fillStyle = wilt > 0.65 ? '#78716c' : '#4d7c0f';
    ctx.beginPath();
    ctx.moveTo((calyx.sx + stemEnd.sx) * 0.35, (calyx.sy + stemEnd.sy) * 0.35);
    ctx.quadraticCurveTo(leafCtrl.sx, leafCtrl.sy - 8, stemEnd.sx * 0.92 + calyx.sx * 0.08, stemEnd.sy);
    ctx.quadraticCurveTo(leafCtrl.sx, leafCtrl.sy + 6, (calyx.sx + stemEnd.sx) * 0.35, (calyx.sy + stemEnd.sy) * 0.35);
    ctx.fill();

    // Receptacle / Calyx bridging stem directly into blossom in 3D
    const dx = blossom.sx - calyx.sx;
    const dy = blossom.sy - calyx.sy;
    const lenC = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / lenC;
    const ny = dx / lenC;
    ctx.fillStyle = wilt > 0.65 ? '#57534e' : '#65a30d';
    ctx.beginPath();
    ctx.moveTo(calyx.sx + nx * 3.5, calyx.sy + ny * 3.5);
    ctx.lineTo(calyx.sx - nx * 3.5, calyx.sy - ny * 3.5);
    ctx.lineTo(blossom.sx - nx * 7, blossom.sy - ny * 7);
    ctx.lineTo(blossom.sx + nx * 7, blossom.sy + ny * 7);
    ctx.closePath();
    ctx.fill();

    // 3D Petals projected around blossom3D so they rotate with yaw & pitch
    const numPetals = 7;
    const petalItems = [];
    for (let p = 0; p < numPetals; p++) {
      const ang = (p / numPetals) * Math.PI * 2;
      const r3d = 0.011 * (1 - wilt * 0.22);
      const px3d = blossom3D.x + Math.cos(ang) * r3d;
      const py3d = blossom3D.y + Math.sin(ang) * r3d;
      const pz3d = blossom3D.z + (0.004 + Math.sin(ang * 2) * 0.0015) * (1 - wilt * 0.5);
      const tip = project3D(px3d, py3d, pz3d, cx, cy, scale);
      petalItems.push({ tip, ang });
    }
    // Sort petals back-to-front by 3D depth
    petalItems.sort((a, b) => b.tip.depth - a.tip.depth);

    petalItems.forEach(({ tip }) => {
      const mx = (blossom.sx + tip.sx) * 0.5;
      const my = (blossom.sy + tip.sy) * 0.5;
      const pLen = Math.max(16, Math.hypot(tip.sx - blossom.sx, tip.sy - blossom.sy) * 0.85);
      const pWid = 13 * (1 - wilt * 0.18);
      const rotAng = Math.atan2(tip.sy - blossom.sy, tip.sx - blossom.sx);

      const pGrad = ctx.createRadialGradient(blossom.sx, blossom.sy, 2, mx, my, pLen);
      if (wilt > 0.65) {
        pGrad.addColorStop(0, '#450a0a');
        pGrad.addColorStop(1, '#7f1d1d');
      } else {
        pGrad.addColorStop(0, '#991b1b');
        pGrad.addColorStop(0.55, '#ef4444');
        pGrad.addColorStop(1, '#fb7185');
      }
      ctx.fillStyle = pGrad;
      ctx.strokeStyle = wilt > 0.65 ? '#450a0a' : '#b91c1c';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(mx, my, pLen, pWid, rotAng, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    // 3D Pistil / stamens
    const stam1 = project3D(blossom3D.x - 0.004, blossom3D.y - 0.002, blossom3D.z + 0.008, cx, cy, scale);
    const stam2 = project3D(blossom3D.x - 0.001, blossom3D.y + 0.003, blossom3D.z + 0.007, cx, cy, scale);
    ctx.strokeStyle = wilt > 0.65 ? '#78350f' : '#fef08a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(blossom.sx, blossom.sy);
    ctx.lineTo(stam1.sx, stam1.sy);
    ctx.moveTo(blossom.sx, blossom.sy);
    ctx.lineTo(stam2.sx, stam2.sy);
    ctx.stroke();

    ctx.fillStyle = wilt > 0.65 ? '#451a03' : '#facc15';
    ctx.beginPath();
    ctx.arc(stam1.sx, stam1.sy, 2.5, 0, Math.PI * 2);
    ctx.arc(stam2.sx, stam2.sy, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawBurnerAndFlame(ctx, cx, cy, scale) {
    const nozTop = project3D(0, 0, -0.046, cx, cy, scale);
    const nozBot = project3D(0, 0, -0.076, cx, cy, scale);
    const imp = project3D(0, 0, -0.001, cx, cy, scale);

    ctx.save();
    // Burner brass/steel barrel
    const barrelGrad = ctx.createLinearGradient(nozTop.sx - 9, 0, nozTop.sx + 9, 0);
    barrelGrad.addColorStop(0, '#334155');
    barrelGrad.addColorStop(0.45, '#64748b');
    barrelGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = barrelGrad;
    ctx.fillRect(nozTop.sx - 8, nozTop.sy, 16, nozBot.sy - nozTop.sy);
    ctx.fillStyle = '#475569';
    ctx.fillRect(nozTop.sx - 10, nozTop.sy - 2, 20, 7);

    // 1/f fluctuation (pink noise) for vivid, natural non-periodic Bunsen jet flame flicker
    const flickX = pinkX.smooth * 18.0;
    const flickY = pinkY.smooth * 22.0;
    const flickSpread = pinkS.smooth * 12.0;
    const jetSpread = 24 + state.uJet * 3.8 + flickSpread;

    // 1. Soft outer flame glow & radial impingement sheet
    const outerGrad = ctx.createLinearGradient(nozTop.sx, nozTop.sy, imp.sx, imp.sy);
    outerGrad.addColorStop(0, 'rgba(37, 99, 235, 0.78)');
    outerGrad.addColorStop(0.55, 'rgba(56, 189, 248, 0.55)');
    outerGrad.addColorStop(0.88, 'rgba(251, 146, 60, 0.52)');
    outerGrad.addColorStop(1, 'rgba(249, 115, 22, 0.15)');
    ctx.fillStyle = outerGrad;
    ctx.beginPath();
    ctx.moveTo(nozTop.sx - 8, nozTop.sy);
    ctx.quadraticCurveTo(nozTop.sx - 11 + flickX * 0.45, (nozTop.sy + imp.sy) * 0.5, imp.sx - jetSpread + flickX * 0.3, imp.sy + 2);
    ctx.lineTo(imp.sx + jetSpread + flickX * 0.3, imp.sy + 2);
    ctx.quadraticCurveTo(nozTop.sx + 11 + flickX * 0.45, (nozTop.sy + imp.sy) * 0.5, nozTop.sx + 8, nozTop.sy);
    ctx.closePath();
    ctx.fill();

    // 2. Crisp inner blue Bunsen cone (1/f flicker)
    const innerTipY = nozTop.sy - (nozTop.sy - imp.sy) * (0.62 + (state.uJet / 16)) + flickY;
    const innerGrad = ctx.createLinearGradient(nozTop.sx, nozTop.sy, nozTop.sx, innerTipY);
    innerGrad.addColorStop(0, 'rgba(29, 78, 216, 0.95)');
    innerGrad.addColorStop(0.6, 'rgba(59, 130, 246, 0.90)');
    innerGrad.addColorStop(1, 'rgba(125, 211, 252, 0.75)');
    ctx.fillStyle = innerGrad;
    ctx.beginPath();
    ctx.moveTo(nozTop.sx - 6, nozTop.sy);
    ctx.quadraticCurveTo(nozTop.sx - 2 + flickX * 0.35, (nozTop.sy + innerTipY) * 0.5, nozTop.sx + flickX * 0.85, innerTipY);
    ctx.quadraticCurveTo(nozTop.sx + 2 + flickX * 0.35, (nozTop.sy + innerTipY) * 0.5, nozTop.sx + 6, nozTop.sy);
    ctx.closePath();
    ctx.fill();

    // 3. Hot orange stagnation glow directly under the aerogel center
    const stagGrad = ctx.createRadialGradient(imp.sx, imp.sy + 2, 2, imp.sx, imp.sy + 4, jetSpread * 1.25);
    stagGrad.addColorStop(0, 'rgba(255, 237, 213, 0.85)');
    stagGrad.addColorStop(0.4, 'rgba(251, 146, 60, 0.55)');
    stagGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = stagGrad;
    ctx.beginPath();
    ctx.ellipse(imp.sx, imp.sy + 3, jetSpread * 1.25, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // 4. Smooth CFD Streamline Ribbons (only subtle in surface mode, prominent in cfd mode)
    const showStream = state.viewMode === 'cfd' ? 0.65 : 0.22;
    state.streamlines.forEach(s => {
      ctx.beginPath();
      const steps = 14;
      for (let k = 0; k <= steps; k++) {
        const u = k / steps;
        const r = 0.005 * s.rFrac + Math.pow(u, 2.2) * 0.056;
        const z = -0.045 + (1 - Math.pow(1 - u, 2.1)) * 0.042;
        const pt = project3D(r * Math.cos(s.angle), r * Math.sin(s.angle), z, cx, cy, scale);
        if (k === 0) ctx.moveTo(pt.sx, pt.sy);
        else ctx.lineTo(pt.sx, pt.sy);
      }
      ctx.strokeStyle = `rgba(56, 189, 248, ${showStream})`;
      ctx.lineWidth = state.viewMode === 'cfd' ? 1.8 : 1.1;
      ctx.stroke();
    });

    ctx.restore();
  }

  function draw3DView() {
    const W = view3dCanvas.width;
    const H = view3dCanvas.height;
    const ctx = ctx3d;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fcfdf9';
    ctx.fillRect(0, 0, W, H);

    const cx = W * 0.48;
    const cy = H * 0.52;
    const scale = 2950;
    const Lz = state.thicknessMm / 1000;
    const halfX = LX * 0.5;
    const halfY = LY * 0.5;

    // 1. Burner & Realistic Jet Flame
    drawBurnerAndFlame(ctx, cx, cy, scale);

    // 2. 3D Aerogel / Material Block Cells
    const quads = [];
    const sliceJ = state.sliceYIdx;
    const tMaxScale = getFieldMaxTemp();

    if (state.viewMode === 'slice') {
      // Draw Y = sliceJ vertical internal slice + semi-transparent bottom
      for (let k = 0; k < NZ - 1; k++) {
        for (let i = 0; i < NX - 1; i++) {
          const x0 = (i / (NX - 1) - 0.5) * LX;
          const x1 = ((i + 1) / (NX - 1) - 0.5) * LX;
          const y0 = (sliceJ / (NY - 1) - 0.5) * LY;
          const z0 = (k / (NZ - 1)) * Lz;
          const z1 = ((k + 1) / (NZ - 1)) * Lz;
          const Tavg = 0.25 * (
            state.T[idx(i, sliceJ, k)] + state.T[idx(i + 1, sliceJ, k)] +
            state.T[idx(i, sliceJ, k + 1)] + state.T[idx(i + 1, sliceJ, k + 1)]
          );
          const pts = [
            project3D(x0, y0, z0, cx, cy, scale),
            project3D(x1, y0, z0, cx, cy, scale),
            project3D(x1, y0, z1, cx, cy, scale),
            project3D(x0, y0, z1, cx, cy, scale)
          ];
          quads.push({ pts, depth: pts[0].depth, color: tempToColor(Tavg, 0.96, tMaxScale) });
        }
      }
      for (let j = 0; j < NY - 1; j++) {
        for (let i = 0; i < NX - 1; i++) {
          const x0 = (i / (NX - 1) - 0.5) * LX;
          const x1 = ((i + 1) / (NX - 1) - 0.5) * LX;
          const y0 = (j / (NY - 1) - 0.5) * LY;
          const y1 = ((j + 1) / (NY - 1) - 0.5) * LY;
          const Tavg = state.T[idx(i, j, 0)];
          const pts = [
            project3D(x0, y0, 0, cx, cy, scale),
            project3D(x1, y0, 0, cx, cy, scale),
            project3D(x1, y1, 0, cx, cy, scale),
            project3D(x0, y1, 0, cx, cy, scale)
          ];
          quads.push({ pts, depth: (pts[0].depth + pts[2].depth) * 0.5, color: tempToColor(Tavg, 0.55, tMaxScale) });
        }
      }
    } else {
      // Translucent outer shell + intersecting vertical X-Z & Y-Z center thermal planes
      // so the vertical & radial 3D temperature distribution inside the block is clearly visible from any angle!
      const isCfd = state.viewMode === 'cfd';
      const shellAlpha = isCfd ? 0.16 : 0.20;
      const midJ = Math.floor(NY / 2);
      const midI = Math.floor(NX / 2);

      // Vertical center X-Z slice (shows vertical heat penetration z=0..Lz)
      for (let k = 0; k < NZ - 1; k++) {
        for (let i = 0; i < NX - 1; i++) {
          const x0 = (i / (NX - 1) - 0.5) * LX;
          const x1 = ((i + 1) / (NX - 1) - 0.5) * LX;
          const y0 = 0;
          const z0 = (k / (NZ - 1)) * Lz;
          const z1 = ((k + 1) / (NZ - 1)) * Lz;
          const Tavg = 0.25 * (
            state.T[idx(i, midJ, k)] + state.T[idx(i + 1, midJ, k)] +
            state.T[idx(i, midJ, k + 1)] + state.T[idx(i + 1, midJ, k + 1)]
          );
          const pts = [
            project3D(x0, y0, z0, cx, cy, scale),
            project3D(x1, y0, z0, cx, cy, scale),
            project3D(x1, y0, z1, cx, cy, scale),
            project3D(x0, y0, z1, cx, cy, scale)
          ];
          quads.push({ pts, depth: (pts[0].depth + pts[2].depth) * 0.5, color: tempToColor(Tavg, 0.90, tMaxScale) });
        }
      }

      // Vertical center Y-Z slice (cross-axis vertical heat penetration)
      for (let k = 0; k < NZ - 1; k++) {
        for (let j = 0; j < NY - 1; j++) {
          const x0 = 0;
          const y0 = (j / (NY - 1) - 0.5) * LY;
          const y1 = ((j + 1) / (NY - 1) - 0.5) * LY;
          const z0 = (k / (NZ - 1)) * Lz;
          const z1 = ((k + 1) / (NZ - 1)) * Lz;
          const Tavg = 0.25 * (
            state.T[idx(midI, j, k)] + state.T[idx(midI, j + 1, k)] +
            state.T[idx(midI, j, k + 1)] + state.T[idx(midI, j + 1, k + 1)]
          );
          const pts = [
            project3D(x0, y0, z0, cx, cy, scale),
            project3D(x0, y1, z0, cx, cy, scale),
            project3D(x0, y1, z1, cx, cy, scale),
            project3D(x0, y0, z1, cx, cy, scale)
          ];
          quads.push({ pts, depth: (pts[0].depth + pts[2].depth) * 0.5, color: tempToColor(Tavg, 0.78, tMaxScale) });
        }
      }

      // Bottom face (k = 0)
      for (let j = 0; j < NY - 1; j++) {
        for (let i = 0; i < NX - 1; i++) {
          const x0 = (i / (NX - 1) - 0.5) * LX;
          const x1 = ((i + 1) / (NX - 1) - 0.5) * LX;
          const y0 = (j / (NY - 1) - 0.5) * LY;
          const y1 = ((j + 1) / (NY - 1) - 0.5) * LY;
          const Tavg = state.T[idx(i, j, 0)];
          const pts = [
            project3D(x0, y0, 0, cx, cy, scale),
            project3D(x1, y0, 0, cx, cy, scale),
            project3D(x1, y1, 0, cx, cy, scale),
            project3D(x0, y1, 0, cx, cy, scale)
          ];
          quads.push({ pts, depth: (pts[0].depth + pts[2].depth) * 0.5, color: tempToColor(Tavg, 0.72, tMaxScale) });
        }
      }

      // Top face (k = NZ-1)
      for (let j = 0; j < NY - 1; j++) {
        for (let i = 0; i < NX - 1; i++) {
          const x0 = (i / (NX - 1) - 0.5) * LX;
          const x1 = ((i + 1) / (NX - 1) - 0.5) * LX;
          const y0 = (j / (NY - 1) - 0.5) * LY;
          const y1 = ((j + 1) / (NY - 1) - 0.5) * LY;
          const Tavg = state.T[idx(i, j, NZ - 1)];
          const pts = [
            project3D(x0, y0, Lz, cx, cy, scale),
            project3D(x1, y0, Lz, cx, cy, scale),
            project3D(x1, y1, Lz, cx, cy, scale),
            project3D(x0, y1, Lz, cx, cy, scale)
          ];
          quads.push({ pts, depth: (pts[0].depth + pts[2].depth) * 0.5, color: tempToColor(Tavg, shellAlpha, tMaxScale) });
        }
      }

      // Outer Side faces
      const sideSpecs = [
        { fixed: 'y', val: -halfY, jIdx: 0 },
        { fixed: 'y', val: halfY, jIdx: NY - 1 },
        { fixed: 'x', val: -halfX, iIdx: 0 },
        { fixed: 'x', val: halfX, iIdx: NX - 1 }
      ];
      sideSpecs.forEach(sp => {
        if (sp.fixed === 'y') {
          for (let k = 0; k < NZ - 1; k++) {
            for (let i = 0; i < NX - 1; i++) {
              const x0 = (i / (NX - 1) - 0.5) * LX;
              const x1 = ((i + 1) / (NX - 1) - 0.5) * LX;
              const z0 = (k / (NZ - 1)) * Lz;
              const z1 = ((k + 1) / (NZ - 1)) * Lz;
              const Tavg = state.T[idx(i, sp.jIdx, k)];
              const pts = [
                project3D(x0, sp.val, z0, cx, cy, scale),
                project3D(x1, sp.val, z0, cx, cy, scale),
                project3D(x1, sp.val, z1, cx, cy, scale),
                project3D(x0, sp.val, z1, cx, cy, scale)
              ];
              quads.push({ pts, depth: (pts[0].depth + pts[2].depth) * 0.5, color: tempToColor(Tavg, shellAlpha, tMaxScale) });
            }
          }
        } else {
          for (let k = 0; k < NZ - 1; k++) {
            for (let j = 0; j < NY - 1; j++) {
              const y0 = (j / (NY - 1) - 0.5) * LY;
              const y1 = ((j + 1) / (NY - 1) - 0.5) * LY;
              const z0 = (k / (NZ - 1)) * Lz;
              const z1 = ((k + 1) / (NZ - 1)) * Lz;
              const Tavg = state.T[idx(sp.iIdx, j, k)];
              const pts = [
                project3D(sp.val, y0, z0, cx, cy, scale),
                project3D(sp.val, y1, z0, cx, cy, scale),
                project3D(sp.val, y1, z1, cx, cy, scale),
                project3D(sp.val, y0, z1, cx, cy, scale)
              ];
              quads.push({ pts, depth: (pts[0].depth + pts[2].depth) * 0.5, color: tempToColor(Tavg, shellAlpha, tMaxScale) });
            }
          }
        }
      });
    }

    // Painter's algorithm sort (far to near)
    quads.sort((a, b) => b.depth - a.depth);
    quads.forEach(q => {
      ctx.fillStyle = q.color;
      ctx.beginPath();
      ctx.moveTo(q.pts[0].sx, q.pts[0].sy);
      ctx.lineTo(q.pts[1].sx, q.pts[1].sy);
      ctx.lineTo(q.pts[2].sx, q.pts[2].sy);
      ctx.lineTo(q.pts[3].sx, q.pts[3].sy);
      ctx.closePath();
      ctx.fill();
    });

    // Wireframe Box Outline
    const corners = [
      project3D(-halfX, -halfY, 0, cx, cy, scale),
      project3D(halfX, -halfY, 0, cx, cy, scale),
      project3D(halfX, halfY, 0, cx, cy, scale),
      project3D(-halfX, halfY, 0, cx, cy, scale),
      project3D(-halfX, -halfY, Lz, cx, cy, scale),
      project3D(halfX, -halfY, Lz, cx, cy, scale),
      project3D(halfX, halfY, Lz, cx, cy, scale),
      project3D(-halfX, halfY, Lz, cx, cy, scale)
    ];
    const edges = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7]
    ];
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.45)';
    ctx.lineWidth = 1.2;
    edges.forEach(([a, b]) => {
      ctx.beginPath();
      ctx.moveTo(corners[a].sx, corners[a].sy);
      ctx.lineTo(corners[b].sx, corners[b].sy);
      ctx.stroke();
    });

    // 3. Flower on top center
    const ci = Math.floor(NX / 2);
    const cj = Math.floor(NY / 2);
    const TtopCenter = state.T[idx(ci, cj, NZ - 1)];
    const TmidCenter = state.T[idx(ci, cj, Math.floor(NZ / 2))];
    const TbotCenter = state.T[idx(ci, cj, 0)];
    drawFlower3D(ctx, cx, cy, scale, Lz, TtopCenter);

    // 4. Leader lines & numeric callouts directly on the 3D diagram
    const ptTop = project3D(-0.012, 0, Lz, cx, cy, scale);
    const ptMid = project3D(0, 0, Lz * 0.5, cx, cy, scale);
    const ptBot = project3D(0, 0, 0, cx, cy, scale);
    const ptJet = project3D(0, 0, -0.028, cx, cy, scale);

    drawCallout(ctx, ptTop.sx, ptTop.sy, 175, 86, `上面(花) T_top = ${TtopCenter.toFixed(1)} ℃`, '#0369a1');
    drawCallout(ctx, ptMid.sx, ptMid.sy, 610, 145, `内部中心 T_mid = ${TmidCenter.toFixed(1)} ℃`, '#d97706');
    drawCallout(ctx, ptBot.sx, ptBot.sy, 610, 268, `下面よどみ点 T_bot = ${TbotCenter.toFixed(1)} ℃`, '#dc2626');
    drawCallout(ctx, ptJet.sx, ptJet.sy, 175, 345, `噴流CFD: ${state.tFlame}℃ / ${state.uJet.toFixed(1)} m/s`, '#2563eb');

    // 5. Auto-scaled Colorbar Legend on right
    const barX = W - 46, barY = 34, barW = 14, barH = H - 72;
    for (let y = 0; y < barH; y++) {
      const Tbar = T_AMB + ((barH - y) / barH) * (tMaxScale - T_AMB);
      ctx.fillStyle = tempToColor(Tbar, 1, tMaxScale);
      ctx.fillRect(barX, barY + y, barW, 2);
    }
    ctx.strokeStyle = '#64748b';
    ctx.strokeRect(barX, barY, barW, barH);
    ctx.font = '700 10px monospace';
    ctx.fillStyle = '#1a2118';
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(tMaxScale)}℃`, barX - 4, barY + 8);
    ctx.fillText(`${Math.round((tMaxScale + T_AMB) * 0.5)}℃`, barX - 4, barY + barH * 0.5 + 3);
    ctx.fillText(`${T_AMB}℃`, barX - 4, barY + barH);

    // Labels
    ctx.font = '700 12px "Zen Maru Gothic", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1a2118';
    ctx.fillText(`試料: ${MATERIALS[state.material].name} (厚さ ${state.thicknessMm} mm)`, 14, 24);
    ctx.fillStyle = '#4a5748';
    ctx.font = '600 11px "Zen Maru Gothic", sans-serif';
    ctx.fillText('バーナー衝突噴流 CFD + 3D固体熱伝導', 14, 42);
  }

  // 2D Center Cross-Section (X-Z slice at Y = sliceYIdx) + Vertical T(z) profile
  function drawSectionView() {
    const W = sectionCanvas.width;
    const H = sectionCanvas.height;
    const ctx = ctxSec;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fcfdf9';
    ctx.fillRect(0, 0, W, H);

    // Left area: X-Z Cross-section
    const slabX = 48, slabW = 460;
    const slabBotY = 175;
    const slabH = Math.max(36, (state.thicknessMm / 40) * 105);
    const slabTopY = slabBotY - slabH;

    // Burner below
    const midX = slabX + slabW / 2;
    ctx.fillStyle = '#475569';
    ctx.fillRect(midX - 10, 224, 20, 32);

    // CFD Jet Plume
    const jetGrad = ctx.createRadialGradient(midX, slabBotY + 12, 4, midX, slabBotY + 15, 130);
    jetGrad.addColorStop(0, 'rgba(37, 99, 235, 0.85)');
    jetGrad.addColorStop(0.45, 'rgba(56, 189, 248, 0.55)');
    jetGrad.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = jetGrad;
    ctx.beginPath();
    ctx.moveTo(midX - 10, 224);
    ctx.lineTo(midX - 140, slabBotY);
    ctx.lineTo(midX + 140, slabBotY);
    ctx.lineTo(midX + 10, 224);
    ctx.closePath();
    ctx.fill();

    // Aerogel X-Z cells (using auto-scaled colorbar)
    const tMaxScale = getFieldMaxTemp();
    const j = state.sliceYIdx;
    const cw = slabW / (NX - 1);
    const ch = slabH / (NZ - 1);
    for (let k = 0; k < NZ - 1; k++) {
      for (let i = 0; i < NX - 1; i++) {
        const Tcell = state.T[idx(i, j, k)];
        ctx.fillStyle = tempToColor(Tcell, 0.96, tMaxScale);
        const cx = slabX + i * cw;
        const cy = slabBotY - (k + 1) * ch;
        ctx.fillRect(cx, cy, cw + 0.8, ch + 0.8);
      }
    }
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(slabX, slabTopY, slabW, slabH);

    // Center axis (z-axis) drawn as a dashed centerline through the burner & slab
    ctx.save();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(midX, slabTopY - 24);
    ctx.lineTo(midX, 224);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '700 10px "Zen Maru Gothic", sans-serif';
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'center';
    ctx.fillText('中心軸 (z)', midX, slabTopY - 28);
    ctx.restore();

    // Callouts with leader lines on X-Z section
    const ci = Math.floor(NX / 2);
    const cj = Math.floor(NY / 2);
    const TbotC = state.T[idx(ci, cj, 0)];
    const TtopC = state.T[idx(ci, cj, NZ - 1)];
    drawCallout(ctx, midX, slabTopY + 2, midX + 95, slabTopY - 22, `上面 T_top = ${TtopC.toFixed(1)} ℃`, '#0369a1');
    drawCallout(ctx, midX, slabBotY - 2, midX + 95, slabBotY + 28, `下面 T_bot = ${TbotC.toFixed(1)} ℃`, '#dc2626');

    // Axis labels for X-Z slice
    ctx.font = '700 11px "Zen Maru Gothic", sans-serif';
    ctx.fillStyle = '#1a2118';
    ctx.textAlign = 'left';
    ctx.fillText(`X-Z 断面温度分布 (Y断面 #${j + 1}/${NY})`, slabX, 22);
    ctx.fillStyle = '#0369a1';
    ctx.fillText('上面（花）', slabX + 6, slabTopY - 6);
    ctx.fillStyle = '#c2410c';
    ctx.fillText('下面（バーナー加熱面）', slabX + 6, slabBotY + 14);

    // Right area: Vertical Temperature Profile T(z) at center (x=0, y=0)
    const pX = 550, pY = 34, pW = W - pX - 24, pH = H - 64;
    ctx.fillStyle = '#f9f6ee';
    ctx.fillRect(pX, pY, pW, pH);
    ctx.strokeStyle = '#cbd5e1';
    ctx.strokeRect(pX, pY, pW, pH);

    // Dotted connecting lines: slab top -> graph top edge, slab bottom -> graph bottom edge
    ctx.save();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(slabX + slabW, slabTopY);
    ctx.lineTo(pX, pY);
    ctx.moveTo(slabX + slabW, slabBotY);
    ctx.lineTo(pX, pY + pH);
    ctx.stroke();
    ctx.setLineDash([]);
    // Small anchor dots at endpoints
    ctx.fillStyle = '#0369a1';
    ctx.beginPath();
    ctx.arc(slabX + slabW, slabTopY, 3, 0, Math.PI * 2);
    ctx.arc(pX, pY, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(slabX + slabW, slabBotY, 3, 0, Math.PI * 2);
    ctx.arc(pX, pY + pH, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    for (let k = 0; k < NZ; k++) {
      const Tk = state.T[idx(ci, cj, k)];
      const px = pX + ((Tk - T_AMB) / Math.max(100, state.tFlame - T_AMB)) * pW;
      const py = pY + pH - (k / (NZ - 1)) * pH;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = '#ea580c';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.font = '700 11px "Zen Maru Gothic", sans-serif';
    ctx.fillStyle = '#1a2118';
    ctx.textAlign = 'center';
    ctx.fillText('中心軸 z 方向温度分布 T(z)', pX + pW / 2, 20);
    ctx.font = '600 10px monospace';
    ctx.fillStyle = '#4a5748';
    ctx.textAlign = 'left';
    ctx.fillText(`${T_AMB}℃`, pX, pY + pH + 14);
    ctx.textAlign = 'right';
    ctx.fillText(`${state.tFlame}℃`, pX + pW, pY + pH + 14);
  }

  function updateKPIs() {
    const ci = Math.floor(NX / 2);
    const cj = Math.floor(NY / 2);
    const Tbot = state.T[idx(ci, cj, 0)];
    const Ttop = state.T[idx(ci, cj, NZ - 1)];
    const Tmid = state.T[idx(ci, cj, Math.floor(NZ / 2))];
    const { kEff, Kn } = getEffectiveK(Tmid);

    kpiTbot.textContent = `${Tbot.toFixed(1)} ℃`;
    kpiTtop.textContent = `${Ttop.toFixed(1)} ℃`;
    kpiKeff.textContent = `${kEff.toFixed(4)} W/(m·K)`;
    kpiKn.textContent = MATERIALS[state.material].useKnudsen ? `Kn = ${Kn.toFixed(2)}` : '緻密/マクロ空隙';
    simTimeBadge.textContent = `経過時間 t = ${state.simTime.toFixed(1)} s`;

    if (Ttop < 45) {
      flowerStatus.className = 'flower-status';
      flowerStatus.textContent = `🌸 花の状態：安全（上面 ${Ttop.toFixed(1)} ℃ — 超断熱により生花を維持）`;
    } else if (Ttop < 80) {
      flowerStatus.className = 'flower-status warn';
      flowerStatus.textContent = `🥀 花の状態：注意（上面 ${Ttop.toFixed(1)} ℃ — 昇温によりしおれ始め）`;
    } else {
      flowerStatus.className = 'flower-status danger';
      flowerStatus.textContent = `🔥 花の状態：焼損（上面 ${Ttop.toFixed(1)} ℃ — 断熱不足で加熱損傷）`;
    }
  }

  function syncLabels() {
    flameVal.textContent = `${state.tFlame} ℃`;
    jetVal.textContent = `${state.uJet.toFixed(1)} m/s`;
    thickVal.textContent = `${state.thicknessMm} mm`;
    poreVal.textContent = `${state.poreNm} nm`;
    sliceVal.textContent = `#${state.sliceYIdx + 1} / ${NY}`;
  }

  // Event Listeners
  matBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      matBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.material = btn.dataset.mat;
      resetField();
    });
  });

  viewTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      viewTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      state.viewMode = tab.dataset.mode;
    });
  });

  flameSlider.addEventListener('input', () => { state.tFlame = Number(flameSlider.value); syncLabels(); });
  jetSlider.addEventListener('input', () => { state.uJet = Number(jetSlider.value); syncLabels(); });
  thickSlider.addEventListener('input', () => { state.thicknessMm = Number(thickSlider.value); syncLabels(); });
  poreSlider.addEventListener('input', () => { state.poreNm = Number(poreSlider.value); syncLabels(); });
  sliceSlider.addEventListener('input', () => { state.sliceYIdx = Number(sliceSlider.value); syncLabels(); });

  btnPlayPause.addEventListener('click', () => {
    state.running = !state.running;
    btnPlayPause.textContent = state.running ? '⏸ 停止' : '▶ 再生';
  });

  btnReset.addEventListener('click', () => {
    resetField();
    state.yaw = -0.62;
    state.pitch = 0.44;
  });

  btnTheory.addEventListener('click', () => theoryModal.classList.add('open'));
  btnCloseTheory.addEventListener('click', () => theoryModal.classList.remove('open'));
  theoryModal.addEventListener('click', (e) => {
    if (e.target === theoryModal) theoryModal.classList.remove('open');
  });

  // 3D Mouse Drag Orbit
  view3dCanvas.addEventListener('pointerdown', (e) => {
    state.dragging = true;
    state.lastMouse = { x: e.clientX, y: e.clientY };
    view3dCanvas.setPointerCapture(e.pointerId);
  });

  view3dCanvas.addEventListener('pointermove', (e) => {
    if (!state.dragging) return;
    const dx = e.clientX - state.lastMouse.x;
    const dy = e.clientY - state.lastMouse.y;
    state.lastMouse = { x: e.clientX, y: e.clientY };
    state.yaw += dx * 0.009;
    state.pitch = Math.max(0.05, Math.min(1.25, state.pitch + dy * 0.008));
  });

  view3dCanvas.addEventListener('pointerup', () => {
    state.dragging = false;
  });

  // Nanostructure & Knudsen Gas Molecules View
  const airMolecules = Array.from({ length: 14 }, (_, idx) => ({
    x: 65 + (idx * 37) % 210,
    y: 55 + (idx * 53) % 110,
    vx: ((idx % 2 === 0 ? 1 : -1) * (28 + (idx % 5) * 9)),
    vy: (((idx % 3) - 1 || 1) * (24 + (idx % 4) * 8))
  }));

  function draw3DSphere(ctx, x, y, r, hue = 'aerogel') {
    const g = ctx.createRadialGradient(x - r * 0.32, y - r * 0.32, r * 0.12, x, y, r);
    if (hue === 'aerogel') {
      g.addColorStop(0, '#f0f9ff');
      g.addColorStop(0.45, '#99c2c9');
      g.addColorStop(1, '#476b73');
    } else {
      g.addColorStop(0, '#f8fafc');
      g.addColorStop(0.5, '#94a3b8');
      g.addColorStop(1, '#475569');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.28)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  function drawDimArrow(ctx, x1, y1, x2, y2, color = '#1a2118') {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const head = 6;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    for (const [tx, ty, a] of [[x2, y2, ang], [x1, y1, ang + Math.PI]]) {
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - head * Math.cos(a - 0.45), ty - head * Math.sin(a - 0.45));
      ctx.lineTo(tx - head * Math.cos(a + 0.45), ty - head * Math.sin(a + 0.45));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawNanostructure(dt) {
    if (!ctxNano) return;
    const W = nanoCanvas.width;
    const H = nanoCanvas.height;
    const ctx = ctxNano;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fcfdf9';
    ctx.fillRect(0, 0, W, H);

    const mat = state.material;
    if (mat === 'aerogel') {
      // Scale vertical pore gap visually with state.poreNm (5..100 nm)
      const gapOffset = Math.max(-12, Math.min(18, (state.poreNm - 25) * 0.25));

      // Pearl-necklace SiO2 chains (matching reference diagram)
      const topChain = [
        [36, 76], [56, 56], [82, 42], [110, 32], [138, 28], [166, 36], [190, 50],
        [152, 60], [122, 62], [92, 68], [62, 76], [184, 72], [216, 66], [248, 56],
        [278, 50], [304, 64], [312, 86], [234, 34], [254, 22]
      ];
      const botChain = [
        [28, 134], [48, 156], [74, 174], [104, 182], [134, 178], [162, 172],
        [192, 168], [224, 168], [256, 174], [288, 184], [310, 192]
      ];
      const bridges = [
        [86, 94, 8], [102, 112, 8], [116, 132, 9], [126, 152, 9],
        [188, 92, 8], [178, 114, 9], [166, 136, 9], [154, 156, 10]
      ];

      // Animate air molecules trapped inside the nanopore
      airMolecules.forEach(m => {
        if (state.running) {
          m.x += m.vx * dt;
          m.y += m.vy * dt;
          if (m.x < 45 || m.x > 295) m.vx *= -1;
          const yTopBound = 76 - gapOffset * 0.4;
          const yBotBound = 162 + gapOffset * 0.4;
          if (m.y < yTopBound || m.y > yBotBound) m.vy *= -1;
          m.y = Math.max(yTopBound, Math.min(yBotBound, m.y));
        }
        ctx.fillStyle = 'rgba(2, 132, 199, 0.55)';
        ctx.beginPath();
        ctx.arc(m.x, m.y, 2.4, 0, Math.PI * 2);
        ctx.fill();
      });

      // Draw back bridge beads, then top & bottom chains
      bridges.forEach(([bx, by, br]) => draw3DSphere(ctx, bx, by, br, 'aerogel'));
      topChain.forEach(([x, y]) => draw3DSphere(ctx, x, y - gapOffset * 0.35, 13, 'aerogel'));
      botChain.forEach(([x, y]) => draw3DSphere(ctx, x, y + gapOffset * 0.35, 13, 'aerogel'));

      // Dimension arrows & Japanese labels matching user's diagram
      const arrowX = 205;
      const yA = 74 - gapOffset * 0.35;
      const yB = 166 + gapOffset * 0.35;
      drawDimArrow(ctx, arrowX, yA, arrowX, yB, '#1a2118');

      ctx.font = '700 12px "Zen Maru Gothic", sans-serif';
      ctx.fillStyle = '#1a2118';
      ctx.textAlign = 'left';
      ctx.fillText('空隙間隔', arrowX + 12, (yA + yB) * 0.5 - 4);
      ctx.fillStyle = '#0369a1';
      ctx.fillText(`${state.poreNm} nm (標準50〜60nm)`, arrowX + 12, (yA + yB) * 0.5 + 13);

      // SiO2 particle diameter arrow
      const px = 104;
      const py = 182 + gapOffset * 0.35;
      drawDimArrow(ctx, px - 13, py, px + 13, py, '#1a2118');
      ctx.fillStyle = '#1a2118';
      ctx.textAlign = 'center';
      ctx.fillText('SiO₂ 粒子径  2〜3 nm', px + 18, 222);

      // Left zoom-in indicator arrow
      ctx.fillStyle = '#e0f2fe';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(4, 102);
      ctx.lineTo(18, 102);
      ctx.lineTo(18, 94);
      ctx.lineTo(30, 110);
      ctx.lineTo(18, 126);
      ctx.lineTo(18, 118);
      ctx.lineTo(4, 118);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (mat === 'glasswool') {
      // Micro-scale glass fibers with large pores (>> 68 nm, no Knudsen suppression)
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(20, 35 + i * 32);
        ctx.lineTo(320, 55 + ((i * 47) % 140));
        ctx.stroke();
      }
      ctx.font = '700 12px "Zen Maru Gothic", sans-serif';
      ctx.fillStyle = '#1a2118';
      ctx.textAlign = 'center';
      ctx.fillText('グラスウール繊維構造（空隙 μm オーダー）', W / 2, H - 14);
    } else {
      // Dense solid (Glass or Aluminum)
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 11; c++) {
          draw3DSphere(ctx, 42 + c * 25 + (r % 2) * 12, 36 + r * 26, 12, 'dense');
        }
      }
      ctx.font = '700 12px "Zen Maru Gothic", sans-serif';
      ctx.fillStyle = '#1a2118';
      ctx.textAlign = 'center';
      ctx.fillText(`${MATERIALS[mat].name}（空隙なし緻密構造・固体伝熱支配）`, W / 2, H - 14);
    }
  }

  function animate(now) {
    const dt = Math.min(0.05, (now - state.lastTime) / 1000);
    state.lastTime = now;

    if (state.running) {
      stepThermal3D(dt);
    }
    stepJetParticles(dt);

    draw3DView();
    drawSectionView();
    drawNanostructure(dt);
    updateKPIs();

    requestAnimationFrame(animate);
  }

  resetField();
  initJetParticles();
  syncLabels();
  requestAnimationFrame(animate);
})();
