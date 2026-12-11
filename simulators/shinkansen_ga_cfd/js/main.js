/**
 * main.js
 * 新幹線トンネルCFD ＋ 単目的GA 最適化シミュレータ メインコントローラ
 */

import { BASELINE_N700_SPEC, parseDXFText } from './dxf-parser.js';
import { GENE_SPECS, buildTrainProfile, rasterizeTrainToGrid } from './geometry.js';
import { TunnelCFDSolver } from './cfd-solver.js';
import { SingleObjectiveGA } from './ga-optimizer.js';
import { CFDVisualizer } from './visualizer.js';

const els = {
    flowCanvas: document.getElementById('flowCanvas'),
    chartCanvas: document.getElementById('chartCanvas'),
    btnBaseline: document.getElementById('btnBaseline'),
    btnStartGA: document.getElementById('btnStartGA'),
    btnStopGA: document.getElementById('btnStopGA'),
    btnHighRes: document.getElementById('btnHighRes'),
    btnExportDXF: document.getElementById('btnExportDXF'),
    btnExportJSON: document.getElementById('btnExportJSON'),
    dxfInput: document.getElementById('dxfInput'),
    dxfStatus: document.getElementById('dxfStatus'),

    speedKmh: document.getElementById('speedKmh'),
    tunnelHeight: document.getElementById('tunnelHeight'),
    gridRes: document.getElementById('gridRes'),
    compCorr: document.getElementById('compCorr'),
    extendBody: document.getElementById('extendBody'),

    popSize: document.getElementById('popSize'),
    maxGen: document.getElementById('maxGen'),
    mutRate: document.getElementById('mutRate'),
    keepCeiling: document.getElementById('keepCeiling'),
    cfdSteps: document.getElementById('cfdSteps'),

    vizMode: document.getElementById('vizMode'),
    showStreamlines: document.getElementById('showStreamlines'),
    showBaselineOverlay: document.getElementById('showBaselineOverlay'),
    showCadDetails: document.getElementById('showCadDetails'),

    statBaseCd: document.getElementById('statBaseCd'),
    statBestCd: document.getElementById('statBestCd'),
    statImprove: document.getElementById('statImprove'),
    statMach: document.getElementById('statMach'),
    statBlockage: document.getElementById('statBlockage'),
    statReynolds: document.getElementById('statReynolds'),
    statCdBreakdown: document.getElementById('statCdBreakdown'),

    progressBar: document.getElementById('progressBar'),
    progressText: document.getElementById('progressText'),
    geneTableBody: document.getElementById('geneTableBody'),
    logArea: document.getElementById('logArea'),
};

const visualizer = new CFDVisualizer(els.flowCanvas, els.chartCanvas);

let baselineGenes = { ...BASELINE_N700_SPEC.genes };
let currentBestGenes = { ...baselineGenes };
let customCadDetails = null;
let lastField = null;
let gaInstance = null;
let animHandle = null;

function appendLog(msg) {
    const time = new Date().toLocaleTimeString('ja-JP', { hour12: false });
    els.logArea.textContent += `[${time}] ${msg}\n`;
    els.logArea.scrollTop = els.logArea.scrollHeight;
}

function getCFDConfig(highRes = false) {
    const resPreset = els.gridRes.value;
    let nx = 160, ny = 48;
    if (resPreset === 'fast') {
        nx = 128; ny = 40;
    } else if (resPreset === 'fine' || highRes) {
        nx = 240; ny = 64;
    }
    return {
        nx,
        ny,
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

function renderGeneComparisonTable(baseG, bestG) {
    els.geneTableBody.innerHTML = '';
    for (const spec of GENE_SPECS) {
        const bVal = baseG[spec.key];
        const oVal = bestG[spec.key];
        const diff = oVal - bVal;
        const sign = diff >= 0 ? '+' : '';
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${spec.label}</td>
            <td class="num">${bVal.toFixed(2)}</td>
            <td class="num highlight">${oVal.toFixed(2)}</td>
            <td class="num ${diff < 0 ? 'neg' : 'pos'}">${sign}${diff.toFixed(2)}</td>
        `;
        els.geneTableBody.appendChild(tr);
    }
}

function redraw() {
    const cfg = getCFDConfig();
    visualizer.drawFlowField(lastField, {
        mode: els.vizMode.value,
        genes: currentBestGenes,
        baselineGenes,
        cfdConfig: cfg,
        showStreamlines: els.showStreamlines.checked,
        showBaselineOverlay: els.showBaselineOverlay.checked,
        showCadDetails: els.showCadDetails.checked,
        cadDetails: customCadDetails,
        keepCeiling: els.keepCeiling.checked,
    });
}

function setControlsDisabled(running) {
    els.btnStartGA.disabled = running;
    els.btnBaseline.disabled = running;
    els.btnHighRes.disabled = running;
    els.btnStopGA.disabled = !running;
}

/**
 * 単一個体のCFDをアニメーションしながら評価・描画
 */
async function runInteractiveCFD(genes, label, highRes = false) {
    if (animHandle) {
        cancelAnimationFrame(animHandle);
        animHandle = null;
    }
    const cfg = getCFDConfig(highRes);
    updatePhysicsBadges(cfg);

    const solver = new TunnelCFDSolver(cfg);
    const profile = buildTrainProfile(genes, cfg.domainLength);
    const chi = rasterizeTrainToGrid(
        profile,
        solver.nx,
        solver.ny,
        solver.dx,
        solver.dy,
        solver.xOffset,
        cfg.extendToOutlet
    );
    solver.initialize(chi);

    const totalSteps = highRes ? 260 : parseInt(els.cfdSteps.value, 10);
    const mgCycles = highRes ? 4 : 3;
    const stepsPerFrame = highRes ? 6 : 8;

    let sumCd = 0, sumCdP = 0, sumCdF = 0, avgCount = 0;
    const avgStart = Math.floor(totalSteps * 0.65);

    appendLog(`${label} のCFD解析を開始 (${cfg.nx}×${cfg.ny}, ${cfg.speedKmh} km/h, H_tunnel=${cfg.tunnelHeight}m)...`);

    return new Promise((resolve) => {
        function frame() {
            for (let k = 0; k < stepsPerFrame && solver.stepCount < totalSteps; k++) {
                const res = solver.step(mgCycles);
                if (solver.stepCount >= avgStart) {
                    sumCd += res.cd;
                    sumCdP += res.cdP;
                    sumCdF += res.cdF;
                    avgCount++;
                }
            }

            const pct = Math.min(100, Math.round((solver.stepCount / totalSteps) * 100));
            els.progressBar.style.width = `${pct}%`;
            els.progressText.textContent = `${label}: ステップ ${solver.stepCount}/${totalSteps} (瞬時 Cd = ${solver.lastCd.toFixed(4)})`;

            lastField = solver.getFieldData();
            redraw();

            if (solver.stepCount < totalSteps) {
                animHandle = requestAnimationFrame(frame);
            } else {
                const finalCd = sumCd / Math.max(1, avgCount);
                const finalCdP = sumCdP / Math.max(1, avgCount);
                const finalCdF = sumCdF / Math.max(1, avgCount);
                els.statCdBreakdown.textContent = `圧力抗力 Cd,p=${finalCdP.toFixed(4)} / 摩擦抗力 Cd,f=${finalCdF.toFixed(4)}`;
                appendLog(`${label} 完了: 定常平均 Cd = ${finalCd.toFixed(4)} (圧力=${finalCdP.toFixed(4)}, 摩擦=${finalCdF.toFixed(4)})`);
                resolve({ cd: finalCd, cdP: finalCdP, cdF: finalCdF, field: lastField });
            }
        }
        animHandle = requestAnimationFrame(frame);
    });
}

// ベースライン評価
els.btnBaseline.addEventListener('click', async () => {
    setControlsDisabled(true);
    currentBestGenes = { ...baselineGenes };
    renderGeneComparisonTable(baselineGenes, currentBestGenes);
    const res = await runInteractiveCFD(baselineGenes, 'DXF基準形状 (N700系)', false);
    els.statBaseCd.textContent = res.cd.toFixed(4);
    els.statBestCd.textContent = res.cd.toFixed(4);
    els.statImprove.textContent = '0.00%';
    setControlsDisabled(false);
});

// 高解像度検証
els.btnHighRes.addEventListener('click', async () => {
    setControlsDisabled(true);
    const res = await runInteractiveCFD(currentBestGenes, '現在形状 高解像度CFD検証', true);
    els.statBestCd.textContent = res.cd.toFixed(4);
    setControlsDisabled(false);
});

// 単目的GA開始
els.btnStartGA.addEventListener('click', async () => {
    setControlsDisabled(true);
    const cfg = getCFDConfig(false);
    updatePhysicsBadges(cfg);

    const popSize = parseInt(els.popSize.value, 10);
    const maxGen = parseInt(els.maxGen.value, 10);
    const mutRate = parseFloat(els.mutRate.value);
    const keepCeiling = els.keepCeiling.checked;
    const totalSteps = parseInt(els.cfdSteps.value, 10);

    appendLog(keepCeiling
        ? '制約モード: 最前列客席 天井高保持 (N700系制約, L_nose <= 10.37m)'
        : '制約モード: 客室天井高制約解除 (E5系型ロングノーズ探索, L_nose <= 16.0m)');

    gaInstance = new SingleObjectiveGA({
        populationSize: popSize,
        maxGenerations: maxGen,
        mutationRate: mutRate,
        keepCeiling,
        baselineGenes,
        cfdConfig: cfg,
        totalSteps,
        sorIters: 3,
        onLog: (m) => appendLog(m),
        onProgress: ({ generation, completed, total, lastCd }) => {
            const pct = Math.round((completed / total) * 100);
            els.progressBar.style.width = `${pct}%`;
            els.progressText.textContent = `世代 ${generation + 1}/${maxGen}: 個体 ${completed}/${total} 評価中 (Cd=${lastCd.toFixed(4)})`;
        },
        onGenerationComplete: (rec) => {
            currentBestGenes = { ...rec.bestGenes };
            els.statBaseCd.textContent = rec.baselineCd.toFixed(4);
            els.statBestCd.textContent = rec.bestCd.toFixed(4);
            const imp = ((rec.baselineCd - rec.bestCd) / rec.baselineCd) * 100;
            els.statImprove.textContent = `${imp >= 0 ? '-' : '+'}${Math.abs(imp).toFixed(2)}%`;

            if (rec.bestResult) {
                els.statCdBreakdown.textContent =
                    `圧力抗力 Cd,p=${rec.bestResult.cdP.toFixed(4)} / 摩擦抗力 Cd,f=${rec.bestResult.cdF.toFixed(4)}`;
            }

            renderGeneComparisonTable(baselineGenes, currentBestGenes);
            visualizer.drawConvergenceChart(gaInstance.history);

            // 最良個体の流れ場を素早く計算して表示更新
            const solver = new TunnelCFDSolver(cfg);
            const prof = buildTrainProfile(currentBestGenes, cfg.domainLength);
            const chi = rasterizeTrainToGrid(prof, solver.nx, solver.ny, solver.dx, solver.dy, solver.xOffset, cfg.extendToOutlet);
            solver.initialize(chi);
            solver.runToSteady(Math.min(totalSteps, 150), 3);
            lastField = solver.getFieldData();
            redraw();

            appendLog(`世代 ${rec.gen}: 最良 Cd = ${rec.bestCd.toFixed(4)} (平均 ${rec.meanCd.toFixed(4)}, 改善率 -${imp.toFixed(2)}%)`);
        },
    });

    await gaInstance.run();
    setControlsDisabled(false);
});

els.btnStopGA.addEventListener('click', () => {
    if (gaInstance) {
        gaInstance.stop();
        appendLog('停止要求を送信しました...');
    }
});

// DXFファイルアップロード
els.dxfInput.addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
        const text = await file.text();
        const parsed = parseDXFText(text);
        customCadDetails = { cadLines: parsed.cadLines, cadArcs: parsed.cadArcs };
        els.dxfStatus.textContent = `${file.name} 読込済 (${parsed.entityCount}要素, 全長${parsed.lengthM.toFixed(2)}m)`;
        appendLog(`DXF読込成功: ${file.name} (有効サンプル点 ${parsed.sampleCount}, 長さ ${parsed.lengthM.toFixed(2)}m, 高さ ${parsed.heightM.toFixed(2)}m)`);
        redraw();
    } catch (err) {
        els.dxfStatus.textContent = `読込エラー: ${err.message}`;
        appendLog(`DXF読込エラー: ${err.message}`);
    }
});

// 最適化形状をDXFエクスポート
els.btnExportDXF.addEventListener('click', () => {
    const prof = buildTrainProfile(currentBestGenes, 27.35);
    const lines = ['0', 'SECTION', '2', 'ENTITIES'];
    const addLine = (x1, y1, x2, y2) => {
        lines.push('0', 'LINE', '8', 'OPTIMIZED_SHINKANSEN', '10', (x1 * 1000).toFixed(2), '20', (y1 * 1000).toFixed(2), '30', '0.0', '11', (x2 * 1000).toFixed(2), '21', (y2 * 1000).toFixed(2), '31', '0.0');
    };
    for (let i = 0; i < prof.topPts.length - 1; i++) {
        addLine(prof.topPts[i].x, prof.topPts[i].y, prof.topPts[i + 1].x, prof.topPts[i + 1].y);
    }
    for (let i = 0; i < prof.botPts.length - 1; i++) {
        addLine(prof.botPts[i].x, prof.botPts[i].y, prof.botPts[i + 1].x, prof.botPts[i + 1].y);
    }
    const lastT = prof.topPts[prof.topPts.length - 1];
    const lastB = prof.botPts[prof.botPts.length - 1];
    addLine(lastT.x, lastT.y, lastB.x, lastB.y);
    lines.push('0', 'ENDSEC', '0', 'EOF');

    const blob = new Blob([lines.join('\n')], { type: 'application/dxf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'optimized_shinkansen.dxf';
    a.click();
    URL.revokeObjectURL(url);
    appendLog('最適化形状を optimized_shinkansen.dxf として出力しました。');
});

// JSONエクスポート
els.btnExportJSON.addEventListener('click', () => {
    const payload = {
        cfdConfig: getCFDConfig(),
        baselineGenes,
        optimizedGenes: currentBestGenes,
        history: gaInstance ? gaInstance.history : [],
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ga_cfd_result.json';
    a.click();
    URL.revokeObjectURL(url);
});

// UIイベント連携
[els.vizMode, els.showStreamlines, els.showBaselineOverlay, els.showCadDetails, els.keepCeiling].forEach((el) => {
    el.addEventListener('change', redraw);
});
[els.speedKmh, els.tunnelHeight].forEach((el) => {
    el.addEventListener('change', () => updatePhysicsBadges(getCFDConfig()));
});

// 初期化
updatePhysicsBadges(getCFDConfig());
renderGeneComparisonTable(baselineGenes, currentBestGenes);
redraw();
visualizer.drawConvergenceChart([]);
appendLog('初期化完了: ty21ky_3.dxf (N700系) 基準形状をロードしました。');
