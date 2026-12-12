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
            // ─── 添付図準拠 コンバインドサイクル発電 (CCGT) ───
            // 海水・地面ライン
            ctx.fillStyle = '#dbeafe';
            ctx.fillRect(10, 265, 110, 58);
            ctx.fillStyle = '#0369a1';
            ctx.font = 'bold 11px "Noto Sans JP", sans-serif';
            ctx.fillText('🌊 海 (冷却水)', 20, 298);

            // 煙突 (左端)
            drawBox(32, 70, 34, 175, '煙突', '', '#e2e8f0', '#64748b');

            // 排熱回収ボイラー (HRSG)
            drawBox(105, 105, 175, 115, '排熱回収ボイラー', '(HRSG)', '#fef3c7', '#d97706');
            // 排煙脱硝装置
            ctx.fillStyle = '#dcfce7';
            ctx.fillRect(168, 108, 42, 109);
            ctx.fillStyle = '#166534';
            ctx.font = 'bold 9.5px "Noto Sans JP", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('脱硝', 189, 166);
            // 蒸気ドラム
            ctx.fillStyle = '#e0f2fe';
            ctx.strokeStyle = '#0284c7';
            ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.arc(189, 86, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

            // 軸線（ガスタービン - 圧縮機 - 発電機 - 蒸気タービン）
            ctx.strokeStyle = '#475569';
            ctx.lineWidth = 6;
            ctx.beginPath(); ctx.moveTo(320, 162); ctx.lineTo(745, 162); ctx.stroke();

            // ガスタービン & 燃焼器 & 圧縮機
            drawTurbine(355, 162, 66, 62, 'ガスタービン', -1, '#ffedd5', '#ea580c');
            drawBox(405, 92, 56, 32, '燃焼器', `${state.gtTitC}℃`, '#fee2e2', '#dc2626');
            drawTurbine(485, 162, 60, 56, '圧縮機', 1, '#e0f2fe', '#0284c7');

            // 発電機 & 蒸気タービン & 復水器
            drawGenerator(580, 162, 28, `${m.wNet.toFixed(1)} MW`);
            drawTurbine(695, 162, 74, 72, '蒸気タービン', 1, '#fce7f3', '#db2777');
            drawBox(648, 212, 95, 58, '復水器', `海水 ${state.seaTempC}℃`, '#e0f2fe', '#0284c7');

            // 変圧器 & 送電線
            drawBox(785, 195, 56, 46, '変圧器', '送電', '#f1f5f9', '#475569');
            drawPipe([[580, 134], [580, 74], [813, 74], [813, 195]], '#f59e0b', 3.5, 1.4, '#fef08a');
            drawPipe([[841, 218], [890, 218]], '#f59e0b', 3.5, 1.4, '#fef08a');

            // 空気・燃料・排ガス配管
            drawPipe([[485, 90], [485, 132]], '#38bdf8', 4, 1.1, '#ffffff');
            drawTag(485, 76, `空気 ${state.seaTempC}℃`, '#e0f2fe', '#0284c7', '#0369a1');
            drawPipe([[433, 45], [433, 92]], '#65a30d', 4, 1.2, '#ecfccb');
            drawTag(433, 34, `燃料 ${state.qInMW}MW`, '#ecfccb', '#65a30d', '#365314');

            // 排ガス (GT -> HRSG -> 煙突)
            drawPipe([[322, 162], [280, 162]], '#ef4444', 8, 1.5, '#fef08a');
            drawPipe([[105, 162], [66, 162]], '#94a3b8', 6, 0.8, '#e2e8f0');
            drawTag(300, 136, `排ガス ${Math.round(m.tExhaustC)}℃`, '#ffedd5', '#ea580c', '#9a3412');
            drawTag(85, 136, `${Math.round(m.tStackC)}℃`, '#f1f5f9', '#64748b', '#334155');

            // 蒸気 & 給水配管 (HRSG <-> ST <-> 復水器)
            drawPipe([[245, 118], [245, 58], [695, 58], [695, 126]], '#ec4899', 4.5, 1.3, '#ffffff');
            drawTag(490, 58, `蒸気 ${state.stTempC}℃ / ${state.steamP}MPa`, '#fce7f3', '#db2777', '#9d174d');
            drawPipe([[648, 250], [130, 250], [130, 220]], '#0284c7', 4, 1.0, '#bae6fd');

            // 海水冷却水ループ
            drawPipe([[120, 286], [648, 286]], '#0ea5e9', 3.5, 1.0, '#ffffff');
            drawPipe([[648, 304], [120, 304]], '#38bdf8', 3.5, 1.0, '#ffffff');

            drawTag(355, 222, `GT出力 ${m.wGT.toFixed(0)}MW`, '#ffedd5', '#ea580c', '#9a3412');
            drawTag(695, 294, `ST出力 ${m.wST.toFixed(0)}MW`, '#fce7f3', '#db2777', '#9d174d');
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

        // 水蒸気 飽和ドーム（参考曲線）
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.35)';
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let k = 0; k <= 40; k++) {
            const s = 0.08 + (k / 40) * 0.56;
            const domeT = 374 * Math.sin((k / 40) * Math.PI);
            const x = mapX(s), y = mapY(domeT);
            k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        const drawLoop = (pts, color, isPrimary) => {
            ctx.save();
            if (isPrimary) {
                ctx.fillStyle = color + '26';
                ctx.beginPath();
                pts.forEach((p, i) => (i === 0 ? ctx.moveTo(mapX(p[0]), mapY(p[1])) : ctx.lineTo(mapX(p[0]), mapY(p[1]))));
                ctx.closePath();
                ctx.fill();
            }
            ctx.strokeStyle = color;
            ctx.lineWidth = isPrimary ? 2.6 : 1.4;
            if (!isPrimary) ctx.setLineDash([4, 3]);
            ctx.beginPath();
            pts.forEach((p, i) => (i === 0 ? ctx.moveTo(mapX(p[0]), mapY(p[1])) : ctx.lineTo(mapX(p[0]), mapY(p[1]))));
            ctx.closePath();
            ctx.stroke();
            ctx.restore();
        };

        const T0 = state.seaTempC;
        const mB = calcCycleMetrics('brayton');
        const mC = calcCycleMetrics('combined');

        const loops = {
            carnot: [[0.22, T0], [0.22, state.gtTitC], [0.76, state.gtTitC], [0.76, T0]],
            brayton: [[0.38, T0], [0.42, mB.tCompOutC], [0.78, state.gtTitC], [0.84, mB.tExhaustC]],
            rankine: [[0.14, T0], [0.16, 330], [0.44, 330], [0.56, state.stTempC], [0.60, T0]],
            reheat_regen: [[0.18, T0 + 110], [0.22, 345], [0.43, 345], [0.52, state.stTempC], [0.56, 360], [0.66, state.stTempC], [0.69, T0]],
            combined: [[0.38, T0], [0.42, mC.tCompOutC], [0.78, state.gtTitC], [0.84, mC.tExhaustC], [0.60, state.stTempC], [0.56, T0]]
        };

        if (state.compareOverlay) {
            CYCLES.forEach(c => {
                if (c.id !== state.activeCycle) {
                    drawLoop(loops[c.id], c.color, false);
                }
            });
        }
        const activeMeta = CYCLES.find(c => c.id === state.activeCycle);
        drawLoop(loops[state.activeCycle], activeMeta.color, true);

        ctx.fillStyle = '#4a5748';
        ctx.font = '11px "Noto Sans JP", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('比エントロピー s (相対値)', padL + pw / 2, H - 8);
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
            if (m) m.style.display = 'flex';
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
