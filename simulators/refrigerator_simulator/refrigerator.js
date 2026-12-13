(() => {
  'use strict';

  const pfdCanvas = document.getElementById('pfdCanvas');
  const ctxPfd = pfdCanvas.getContext('2d');
  const phCanvas = document.getElementById('phCanvas');
  const ctxPh = phCanvas.getContext('2d');

  // Controls
  const refBtns = document.querySelectorAll('.ref-btn');
  const stageTabs = document.querySelectorAll('.stage-tab');
  const tEvapSlider = document.getElementById('tEvapSlider');
  const tCondSlider = document.getElementById('tCondSlider');
  const shSlider = document.getElementById('shSlider');
  const scSlider = document.getElementById('scSlider');
  const etaSlider = document.getElementById('etaSlider');
  const loadSlider = document.getElementById('loadSlider');

  const tEvapVal = document.getElementById('tEvapVal');
  const tCondVal = document.getElementById('tCondVal');
  const shVal = document.getElementById('shVal');
  const scVal = document.getElementById('scVal');
  const etaVal = document.getElementById('etaVal');
  const loadVal = document.getElementById('loadVal');

  const kpiCop = document.getElementById('kpiCop');
  const kpiCopMax = document.getElementById('kpiCopMax');
  const kpiWork = document.getElementById('kpiWork');
  const kpiQh = document.getElementById('kpiQh');
  const kpiPr = document.getElementById('kpiPr');
  const copBadge = document.getElementById('copBadge');

  const stageDetailTitle = document.getElementById('stageDetailTitle');
  const stageDesc = document.getElementById('stageDesc');

  const btnPlayPause = document.getElementById('btnPlayPause');
  const btnReset = document.getElementById('btnReset');
  const btnTheory = document.getElementById('btnTheory');
  const btnCloseTheory = document.getElementById('btnCloseTheory');
  const theoryModal = document.getElementById('theoryModal');

  // Refrigerant thermodynamic properties (Tb: normal boiling point C, Tc: critical temp C, Pc: critical pressure MPa)
  const REFRIGERANTS = {
    R134a:   { name: 'R-134a',   Tb: -26.1, Tc: 101.1, Pc: 4.059, hfg0: 217,  cpL: 1.42, cpV: 0.92, gamma: 1.12 },
    R32:     { name: 'R-32',     Tb: -51.7, Tc: 78.1,  Pc: 5.782, hfg0: 315,  cpL: 1.85, cpV: 1.18, gamma: 1.24 },
    NH3:     { name: 'NH₃',      Tb: -33.3, Tc: 132.4, Pc: 11.33, hfg0: 1260, cpL: 4.65, cpV: 2.35, gamma: 1.31 },
    R1234ze: { name: 'R-1234ze', Tb: -19.0, Tc: 109.4, Pc: 3.635, hfg0: 195,  cpL: 1.38, cpV: 0.90, gamma: 1.10 }
  };

  const state = {
    running: true,
    ref: 'R134a',
    stage: 'all', // 'all' | 'comp' | 'cond' | 'exp' | 'evap'
    tEvap: 2,     // deg C
    tCond: 40,    // deg C
    sh: 5,        // K superheat
    sc: 4,        // K subcooling
    etaC: 78,     // % isentropic efficiency
    qLoad: 200,   // kW cooling load
    phase: 0,
    lastTime: performance.now(),
    thermo: null
  };

  function satPressureMPa(refKey, T_C) {
    const r = REFRIGERANTS[refKey];
    const TbK = r.Tb + 273.15;
    const TcK = r.Tc + 273.15;
    const TK = Math.max(180, Math.min(TcK, T_C + 273.15));
    const pAtm = 0.101325;
    const slope = Math.log(r.Pc / pAtm) / (1 / TbK - 1 / TcK);
    const pMPa = pAtm * Math.exp(slope * (1 / TbK - 1 / TK));
    return Math.max(0.02, Math.min(r.Pc, pMPa));
  }

  function computeThermo() {
    const r = REFRIGERANTS[state.ref];
    const tE = Math.min(state.tEvap, state.tCond - 6);
    const tC = state.tCond;
    const pE = satPressureMPa(state.ref, tE);
    const pC = satPressureMPa(state.ref, tC);
    const pr = pC / pE;

    // Reference saturated liquid enthalpy at 0 C = 200 kJ/kg
    const hfE = 200 + r.cpL * tE;
    const hfgE = r.hfg0 * Math.pow(Math.max(0.15, (r.Tc - tE) / r.Tc), 0.38);
    const hgE = hfE + hfgE;

    // State 1: Evaporator outlet (saturated vapor + superheat)
    const T1 = tE + state.sh;
    const h1 = hgE + r.cpV * state.sh;

    // State 2: Compressor discharge
    const T1K = T1 + 273.15;
    const T2sK = T1K * Math.pow(pr, (r.gamma - 1) / r.gamma);
    const T2K = T1K + (T2sK - T1K) / (state.etaC / 100);
    const T2 = T2K - 273.15;
    const dhIsen = r.cpV * (T2sK - T1K);
    const wSpec = dhIsen / (state.etaC / 100);
    const h2 = h1 + wSpec;

    // State 3: Condenser outlet (saturated liquid - subcooling)
    const hfC = 200 + r.cpL * tC;
    const hfgC = r.hfg0 * Math.pow(Math.max(0.15, (r.Tc - tC) / r.Tc), 0.38);
    const hgC = hfC + hfgC;
    const T3 = tC - state.sc;
    const h3 = hfC - r.cpL * state.sc;

    // State 4: Expansion valve outlet (isenthalpic: h4 = h3)
    const h4 = h3;
    const x4 = Math.max(0, Math.min(1, (h4 - hfE) / hfgE));

    const qLSpec = Math.max(10, h1 - h4);
    const qHSpec = h2 - h3;
    const cop = qLSpec / wSpec;
    const copMax = (tE + 273.15) / Math.max(1, (tC - tE));

    const mdot = state.qLoad / qLSpec; // kg/s
    const wTotal = mdot * wSpec;       // kW
    const qHTotal = state.qLoad + wTotal;

    // Chilled water & cooling water temperatures
    const tChwOut = tE + 5;
    const tChwIn = tChwOut + 5;
    const tCwIn = tC - 8;
    const tCwOut = tCwIn + 5;

    return {
      tE, tC, pE, pC, pr,
      hfE, hgE, hfC, hgC,
      T1, h1, T2, h2, T3, h3, h4, x4,
      qLSpec, wSpec, qHSpec, cop, copMax,
      mdot, wTotal, qHTotal,
      tChwIn, tChwOut, tCwIn, tCwOut
    };
  }

  function updateUI() {
    const th = computeThermo();
    state.thermo = th;

    tEvapVal.textContent = `${state.tEvap} ℃`;
    tCondVal.textContent = `${state.tCond} ℃`;
    shVal.textContent = `${state.sh} K`;
    scVal.textContent = `${state.sc} K`;
    etaVal.textContent = `${state.etaC} %`;
    loadVal.textContent = `${state.qLoad} kW`;

    kpiCop.textContent = th.cop.toFixed(2);
    kpiCopMax.textContent = `逆カルノー上限 ${th.copMax.toFixed(2)}`;
    kpiWork.textContent = `${th.wTotal.toFixed(1)} kW`;
    kpiQh.textContent = `${th.qHTotal.toFixed(1)} kW`;
    kpiPr.textContent = `${th.pr.toFixed(2)} (ΔT=${(th.tC - th.tE).toFixed(0)}K)`;
    copBadge.textContent = `COP = ${th.cop.toFixed(2)} | 圧力比 ${th.pr.toFixed(2)}`;

    const stageInfo = {
      all: {
        title: '全体サイクル：蒸気圧縮冷凍サイクル（①→②→③→④）',
        desc: `冷媒 ${REFRIGERANTS[state.ref].name} が蒸発器で冷水（${th.tChwIn.toFixed(0)}℃→${th.tChwOut.toFixed(0)}℃）から熱 ${state.qLoad} kW を奪って蒸発し、圧縮機で仕事 ${th.wTotal.toFixed(1)} kW を加えて高温高圧化。凝縮器で冷却水（${th.tCwIn.toFixed(0)}℃→${th.tCwOut.toFixed(0)}℃）へ ${th.qHTotal.toFixed(1)} kW を放熱した後、減圧機構で膨張して低温低圧に戻ります。`
      },
      comp: {
        title: '① → ② 圧縮行程（ターボ式圧縮機：断熱圧縮）',
        desc: `低圧の冷媒ガス（${th.pE.toFixed(2)} MPa, ${th.T1.toFixed(1)}℃）を羽根車で圧縮し、高圧・高温のガス（${th.pC.toFixed(2)} MPa, ${th.T2.toFixed(1)}℃）にします。p-h線図では比エンタルピーが h₁→h₂（+${th.wSpec.toFixed(1)} kJ/kg）だけ増加し、これが投入動力 W = ${th.wTotal.toFixed(1)} kW となります。`
      },
      cond: {
        title: '② → ③ 凝縮行程（凝縮器・冷却塔：等圧放熱）',
        desc: `高温高圧の冷媒ガスが冷却水（${th.tCwIn.toFixed(0)}℃→${th.tCwOut.toFixed(0)}℃）に潜熱・顕熱を奪われ、圧力一定のままで液体に凝縮します（放熱量 q_H = h₂ - h₃ = ${th.qHSpec.toFixed(1)} kJ/kg）。温まった冷却水は冷却塔で外気へ放熱して戻ります。`
      },
      exp: {
        title: '③ → ④ 膨張行程（減圧機構：等エンタルピー膨張）',
        desc: `高圧の液冷媒（${th.pC.toFixed(2)} MPa, ${th.T3.toFixed(1)}℃）が狭いオリフィス・フロート弁を通過することで急激に減圧され（${th.pE.toFixed(2)} MPa）、一部がフラッシュ蒸発して低温の気液二相流（乾き度 x₄ = ${(th.x4 * 100).toFixed(1)}%）になります。仕事の出入りがないため比エンタルピーは一定（h₃ = h₄）です。`
      },
      evap: {
        title: '④ → ① 蒸発行程（蒸発器：等圧吸熱・冷却）',
        desc: `低温低圧（${th.tE.toFixed(1)}℃）の冷媒液が、冷水（${th.tChwIn.toFixed(0)}℃→${th.tChwOut.toFixed(0)}℃）から気化熱を奪って沸騰・蒸発します。この吸熱量 q_L = h₁ - h₄ = ${th.qLSpec.toFixed(1)} kJ/kg が冷凍能力（${state.qLoad} kW）になります。`
      }
    };
    const info = stageInfo[state.stage];
    stageDetailTitle.textContent = info.title;
    stageDesc.textContent = info.desc;
  }

  function drawArrow(ctx, x1, y1, x2, y2, color, lw = 2.5, head = 8) {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(ang - 0.45), y2 - head * Math.sin(ang - 0.45));
    ctx.lineTo(x2 - head * Math.cos(ang + 0.45), y2 - head * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Draw Process Flow Diagram (matching media_1797093642927_8ae9a360.png)
  function drawPFD() {
    const W = pfdCanvas.width;
    const H = pfdCanvas.height;
    const ctx = ctxPfd;
    const th = state.thermo || computeThermo();

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fcfdf9';
    ctx.fillRect(0, 0, W, H);

    // Highlight box when specific stage selected
    const hlBoxes = {
      comp: [220, 26, 200, 106, '#ea580c'],
      cond: [410, 102, 195, 225, '#dc2626'],
      exp:  [280, 185, 118, 140, '#475569'],
      evap: [115, 102, 165, 225, '#0284c7']
    };
    if (state.stage !== 'all' && hlBoxes[state.stage]) {
      const [hx, hy, hw, hh, col] = hlBoxes[state.stage];
      ctx.save();
      ctx.fillStyle = col + '14';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.roundRect(hx, hy, hw, hh, 12);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 1. Pipes connecting Evaporator -> Compressor -> Condenser -> Expansion -> Evaporator
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Suction pipe (1)
    ctx.strokeStyle = '#bae6fd';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(195, 118); ctx.lineTo(195, 72); ctx.lineTo(315, 72);
    ctx.stroke();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Discharge pipe (2)
    ctx.strokeStyle = '#fed7aa';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(325, 72); ctx.lineTo(485, 72); ctx.lineTo(485, 118);
    ctx.stroke();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();

    // 2. Evaporator Vessel (left)
    ctx.save();
    const evapGrad = ctx.createLinearGradient(0, 115, 0, 310);
    evapGrad.addColorStop(0, '#e0f2fe');
    evapGrad.addColorStop(0.5, '#bbf7d0');
    evapGrad.addColorStop(1, '#34d399');
    ctx.fillStyle = evapGrad;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(128, 115, 134, 195, 14);
    ctx.fill();
    ctx.stroke();

    // Rising vapor bubbles in Evaporator
    for (let b = 0; b < 8; b++) {
      const bx = 148 + ((b * 19) % 94);
      const by = 270 - ((state.phase * 55 + b * 22) % 135);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(bx, by, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Chilled water coil (12C -> 7C)
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(15, 210); ctx.lineTo(232, 210);
    ctx.lineTo(232, 224); ctx.lineTo(148, 224);
    ctx.lineTo(148, 238); ctx.lineTo(232, 238);
    ctx.lineTo(232, 252); ctx.lineTo(65, 252); ctx.lineTo(65, 280);
    ctx.stroke();

    // Chilled water pump (bottom left)
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(65, 294, 14, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.fillRect(32, 286, 20, 16);
    ctx.strokeRect(32, 286, 20, 16);
    ctx.restore();

    // 3. Expansion Mechanism (middle)
    ctx.save();
    ctx.fillStyle = '#a7f3d0';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    // Pipe bridges
    ctx.fillRect(262, 270, 28, 16);
    ctx.strokeRect(262, 270, 28, 16);
    ctx.fillRect(390, 250, 28, 16);
    ctx.strokeRect(390, 250, 28, 16);
    ctx.beginPath();
    ctx.roundRect(290, 198, 100, 112, 12);
    ctx.fill();
    ctx.stroke();
    // Float valve ball
    const floatY = 236 + Math.sin(state.phase * 3) * 2.5;
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(340, floatY, 10, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.restore();

    // 4. Condenser Vessel (right-center)
    ctx.save();
    const condGrad = ctx.createLinearGradient(0, 115, 0, 310);
    condGrad.addColorStop(0, '#fef3c7');
    condGrad.addColorStop(0.65, '#bbf7d0');
    condGrad.addColorStop(1, '#34d399');
    ctx.fillStyle = condGrad;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(418, 115, 134, 195, 14);
    ctx.fill();
    ctx.stroke();

    // Condensing droplets falling
    for (let d = 0; d < 7; d++) {
      const dx = 442 + ((d * 21) % 86);
      const dy = 158 + ((state.phase * 60 + d * 24) % 95);
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.arc(dx, dy, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cooling water coil (32C -> 37C)
    ctx.strokeStyle = '#e11d48';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(695, 140); ctx.lineTo(695, 152); ctx.lineTo(445, 152);
    ctx.lineTo(445, 168); ctx.lineTo(525, 168);
    ctx.lineTo(525, 184); ctx.lineTo(445, 184);
    ctx.lineTo(445, 200); ctx.lineTo(645, 200); ctx.lineTo(645, 278);
    ctx.stroke();

    // Cooling water pump
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(645, 286, 13, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(658, 286); ctx.lineTo(745, 286); ctx.lineTo(745, 212);
    ctx.stroke();
    ctx.restore();

    // 5. Cooling Tower (far right)
    ctx.save();
    ctx.fillStyle = '#f1f5f9';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(700, 72, 92, 148, 12);
    ctx.fill();
    ctx.stroke();
    // Water basin
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(704, 186, 84, 30);
    // Rising warm air plumes from cooling tower
    for (let k = -1; k <= 1; k += 2) {
      drawArrow(ctx, 746 + k * 14, 78, 746 + k * 14, 34, '#ec4899', 2.6, 7);
    }
    ctx.restore();

    // 6. Turbo Compressor (top center)
    ctx.save();
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(320, 72, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Rotating impeller blades
    for (let b = 0; b < 6; b++) {
      const ang = state.phase * 6 + (b / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(320, 72);
      ctx.lineTo(320 + Math.cos(ang) * 18, 72 + Math.sin(ang) * 18);
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ctx.restore();

    // 7. Flow Arrows & Labels
    drawArrow(ctx, 232, 68, 275, 68, '#10b981', 2.8, 8);
    drawArrow(ctx, 365, 68, 415, 68, '#ea580c', 2.8, 8);
    drawArrow(ctx, 95, 194, 52, 194, '#0284c7', 2.5, 7);
    drawArrow(ctx, 52, 240, 95, 240, '#db2777', 2.5, 7);
    drawArrow(ctx, 565, 142, 610, 142, '#db2777', 2.5, 7);
    drawArrow(ctx, 610, 188, 565, 188, '#0284c7', 2.5, 7);

    ctx.save();
    ctx.font = '700 12px "Zen Maru Gothic", sans-serif';
    ctx.fillStyle = '#1a2118';
    ctx.textAlign = 'center';
    ctx.fillText('圧縮機 (ターボ式)', 320, 114);
    ctx.fillText('蒸発器', 195, 330);
    ctx.fillText('減圧機構', 340, 330);
    ctx.fillText('凝縮器', 485, 330);
    ctx.fillText('冷却塔', 746, 24);
    ctx.font = '700 11px "Zen Maru Gothic", sans-serif';
    ctx.fillStyle = '#4a5748';
    ctx.fillText('冷水ポンプ', 65, 326);
    ctx.fillText('冷却水ポンプ', 645, 316);

    // Live temperatures on PFD
    ctx.font = '700 11px monospace';
    ctx.fillStyle = '#0369a1';
    ctx.fillText(`冷水 ${th.tChwOut.toFixed(0)}℃`, 68, 186);
    ctx.fillStyle = '#be185d';
    ctx.fillText(`${th.tChwIn.toFixed(0)}℃`, 72, 232);
    ctx.fillText(`冷却水 ${th.tCwOut.toFixed(0)}℃`, 590, 134);
    ctx.fillStyle = '#0369a1';
    ctx.fillText(`${th.tCwIn.toFixed(0)}℃`, 590, 180);

    // State numbers ①②③④ on PFD
    const badge = (x, y, txt, col) => {
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = col;
      ctx.font = '700 12px sans-serif';
      ctx.fillText(txt, x, y + 4);
    };
    badge(216, 72, '1', '#0284c7');
    badge(460, 72, '2', '#ea580c');
    badge(396, 258, '3', '#dc2626');
    badge(276, 278, '4', '#059669');

    // 熱・仕事の出入り表示 (PFD内)
    // 蒸発器への吸熱 Q_L
    drawArrow(ctx, 195, 166, 195, 134, '#0284c7', 3.0, 9);
    ctx.fillStyle = '#0369a1';
    ctx.font = '700 11px "Zen Maru Gothic", sans-serif';
    ctx.fillText(`吸熱 Q_L = ${state.qLoad.toFixed(0)} kW`, 195, 182);

    // 圧縮機への投入仕事 W_in
    drawArrow(ctx, 320, 14, 320, 42, '#ea580c', 3.0, 9);
    ctx.fillStyle = '#c2410c';
    ctx.fillText(`仕事 W_in = ${th.wTotal.toFixed(1)} kW`, 320, 11);

    // 凝縮器からの放熱 Q_H
    drawArrow(ctx, 520, 168, 578, 168, '#dc2626', 3.0, 9);
    ctx.fillStyle = '#b91c1c';
    ctx.fillText(`放熱 Q_H = ${th.qHTotal.toFixed(1)} kW`, 558, 126);
    ctx.restore();
  }

  // Draw p-h Diagram (matching media_1797093649704_1395ca74.jpg)
  function drawPHDiagram() {
    const W = phCanvas.width;
    const H = phCanvas.height;
    const ctx = ctxPh;
    const th = state.thermo || computeThermo();
    const r = REFRIGERANTS[state.ref];

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fcfdf9';
    ctx.fillRect(0, 0, W, H);

    const padL = 56, padR = 26, padT = 28, padB = 46;
    const pw = W - padL - padR;
    const ph = H - padT - padB;

    const hMin = 200 + r.cpL * (-45);
    const hMax = 200 + r.hfg0 * 1.42;
    const pMin = Math.max(0.04, satPressureMPa(state.ref, -32));
    const pMax = r.Pc * 1.25;

    const mapH = h => padL + ((h - hMin) / (hMax - hMin)) * pw;
    const mapP = p => padT + ph - ((Math.log(p) - Math.log(pMin)) / (Math.log(pMax) - Math.log(pMin))) * ph;

    // Build saturation dome points
    const domeL = [];
    const domeR = [];
    const steps = 36;
    const Tstart = -32;
    for (let i = 0; i <= steps; i++) {
      const T = Tstart + (i / steps) * (r.Tc - Tstart);
      const p = satPressureMPa(state.ref, T);
      const hf = 200 + r.cpL * T;
      const hfg = r.hfg0 * Math.pow(Math.max(0, (r.Tc - T) / r.Tc), 0.38);
      const hg = hf + hfg;
      domeL.push([mapH(hf), mapP(p)]);
      domeR.push([mapH(hg), mapP(p)]);
    }
    const critPt = domeL[domeL.length - 1];

    // Background regions: Gas everywhere, Liquid on left of domeL, Two-phase inside dome
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, pw, ph);
    ctx.clip();

    // Vapor region background (right & above)
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.fillRect(padL, padT, pw, ph);

    // Liquid region on left of saturation dome
    ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
    ctx.beginPath();
    ctx.moveTo(padL, padT + ph);
    ctx.lineTo(padL, padT);
    ctx.lineTo(critPt[0], padT);
    for (let i = domeL.length - 1; i >= 0; i--) {
      ctx.lineTo(domeL[i][0], domeL[i][1]);
    }
    ctx.closePath();
    ctx.fill();

    // Two-phase dome fill
    ctx.fillStyle = 'rgba(134, 239, 172, 0.44)';
    ctx.beginPath();
    domeL.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    for (let i = domeR.length - 1; i >= 0; i--) {
      ctx.lineTo(domeR[i][0], domeR[i][1]);
    }
    ctx.closePath();
    ctx.fill();

    // Saturation dome outline
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    domeL.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    for (let i = domeR.length - 1; i >= 0; i--) {
      ctx.lineTo(domeR[i][0], domeR[i][1]);
    }
    ctx.stroke();

    // Critical point
    ctx.fillStyle = '#1a2118';
    ctx.beginPath();
    ctx.arc(critPt[0], critPt[1], 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '700 11px "Zen Maru Gothic", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('臨界点', critPt[0] + 8, critPt[1] + 4);

    // Region Labels
    ctx.fillStyle = '#92400e';
    ctx.fillText('液体', padL + 16, padT + 22);
    ctx.fillStyle = '#166534';
    ctx.textAlign = 'center';
    ctx.fillText('気液混合', critPt[0] - 12, padT + ph * 0.48);
    ctx.fillStyle = '#0369a1';
    ctx.textAlign = 'right';
    ctx.fillText('気体', padL + pw - 16, padT + 22);

    // 4 Cycle State Points
    const p1 = [mapH(th.h1), mapP(th.pE)];
    const p2 = [mapH(th.h2), mapP(th.pC)];
    const p3 = [mapH(th.h3), mapP(th.pC)];
    const p4 = [mapH(th.h4), mapP(th.pE)];

    // Highlight active process if selected
    const segColor = (key, def) => (state.stage === 'all' || state.stage === key ? def : 'rgba(100,116,139,0.35)');
    const segW = (key) => (state.stage === key ? 4.4 : 2.8);

    // 1 -> 2 Compression
    drawArrow(ctx, p1[0], p1[1], p2[0], p2[1], segColor('comp', '#ea580c'), segW('comp'), 9);
    // 2 -> 3 Condensation
    drawArrow(ctx, p2[0], p2[1], p3[0], p3[1], segColor('cond', '#dc2626'), segW('cond'), 9);
    // 3 -> 4 Expansion
    drawArrow(ctx, p3[0], p3[1], p4[0], p4[1], segColor('exp', '#1e293b'), segW('exp'), 9);
    // 4 -> 1 Evaporation
    drawArrow(ctx, p4[0], p4[1], p1[0], p1[1], segColor('evap', '#0284c7'), segW('evap'), 9);

    // Process labels + Heat/Work arrows on Mollier (p-h) diagram
    const midCondX = (p2[0] + p3[0]) * 0.5;
    const midEvapX = (p4[0] + p1[0]) * 0.5;
    const midCompX = (p1[0] + p2[0]) * 0.5;

    // 放熱 q_H (上向き矢印: 凝縮器から外部へ放出)
    drawArrow(ctx, midCondX, p2[1] - 2, midCondX, p2[1] - 26, '#dc2626', 2.4, 8);
    // 吸熱 q_L (上向き矢印: 外部から蒸発器へ吸収)
    drawArrow(ctx, midEvapX, p4[1] + 24, midEvapX, p4[1] + 3, '#0284c7', 2.4, 8);
    // 圧縮仕事 w_in
    drawArrow(ctx, midCompX + 26, (p1[1] + p2[1]) * 0.5, midCompX + 6, (p1[1] + p2[1]) * 0.5, '#ea580c', 2.2, 7);

    ctx.font = '700 11px "Zen Maru Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#dc2626';
    ctx.fillText(`凝縮行程：放熱 q_H = ${th.qHSpec.toFixed(1)} kJ/kg`, midCondX, p2[1] - 30);
    ctx.fillStyle = '#0284c7';
    ctx.fillText(`蒸発行程：吸熱 q_L = ${th.qLSpec.toFixed(1)} kJ/kg`, midEvapX, p4[1] + 38);
    ctx.fillStyle = '#1e293b';
    ctx.textAlign = 'right';
    ctx.fillText('膨張 (h₃=h₄)', p3[0] - 8, (p3[1] + p4[1]) * 0.5 + 4);
    ctx.fillStyle = '#ea580c';
    ctx.textAlign = 'left';
    ctx.fillText(`圧縮仕事 w_in = ${th.wSpec.toFixed(1)} kJ/kg`, midCompX + 28, (p1[1] + p2[1]) * 0.5 + 4);

    // Dashed projection lines to h-axis for Cooling Capacity vs Compressor Work
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    [p4[0], p1[0], p2[0]].forEach((hx, idx) => {
      const py = idx === 2 ? p2[1] : p4[1];
      ctx.beginPath();
      ctx.moveTo(hx, py);
      ctx.lineTo(hx, padT + ph);
      ctx.stroke();
    });
    ctx.setLineDash([]);

    // Numbered State Circles ①②③④
    const drawNode = (pt, num, dx, dy, col) => {
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(pt[0] + dx, pt[1] + dy, 11, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = col;
      ctx.font = '700 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(num, pt[0] + dx, pt[1] + dy + 4);
    };
    drawNode(p1, '1', 16, 14, '#0284c7');
    drawNode(p2, '2', 16, -12, '#ea580c');
    drawNode(p3, '3', -16, -12, '#dc2626');
    drawNode(p4, '4', -16, 14, '#059669');
    ctx.restore();

    // Axes
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, padT + ph);
    ctx.lineTo(padL + pw, padT + ph);
    ctx.stroke();

    // Axis titles & span labels
    ctx.font = '700 11px "Zen Maru Gothic", sans-serif';
    ctx.fillStyle = '#1a2118';
    ctx.textAlign = 'center';
    ctx.fillText('比エンタルピー h [kJ/kg]', padL + pw / 2, H - 8);
    ctx.save();
    ctx.translate(16, padT + ph / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('圧力 p [MPa] (対数)', 0, 0);
    ctx.restore();

    // Bottom span indicators for Cooling Heat (h1-h4) and Work (h2-h1)
    const ySpan = padT + ph - 10;
    drawArrow(ctx, mapH(th.h4), ySpan, mapH(th.h1), ySpan, '#0284c7', 1.8, 6);
    drawArrow(ctx, mapH(th.h1), ySpan, mapH(th.h2), ySpan, '#ea580c', 1.8, 6);
    ctx.font = '700 10px "Zen Maru Gothic", sans-serif';
    ctx.fillStyle = '#0369a1';
    ctx.textAlign = 'center';
    ctx.fillText(`冷却熱量 ${th.qLSpec.toFixed(0)}`, (mapH(th.h4) + mapH(th.h1)) * 0.5, ySpan - 5);
    ctx.fillStyle = '#c2410c';
    ctx.fillText(`動力 ${th.wSpec.toFixed(0)}`, (mapH(th.h1) + mapH(th.h2)) * 0.5, ySpan - 5);
  }

  // Event Listeners
  refBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      refBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.ref = btn.dataset.ref;
      updateUI();
    });
  });

  stageTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      stageTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      state.stage = tab.dataset.stage;
      updateUI();
    });
  });

  [tEvapSlider, tCondSlider, shSlider, scSlider, etaSlider, loadSlider].forEach(el => {
    el.addEventListener('input', () => {
      state.tEvap = Number(tEvapSlider.value);
      state.tCond = Math.max(state.tEvap + 8, Number(tCondSlider.value));
      tCondSlider.value = state.tCond;
      state.sh = Number(shSlider.value);
      state.sc = Number(scSlider.value);
      state.etaC = Number(etaSlider.value);
      state.qLoad = Number(loadSlider.value);
      updateUI();
    });
  });

  btnPlayPause.addEventListener('click', () => {
    state.running = !state.running;
    btnPlayPause.textContent = state.running ? '⏸ 停止' : '▶ 再生';
  });

  btnReset.addEventListener('click', () => {
    state.tEvap = 2; state.tCond = 40; state.sh = 5; state.sc = 4; state.etaC = 78; state.qLoad = 200;
    tEvapSlider.value = 2; tCondSlider.value = 40; shSlider.value = 5; scSlider.value = 4; etaSlider.value = 78; loadSlider.value = 200;
    state.stage = 'all';
    stageTabs.forEach(t => t.classList.toggle('active', t.dataset.stage === 'all'));
    updateUI();
  });

  btnTheory.addEventListener('click', () => theoryModal.classList.add('open'));
  btnCloseTheory.addEventListener('click', () => theoryModal.classList.remove('open'));
  theoryModal.addEventListener('click', (e) => {
    if (e.target === theoryModal) theoryModal.classList.remove('open');
  });

  function animate(now) {
    const dt = Math.min(0.05, (now - state.lastTime) / 1000);
    state.lastTime = now;
    if (state.running) state.phase += dt;

    drawPFD();
    drawPHDiagram();
    requestAnimationFrame(animate);
  }

  updateUI();
  requestAnimationFrame(animate);
})();
