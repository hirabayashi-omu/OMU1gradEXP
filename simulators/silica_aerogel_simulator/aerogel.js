(() => {
  'use strict';

  const view3dCanvas = document.getElementById('view3dCanvas');
  const ctx3d = view3dCanvas.getContext('2d');
  const sectionCanvas = document.getElementById('sectionCanvas');
  const ctxSec = sectionCanvas.getContext('2d');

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
    yaw: -0.62,
    pitch: 0.44,
    dragging: false,
    lastMouse: { x: 0, y: 0 },
    T: new Float32Array(NX * NY * NZ),
    Tnext: new Float32Array(NX * NY * NZ),
    particles: [],
    lastTime: performance.now()
  };

  function idx(i, j, k) {
    return (k * NY + j) * NX + i;
  }

  function resetField() {
    state.T.fill(T_AMB);
    state.Tnext.fill(T_AMB);
    state.simTime = 0;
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

    // Accelerated physical time for educational observation (1 real sec = ~6 sim sec, scaled for Al)
    const { kEff: kRef } = getEffectiveK(300);
    const alphaRef = kRef / (mat.rho * mat.cp);
    const invDx2 = 1 / (dx * dx);
    const invDy2 = 1 / (dy * dy);
    const invDz2 = 1 / (dz * dz);

    // Stability limit dt <= 0.45 / (alpha * (1/dx^2 + 1/dy^2 + 1/dz^2))
    const dtStable = 0.38 / (alphaRef * (invDx2 + invDy2 + invDz2));
    const targetSimDt = dtReal * 8.0; // 8x real-time
    const subSteps = Math.min(40, Math.max(1, Math.ceil(targetSimDt / dtStable)));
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

  // Jet CFD Particles (in physical coordinates: x in [-0.07, 0.07], y in [-0.07, 0.07], z in [-0.048, 0.002])
  function spawnJetParticle(randomProgress = false) {
    const angle = Math.random() * Math.PI * 2;
    const r0 = Math.random() * 0.0065;
    return {
      x: r0 * Math.cos(angle),
      y: r0 * Math.sin(angle),
      z: randomProgress ? -0.046 + Math.random() * 0.045 : -0.046,
      angle,
      life: randomProgress ? Math.random() : 0
    };
  }

  function initJetParticles() {
    state.particles = [];
    for (let i = 0; i < 110; i++) {
      state.particles.push(spawnJetParticle(true));
    }
  }

  function stepJetParticles(dt) {
    const H_gap = 0.046;
    state.particles.forEach(p => {
      if (!state.running) return;
      const r = Math.hypot(p.x, p.y);
      // Impinging jet velocity field: upward near nozzle, deflecting radially as z -> 0
      const zNorm = Math.max(0, Math.min(1, (p.z + H_gap) / H_gap)); // 0 at nozzle, 1 at slab bottom
      const uz = state.uJet * 0.022 * (1 - Math.pow(zNorm, 2.2));
      const ur = state.uJet * 0.026 * Math.pow(zNorm, 1.5) * (0.4 + 0.6 * Math.min(1, r / 0.02));

      p.z += uz * dt;
      p.x += ur * Math.cos(p.angle) * dt;
      p.y += ur * Math.sin(p.angle) * dt;
      p.life += dt * 1.4;

      if (Math.hypot(p.x, p.y) > 0.075 || p.z > 0.001 || p.life > 1.35) {
        Object.assign(p, spawnJetParticle(false));
      }
    });
  }

  // Thermal colormap (Cool Aerogel Blue -> Cyan -> Yellow -> Orange -> White-Hot Red)
  function tempToColor(T_C, alpha = 1) {
    const t = Math.max(0, Math.min(1, (T_C - 22) / Math.max(200, state.tFlame - 22)));
    let r, g, b;
    if (t < 0.25) {
      const u = t / 0.25;
      r = Math.round(56 + u * 20);
      g = Math.round(189 + u * 45);
      b = Math.round(248 - u * 40);
    } else if (t < 0.55) {
      const u = (t - 0.25) / 0.30;
      r = Math.round(76 + u * 179);
      g = Math.round(234 - u * 30);
      b = Math.round(208 - u * 165);
    } else if (t < 0.82) {
      const u = (t - 0.55) / 0.27;
      r = 255;
      g = Math.round(204 - u * 124);
      b = Math.round(43 - u * 30);
    } else {
      const u = (t - 0.82) / 0.18;
      r = Math.round(255 - u * 30);
      g = Math.round(80 - u * 55);
      b = Math.round(13 + u * 12);
    }
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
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
    const base = project3D(0, 0, Lz + 0.002, cx, cy, scale);
    const stemTip = project3D(0.018, 0.006, Lz + 0.005 * (1 - wilt * 0.5), cx, cy, scale);

    ctx.save();
    // Green stem
    ctx.strokeStyle = wilt > 0.6 ? '#78716c' : '#4d7c0f';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(base.sx, base.sy);
    ctx.lineTo(stemTip.sx, stemTip.sy);
    ctx.stroke();

    // Red petals around blossom center
    const blossom = project3D(-0.004, -0.002, Lz + 0.013 - wilt * 0.006, cx, cy, scale);
    const numPetals = 6;
    for (let p = 0; p < numPetals; p++) {
      const ang = (p / numPetals) * Math.PI * 2 + 0.3;
      const pr = (13 - wilt * 4);
      const px = blossom.sx + Math.cos(ang) * pr * 0.72;
      const py = blossom.sy + Math.sin(ang) * pr * 0.55;
      ctx.fillStyle = wilt > 0.7 ? '#7f1d1d' : (p % 2 === 0 ? '#ef4444' : '#dc2626');
      ctx.strokeStyle = '#991b1b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(px, py, pr * 0.68, pr * 0.48, ang, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Center stamen
    ctx.fillStyle = wilt > 0.7 ? '#451a03' : '#facc15';
    ctx.beginPath();
    ctx.arc(blossom.sx, blossom.sy, 4, 0, Math.PI * 2);
    ctx.fill();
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
    const cy = H * 0.54;
    const scale = 2950;
    const Lz = state.thicknessMm / 1000;
    const halfX = LX * 0.5;
    const halfY = LY * 0.5;

    // 1. Burner Nozzle (underneath)
    const nozTop = project3D(0, 0, -0.046, cx, cy, scale);
    const nozBot = project3D(0, 0, -0.072, cx, cy, scale);
    ctx.save();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 16;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(nozBot.sx, nozBot.sy);
    ctx.lineTo(nozTop.sx, nozTop.sy);
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.ellipse(nozTop.sx, nozTop.sy, 11, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Burner Flame Core Cone
    const imp = project3D(0, 0, -0.001, cx, cy, scale);
    const flameGrad = ctx.createLinearGradient(nozTop.sx, nozTop.sy, imp.sx, imp.sy);
    flameGrad.addColorStop(0, 'rgba(37, 99, 235, 0.92)');
    flameGrad.addColorStop(0.55, 'rgba(56, 189, 248, 0.75)');
    flameGrad.addColorStop(1, 'rgba(251, 146, 60, 0.65)');
    ctx.fillStyle = flameGrad;
    ctx.beginPath();
    ctx.moveTo(nozTop.sx - 9, nozTop.sy);
    ctx.lineTo(imp.sx - 20, imp.sy);
    ctx.lineTo(imp.sx + 20, imp.sy);
    ctx.lineTo(nozTop.sx + 9, nozTop.sy);
    ctx.closePath();
    ctx.fill();

    // CFD Jet Particles
    state.particles.forEach(p => {
      const pt = project3D(p.x, p.y, p.z, cx, cy, scale);
      const r = Math.hypot(p.x, p.y);
      ctx.fillStyle = r < 0.015 ? 'rgba(59, 130, 246, 0.85)' : 'rgba(249, 115, 22, 0.7)';
      ctx.beginPath();
      ctx.arc(pt.sx, pt.sy, state.viewMode === 'cfd' ? 3.2 : 2.3, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();

    // 2. 3D Aerogel / Material Block Cells
    const quads = [];
    const sliceJ = state.sliceYIdx;

    if (state.viewMode === 'slice') {
      // Draw Y = sliceJ vertical internal slice + back half outline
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
          quads.push({ pts, depth: pts[0].depth, color: tempToColor(Tavg, 0.94) });
        }
      }
      // Also draw bottom surface cells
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
          const avgD = (pts[0].depth + pts[2].depth) * 0.5;
          quads.push({ pts, depth: avgD, color: tempToColor(Tavg, 0.42) });
        }
      }
    } else {
      const alphaSurf = state.viewMode === 'cfd' ? 0.48 : 0.88;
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
          quads.push({ pts, depth: (pts[0].depth + pts[2].depth) * 0.5, color: tempToColor(Tavg, alphaSurf) });
        }
      }
      // Front/Side faces (visible based on yaw)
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
              quads.push({ pts, depth: (pts[0].depth + pts[2].depth) * 0.5, color: tempToColor(Tavg, alphaSurf) });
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
              quads.push({ pts, depth: (pts[0].depth + pts[2].depth) * 0.5, color: tempToColor(Tavg, alphaSurf) });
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
    const TtopCenter = state.T[idx(Math.floor(NX / 2), Math.floor(NY / 2), NZ - 1)];
    drawFlower3D(ctx, cx, cy, scale, Lz, TtopCenter);

    // 4. Colorbar Legend on right
    const barX = W - 46, barY = 34, barW = 14, barH = H - 72;
    for (let y = 0; y < barH; y++) {
      const Tbar = T_AMB + ((barH - y) / barH) * (state.tFlame - T_AMB);
      ctx.fillStyle = tempToColor(Tbar, 1);
      ctx.fillRect(barX, barY + y, barW, 2);
    }
    ctx.strokeStyle = '#64748b';
    ctx.strokeRect(barX, barY, barW, barH);
    ctx.font = '700 10px monospace';
    ctx.fillStyle = '#1a2118';
    ctx.textAlign = 'right';
    ctx.fillText(`${state.tFlame}℃`, barX - 4, barY + 8);
    ctx.fillText(`${Math.round((state.tFlame + T_AMB) * 0.5)}℃`, barX - 4, barY + barH * 0.5 + 3);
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

    // Aerogel X-Z cells
    const j = state.sliceYIdx;
    const cw = slabW / (NX - 1);
    const ch = slabH / (NZ - 1);
    for (let k = 0; k < NZ - 1; k++) {
      for (let i = 0; i < NX - 1; i++) {
        const Tcell = state.T[idx(i, j, k)];
        ctx.fillStyle = tempToColor(Tcell, 0.95);
        const cx = slabX + i * cw;
        const cy = slabBotY - (k + 1) * ch;
        ctx.fillRect(cx, cy, cw + 0.8, ch + 0.8);
      }
    }
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(slabX, slabTopY, slabW, slabH);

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

    ctx.beginPath();
    const ci = Math.floor(NX / 2);
    const cj = Math.floor(NY / 2);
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

  function animate(now) {
    const dt = Math.min(0.05, (now - state.lastTime) / 1000);
    state.lastTime = now;

    if (state.running) {
      stepThermal3D(dt);
    }
    stepJetParticles(dt);

    draw3DView();
    drawSectionView();
    updateKPIs();

    requestAnimationFrame(animate);
  }

  resetField();
  initJetParticles();
  syncLabels();
  requestAnimationFrame(animate);
})();
