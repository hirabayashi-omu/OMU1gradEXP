(() => {
  'use strict';

  const furnaceCanvas = document.getElementById('furnaceCanvas');
  const fCtx = furnaceCanvas.getContext('2d');
  const grCanvas = document.getElementById('grCanvas');
  const gCtx = grCanvas.getContext('2d');

  const btnPlayPause = document.getElementById('btnPlayPause');
  const btnReset = document.getElementById('btnReset');
  const btnTheory = document.getElementById('btnTheory');
  const btnCloseTheory = document.getElementById('btnCloseTheory');
  const theoryModal = document.getElementById('theoryModal');

  const progressSlider = document.getElementById('progressSlider');
  const progressVal = document.getElementById('progressVal');
  const sliderG = document.getElementById('sliderG');
  const sliderR = document.getElementById('sliderR');
  const sliderDT = document.getElementById('sliderDT');
  const valG = document.getElementById('valG');
  const valR = document.getElementById('valR');
  const valDT = document.getElementById('valDT');

  const statusBadge = document.getElementById('statusBadge');
  const grRatioBadge = document.getElementById('grRatioBadge');
  const kpiGrains = document.getElementById('kpiGrains');
  const kpiBoundary = document.getElementById('kpiBoundary');
  const kpiCoolRate = document.getElementById('kpiCoolRate');
  const kpiSpacing = document.getElementById('kpiSpacing');
  const kpiCreep = document.getElementById('kpiCreep');
  const kpiTit = document.getElementById('kpiTit');
  const stageDetailTitle = document.getElementById('stageDetailTitle');
  const stageDesc = document.getElementById('stageDesc');

  const STAGE_INFO = {
    all: {
      title: '全体プロセス（ブリッジマン法による一方向凝固）',
      desc: '真空加熱炉内で溶融した超耐熱合金を、水冷銅チルプレートごとゆっくり下方へ引き下げることで凝固界面を上方へ移動させ、らせん選別器を通してただ1つの結晶だけをブレードへ成長させます。',
      jump: null
    },
    pour: {
      title: 'STEP 1：真空溶解・セラミック鋳型への注湯（~1500℃）',
      desc: '酸化を防ぐため真空炉内でニッケル基超合金を融点（約1380℃）以上に加熱し、セラミック製シェル鋳型へ注湯します。この時点では全体が液体（融液）です。',
      jump: 5
    },
    chill: {
      title: 'STEP 2：チルプレート上の多結晶核生成と競合成長',
      desc: '底部の水冷銅チルプレートに触れた瞬間に、ランダムな結晶方位をもつ多数の結晶核（多結晶）が一斉に発生します。熱流方向と〈001〉方位が一致した結晶ほど速く上へ伸びて生き残ります。',
      jump: 25
    },
    pigtail: {
      title: 'STEP 3：らせん状結晶粒選別器（ピッグテール）による1粒選別',
      desc: '細く曲がりくねったらせん流路を通過する間に、壁面に当たった結晶は成長を止められ、最も有利な位置と方位をもつ「ただ1つの結晶」だけが上部の出口へ抜け出ます。',
      jump: 52
    },
    blade: {
      title: 'STEP 4：単結晶タービンブレードの方向性凝固完了',
      desc: '選別器を抜けた1つの結晶がブレード全体へ広がり、結晶粒界（弱点）が一切ない単結晶ブレードが完成します。引き下げが速すぎると（G/R低下）異結晶が発生して失敗します。',
      jump: 92
    }
  };

  // 結晶粒カラーパレット（視認性の高い暖色・寒色の明瞭な区別）
  const GRAIN_COLORS = [
    '#e76f51', '#2a9d8f', '#e9c46a', '#457b9d', '#f4a261',
    '#8ab17d', '#577590', '#e63946', '#4ea8de', '#9b5de5',
    '#00bbf9', '#f15bb5', '#43aa8b', '#f8961e', '#277da1',
    '#90be6d', '#f3722c', '#4d908e'
  ];

  // 選別を勝ち抜く「単結晶」の色と方位
  const WINNER_COLOR = '#2563eb';

  const state = {
    mode: 'sx',       // 'equiaxed' | 'ds' | 'sx'
    stage: 'all',
    playing: true,
    progress: 0,      // 0..100
    G: 4.5,           // ℃/mm
    R: 3.0,           // mm/min
    dT: 45,           // ℃ (T_L - T_S)
    time: 0
  };

  // --- 臨界 G/R 条件 (CET: Columnar-to-Equiaxed Transition) ---
  function getCritGR() {
    // ΔT_SL が大きいほど組成的過冷が起きやすく、高い G/R が必要
    return 0.45 + (state.dT / 45) * 0.65; // 約 0.67 .. 1.75 ℃·min/mm^2
  }

  function getStrayRisk() {
    const gr = state.G / state.R;
    const crit = getCritGR();
    if (gr >= crit * 1.15) return 'none';
    if (gr >= crit * 0.82) return 'mixed';
    return 'high';
  }

  // --- UI イベント ---
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.mode = btn.dataset.mode;
      if (state.progress > 96) state.progress = 0;
      updateKPIs();
    });
  });

  document.querySelectorAll('.stage-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.stage-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      const st = tab.dataset.stage;
      state.stage = st;
      const info = STAGE_INFO[st];
      stageDetailTitle.textContent = info.title;
      stageDesc.textContent = info.desc;
      if (info.jump !== null) {
        state.progress = info.jump;
        progressSlider.value = state.progress;
        progressVal.textContent = `${Math.round(state.progress)}%`;
      }
    });
  });

  btnPlayPause.addEventListener('click', () => {
    state.playing = !state.playing;
    btnPlayPause.textContent = state.playing ? '⏸ 停止' : '▶ 再生';
  });

  btnReset.addEventListener('click', () => {
    state.progress = 0;
    state.playing = true;
    btnPlayPause.textContent = '⏸ 停止';
    progressSlider.value = 0;
    progressVal.textContent = '0%';
  });

  progressSlider.addEventListener('input', () => {
    state.progress = parseFloat(progressSlider.value);
    progressVal.textContent = `${Math.round(state.progress)}%`;
    state.playing = false;
    btnPlayPause.textContent = '▶ 再生';
  });

  sliderG.addEventListener('input', () => {
    state.G = parseFloat(sliderG.value);
    valG.textContent = `${state.G.toFixed(1)} ℃/mm`;
    updateKPIs();
  });

  sliderR.addEventListener('input', () => {
    state.R = parseFloat(sliderR.value);
    valR.textContent = `${state.R.toFixed(1)} mm/min`;
    updateKPIs();
  });

  sliderDT.addEventListener('input', () => {
    state.dT = parseFloat(sliderDT.value);
    valDT.textContent = `${Math.round(state.dT)} ℃`;
    updateKPIs();
  });

  btnTheory.addEventListener('click', () => theoryModal.classList.add('open'));
  btnCloseTheory.addEventListener('click', () => theoryModal.classList.remove('open'));
  theoryModal.addEventListener('click', (e) => {
    if (e.target === theoryModal) theoryModal.classList.remove('open');
  });

  function updateKPIs() {
    const gr = state.G / state.R;
    const coolRate = state.G * state.R; // ℃/min
    const lambda1 = Math.round(180 * Math.pow(state.G, -0.5) * Math.pow(state.R / 3.0, -0.25));
    const sizeScale = Math.max(0.5, Math.min(2.1, lambda1 / 90));
    const stray = getStrayRisk();

    grRatioBadge.textContent = `G/R = ${gr.toFixed(2)} ℃·min/mm²`;
    kpiCoolRate.textContent = `${coolRate.toFixed(1)} ℃/min`;
    kpiSpacing.textContent = `デンドライト間隔 λ₁：約 ${lambda1} μm`;

    if (state.mode === 'equiaxed') {
      const approxN = Math.max(8, Math.round(36 / (sizeScale * sizeScale)));
      const sizeLabel = sizeScale < 0.78 ? '微細晶' : (sizeScale > 1.35 ? '粗大晶' : '標準粒径');
      statusBadge.textContent = `等軸多結晶（${sizeLabel}）`;
      statusBadge.className = 'badge-pill warn';
      kpiGrains.textContent = `約 ${approxN} 個（${sizeLabel}）`;
      kpiBoundary.textContent = '結晶粒界：全方向に多数存在';
      kpiCreep.textContent = sizeScale < 0.78 ? '0.85×（微細粒で粒界多）' : '1.0×（基準）';
      kpiTit.textContent = '~1150 ℃';
    } else if (state.mode === 'ds') {
      if (stray === 'high') {
        statusBadge.textContent = '⚠️ DS崩れ（等軸晶混入）';
        statusBadge.className = 'badge-pill warn';
        kpiGrains.textContent = '柱状晶＋等軸異結晶';
        kpiCreep.textContent = '約 2.0×';
        kpiTit.textContent = '~1280 ℃';
      } else {
        statusBadge.textContent = '方向性凝固 DS（柱状晶）';
        statusBadge.className = 'badge-pill';
        kpiGrains.textContent = '8〜12 個（柱状）';
        kpiCreep.textContent = '約 3.8×';
        kpiTit.textContent = '~1380 ℃';
      }
      kpiBoundary.textContent = '結晶粒界：縦方向のみ残存';
    } else {
      // SX
      if (stray === 'none') {
        statusBadge.textContent = '✅ 単結晶成長成功（SX）';
        statusBadge.className = 'badge-pill ok';
        kpiGrains.textContent = '1 個（単結晶）';
        kpiBoundary.textContent = '結晶粒界：ゼロ（完全連続）';
        kpiCreep.textContent = '約 8.5×';
        kpiTit.textContent = '~1600 ℃';
      } else if (stray === 'mixed') {
        statusBadge.textContent = '⚠️ 異結晶リスク（G/R不足）';
        statusBadge.className = 'badge-pill';
        kpiGrains.textContent = '1 個＋先端に微細異結晶';
        kpiBoundary.textContent = '結晶粒界：先端部に一部発生';
        kpiCreep.textContent = '約 4.5×';
        kpiTit.textContent = '~1440 ℃';
      } else {
        statusBadge.textContent = '❌ 単結晶失敗（等軸晶化）';
        statusBadge.className = 'badge-pill warn';
        kpiGrains.textContent = '多数（CET発生）';
        kpiBoundary.textContent = '結晶粒界：上部に多数発生';
        kpiCreep.textContent = '約 1.8×';
        kpiTit.textContent = '~1250 ℃';
      }
    }
  }

  // --- 幾何ヘルパー：丸角矩形 ---
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  // --- メインキャンバス描画（炉・温度分布・鋳型・結晶粒成長・拡大組織） ---
  function drawFurnaceScene() {
    const W = furnaceCanvas.width;
    const H = furnaceCanvas.height;
    fCtx.clearRect(0, 0, W, H);

    // 背景
    fCtx.fillStyle = '#faf8f3';
    fCtx.fillRect(0, 0, W, H);

    const p = state.progress / 100; // 0..1
    const stray = getStrayRisk();
    const lambda1 = Math.round(180 * Math.pow(state.G, -0.5) * Math.pow(state.R / 3.0, -0.25));
    const sizeScale = Math.max(0.5, Math.min(2.1, lambda1 / 90));

    // 炉の固定座標
    const furnaceX = 195;
    const furnaceW = 365;
    const furnaceTop = 26;
    const baffleY = 235; // 断熱バッフル位置
    const furnaceBot = 445;

    // 引下げ量（SX/DSでは鋳型とチルプレートが下に移動する）
    const maxPull = 148;
    const pullOffset = (state.mode === 'equiaxed') ? 0 : p * maxPull;

    // 凝固界面のY座標（炉内の温度勾配で決まる固定高さ、ただしequiaxedは全体冷却）
    // p=0 でチルプレート(y_base)より下、p=1 でブレード上端より上を通過
    const moldBotY = 242 + pullOffset;
    const moldTopY = moldBotY - 210; // ブレード上端

    // 液相線 T_L と 固相線 T_S のY位置（バッフル付近にある）
    const mushyThick = Math.max(12, Math.min(46, (state.dT / state.G) * 2.1));
    const ySolidus = baffleY + 26;
    const yLiquidus = ySolidus - mushyThick;

    // =========================================================
    // 1. 左パネル：温度分布曲線 T(y)（炉と水平位置完全一致）
    // =========================================================
    const tPlotX = 24;
    const tPlotW = 146;
    fCtx.fillStyle = '#ffffff';
    roundRect(fCtx, tPlotX - 10, furnaceTop, tPlotW + 18, furnaceBot - furnaceTop, 10);
    fCtx.fill();
    fCtx.strokeStyle = '#e5e0d5';
    fCtx.lineWidth = 1;
    fCtx.stroke();

    fCtx.fillStyle = '#2d3138';
    fCtx.font = 'bold 12px "Zen Maru Gothic", sans-serif';
    fCtx.fillText('炉内温度分布 T(y)', tPlotX, furnaceTop + 18);

    // 温度軸 (300℃ .. 1550℃)
    const tempToX = (temp) => tPlotX + 8 + ((temp - 250) / 1350) * (tPlotW - 18);
    const tL = 1380;
    const tS = 1380 - state.dT;

    // 温度プロファイル計算（上: 1520℃, バッフル付近で急冷, 下: 320℃）
    fCtx.beginPath();
    for (let y = furnaceTop + 28; y <= furnaceBot - 12; y += 3) {
      const k = state.G * 0.013;
      const sig = 1 / (1 + Math.exp((y - (baffleY + 10)) * k));
      const temp = 320 + sig * 1200;
      const x = tempToX(temp);
      if (y === furnaceTop + 28) fCtx.moveTo(x, y);
      else fCtx.lineTo(x, y);
    }
    fCtx.strokeStyle = '#dc2626';
    fCtx.lineWidth = 2.6;
    fCtx.stroke();

    // T_L と T_S の縦線・水平点線（炉側まで延長）
    if (state.mode !== 'equiaxed') {
      const xTL = tempToX(tL);
      const xTS = tempToX(tS);

      // 固液共存帯の帯
      fCtx.fillStyle = 'rgba(245, 158, 11, 0.14)';
      fCtx.fillRect(furnaceX + 10, yLiquidus, furnaceW - 20, ySolidus - yLiquidus);

      fCtx.save();
      fCtx.setLineDash([4, 4]);
      fCtx.strokeStyle = '#d97706';
      fCtx.lineWidth = 1.2;
      fCtx.beginPath();
      fCtx.moveTo(xTL, yLiquidus);
      fCtx.lineTo(furnaceX + furnaceW - 8, yLiquidus);
      fCtx.moveTo(xTS, ySolidus);
      fCtx.lineTo(furnaceX + furnaceW - 8, ySolidus);
      fCtx.stroke();
      fCtx.restore();

      fCtx.fillStyle = '#b45309';
      fCtx.font = 'bold 10px sans-serif';
      fCtx.fillText(`T_L=${tL}℃`, tPlotX + 2, yLiquidus - 4);
      fCtx.fillText(`T_S=${tS}℃`, tPlotX + 2, ySolidus + 11);
    } else {
      const curT = Math.round(1500 - p * 1100);
      fCtx.fillStyle = '#0284c7';
      fCtx.font = 'bold 11px sans-serif';
      fCtx.fillText(`全体一様冷却: ${curT}℃`, tPlotX + 4, baffleY);
    }

    // =========================================================
    // 2. 中央：ブリッジマン真空炉チャンバー
    // =========================================================
    fCtx.fillStyle = '#f3efe6';
    roundRect(fCtx, furnaceX, furnaceTop, furnaceW, furnaceBot - furnaceTop, 12);
    fCtx.fill();
    fCtx.strokeStyle = '#94a3b8';
    fCtx.lineWidth = 2;
    fCtx.stroke();

    // 高温加熱帯（上部）
    const hotGrad = fCtx.createLinearGradient(0, furnaceTop, 0, baffleY);
    hotGrad.addColorStop(0, 'rgba(239, 68, 68, 0.20)');
    hotGrad.addColorStop(1, 'rgba(251, 146, 60, 0.08)');
    fCtx.fillStyle = hotGrad;
    fCtx.fillRect(furnaceX + 4, furnaceTop + 4, furnaceW - 8, baffleY - furnaceTop - 4);

    // 冷却帯（下部）
    const coldGrad = fCtx.createLinearGradient(0, baffleY, 0, furnaceBot);
    coldGrad.addColorStop(0, 'rgba(56, 189, 248, 0.05)');
    coldGrad.addColorStop(1, 'rgba(14, 165, 233, 0.18)');
    fCtx.fillStyle = coldGrad;
    fCtx.fillRect(furnaceX + 4, baffleY, furnaceW - 8, furnaceBot - baffleY - 4);

    // ヒータコイル（左右壁）
    if (state.mode !== 'equiaxed') {
      for (let hy = furnaceTop + 34; hy < baffleY - 18; hy += 22) {
        for (const hx of [furnaceX + 16, furnaceX + furnaceW - 28]) {
          fCtx.fillStyle = '#f97316';
          roundRect(fCtx, hx, hy, 12, 14, 4);
          fCtx.fill();
          fCtx.strokeStyle = '#c2410c';
          fCtx.lineWidth = 1;
          fCtx.stroke();
        }
      }
      // 断熱バッフル板
      fCtx.fillStyle = '#64748b';
      fCtx.fillRect(furnaceX + 4, baffleY - 5, 86, 10);
      fCtx.fillRect(furnaceX + furnaceW - 90, baffleY - 5, 86, 10);
      fCtx.fillStyle = '#334155';
      fCtx.font = 'bold 10px sans-serif';
      fCtx.fillText('断熱バッフル', furnaceX + 14, baffleY - 10);
    }

    // 炉内ラベル
    fCtx.fillStyle = '#9a3412';
    fCtx.font = 'bold 11px sans-serif';
    fCtx.fillText(state.mode === 'equiaxed' ? '通常鋳造炉（一様冷却）' : '高温加熱帯 (~1500℃)', furnaceX + 34, furnaceTop + 18);
    if (state.mode !== 'equiaxed') {
      fCtx.fillStyle = '#0369a1';
      fCtx.fillText('冷却帯（真空引下げ）', furnaceX + 14, furnaceBot - 10);
    }

    // =========================================================
    // 3. 鋳型・ピッグテール・タービンブレードの断面と結晶粒描画
    // =========================================================
    const cx = furnaceX + furnaceW / 2;

    // 鋳型内の座標基準（pullOffset に追従）
    const yChillTop = moldBotY;
    const yStarterTop = yChillTop - 32;
    const yPigtailTop = (state.mode === 'sx') ? yStarterTop - 52 : yStarterTop;
    const yBladeBot = yPigtailTop;
    const yBladeTop = yBladeBot - 116;

    // 水冷銅チルプレート + 引下げロッド (SX / DS)
    if (state.mode !== 'equiaxed') {
      // 引下げシャフト
      fCtx.fillStyle = '#475569';
      fCtx.fillRect(cx - 12, yChillTop + 18, 24, furnaceBot - (yChillTop + 18));
      // 下向き矢印（引下げ速度 R）
      if (state.playing && p < 0.99) {
        const ay = yChillTop + 34 + ((state.time * 28) % 24);
        fCtx.fillStyle = '#0284c7';
        fCtx.beginPath();
        fCtx.moveTo(cx + 22, ay);
        fCtx.lineTo(cx + 30, ay);
        fCtx.lineTo(cx + 26, ay + 9);
        fCtx.closePath();
        fCtx.fill();
        fCtx.font = 'bold 10px sans-serif';
        fCtx.fillText(`R=${state.R.toFixed(1)}`, cx + 34, ay + 7);
      }

      // 銅チルプレート
      fCtx.fillStyle = '#d97706';
      roundRect(fCtx, cx - 64, yChillTop, 128, 18, 4);
      fCtx.fill();
      fCtx.strokeStyle = '#92400e';
      fCtx.lineWidth = 1.5;
      fCtx.stroke();
      fCtx.fillStyle = '#ffffff';
      fCtx.font = 'bold 10px sans-serif';
      fCtx.fillText('水冷銅チルプレート', cx - 44, yChillTop + 13);
    }

    // 鋳型キャビティのパスを作成する関数（外殻＋内部クリッピング共用）
    function traceCavityPath(ctx) {
      ctx.beginPath();
      if (state.mode === 'sx') {
        // スターターブロック (幅46, 高さ32)
        ctx.moveTo(cx - 23, yChillTop);
        ctx.lineTo(cx - 23, yStarterTop);
        // らせん選別器（左へ曲がり→右へ蛇行→中央へ抜ける明確なS字らせん断面）
        ctx.lineTo(cx - 8, yStarterTop);
        ctx.bezierCurveTo(cx - 42, yStarterTop - 12, cx + 34, yStarterTop - 28, cx - 7, yPigtailTop);
        // ブレード基部〜翼部（左に少し反りを持つタービンブレード断面）
        ctx.lineTo(cx - 38, yBladeBot - 16);
        ctx.quadraticCurveTo(cx - 44, yBladeBot - 68, cx - 28, yBladeTop);
        ctx.lineTo(cx + 30, yBladeTop);
        ctx.quadraticCurveTo(cx + 42, yBladeBot - 68, cx + 38, yBladeBot - 16);
        ctx.lineTo(cx + 7, yPigtailTop);
        ctx.bezierCurveTo(cx + 48, yStarterTop - 28, cx - 28, yStarterTop - 12, cx + 8, yStarterTop);
        ctx.lineTo(cx + 23, yStarterTop);
        ctx.lineTo(cx + 23, yChillTop);
      } else if (state.mode === 'ds') {
        // DS: スターター直結ブレード
        ctx.moveTo(cx - 32, yChillTop);
        ctx.lineTo(cx - 32, yStarterTop);
        ctx.lineTo(cx - 40, yBladeBot - 16);
        ctx.quadraticCurveTo(cx - 44, yBladeBot - 68, cx - 28, yBladeTop);
        ctx.lineTo(cx + 30, yBladeTop);
        ctx.quadraticCurveTo(cx + 42, yBladeBot - 68, cx + 38, yBladeBot - 16);
        ctx.lineTo(cx + 32, yStarterTop);
        ctx.lineTo(cx + 32, yChillTop);
      } else {
        // 従来鋳造: ブレードキャビティのみ
        ctx.moveTo(cx - 38, yBladeBot - 10);
        ctx.quadraticCurveTo(cx - 44, yBladeBot - 68, cx - 28, yBladeTop);
        ctx.lineTo(cx + 30, yBladeTop);
        ctx.quadraticCurveTo(cx + 42, yBladeBot - 68, cx + 38, yBladeBot - 10);
      }
      ctx.closePath();
    }

    // セラミックシェル外枠（厚めのクリーム・白枠）
    fCtx.save();
    traceCavityPath(fCtx);
    fCtx.lineWidth = 14;
    fCtx.strokeStyle = '#cbd5e1';
    fCtx.lineJoin = 'round';
    fCtx.stroke();
    fCtx.lineWidth = 10;
    fCtx.strokeStyle = '#f8fafc';
    fCtx.stroke();
    fCtx.restore();

    // キャビティ内部のクリッピング描画（液体＋固体結晶粒）
    fCtx.save();
    traceCavityPath(fCtx);
    fCtx.clip();

    // ベース融液（高温オレンジ〜赤）
    fCtx.fillStyle = '#fb923c';
    fCtx.fillRect(cx - 70, yBladeTop - 10, 140, (yChillTop - yBladeTop) + 20);

    // 凝固面の高さ計算
    // ただしチルプレート上端を起点として、固相線 ySolidus が上へ抜ける進行度合いを計算
    const solidTopY = (state.mode === 'equiaxed')
      ? yBladeTop
      : ySolidus;

    if (state.mode === 'equiaxed') {
      // 従来鋳造：冷却速度 G*R に応じて粒径が変化（急冷→微細多結晶、徐冷→粗大結晶）
      const gStep = Math.max(10, Math.round(18 * sizeScale));
      const grainRadius = Math.max(0, (p - 0.12) / 0.88) * gStep * 0.96;
      if (grainRadius > 0.5) {
        let idx = 0;
        for (let gy = yBladeTop + 6; gy <= yBladeBot - 4; gy += gStep) {
          for (let gx = cx - 40; gx <= cx + 40; gx += gStep) {
            const jx = gx + Math.sin(idx * 12.7) * (gStep * 0.24);
            const jy = gy + Math.cos(idx * 7.3) * (gStep * 0.24);
            fCtx.fillStyle = GRAIN_COLORS[idx % GRAIN_COLORS.length];
            fCtx.beginPath();
            for (let a = 0; a < 6; a++) {
              const ang = (a / 6) * Math.PI * 2 + (idx % 3) * 0.3;
              const r = grainRadius * (0.8 + ((idx + a) % 3) * 0.14);
              const px = jx + Math.cos(ang) * r;
              const py = jy + Math.sin(ang) * r;
              if (a === 0) fCtx.moveTo(px, py);
              else fCtx.lineTo(px, py);
            }
            fCtx.closePath();
            fCtx.fill();
            fCtx.strokeStyle = '#1e293b';
            fCtx.lineWidth = 1.2;
            fCtx.stroke();
            idx++;
          }
        }
      }
    } else {
      // DS / SX：方向性凝固（y >= solidTopY が凝固済み）
      if (solidTopY < yChillTop) {
        // 1. スターターブロック部の多結晶競合成長（冷却速度により初期結晶粒数が変化）
        const numStarterGrains = Math.max(5, Math.min(20, Math.round(11 / sizeScale)));
        const starterW = (state.mode === 'sx') ? 46 : 64;
        const grainW = starterW / numStarterGrains;
        const startLeft = cx - starterW / 2;

        for (let g = 0; g < numStarterGrains; g++) {
          const isWinner = (state.mode === 'sx' && g === 5);
          fCtx.fillStyle = isWinner ? WINNER_COLOR : GRAIN_COLORS[g % GRAIN_COLORS.length];
          const x0 = startLeft + g * grainW;
          const topY = Math.max(yStarterTop, solidTopY);
          if (topY < yChillTop) {
            fCtx.fillRect(x0, topY, grainW + 0.6, yChillTop - topY);
            fCtx.strokeStyle = 'rgba(15,23,42,0.45)';
            fCtx.lineWidth = 0.9;
            fCtx.strokeRect(x0, topY, grainW, yChillTop - topY);
          }
        }

        // 2. SX らせん選別器部（下半分で複数粒が競合し、壁に当たって消滅→上半分は単結晶1色）
        if (state.mode === 'sx' && solidTopY < yStarterTop) {
          const pigH = yStarterTop - yPigtailTop;
          const pigMidY = yStarterTop - pigH * 0.45;

          // 下半分：3粒ほどが入り込み、2粒が途中で消える表現
          const lowerTop = Math.max(pigMidY, solidTopY);
          if (lowerTop < yStarterTop) {
            fCtx.fillStyle = GRAIN_COLORS[3];
            fCtx.fillRect(cx - 50, lowerTop, 46, yStarterTop - lowerTop);
            fCtx.fillStyle = WINNER_COLOR;
            fCtx.fillRect(cx - 4, lowerTop, 18, yStarterTop - lowerTop);
            fCtx.fillStyle = GRAIN_COLORS[7];
            fCtx.fillRect(cx + 14, lowerTop, 40, yStarterTop - lowerTop);
          }

          // 上半分：選別された単一結晶のみが上昇
          if (solidTopY < pigMidY) {
            fCtx.fillStyle = WINNER_COLOR;
            fCtx.fillRect(cx - 55, Math.max(yPigtailTop, solidTopY), 110, pigMidY - Math.max(yPigtailTop, solidTopY));
          }
        }

        // 3. タービンブレード部
        if (solidTopY < yBladeBot) {
          const bTop = Math.max(yBladeTop, solidTopY);
          if (state.mode === 'sx') {
            // 単一色（単結晶）
            fCtx.fillStyle = WINNER_COLOR;
            fCtx.fillRect(cx - 60, bTop, 120, yBladeBot - bTop);

            // <001> 格子配向ライン（冷却速度 G*R に応じたデンドライト一次アーム間隔）
            const latStep = Math.max(5, Math.round(10 * sizeScale));
            fCtx.strokeStyle = 'rgba(255,255,255,0.22)';
            fCtx.lineWidth = 1;
            for (let lx = cx - 42; lx <= cx + 42; lx += latStep) {
              fCtx.beginPath();
              fCtx.moveTo(lx, yBladeBot);
              fCtx.lineTo(lx, bTop);
              fCtx.stroke();
            }

            // G/R 不足時の異結晶 (Stray Grain) 発生（冷却速度に応じて異結晶サイズ変化）
            if (stray !== 'none') {
              const strayStart = (stray === 'high') ? yBladeBot - 40 : yBladeTop + 34;
              if (bTop < strayStart) {
                let sIdx = 0;
                const step = Math.max(10, Math.round(((stray === 'high') ? 16 : 20) * sizeScale));
                const sRad = Math.max(4.5, step * 0.52);
                for (let sy = bTop + 6; sy < strayStart; sy += step) {
                  for (let sx = cx - 32; sx <= cx + 32; sx += step) {
                    if (stray === 'mixed' && sIdx % 2 === 0) { sIdx++; continue; }
                    fCtx.fillStyle = GRAIN_COLORS[(sIdx * 3 + 2) % GRAIN_COLORS.length];
                    fCtx.beginPath();
                    fCtx.arc(sx + (sIdx % 3) * 2.5, sy, sRad, 0, Math.PI * 2);
                    fCtx.fill();
                    fCtx.strokeStyle = '#1e293b';
                    fCtx.lineWidth = 1;
                    fCtx.stroke();
                    sIdx++;
                  }
                }
              }
            }
          } else {
            // DS: 柱状晶（冷却速度により柱状晶の幅が変化）
            const numCols = Math.max(4, Math.min(18, Math.round(9 / sizeScale)));
            const colW = 88 / numCols;
            for (let c = 0; c < numCols; c++) {
              fCtx.fillStyle = GRAIN_COLORS[c % GRAIN_COLORS.length];
              const x0 = cx - 44 + c * colW;
              fCtx.fillRect(x0, bTop, colW + 0.5, yBladeBot - bTop);
              fCtx.strokeStyle = 'rgba(15,23,42,0.55)';
              fCtx.lineWidth = 1.1;
              fCtx.beginPath();
              fCtx.moveTo(x0, yBladeBot);
              fCtx.lineTo(x0, bTop);
              fCtx.stroke();
            }
          }
        }
      }

      // 固液共存帯のデンドライト先端ギザギザ表現
      if (solidTopY > yBladeTop - 8 && solidTopY < yChillTop) {
        fCtx.fillStyle = '#f59e0b';
        fCtx.beginPath();
        fCtx.moveTo(cx - 55, solidTopY + 3);
        for (let dx = -55; dx <= 55; dx += 5) {
          const tipH = 6 + Math.sin(dx * 0.9 + state.time * 4) * 3;
          fCtx.lineTo(cx + dx, solidTopY - tipH);
        }
        fCtx.lineTo(cx + 55, solidTopY + 3);
        fCtx.closePath();
        fCtx.fill();
      }
    }

    fCtx.restore();

    // 鋳型輪郭の細線
    traceCavityPath(fCtx);
    fCtx.strokeStyle = '#64748b';
    fCtx.lineWidth = 1.5;
    fCtx.stroke();

    // らせん選別器の注釈矢印
    if (state.mode === 'sx') {
      fCtx.fillStyle = '#1e40af';
      fCtx.font = 'bold 11px "Zen Maru Gothic", sans-serif';
      fCtx.fillText('らせん結晶粒選別器', cx + 48, (yStarterTop + yPigtailTop) / 2 + 2);
      fCtx.fillText('（1粒だけ通過）', cx + 48, (yStarterTop + yPigtailTop) / 2 + 16);
      fCtx.strokeStyle = '#1e40af';
      fCtx.lineWidth = 1.2;
      fCtx.beginPath();
      fCtx.moveTo(cx + 44, (yStarterTop + yPigtailTop) / 2);
      fCtx.lineTo(cx + 16, (yStarterTop + yPigtailTop) / 2);
      fCtx.stroke();
    }

    // =========================================================
    // 4. 右パネル：ブレード内部・結晶粒界拡大ルーペ
    // =========================================================
    const lx = 690;
    const ly = 165;
    const lr = 96;

    fCtx.fillStyle = '#ffffff';
    roundRect(fCtx, 578, furnaceTop, 224, furnaceBot - furnaceTop, 12);
    fCtx.fill();
    fCtx.strokeStyle = '#e5e0d5';
    fCtx.lineWidth = 1;
    fCtx.stroke();

    fCtx.fillStyle = '#2d3138';
    fCtx.font = 'bold 12px "Zen Maru Gothic", sans-serif';
    fCtx.fillText('ブレード内部 組織拡大図', 612, furnaceTop + 20);

    // ルーペ円
    fCtx.save();
    fCtx.beginPath();
    fCtx.arc(lx, ly, lr, 0, Math.PI * 2);
    fCtx.clip();

    if (state.mode === 'sx' && stray === 'none') {
      fCtx.fillStyle = '#dbeafe';
      fCtx.fillRect(lx - lr, ly - lr, lr * 2, lr * 2);
      // 冷却速度 G*R に応じたデンドライト一次・二次アーム間隔
      const dStep = Math.max(8, Math.round(18 * sizeScale));
      fCtx.strokeStyle = '#2563eb';
      fCtx.lineWidth = Math.max(1.2, 2.0 * Math.sqrt(sizeScale));
      for (let gx = lx - lr; gx <= lx + lr; gx += dStep) {
        fCtx.beginPath();
        fCtx.moveTo(gx, ly - lr);
        fCtx.lineTo(gx, ly + lr);
        fCtx.stroke();
      }
      fCtx.strokeStyle = 'rgba(37, 99, 235, 0.35)';
      fCtx.lineWidth = Math.max(0.8, 1.2 * Math.sqrt(sizeScale));
      for (let gy = ly - lr; gy <= ly + lr; gy += dStep) {
        fCtx.beginPath();
        fCtx.moveTo(lx - lr, gy);
        fCtx.lineTo(lx + lr, gy);
        fCtx.stroke();
      }
    } else if (state.mode === 'ds' && stray !== 'high') {
      const cols = ['#93c5fd', '#6ee7b7', '#fcd34d', '#fca5a5', '#c4b5fd', '#a5b4fc', '#fdba74', '#5eead4'];
      const nCols = Math.max(3, Math.min(11, Math.round(5 / sizeScale)));
      const cw = (lr * 2) / nCols;
      for (let i = 0; i < nCols; i++) {
        fCtx.fillStyle = cols[i % cols.length];
        fCtx.fillRect(lx - lr + i * cw, ly - lr, cw, lr * 2);
        fCtx.strokeStyle = '#1e293b';
        fCtx.lineWidth = 1.8;
        fCtx.beginPath();
        fCtx.moveTo(lx - lr + i * cw, ly - lr);
        fCtx.lineTo(lx - lr + i * cw, ly + lr);
        fCtx.stroke();
      }
    } else {
      // 等軸晶・異結晶あり（冷却速度に応じた粒径変化）
      const mStep = Math.max(24, Math.round(54 * sizeScale));
      const mRad = mStep * 0.72;
      let mIdx = 0;
      for (let oy = -lr; oy <= lr + mStep * 0.5; oy += mStep) {
        for (let ox = -lr; ox <= lr + mStep * 0.5; ox += mStep) {
          const jx = lx + ox + Math.sin(mIdx * 5.3) * (mStep * 0.22);
          const jy = ly + oy + Math.cos(mIdx * 8.1) * (mStep * 0.22);
          fCtx.fillStyle = GRAIN_COLORS[mIdx % GRAIN_COLORS.length];
          fCtx.beginPath();
          for (let a = 0; a < 6; a++) {
            const ang = (a / 6) * Math.PI * 2 + (mIdx % 4) * 0.35;
            const px = jx + Math.cos(ang) * mRad;
            const py = jy + Math.sin(ang) * mRad;
            if (a === 0) fCtx.moveTo(px, py);
            else fCtx.lineTo(px, py);
          }
          fCtx.closePath();
          fCtx.fill();
          fCtx.strokeStyle = '#1e293b';
          fCtx.lineWidth = 1.8;
          fCtx.stroke();
          mIdx++;
        }
      }
    }
    fCtx.restore();

    fCtx.beginPath();
    fCtx.arc(lx, ly, lr, 0, Math.PI * 2);
    fCtx.strokeStyle = '#475569';
    fCtx.lineWidth = 3;
    fCtx.stroke();

    // 拡大図の解説テキスト
    fCtx.fillStyle = '#2d3138';
    fCtx.font = 'bold 12px "Zen Maru Gothic", sans-serif';
    const microTitle = (state.mode === 'sx' && stray === 'none')
      ? '単結晶：結晶粒界 0 本'
      : (state.mode === 'ds' && stray !== 'high')
        ? '方向性凝固：縦粒界のみ'
        : '多結晶・異結晶：粒界多数';
    fCtx.fillText(microTitle, 596, 294);

    fCtx.fillStyle = '#5c6470';
    fCtx.font = '11px "Zen Maru Gothic", sans-serif';
    const lines = (state.mode === 'sx' && stray === 'none')
      ? [
          '・弱い結晶粒界が存在しない',
          '・高温遠心力によるクリープ',
          '  変形・亀裂を劇的に抑制',
          '・ジェットエンジン動翼に採用'
        ]
      : (state.mode === 'ds' && stray !== 'high')
        ? [
            '・遠心力方向には粒界なし',
            '・横方向の粒界は残存し',
            '  熱疲労や酸化の起点に',
            '・単結晶(SX)の中間技術'
          ]
        : [
            '・結晶粒界が全方向に存在',
            '・高温下で粒界すべりが起き',
            '  クリープ破断しやすい',
            '・G/R不足でも異結晶が発生'
          ];
    lines.forEach((txt, i) => {
      fCtx.fillText(txt, 594, 318 + i * 20);
    });
  }

  // --- G-R 凝固組織マップ描画 ---
  function drawGRMap() {
    const W = grCanvas.width;
    const H = grCanvas.height;
    gCtx.clearRect(0, 0, W, H);
    gCtx.fillStyle = '#faf8f3';
    gCtx.fillRect(0, 0, W, H);

    const padL = 52, padR = 20, padT = 20, padB = 42;
    const pw = W - padL - padR;
    const ph = H - padT - padB;

    const rToX = (r) => padL + ((r - 0.5) / 9.5) * pw;
    const gToY = (g) => padT + ph - ((g - 1.0) / 7.0) * ph;
    const crit = getCritGR();

    // 領域塗分け（ピクセル列ごとにG境界を計算）
    for (let px = 0; px <= pw; px += 2) {
      const r = 0.5 + (px / pw) * 9.5;
      const gCritHigh = Math.min(8.0, Math.max(1.0, crit * 1.15 * r));
      const gCritLow = Math.min(8.0, Math.max(1.0, crit * 0.82 * r));
      const x = padL + px;

      // SX安定域（上）
      const yHigh = gToY(gCritHigh);
      const yLow = gToY(gCritLow);
      gCtx.fillStyle = 'rgba(34, 197, 94, 0.18)';
      gCtx.fillRect(x, padT, 2, yHigh - padT);

      // 混晶域（中）
      gCtx.fillStyle = 'rgba(245, 158, 11, 0.20)';
      gCtx.fillRect(x, yHigh, 2, yLow - yHigh);

      // 等軸晶・CET域（下）
      gCtx.fillStyle = 'rgba(239, 68, 68, 0.18)';
      gCtx.fillRect(x, yLow, 2, padT + ph - yLow);
    }

    // 臨界線
    gCtx.beginPath();
    let started = false;
    for (let r = 0.5; r <= 10.0; r += 0.1) {
      const g = crit * r;
      if (g >= 1.0 && g <= 8.0) {
        const x = rToX(r);
        const y = gToY(g);
        if (!started) { gCtx.moveTo(x, y); started = true; }
        else gCtx.lineTo(x, y);
      }
    }
    gCtx.strokeStyle = '#d97706';
    gCtx.lineWidth = 2;
    gCtx.stroke();

    // 軸枠
    gCtx.strokeStyle = '#94a3b8';
    gCtx.lineWidth = 1.2;
    gCtx.strokeRect(padL, padT, pw, ph);

    // 領域ラベル
    gCtx.font = 'bold 11px "Zen Maru Gothic", sans-serif';
    gCtx.fillStyle = '#166534';
    gCtx.fillText('単結晶 / 柱状晶安定域 (SX)', padL + 12, padT + 22);
    gCtx.fillStyle = '#991b1b';
    gCtx.fillText('等軸晶・異結晶域 (CET)', padL + pw - 148, padT + ph - 12);

    // 軸ラベル
    gCtx.fillStyle = '#2d3138';
    gCtx.font = '11px sans-serif';
    gCtx.fillText('引下げ速度 R [mm/min]', padL + pw / 2 - 58, H - 10);
    gCtx.save();
    gCtx.translate(15, padT + ph / 2 + 45);
    gCtx.rotate(-Math.PI / 2);
    gCtx.fillText('温度勾配 G [℃/mm]', 0, 0);
    gCtx.restore();

    // 現在の動作点
    const curX = rToX(state.R);
    const curY = gToY(state.G);
    gCtx.beginPath();
    gCtx.arc(curX, curY, 7, 0, Math.PI * 2);
    gCtx.fillStyle = '#2563eb';
    gCtx.fill();
    gCtx.strokeStyle = '#ffffff';
    gCtx.lineWidth = 2;
    gCtx.stroke();
  }

  // --- アニメーションループ ---
  let lastTs = performance.now();
  function tick(now) {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    state.time += dt;

    if (state.playing) {
      // 引下げ速度 R に応じて進行速度も変化
      const speedFactor = (state.mode === 'equiaxed') ? 10 : (5 + state.R * 1.4);
      state.progress += dt * speedFactor;
      if (state.progress > 100) {
        state.progress = 0;
      }
      progressSlider.value = state.progress;
      progressVal.textContent = `${Math.round(state.progress)}%`;
    }

    drawFurnaceScene();
    drawGRMap();
    requestAnimationFrame(tick);
  }

  updateKPIs();
  requestAnimationFrame(tick);
})();
