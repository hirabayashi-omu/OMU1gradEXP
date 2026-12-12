(() => {
  'use strict';

  const engineCanvas = document.getElementById('engineCanvas');
  const ctx = engineCanvas.getContext('2d');
  const profileCanvas = document.getElementById('profileCanvas');
  const pCtx = profileCanvas.getContext('2d');

  // UI elements
  const throttleSlider = document.getElementById('throttleSlider');
  const prSlider = document.getElementById('prSlider');
  const altSlider = document.getElementById('altSlider');
  const machSlider = document.getElementById('machSlider');

  const throttleVal = document.getElementById('throttleVal');
  const prVal = document.getElementById('prVal');
  const altVal = document.getElementById('altVal');
  const machVal = document.getElementById('machVal');

  const kpiThrust = document.getElementById('kpiThrust');
  const kpiSpecThrust = document.getElementById('kpiSpecThrust');
  const kpiEff = document.getElementById('kpiEff');
  const kpiT3 = document.getElementById('kpiT3');
  const kpiV9 = document.getElementById('kpiV9');
  const rpmBadge = document.getElementById('rpmBadge');

  const btnPlayPause = document.getElementById('btnPlayPause');
  const btnReset = document.getElementById('btnReset');
  const btnTour = document.getElementById('btnTour');
  const btnTheory = document.getElementById('btnTheory');
  const btnCloseTheory = document.getElementById('btnCloseTheory');
  const theoryModal = document.getElementById('theoryModal');

  const stageTabs = document.querySelectorAll('.stage-tab');
  const stageDetailTitle = document.getElementById('stageDetailTitle');
  const stageSectionTag = document.getElementById('stageSectionTag');
  const stageDesc = document.getElementById('stageDesc');
  const stageMetricsEl = document.getElementById('stageMetrics');

  // State
  const state = {
    running: true,
    tourActive: false,
    tourTimer: 0,
    selectedStage: 'all', // 'all' | 'intake' | 'compression' | 'combustion' | 'exhaust'
    throttle: 85,   // %
    pr: 18,         // Pressure ratio pi_c
    altitude: 0,    // km
    mach: 0.4,      // M0
    phase: 0,
    particles: [],
    lastTime: performance.now(),
    thermo: null
  };

  // Stage geometry regions (normalized to 920 x 430 canvas)
  const STAGE_REGIONS = {
    intake:      { x0: 42,  x1: 168, label: '① 吸気 (INTAKE)',      section: 'cold', sectionLabel: 'Cold Section（コールド・セクション）' },
    compression: { x0: 168, x1: 425, label: '② 圧縮 (COMPRESSION)', section: 'cold', sectionLabel: 'Cold Section（コールド・セクション）' },
    combustion:  { x0: 425, x1: 655, label: '③ 燃焼 (COMBUSTION)',  section: 'hot',  sectionLabel: 'Hot Section（ホット・セクション）' },
    exhaust:     { x0: 655, x1: 875, label: '④ 排気 (EXHAUST)',     section: 'hot',  sectionLabel: 'Hot Section（ホット・セクション）' }
  };

  const STAGE_ORDER = ['intake', 'compression', 'combustion', 'exhaust'];

  // Standard Atmosphere (ISA) helper
  function getISA(altKm) {
    const h = Math.max(0, Math.min(12, altKm)) * 1000;
    let T0, P0;
    if (h <= 11000) {
      T0 = 288.15 - 0.0065 * h;
      P0 = 101.325 * Math.pow(T0 / 288.15, 5.2561);
    } else {
      T0 = 216.65;
      P0 = 22.632 * Math.exp(-9.80665 * (h - 11000) / (287.05 * T0));
    }
    const rho0 = (P0 * 1000) / (287.05 * T0);
    return { T0, P0, rho0 };
  }

  // Brayton Cycle Calculation
  function computeThermo() {
    const gammaAir = 1.4;
    const gammaGas = 1.33;
    const cpAir = 1005;   // J/(kg*K)
    const cpGas = 1148;   // J/(kg*K)
    const R = 287.05;
    const etaC = 0.87;
    const etaT = 0.90;

    const { T0, P0, rho0 } = getISA(state.altitude);
    const a0 = Math.sqrt(gammaAir * R * T0);
    const V0 = state.mach * a0;

    // Station 2 (Intake diffuser total state)
    const ramFactor = 1 + ((gammaAir - 1) / 2) * state.mach * state.mach;
    const T2 = T0 * ramFactor;
    const P2 = P0 * Math.pow(ramFactor, gammaAir / (gammaAir - 1)) * 0.98;

    // Station 3 (Compressor exit)
    const piC = state.pr;
    const T3s = T2 * Math.pow(piC, (gammaAir - 1) / gammaAir);
    const T3 = T2 + (T3s - T2) / etaC;
    const P3 = P2 * piC;

    // Station 4 (Turbine inlet / Combustor exit)
    const T4 = 950 + (state.throttle / 100) * 750; // 950 K to 1700 K
    const P4 = P3 * 0.96; // small combustor pressure drop

    // Turbine work balances compressor work: cpGas*(T4 - T5) = cpAir*(T3 - T2)
    const wComp = cpAir * (T3 - T2);
    const T5 = Math.max(T3 + 50, T4 - wComp / cpGas);
    const T5s = T4 - (T4 - T5) / etaT;
    const prTurb = Math.pow(Math.max(0.2, T5s / T4), gammaGas / (gammaGas - 1));
    const P5 = P4 * prTurb;

    // Station 9 (Exhaust nozzle expansion to P0)
    const prNoz = Math.max(1.01, P5 / P0);
    const T9 = T5 * Math.pow(1 / prNoz, (gammaGas - 1) / gammaGas);
    const V9 = Math.sqrt(Math.max(0, 2 * cpGas * (T5 - T9)));
    const P9 = P0;

    // Air mass flow (scaled by density & speed/RPM)
    const rpmPct = 45 + state.throttle * 0.55;
    const mdot = 65 * (rho0 / 1.225) * (0.4 + 0.6 * (rpmPct / 100)) * (1 + 0.15 * state.mach);

    // Thrust
    const specThrust = Math.max(0, V9 - V0);
    const thrustKN = (mdot * specThrust) / 1000;

    // Ideal Brayton thermal efficiency
    const etaIdeal = (1 - Math.pow(piC, -(gammaAir - 1) / gammaAir)) * 100;

    // Fuel-to-air ratio approx (LHV = 43 MJ/kg)
    const qIn = Math.max(0, cpGas * (T4 - T3));
    const far = qIn / 43e6;

    return {
      T0, P0, V0,
      T2, P2,
      T3, P3, piC,
      T4, P4,
      T5, P5,
      T9, P9, V9,
      mdot, specThrust, thrustKN, etaIdeal, far, rpmPct
    };
  }

  function updateKPIs() {
    const t = computeThermo();
    state.thermo = t;

    throttleVal.textContent = `${state.throttle}%`;
    prVal.textContent = `${state.pr.toFixed(0)} : 1`;
    altVal.textContent = `${state.altitude.toFixed(1)} km`;
    machVal.textContent = `M ${state.mach.toFixed(2)}`;

    kpiThrust.textContent = `${t.thrustKN.toFixed(1)} kN`;
    kpiSpecThrust.textContent = `比推力 ${t.specThrust.toFixed(0)} m/s`;
    kpiEff.textContent = `${t.etaIdeal.toFixed(1)} %`;
    kpiT3.textContent = `${t.T3.toFixed(0)} K`;
    kpiV9.textContent = `${t.V9.toFixed(0)} m/s`;
    rpmBadge.textContent = `軸回転 ${t.rpmPct.toFixed(0)}% | 空気流量 ${t.mdot.toFixed(1)} kg/s`;

    updateStageDetail();
    drawProfileChart(t);
  }

  function updateStageDetail() {
    const t = state.thermo;
    if (!t) return;

    const infoMap = {
      all: {
        title: '全体プロセス：ブレイトンサイクル（吸気 → 圧縮 → 燃焼 → 排気）',
        tagClass: 'all',
        tagText: 'Cold Section + Hot Section',
        desc: 'ジェットエンジンは「吸気 → 圧縮 → 燃焼 → 排気」の4工程を連続的に行う開放型ブレイトンサイクルです。前方の冷たい領域（コールド・セクション）で空気を取り込み高圧化し、後方の熱い領域（ホット・セクション）で燃料を連続燃焼させてタービンを回し、高速の噴流（ジェット）を後方へ噴射した反作用で推力を得ます。',
        metrics: [
          { label: '圧縮機出口 (P₃ / T₃)', val: `${t.P3.toFixed(0)} kPa / ${t.T3.toFixed(0)} K` },
          { label: '燃焼器出口 (T₄)', val: `${t.T4.toFixed(0)} K (${(t.T4 - 273.15).toFixed(0)} ℃)` },
          { label: '排気噴流速度 (V₉)', val: `${t.V9.toFixed(0)} m/s` }
        ]
      },
      intake: {
        title: '① 吸気（INTAKE / 吸気口 Air Inlet）',
        tagClass: 'cold',
        tagText: 'Cold Section（コールド・セクション）',
        desc: '前方の吸気口（エアインレット）から大量の空気をエンジン内部へ導きます。飛行中はディフューザ形状によって空気の運動エネルギーを静圧へ変換（ラム圧縮）し、流れを整えて圧縮機のファン・動翼へ均一に送り込みます。',
        metrics: [
          { label: '外気温度 / 圧力 (T₀, P₀)', val: `${t.T0.toFixed(0)} K / ${t.P0.toFixed(1)} kPa` },
          { label: '吸気口出口圧力 (P₂)', val: `${t.P2.toFixed(1)} kPa` },
          { label: '流入空気速度 (V₀)', val: `${t.V0.toFixed(0)} m/s (M ${state.mach.toFixed(2)})` }
        ]
      },
      compression: {
        title: '② 圧縮（COMPRESSION / 圧縮機 Compressor）',
        tagClass: 'cold',
        tagText: 'Cold Section（コールド・セクション）',
        desc: '回転する動翼（ロータ）と静止した静翼（ステータ）が多段に並んだ軸流圧縮機により、空気を段階的に押し縮めます。流路面積が後方に向かって狭くなる構造になっており、断熱圧縮によって圧力と温度が急上昇します。圧縮機の駆動動力は中心軸を通じて後方のタービンから供給されます。',
        metrics: [
          { label: '圧縮比 (π_c = P₃/P₂)', val: `${state.pr.toFixed(0)} : 1` },
          { label: '圧縮機出口圧力 (P₃)', val: `${t.P3.toFixed(0)} kPa` },
          { label: '圧縮機出口温度 (T₃)', val: `${t.T3.toFixed(0)} K (${(t.T3 - 273.15).toFixed(0)} ℃)` }
        ]
      },
      combustion: {
        title: '③ 燃焼（COMBUSTION / 燃焼室 Combustion Chambers）',
        tagClass: 'hot',
        tagText: 'Hot Section（ホット・セクション）',
        desc: '高圧・高温になった圧縮空気へ燃料ノズルからジェット燃料を霧状に噴射し、ほぼ等圧の状態で連続燃焼させます。熱エネルギーが加わることでガスの温度と比体積（体積）が爆発的に増大し、強力な高温高圧ガスが生成されます。',
        metrics: [
          { label: 'タービン入口温度 (T₄)', val: `${t.T4.toFixed(0)} K (${(t.T4 - 273.15).toFixed(0)} ℃)` },
          { label: '燃焼室圧力 (P₄)', val: `${t.P4.toFixed(0)} kPa` },
          { label: '燃空比 (Fuel/Air)', val: `${(t.far * 100).toFixed(2)} %` }
        ]
      },
      exhaust: {
        title: '④ 排気（EXHAUST / タービン Turbine・排気口 Exhaust）',
        tagClass: 'hot',
        tagText: 'Hot Section（ホット・セクション）',
        desc: '高温・高圧の燃焼ガスがまずタービン翼を高速回転させ、圧縮機を駆動するための軸動力を取り出します。その後、残った圧力エネルギーを排気ノズル（排気口）で一気に運動エネルギーへと変換し、超高速ジェットとして後方へ噴射することで機体を前進させる推力が生まれます。',
        metrics: [
          { label: 'タービン出口温度 (T₅)', val: `${t.T5.toFixed(0)} K` },
          { label: '排気速度 (V₉)', val: `${t.V9.toFixed(0)} m/s` },
          { label: '正味推力 (F)', val: `${t.thrustKN.toFixed(1)} kN` }
        ]
      }
    };

    const d = infoMap[state.selectedStage];
    stageDetailTitle.textContent = d.title;
    stageSectionTag.className = `section-tag ${d.tagClass}`;
    stageSectionTag.textContent = d.tagText;
    stageDesc.textContent = d.desc;
    stageMetricsEl.innerHTML = d.metrics.map(m => `
      <div class="stage-metric-box">
        <div class="stage-metric-label">${m.label}</div>
        <div class="stage-metric-val">${m.val}</div>
      </div>
    `).join('');
  }

  // Particles
  function spawnParticle(randomX = false) {
    const isTop = Math.random() < 0.5;
    const laneOffset = (Math.random() - 0.5) * 0.72;
    return {
      x: randomX ? 45 + Math.random() * 830 : 40 + Math.random() * 18,
      isTop,
      laneOffset,
      size: 2.3 + Math.random() * 1.4
    };
  }

  function initParticles() {
    state.particles = [];
    for (let i = 0; i < 85; i++) {
      state.particles.push(spawnParticle(true));
    }
  }

  // Get upper & lower duct Y bounds at canvas x (centerY = 215)
  function getDuctBounds(x, isTop) {
    const cy = 215;
    let outerR, innerR;

    if (x < 165) {
      // Intake
      outerR = 112;
      innerR = 30 + Math.max(0, (x - 95) / 70) * 14;
    } else if (x < 425) {
      // Compressor (converging duct)
      const u = (x - 165) / 260;
      outerR = 112 - u * 16;
      innerR = 44 + u * 30;
    } else if (x < 655) {
      // Combustor (bulges out slightly)
      const u = (x - 425) / 230;
      const bulge = Math.sin(u * Math.PI) * 16;
      outerR = 96 + bulge;
      innerR = 46;
    } else if (x < 745) {
      // Turbine
      const u = (x - 655) / 90;
      outerR = 96 + u * 12;
      innerR = 42;
    } else {
      // Exhaust nozzle
      const u = Math.min(1, (x - 745) / 145);
      outerR = 108 - u * 26;
      innerR = Math.max(0, 42 * (1 - u * 1.15));
    }

    if (isTop) {
      return { yMin: cy - outerR + 6, yMax: cy - innerR - 6 };
    } else {
      return { yMin: cy + innerR + 6, yMax: cy + outerR - 6 };
    }
  }

  function drawArrow(ctx, x1, y1, x2, y2, color, lw = 4, head = 10) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle - 0.45), y2 - head * Math.sin(angle - 0.45));
    ctx.lineTo(x2 - head * Math.cos(angle + 0.45), y2 - head * Math.sin(angle + 0.45));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawEngine(dt) {
    const W = engineCanvas.width;
    const H = engineCanvas.height;
    const cy = 215;
    const t = state.thermo || computeThermo();
    const speedFactor = 0.5 + (state.throttle / 100) * 1.1;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fcfdf9';
    ctx.fillRect(0, 0, W, H);

    // Subtle background stage tint if a stage is selected
    if (state.selectedStage !== 'all') {
      const reg = STAGE_REGIONS[state.selectedStage];
      ctx.save();
      ctx.fillStyle = reg.section === 'cold' ? 'rgba(14, 165, 233, 0.08)' : 'rgba(234, 88, 12, 0.08)';
      ctx.fillRect(reg.x0, 56, reg.x1 - reg.x0, 294);
      ctx.strokeStyle = reg.section === 'cold' ? 'rgba(2, 132, 199, 0.45)' : 'rgba(234, 88, 12, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(reg.x0, 56, reg.x1 - reg.x0, 294);
      ctx.restore();
    }

    // 1. Top Stage Headers (INTAKE / COMPRESSION / COMBUSTION / EXHAUST)
    const headers = [
      { key: 'intake',      x: 105, en: 'INTAKE',      jp: '吸気', color: '#0369a1' },
      { key: 'compression', x: 296, en: 'COMPRESSION', jp: '圧縮', color: '#0369a1' },
      { key: 'combustion',  x: 540, en: 'COMBUSTION',  jp: '燃焼', color: '#c2410c' },
      { key: 'exhaust',     x: 765, en: 'EXHAUST',     jp: '排気', color: '#b91c1c' }
    ];

    headers.forEach(h => {
      const isSel = state.selectedStage === h.key;
      ctx.save();
      if (isSel) {
        ctx.fillStyle = h.color === '#0369a1' ? '#e0f2fe' : '#ffedd5';
        ctx.beginPath();
        ctx.roundRect(h.x - 54, 8, 108, 42, 8);
        ctx.fill();
        ctx.strokeStyle = h.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.textAlign = 'center';
      ctx.font = '700 11px sans-serif';
      ctx.fillStyle = h.color;
      ctx.fillText(h.en, h.x, 22);
      ctx.font = '700 18px "Zen Maru Gothic", sans-serif';
      ctx.fillStyle = '#1a2118';
      ctx.fillText(h.jp, h.x, 44);
      ctx.restore();
    });

    // 2. Engine Outer Casing & Interior Background Gradients
    // Cold section interior (Intake + Compressor)
    const coldGrad = ctx.createLinearGradient(95, 0, 425, 0);
    coldGrad.addColorStop(0, '#e0f2fe');
    coldGrad.addColorStop(1, '#bae6fd');
    ctx.fillStyle = coldGrad;
    ctx.beginPath();
    ctx.moveTo(95, cy - 112);
    ctx.lineTo(165, cy - 112);
    ctx.lineTo(425, cy - 96);
    ctx.lineTo(425, cy + 96);
    ctx.lineTo(165, cy + 112);
    ctx.lineTo(95, cy + 112);
    ctx.closePath();
    ctx.fill();

    // Hot section interior (Combustor + Turbine + Exhaust)
    const hotGrad = ctx.createLinearGradient(425, 0, 880, 0);
    hotGrad.addColorStop(0, '#fed7aa');
    hotGrad.addColorStop(0.45, '#fb923c');
    hotGrad.addColorStop(1, '#ef4444');
    ctx.fillStyle = hotGrad;
    ctx.beginPath();
    ctx.moveTo(425, cy - 96);
    ctx.lineTo(540, cy - 112);
    ctx.lineTo(655, cy - 96);
    ctx.lineTo(745, cy - 108);
    ctx.lineTo(845, cy - 92);
    ctx.lineTo(845, cy + 92);
    ctx.lineTo(745, cy + 108);
    ctx.lineTo(655, cy + 96);
    ctx.lineTo(540, cy + 112);
    ctx.lineTo(425, cy + 96);
    ctx.closePath();
    ctx.fill();

    // Exhaust plume outside nozzle
    const plumeIntensity = 0.25 + (state.throttle / 100) * 0.55;
    const plumeGrad = ctx.createLinearGradient(845, 0, 915, 0);
    plumeGrad.addColorStop(0, `rgba(239, 68, 68, ${plumeIntensity})`);
    plumeGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = plumeGrad;
    ctx.beginPath();
    ctx.moveTo(845, cy - 86);
    ctx.lineTo(915, cy - 102);
    ctx.lineTo(915, cy + 102);
    ctx.lineTo(845, cy + 86);
    ctx.closePath();
    ctx.fill();

    // 3. Nose Cone (Spinner) & Central Shaft
    const coneGrad = ctx.createLinearGradient(0, cy - 34, 0, cy + 34);
    coneGrad.addColorStop(0, '#e2e8f0');
    coneGrad.addColorStop(0.5, '#f8fafc');
    coneGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = coneGrad;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(118, cy - 34);
    ctx.quadraticCurveTo(38, cy - 28, 38, cy);
    ctx.quadraticCurveTo(38, cy + 28, 118, cy + 34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Compressor Drum Hub
    const drumGrad = ctx.createLinearGradient(0, cy - 72, 0, cy + 72);
    drumGrad.addColorStop(0, '#cbd5e1');
    drumGrad.addColorStop(0.5, '#f1f5f9');
    drumGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = drumGrad;
    ctx.beginPath();
    ctx.moveTo(118, cy - 34);
    ctx.lineTo(425, cy - 72);
    ctx.lineTo(425, cy + 72);
    ctx.lineTo(118, cy + 34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Central Drive Shaft (connects Turbine to Compressor)
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(425, cy - 16, 265, 32);
    ctx.strokeRect(425, cy - 16, 265, 32);

    // Shaft rotation indicator (yellow curved arrow like reference diagram)
    const rotPhase = (state.phase * 2.5) % (Math.PI * 2);
    ctx.save();
    ctx.strokeStyle = '#ca8a04';
    ctx.fillStyle = '#facc15';
    ctx.lineWidth = 2;
    const arrowX = 550;
    const arrowOffset = Math.sin(rotPhase) * 6;
    ctx.beginPath();
    ctx.arc(arrowX, cy + arrowOffset, 22, -0.7, 0.9);
    ctx.lineTo(arrowX + 12, cy + arrowOffset + 22);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(arrowX + 16, cy + arrowOffset, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Turbine tail cone
    ctx.fillStyle = drumGrad;
    ctx.beginPath();
    ctx.moveTo(745, cy - 40);
    ctx.lineTo(835, cy);
    ctx.lineTo(745, cy + 40);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 4. Multi-stage Compressor Blades (animated rotor stages)
    const numCompStages = 10;
    for (let i = 0; i < numCompStages; i++) {
      const bx = 136 + i * 28;
      const u = Math.max(0, (bx - 165) / 260);
      const outerR = bx < 165 ? 110 : 110 - u * 16;
      const innerR = bx < 165 ? 36 + (bx - 118) * 0.16 : 44 + u * 30;
      const bladeH = outerR - innerR;

      // Animate blades passing vertically to show rotation
      for (const dir of [-1, 1]) {
        const baseY = dir === -1 ? cy - innerR - bladeH : cy + innerR;
        ctx.fillStyle = i % 2 === 0 ? '#64748b' : '#94a3b8';
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1;
        ctx.fillRect(bx - 5, baseY, 10, bladeH);
        ctx.strokeRect(bx - 5, baseY, 10, bladeH);

        // Moving blade pitch lines
        const numTicks = 4;
        for (let k = 0; k < numTicks; k++) {
          const tickPos = ((k / numTicks + (state.phase * (i % 2 === 0 ? 1 : 0))) % 1) * bladeH;
          ctx.beginPath();
          ctx.moveTo(bx - 5, baseY + tickPos);
          ctx.lineTo(bx + 5, baseY + tickPos + 2);
          ctx.strokeStyle = '#e2e8f0';
          ctx.stroke();
        }
      }
    }

    // 5. Combustion Chambers (Top & Bottom flame tubes + dynamic flames)
    const flameIntensity = 0.45 + (state.throttle / 100) * 0.55;
    const flicker = Math.sin(state.phase * 14) * 4;
    for (const dir of [-1, 1]) {
      const chY = cy + dir * 70;
      // Perforated flame liner
      ctx.save();
      ctx.fillStyle = 'rgba(255, 247, 237, 0.55)';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(478, chY - 22, 140, 44, 14);
      ctx.fill();
      ctx.stroke();

      // Fuel injector nozzle
      ctx.fillStyle = '#475569';
      ctx.fillRect(464, chY - 5, 18, 10);

      // Flame plume
      const flameLen = 58 + flameIntensity * 48 + flicker;
      const fGrad = ctx.createRadialGradient(505, chY, 3, 520, chY, flameLen);
      fGrad.addColorStop(0, '#fef08a');
      fGrad.addColorStop(0.35, '#fb923c');
      fGrad.addColorStop(0.8, 'rgba(234, 88, 12, 0.75)');
      fGrad.addColorStop(1, 'rgba(234, 88, 12, 0)');
      ctx.fillStyle = fGrad;
      ctx.beginPath();
      ctx.ellipse(486 + flameLen * 0.45, chY, flameLen * 0.55, 13 + flameIntensity * 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Dilution holes
      ctx.fillStyle = '#78350f';
      for (let h = 0; h < 4; h++) {
        ctx.beginPath();
        ctx.arc(515 + h * 22, chY - 12, 2.2, 0, Math.PI * 2);
        ctx.arc(515 + h * 22, chY + 12, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 6. Turbine Blades (3 stages)
    for (let i = 0; i < 3; i++) {
      const bx = 675 + i * 24;
      for (const dir of [-1, 1]) {
        const baseY = dir === -1 ? cy - 96 : cy + 40;
        const bladeH = 56;
        ctx.fillStyle = i % 2 === 0 ? '#94a3b8' : '#cbd5e1';
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.2;
        ctx.fillRect(bx - 5, baseY, 10, bladeH);
        ctx.strokeRect(bx - 5, baseY, 10, bladeH);

        for (let k = 0; k < 4; k++) {
          const tickPos = ((k / 4 + state.phase * 1.4) % 1) * bladeH;
          ctx.beginPath();
          ctx.moveTo(bx - 5, baseY + tickPos);
          ctx.lineTo(bx + 5, baseY + tickPos - 2);
          ctx.strokeStyle = '#f8fafc';
          ctx.stroke();
        }
      }
    }

    // 7. Outer Casing Outline
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(95, cy - 112);
    ctx.lineTo(165, cy - 112);
    ctx.lineTo(425, cy - 96);
    ctx.lineTo(540, cy - 112);
    ctx.lineTo(655, cy - 96);
    ctx.lineTo(745, cy - 108);
    ctx.lineTo(845, cy - 92);
    ctx.moveTo(95, cy + 112);
    ctx.lineTo(165, cy + 112);
    ctx.lineTo(425, cy + 96);
    ctx.lineTo(540, cy + 112);
    ctx.lineTo(655, cy + 96);
    ctx.lineTo(745, cy + 108);
    ctx.lineTo(845, cy + 92);
    ctx.stroke();

    // 8. Animated Airflow Particles
    state.particles.forEach(p => {
      if (state.running) {
        let localSpeed = 140 * speedFactor;
        if (p.x > 655) localSpeed = (190 + (t.V9 / 850) * 180) * speedFactor;
        else if (p.x > 425) localSpeed = 165 * speedFactor;
        else if (p.x > 168) localSpeed = 115 * speedFactor;
        p.x += localSpeed * dt;
        if (p.x > 905) {
          Object.assign(p, spawnParticle(false));
        }
      }

      const bounds = getDuctBounds(p.x, p.isTop);
      const py = (bounds.yMin + bounds.yMax) * 0.5 + p.laneOffset * (bounds.yMax - bounds.yMin) * 0.5;

      // Color transitions: cool blue -> deep cyan -> orange -> red
      let pColor = '#0284c7';
      if (p.x > 660) pColor = '#dc2626';
      else if (p.x > 460) pColor = '#ea580c';
      else if (p.x > 170) pColor = '#0369a1';

      ctx.fillStyle = pColor;
      ctx.beginPath();
      ctx.arc(p.x, py, p.size, 0, Math.PI * 2);
      ctx.fill();
    });

    // Flow guide arrows matching diagram
    drawArrow(ctx, 30, cy - 72, 102, cy - 72, '#0284c7', 4.5, 11);
    drawArrow(ctx, 30, cy + 72, 102, cy + 72, '#0284c7', 4.5, 11);
    drawArrow(ctx, 790, cy - 52, 880, cy - 52, '#2563eb', 4.5, 11);
    drawArrow(ctx, 790, cy + 52, 880, cy + 52, '#2563eb', 4.5, 11);

    // 9. Bottom Component Callouts + Cold/Hot Section Brackets
    const callouts = [
      { x: 92,  en: 'Air Inlet',           jp: '吸気口' },
      { x: 245, en: 'Compressor',          jp: '圧縮機' },
      { x: 485, en: 'Combustion Chambers', jp: '燃焼室' },
      { x: 675, en: 'Turbine',             jp: 'タービン' },
      { x: 830, en: 'Exhaust',             jp: '排気口' }
    ];

    ctx.save();
    ctx.textAlign = 'center';
    callouts.forEach(c => {
      ctx.font = '600 11px sans-serif';
      ctx.fillStyle = '#4a5748';
      ctx.fillText(c.en, c.x, 362);
      ctx.font = '700 15px "Zen Maru Gothic", sans-serif';
      ctx.fillStyle = '#1a2118';
      ctx.fillText(c.jp, c.x, 380);
    });

    // Cold Section bracket
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(85, 390);
    ctx.lineTo(85, 396);
    ctx.lineTo(420, 396);
    ctx.lineTo(420, 390);
    ctx.stroke();
    ctx.font = '700 12px sans-serif';
    ctx.fillStyle = '#0369a1';
    ctx.fillText('Cold Section  コールド・セクション', 252, 416);

    // Hot Section bracket
    ctx.strokeStyle = '#ea580c';
    ctx.beginPath();
    ctx.moveTo(432, 390);
    ctx.lineTo(432, 396);
    ctx.lineTo(875, 396);
    ctx.lineTo(875, 390);
    ctx.stroke();
    ctx.fillStyle = '#c2410c';
    ctx.fillText('Hot Section  ホット・セクション', 654, 416);
    ctx.restore();
  }

  // Station Profile Chart (T & P across stations 2->3->4->5->9)
  function drawProfileChart(t) {
    const W = profileCanvas.width;
    const H = profileCanvas.height;
    pCtx.clearRect(0, 0, W, H);
    pCtx.fillStyle = '#fcfdf9';
    pCtx.fillRect(0, 0, W, H);

    const stations = [
      { name: '2:吸気', T: t.T2, P: t.P2 },
      { name: '3:圧縮', T: t.T3, P: t.P3 },
      { name: '4:燃焼', T: t.T4, P: t.P4 },
      { name: '5:ﾀｰﾋﾞﾝ', T: t.T5, P: t.P5 },
      { name: '9:排気', T: t.T9, P: t.P9 }
    ];

    const padL = 42, padR = 42, padT = 26, padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxT = 1800;
    const maxP = Math.max(500, t.P3 * 1.15);

    // Grid
    pCtx.strokeStyle = '#e5ece1';
    pCtx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padT + (plotH * i) / 4;
      pCtx.beginPath();
      pCtx.moveTo(padL, y);
      pCtx.lineTo(W - padR, y);
      pCtx.stroke();
    }

    // Bars for Pressure P (light blue)
    const barW = 24;
    stations.forEach((s, idx) => {
      const x = padL + (plotW * (idx + 0.5)) / stations.length;
      const bh = (s.P / maxP) * plotH;
      pCtx.fillStyle = 'rgba(2, 132, 199, 0.28)';
      pCtx.strokeStyle = '#0284c7';
      pCtx.lineWidth = 1.2;
      pCtx.fillRect(x - barW / 2, padT + plotH - bh, barW, bh);
      pCtx.strokeRect(x - barW / 2, padT + plotH - bh, barW, bh);

      pCtx.font = '700 10px sans-serif';
      pCtx.fillStyle = '#4a5748';
      pCtx.textAlign = 'center';
      pCtx.fillText(s.name, x, H - 9);
    });

    // Line for Temperature T (orange-red)
    pCtx.beginPath();
    stations.forEach((s, idx) => {
      const x = padL + (plotW * (idx + 0.5)) / stations.length;
      const y = padT + plotH - (s.T / maxT) * plotH;
      if (idx === 0) pCtx.moveTo(x, y);
      else pCtx.lineTo(x, y);
    });
    pCtx.strokeStyle = '#ea580c';
    pCtx.lineWidth = 2.4;
    pCtx.stroke();

    stations.forEach((s, idx) => {
      const x = padL + (plotW * (idx + 0.5)) / stations.length;
      const y = padT + plotH - (s.T / maxT) * plotH;
      pCtx.fillStyle = '#fffdf6';
      pCtx.strokeStyle = '#ea580c';
      pCtx.lineWidth = 2;
      pCtx.beginPath();
      pCtx.arc(x, y, 4, 0, Math.PI * 2);
      pCtx.fill();
      pCtx.stroke();
    });

    // Legend
    pCtx.font = '700 10px sans-serif';
    pCtx.textAlign = 'left';
    pCtx.fillStyle = '#ea580c';
    pCtx.fillText('● 温度 T [K]', padL, 15);
    pCtx.fillStyle = '#0284c7';
    pCtx.fillText('■ 圧力 P [kPa]', padL + 84, 15);
  }

  function setStage(stage) {
    state.selectedStage = stage;
    stageTabs.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.stage === stage);
    });
    updateStageDetail();
  }

  // Click on canvas to select stage
  engineCanvas.addEventListener('click', (e) => {
    const rect = engineCanvas.getBoundingClientRect();
    const scaleX = engineCanvas.width / rect.width;
    const cx = (e.clientX - rect.left) * scaleX;
    for (const key of STAGE_ORDER) {
      const reg = STAGE_REGIONS[key];
      if (cx >= reg.x0 && cx <= reg.x1) {
        state.tourActive = false;
        btnTour.textContent = '🎓 工程ツアー';
        setStage(state.selectedStage === key ? 'all' : key);
        return;
      }
    }
  });

  stageTabs.forEach(btn => {
    btn.addEventListener('click', () => {
      state.tourActive = false;
      btnTour.textContent = '🎓 工程ツアー';
      setStage(btn.dataset.stage);
    });
  });

  [throttleSlider, prSlider, altSlider, machSlider].forEach(el => {
    el.addEventListener('input', () => {
      state.throttle = Number(throttleSlider.value);
      state.pr = Number(prSlider.value);
      state.altitude = Number(altSlider.value);
      state.mach = Number(machSlider.value);
      updateKPIs();
    });
  });

  btnPlayPause.addEventListener('click', () => {
    state.running = !state.running;
    btnPlayPause.textContent = state.running ? '⏸ 停止' : '▶ 再生';
  });

  btnReset.addEventListener('click', () => {
    state.throttle = 85;
    state.pr = 18;
    state.altitude = 0;
    state.mach = 0.4;
    throttleSlider.value = 85;
    prSlider.value = 18;
    altSlider.value = 0;
    machSlider.value = 0.4;
    state.tourActive = false;
    btnTour.textContent = '🎓 工程ツアー';
    setStage('all');
    updateKPIs();
  });

  btnTour.addEventListener('click', () => {
    state.tourActive = !state.tourActive;
    state.tourTimer = 0;
    if (state.tourActive) {
      btnTour.textContent = '⏹ ツアー停止';
      setStage('intake');
    } else {
      btnTour.textContent = '🎓 工程ツアー';
    }
  });

  btnTheory.addEventListener('click', () => theoryModal.classList.add('open'));
  btnCloseTheory.addEventListener('click', () => theoryModal.classList.remove('open'));
  theoryModal.addEventListener('click', (e) => {
    if (e.target === theoryModal) theoryModal.classList.remove('open');
  });

  function animate(now) {
    const dt = Math.min(0.05, (now - state.lastTime) / 1000);
    state.lastTime = now;

    if (state.running) {
      state.phase += dt * (1.5 + (state.throttle / 100) * 2.5);
    }

    if (state.tourActive) {
      state.tourTimer += dt;
      if (state.tourTimer >= 3.8) {
        state.tourTimer = 0;
        const idx = STAGE_ORDER.indexOf(state.selectedStage);
        const nextStage = STAGE_ORDER[(idx + 1) % STAGE_ORDER.length];
        setStage(nextStage);
      }
    }

    drawEngine(dt);
    requestAnimationFrame(animate);
  }

  initParticles();
  updateKPIs();
  requestAnimationFrame(animate);
})();
