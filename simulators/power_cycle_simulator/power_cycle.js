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
            } else if (state.activeCycle === 'carnot') {
            drawLoop(
                carnotPts,
                activeMeta.color,
                true,
                [
                    [0, '1', -10, 12],
                    [1, '2', -10, -6],
                    [2, '3', 10, -6],
                    [3, '4', 10, 12]
                ],
                [0, 1, 2, 3]
            );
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
            drawBuildingFrame(330, 46, 366, groundY - 46, 'タービン建屋');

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
                } else if (state.activeCycle === 'carnot') {
            drawLoop(
                carnotPts,
                activeMeta.color,
                true,
                [
                    [0, '1', -10, 12],
                    [1, '2', -10, -6],
                    [2, '3', 10, -6],
                    [3, '4', 10, 12]
                ],
                [0, 1, 2, 3]
            );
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

            // 発電機（中央丸：GT/圧縮機と同じ軸 y=187 上に配置）
            drawGenerator(538, 187, 26, `${m.wNet.toFixed(1)} MW`);

            // 蒸気タービン（同軸 y=187 に揃え、復水器 y=228..292 と重ならないように分離）＋ 排気ダクト ＋ 復水器
            ctx.fillStyle = '#93c5fd';
            ctx.fillRect(622, 212, 26, 18);
            ctx.fillStyle = '#bae6fd';
            ctx.strokeStyle = '#0284c7';
            ctx.lineWidth = 1.6;
            ctx.fillRect(584, 228, 102, 64);
            ctx.strokeRect(584, 228, 102, 64);
            drawBladedRotor(635, 187, 74, 56, 1, '#fce7f3', '#db2777');
            drawTag(642, 144, '蒸気タービン', '#0284c7', '#0369a1', '#ffffff');
            ctx.fillStyle = '#1e3a8a';
            ctx.font = 'bold 10.5px "Noto Sans JP", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('復水器', 635, 242);

            // 6. 蒸気ライン（HRSG過熱器上 -> 本館上部 -> 蒸気タービン入口）
            drawPipe([[286, 146], [286, 86], [608, 86], [608, 158]], '#ec4899', 4, 1.3, '#ffffff');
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
            drawPipe([[584, 256], [560, 256], [560, 284], [138, 284], [138, 228]], '#0284c7', 3.2, 1.0, '#bae6fd');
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
                } else if (state.activeCycle === 'carnot') {
            drawLoop(
                carnotPts,
                activeMeta.color,
                true,
                [
                    [0, '1', -10, 12],
                    [1, '2', -10, -6],
                    [2, '3', 10, -6],
                    [3, '4', 10, 12]
                ],
                [0, 1, 2, 3]
            );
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

            // 海水取水・復水器内4段蛇行熱交換器コイル・放水ライン（交差なし）
            drawPipe([
                [58, 326], [674, 326], [674, 284],
                [598, 284], [598, 274], [674, 274], [674, 264],
                [598, 264], [598, 254], [674, 254], [674, 246],
                [696, 246], [696, 356], [58, 356]
            ], '#0284c7', 2.8, 1.0, '#ffffff');

            drawPumpIcon(205, 284, -1, '給水ポンプ', 4);
            drawPumpIcon(228, 326, 1, '海水ポンプ', 4);

            ctx.fillStyle = '#1e293b';
            ctx.font = 'bold 10px "Noto Sans JP", sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText('取水口から', 112, 318);
            ctx.fillText('放水口へ', 112, 372);

            // 出力・排ガス温度タグ
            drawTag(388, 254, `GT ${m.wGT.toFixed(0)}MW`, '#ffedd5', '#ea580c', '#9a3412');
            drawTag(635, 304, `ST ${m.wST.toFixed(0)}MW`, '#fce7f3', '#db2777', '#9d174d');
            drawTag(325, 250, `排ガス ${Math.round(m.tExhaustC)}℃`, '#ffedd5', '#ea580c', '#9a3412');

            // T-s線図と1対1対応する状態番号 (GT: 1〜4, ST: 5〜8)
            const drawCCBadge = (bx, by, num, col) => {
                ctx.save();
                ctx.fillStyle = '#fff'; ctx.strokeStyle = col; ctx.lineWidth = 1.8;
                ctx.beginPath(); ctx.arc(bx, by, 9.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.fillStyle = col; ctx.font = '700 10.5px sans-serif'; ctx.textAlign = 'center';
                ctx.fillText(num, bx, by + 3.5);
                ctx.restore();
            };
            drawCCBadge(474, 118, '1', '#ea580c');
            drawCCBadge(466, 131, '2', '#ea580c');
            drawCCBadge(400, 131, '3', '#dc2626');
            drawCCBadge(334, 187, '4', '#ea580c');
            drawCCBadge(560, 268, '5', '#0284c7');
            drawCCBadge(138, 256, '6', '#0284c7');
            drawCCBadge(435, 86, '7', '#db2777');
            drawCCBadge(635, 218, '8', '#0284c7');
        } else if (state.activeCycle === 'brayton') {
            // ─── ブレイトンサイクル (ガスタービン単体) ───
            const drawFlowArrow = (x1, y1, x2, y2, color) => {
                const ang = Math.atan2(y2 - y1, x2 - x1);
                ctx.save();
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.moveTo(x2, y2);
                ctx.lineTo(x2 - 9 * Math.cos(ang - 0.45), y2 - 9 * Math.sin(ang - 0.45));
                ctx.lineTo(x2 - 9 * Math.cos(ang + 0.45), y2 - 9 * Math.sin(ang + 0.45));
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            };
            const drawStateBadge = (bx, by, num, col) => {
                ctx.save();
                ctx.fillStyle = '#fff'; ctx.strokeStyle = col; ctx.lineWidth = 1.8;
                ctx.beginPath(); ctx.arc(bx, by, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.fillStyle = col; ctx.font = '700 11px sans-serif'; ctx.textAlign = 'center';
                ctx.fillText(num, bx, by + 4);
                ctx.restore();
            };

            ctx.strokeStyle = '#475569'; ctx.lineWidth = 6;
            ctx.beginPath(); ctx.moveTo(220, 185); ctx.lineTo(660, 185); ctx.stroke();

            drawTurbine(260, 185, 76, 68, '空気圧縮機', 1, '#e0f2fe', '#0284c7');
            drawBox(325, 100, 130, 46, '燃焼器', `TIT ${state.gtTitC}℃`, '#fee2e2', '#dc2626');
            drawTurbine(520, 185, 82, 74, 'ガスタービン', -1, '#ffedd5', '#ea580c');
            drawGenerator(665, 185, 32, `${m.wNet.toFixed(1)} MW`);

            drawPipe([[120, 185], [220, 185]], '#38bdf8', 5, 1.1, '#fff');
            drawFlowArrow(165, 185, 212, 185, '#0284c7');

            drawPipe([[260, 150], [260, 123], [325, 123]], '#0284c7', 5, 1.2, '#bae6fd');
            drawFlowArrow(292, 123, 320, 123, '#0284c7');

            drawPipe([[455, 123], [520, 123], [520, 148]], '#dc2626', 6, 1.6, '#fef08a');
            drawFlowArrow(520, 126, 520, 146, '#dc2626');

            drawPipe([[562, 185], [610, 185], [610, 82], [755, 82]], '#f97316', 7, 1.3, '#fef08a');
            drawFlowArrow(680, 82, 750, 82, '#ea580c');
            // 煙突（大気放出）
            drawBox(755, 48, 36, 62, '煙突', '', '#e2e8f0', '#64748b');

            // 燃料入熱矢印（中心 x=390）
            drawPipe([[390, 54], [390, 100]], '#84cc16', 4, 1.0, '#ecfccb');
            drawFlowArrow(390, 74, 390, 96, '#65a30d');
            drawTag(390, 40, `天然ガス入熱 Q_in ${state.qInMW}MW`, '#ecfccb', '#65a30d', '#365314');

            drawStateBadge(160, 185, '1', '#0284c7');
            drawStateBadge(292, 123, '2', '#0284c7');
            drawStateBadge(492, 123, '3', '#dc2626');
            drawStateBadge(648, 82, '4', '#ea580c');

            drawTag(160, 156, `吸気 ${state.seaTempC}℃`);
            drawTag(265, 96, `圧縮空気 ${Math.round(m.tCompOutC)}℃ (×${state.rp})`, '#e0f2fe', '#0284c7', '#0369a1');
            drawTag(668, 56, `排ガス ${Math.round(m.tExhaustC)}℃ (未回収 ${m.qOut.toFixed(0)}MW → CCGTで回収)`, '#ffedd5', '#ea580c', '#9a3412');
            drawTag(665, 232, `GT出力 ${m.wNet.toFixed(1)}MW (CCGTのGT部と同一)`, '#fef9c3', '#ca8a04', '#854d0e');
        } else if (state.activeCycle === 'rankine') {
            // ─── ランキンサイクル（出典 図1 忠実再現） ───
            const drawFlowArrow = (x1, y1, x2, y2, color) => {
                const ang = Math.atan2(y2 - y1, x2 - x1);
                ctx.save();
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.moveTo(x2, y2);
                ctx.lineTo(x2 - 9 * Math.cos(ang - 0.45), y2 - 9 * Math.sin(ang - 0.45));
                ctx.lineTo(x2 - 9 * Math.cos(ang + 0.45), y2 - 9 * Math.sin(ang + 0.45));
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            };
            const drawStateBadge = (bx, by, num, col) => {
                ctx.save();
                ctx.fillStyle = '#fff'; ctx.strokeStyle = col; ctx.lineWidth = 1.8;
                ctx.beginPath(); ctx.arc(bx, by, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.fillStyle = col; ctx.font = '700 11px sans-serif'; ctx.textAlign = 'center';
                ctx.fillText(num, bx, by + 4);
                ctx.restore();
            };
            const drawPumpCircle = (px, py, label) => {
                ctx.save();
                ctx.fillStyle = '#eef4ea'; ctx.strokeStyle = '#3f6212'; ctx.lineWidth = 2;
                ctx.beginPath(); ctx.arc(px, py, 16, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.fillStyle = '#3f6212';
                ctx.beginPath();
                ctx.moveTo(px - 8, py); ctx.lineTo(px + 5, py - 6); ctx.lineTo(px + 5, py + 6);
                ctx.closePath(); ctx.fill();
                ctx.font = '700 10.5px "Noto Sans JP", sans-serif'; ctx.fillStyle = '#1a2118'; ctx.textAlign = 'center';
                ctx.fillText(label, px, py + 30);
                ctx.restore();
            };

            // ボイラ（過熱器コイル内蔵）
            drawBox(115, 98, 145, 138, 'ボイラ', `蒸発・過熱 (${state.stTempC}℃)`, '#fee2e2', '#dc2626');
            // 入熱 Q1 矢印
            drawPipe([[72, 167], [115, 167]], '#ef4444', 5, 1.2, '#fef08a');
            drawFlowArrow(90, 167, 113, 167, '#dc2626');
            drawTag(66, 142, `入熱 Q₁ ${state.qInMW}MW`, '#fee2e2', '#dc2626', '#991b1b');

            // 蒸気タービン + 発電機
            drawTurbine(460, 145, 86, 76, '蒸気タービン', 1, '#fce7f3', '#db2777');
            ctx.strokeStyle = '#475569'; ctx.lineWidth = 5;
            ctx.beginPath(); ctx.moveTo(503, 145); ctx.lineTo(605, 145); ctx.stroke();
            drawGenerator(635, 145, 32, `${m.wNet.toFixed(1)} MW`);

            // 復水器（ラベル上置き＋4段蛇行熱交換器コイル）
            ctx.fillStyle = '#e0f2fe'; ctx.strokeStyle = '#0284c7'; ctx.lineWidth = 1.8;
            ctx.beginPath(); ctx.roundRect(385, 240, 150, 74, 8); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#1e3a8a'; ctx.font = 'bold 11px "Noto Sans JP", sans-serif'; ctx.textAlign = 'center';
            ctx.fillText('復水器', 460, 256);
            drawPipe([
                [572, 266], [404, 266], [404, 276], [516, 276],
                [516, 286], [404, 286], [404, 296], [516, 296],
                [516, 306], [572, 306]
            ], '#0284c7', 2.8, 1.0, '#fff');
            drawFlowArrow(562, 266, 538, 266, '#0284c7');
            drawFlowArrow(542, 306, 568, 306, '#e11d48');
            drawTag(622, 264, `海水 ${state.seaTempC}℃`, '#e0f2fe', '#0284c7', '#0369a1');
            drawTag(632, 304, `温排水 ${m.qSea.toFixed(0)}MW`, '#ffedd5', '#ea580c', '#9a3412');

            // 主配管 ①→②→③→④
            drawPipe([[188, 98], [188, 62], [460, 62], [460, 107]], '#ec4899', 5.5, 1.3, '#fff');
            drawFlowArrow(325, 62, 355, 62, '#db2777');
            drawFlowArrow(460, 82, 460, 104, '#db2777');

            drawPipe([[460, 183], [460, 240]], '#93c5fd', 5, 1.0, '#fff');
            drawFlowArrow(460, 206, 460, 236, '#0284c7');

            drawPipe([[385, 282], [295, 282]], '#0284c7', 4.5, 1.0, '#bae6fd');
            drawFlowArrow(348, 282, 315, 282, '#0284c7');
            drawPumpCircle(278, 282, '給水ポンプ');
            drawPipe([[262, 282], [188, 282], [188, 236]], '#0284c7', 4.5, 1.0, '#bae6fd');
            drawFlowArrow(188, 265, 188, 240, '#0284c7');

            drawStateBadge(342, 282, '1', '#0284c7');
            drawStateBadge(188, 258, '2', '#3f6212');
            drawStateBadge(320, 62, '3', '#db2777');
            drawStateBadge(460, 210, '4', '#0284c7');

            drawTag(320, 36, `主蒸気 ${state.stTempC}℃ / ${state.steamP}MPa`, '#fce7f3', '#db2777', '#9d174d');
        } else if (state.activeCycle === 'reheat_regen') {
            // ─── 再熱再生サイクル（出典 図7 忠実再現：高圧/低圧タービン・ボイラ再熱器・2段抽気給水加熱器・復水/給水ポンプ） ───
            const drawFlowArrow = (x1, y1, x2, y2, color) => {
                const ang = Math.atan2(y2 - y1, x2 - x1);
                ctx.save();
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.moveTo(x2, y2);
                ctx.lineTo(x2 - 8 * Math.cos(ang - 0.45), y2 - 8 * Math.sin(ang - 0.45));
                ctx.lineTo(x2 - 8 * Math.cos(ang + 0.45), y2 - 8 * Math.sin(ang + 0.45));
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            };
            const drawPumpCircle = (px, py, label) => {
                ctx.save();
                ctx.fillStyle = '#eef4ea'; ctx.strokeStyle = '#3f6212'; ctx.lineWidth = 1.8;
                ctx.beginPath(); ctx.arc(px, py, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.fillStyle = '#3f6212';
                ctx.beginPath();
                ctx.moveTo(px - 6, py); ctx.lineTo(px + 4, py - 5); ctx.lineTo(px + 4, py + 5);
                ctx.closePath(); ctx.fill();
                ctx.font = '700 9.5px "Noto Sans JP", sans-serif'; ctx.fillStyle = '#1a2118'; ctx.textAlign = 'center';
                ctx.fillText(label, px, py + 24);
                ctx.restore();
            };

            // ボイラ（過熱器＋再熱器内蔵）
            drawBox(85, 76, 135, 168, 'ボイラ', '過熱器 ＋ 再熱器', '#fee2e2', '#dc2626');
            drawBox(102, 138, 100, 34, '再熱器', '再熱加熱', '#fef3c7', '#d97706');
            drawPipe([[46, 118], [85, 118]], '#ef4444', 4.5, 1.0, '#fef08a');
            drawFlowArrow(60, 118, 83, 118, '#dc2626');

            // 高圧タービン・低圧タービン・発電機（同軸）
            ctx.strokeStyle = '#475569'; ctx.lineWidth = 5;
            ctx.beginPath(); ctx.moveTo(350, 128); ctx.lineTo(665, 128); ctx.stroke();
            drawTurbine(388, 128, 72, 62, '高圧タービン', 1, '#fce7f3', '#db2777');
            drawTurbine(538, 128, 82, 74, '低圧タービン', 1, '#fce7f3', '#db2777');
            drawGenerator(692, 128, 30, `${m.wNet.toFixed(1)} MW`);

            // 主蒸気（ボイラ上 -> 高圧タービン）
            drawPipe([[152, 76], [152, 42], [388, 42], [388, 97]], '#ec4899', 5, 1.3, '#fff');
            drawFlowArrow(270, 42, 300, 42, '#db2777');
            drawFlowArrow(388, 65, 388, 94, '#db2777');
            drawTag(275, 24, `主蒸気 ${state.stTempC}℃ / ${state.steamP}MPa`, '#fce7f3', '#db2777', '#9d174d');

            // 再熱往復（高圧タービン排気 -> ボイラ内再熱器下端入口 -> 右端出口 -> 低圧タービン）
            drawPipe([[412, 159], [412, 192], [152, 192], [152, 172]], '#f59e0b', 4, 1.1, '#fef08a');
            drawFlowArrow(315, 192, 285, 192, '#d97706');
            drawFlowArrow(152, 186, 152, 174, '#d97706');
            drawPipe([[202, 154], [260, 154], [260, 68], [538, 68], [538, 91]], '#ea580c', 4.5, 1.2, '#fef08a');
            drawFlowArrow(222, 154, 248, 154, '#ea580c');
            drawFlowArrow(460, 68, 490, 68, '#ea580c');
            drawTag(468, 52, `再熱蒸気 ${state.stTempC}℃`, '#ffedd5', '#ea580c', '#9a3412');

            // 復水器（ラベル上置き＋4段蛇行熱交換器コイル）
            ctx.fillStyle = '#e0f2fe'; ctx.strokeStyle = '#0284c7'; ctx.lineWidth = 1.8;
            ctx.beginPath(); ctx.roundRect(475, 232, 130, 72, 8); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#1e3a8a'; ctx.font = 'bold 10.5px "Noto Sans JP", sans-serif'; ctx.textAlign = 'center';
            ctx.fillText('復水器', 540, 247);
            drawPipe([
                [638, 256], [492, 256], [492, 266], [588, 266],
                [588, 276], [492, 276], [492, 286], [588, 286],
                [588, 296], [638, 296]
            ], '#0284c7', 2.6, 1.0, '#fff');
            drawFlowArrow(628, 256, 608, 256, '#0284c7');
            drawFlowArrow(612, 296, 634, 296, '#e11d48');
            drawTag(690, 276, `温排水 ${m.qSea.toFixed(0)}MW`, '#e0f2fe', '#0284c7', '#0369a1');

            // 低圧タービン排気 -> 復水器
            drawPipe([[538, 165], [538, 232]], '#93c5fd', 5, 1.0, '#fff');
            drawFlowArrow(538, 198, 538, 229, '#0284c7');

            // 復水ポンプ -> 給水加熱器(2) -> 給水加熱器(1) -> 給水ポンプ -> ボイラ
            drawPipe([[475, 276], [425, 276]], '#0284c7', 4, 1.0, '#bae6fd');
            drawFlowArrow(456, 276, 434, 276, '#0284c7');
            drawPumpCircle(412, 276, '復水ポンプ');
            drawPipe([[399, 276], [358, 276]], '#0284c7', 4, 1.0, '#bae6fd');
            drawBox(290, 256, 68, 40, '給水加熱器2', '抽気加熱', '#fef3c7', '#d97706');
            drawPipe([[290, 276], [260, 276]], '#0284c7', 4, 1.0, '#bae6fd');
            drawBox(192, 256, 68, 40, '給水加熱器1', '抽気加熱', '#fef3c7', '#d97706');
            drawPipe([[192, 276], [160, 276]], '#0284c7', 4, 1.0, '#bae6fd');
            drawPumpCircle(146, 276, '給水ポンプ');
            drawPipe([[133, 276], [110, 276], [110, 244]], '#0284c7', 4, 1.0, '#bae6fd');
            drawFlowArrow(110, 264, 110, 247, '#0284c7');

            // 抽気ライン m1 (高圧排気側から分岐 -> 給水加熱器1), m2 (低圧途中 -> 給水加熱器2) ※配管交差なし
            drawPipe([[226, 192], [226, 256]], '#f59e0b', 3, 1.0, '#fef08a');
            drawFlowArrow(226, 224, 226, 252, '#d97706');
            drawPipe([[512, 162], [512, 214], [324, 214], [324, 256]], '#f59e0b', 3, 1.0, '#fef08a');
            drawFlowArrow(324, 226, 324, 252, '#d97706');
            drawTag(275, 226, '抽気 m₁・m₂', '#fef3c7', '#d97706', '#92400e');

            // T-s線図と1対1対応する状態番号 (1〜6)
            const drawRRBadge = (bx, by, num, col) => {
                ctx.save();
                ctx.fillStyle = '#fff'; ctx.strokeStyle = col; ctx.lineWidth = 1.8;
                ctx.beginPath(); ctx.arc(bx, by, 9.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.fillStyle = col; ctx.font = '700 10.5px sans-serif'; ctx.textAlign = 'center';
                ctx.fillText(num, bx, by + 3.5);
                ctx.restore();
            };
            drawRRBadge(450, 276, '1', '#0284c7');
            drawRRBadge(110, 260, '2', '#3f6212');
            drawRRBadge(270, 42, '3', '#db2777');
            drawRRBadge(302, 192, '4', '#d97706');
            drawRRBadge(390, 68, '5', '#ea580c');
            drawRRBadge(538, 196, '6', '#0284c7');
        } else if (state.activeCycle === 'carnot') {
            drawLoop(
                carnotPts,
                activeMeta.color,
                true,
                [
                    [0, '1', -10, 12],
                    [1, '2', -10, -6],
                    [2, '3', 10, -6],
                    [3, '4', 10, 12]
                ],
                [0, 1, 2, 3]
            );
        } else {
            // ─── カルノーサイクル (理想機関) ───
            drawBox(160, 105, 140, 100, '高温熱源 T_H', `${state.gtTitC} ℃`, '#fee2e2', '#dc2626');
            drawBox(380, 105, 140, 100, '理想可逆熱機関', 'カルノー機関', '#eef7ea', '#5a9f4d');
            drawBox(600, 105, 140, 100, '低温熱源 T_L', `${state.seaTempC} ℃`, '#e0f2fe', '#0284c7');

            drawPipe([[300, 155], [380, 155]], '#ef4444', 6, 1.2, '#fef08a');
            drawPipe([[520, 155], [600, 155]], '#38bdf8', 5, 1.0, '#ffffff');
            drawPipe([[450, 205], [450, 275]], '#eab308', 6, 1.4, '#ffffff');

            drawTag(340, 128, `Q_in ${state.qInMW}MW`, '#fee2e2', '#dc2626', '#991b1b');
            drawTag(560, 128, `Q_out ${m.qOut.toFixed(0)}MW`, '#e0f2fe', '#0284c7', '#0369a1');
            drawTag(450, 294, `理論最大仕事 W_max = ${m.wNet.toFixed(1)} MW (η = ${(m.eta * 100).toFixed(1)}%)`, '#fef9c3', '#ca8a04', '#854d0e');

            // T-s線図と対応するカルノーサイクル状態番号 (1〜4)
            const drawCarnotBadge = (bx, by, num, col) => {
                ctx.save();
                ctx.fillStyle = '#fff'; ctx.strokeStyle = col; ctx.lineWidth = 1.8;
                ctx.beginPath(); ctx.arc(bx, by, 9.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.fillStyle = col; ctx.font = '700 10.5px sans-serif'; ctx.textAlign = 'center';
                ctx.fillText(num, bx, by + 3.5);
                ctx.restore();
            };
            drawCarnotBadge(320, 155, '2', '#dc2626');
            drawCarnotBadge(360, 155, '3', '#dc2626');
            drawCarnotBadge(540, 155, '4', '#0284c7');
            drawCarnotBadge(580, 155, '1', '#0284c7');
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

        const padL = 48, padR = 16, padT = 26, padB = 34;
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

        // 実在エントロピー座標系 s [kJ/(kg·K)] (0.0 〜 8.8)
        const sMaxAxis = 8.8;
        const mapS = s => mapX(s / sMaxAxis);

        // 指数関数的等圧加熱/冷却曲線 T(s) = T_ref * exp((s - s_ref)/cp) を実物理量で生成（昇温・冷却の両方に対応）
        const sampleIsobar = (sStart, tStartC, sEnd, tEndC, steps = 12) => {
            const pts = [];
            const T1K = Math.max(100, tStartC + 273.15);
            const T2K = Math.max(100, tEndC + 273.15);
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

        // 3) ブレイトンサイクル（ガスサイクル：コンバインドサイクルの上段と完全に同一形状・同一位置）
        //    横軸はランキン [s1, s4] の真上に配置し、4(排気)は7(過熱蒸気)の上、1は6の上に位置する
        const sB1 = s1;
        const sB2 = sB1 + 0.06;
        const sB3 = s4;
        const sB4 = s4;
        const tB4 = Math.max(state.stTempC + 75, mB.tExhaustC);
        const tB1 = Math.max(tBoil + 90, tB4 - Math.max(120, (mB.tExhaustC - T0) * 0.35));
        const tB2 = Math.min(state.gtTitC - 220, tB1 + (mB.tCompOutC - T0) * 0.42);
        const brayton23 = sampleIsobar(sB2, tB2, sB3, state.gtTitC, 12).slice(1);
        const brayton41 = sampleIsobar(sB4, tB4, sB1, tB1, 12).slice(1);
        const braytonPts = [
            [sB1 / sMaxAxis, tB1],
            [sB2 / sMaxAxis, tB2],
            ...brayton23,
            [sB4 / sMaxAxis, tB4],
            ...brayton41.slice(0, -1)
        ];

        // 4) カルノーサイクル（全サイクルを包含する最高温度 gtTitC・最低温度 tCond の理想長方形）
        const carnotPts = [
            [s1 / sMaxAxis, tCond],
            [s1 / sMaxAxis, state.gtTitC],
            [s4 / sMaxAxis, state.gtTitC],
            [s4 / sMaxAxis, tCond]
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
                    } else if (state.activeCycle === 'carnot') {
            drawLoop(
                carnotPts,
                activeMeta.color,
                true,
                [
                    [0, '1', -10, 12],
                    [1, '2', -10, -6],
                    [2, '3', 10, -6],
                    [3, '4', 10, 12]
                ],
                [0, 1, 2, 3]
            );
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

            // 熱の移動 Q₁ (燃焼入熱) → Q₂ (GT排熱をSTへ回収) → Q₃ (復水器放熱)
            ctx.save();
            const q1x = mapS((sB2 + sB3) * 0.5);
            const q1y = mapY((tB2 + state.gtTitC) * 0.5);
            drawArrowHead(q1x, q1y - 26, q1x, q1y - 4, '#dc2626');
            ctx.strokeStyle = '#dc2626';
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(q1x, q1y - 26);
            ctx.lineTo(q1x, q1y - 6);
            ctx.stroke();

            // Q2 排熱回収（4→1 の中間から下段の 2'→3'→7 へ下向き矢印）
            const q2x = mapS((sB1 + sB4) * 0.52);
            const q2yTop = mapY((tB1 + tB4) * 0.5) + 4;
            const q2yBot = mapY(tBoil) - 10;
            drawArrowHead(q2x, q2yTop, q2x, q2yBot, '#dc2626');
            ctx.strokeStyle = '#dc2626';
            ctx.lineWidth = 2.2;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(q2x, q2yTop);
            ctx.lineTo(q2x, q2yBot - 4);
            ctx.stroke();
            ctx.setLineDash([]);

            // Q3 復水器放熱
            const q3x = mapS((s1 + s4) * 0.5);
            const q3y = mapY(tCond);
            drawArrowHead(q3x, q3y + 2, q3x, q3y + 22, '#dc2626');
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(q3x, q3y + 2);
            ctx.lineTo(q3x, q3y + 20);
            ctx.stroke();

            ctx.font = '700 10px "Noto Sans JP", sans-serif';
            ctx.fillStyle = '#c2410c';
            ctx.textAlign = 'center';
            ctx.fillText('① ガスサイクル (ブレイトン)', mapS((sB2 + sB3) * 0.5), mapY(state.gtTitC) - 10);
            ctx.fillStyle = '#dc2626';
            ctx.fillText('Q₁(入熱)', q1x - 30, q1y - 16);
            ctx.fillText('Q₂(排熱回収)', q2x + 42, (q2yTop + q2yBot) * 0.5);
            ctx.fillText('Q₃(復水器放熱)', q3x + 44, q3y + 15);
            ctx.fillStyle = '#0369a1';
            ctx.fillText('② 蒸気サイクル (ランキン)', mapS((s1 + s3) * 0.48), mapY(tBoil) + 16);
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
        } else if (state.activeCycle === 'carnot') {
            drawLoop(
                carnotPts,
                activeMeta.color,
                true,
                [
                    [0, '1', -10, 12],
                    [1, '2', -10, -6],
                    [2, '3', 10, -6],
                    [3, '4', 10, 12]
                ],
                [0, 1, 2, 3]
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
