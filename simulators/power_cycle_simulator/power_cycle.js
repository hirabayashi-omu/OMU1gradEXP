/**
 * 熱力学サイクル・発電プロセスシミュレータ
 * 参考: 電気の神髄 (https://denki-no-shinzui.com/thermodynamic-cycle/)
 * - カルノーサイクル / ランキンサイクル / 再熱・再生ランキンサイクル
 * - ブレイトンサイクル（ガスタービン） / コンバインドサイクル発電（CCGT）
 */
(function () {
    const CYCLES = [
        { id: 'combined', name: 'コンバインドサイクル (CCGT)', short: 'コンバインド', color: '#3a833d' },
        { id: 'rankine', name: 'ランキンサイクル (汽力基本)', short: 'ランキン', color: '#0284c7' },
        { id: 'reheat_regen', name: '再熱・再生ランキンサイクル', short: '再熱・再生', color: '#7c3aed' },
        { id: 'brayton', name: 'ブレイトンサイクル (GT単体)', short: 'ブレイトン', color: '#ea580c' },
        { id: 'carnot', name: 'カルノーサイクル (理論上限)', short: 'カルノー', color: '#64748b' }
    ];

    const state = {
        activeCycle: 'combined',
        running: true,
        compareOverlay: true,
        // 操作パラメータ
        gtTitC: 1350,       // ガスタービン入口温度 (℃)
        stTempC: 560,       // 蒸気タービン主蒸気温度 (℃)
        rp: 18,             // ガスタービン圧力比
        steamP: 16.0,       // 主蒸気圧力 (MPa)
        seaTempC: 20,       // 復水器・外気/海水温度 (℃)
        etaT: 0.88,         // タービン断熱効率
        etaC: 0.86,         // 圧縮機断熱効率
        qInMW: 500,         // 燃料投入熱量 (MW)
        animTime: 0
    };

    // ─── 全サイクルの熱力学計算 ───
    function calcCycleMetrics(cycleId) {
        const T0 = state.seaTempC + 273.15; // 基準温度 (K)
        const kappa = 1.4;
        const expG = (kappa - 1) / kappa;

        // 1. ブレイトンサイクル (ガスタービン)
        const T1 = T0;
        const T2s = T1 * Math.pow(state.rp, expG);
        const T2 = T1 + (T2s - T1) / state.etaC;
        const T3 = state.gtTitC + 273.15;
        const T4s = T3 / Math.pow(state.rp, expG);
        const T4 = T3 - state.etaT * (T3 - T4s); // GT排ガス温度
        const wComp = Math.max(0, T2 - T1);
        const wTurbGT = Math.max(0, T3 - T4);
        const qAddGT = Math.max(1, T3 - T2);
        const etaBrayton = Math.max(0.05, Math.min(0.65, (wTurbGT - wComp) / qAddGT));

        // 2. ランキンサイクル (蒸気圧力・主蒸気温度・復水器温度に基づく近似状態計算)
        const pFactor = 0.045 * Math.log(Math.max(1.2, state.steamP));
        const tSatHot = 373.15 + 165 * Math.pow(Math.min(22, state.steamP) / 22, 0.35);
        const Tst = state.stTempC + 273.15;
        const TmeanInRankine = (tSatHot * 0.65 + Tst * 0.35);
        const etaCarnotSteam = Math.max(0.1, 1 - T0 / TmeanInRankine);
        const etaRankine = Math.max(0.18, Math.min(0.46, etaCarnotSteam * state.etaT * (0.86 + pFactor)));

        // 3. 再熱・再生ランキンサイクル (平均受熱温度上昇＋湿り度低減による効率向上)
        const etaReheatRegen = Math.min(0.51, etaRankine * 1.11 + 0.015);

        // 4. コンバインドサイクル (GT + HRSG + ST)
        const qExhaust = state.qInMW * (1 - etaBrayton);
        // HRSG回収率（排ガス温度 T4 と煙突出口 ~375K の差）
        const tStack = 375;
        const hrsgRecovery = T4 > tStack ? Math.min(0.84, (T4 - tStack) / Math.max(50, T4 - T0) * 0.96) : 0.35;
        // ボトミング蒸気サイクル効率（排熱温度に応じたランキン効率）
        const tSteamBottom = Math.min(Tst, Math.max(450, T4 - 35));
        const etaBottom = Math.max(0.22, Math.min(0.40, (1 - T0 / ((tSteamBottom + 420) * 0.5)) * state.etaT * 0.84));
        const wGT = state.qInMW * etaBrayton;
        const wST = qExhaust * hrsgRecovery * etaBottom;
        const etaCombined = Math.min(0.68, (wGT + wST) / state.qInMW);

        // 5. カルノーサイクル（選択温度の上限）
        const ThMax = T3;
        const etaCarnot = Math.max(0.1, 1 - T0 / ThMax);

        const map = {
            combined: {
                eta: etaCombined,
                wNet: wGT + wST,
                wGT,
                wST,
                qOut: state.qInMW - (wGT + wST),
                qSea: Math.max(0, qExhaust * hrsgRecovery * (1 - etaBottom)),
                tExhaustC: T4 - 273.15,
                tCompOutC: T2 - 273.15,
                tStackC: tStack - 273.15
            },
            rankine: {
                eta: etaRankine,
                wNet: state.qInMW * etaRankine,
                wGT: 0,
                wST: state.qInMW * etaRankine,
                qOut: state.qInMW * (1 - etaRankine),
                qSea: state.qInMW * (1 - etaRankine),
                tExhaustC: state.stTempC,
                tCompOutC: state.seaTempC + 2,
                tStackC: 130
            },
            reheat_regen: {
                eta: etaReheatRegen,
                wNet: state.qInMW * etaReheatRegen,
                wGT: 0,
                wST: state.qInMW * etaReheatRegen,
                qOut: state.qInMW * (1 - etaReheatRegen),
                qSea: state.qInMW * (1 - etaReheatRegen) * 0.92,
                tExhaustC: state.stTempC,
                tCompOutC: state.seaTempC + 145,
                tStackC: 120
            },
            brayton: {
                eta: etaBrayton,
                wNet: wGT,
                wGT,
                wST: 0,
                qOut: state.qInMW * (1 - etaBrayton),
                qSea: 0, // 海水温排水なし（大気排熱）
                tExhaustC: T4 - 273.15,
                tCompOutC: T2 - 273.15,
                tStackC: T4 - 273.15
            },
            carnot: {
                eta: etaCarnot,
                wNet: state.qInMW * etaCarnot,
                wGT: 0,
                wST: 0,
                qOut: state.qInMW * (1 - etaCarnot),
                qSea: state.qInMW * (1 - etaCarnot),
                tExhaustC: state.gtTitC,
                tCompOutC: state.gtTitC,
                tStackC: state.seaTempC
            }
        };
        return map[cycleId];
    }

    // ─── プロセスフロー図 (PFD) Canvas 描画 ───
    function drawPFD() {
        const canvas = document.getElementById('pfd-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const W = canvas.width;
        const H = canvas.height;
        const m = calcCycleMetrics(state.activeCycle);

        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = '#fffdf8';
        ctx.fillRect(0, 0, W, H);

        // 方眼グリッド
        ctx.strokeStyle = 'rgba(90, 159, 77, 0.08)';
        ctx.lineWidth = 1;
        for (let x = 0; x < W; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
        for (let y = 0; y < H; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

        const drawPipe = (pts, color, width = 5, flowSpeed = 1, pColor = '#ffffff') => {
            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
            ctx.stroke();

            if (flowSpeed > 0 && state.running) {
                // ストリーム沿いの粒子アニメーション
                const totalSegs = pts.length - 1;
                for (let s = 0; s < totalSegs; s++) {
                    const [x1, y1] = pts[s];
                    const [x2, y2] = pts[s + 1];
                    const len = Math.hypot(x2 - x1, y2 - y1);
                    const steps = Math.max(1, Math.floor(len / 34));
                    const offset = ((state.animTime * 45 * flowSpeed) % 34) / 34;
                    for (let k = 0; k < steps; k++) {
                        const t = Math.min(1, (k + offset) / steps);
                        const px = x1 + (x2 - x1) * t;
                        const py = y1 + (y2 - y1) * t;
                        ctx.fillStyle = pColor;
                        ctx.beginPath();
                        ctx.arc(px, py, Math.max(2, width * 0.45), 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
            }
            ctx.restore();
        };

        const drawTag = (x, y, text, bg = '#fffdf6', border = '#5a9f4d', fg = '#1a2118') => {
            ctx.save();
            ctx.font = 'bold 10.5px "JetBrains Mono", "Noto Sans JP", sans-serif';
            const tw = ctx.measureText(text).width + 12;
            ctx.fillStyle = bg;
            ctx.strokeStyle = border;
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.roundRect(x - tw / 2, y - 10, tw, 20, 6);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = fg;
            ctx.textAlign = 'center';
            ctx.fillText(text, x, y + 3.5);
            ctx.restore();
        };

        const drawTurbine = (cx, cy, w, h, label, dir = 1, fill = '#fef3c7', stroke = '#d97706') => {
            ctx.save();
            ctx.fillStyle = fill;
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 2;
            ctx.beginPath();
            if (dir > 0) {
                ctx.moveTo(cx - w / 2, cy - h * 0.32);
                ctx.lineTo(cx + w / 2, cy - h * 0.52);
                ctx.lineTo(cx + w / 2, cy + h * 0.52);
                ctx.lineTo(cx - w / 2, cy + h * 0.32);
            } else {
                ctx.moveTo(cx - w / 2, cy - h * 0.52);
                ctx.lineTo(cx + w / 2, cy - h * 0.32);
                ctx.lineTo(cx + w / 2, cy + h * 0.32);
                ctx.lineTo(cx - w / 2, cy + h * 0.52);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#1a2118';
            ctx.font = 'bold 11px "Noto Sans JP", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(label, cx, cy + 4);
            ctx.restore();
        };

        const drawGenerator = (cx, cy, r, mwText) => {
            ctx.save();
            ctx.fillStyle = '#f8fafc';
            ctx.strokeStyle = '#334155';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // 回転する交流記号またはローター
            ctx.strokeStyle = '#eab308';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(cx - 12, cy);
            ctx.bezierCurveTo(cx - 6, cy - 12, cx, cy - 12, cx, cy);
            ctx.bezierCurveTo(cx, cy + 12, cx + 6, cy + 12, cx + 12, cy);
            ctx.stroke();

            ctx.fillStyle = '#1a2118';
            ctx.font = 'bold 10.5px "Noto Sans JP", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('発電機', cx, cy + r + 14);
            drawTag(cx, cy - r - 14, mwText, '#fef9c3', '#ca8a04', '#854d0e');
            ctx.restore();
        };

        const drawBox = (x, y, w, h, title, sub, fill = '#f9f6ee', stroke = '#64748b') => {
            ctx.save();
            ctx.fillStyle = fill;
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.roundRect(x, y, w, h, 8);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#1a2118';
            ctx.font = 'bold 11px "Noto Sans JP", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(title, x + w / 2, y + h / 2 - (sub ? 2 : -4));
            if (sub) {
                ctx.fillStyle = '#4a5748';
                ctx.font = '10px "Noto Sans JP", sans-serif';
                ctx.fillText(sub, x + w / 2, y + h / 2 + 12);
            }
            ctx.restore();
        };

        if (state.activeCycle === 'combined') {
            // ─── 添付図完全準拠 コンバインドサイクル発電 (CCGT) ───
            const groundY = 266;

            // 1. 地面層・海エリア
            ctx.fillStyle = '#e9d8be';
            ctx.fillRect(105, groundY, W - 105, H - groundY);
            ctx.strokeStyle = '#bfa684';
            ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(105, groundY); ctx.lineTo(W, groundY); ctx.stroke();

            const seaGrad = ctx.createLinearGradient(0, groundY, 105, H);
            seaGrad.addColorStop(0, '#38bdf8');
            seaGrad.addColorStop(0.5, '#0284c7');
            seaGrad.addColorStop(1, '#0369a1');
            ctx.fillStyle = seaGrad;
            ctx.fillRect(0, groundY, 105, H - groundY);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 12px "Noto Sans JP", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('海', 48, groundY + 32);

            // 2. 建屋フレーム（排熱回収ボイラー建屋 & 本館）
            const drawBuildingFrame = (x, y, w, h, title) => {
                ctx.save();
                ctx.strokeStyle = '#64748b';
                ctx.lineWidth = 2;
                ctx.strokeRect(x, y, w, h);
                ctx.fillStyle = '#64748b';
                ctx.fillRect(x, y - 18, w, 18);
                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold 10.5px "Noto Sans JP", sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(title, x + w / 2, y - 5);
                ctx.restore();
            };
            drawBuildingFrame(112, 46, 206, groundY - 46, '排熱回収ボイラー建屋');
            drawBuildingFrame(330, 46, 366, groundY - 46, '本 館');

            // 3. 煙突（左端・青いスリット窓付き）
            const stackGrad = ctx.createLinearGradient(44, 0, 74, 0);
            stackGrad.addColorStop(0, '#cbd5e1');
            stackGrad.addColorStop(0.5, '#f1f5f9');
            stackGrad.addColorStop(1, '#94a3b8');
            ctx.fillStyle = stackGrad;
            ctx.strokeStyle = '#64748b';
            ctx.lineWidth = 1.5;
            ctx.fillRect(46, 72, 28, groundY - 72);
            ctx.strokeRect(46, 72, 28, groundY - 72);
            ctx.fillStyle = '#38bdf8';
            for (let sy = 88; sy <= 165; sy += 22) {
                ctx.fillRect(50, sy, 10, 5);
                ctx.fillRect(63, sy + 10, 7, 5);
            }
            ctx.fillStyle = '#1e3a8a';
            ctx.font = 'bold 11px "Noto Sans JP", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('煙突', 60, 62);

            // 煙突へのダクト
            ctx.fillStyle = '#fde68a';
            ctx.fillRect(74, 178, 48, 22);

            // 4. 排熱回収ボイラー (HRSG) ダクト本体
            const hrsgGrad = ctx.createLinearGradient(122, 0, 340, 0);
            hrsgGrad.addColorStop(0, '#fef08a');
            hrsgGrad.addColorStop(0.7, '#fde047');
            hrsgGrad.addColorStop(1, '#fed7aa');
            ctx.fillStyle = hrsgGrad;
            ctx.strokeStyle = '#d97706';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(122, 134);
            ctx.lineTo(298, 134);
            ctx.lineTo(318, 152);
            ctx.lineTo(345, 152);
            ctx.lineTo(345, 222);
            ctx.lineTo(318, 222);
            ctx.lineTo(298, 240);
            ctx.lineTo(122, 240);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // 排煙脱硝装置（中央の淡緑ブロック）
            ctx.fillStyle = '#d1fae5';
            ctx.strokeStyle = '#6ee7b7';
            ctx.lineWidth = 1.2;
            ctx.fillRect(194, 136, 36, 102);
            ctx.strokeRect(194, 136, 36, 102);
            ctx.fillStyle = '#065f46';
            ctx.font = 'bold 10px "Noto Sans JP", sans-serif';
            ctx.textAlign = 'center';
            ['排', '煙', '脱', '硝', '装', '置'].forEach((ch, idx) => {
                ctx.fillText(ch, 212, 150 + idx * 14);
            });

            // 蒸気ドラム（HRSG上部の丸タンク）
            const drumGrad = ctx.createLinearGradient(0, 94, 0, 122);
            drumGrad.addColorStop(0, '#fbcfe8');
            drumGrad.addColorStop(0.5, '#f8fafc');
            drumGrad.addColorStop(1, '#bae6fd');
            ctx.fillStyle = drumGrad;
            ctx.strokeStyle = '#64748b';
            ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(212, 108, 14, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

            ctx.fillStyle = '#1e3a8a';
            ctx.font = 'bold 10.5px "Noto Sans JP", sans-serif';
            ctx.fillText('排熱回収ボイラー', 212, 74);
            ctx.fillText('蒸気ドラム', 162, 102);

            // HRSG内の蛇行熱交換コイル（左: 給水青コイル, 右: 蒸気ピンクコイル）
            // 青: 左下(138, 228)から入り、蛇行して右上(182, 146)から蒸気ドラムへ
            drawPipe([
                [138, 228], [138, 150], [153, 150], [153, 224],
                [168, 224], [168, 150], [182, 150], [182, 108], [198, 108]
            ], '#0284c7', 3, 1.0, '#bae6fd');

            // ピンク: 蒸気ドラム(226, 108)から出て左上(242, 146)へ入り、蛇行して右上(286, 146)へ抜ける
            drawPipe([
                [226, 108], [242, 108], [242, 224], [257, 224],
                [257, 150], [272, 150], [272, 224], [286, 224], [286, 146]
            ], '#ec4899', 3, 1.2, '#ffffff');

            // ガスタービンからの太い赤矢印「排ガス」
            ctx.fillStyle = '#dc2626';
            ctx.beginPath();
            ctx.moveTo(352, 180);
            ctx.lineTo(312, 180);
            ctx.lineTo(312, 172);
            ctx.lineTo(294, 187);
            ctx.lineTo(312, 202);
            ctx.lineTo(312, 194);
            ctx.lineTo(352, 194);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#1a2118';
            ctx.font = 'bold 10px "Noto Sans JP", sans-serif';
            ctx.fillText('排ガス', 298, 166);

            // 5. 本館内の主軸設備（ガスタービン - 燃焼器 - 圧縮機 - 発電機 - 蒸気タービン）
            ctx.strokeStyle = '#64748b';
            ctx.lineWidth = 6;
            ctx.beginPath(); ctx.moveTo(370, 187); ctx.lineTo(665, 187); ctx.stroke();

            // タービン羽根線入り描画ヘルパー
            const drawBladedRotor = (cx, cy, w, h, dir, fill, stroke) => {
                ctx.save();
                ctx.fillStyle = fill;
                ctx.strokeStyle = stroke;
                ctx.lineWidth = 2;
                ctx.beginPath();
                if (dir > 0) {
                    ctx.moveTo(cx - w / 2, cy - h * 0.30);
                    ctx.lineTo(cx + w / 2, cy - h * 0.50);
                    ctx.lineTo(cx + w / 2, cy + h * 0.50);
                    ctx.lineTo(cx - w / 2, cy + h * 0.30);
                } else {
                    ctx.moveTo(cx - w / 2, cy - h * 0.50);
                    ctx.lineTo(cx + w / 2, cy - h * 0.30);
                    ctx.lineTo(cx + w / 2, cy + h * 0.30);
                    ctx.lineTo(cx - w / 2, cy + h * 0.50);
                }
                ctx.closePath();
                ctx.fill();
                ctx.stroke();

                // 内部ブレード段線
                ctx.strokeStyle = 'rgba(51, 65, 85, 0.45)';
                ctx.lineWidth = 1.2;
                for (let b = -2; b <= 2; b++) {
                    const bx = cx + (b * w) / 6;
                    const halfH = h * (0.40 + (dir > 0 ? b : -b) * 0.035);
                    ctx.beginPath();
                    ctx.moveTo(bx, cy - halfH * 0.72);
                    ctx.lineTo(bx, cy + halfH * 0.72);
                    ctx.stroke();
                }
                ctx.restore();
            };

            // ガスタービン
            drawBladedRotor(388, 187, 58, 62, -1, '#ffedd5', '#ea580c');
            drawTag(388, 232, 'ガスタービン', '#dc2626', '#991b1b', '#ffffff');

            // 燃焼器（赤四角）
            drawBox(424, 118, 32, 26, '', '', '#ef4444', '#991b1b');
            ctx.fillStyle = '#1e3a8a';
            ctx.font = 'bold 10.5px "Noto Sans JP", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('燃焼器', 440, 110);

            // 圧縮機
            drawBladedRotor(474, 187, 52, 56, 1, '#e0f2fe', '#0284c7');
            ctx.fillStyle = '#1e3a8a';
            ctx.fillText('圧縮機', 474, 232);

            // 圧縮機 <-> 燃焼器 <-> ガスタービン接続
            drawPipe([[474, 159], [474, 131], [456, 131]], '#0284c7', 3.5, 1.0, '#bae6fd');
            drawPipe([[424, 131], [388, 131], [388, 159]], '#dc2626', 4, 1.4, '#fef08a');

            // 空気吸込（上から）
            drawPipe([[474, 86], [474, 150]], '#0284c7', 3.5, 1.0, '#ffffff');
            ctx.fillStyle = '#1a2118';
            ctx.font = 'bold 10.5px "Noto Sans JP", sans-serif';
            ctx.fillText('空気', 474, 78);

            // 発電機（中央丸）
            drawGenerator(538, 187, 26, `${m.wNet.toFixed(1)} MW`);

            // 蒸気タービン + 復水器（一体型）
            ctx.fillStyle = '#bae6fd';
            ctx.strokeStyle = '#0284c7';
            ctx.lineWidth = 1.6;
            ctx.fillRect(584, 214, 102, 68);
            ctx.strokeRect(584, 214, 102, 68);
            drawBladedRotor(635, 187, 74, 68, 1, '#fce7f3', '#db2777');
            drawTag(642, 134, '蒸気タービン', '#0284c7', '#0369a1', '#ffffff');
            ctx.fillStyle = '#1e3a8a';
            ctx.font = 'bold 10.5px "Noto Sans JP", sans-serif';
            ctx.fillText('復水器', 610, 234);

            // 6. 蒸気ライン（HRSG過熱器上 -> 本館上部 -> 蒸気タービン入口）
            drawPipe([[286, 146], [286, 86], [608, 86], [608, 155]], '#ec4899', 4, 1.3, '#ffffff');
            ctx.fillStyle = '#1a2118';
            ctx.fillText('蒸気', 435, 78);
            drawTag(510, 102, `${state.stTempC}℃ / ${state.steamP}MPa`, '#fce7f3', '#db2777', '#9d174d');

            // 7. 天然ガス導管（右端から上を通って燃焼器へ）
            drawPipe([[890, 286], [890, 62], [440, 62], [440, 118]], '#84cc16', 3.5, 1.2, '#ecfccb');
            ctx.fillStyle = '#1a2118';
            ctx.font = 'bold 10.5px "Noto Sans JP", sans-serif';
            ctx.fillText('天然ガス', 838, 56);
            drawTag(770, 82, `燃料投入 ${state.qInMW}MW`, '#ecfccb', '#65a30d', '#365314');

            // 8. 送電設備（発電機 -> 変圧器 -> 屋外開閉所 -> 送電線へ）
            drawBox(718, 224, 48, 42, '変圧器', '', '#cbd5e1', '#64748b');
            drawBox(786, 206, 36, 60, '', '', '#cbd5e1', '#64748b');
            ctx.fillStyle = '#1e293b';
            ctx.font = 'bold 10px "Noto Sans JP", sans-serif';
            ctx.fillText('屋外開閉所', 804, 280);

            drawPipe([[538, 161], [538, 128], [742, 128], [742, 224]], '#f59e0b', 3.5, 1.4, '#fef08a');
            drawPipe([[742, 224], [742, 190], [804, 190], [804, 206]], '#f59e0b', 3.5, 1.4, '#fef08a');
            drawPipe([[822, 222], [875, 222]], '#f59e0b', 3.5, 1.4, '#fef08a');
            ctx.fillStyle = '#1a2118';
            ctx.fillText('送電線へ', 852, 210);

            // 9. 地下配管 & ポンプ（給水ポンプ・海水ポンプ）
            // 給水ライン（復水器左 -> 真下に降りて地下を水平に通り、給水ポンプを経てHRSG左下の(138, 228)へ）
            drawPipe([[584, 250], [560, 250], [560, 284], [138, 284], [138, 228]], '#0284c7', 3.2, 1.0, '#bae6fd');
            const drawPumpIcon = (px, py, dir, label, lblYOffset) => {
                ctx.save();
                ctx.fillStyle = '#ffffff';
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 2;
                ctx.beginPath(); ctx.arc(px, py, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.fillStyle = '#0f172a';
                ctx.beginPath();
                if (dir < 0) {
                    ctx.moveTo(px - 6, py); ctx.lineTo(px + 4, py - 5); ctx.lineTo(px + 4, py + 5);
                } else {
                    ctx.moveTo(px + 6, py); ctx.lineTo(px - 4, py - 5); ctx.lineTo(px - 4, py + 5);
                }
                ctx.closePath();
                ctx.fill();
                ctx.font = 'bold 10px "Noto Sans JP", sans-serif';
                ctx.textAlign = 'left';
                ctx.fillText(label, px + 16, py + lblYOffset);
                ctx.restore();
            };

            // 海水取水・復水器内冷却蛇行コイル・放水ライン（1本の連続した綺麗なループ）
            drawPipe([
                [58, 326], [672, 326], [672, 246],
                [604, 246], [604, 259], [672, 259], [672, 272], [604, 272],
                [604, 356], [58, 356]
            ], '#0284c7', 3, 1.0, '#ffffff');

            drawPumpIcon(205, 284, -1, '給水ポンプ', 4);
            drawPumpIcon(228, 326, 1, '海水ポンプ', 4);

            ctx.fillStyle = '#1e293b';
            ctx.font = 'bold 10px "Noto Sans JP", sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText('取水口から', 112, 318);
            ctx.fillText('放水口へ', 112, 372);

            // 出力・排ガス温度タグ
            drawTag(388, 254, `GT ${m.wGT.toFixed(0)}MW`, '#ffedd5', '#ea580c', '#9a3412');
            drawTag(635, 298, `ST ${m.wST.toFixed(0)}MW`, '#fce7f3', '#db2777', '#9d174d');
            drawTag(325, 250, `排ガス ${Math.round(m.tExhaustC)}℃`, '#ffedd5', '#ea580c', '#9a3412');
        } else if (state.activeCycle === 'brayton') {
            // ─── ブレイトンサイクル (ガスタービン単体) ───
            ctx.strokeStyle = '#475569'; ctx.lineWidth = 6;
            ctx.beginPath(); ctx.moveTo(220, 175); ctx.lineTo(660, 175); ctx.stroke();

            drawTurbine(260, 175, 76, 68, '空気圧縮機', 1, '#e0f2fe', '#0284c7');
            drawBox(380, 95, 120, 44, '燃焼器', `TIT ${state.gtTitC}℃`, '#fee2e2', '#dc2626');
            drawTurbine(520, 175, 82, 74, 'ガスタービン', -1, '#ffedd5', '#ea580c');
            drawGenerator(660, 175, 32, `${m.wNet.toFixed(1)} MW`);

            drawPipe([[140, 175], [222, 175]], '#38bdf8', 5, 1.1, '#fff');
            drawPipe([[260, 140], [260, 117], [380, 117]], '#0284c7', 5, 1.2, '#bae6fd');
            drawPipe([[500, 117], [520, 117], [520, 138]], '#dc2626', 6, 1.6, '#fef08a');
            drawPipe([[561, 175], [610, 175], [610, 75], [760, 75]], '#f97316', 7, 1.3, '#fef08a');

            drawTag(165, 148, `吸気 ${state.seaTempC}℃`);
            drawTag(310, 96, `圧縮空気 ${Math.round(m.tCompOutC)}℃ (×${state.rp})`, '#e0f2fe', '#0284c7', '#0369a1');
            drawTag(685, 52, `大気排熱 ${Math.round(m.tExhaustC)}℃ (${m.qOut.toFixed(0)}MW損失)`, '#ffedd5', '#ea580c', '#9a3412');
        } else if (state.activeCycle === 'rankine' || state.activeCycle === 'reheat_regen') {
            // ─── ランキン / 再熱・再生ランキンサイクル ───
            const isRR = state.activeCycle === 'reheat_regen';
            drawBox(140, 115, 130, 110, 'ボイラ', `主蒸気 ${state.stTempC}℃`, '#fee2e2', '#dc2626');
            drawTurbine(430, 145, 84, 74, isRR ? '高圧/低圧タービン' : '蒸気タービン', 1, '#fce7f3', '#db2777');
            drawGenerator(585, 145, 30, `${m.wNet.toFixed(1)} MW`);
            drawBox(375, 232, 115, 56, '復水器', `海水 ${state.seaTempC}℃`, '#e0f2fe', '#0284c7');
            drawBox(200, 244, 90, 40, isRR ? '給水加熱/ポンプ' : '給水ポンプ', `${state.steamP} MPa`, '#eef4ea', '#5a9f4d');

            ctx.strokeStyle = '#475569'; ctx.lineWidth = 5;
            ctx.beginPath(); ctx.moveTo(472, 145); ctx.lineTo(555, 145); ctx.stroke();

            drawPipe([[205, 115], [205, 72], [430, 72], [430, 108]], '#ec4899', 5.5, 1.3, '#ffffff');
            drawPipe([[430, 182], [430, 232]], '#93c5fd', 5, 1.0, '#ffffff');
            drawPipe([[375, 264], [290, 264]], '#0284c7', 4.5, 1.0, '#bae6fd');
            drawPipe([[200, 264], [175, 264], [175, 225]], '#0284c7', 4.5, 1.0, '#bae6fd');

            if (isRR) {
                drawBox(300, 52, 92, 34, '再熱器', '再熱・抽気再生', '#fef3c7', '#d97706');
                drawPipe([[405, 178], [245, 178], [245, 244]], '#f59e0b', 3.2, 0.9, '#fef08a');
                drawTag(325, 164, '抽気再生', '#fef3c7', '#d97706', '#92400e');
            }

            drawTag(320, 42, `蒸気 ${state.stTempC}℃ / ${state.steamP}MPa`, '#fce7f3', '#db2777', '#9d174d');
            drawTag(565, 260, `温排水損失 ${m.qSea.toFixed(0)}MW`, '#e0f2fe', '#0284c7', '#0369a1');
        } else {
            // ─── カルノーサイクル (理想機関) ───
            drawBox(160, 105, 140, 100, '高温熱源 T_H', `${state.gtTitC} ℃`, '#fee2e2', '#dc2626');
            drawBox(380, 105, 140, 100, '理想可逆熱機関', 'カルノー機関', '#eef7ea', '#5a9f4d');
            drawBox(600, 105, 140, 100, '低温熱源 T_L', `${state.seaTempC} ℃`, '#e0f2fe', '#0284c7');

            drawPipe([[300, 155], [380, 155]], '#ef4444', 6, 1.2, '#fef08a');
            drawPipe([[520, 155], [600, 155]], '#38bdf8', 5, 1.0, '#ffffff');
            drawPipe([[450, 205], [450, 275]], '#eab308', 6, 1.4, '#ffffff');

            drawTag(340, 132, `Q_in ${state.qInMW}MW`, '#fee2e2', '#dc2626', '#991b1b');
            drawTag(560, 132, `Q_out ${m.qOut.toFixed(0)}MW`, '#e0f2fe', '#0284c7', '#0369a1');
            drawTag(450, 294, `理論最大仕事 W_max = ${m.wNet.toFixed(1)} MW (η = ${(m.eta * 100).toFixed(1)}%)`, '#fef9c3', '#ca8a04', '#854d0e');
        }
    }

    // ─── T-s線図描画（各サイクル重ね比較） ───
    function drawTSChart() {
        const canvas = document.getElementById('ts-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const W = canvas.width;
        const H = canvas.height;

        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, W, H);

        const padL = 48, padR = 16, padT = 18, padB = 32;
        const pw = W - padL - padR;
        const ph = H - padT - padB;

        const mapX = s => padL + s * pw;
        const mapY = tC => padT + ph - (Math.max(0, Math.min(1500, tC)) / 1500) * ph;

        // グリッド
        ctx.strokeStyle = 'rgba(26, 33, 24, 0.08)';
        ctx.lineWidth = 1;
        for (let t = 0; t <= 1500; t += 300) {
            const y = mapY(t);
            ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
            ctx.fillStyle = '#6b7a68';
            ctx.font = '10px monospace';
            ctx.textAlign = 'right';
            ctx.fillText(`${t}℃`, padL - 5, y + 3);
        }

        // 実在エントロピー座標系 s [kJ/(kg·K)] (0.0 〜 11.0)
        const sMaxAxis = 11.0;
        const mapS = s => mapX(s / sMaxAxis);

        // 指数関数的等圧加熱/冷却曲線 T(s) = T_ref * exp((s - s_ref)/cp) を実物理量で生成
        const sampleIsobar = (sStart, tStartC, sEnd, tEndC, steps = 12) => {
            const pts = [];
            const T1K = tStartC + 273.15;
            const T2K = Math.max(T1K + 1, tEndC + 273.15);
            for (let i = 0; i <= steps; i++) {
                const u = i / steps;
                const s = sStart + u * (sEnd - sStart);
                const TK = T1K * Math.pow(T2K / T1K, u);
                pts.push([s / sMaxAxis, TK - 273.15]);
            }
            return pts;
        };

        // 水蒸気の実在物性近似式（飽和液エントロピー sf, 蒸発潜熱 hfg, 飽和蒸気エントロピー sg）
        const TcSteam = 374;
        const satLiquidS = tC => 4.186 * Math.log((Math.max(0, Math.min(TcSteam, tC)) + 273.15) / 273.15);
        const hfgSteam = tC => 2501 * Math.pow(Math.max(0, (TcSteam - Math.max(0, tC)) / TcSteam), 0.38);
        const satVaporS = tC => satLiquidS(tC) + hfgSteam(tC) / (Math.max(0, Math.min(TcSteam, tC)) + 273.15);
        const sCrit = satLiquidS(TcSteam);

        // 1) 湿り蒸気領域の淡い背景塗り + 等乾き度線 (x = 0.2, 0.4, 0.6, 0.8)
        ctx.save();
        ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
        ctx.beginPath();
        for (let k = 0; k <= 30; k++) {
            const tC = (k / 30) * TcSteam;
            const x = mapS(satLiquidS(tC)), y = mapY(tC);
            k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        for (let k = 30; k >= 0; k--) {
            const tC = (k / 30) * TcSteam;
            ctx.lineTo(mapS(satVaporS(tC)), mapY(tC));
        }
        ctx.closePath();
        ctx.fill();

        // 等乾き度線
        [0.2, 0.4, 0.6, 0.8].forEach(q => {
            ctx.strokeStyle = 'rgba(100, 116, 139, 0.22)';
            ctx.lineWidth = 1;
            ctx.setLineDash([2, 3]);
            ctx.beginPath();
            for (let k = 0; k <= 24; k++) {
                const tC = (k / 24) * TcSteam;
                const sQ = satLiquidS(tC) + q * (satVaporS(tC) - satLiquidS(tC));
                const x = mapS(sQ), y = mapY(tC);
                k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
            }
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = 'rgba(71, 85, 105, 0.72)';
            ctx.font = '600 8px monospace';
            ctx.textAlign = 'center';
            const sLabel = satLiquidS(15) + q * (satVaporS(15) - satLiquidS(15));
            ctx.fillText(`x=${q.toFixed(1)}`, mapS(sLabel), mapY(15) + 9);
        });

        // 2) 背景の等圧線群（飽和水線→湿り蒸気水平線→過熱蒸気指数上昇曲線）
        const bgIsobars = [
            { tSat: 100, label: '0.1MPa', tEnd: 900 },
            { tSat: 180, label: '1MPa',   tEnd: 1000 },
            { tSat: 264, label: '5MPa',   tEnd: 1100 },
            { tSat: 311, label: '10MPa',  tEnd: 1150 }
        ];
        bgIsobars.forEach(iso => {
            const sL = satLiquidS(iso.tSat);
            const sV = satVaporS(iso.tSat);
            const sEnd = sV + 2.25 * Math.log((iso.tEnd + 273.15) / (iso.tSat + 273.15));
            const supPts = sampleIsobar(sV, iso.tSat, sEnd, iso.tEnd, 14);
            ctx.strokeStyle = 'rgba(2, 132, 199, 0.18)';
            ctx.lineWidth = 1.1;
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(mapS(sL), mapY(iso.tSat));
            ctx.lineTo(mapS(sV), mapY(iso.tSat));
            supPts.slice(1).forEach(([sx, t]) => ctx.lineTo(mapX(sx), mapY(t)));
            ctx.stroke();

            ctx.fillStyle = 'rgba(2, 132, 199, 0.58)';
            ctx.font = '600 8px monospace';
            ctx.textAlign = 'left';
            ctx.fillText(iso.label, mapS(sEnd) + 2, mapY(iso.tEnd) + 3);
        });

        // 3) 飽和液線 (x=0) ・飽和蒸気線 (x=1)
        ctx.strokeStyle = 'rgba(51, 65, 85, 0.55)';
        ctx.setLineDash([5, 3]);
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        for (let k = 0; k <= 30; k++) {
            const tC = (k / 30) * TcSteam;
            const x = mapS(satLiquidS(tC)), y = mapY(tC);
            k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        for (let k = 30; k >= 0; k--) {
            const tC = (k / 30) * TcSteam;
            ctx.lineTo(mapS(satVaporS(tC)), mapY(tC));
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // 臨界点・領域ラベル
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.arc(mapS(sCrit), mapY(TcSteam), 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '700 9px "Noto Sans JP", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('臨界点(374℃)', mapS(sCrit), mapY(TcSteam) - 7);
        ctx.fillStyle = 'rgba(71, 85, 105, 0.72)';
        ctx.font = '600 8.5px "Noto Sans JP", sans-serif';
        ctx.fillText('湿り蒸気領域', mapS(4.6), mapY(145));
        ctx.fillText('過熱蒸気', mapS(7.1), mapY(460));
        ctx.restore();

        const drawArrowHead = (x1, y1, x2, y2, color) => {
            const ang = Math.atan2(y2 - y1, x2 - x1);
            const len = 7;
            ctx.save();
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.moveTo(x2, y2);
            ctx.lineTo(x2 - len * Math.cos(ang - 0.42), y2 - len * Math.sin(ang - 0.42));
            ctx.lineTo(x2 - len * Math.cos(ang + 0.42), y2 - len * Math.sin(ang + 0.42));
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        };

        const drawLoop = (pts, color, isPrimary, badgePts = null, arrowIndices = null) => {
            ctx.save();
            if (isPrimary) {
                ctx.fillStyle = color + '20';
                ctx.beginPath();
                pts.forEach((p, i) => (i === 0 ? ctx.moveTo(mapX(p[0]), mapY(p[1])) : ctx.lineTo(mapX(p[0]), mapY(p[1]))));
                ctx.closePath();
                ctx.fill();
            }
            ctx.strokeStyle = color;
            ctx.lineWidth = isPrimary ? 2.4 : 1.4;
            if (!isPrimary) ctx.setLineDash([4, 3]);
            ctx.beginPath();
            pts.forEach((p, i) => (i === 0 ? ctx.moveTo(mapX(p[0]), mapY(p[1])) : ctx.lineTo(mapX(p[0]), mapY(p[1]))));
            ctx.closePath();
            ctx.stroke();

            if (isPrimary && arrowIndices) {
                ctx.setLineDash([]);
                arrowIndices.forEach(idx => {
                    const p1 = pts[idx];
                    const p2 = pts[(idx + 1) % pts.length];
                    if (p1 && p2) drawArrowHead(mapX(p1[0]), mapY(p1[1]), mapX(p2[0]), mapY(p2[1]), color);
                });
            }

            if (isPrimary && badgePts) {
                ctx.setLineDash([]);
                badgePts.forEach(([ptIdx, txt, dx, dy]) => {
                    const p = pts[ptIdx];
                    if (!p) return;
                    const x = mapX(p[0]);
                    const y = mapY(p[1]);
                    ctx.fillStyle = color;
                    ctx.beginPath();
                    ctx.arc(x, y, 3, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.font = '700 11px monospace';
                    ctx.fillStyle = '#1a2118';
                    ctx.textAlign = 'center';
                    ctx.fillText(txt, x + dx, y + dy);
                });
            }
            ctx.restore();
        };

        const T0 = state.seaTempC;
        const tCond = T0 + 15; // 復水器飽和温度（海水温度+15℃）
        const mB = calcCycleMetrics('brayton');
        const etaT = state.etaT;
        const rp = state.rp;

        // ランキン系（水蒸気）のボイラ飽和温度は主蒸気圧力 state.steamP [MPa] に連動
        const tBoil = Math.min(365, Math.max(180, 179.9 * Math.pow(Math.max(1, state.steamP), 0.238)));
        const s1 = satLiquidS(tCond);
        const sBoilV = satVaporS(tBoil);
        const s3 = sBoilV + 2.30 * Math.log((state.stTempC + 273.15) / (tBoil + 273.15));
        const s4 = s3 + (1 - etaT) * 0.45; // タービン不可逆性によるエントロピー増大（湿り蒸気域内）

        // 1) ランキンサイクル（1→2 ポンプ垂直 → 飽和水線沿い予熱 → 水平蒸発 → 3 過熱蒸気 → 4 湿り蒸気域へ膨張）
        const rankineLiquidCurve = [];
        for (let k = 1; k <= 8; k++) {
            const tC = tCond + 25 + (k / 8) * (tBoil - tCond - 25);
            rankineLiquidCurve.push([satLiquidS(tC) / sMaxAxis, tC]);
        }
        const rankineSuperheat = sampleIsobar(sBoilV, tBoil, s3, state.stTempC, 8).slice(1);
        const rankinePts = [
            [s1 / sMaxAxis, tCond],
            [s1 / sMaxAxis, tCond + 25],
            ...rankineLiquidCurve,
            [sBoilV / sMaxAxis, tBoil],
            ...rankineSuperheat,
            [s4 / sMaxAxis, tCond]
        ];

        // 2) 再熱・再生サイクル（ランキンと同じ飽和ドーム・主蒸気温度を共有し、抽気予熱＋再熱を追加）
        const tRegen = Math.min(tBoil - 40, tCond + 135);
        const sRegen = satLiquidS(tRegen);
        const regenLiquidCurve = [];
        for (let k = 1; k <= 6; k++) {
            const tC = tRegen + (k / 6) * (tBoil - tRegen);
            regenLiquidCurve.push([satLiquidS(tC) / sMaxAxis, tC]);
        }
        const tReheatIn = Math.min(state.stTempC - 60, tBoil + 25);
        const sReheatIn = s3 + (1 - etaT) * 0.18;
        const sReheatOut = sReheatIn + 2.15 * Math.log((state.stTempC + 273.15) / (tReheatIn + 273.15));
        const sReheatEnd = Math.min(satVaporS(tCond) - 0.15, sReheatOut + (1 - etaT) * 0.25);
        const reheatCurve = sampleIsobar(sReheatIn, tReheatIn, sReheatOut, state.stTempC, 6).slice(1);
        const reheatRegenPts = [
            [sRegen / sMaxAxis, tCond],
            [sRegen / sMaxAxis, tRegen],
            ...regenLiquidCurve,
            [sBoilV / sMaxAxis, tBoil],
            ...rankineSuperheat,
            [sReheatIn / sMaxAxis, tReheatIn],
            ...reheatCurve,
            [sReheatEnd / sMaxAxis, tCond]
        ];

        // 3) ブレイトンサイクル（理想気体の実物理エントロピー変化 Δs = cp*ln(T2/T1) - R*ln(rp)）
        const sB1 = 8.45;
        const sB2 = sB1 + Math.max(0.02, 1.005 * Math.log((mB.tCompOutC + 273.15) / (T0 + 273.15)) - 0.287 * Math.log(rp));
        const sB3 = sB2 + 1.15 * Math.log((state.gtTitC + 273.15) / (mB.tCompOutC + 273.15));
        const sB4 = sB3 + Math.max(0.02, 1.15 * Math.log((mB.tExhaustC + 273.15) / (state.gtTitC + 273.15)) + 0.287 * Math.log(rp));
        const brayton23 = sampleIsobar(sB2, mB.tCompOutC, sB3, state.gtTitC, 12).slice(1);
        const brayton41 = sampleIsobar(sB4, mB.tExhaustC, sB1, T0, 12).slice(1);
        const braytonPts = [
            [sB1 / sMaxAxis, T0],
            [sB2 / sMaxAxis, mB.tCompOutC],
            ...brayton23,
            [sB4 / sMaxAxis, mB.tExhaustC],
            ...brayton41.slice(0, -1)
        ];

        // 4) カルノーサイクル（全サイクルを包含する最高温度 gtTitC・最低温度 T0 の理想長方形）
        const carnotPts = [
            [s1 / sMaxAxis, T0],
            [s1 / sMaxAxis, state.gtTitC],
            [sB4 / sMaxAxis, state.gtTitC],
            [sB4 / sMaxAxis, T0]
        ];

        const singleLoops = {
            carnot: carnotPts,
            brayton: braytonPts,
            rankine: rankinePts,
            reheat_regen: reheatRegenPts
        };

        if (state.compareOverlay) {
            CYCLES.forEach(c => {
                if (c.id !== state.activeCycle) {
                    if (c.id === 'combined') {
                        drawLoop(braytonPts, '#ea580c', false);
                        drawLoop(rankinePts, '#0284c7', false);
                    } else {
                        drawLoop(singleLoops[c.id], c.color, false);
                    }
                }
            });
        }

        const activeMeta = CYCLES.find(c => c.id === state.activeCycle);
        if (state.activeCycle === 'combined') {
            // ガスタービン（ブレイトンサイクル 1→2→3→4）
            drawLoop(
                braytonPts,
                '#ea580c',
                true,
                [
                    [0, '1', -10, 14],
                    [1, '2', -11, -5],
                    [13, '3', 10, -5],
                    [14, '4', 11, 14]
                ],
                [0, 6, 13, 20]
            );
            // 蒸気タービン（ランキンサイクル 5→6→過熱7→8）
            drawLoop(
                rankinePts,
                '#0284c7',
                true,
                [
                    [0, '5', -10, 12],
                    [1, '6', -11, -4],
                    [18, '7', 9, -8],
                    [19, '8', 10, 12]
                ],
                [0, 9, 14, 18, 19]
            );

            // 排熱回収の熱移動（4 の高温排ガスが 7 の過熱蒸気を作る関係）
            ctx.save();
            ctx.strokeStyle = '#3a833d';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([4, 3]);
            drawArrowHead(mapS(sB4 - 0.15), mapY(mB.tExhaustC), mapS(s3 + 0.15), mapY(state.stTempC), '#3a833d');
            ctx.beginPath();
            ctx.moveTo(mapS(sB4 - 0.15), mapY(mB.tExhaustC));
            ctx.lineTo(mapS(s3 + 0.15), mapY(state.stTempC));
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = '700 10px "Noto Sans JP", sans-serif';
            ctx.fillStyle = '#c2410c';
            ctx.textAlign = 'center';
            ctx.fillText('① ガスタービン (ブレイトン)', mapS((sB2 + sB3) * 0.5), mapY(state.gtTitC) - 8);
            ctx.fillStyle = '#0369a1';
            ctx.fillText('② 蒸気タービン (ランキン)', mapS((s1 + s3) * 0.5), mapY(tBoil) - 12);
            ctx.fillStyle = '#3a833d';
            ctx.fillText('排熱回収 (4→7)', mapS((s3 + sB4) * 0.5), mapY(state.stTempC) - 8);
            ctx.restore();
        } else if (state.activeCycle === 'rankine') {
            drawLoop(
                rankinePts,
                activeMeta.color,
                true,
                [
                    [0, '1', -10, 12],
                    [1, '2', -10, -4],
                    [9, "2'", -10, -6],
                    [10, "3'", 10, -6],
                    [18, '3', 8, -8],
                    [19, '4', 10, 12]
                ],
                [0, 9, 14, 18, 19]
            );
        } else if (state.activeCycle === 'reheat_regen') {
            drawLoop(
                reheatRegenPts,
                activeMeta.color,
                true,
                [
                    [0, '1', -10, 12],
                    [1, '2(予熱)', -22, -4],
                    [16, '3', -4, -8],
                    [17, '4(再熱前)', 24, 10],
                    [23, '5(再熱後)', 12, -8],
                    [24, '6', 10, 12]
                ],
                [0, 8, 12, 16, 20, 23, 24]
            );
        } else if (state.activeCycle === 'brayton') {
            drawLoop(
                braytonPts,
                activeMeta.color,
                true,
                [
                    [0, '1', -10, 14],
                    [1, '2', -11, -5],
                    [13, '3', 10, -5],
                    [14, '4', 11, 14]
                ],
                [0, 6, 13, 20]
            );
        } else {
            drawLoop(singleLoops[state.activeCycle], activeMeta.color, true, null, [0, Math.floor(singleLoops[state.activeCycle].length / 2)]);
        }

        ctx.fillStyle = '#4a5748';
        ctx.font = '11px "Noto Sans JP", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('比エントロピー s [kJ/(kg·K)]', padL + pw / 2, H - 8);
    }

    // ─── 全サイクル比較表 & KPI更新 ───
    function updateDashboard() {
        const cur = calcCycleMetrics(state.activeCycle);
        const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };

        setTxt('kpi-eff', `${(cur.eta * 100).toFixed(1)} %`);
        setTxt('kpi-power', `${cur.wNet.toFixed(1)} MW`);
        setTxt('kpi-power-sub', state.activeCycle === 'combined' ? `GT ${cur.wGT.toFixed(0)} + ST ${cur.wST.toFixed(0)} MW` : `投入熱量 ${state.qInMW} MW`);
        setTxt('kpi-qout', `${cur.qOut.toFixed(1)} MW`);
        setTxt('kpi-sea', `${cur.qSea.toFixed(1)} MW`);

        const tbody = document.getElementById('comp-tbody');
        if (tbody) {
            tbody.innerHTML = CYCLES.map(c => {
                const m = calcCycleMetrics(c.id);
                const pct = (m.eta * 100).toFixed(1);
                const isCur = c.id === state.activeCycle;
                return `
                    <tr class="${isCur ? 'is-current' : ''}" onclick="PowerCycleApp.selectCycle('${c.id}')" style="cursor:pointer;">
                        <td><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${c.color};margin-right:6px;"></span>${c.short}</td>
                        <td>
                            <div class="eff-bar-wrap"><div class="eff-bar-fill" style="width:${Math.min(100, m.eta * 100)}%; background:${c.color};"></div></div>
                            <strong>${pct}%</strong>
                        </td>
                        <td>${m.wNet.toFixed(1)} MW</td>
                        <td>${m.qSea.toFixed(0)} MW</td>
                    </tr>
                `;
            }).join('');
        }
    }

    let lastTs = 0;
    function loop(ts) {
        if (!lastTs) lastTs = ts;
        const dt = (ts - lastTs) / 1000;
        lastTs = ts;

        if (state.running) state.animTime += Math.min(dt, 0.05);
        drawPFD();
        drawTSChart();
        requestAnimationFrame(loop);
    }

    window.PowerCycleApp = {
        selectCycle(id) {
            state.activeCycle = id;
            document.querySelectorAll('.cycle-tab-btn').forEach(b => {
                b.classList.toggle('is-active', b.getAttribute('data-cycle') === id);
            });
            updateDashboard();
        },
        toggleRun() {
            state.running = !state.running;
            const btn = document.getElementById('btn-toggle-run');
            if (btn) btn.textContent = state.running ? '⏸ アニメーション停止' : '▶ アニメーション再開';
        },
        toggleOverlay(el) {
            state.compareOverlay = el.checked;
        },
        openTheory() {
            const m = document.getElementById('theory-modal');
            if (m) {
                m.style.display = 'flex';
                if (typeof window.renderMathInElement === 'function' && !m.dataset.katexDone) {
                    window.renderMathInElement(m, {
                        delimiters: [
                            { left: '$$', right: '$$', display: true },
                            { left: '$', right: '$', display: false }
                        ],
                        throwOnError: false
                    });
                    m.dataset.katexDone = '1';
                }
            }
        },
        closeTheory() {
            const m = document.getElementById('theory-modal');
            if (m) m.style.display = 'none';
        }
    };

    document.addEventListener('DOMContentLoaded', () => {
        const bind = (id, lblId, suffix, fn) => {
            const el = document.getElementById(id);
            const lbl = document.getElementById(lblId);
            if (!el) return;
            el.addEventListener('input', () => {
                const v = parseFloat(el.value);
                fn(v);
                if (lbl) lbl.textContent = `${v}${suffix}`;
                updateDashboard();
            });
        };

        bind('sl-tit', 'lbl-tit', ' ℃', v => { state.gtTitC = v; });
        bind('sl-sttemp', 'lbl-sttemp', ' ℃', v => { state.stTempC = v; });
        bind('sl-rp', 'lbl-rp', '', v => { state.rp = v; });
        bind('sl-steamp', 'lbl-steamp', ' MPa', v => { state.steamP = v; });
        bind('sl-sea', 'lbl-sea', ' ℃', v => { state.seaTempC = v; });
        bind('sl-etat', 'lbl-etat', ' %', v => { state.etaT = v / 100; });
        bind('sl-etac', 'lbl-etac', ' %', v => { state.etaC = v / 100; });
        bind('sl-qin', 'lbl-qin', ' MW', v => { state.qInMW = v; });

        updateDashboard();
        requestAnimationFrame(loop);
    });
})();
