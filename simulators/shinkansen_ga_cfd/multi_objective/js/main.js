/**
 * main.js (多目的GA: NSGA-II)
 * 目的1: 抗力係数 Cd 最小化 / 目的2: 先頭車客室座席数 最大化
 */

import { BASELINE_N700_SPEC } from './dxf-parser.js';
import { getGeneSpecs, buildTrainProfile, rasterizeTrainToGrid } from './geometry.js';
import { TunnelCFDSolver } from './cfd-solver.js';
import { NSGA2Optimizer, evaluateSeats } from './nsga2-optimizer.js';
import { MultiObjectiveVisualizer } from './pareto-visualizer.js';

const els = {
    paretoCanvas: document.getElementById('paretoCanvas'),
    flowCanvas: document.getElementById('flowCanvas'),
    btnStartNSGA2: document.getElementById('btnStartNSGA2'),
    btnStopNSGA2: document.getElementById('btnStopNSGA2'),
    btnExportDXF: document.getElementById('btnExportDXF'),
    btnExportJSON: document.getElementById('btnExportJSON'),

    speedKmh: document.getElementById('speedKmh'),
    tunnelHeight: document.getElementById('tunnelHeight'),
    gridRes: document.getElementById('gridRes'),
    cfdSteps: document.getElementById('cfdSteps'),
    compCorr: document.getElementById('compCorr'),
    extendBody: document.getElementById('extendBody'),

    popSize: document.getElementById('popSize'),
    maxGen: document.getElementById('maxGen'),
    mutRate: document.getElementById('mutRate'),
    minSeats: document.getElementById('minSeats'),

    vizMode: document.getElementById('vizMode'),
    showStreamlines: document.getElementById('showStreamlines'),
    showBaselineOverlay: document.getElementById('showBaselineOverlay'),
    showCadDetails: document.getElementById('showCadDetails'),

    statMach: document.getElementById('statMach'),
    statBlockage: document.getElementById('statBlockage'),
    statReynolds: document.getElementById('statReynolds'),

    statBaseInfo: document.getElementById('statBaseInfo'),
    statMinCdInfo: document.getElementById('statMinCdInfo'),
    statFullSeatInfo: document.getElementById('statFullSeatInfo'),
    statSelectedInfo: document.getElementById('statSelectedInfo'),

    progressBar: document.getElementById('progressBar'),
    progressText: document.getElementById('progressText'),
    paretoTableBody: document.getElementById('paretoTableBody'),
    geneTableBody: document.getElementById('geneTableBody'),
    logArea: document.getElementById('logArea'),
};

const visualizer = new MultiObjectiveVisualizer(els.paretoCanvas, els.flowCanvas);
const baselineGenes = { ...BASELINE_N700_SPEC.genes };

let nsga2Instance = null;
let currentParetoFront = [];
let currentAllPop = [];
let baselineInd = null;
let selectedInd = null;
let lastField = null;

function appendLog(msg) {
    const time = new Date().toLocaleTimeString('ja-JP', { hour12: false });
    els.logArea.textContent += `[${time}] ${msg}\n`;
    els.logArea.scrollTop = els.logArea.scrollHeight;
}

function getCFDConfig() {
    const resPreset = els.gridRes.value;
    let nx = 160, ny = 48;
    if (resPreset === 'fast') { nx = 128; ny = 40; }
    else if (resPreset === 'fine') { nx = 240; ny = 64; }
    return {
        nx, ny,
        domainLength: 52.0,
        tunnelHeight: parseFloat(els.tunnelHeight.value),
        speedKmh: parseFloat(els.speedKmh.value),
        xOffset: 10.0,
        compressibilityCorrection: els.compCorr.checked,
        extendToOutlet: els.extendBody.checked,
    };
}

function updatePhysicsBadges(cfg) {
    const uInf = cfg.speedKmh / 3.6;
    const mach = uInf / 343.2;
    const blockage = (3.706 - 0.38) / cfg.tunnelHeight;
    const re = (uInf * 3.706) / 1.51e-5;
    els.statMach.textContent = `M = ${mach.toFixed(3)}`;
    els.statBlockage.textContent = `β = ${(blockage * 100).toFixed(1)}%`;
    els.statReynolds.textContent = `Re = ${(re / 1e7).toFixed(2)}×10⁷`;
}

function renderGeneTable(genes) {
    els.geneTableBody.innerHTML = '';
    const specs = getGeneSpecs(false);
    for (const spec of specs) {
        const b = baselineGenes[spec.key];
        const o = genes[spec.key];
        const diff = o - b;
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${spec.label}</td>
            <td class="num">${b.toFixed(2)}</td>
            <td class="num highlight">${o.toFixed(2)}</td>
            <td class="num ${diff < 0 ? 'neg' : 'pos'}">${diff >= 0 ? '+' : ''}${diff.toFixed(2)}</td>
        `;
        els.geneTableBody.appendChild(tr);
    }
}

function renderParetoTable() {
    els.paretoTableBody.innerHTML = '';
    const sorted = [...currentParetoFront].sort((a, b) => b.effectiveSeats - a.effectiveSeats);
    sorted.forEach((ind, idx) => {
        const tr = document.createElement('tr');
        if (selectedInd && selectedInd.id === ind.id) tr.classList.add('selected-row');
        const imp = baselineInd ? ((baselineInd.cd - ind.cd) / baselineInd.cd) * 100 : 0;
        tr.innerHTML = `
            <td class="num">#${idx + 1}</td>
            <td class="num highlight">${ind.effectiveSeats.toFixed(1)} 席 (${ind.discreteSeats})</td>
            <td class="num">${ind.cd.toFixed(4)}</td>
            <td class="num ${imp >= 0 ? 'neg' : 'pos'}">${imp >= 0 ? '-' : '+'}${Math.abs(imp).toFixed(2)}%</td>
            <td class="num">${ind.genes.noseLength.toFixed(2)} m</td>
        `;
        tr.addEventListener('click', () => selectParetoIndividual(ind));
        els.paretoTableBody.appendChild(tr);
    });
}

function selectParetoIndividual(ind) {
    if (!ind) return;
    selectedInd = ind;
    const cfg = getCFDConfig();
    const totalSteps = parseInt(els.cfdSteps.value, 10);
    const solver = new TunnelCFDSolver(cfg);
    const prof = buildTrainProfile(ind.genes, cfg.domainLength);
    const chi = rasterizeTrainToGrid(prof, solver.nx, solver.ny, solver.dx, solver.dy, solver.xOffset, cfg.extendToOutlet);
    solver.initialize(chi);
    solver.runToSteady(Math.min(totalSteps, 150), 3);
    lastField = solver.getFieldData();

    els.statSelectedInfo.textContent = `${ind.effectiveSeats.toFixed(1)}席 / Cd=${ind.cd.toFixed(4)} (L=${ind.genes.noseLength.toFixed(2)}m)`;
    renderGeneTable(ind.genes);
    renderParetoTable();
    redrawAll();
}

function redrawAll() {
    const cfg = getCFDConfig();
    visualizer.drawParetoFront(currentParetoFront, currentAllPop, baselineInd, selectedInd);
    visualizer.drawFlowField(lastField, {
        mode: els.vizMode.value,
        genes: selectedInd ? selectedInd.genes : baselineGenes,
        baselineGenes,
        cfdConfig: cfg,
        showStreamlines: els.showStreamlines.checked,
        showBaselineOverlay: els.showBaselineOverlay.checked,
        showCadDetails: els.showCadDetails.checked,
    });
}

function updateKPIs() {
    if (baselineInd) {
        els.statBaseInfo.textContent = `65.0席 / Cd=${baselineInd.cd.toFixed(4)}`;
    }
    if (currentParetoFront.length > 0) {
        const minCdInd = [...currentParetoFront].sort((a, b) => a.cd - b.cd)[0];
        els.statMinCdInfo.textContent = `${minCdInd.effectiveSeats.toFixed(1)}席 / Cd=${minCdInd.cd.toFixed(4)}`;

        const fullSeats = currentParetoFront.filter((p) => p.effectiveSeats >= 64.5);
        if (fullSeats.length > 0) {
            const bestFull = [...fullSeats].sort((a, b) => a.cd - b.cd)[0];
            els.statFullSeatInfo.textContent = `65席確保 / Cd=${bestFull.cd.toFixed(4)}`;
        } else {
            const maxSeat = [...currentParetoFront].sort((a, b) => b.effectiveSeats - a.effectiveSeats)[0];
            els.statFullSeatInfo.textContent = `${maxSeat.effectiveSeats.toFixed(1)}席 / Cd=${maxSeat.cd.toFixed(4)}`;
        }
    }
}

els.paretoCanvas.addEventListener('click', (ev) => {
    const rect = els.paretoCanvas.getBoundingClientRect();
    const scaleX = els.paretoCanvas.width / rect.width;
    const scaleY = els.paretoCanvas.height / rect.height;
    const cx = (ev.clientX - rect.left) * scaleX;
    const cy = (ev.clientY - rect.top) * scaleY;
    const hit = visualizer.hitTestParetoPoint(cx, cy);
    if (hit) {
        selectParetoIndividual(hit);
        appendLog(`パレート解を選択: ${hit.effectiveSeats.toFixed(1)}席, Cd=${hit.cd.toFixed(4)}, L_nose=${hit.genes.noseLength.toFixed(2)}m`);
    }
});

els.btnStartNSGA2.addEventListener('click', async () => {
    els.btnStartNSGA2.disabled = true;
    els.btnStopNSGA2.disabled = false;

    const cfg = getCFDConfig();
    updatePhysicsBadges(cfg);

    const popSize = parseInt(els.popSize.value, 10);
    const maxGen = parseInt(els.maxGen.value, 10);
    const mutRate = parseFloat(els.mutRate.value);
    const minSeatsRequired = parseInt(els.minSeats.value, 10);
    const totalSteps = parseInt(els.cfdSteps.value, 10);

    nsga2Instance = new NSGA2Optimizer({
        populationSize: popSize,
        maxGenerations: maxGen,
        mutationRate: mutRate,
        minSeatsRequired,
        baselineGenes,
        cfdConfig: cfg,
        totalSteps,
        mgCycles: 3,
        onLog: (m) => appendLog(m),
        onProgress: ({ generation, completed, total, lastCd, lastSeats }) => {
            const pct = Math.round((completed / total) * 100);
            els.progressBar.style.width = `${pct}%`;
            els.progressText.textContent = `世代 ${generation + 1}/${maxGen}: 個体 ${completed}/${total} (Cd=${lastCd.toFixed(3)}, ${lastSeats.toFixed(1)}席)`;
        },
        onGenerationComplete: (gen, front, pop, base) => {
            currentParetoFront = front;
            currentAllPop = pop;
            baselineInd = base;
            updateKPIs();

            // バランス解（中央付近）を自動選択して可視化
            const midIdx = Math.floor(front.length / 2);
            if (front[midIdx]) {
                selectParetoIndividual(front[midIdx]);
            } else {
                redrawAll();
            }

            const minCd = front.length ? Math.min(...front.map((p) => p.cd)).toFixed(4) : '—';
            appendLog(`世代 ${gen}: パレート解=${front.length}個, 最小Cd=${minCd}`);
        },
    });

    await nsga2Instance.run();
    els.btnStartNSGA2.disabled = false;
    els.btnStopNSGA2.disabled = true;
});

els.btnStopNSGA2.addEventListener('click', () => {
    if (nsga2Instance) {
        nsga2Instance.stop();
        appendLog('NSGA-II 停止要求を送信しました...');
    }
});

els.btnExportDXF.addEventListener('click', () => {
    const genes = selectedInd ? selectedInd.genes : baselineGenes;
    const prof = buildTrainProfile(genes, 27.35);
    const lines = ['0', 'SECTION', '2', 'ENTITIES'];
    const addLine = (x1, y1, x2, y2) => {
        lines.push('0', 'LINE', '8', 'PARETO_OPTIMIZED', '10', (x1 * 1000).toFixed(2), '20', (y1 * 1000).toFixed(2), '30', '0.0', '11', (x2 * 1000).toFixed(2), '21', (y2 * 1000).toFixed(2), '31', '0.0');
    };
    for (let i = 0; i < prof.topPts.length - 1; i++) addLine(prof.topPts[i].x, prof.topPts[i].y, prof.topPts[i + 1].x, prof.topPts[i + 1].y);
    for (let i = 0; i < prof.botPts.length - 1; i++) addLine(prof.botPts[i].x, prof.botPts[i].y, prof.botPts[i + 1].x, prof.botPts[i + 1].y);
    addLine(prof.topPts[prof.topPts.length - 1].x, prof.topPts[prof.topPts.length - 1].y, prof.botPts[prof.botPts.length - 1].x, prof.botPts[prof.botPts.length - 1].y);
    lines.push('0', 'ENDSEC', '0', 'EOF');

    const blob = new Blob([lines.join('\n')], { type: 'application/dxf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pareto_shinkansen.dxf';
    a.click();
    URL.revokeObjectURL(url);
    appendLog('選択中パレート解を pareto_shinkansen.dxf として出力しました。');
});

els.btnExportJSON.addEventListener('click', () => {
    const payload = {
        cfdConfig: getCFDConfig(),
        baseline: baselineInd ? { cd: baselineInd.cd, seats: baselineInd.effectiveSeats, genes: baselineInd.genes } : null,
        paretoFront: currentParetoFront.map((p) => ({
            id: p.id,
            effectiveSeats: p.effectiveSeats,
            discreteSeats: p.discreteSeats,
            cd: p.cd,
            genes: p.genes,
        })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nsga2_pareto_results.json';
    a.click();
    URL.revokeObjectURL(url);
});

[els.vizMode, els.showStreamlines, els.showBaselineOverlay, els.showCadDetails].forEach((el) => {
    el.addEventListener('change', redrawAll);
});
[els.speedKmh, els.tunnelHeight].forEach((el) => {
    el.addEventListener('change', () => updatePhysicsBadges(getCFDConfig()));
});

updatePhysicsBadges(getCFDConfig());
renderGeneTable(baselineGenes);
redrawAll();
appendLog('NSGA-II 多目的最適化シミュレータ初期化完了 (基準: N700系 65席)。');
