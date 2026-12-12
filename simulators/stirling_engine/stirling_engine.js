/**
 * 低温度差スターリングエンジン（動く膜式）動特性シミュレータ
 * 基礎理論: 塚原・平田・土屋 (2008)「排熱回収形スターリングエンジンの動特性シミュレーション」
 * - 運動方程式: I dω/dt = Torq_s - Torq_L
 * - 4室等温＋再生器温度効率モデル: M = p * sum(V_i / (R * T_i))
 * - 図示トルク・図示効率・機械効率・負荷トルク
 */
(function () {
    const GAS_PROPS = {
        air: { name: '空気 (Air)', R: 287.0, muFactor: 1.0, heatFactor: 1.0 },
        helium: { name: 'ヘリウム (He)', R: 2077.0, muFactor: 0.45, heatFactor: 1.35 }
    };

    const state = {
        running: true,
        ThC: 90,        // 高温側（下板）℃
        TcC: 20,        // 低温側（上板）℃
        regenEff: 0.65, // 再生器温度効率 E
        gasType: 'air',
        flywheelScale: 1.0, // 慣性モーメント倍率
        loadRatio: 0.15,    // 発電/外部負荷率

        // 動的状態量
        theta: 0.4,     // クランク角 (rad)
        omega: 8.5,     // 角速度 (rad/s)
        rpm: 81.2,      // 回転数 (rpm)
        time: 0,        // 経過時間 (s)
        pMean: 101325,  // 平均圧力 (Pa)
        pNow: 101325,   // 現在圧力 (Pa)
        vNow: 1.0,      // 現在総容積 (正規化)
        torqI: 0,       // 図示トルク (N·m)
        powerI: 0,      // 図示出力 (W)
        etaM: 0.82,     // 機械効率

        // 履歴データ
        pvHistory: [],
        timeHistory: [],
        particles: []
    };

    // 幾何定数（添付図の低温度差・動く膜式エンジン想定）
    const GEOM = {
        Vd: 9.5e-5,     // ディスプレーサ（動く膜）行程容積 (m^3)
        Vp: 1.8e-5,     // パワーピストン（ダイヤフラム）行程容積 (m^3)
        Vh: 1.2e-5,     // 高温隙間容積
        Vr: 2.0e-5,     // 再生器流路容積
        VcDead: 1.2e-5, // 低温隙間容積
        rp: 0.012,      // パワーピストンクランク半径 (m)
        Ap: 7.0e-4,     // パワーピストン有効断面積 (m^2)
        p0: 101325      // 大気圧 (Pa)
    };

    function initParticles() {
        state.particles = [];
        for (let i = 0; i < 48; i++) {
            state.particles.push({
                u: Math.random(),          // -1..1 (横位置)
                side: Math.random() > 0.5 ? 1 : -1,
                phaseOffset: Math.random() * Math.PI * 2
            });
        }
    }

    // 4室モデルによる現在角度での圧力 p(θ) 計算 (式 9〜12, 18)
    function computeThermoAtAngle(theta) {
        const Th = state.ThC + 273.15;
        const Tc = state.TcC + 273.15;
        // 再生器有効温度 (式18 ベース)
        const Tr = Tc + state.regenEff * (Th - Tc) * 0.5 + (Th - Tc) * 0.25;

        // 位相差90度: 動く膜(θ)が上にあると下側高温室Veが増加
        const sD = (1 - Math.cos(theta)) * 0.5;        // 0..1 (膜の上昇量)
        const sP = (1 - Math.cos(theta - Math.PI / 2)) * 0.5; // 0..1 (パワーピストン変位)

        const Ve = GEOM.Vh + GEOM.Vd * sD;
        const Vc = GEOM.VcDead + GEOM.Vd * (1 - sD) + GEOM.Vp * sP;
        const Vr = GEOM.Vr;
        const Vtotal = Ve + Vc + Vr;

        // 基準状態（θ=0付近、中間状態）での総質量 M を基準に圧力比を求める
        const sumInvT = (Ve / Th) + (Vr / Tr) + (Vc / Tc);
        const Vmid = GEOM.Vh + GEOM.Vr + GEOM.VcDead + GEOM.Vd + 0.5 * GEOM.Vp;
        const Tmid = (Th + Tc) * 0.5;
        const refInvT = Vmid / Tmid;

        const gas = GAS_PROPS[state.gasType];
        // 作動ガスと再生器効率に応じた熱応答係数
        const p = GEOM.p0 * (refInvT / sumInvT);
        // 簡略化防止のため、温度差による実効圧力振幅を明示的に反映
        const pGauge = (p - GEOM.p0) * (0.75 + 0.35 * state.regenEff) * gas.heatFactor;
        const pActual = GEOM.p0 + pGauge;

        // 図示トルク Torq_p (式19): (p - p0) * Ap * rp * sin(θ - π/2)
        const torqP = pGauge * GEOM.Ap * GEOM.rp * Math.sin(theta - Math.PI / 2);

        return { pActual, pGauge, Vtotal, Ve, Vc, sD, sP, torqP };
    }

    function stepSimulation(dt) {
        if (!state.running) return;

        const subSteps = 8;
        const h = Math.min(dt, 0.04) / subSteps;
        const gas = GAS_PROPS[state.gasType];
        const I = 0.00055 * state.flywheelScale; // 回転慣性モーメント (kg·m^2)

        for (let i = 0; i < subSteps; i++) {
            const th = computeThermoAtAngle(state.theta);
            const n = (state.omega * 60) / (2 * Math.PI);

            // 式(23) 図示効率 (流動損失: 回転数上昇と粘性で低下)
            const nRatio = Math.max(0, n / 350);
            const etaI = Math.max(0.15, 0.88 - 0.16 * gas.muFactor * nRatio * nRatio);

            // 式(24) 機械効率 (回転数上昇で低下)
            const nNorm = Math.min(2.2, n / 250);
            const etaM = Math.max(0.25, -0.18 * nNorm * nNorm + 0.25 * nNorm + 0.78);

            // 図示トルク・機械摩擦トルク・負荷トルク (式 1, 2, 5, 21, 22)
            const torqI = th.torqP * etaI;
            const torqFric = 0.00022 * Math.sign(state.omega) + 0.000018 * state.omega * (1.2 - etaM);
            const torqLoad = state.loadRatio * 0.00018 * state.omega;

            const dOmega = (torqI - torqFric - torqLoad) / I;
            state.omega = Math.max(0, state.omega + dOmega * h);

            // 低回転時の静止摩擦カット
            if (state.omega < 0.08 && Math.abs(torqI) < 0.00025) {
                state.omega = 0;
            }

            state.theta = (state.theta + state.omega * h) % (Math.PI * 2);
            state.time += h;
            state.pNow = th.pActual;
            state.vNow = th.Vtotal;
            state.torqI = torqI;
            state.etaM = etaM;
        }

        state.rpm = (state.omega * 60) / (2 * Math.PI);
        state.powerI = Math.max(0, state.torqI * state.omega);

        // P-V履歴（1〜2サイクル分を保持）
        state.pvHistory.push({ v: state.vNow * 1e6, p: (state.pNow - GEOM.p0) / 1000 });
        if (state.pvHistory.length > 140) state.pvHistory.shift();

        // 時系列履歴（約0.1秒間隔で記録）
        if (state.timeHistory.length === 0 || state.time - state.timeHistory[state.timeHistory.length - 1].t >= 0.08) {
            state.timeHistory.push({
                t: state.time,
                rpm: state.rpm,
                power: state.powerI * 1000 // mW
            });
            if (state.timeHistory.length > 120) state.timeHistory.shift();
        }
    }

    // ─── 断面機構描画（添付図: 赤いフライホイール + コネクタ + 動く膜） ───
    function drawEngineCanvas() {
        const canvas = document.getElementById('engine-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const W = canvas.width;
        const H = canvas.height;

        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = '#f7faf4';
        ctx.fillRect(0, 0, W, H);

        // 薄いCAD風方眼グリッド（添付図のイメージ）
        ctx.strokeStyle = 'rgba(90, 159, 77, 0.11)';
        ctx.lineWidth = 1;
        for (let gx = 0; gx < W; gx += 28) {
            ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke();
        }
        for (let gy = 0; gy < H; gy += 28) {
            ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
        }

        const th = computeThermoAtAngle(state.theta);
        const cx = W * 0.5;

        // ─── 1. 上部・大きな赤いフライホイール ───
        const fwX = cx;
        const fwY = 148;
        const fwR = 104 + (state.flywheelScale - 1.0) * 14;

        // 支柱フレーム（黒いAフレーム）
        ctx.fillStyle = '#282d27';
        ctx.beginPath();
        ctx.moveTo(cx - 56, 305);
        ctx.lineTo(cx - 16, fwY - 10);
        ctx.lineTo(cx + 16, fwY - 10);
        ctx.lineTo(cx + 56, 305);
        ctx.closePath();
        ctx.fill();

        // 赤いフライホイール本体
        const fwGrad = ctx.createRadialGradient(fwX - 24, fwY - 24, 15, fwX, fwY, fwR);
        fwGrad.addColorStop(0, '#c84b4b');
        fwGrad.addColorStop(0.7, '#a53131');
        fwGrad.addColorStop(1, '#7a1f1f');
        ctx.fillStyle = fwGrad;
        ctx.beginPath();
        ctx.arc(fwX, fwY, fwR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#5c1515';
        ctx.lineWidth = 3;
        ctx.stroke();

        // 回転が分かるスリット/バランスマーク
        ctx.save();
        ctx.translate(fwX, fwY);
        ctx.rotate(state.theta);
        ctx.strokeStyle = 'rgba(255, 253, 246, 0.35)';
        ctx.lineWidth = 2;
        for (let k = 0; k < 4; k++) {
            const a = (k * Math.PI) / 2;
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * 26, Math.sin(a) * 26);
            ctx.lineTo(Math.cos(a) * (fwR - 14), Math.sin(a) * (fwR - 14));
            ctx.stroke();
        }
        ctx.restore();

        // 軸受けボス（中央黒円）
        ctx.fillStyle = '#1e2420';
        ctx.beginPath();
        ctx.arc(fwX, fwY, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.stroke();

        // クランクピン位置
        const crankR = 24;
        const pinX = fwX + Math.cos(state.theta - Math.PI / 2) * crankR;
        const pinY = fwY + Math.sin(state.theta - Math.PI / 2) * crankR;

        // ─── 2. 下部・偏平円盤シリンダー（断面カットビュー） ───
        const cylW = 360;
        const cylX = cx - cylW / 2;
        const cylTop = 304;
        const cylBot = 398;
        const wallW = 28;

        // 低温側トッププレート (上板)
        const coldRatio = Math.max(0, Math.min(1, (35 - state.TcC) / 35));
        ctx.fillStyle = `rgb(${Math.round(50 - 20 * coldRatio)}, ${Math.round(65 + 45 * coldRatio)}, ${Math.round(85 + 95 * coldRatio)})`;
        ctx.fillRect(cylX - 10, cylTop - 12, cylW + 20, 14);
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cylX - 10, cylTop - 12, cylW + 20, 14);

        // 高温側ボトムプレート (下板 - 温度に応じた赤〜オレンジ)
        const hotRatio = Math.max(0, Math.min(1, (state.ThC - 25) / 125));
        ctx.fillStyle = `rgb(${Math.round(140 + 100 * hotRatio)}, ${Math.round(90 - 30 * hotRatio)}, ${Math.round(80 - 40 * hotRatio)})`;
        ctx.fillRect(cylX - 10, cylBot, cylW + 20, 14);
        ctx.strokeStyle = '#1e293b';
        ctx.strokeRect(cylX - 10, cylBot, cylW + 20, 14);

        // チャンバー内部背景（上＝冷、下＝熱のグラデーション）
        const chGrad = ctx.createLinearGradient(0, cylTop + 2, 0, cylBot);
        chGrad.addColorStop(0, '#e0f2fe');
        chGrad.addColorStop(0.5, '#f8fafc');
        chGrad.addColorStop(1, '#fee2e2');
        ctx.fillStyle = chGrad;
        ctx.fillRect(cylX + wallW, cylTop + 2, cylW - wallW * 2, cylBot - cylTop - 2);

        // 左右ピンク断面ハウジング壁（添付図のハッチング風）
        [cylX, cylX + cylW - wallW].forEach(wx => {
            ctx.fillStyle = '#f4a9c4';
            ctx.fillRect(wx, cylTop + 2, wallW, cylBot - cylTop - 2);
            ctx.strokeStyle = '#831843';
            ctx.lineWidth = 1.4;
            ctx.strokeRect(wx, cylTop + 2, wallW, cylBot - cylTop - 2);

            // 斜め断面ハッチング線
            ctx.strokeStyle = 'rgba(131, 24, 67, 0.35)';
            ctx.lineWidth = 1;
            for (let hy = cylTop + 10; hy < cylBot; hy += 12) {
                ctx.beginPath();
                ctx.moveTo(wx + 2, hy);
                ctx.lineTo(wx + wallW - 2, hy - 8);
                ctx.stroke();
            }

            // 締結ボルト
            ctx.fillStyle = '#94a3b8';
            ctx.fillRect(wx + wallW / 2 - 3, cylTop - 24, 6, cylBot - cylTop + 44);
            ctx.strokeStyle = '#334155';
            ctx.strokeRect(wx + wallW / 2 - 3, cylTop - 24, 6, cylBot - cylTop + 44);
        });

        // ─── 3. 作動ガス粒子の往復流れ ───
        const flowVel = Math.sin(state.theta) * (state.omega > 0.2 ? 1 : 0);
        state.particles.forEach(pt => {
            const px = cx + (pt.u - 0.5) * (cylW - wallW * 2 - 40);
            const membraneMidY = (cylTop + cylBot) / 2 + (th.sD - 0.5) * 34;
            const py = pt.side > 0
                ? cylTop + 12 + Math.abs(Math.sin(pt.phaseOffset + state.time * 2)) * Math.max(8, membraneMidY - cylTop - 18)
                : membraneMidY + 12 + Math.abs(Math.cos(pt.phaseOffset + state.time * 2)) * Math.max(8, cylBot - membraneMidY - 18);

            ctx.fillStyle = pt.side > 0 ? 'rgba(2, 132, 199, 0.7)' : 'rgba(220, 38, 38, 0.72)';
            ctx.beginPath();
            ctx.arc(px + flowVel * 6, py, 3, 0, Math.PI * 2);
            ctx.fill();
        });

        // ─── 4. 動く膜（ディスプレーサ・ダイヤフラム） ───
        const dispY = (cylTop + cylBot) / 2 + (0.5 - th.sD) * 36;
        const memW = cylW - wallW * 2 - 22;
        const memX = cx - memW / 2;

        // 膜本体（添付図のオリーブ/ベージュ断面）
        ctx.fillStyle = '#c5c799';
        ctx.strokeStyle = '#3f4222';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(memX, dispY - 7, memW, 14, 4);
        ctx.fill();
        ctx.stroke();

        // 「動く膜」強調ハイライト＆ラベル
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(memX - 5, dispY - 12, memW + 10, 24);
        ctx.setLineDash([]);

        ctx.fillStyle = '#fffdf6';
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(cx + 88, dispY - 11, 68, 22, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#b91c1c';
        ctx.font = 'bold 11px "Noto Sans JP", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('動く膜', cx + 122, dispY + 4);

        // ─── 5. 中央パワーピストン・黄色ガイド・コネクティングロッド ───
        const pistonY = cylTop - 18 - (th.sP - 0.5) * 24;

        // 黄色ブッシュ/カラー（添付図再現）
        ctx.fillStyle = '#eab308';
        ctx.strokeStyle = '#713f12';
        ctx.lineWidth = 1.4;
        ctx.fillRect(cx - 26, cylTop - 30, 52, 18);
        ctx.strokeRect(cx - 26, cylTop - 30, 52, 18);

        // パワーピストン本体
        ctx.fillStyle = '#e5a97c';
        ctx.strokeStyle = '#7c2d12';
        ctx.fillRect(cx - 11, pistonY - 10, 22, 24);
        ctx.strokeRect(cx - 11, pistonY - 10, 22, 24);

        // コネクティングロッド（シアン色の金属ロッド）
        ctx.strokeStyle = '#0ea5e9';
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx, pistonY - 6);
        ctx.lineTo(pinX, pinY);
        ctx.stroke();

        ctx.strokeStyle = '#0369a1';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx, pistonY - 6);
        ctx.lineTo(pinX, pinY);
        ctx.stroke();

        // クランクピン
        ctx.fillStyle = '#fffdf6';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pinX, pinY, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // ─── 6. 温度ラベル（熱い / 冷たい） ───
        ctx.font = 'bold 11px "Noto Sans JP", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillStyle = '#0369a1';
        ctx.fillText(`❄️ 低温板 (上): ${state.TcC} ℃`, 18, cylTop - 16);

        ctx.fillStyle = '#dc2626';
        ctx.fillText(`🔥 高温板 (下): ${state.ThC} ℃`, 18, cylBot + 30);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#4a5748';
        ctx.fillText(`クランク角 θ = ${Math.round((state.theta * 180) / Math.PI)}°`, W - 16, 24);
    }

    // ─── P-V線図 描画 ───
    function drawPVChart() {
        const canvas = document.getElementById('pv-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const W = canvas.width;
        const H = canvas.height;

        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, W, H);

        const padL = 52, padR = 16, padT = 20, padB = 34;
        const pw = W - padL - padR;
        const ph = H - padT - padB;

        // グリッド
        ctx.strokeStyle = 'rgba(26, 33, 24, 0.08)';
        ctx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
            const y = padT + (ph * i) / 4;
            ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
        }
        for (let i = 0; i <= 4; i++) {
            const x = padL + (pw * i) / 4;
            ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + ph); ctx.stroke();
        }

        // 理論P-Vループを現在の温度条件から計算して表示
        const loopPts = [];
        for (let k = 0; k <= 72; k++) {
            const a = (k / 72) * Math.PI * 2;
            const th = computeThermoAtAngle(a);
            loopPts.push({ v: th.Vtotal * 1e6, p: th.pGauge / 1000 });
        }

        const vMin = Math.min(...loopPts.map(pt => pt.v)) * 0.96;
        const vMax = Math.max(...loopPts.map(pt => pt.v)) * 1.04;
        let pMin = Math.min(...loopPts.map(pt => pt.p), -2);
        let pMax = Math.max(...loopPts.map(pt => pt.p), 2);
        const pMargin = Math.max(1, (pMax - pMin) * 0.15);
        pMin -= pMargin;
        pMax += pMargin;

        const mapX = v => padL + ((v - vMin) / (vMax - vMin || 1)) * pw;
        const mapY = p => padT + ph - ((p - pMin) / (pMax - pMin || 1)) * ph;

        // 塗りつぶし（図示仕事）
        ctx.fillStyle = 'rgba(90, 159, 77, 0.16)';
        ctx.beginPath();
        loopPts.forEach((pt, i) => {
            const x = mapX(pt.v);
            const y = mapY(pt.p);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#3a833d';
        ctx.lineWidth = 2.2;
        ctx.stroke();

        // 現在動作点ドット
        const curX = mapX(state.vNow * 1e6);
        const curY = mapY((state.pNow - GEOM.p0) / 1000);
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(curX, curY, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // 軸ラベル
        ctx.fillStyle = '#4a5748';
        ctx.font = '11px "Noto Sans JP", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('総容積 V (cm³)', padL + pw / 2, H - 8);

        ctx.save();
        ctx.translate(14, padT + ph / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText('ゲージ圧 Δp (kPa)', 0, 0);
        ctx.restore();

        ctx.textAlign = 'right';
        ctx.font = '10px monospace';
        ctx.fillText(`${pMax.toFixed(1)}`, padL - 5, padT + 6);
        ctx.fillText(`${pMin.toFixed(1)}`, padL - 5, padT + ph);
    }

    // ─── 動特性時系列グラフ 描画 ───
    function drawTimeChart() {
        const canvas = document.getElementById('time-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const W = canvas.width;
        const H = canvas.height;

        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, W, H);

        const padL = 48, padR = 16, padT = 22, padB = 30;
        const pw = W - padL - padR;
        const ph = H - padT - padB;

        ctx.strokeStyle = 'rgba(26, 33, 24, 0.08)';
        ctx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
            const y = padT + (ph * i) / 4;
            ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
        }

        const hist = state.timeHistory;
        const maxRpm = Math.max(150, ...hist.map(h => h.rpm * 1.15));

        if (hist.length >= 2) {
            ctx.strokeStyle = '#0284c7';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            hist.forEach((h, i) => {
                const x = padL + (i / (hist.length - 1)) * pw;
                const y = padT + ph - (h.rpm / maxRpm) * ph;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            });
            ctx.stroke();
        }

        ctx.fillStyle = '#4a5748';
        ctx.font = '11px "Noto Sans JP", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('経過時間 (動特性応答)', padL + pw / 2, H - 7);

        ctx.textAlign = 'right';
        ctx.font = '10px monospace';
        ctx.fillStyle = '#0284c7';
        ctx.fillText(`${Math.round(maxRpm)} rpm`, padL - 4, padT + 6);
        ctx.fillText('0', padL - 4, padT + ph);
    }

    function updateKPIs() {
        const dtVal = state.ThC - state.TcC;
        const setTxt = (id, v) => {
            const el = document.getElementById(id);
            if (el) el.textContent = v;
        };
        setTxt('kpi-rpm', `${Math.round(state.rpm)} rpm`);
        setTxt('kpi-dt', `${dtVal} K`);
        setTxt('kpi-pressure', `${(state.pNow / 1000).toFixed(2)} kPa`);
        setTxt('kpi-power', `${(state.powerI * 1000).toFixed(1)} mW`);
        setTxt('kpi-etam', `${(state.etaM * 100).toFixed(1)} %`);
        setTxt('val-dt-banner', `ΔT = ${dtVal} K (${dtVal >= 35 ? '自力運転域' : (dtVal >= 18 ? '始動アシスト推奨' : '温度差不足')})`);
    }

    let lastTs = 0;
    function loop(ts) {
        if (!lastTs) lastTs = ts;
        const dt = (ts - lastTs) / 1000;
        lastTs = ts;

        stepSimulation(dt);
        drawEngineCanvas();
        drawPVChart();
        drawTimeChart();
        updateKPIs();

        requestAnimationFrame(loop);
    }

    // 公開操作
    window.StirlingApp = {
        toggleRun() {
            state.running = !state.running;
            const btn = document.getElementById('btn-toggle-run');
            if (btn) btn.textContent = state.running ? '⏸ 一時停止' : '▶ 運転再開';
        },
        kickStart() {
            state.omega = Math.max(state.omega + 6.5, 9.0);
            if (!state.running) {
                state.running = true;
                const btn = document.getElementById('btn-toggle-run');
                if (btn) btn.textContent = '⏸ 一時停止';
            }
        },
        reset() {
            state.theta = 0.4;
            state.omega = 8.5;
            state.time = 0;
            state.pvHistory = [];
            state.timeHistory = [];
        },
        setGas(type, el) {
            state.gasType = type;
            document.querySelectorAll('.gas-btn').forEach(b => b.classList.remove('is-active'));
            if (el) el.classList.add('is-active');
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
        initParticles();

        const bindSlider = (id, labelId, suffix, setter) => {
            const el = document.getElementById(id);
            const lbl = document.getElementById(labelId);
            if (!el) return;
            el.addEventListener('input', () => {
                const v = parseFloat(el.value);
                setter(v);
                if (lbl) lbl.textContent = `${v}${suffix}`;
            });
        };

        bindSlider('sl-th', 'lbl-th', ' ℃', v => { state.ThC = v; });
        bindSlider('sl-tc', 'lbl-tc', ' ℃', v => { state.TcC = v; });
        bindSlider('sl-regen', 'lbl-regen', ' %', v => { state.regenEff = v / 100; });
        bindSlider('sl-flywheel', 'lbl-flywheel', ' x', v => { state.flywheelScale = v; });
        bindSlider('sl-load', 'lbl-load', ' %', v => { state.loadRatio = v / 100; });

        requestAnimationFrame(loop);
    });
})();
