/**
 * pareto-visualizer.js
 * パレート最適フロント散布図（座席数 vs 抗力係数Cd）＋ インタラクティブ点選択 ＋ 1:1等縮尺CFD流れ場描画
 */

import { buildTrainProfile, FRONT_WINDOW_X } from './geometry.js';
import { N700_CAD_LINES, N700_CAD_ARCS } from './n700-cad-lines.js';

function lerp(a, b, t) {
    return a + (b - a) * t;
}

function clamp01(x) {
    return x < 0 ? 0 : x > 1 ? 1 : x;
}

function sampleColormap(t, mode) {
    t = clamp01(t);
    if (mode === 'cp') {
        if (t < 0.5) {
            const s = t * 2;
            return [Math.round(lerp(30, 235, s)), Math.round(lerp(110, 240, s)), Math.round(lerp(245, 245, s))];
        } else {
            const s = (t - 0.5) * 2;
            return [Math.round(lerp(235, 239, s)), Math.round(lerp(240, 58, s)), Math.round(lerp(245, 58, s))];
        }
    } else if (mode === 'vort') {
        if (t < 0.5) {
            const s = t * 2;
            return [Math.round(lerp(0, 15, s)), Math.round(lerp(210, 23, s)), Math.round(lerp(235, 42, s))];
        } else {
            const s = (t - 0.5) * 2;
            return [Math.round(lerp(15, 251, s)), Math.round(lerp(23, 146, s)), Math.round(lerp(42, 36, s))];
        }
    } else {
        const stops = [[20, 30, 80], [0, 165, 230], [40, 215, 140], [245, 210, 45], [235, 55, 40]];
        const scaled = t * (stops.length - 1);
        const idx = Math.min(stops.length - 2, Math.floor(scaled));
        const f = scaled - idx;
        return [
            Math.round(lerp(stops[idx][0], stops[idx + 1][0], f)),
            Math.round(lerp(stops[idx][1], stops[idx + 1][1], f)),
            Math.round(lerp(stops[idx][2], stops[idx + 1][2], f)),
        ];
    }
}

export class MultiObjectiveVisualizer {
    constructor(paretoCanvas, flowCanvas) {
        this.paretoCanvas = paretoCanvas;
        this.flowCanvas = flowCanvas;
        this.pCtx = paretoCanvas.getContext('2d');
        this.fCtx = flowCanvas.getContext('2d');
        this.offscreen = document.createElement('canvas');
        this.offCtx = this.offscreen.getContext('2d');
        this.plottedParetoPoints = []; // { x, y, ind }
    }

    /**
     * パレート最適フロントを描画 (X: 実効座席数 [席], Y: 抗力係数 Cd)
     */
    drawParetoFront(paretoFront, allPop, baselineInd, selectedInd) {
        const canvas = this.paretoCanvas;
        const ctx = this.pCtx;
        const W = canvas.width;
        const H = canvas.height;

        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = '#0b1120';
        ctx.fillRect(0, 0, W, H);
        this.plottedParetoPoints = [];

        const padL = 56;
        const padR = 24;
        const padT = 28;
        const padB = 38;
        const plotW = W - padL - padR;
        const plotH = H - padT - padB;

        const validPop = (allPop || []).filter((p) => Number.isFinite(p.cd) && p.cd < 50);
        if (validPop.length === 0) {
            ctx.fillStyle = '#64748b';
            ctx.font = '13px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('パレート最適フロント（「NSGA-II 多目的最適化開始」後にリアルタイム描画されます）', W / 2, H / 2);
            return;
        }

        const seatsAll = validPop.map((p) => p.effectiveSeats);
        const cdsAll = validPop.map((p) => p.cd);
        if (baselineInd && Number.isFinite(baselineInd.cd)) {
            seatsAll.push(baselineInd.effectiveSeats);
            cdsAll.push(baselineInd.cd);
        }

        let xMin = Math.min(30, Math.floor(Math.min(...seatsAll) / 5) * 5);
        let xMax = 66;
        let yMin = Math.min(...cdsAll) * 0.96;
        let yMax = Math.max(...cdsAll) * 1.03;
        if (yMax - yMin < 0.05) {
            yMin -= 0.025;
            yMax += 0.025;
        }

        const toX = (s) => padL + ((s - xMin) / (xMax - xMin)) * plotW;
        const toY = (cd) => padT + (1 - (cd - yMin) / (yMax - yMin)) * plotH;

        // グリッド
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
        ctx.lineWidth = 1;
        for (let k = 0; k <= 4; k++) {
            const y = padT + (k / 4) * plotH;
            ctx.beginPath();
            ctx.moveTo(padL, y);
            ctx.lineTo(padL + plotW, y);
            ctx.stroke();

            const val = lerp(yMax, yMin, k / 4);
            ctx.fillStyle = '#94a3b8';
            ctx.font = '10px monospace';
            ctx.textAlign = 'right';
            ctx.fillText(val.toFixed(3), padL - 6, y + 3);
        }

        for (let s = Math.ceil(xMin / 5) * 5; s <= 65; s += 5) {
            const x = toX(s);
            ctx.beginPath();
            ctx.moveTo(x, padT);
            ctx.lineTo(x, padT + plotH);
            ctx.stroke();

            ctx.fillStyle = s === 65 ? '#34d399' : '#94a3b8';
            ctx.font = '10px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`${s}席`, x, padT + plotH + 16);
        }

        // 劣解 (Rank > 0)
        for (const ind of validPop) {
            if (ind.rank === 0) continue;
            ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
            ctx.beginPath();
            ctx.arc(toX(ind.effectiveSeats), toY(ind.cd), 3, 0, Math.PI * 2);
            ctx.fill();
        }

        // パレートフロント線
        const sortedFront = [...(paretoFront || [])].filter((p) => Number.isFinite(p.cd)).sort((a, b) => a.effectiveSeats - b.effectiveSeats);
        if (sortedFront.length > 1) {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            sortedFront.forEach((ind, idx) => {
                const px = toX(ind.effectiveSeats);
                const py = toY(ind.cd);
                if (idx === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            });
            ctx.stroke();
        }

        // パレート最適解ドット
        for (const ind of sortedFront) {
            const px = toX(ind.effectiveSeats);
            const py = toY(ind.cd);
            this.plottedParetoPoints.push({ x: px, y: py, ind });

            ctx.fillStyle = '#38bdf8';
            ctx.beginPath();
            ctx.arc(px, py, 5, 0, Math.PI * 2);
            ctx.fill();

            if (selectedInd && selectedInd.id === ind.id) {
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2.2;
                ctx.beginPath();
                ctx.arc(px, py, 8.5, 0, Math.PI * 2);
                ctx.stroke();
            }
        }

        // 基準 N700系 (アンバーダイヤモンド)
        if (baselineInd && Number.isFinite(baselineInd.cd)) {
            const bx = toX(baselineInd.effectiveSeats);
            const by = toY(baselineInd.cd);
            ctx.fillStyle = '#fbbf24';
            ctx.beginPath();
            ctx.moveTo(bx, by - 7);
            ctx.lineTo(bx + 7, by);
            ctx.lineTo(bx, by + 7);
            ctx.lineTo(bx - 7, by);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = '#0b1120';
            ctx.lineWidth = 1.2;
            ctx.stroke();
        }

        // 軸タイトル & 凡例
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('先頭車 客室確保座席数 [席] (右ほど高定員・高快適性)', padL + plotW / 2, H - 4);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#38bdf8';
        ctx.fillText('● パレート最適解 (クリックで形状表示)', padL + 6, padT - 10);
        ctx.fillStyle = '#fbbf24';
        ctx.fillText('◆ N700基準 (65席)', padL + 235, padT - 10);
        ctx.fillStyle = '#34d399';
        ctx.textAlign = 'right';
        ctx.fillText('↘ 右下方向が理想 (低抗力 × 高座席数)', padL + plotW, padT - 10);
    }

    hitTestParetoPoint(canvasX, canvasY) {
        let best = null;
        let minDist = 16;
        for (const pt of this.plottedParetoPoints) {
            const d = Math.hypot(pt.x - canvasX, pt.y - canvasY);
            if (d < minDist) {
                minDist = d;
                best = pt.ind;
            }
        }
        return best;
    }

    /**
     * 1:1等縮尺 CFD流れ場とN700 CAD詳細線分を描画
     */
    drawFlowField(field, options = {}) {
        const {
            mode = 'speed',
            genes = null,
            baselineGenes = null,
            cfdConfig = {},
            showStreamlines = true,
            showBaselineOverlay = true,
            showCadDetails = true,
        } = options;

        const canvas = this.flowCanvas;
        const ctx = this.fCtx;
        const W = canvas.width;
        const H = canvas.height;

        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = '#0b1120';
        ctx.fillRect(0, 0, W, H);

        const padL = 44;
        const padR = 20;
        const padT = 30;
        const padB = 34;
        const availW = W - padL - padR;
        const availH = H - padT - padB;

        const domainLength = field ? field.nx * field.dx : (cfdConfig.domainLength || 52.0);
        const tunnelHeight = field ? field.ny * field.dy : (cfdConfig.tunnelHeight || 6.5);

        const scale = Math.min(availW / domainLength, availH / tunnelHeight);
        const plotW = domainLength * scale;
        const plotH = tunnelHeight * scale;
        const offsetX = padL + (availW - plotW) * 0.5;
        const offsetY = padT + (availH - plotH) * 0.5;

        const toPxX = (xM) => offsetX + xM * scale;
        const toPxY = (yM) => offsetY + (tunnelHeight - yM) * scale;
        const xOffset = cfdConfig.xOffset || 10.0;

        if (!field) {
            if (showCadDetails) {
                this._drawCadDetailLines(ctx, offsetX, offsetY, plotW, plotH, toPxX, toPxY, xOffset);
            }
            ctx.strokeStyle = '#475569';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(offsetX, offsetY);
            ctx.lineTo(offsetX + plotW, offsetY);
            ctx.moveTo(offsetX, offsetY + plotH);
            ctx.lineTo(offsetX + plotW, offsetY + plotH);
            ctx.stroke();

            ctx.fillStyle = '#94a3b8';
            ctx.font = '12px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('N700系 CAD基準形状ロード済（「NSGA-II 多目的最適化開始」またはパレート解クリックでCFD表示）', W / 2, offsetY - 10);
            return;
        }

        const { nx, ny, dx, dy, chi, speed, cp, vort, ux, vy } = field;
        if (this.offscreen.width !== nx || this.offscreen.height !== ny) {
            this.offscreen.width = nx;
            this.offscreen.height = ny;
        }
        const img = this.offCtx.createImageData(nx, ny);
        const data = img.data;

        let minVal = 0, maxVal = 1.75, arr = speed;
        if (mode === 'cp') { arr = cp; minVal = -1.2; maxVal = 1.0; }
        else if (mode === 'vort') { arr = vort; minVal = -4.0; maxVal = 4.0; }

        const invRange = 1.0 / (maxVal - minVal);
        for (let j = 0; j < ny; j++) {
            const canvasRow = ny - 1 - j;
            for (let i = 0; i < nx; i++) {
                const idx = j * nx + i;
                const pIdx = (canvasRow * nx + i) * 4;
                if (chi[idx] > 0.85) {
                    data[pIdx] = 28; data[pIdx + 1] = 37; data[pIdx + 2] = 54; data[pIdx + 3] = 255;
                } else {
                    const [r, g, b] = sampleColormap((arr[idx] - minVal) * invRange, mode);
                    data[pIdx] = r; data[pIdx + 1] = g; data[pIdx + 2] = b; data[pIdx + 3] = 255;
                }
            }
        }
        this.offCtx.putImageData(img, 0, 0);

        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(this.offscreen, offsetX, offsetY, plotW, plotH);
        ctx.restore();

        if (showStreamlines && ux && vy) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(offsetX, offsetY, plotW, plotH);
            ctx.clip();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
            ctx.lineWidth = 1.1;
            const stepM = Math.min(dx, dy) * 0.45;
            for (let s = 0; s < 14; s++) {
                let x = 0.3;
                let y = ((s + 0.5) / 14) * tunnelHeight;
                ctx.beginPath();
                ctx.moveTo(toPxX(x), toPxY(y));
                for (let k = 0; k < 220; k++) {
                    const fi = x / dx - 0.5;
                    const fj = y / dy - 0.5;
                    const i0 = Math.max(0, Math.min(nx - 2, Math.floor(fi)));
                    const j0 = Math.max(0, Math.min(ny - 2, Math.floor(fj)));
                    const tx = clamp01(fi - i0);
                    const ty = clamp01(fj - j0);
                    const i00 = j0 * nx + i0;
                    const cVal = lerp(lerp(chi[i00], chi[i00 + 1], tx), lerp(chi[i00 + nx], chi[i00 + nx + 1], tx), ty);
                    if (cVal > 0.6) break;
                    const uVal = lerp(lerp(ux[i00], ux[i00 + 1], tx), lerp(ux[i00 + nx], ux[i00 + nx + 1], tx), ty);
                    const vVal = lerp(lerp(vy[i00], vy[i00 + 1], tx), lerp(vy[i00 + nx], vy[i00 + nx + 1], tx), ty);
                    const mag = Math.hypot(uVal, vVal);
                    if (mag < 1e-3) break;
                    x += (uVal / mag) * stepM;
                    y += (vVal / mag) * stepM;
                    if (x < 0 || x > domainLength || y < 0 || y > tunnelHeight) break;
                    ctx.lineTo(toPxX(x), toPxY(y));
                }
                ctx.stroke();
            }
            ctx.restore();
        }

        if (showCadDetails) {
            this._drawCadDetailLines(ctx, offsetX, offsetY, plotW, plotH, toPxX, toPxY, xOffset);
        }

        const extend = cfdConfig.extendToOutlet !== false;
        const bodyLen = extend ? domainLength - xOffset : 27.35;

        if (showBaselineOverlay && baselineGenes) {
            const baseProf = buildTrainProfile(baselineGenes, bodyLen);
            ctx.save();
            ctx.beginPath();
            ctx.rect(offsetX, offsetY, plotW, plotH);
            ctx.clip();
            ctx.setLineDash([5, 4]);
            ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            baseProf.topPts.forEach((p, i) => (i === 0 ? ctx.moveTo(toPxX(xOffset + p.x), toPxY(p.y)) : ctx.lineTo(toPxX(xOffset + p.x), toPxY(p.y))));
            for (let k = baseProf.botPts.length - 1; k >= 0; k--) ctx.lineTo(toPxX(xOffset + baseProf.botPts[k].x), toPxY(baseProf.botPts[k].y));
            ctx.closePath();
            ctx.stroke();
            ctx.restore();
        }

        if (genes) {
            const prof = buildTrainProfile(genes, bodyLen);
            ctx.save();
            ctx.beginPath();
            ctx.rect(offsetX, offsetY, plotW, plotH);
            ctx.clip();
            ctx.fillStyle = 'rgba(226, 232, 240, 0.14)';
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2.0;
            ctx.beginPath();
            prof.topPts.forEach((p, i) => (i === 0 ? ctx.moveTo(toPxX(xOffset + p.x), toPxY(p.y)) : ctx.lineTo(toPxX(xOffset + p.x), toPxY(p.y))));
            for (let k = prof.botPts.length - 1; k >= 0; k--) ctx.lineTo(toPxX(xOffset + prof.botPts[k].x), toPxY(prof.botPts[k].y));
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }

        // 最前列客席窓位置ライン
        const winPxX = toPxX(xOffset + FRONT_WINDOW_X);
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.75)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(winPxX, offsetY);
        ctx.lineTo(winPxX, offsetY + plotH);
        ctx.stroke();
        ctx.fillStyle = '#34d399';
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('基準最前列客席 (65席)', winPxX + 4, offsetY + 12);
        ctx.restore();

        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(offsetX, offsetY);
        ctx.lineTo(offsetX + plotW, offsetY);
        ctx.moveTo(offsetX, offsetY + plotH);
        ctx.lineTo(offsetX + plotW, offsetY + plotH);
        ctx.stroke();

        ctx.fillStyle = '#cbd5e1';
        ctx.font = '11px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`トンネル天井壁 (移動壁 u = U∞, H = ${tunnelHeight.toFixed(1)}m)`, offsetX + 4, offsetY - 8);
        ctx.fillText(`レール面 (移動床 u = U∞, y = 0m)`, offsetX + 4, offsetY + plotH + 16);
        ctx.textAlign = 'right';
        ctx.fillText(`x = 0 .. ${domainLength.toFixed(0)} m (1:1 等縮尺)`, offsetX + plotW, offsetY + plotH + 16);

        const barW = 140, barH = 10;
        const barX = offsetX + plotW - barW, barY = offsetY - 16;
        for (let i = 0; i < barW; i++) {
            const [r, g, b] = sampleColormap(i / barW, mode);
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(barX + i, barY, 1, barH);
        }
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1;
        ctx.strokeRect(barX, barY, barW, barH);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '10px monospace';
        ctx.textAlign = 'right';
        const unitLabel = mode === 'cp' ? 'Cp' : mode === 'vort' ? 'ω*' : '|u|/U∞';
        ctx.fillText(`${unitLabel}: ${minVal.toFixed(1)} .. ${maxVal.toFixed(1)}`, barX - 6, barY + 9);
    }

    _drawCadDetailLines(ctx, offsetX, offsetY, plotW, plotH, toPxX, toPxY, xOffset) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(offsetX, offsetY, plotW, plotH);
        ctx.clip();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
        ctx.lineWidth = 0.9;

        ctx.beginPath();
        for (let i = 0; i < N700_CAD_LINES.length; i++) {
            const [x1, y1, x2, y2] = N700_CAD_LINES[i];
            ctx.moveTo(toPxX(xOffset + x1), toPxY(y1));
            ctx.lineTo(toPxX(xOffset + x2), toPxY(y2));
        }
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i < N700_CAD_ARCS.length; i++) {
            const [cx, cy, r, a1, a2Deg] = N700_CAD_ARCS[i];
            let a2 = a2Deg;
            if (a2 < a1) a2 += 360;
            for (let s = 0; s <= 10; s++) {
                const rad = ((a1 + (a2 - a1) * (s / 10)) * Math.PI) / 180;
                const px = toPxX(xOffset + cx + r * Math.cos(rad));
                const py = toPxY(cy + r * Math.sin(rad));
                if (s === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
        }
        ctx.stroke();
        ctx.restore();
    }
}
