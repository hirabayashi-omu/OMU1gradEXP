/**
 * visualizer.js
 * トンネルCFD流れ場（速度・圧力係数Cp・渦度・流線）とGA収束グラフのCanvas可視化エンジン
 */

import { buildTrainProfile, FRONT_WINDOW_X } from './geometry.js';
import { N700_CAD_LINES, N700_CAD_ARCS } from './n700-cad-lines.js';

function lerp(a, b, t) {
    return a + (b - a) * t;
}

function clamp01(x) {
    return x < 0 ? 0 : x > 1 ? 1 : x;
}

/**
 * 科学カラーマップ (t in [0, 1])
 */
function sampleColormap(t, mode) {
    t = clamp01(t);
    if (mode === 'cp') {
        // Blue -> Dark Slate/White -> Red (Diverging)
        if (t < 0.5) {
            const s = t * 2;
            return [
                Math.round(lerp(30, 235, s)),
                Math.round(lerp(110, 240, s)),
                Math.round(lerp(245, 245, s)),
            ];
        } else {
            const s = (t - 0.5) * 2;
            return [
                Math.round(lerp(235, 239, s)),
                Math.round(lerp(240, 58, s)),
                Math.round(lerp(245, 58, s)),
            ];
        }
    } else if (mode === 'vort') {
        // Cyan -> Deep Navy -> Amber/Red
        if (t < 0.5) {
            const s = t * 2;
            return [
                Math.round(lerp(0, 15, s)),
                Math.round(lerp(210, 23, s)),
                Math.round(lerp(235, 42, s)),
            ];
        } else {
            const s = (t - 0.5) * 2;
            return [
                Math.round(lerp(15, 251, s)),
                Math.round(lerp(23, 146, s)),
                Math.round(lerp(42, 36, s)),
            ];
        }
    } else {
        // Turbo-like (Navy -> Cyan -> Green -> Yellow -> Red)
        const stops = [
            [20, 30, 80],
            [0, 165, 230],
            [40, 215, 140],
            [245, 210, 45],
            [235, 55, 40],
        ];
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

export class CFDVisualizer {
    constructor(flowCanvas, chartCanvas) {
        this.flowCanvas = flowCanvas;
        this.chartCanvas = chartCanvas;
        this.flowCtx = flowCanvas.getContext('2d');
        this.chartCtx = chartCanvas.getContext('2d');
        this.offscreen = document.createElement('canvas');
        this.offCtx = this.offscreen.getContext('2d');
    }

    /**
     * CFD流れ場と新幹線形状を描画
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
            cadDetails = null,
            keepCeiling = true,
        } = options;

        const canvas = this.flowCanvas;
        const ctx = this.flowCtx;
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

        // 物理座標 1:1 等アスペクト比を厳密に維持
        const scale = Math.min(availW / domainLength, availH / tunnelHeight);
        const plotW = domainLength * scale;
        const plotH = tunnelHeight * scale;
        const offsetX = padL + (availW - plotW) * 0.5;
        const offsetY = padT + (availH - plotH) * 0.5;

        const toPxX = (xM) => offsetX + xM * scale;
        const toPxY = (yM) => offsetY + (tunnelHeight - yM) * scale;
        const xOffset = cfdConfig.xOffset || 10.0;

        if (!field) {
            // CFD未実行時でもN700 CAD図面を1:1等アスペクト比でプレビュー表示
            if (showCadDetails) {
                this._drawCadDetailLines(ctx, offsetX, offsetY, plotW, plotH, toPxX, toPxY, xOffset, cadDetails);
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
            ctx.fillText('N700系 CAD基準形状ロード済（1:1 物理比率表示 / 「ベースラインCFD評価」または「GA最適化開始」で実行）', W / 2, offsetY - 10);
            return;
        }

        const { nx, ny, dx, dy, chi, speed, cp, vort, ux, vy } = field;

        // オフスクリーンImageDataにスカラー場を書き込み
        if (this.offscreen.width !== nx || this.offscreen.height !== ny) {
            this.offscreen.width = nx;
            this.offscreen.height = ny;
        }
        const img = this.offCtx.createImageData(nx, ny);
        const data = img.data;

        let minVal = 0, maxVal = 1.8;
        let arr = speed;
        if (mode === 'cp') {
            arr = cp;
            minVal = -1.2;
            maxVal = 1.0;
        } else if (mode === 'vort') {
            arr = vort;
            minVal = -4.0;
            maxVal = 4.0;
        } else {
            arr = speed;
            minVal = 0.0;
            maxVal = 1.75;
        }

        const invRange = 1.0 / (maxVal - minVal);
        for (let j = 0; j < ny; j++) {
            // Canvasは上から下、物理yは下から上なので反転
            const canvasRow = ny - 1 - j;
            for (let i = 0; i < nx; i++) {
                const idx = j * nx + i;
                const pIdx = (canvasRow * nx + i) * 4;
                const c = chi[idx];
                if (c > 0.85) {
                    // 車体内部はダークメタリック
                    data[pIdx] = 28;
                    data[pIdx + 1] = 37;
                    data[pIdx + 2] = 54;
                    data[pIdx + 3] = 255;
                } else {
                    const norm = (arr[idx] - minVal) * invRange;
                    const [r, g, b] = sampleColormap(norm, mode);
                    data[pIdx] = r;
                    data[pIdx + 1] = g;
                    data[pIdx + 2] = b;
                    data[pIdx + 3] = 255;
                }
            }
        }
        this.offCtx.putImageData(img, 0, 0);

        // 滑らかに拡大描画
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(this.offscreen, offsetX, offsetY, plotW, plotH);
        ctx.restore();

        // 流線 (Streamlines) オーバーレイ
        if (showStreamlines && ux && vy) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(offsetX, offsetY, plotW, plotH);
            ctx.clip();

            ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
            ctx.lineWidth = 1.1;

            const nSeeds = 15;
            const stepM = Math.min(dx, dy) * 0.45;
            const maxSteps = 220;

            for (let s = 0; s < nSeeds; s++) {
                let x = 0.3;
                let y = ((s + 0.5) / nSeeds) * tunnelHeight;
                ctx.beginPath();
                ctx.moveTo(toPxX(x), toPxY(y));

                for (let k = 0; k < maxSteps; k++) {
                    const fi = x / dx - 0.5;
                    const fj = y / dy - 0.5;
                    const i0 = Math.max(0, Math.min(nx - 2, Math.floor(fi)));
                    const j0 = Math.max(0, Math.min(ny - 2, Math.floor(fj)));
                    const tx = clamp01(fi - i0);
                    const ty = clamp01(fj - j0);

                    const i00 = j0 * nx + i0;
                    const i10 = i00 + 1;
                    const i01 = i00 + nx;
                    const i11 = i01 + 1;

                    const cVal = lerp(lerp(chi[i00], chi[i10], tx), lerp(chi[i01], chi[i11], tx), ty);
                    if (cVal > 0.6) break;

                    const uVal = lerp(lerp(ux[i00], ux[i10], tx), lerp(ux[i01], ux[i11], tx), ty);
                    const vVal = lerp(lerp(vy[i00], vy[i10], tx), lerp(vy[i01], vy[i11], tx), ty);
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

        // N700もとの設計 CAD細部線分（窓・ドア・台車・車輪・N700ロゴ等）
        if (showCadDetails) {
            this._drawCadDetailLines(ctx, offsetX, offsetY, plotW, plotH, toPxX, toPxY, xOffset, cadDetails);
        }

        // 車両形状のベクトルオーバーレイ (xOffset考慮)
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
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            baseProf.topPts.forEach((p, idx) => {
                const px = toPxX(xOffset + p.x);
                const py = toPxY(p.y);
                if (idx === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            });
            for (let k = baseProf.botPts.length - 1; k >= 0; k--) {
                const p = baseProf.botPts[k];
                ctx.lineTo(toPxX(xOffset + p.x), toPxY(p.y));
            }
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
            prof.topPts.forEach((p, idx) => {
                const px = toPxX(xOffset + p.x);
                const py = toPxY(p.y);
                if (idx === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            });
            for (let k = prof.botPts.length - 1; k >= 0; k--) {
                const p = prof.botPts[k];
                ctx.lineTo(toPxX(xOffset + p.x), toPxY(p.y));
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }

        // 最前列客席窓 天井保持ライン (x = FRONT_WINDOW_X)
        const winPxX = toPxX(xOffset + FRONT_WINDOW_X);
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = keepCeiling ? 'rgba(52, 211, 153, 0.75)' : 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(winPxX, offsetY);
        ctx.lineTo(winPxX, offsetY + plotH);
        ctx.stroke();
        ctx.fillStyle = keepCeiling ? '#34d399' : '#94a3b8';
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(keepCeiling ? '最前列客席 天井高保持限界' : '最前列客席位置 (制約解除中)', winPxX + 4, offsetY + 12);
        ctx.restore();

        // トンネル天井壁 & 地面レール面 (移動壁)
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(offsetX, offsetY);
        ctx.lineTo(offsetX + plotW, offsetY);
        ctx.moveTo(offsetX, offsetY + plotH);
        ctx.lineTo(offsetX + plotW, offsetY + plotH);
        ctx.stroke();

        // 軸ラベル
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '11px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`トンネル天井壁 (移動壁 u = U∞, H = ${tunnelHeight.toFixed(1)}m)`, offsetX + 4, offsetY - 8);
        ctx.fillText(`レール面 (移動床 u = U∞, y = 0m)`, offsetX + 4, offsetY + plotH + 16);

        ctx.textAlign = 'right';
        ctx.fillText(`x = 0 .. ${domainLength.toFixed(0)} m (1:1 等縮尺)`, offsetX + plotW, offsetY + plotH + 16);

        // カラーバー凡例
        const barW = 140;
        const barH = 10;
        const barX = offsetX + plotW - barW;
        const barY = offsetY - 16;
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

    /**
     * DXF由来の細部CAD線分 (LINE / ARC) を描画
     */
    _drawCadDetailLines(ctx, padL, padT, plotW, plotH, toPxX, toPxY, xOffset, customCad) {
        const lines = customCad?.cadLines || N700_CAD_LINES;
        const arcs = customCad?.cadArcs || N700_CAD_ARCS;

        ctx.save();
        ctx.beginPath();
        ctx.rect(padL, padT, plotW, plotH);
        ctx.clip();

        ctx.strokeStyle = 'rgba(251, 191, 36, 0.58)';
        ctx.lineWidth = 0.9;

        ctx.beginPath();
        for (let i = 0; i < lines.length; i++) {
            const [x1, y1, x2, y2] = lines[i];
            ctx.moveTo(toPxX(xOffset + x1), toPxY(y1));
            ctx.lineTo(toPxX(xOffset + x2), toPxY(y2));
        }
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i < arcs.length; i++) {
            const [cx, cy, r, a1, a2Deg] = arcs[i];
            let a2 = a2Deg;
            if (a2 < a1) a2 += 360;
            const steps = 10;
            for (let s = 0; s <= steps; s++) {
                const rad = ((a1 + (a2 - a1) * (s / steps)) * Math.PI) / 180;
                const px = toPxX(xOffset + cx + r * Math.cos(rad));
                const py = toPxY(cy + r * Math.sin(rad));
                if (s === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
        }
        ctx.stroke();
        ctx.restore();
    }

    /**
     * GA収束グラフを描画
     */
    drawConvergenceChart(history) {
        const canvas = this.chartCanvas;
        const ctx = this.chartCtx;
        const W = canvas.width;
        const H = canvas.height;

        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = '#0b1120';
        ctx.fillRect(0, 0, W, H);

        const padL = 52;
        const padR = 18;
        const padT = 22;
        const padB = 28;
        const plotW = W - padL - padR;
        const plotH = H - padT - padB;

        if (!history || history.length === 0) {
            ctx.fillStyle = '#64748b';
            ctx.font = '12px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('世代別 Cd 推移グラフ（GA実行後に描画されます）', W / 2, H / 2);
            return;
        }

        const allVals = history.flatMap((h) => [h.bestCd, h.meanCd, h.baselineCd]);
        let yMin = Math.min(...allVals) * 0.92;
        let yMax = Math.max(...allVals) * 1.06;
        if (yMax - yMin < 0.02) {
            yMin -= 0.01;
            yMax += 0.01;
        }

        const maxGen = Math.max(1, history.length - 1);
        const toX = (g) => padL + (g / maxGen) * plotW;
        const toY = (v) => padT + (1 - (v - yMin) / (yMax - yMin)) * plotH;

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

        // ベースライン線
        const baseCd = history[0].baselineCd;
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(padL, toY(baseCd));
        ctx.lineTo(padL + plotW, toY(baseCd));
        ctx.stroke();
        ctx.restore();

        // 平均 Cd
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        history.forEach((h, i) => {
            const x = toX(i);
            const y = toY(h.meanCd);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();

        // 最良 Cd
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        history.forEach((h, i) => {
            const x = toX(i);
            const y = toY(h.bestCd);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.stroke();

        // ドット
        for (let i = 0; i < history.length; i++) {
            ctx.fillStyle = '#38bdf8';
            ctx.beginPath();
            ctx.arc(toX(i), toY(history[i].bestCd), 3, 0, Math.PI * 2);
            ctx.fill();
        }

        // X軸ラベル
        ctx.fillStyle = '#94a3b8';
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('0', padL, padT + plotH + 16);
        ctx.fillText(`世代 ${history.length - 1}`, padL + plotW - 18, padT + plotH + 16);

        // 凡例
        ctx.textAlign = 'left';
        ctx.fillStyle = '#38bdf8';
        ctx.fillText('● 最良 Cd', padL + 8, padT + 12);
        ctx.fillStyle = '#94a3b8';
        ctx.fillText('-- 平均 Cd', padL + 80, padT + 12);
        ctx.fillStyle = '#fbbf24';
        ctx.fillText(`-- DXF基準 (${baseCd.toFixed(4)})`, padL + 155, padT + 12);
    }
}
