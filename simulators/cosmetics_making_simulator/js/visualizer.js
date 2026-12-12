/**
 * Industrial Vacuum Emulsifying & Formulation Visualizer
 * 実機（SUS316L鏡面サニタリー真空乳化機）＆ HLB・ミセル分子構造（O/W型・W/O型）のリアルタイム物理可視化
 */

class FormulationVisualizer {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    this.ctx = this.canvas.getContext('2d');
    this.width = this.canvas.width = 1200;
    this.height = this.canvas.height = 580;
    this.time = 0;

    // ミクロスコープ用油滴パーティクル (全体分散ビュー用)
    this.microDroplets = [];
    for (let i = 0; i < 60; i++) {
      this.microDroplets.push({
        x: (Math.random() - 0.5) * 130,
        y: (Math.random() - 0.5) * 130,
        vx: (Math.random() - 0.5) * 18,
        vy: (Math.random() - 0.5) * 18,
        baseR: 4 + Math.random() * 16,
        phase: Math.random() * Math.PI * 2
      });
    }

    // 真空脱泡用マイクロバブル
    this.bubbles = [];
    for (let i = 0; i < 45; i++) {
      this.bubbles.push({
        x: 420 + (Math.random() - 0.5) * 180,
        y: 320 + Math.random() * 160,
        r: 1.5 + Math.random() * 3.5,
        vy: 1.0 + Math.random() * 3.0,
        alpha: 0.2 + Math.random() * 0.6
      });
    }

    // ホモミキサー剪断ジェット流パーティクル
    this.shearParticles = [];
    for (let i = 0; i < 50; i++) {
      this.shearParticles.push({
        x: 420,
        y: 470,
        angle: Math.random() * Math.PI * 2,
        speed: 2 + Math.random() * 5,
        life: Math.random(),
        maxLife: 0.6 + Math.random() * 0.5
      });
    }
  }

  resize() {
    this.width = this.canvas.width = 1200;
    this.height = this.canvas.height = 580;
  }

  draw(engine) {
    this.time += 0.025;
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const p = engine.getCurrentProduct();

    // 1. クリーンルーム背景
    this.drawCleanroomBackground(ctx, w, h);

    // 2. プロセス5工程ヘッダー
    this.drawStageHeaders(ctx, engine);

    // 3. 左エリア: 水相釜・油相釜 (Pre-mixing Kettles)
    this.drawPreDissolutionKettles(ctx, engine, p);

    // 4. 中央エリア: 大型真空乳化攪拌装置 (Main Vacuum Emulsifier Vessel)
    this.drawMainEmulsifierVessel(ctx, engine, p);

    // 5. 右上エリア: リアルタイム・ミセル分子 ＆ 粒子径スコープ (Micelle & Droplet Scope)
    this.drawMicroscopicScope(ctx, engine, p);

    // 6. 右下エリア: クリーン充填・打栓ライン (Aseptic Bottling Line)
    this.drawAsepticBottlingLine(ctx, engine, p);

    // 7. 最下部: リアルタイム計測計器HUD (Process Dashboard HUD)
    this.drawProcessHUD(ctx, engine, p);
  }

  drawCleanroomBackground(ctx, w, h) {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#f4f8f1');
    bgGrad.addColorStop(0.35, '#f7faf4');
    bgGrad.addColorStop(0.85, '#eef4ea');
    bgGrad.addColorStop(1, '#e8f0e4');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // クリーンルームエポキシ床面
    const floorY = h - 90;
    const floorGrad = ctx.createLinearGradient(0, floorY, 0, h);
    floorGrad.addColorStop(0, '#e2ece0');
    floorGrad.addColorStop(0.08, '#d8e4d3');
    floorGrad.addColorStop(1, '#cbd9c6');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(15, floorY, w - 30, 90);

    ctx.strokeStyle = 'rgba(90, 159, 77, 0.30)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(15, floorY, w - 30, 90);

    ctx.strokeStyle = 'rgba(26, 33, 24, 0.08)';
    ctx.beginPath();
    ctx.moveTo(15, floorY + 30);
    ctx.lineTo(w - 15, floorY + 30);
    ctx.stroke();
  }

  drawStageHeaders(ctx, engine) {
    const stages = [
      { id: 1, title: '① 予備加熱溶解', sub: '水相75℃ / 油相75℃', x: 20, w: 220, st: engine.stages.phase1.status },
      { id: 2, title: '② 真空吸引仕込み', sub: '主釜-0.08MPa吸引', x: 250, w: 225, st: engine.stages.phase2.status },
      { id: 3, title: '③ 高剪断ホモ乳化', sub: '5000rpm微細化＆脱泡', x: 485, w: 235, st: engine.stages.phase3.status },
      { id: 4, title: '④ ジャケット徐冷', sub: 'スクレーパー結晶化', x: 730, w: 225, st: engine.stages.phase4.status },
      { id: 5, title: '⑤ 無菌充填・QC', sub: '品質合格・製剤完成', x: 965, w: 215, st: engine.stages.phase5.status }
    ];

    stages.forEach((st, idx) => {
      ctx.save();
      let bg = '#fffdf6';
      let border = '#d8e4d3';
      let glow = false;

      if (st.st === 'RUNNING') {
        bg = '#5a9f4d';
        border = '#3a833d';
        glow = true;
      } else if (st.st === 'COMPLETED') {
        bg = '#15803d';
        border = '#166534';
      }

      if (glow) {
        ctx.shadowColor = 'rgba(90, 159, 77, 0.4)';
        ctx.shadowBlur = 8;
      }

      ctx.fillStyle = bg;
      ctx.strokeStyle = border;
      ctx.lineWidth = st.st === 'RUNNING' ? 2 : 1;

      ctx.beginPath();
      ctx.roundRect(st.x, 12, st.w, 42, 7);
      ctx.fill();
      ctx.stroke();

      ctx.shadowBlur = 0;
      const isActive = st.st === 'RUNNING' || st.st === 'COMPLETED';
      ctx.fillStyle = isActive ? '#ffffff' : '#1a2118';
      ctx.font = 'bold 12px "Noto Sans JP", sans-serif';
      ctx.fillText(st.title, st.x + 10, 29);

      ctx.fillStyle = isActive ? '#e8f5e4' : '#4a5748';
      ctx.font = '10px "Noto Sans JP", sans-serif';
      ctx.fillText(st.sub, st.x + 10, 44);

      if (idx < stages.length - 1) {
        ctx.fillStyle = '#5a9f4d';
        ctx.beginPath();
        const ax = st.x + st.w + 3;
        ctx.moveTo(ax, 33);
        ctx.lineTo(ax + 5, 30);
        ctx.lineTo(ax + 5, 36);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();
    });
  }

  // 鏡面SUS316Lグラデーションヘルパー
  createStainlessGrad(ctx, x, w, tint = null) {
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    if (tint === 'hot') {
      g.addColorStop(0, '#9a3412');
      g.addColorStop(0.14, '#fb923c');
      g.addColorStop(0.28, '#ffedd5');
      g.addColorStop(0.45, '#c2410c');
      g.addColorStop(0.72, '#fed7aa');
      g.addColorStop(0.88, '#9a3412');
      g.addColorStop(1, '#7c2d12');
    } else if (tint === 'cool') {
      g.addColorStop(0, '#075985');
      g.addColorStop(0.14, '#38bdf8');
      g.addColorStop(0.28, '#e0f2fe');
      g.addColorStop(0.45, '#0284c7');
      g.addColorStop(0.72, '#bae6fd');
      g.addColorStop(0.88, '#0369a1');
      g.addColorStop(1, '#0c4a6e');
    } else {
      // 実機写真のような多段鏡面ステンレス反射
      g.addColorStop(0, '#475569');
      g.addColorStop(0.11, '#cbd5e1');
      g.addColorStop(0.22, '#ffffff');
      g.addColorStop(0.34, '#64748b');
      g.addColorStop(0.48, '#334155');
      g.addColorStop(0.64, '#e2e8f0');
      g.addColorStop(0.78, '#ffffff');
      g.addColorStop(0.9, '#64748b');
      g.addColorStop(1, '#334155');
    }
    return g;
  }

  drawSingleKettleUnit(ctx, opts) {
    const { x, y, w, h, fillRatio, liquidColor, title, tempText, tempColor, heating, waveSign } = opts;
    const cx = x + w / 2;
    const bodyTop = y + 26;
    const bodyH = h - 56;
    const coneBot = bodyTop + bodyH + 22;

    // 1. 小型モーター & シャフトハウジング
    const mW = 18;
    const mH = 14;
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(cx - mW / 2, y - 4, mW, mH);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - mW / 2, y - 4, mW, mH);
    // 冷却フィン
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    for (let fx = cx - mW / 2 + 4; fx < cx + mW / 2 - 2; fx += 4) {
      ctx.beginPath(); ctx.moveTo(fx, y - 3); ctx.lineTo(fx, y + mH - 5); ctx.stroke();
    }
    // 軸スリーブ
    ctx.fillStyle = this.createStainlessGrad(ctx, cx - 6, 12);
    ctx.fillRect(cx - 6, y + 10, 12, 10);

    // 2. 4本脚 (奥2本 + 手前2本)
    const legTop = bodyTop + bodyH - 4;
    const legBot = coneBot + 16;
    [x + 18, x + w - 24].forEach(lx => {
      ctx.fillStyle = '#475569';
      ctx.fillRect(lx, legTop, 6, legBot - legTop - 3);
    });
    [x + 6, x + w - 14].forEach(lx => {
      ctx.fillStyle = this.createStainlessGrad(ctx, lx, 8);
      ctx.fillRect(lx, legTop, 8, legBot - legTop);
      ctx.fillStyle = '#334155';
      ctx.fillRect(lx - 1, legBot - 3, 10, 3);
    });

    // 3. コーンボトム (逆円錐底) + 排出バルブ
    ctx.fillStyle = this.createStainlessGrad(ctx, x, w, heating ? 'hot' : null);
    ctx.beginPath();
    ctx.moveTo(x, bodyTop + bodyH);
    ctx.lineTo(x + w, bodyTop + bodyH);
    ctx.lineTo(cx + 8, coneBot);
    ctx.lineTo(cx - 8, coneBot);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // ボトム排出バルブ
    ctx.fillStyle = '#64748b';
    ctx.fillRect(cx - 4, coneBot, 8, 8);

    // 4. ドーム上蓋
    ctx.fillStyle = this.createStainlessGrad(ctx, x, w);
    ctx.beginPath();
    ctx.ellipse(cx, bodyTop, w / 2, 11, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.stroke();

    // 5. SUS316L 鏡面胴体
    ctx.fillStyle = this.createStainlessGrad(ctx, x, w, heating ? 'hot' : null);
    ctx.fillRect(x, bodyTop, w, bodyH);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x, bodyTop, w, bodyH);

    // フランジ帯
    ctx.fillStyle = this.createStainlessGrad(ctx, x - 3, w + 6);
    ctx.fillRect(x - 3, bodyTop - 2, w + 6, 5);
    ctx.strokeRect(x - 3, bodyTop - 2, w + 6, 5);

    // 6. 縦型サイトグラス (内部液面確認窓)
    const winW = w - 28;
    const winH = bodyH - 14;
    const winX = x + 14;
    const winY = bodyTop + 7;

    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, 6);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(winX + 2, winY + 2, winW - 4, winH - 4, 4);
    ctx.clip();

    const liqH = (winH - 4) * fillRatio;
    const liqY = winY + winH - 2 - liqH;
    ctx.fillStyle = liquidColor;
    ctx.fillRect(winX + 2, liqY, winW - 4, liqH + 4);
    if (heating) {
      const waveOff = (waveSign > 0 ? Math.sin(this.time * 6) : Math.cos(this.time * 6)) * 2;
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(winX + 2, liqY, winW - 4, 2.5 + waveOff * 0.4);
    }
    ctx.restore();

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, 6);
    ctx.stroke();

    // 銘板ラベル (読みやすいライトプレート)
    ctx.fillStyle = 'rgba(255, 253, 246, 0.94)';
    ctx.beginPath();
    ctx.roundRect(x + 6, winY + 5, w - 12, 30, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(90, 159, 77, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#1a2118';
    ctx.font = 'bold 10px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, cx, winY + 18);
    ctx.fillStyle = tempColor;
    ctx.font = 'bold 11px monospace';
    ctx.fillText(tempText, cx, winY + 31);
  }

  drawPreDissolutionKettles(ctx, engine, p) {
    ctx.save();
    const wHeating = engine.stages.phase1.status === 'RUNNING';

    // ─── 水相予備溶解釜 ───
    const wx = 78;
    const wy = 104;
    const ww = 114;
    const wh = 152;
    const wFillRatio = Math.max(0.06, 1.0 - (engine.waterTransferred / 100));

    this.drawSingleKettleUnit(ctx, {
      x: wx, y: wy, w: ww, h: wh,
      fillRatio: wFillRatio,
      liquidColor: 'rgba(14, 165, 233, 0.78)',
      title: '💧 水相予備溶解釜',
      tempText: `${engine.waterKettleTemp.toFixed(1)} ℃`,
      tempColor: '#0369a1',
      heating: wHeating,
      waveSign: 1
    });

    // ─── 油相予備溶解釜 ───
    const ox = 78;
    const oy = 290;
    const ow = 114;
    const oh = 150;
    const oFillRatio = Math.max(0.06, 1.0 - (engine.oilTransferred / 100));

    this.drawSingleKettleUnit(ctx, {
      x: ox, y: oy, w: ow, h: oh,
      fillRatio: oFillRatio,
      liquidColor: 'rgba(245, 158, 11, 0.82)',
      title: '🧴 油相予備溶解釜',
      tempText: `${engine.oilKettleTemp.toFixed(1)} ℃`,
      tempColor: '#b45309',
      heating: wHeating,
      waveSign: -1
    });

    this.drawTransferPipes(ctx, engine, wx + ww, wy + 78, ox + ow, oy + 78);

    ctx.restore();
  }

  drawTransferPipes(ctx, engine, wx, wy, ox, oy) {
    ctx.save();
    const targetX = 330;
    const targetY = 220;

    // 水相配管
    ctx.strokeStyle = engine.stages.phase2.status === 'RUNNING' && engine.waterTransferred < 100 ? '#38bdf8' : 'rgba(148, 163, 184, 0.4)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(wx, wy);
    ctx.lineTo(wx + 50, wy);
    ctx.lineTo(wx + 50, targetY - 20);
    ctx.lineTo(targetX, targetY - 20);
    ctx.stroke();

    // 油相配管
    ctx.strokeStyle = engine.stages.phase2.status === 'RUNNING' && engine.waterTransferred >= 100 && engine.oilTransferred < 100 ? '#f59e0b' : 'rgba(148, 163, 184, 0.4)';
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + 40, oy);
    ctx.lineTo(ox + 40, targetY + 10);
    ctx.lineTo(targetX, targetY + 10);
    ctx.stroke();

    // 移送流動アニメーション
    if (engine.stages.phase2.status === 'RUNNING') {
      const flowOff = (this.time * 80) % 20;
      if (engine.waterTransferred < 100) {
        ctx.fillStyle = '#0ea5e9';
        for (let x = wx; x < targetX; x += 22) {
          ctx.beginPath();
          ctx.arc(x + flowOff, x < wx + 50 ? wy : (targetY - 20), 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (engine.oilTransferred < 100) {
        ctx.fillStyle = '#f59e0b';
        for (let x = ox; x < targetX; x += 22) {
          ctx.beginPath();
          ctx.arc(x + flowOff, x < ox + 40 ? oy : (targetY + 10), 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  drawMainEmulsifierVessel(ctx, engine, p) {
    ctx.save();
    // 実機写真に準拠したSUS316L真空乳化攪拌装置レイアウト
    const vx = 325;
    const vy = 152;
    const vw = 240;
    const vh = 235; // 胴体+コーン基準高さ

    this.drawVesselSupportLegsAndBottomValve(ctx, engine, vx, vy, vw, vh);
    this.drawThermalJacket(ctx, engine, vx, vy, vw, vh);
    this.drawSanitaryBowl(ctx, vx, vy, vw, vh);
    this.drawVesselLiquid(ctx, engine, p, vx, vy, vw, vh);
    this.drawTripleShaftAgitators(ctx, engine, p, vx, vy, vw, vh);

    if (engine.stages.phase3.status === 'RUNNING' || engine.stages.phase4.status === 'RUNNING') {
      this.drawDeaerationBubbles(ctx, engine, vx, vy, vw, vh);
    }

    this.drawVesselTopDome(ctx, engine, vx, vy, vw, vh);
    ctx.restore();
  }

  // 実機写真風の4本ステンレス脚柱 + ボトム排出バルブ配管
  drawVesselSupportLegsAndBottomValve(ctx, engine, vx, vy, vw, vh) {
    const legTop = vy + vh - 58;
    const legBot = vy + vh + 76;
    const cx = vx + vw / 2;

    // 奥側2本 (少し暗め・細め)
    [vx + 48, vx + vw - 60].forEach(px => {
      ctx.fillStyle = '#475569';
      ctx.fillRect(px, legTop, 11, legBot - legTop - 8);
      ctx.fillStyle = '#334155';
      ctx.fillRect(px - 1, legBot - 11, 13, 4);
    });

    // 手前側2本 (鏡面SUS316L・アジャスターフット付き)
    [vx + 12, vx + vw - 26].forEach(px => {
      ctx.fillStyle = this.createStainlessGrad(ctx, px, 14);
      ctx.fillRect(px, legTop, 14, legBot - legTop);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(px, legTop, 14, legBot - legTop);
      // フットプレート
      ctx.fillStyle = '#334155';
      ctx.fillRect(px - 3, legBot - 5, 20, 5);
    });

    // コーン最下部のサニタリー排出バルブ & L字配管
    const coneBottomY = vy + vh + 18;
    ctx.fillStyle = this.createStainlessGrad(ctx, cx - 10, 20);
    ctx.fillRect(cx - 10, coneBottomY - 4, 20, 20);
    ctx.strokeStyle = '#475569';
    ctx.strokeRect(cx - 10, coneBottomY - 4, 20, 20);
    // ヘルールクランプ
    ctx.fillStyle = '#334155';
    ctx.fillRect(cx - 13, coneBottomY + 12, 26, 4);
    // 排出パイプ & ダイヤフラムバルブハンドル
    ctx.fillStyle = this.createStainlessGrad(ctx, cx - 6, 12);
    ctx.fillRect(cx - 6, coneBottomY + 16, 12, 22);
    ctx.fillRect(cx - 6, coneBottomY + 30, 52, 10);
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.roundRect(cx + 16, coneBottomY + 21, 14, 7, 2);
    ctx.fill();
  }

  // 外側ジャケット + コーンボトム外装 + 側面サニタリーノズル
  drawThermalJacket(ctx, engine, vx, vy, vw, vh) {
    const cx = vx + vw / 2;
    const cylTop = vy + 18;
    const cylBot = vy + vh - 42;
    const coneBot = vy + vh + 18;

    let tint = null;
    if (engine.stages.phase1.status === 'RUNNING' || engine.stages.phase2.status === 'RUNNING' || engine.stages.phase3.status === 'RUNNING') {
      tint = 'hot';
    } else if (engine.stages.phase4.status === 'RUNNING') {
      tint = 'cool';
    }

    // 外側鏡面SUS316L胴体 + コーンボトム
    ctx.fillStyle = this.createStainlessGrad(ctx, vx, vw, tint);
    ctx.beginPath();
    ctx.moveTo(vx, cylTop);
    ctx.lineTo(vx + vw, cylTop);
    ctx.lineTo(vx + vw, cylBot);
    ctx.lineTo(cx + 18, coneBot);
    ctx.lineTo(cx - 18, coneBot);
    ctx.lineTo(vx, cylBot);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // 胴体下部の溶接ビード/補強リング
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(vx + 1, cylBot);
    ctx.lineTo(vx + vw - 1, cylBot);
    ctx.stroke();

    // 左右側面のサニタリー配管ノズル・バルブ
    ctx.fillStyle = '#64748b';
    ctx.fillRect(vx - 16, cylTop + 44, 16, 12);
    ctx.fillRect(vx - 20, cylTop + 41, 5, 18);
    ctx.fillRect(vx + vw, cylBot - 36, 18, 11);
    ctx.fillRect(vx + vw + 16, cylBot - 40, 5, 19);
  }

  // 中央カットアウェイ覗き窓 (内部の液体・攪拌翼を鮮明に表示)
  drawSanitaryBowl(ctx, vx, vy, vw, vh) {
    const winX = vx + 22;
    const winY = vy + 36;
    const winW = vw - 44;
    const winH = vh - 58;

    // ウィンドウ金属ベゼル
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.roundRect(winX - 4, winY - 4, winW + 8, winH + 8, [14, 14, 62, 62]);
    ctx.fill();

    // ウィンドウ内部背景
    ctx.fillStyle = '#dce5ec';
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, [10, 10, 58, 58]);
    ctx.fill();
  }

  drawVesselLiquid(ctx, engine, p, vx, vy, vw, vh) {
    const liquidTotal = (engine.waterTransferred + engine.oilTransferred) / 200.0;
    if (liquidTotal <= 0.01) return;

    const winX = vx + 22;
    const winY = vy + 36;
    const winW = vw - 44;
    const winH = vh - 58;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, [10, 10, 58, 58]);
    ctx.clip();

    const maxH = winH - 18;
    const curH = maxH * liquidTotal;
    const curY = (winY + winH) - curH;

    let liqColor = p.liquidColor;
    if (engine.stages.phase2.status === 'RUNNING') {
      liqColor = p.emulsionType === 'W/O' ? 'rgba(254, 240, 138, 0.85)' : 'rgba(217, 249, 157, 0.8)';
    } else if (engine.stages.phase3.status === 'RUNNING') {
      const p3Ratio = engine.stages.phase3.progress / 100;
      if (p.emulsionType === 'W/O') {
        liqColor = `rgba(${Math.round(254 - 5 * p3Ratio)}, ${Math.round(243 - 10 * p3Ratio)}, ${Math.round(199 + 30 * p3Ratio)}, ${0.88 + 0.1 * p3Ratio})`;
      } else {
        liqColor = `rgba(${Math.round(230 + 25 * p3Ratio)}, ${Math.round(245 + 10 * p3Ratio)}, 255, ${0.84 + 0.14 * p3Ratio})`;
      }
    }

    ctx.fillStyle = liqColor;
    ctx.fillRect(winX, curY, winW, curH + 20);

    const wave = Math.sin(this.time * 8) * (engine.homoRpm > 0 ? 4 : 1.5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.beginPath();
    ctx.ellipse(vx + vw / 2, curY + 2, (winW - 6) / 2, 5 + wave * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();

    const shineGrad = ctx.createLinearGradient(winX, 0, winX + winW, 0);
    shineGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    shineGrad.addColorStop(0.22, 'rgba(255, 255, 255, 0.35)');
    shineGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
    shineGrad.addColorStop(0.8, 'rgba(255, 255, 255, 0.15)');
    shineGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = shineGrad;
    ctx.fillRect(winX, curY, winW, curH + 20);

    ctx.restore();
  }

  drawTripleShaftAgitators(ctx, engine, p, vx, vy, vw, vh) {
    const winX = vx + 22;
    const winY = vy + 36;
    const winW = vw - 44;
    const winH = vh - 58;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, [10, 10, 58, 58]);
    ctx.clip();

    const cx = vx + vw / 2;
    const topY = winY;
    const botY = winY + winH - 6;

    // 1. スクレーパー付きアンカー翼
    const anchorSpeed = engine.anchorRpm > 0 && engine.running ? (engine.anchorRpm / 35.0) : 0;
    const anchorAngle = this.time * 2.0 * anchorSpeed;
    const anchorCos = Math.cos(anchorAngle);

    const frameSpan = (winW - 22) / 2 * Math.abs(anchorCos);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';

    ctx.beginPath();
    ctx.moveTo(cx - frameSpan, topY + 18);
    ctx.lineTo(cx - frameSpan, botY - 26);
    ctx.quadraticCurveTo(cx, botY - 6, cx + frameSpan, botY - 26);
    ctx.lineTo(cx + frameSpan, topY + 18);
    ctx.stroke();

    // 白色PTFEテフロンスクレーパー
    if (Math.abs(anchorCos) > 0.4) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 0.8;
      for (let sy = topY + 34; sy < botY - 30; sy += 38) {
        ctx.fillRect(cx - frameSpan - 5, sy, 6, 15);
        ctx.strokeRect(cx - frameSpan - 5, sy, 6, 15);
        ctx.fillRect(cx + frameSpan - 1, sy, 6, 15);
        ctx.strokeRect(cx + frameSpan - 1, sy, 6, 15);
      }
    }

    // 2. 中心軸 ＆ 逆回転パドル翼
    const shaftGrad = ctx.createLinearGradient(cx - 4, 0, cx + 4, 0);
    shaftGrad.addColorStop(0, '#475569');
    shaftGrad.addColorStop(0.5, '#f8fafc');
    shaftGrad.addColorStop(1, '#334155');
    ctx.fillStyle = shaftGrad;
    ctx.fillRect(cx - 4, topY, 8, winH - 22);

    const paddleSpeed = engine.paddleRpm > 0 && engine.running ? (engine.paddleRpm / 50.0) : 0;
    const paddleAngle = -this.time * 3.5 * paddleSpeed;
    const paddleSpan = 36 * Math.cos(paddleAngle);

    ctx.fillStyle = '#cbd5e1';
    for (let py = topY + 42; py < botY - 45; py += 46) {
      ctx.beginPath();
      ctx.roundRect(cx - paddleSpan, py, paddleSpan * 2, 9, 3);
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 3. 底部超高速ホモミキサー
    const homoY = botY - 14;
    const homoSpeed = engine.homoRpm > 0 && engine.running ? (engine.homoRpm / 5000.0) : 0;

    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.roundRect(cx - 28, homoY - 10, 56, 20, 5);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    const rotorAngle = this.time * 25.0 * homoSpeed;
    ctx.fillStyle = '#f8fafc';
    for (let i = 0; i < 4; i++) {
      const a = rotorAngle + (i * Math.PI / 2);
      const rx = cx + Math.cos(a) * 17;
      const ry = homoY + Math.sin(a) * 4;
      ctx.beginPath();
      ctx.arc(rx, ry, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    if (homoSpeed > 0.2) {
      this.shearParticles.forEach(sp => {
        sp.y -= sp.speed * homoSpeed;
        sp.x += Math.sin(this.time * 15 + sp.angle) * 3 * homoSpeed;
        sp.life += 0.03;
        if (sp.life > sp.maxLife || sp.y < topY + 30) {
          sp.x = cx + (Math.random() - 0.5) * 32;
          sp.y = homoY - 5;
          sp.life = 0;
        }

        ctx.fillStyle = `rgba(255, 255, 255, ${(1.0 - sp.life / sp.maxLife) * 0.78})`;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 2, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    ctx.restore();
  }

  drawDeaerationBubbles(ctx, engine, vx, vy, vw, vh) {
    const winX = vx + 22;
    const winY = vy + 36;
    const winW = vw - 44;
    const winH = vh - 58;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, [10, 10, 58, 58]);
    ctx.clip();

    this.bubbles.forEach(b => {
      b.y -= b.vy * (1.0 + Math.abs(engine.currentVacuum) * 10);
      if (b.y < winY + 25) {
        b.y = winY + winH - 20;
        b.x = winX + 18 + Math.random() * (winW - 36);
      }

      ctx.fillStyle = `rgba(255, 255, 255, ${b.alpha * (1.0 - engine.deaerationRate / 100)})`;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.restore();
  }

  // ドーム鏡板 + 左斜めマンホール + 中央撹拌軸タワー + 上部モーター + ボルトフランジ
  drawVesselTopDome(ctx, engine, vx, vy, vw, vh) {
    const cx = vx + vw / 2;
    const flangeY = vy + 18;

    // 1. 鏡板ドーム (楕円アーチ)
    ctx.fillStyle = this.createStainlessGrad(ctx, vx, vw);
    ctx.beginPath();
    ctx.ellipse(cx, flangeY, vw / 2, 26, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 2. 左上の斜めマンホールハッチ (実機写真の特徴)
    ctx.save();
    ctx.translate(vx + 48, flangeY - 12);
    ctx.rotate(-0.35);
    ctx.fillStyle = this.createStainlessGrad(ctx, -26, 52);
    ctx.beginPath();
    ctx.roundRect(-26, -10, 52, 14, 4);
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // マンホール蓋 & クランプハンドル
    ctx.fillStyle = '#64748b';
    ctx.fillRect(-29, -14, 58, 5);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-10, -18, 20, 4);
    ctx.restore();

    // 3. 中央の垂直撹拌軸ハウジングタワー (実機写真通り高くそびえる円筒柱)
    const towerW = 34;
    const towerX = cx - towerW / 2;
    const towerTop = vy - 54;
    const towerBot = flangeY - 14;
    ctx.fillStyle = this.createStainlessGrad(ctx, towerX, towerW);
    ctx.fillRect(towerX, towerTop, towerW, towerBot - towerTop);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(towerX, towerTop, towerW, towerBot - towerTop);

    // 途中のメカニカルシール・フランジリング
    [towerBot - 4, towerTop + 26, towerTop].forEach(fy => {
      ctx.fillStyle = this.createStainlessGrad(ctx, towerX - 5, towerW + 10);
      ctx.fillRect(towerX - 5, fy - 3, towerW + 10, 6);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      ctx.strokeRect(towerX - 5, fy - 3, towerW + 10, 6);
    });

    // 4. 最上部の濃紺〜青緑インダクションモーター (リブ付き)
    const motorW = 30;
    const motorH = 28;
    const motorX = cx - motorW / 2;
    const motorY = towerTop - motorH - 2;
    const mGrad = ctx.createLinearGradient(motorX, 0, motorX + motorW, 0);
    mGrad.addColorStop(0, '#0f2942');
    mGrad.addColorStop(0.35, '#25638f');
    mGrad.addColorStop(0.7, '#164266');
    mGrad.addColorStop(1, '#091929');
    ctx.fillStyle = mGrad;
    ctx.beginPath();
    ctx.roundRect(motorX, motorY, motorW, motorH, [5, 5, 2, 2]);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // モーター冷却フィン縦線
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    for (let fx = motorX + 5; fx < motorX + motorW - 3; fx += 4) {
      ctx.beginPath(); ctx.moveTo(fx, motorY + 4); ctx.lineTo(fx, motorY + motorH - 4); ctx.stroke();
    }

    // 5. 胴体・鏡板のボルト締結フランジ帯
    ctx.fillStyle = this.createStainlessGrad(ctx, vx - 6, vw + 12);
    ctx.beginPath();
    ctx.roundRect(vx - 6, flangeY - 4, vw + 12, 10, 3);
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    // フランジボルト頭
    ctx.fillStyle = '#334155';
    for (let bx = vx + 6; bx < vx + vw - 4; bx += 18) {
      ctx.beginPath();
      ctx.arc(bx, flangeY + 1, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. 右上の真空圧力ゲージ
    const gaugeX = vx + vw - 42;
    const gaugeY = flangeY - 16;
    ctx.fillStyle = '#475569';
    ctx.fillRect(gaugeX - 2, gaugeY, 4, 14);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(gaugeX, gaugeY, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.stroke();

    const needleAngle = Math.PI * 0.75 + (Math.abs(engine.currentVacuum) / 0.1) * Math.PI * 1.5;
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(gaugeX, gaugeY);
    ctx.lineTo(gaugeX + Math.cos(needleAngle) * 9, gaugeY + Math.sin(needleAngle) * 9);
    ctx.stroke();

    // 7. 装置銘板プレート (下部・見やすくおもちゃ感のないメタリック銘板)
    ctx.fillStyle = 'rgba(255, 253, 246, 0.94)';
    ctx.beginPath();
    ctx.roundRect(cx - 102, flangeY + 9, 204, 18, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(90, 159, 77, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#1a2118';
    ctx.font = 'bold 10.5px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SUS316L 真空乳化攪拌装置 (100L)', cx, flangeY + 22);
  }

  // ─── 🔬 リアルタイム・ミセル分子 ＆ 粒子径スコープ (Micro-Scope View) ───
  drawMicroscopicScope(ctx, engine, p) {
    ctx.save();
    const scX = 990;
    const scY = 195;
    const scR = 92;

    // スコープ外枠
    const bGrad = ctx.createRadialGradient(scX, scY, scR - 15, scX, scY, scR + 12);
    bGrad.addColorStop(0, '#eef4ea');
    bGrad.addColorStop(0.8, '#cbd5e1');
    bGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.arc(scX, scY, scR + 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5a9f4d';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 視野内部
    ctx.save();
    ctx.beginPath();
    ctx.arc(scX, scY, scR, 0, Math.PI * 2);
    ctx.clip();

    const isWO = engine.activeEmulsionType === 'W/O';
    const isMicelle = engine.activeEmulsionType === 'MICELLE';

    // 背景色 (O/W型: 水相ブルー / W/O型: 油相アンバー)
    if (isWO) {
      ctx.fillStyle = '#fef3c7'; // 油中
    } else {
      ctx.fillStyle = '#e0f2fe'; // 水中
    }
    ctx.fillRect(scX - scR, scY - scR, scR * 2, scR * 2);

    // グリッド線
    ctx.strokeStyle = isWO ? 'rgba(180, 83, 9, 0.14)' : 'rgba(2, 132, 199, 0.14)';
    ctx.lineWidth = 1;
    for (let gx = -scR; gx < scR; gx += 25) {
      ctx.beginPath();
      ctx.moveTo(scX + gx, scY - scR);
      ctx.lineTo(scX + gx, scY + scR);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(scX - scR, scY + gx);
      ctx.lineTo(scX + scR, scY + gx);
      ctx.stroke();
    }

    if (engine.molecularViewMode === 'micelle') {
      // 🧬 【分子ミセル拡大モード】: 界面活性剤の親水基・親油基とドロップレットの自己組織化
      this.drawSurfactantMicelleStructure(ctx, engine, p, scX, scY, isWO, isMicelle);
    } else {
      // 🌐 【全体分散粒子モード】: レーザー回折風マルチパーティクル
      this.drawLaserDiffractionParticles(ctx, engine, p, scX, scY, scR);
    }

    ctx.restore();

    // スコープ上部タイトル ＆ モード表示
    ctx.fillStyle = '#3a833d';
    ctx.font = 'bold 11px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(engine.molecularViewMode === 'micelle' ? '🔬 界面活性剤ミセル分子配向ビュー' : '🌐 レーザー回折 粒子分散ビュー', scX, scY - scR - 18);

    // 下部情報バッジ (HLB ＆ エマルション型)
    const badgeY = scY + scR + 18;
    ctx.fillStyle = isWO ? '#b45309' : '#0369a1';
    ctx.font = 'bold 12px "Noto Sans JP", sans-serif';
    ctx.fillText(`${engine.activeEmulsionType}型 (${isWO ? '油中水滴型' : '水中油滴型'}) | HLB: ${engine.effectiveHLB.toFixed(1)}`, scX, badgeY);

    ctx.fillStyle = '#1a2118';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(`平均粒子径 d = ${engine.dropletSize.toFixed(2)} μm (適合度 ${engine.hlbMatchScore}%)`, scX, badgeY + 16);

    ctx.restore();
  }

  // 🧬 界面活性剤分子（親水基・親油基）による正ミセル／逆ミセルの精密描画
  drawSurfactantMicelleStructure(ctx, engine, p, cx, cy, isWO, isMicelle) {
    const time = this.time;
    const baseDropR = 42; // ドロップレット基本半径
    const numMolecules = 22; // 界面活性剤分子数

    if (isMicelle) {
      // 🧴 【棒状・球状ミセル (シャンプー系)】
      // 水相中に親油テールを内側に寄せた球状・楕円ミセル
      ctx.fillStyle = '#0ea5e9';
      ctx.font = '9px "Noto Sans JP", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('【水相 (外相)】', cx, cy - 65);

      // ミセル核
      ctx.fillStyle = 'rgba(245, 158, 11, 0.4)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 26, 20, 0, 0, Math.PI * 2);
      ctx.fill();

      // 界面活性剤分子 (親油テール内側・親水ヘッド外側)
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2 + Math.sin(time * 2 + i) * 0.05;
        const innerR = 12;
        const outerR = 30;

        const hx = cx + Math.cos(ang) * outerR;
        const hy = cy + Math.sin(ang) * outerR;
        const tx = cx + Math.cos(ang) * innerR;
        const ty = cy + Math.sin(ang) * innerR;

        // 親油テール (波打つ炭化水素鎖)
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        const midX = (hx + tx) / 2 + Math.cos(time * 6 + i) * 3;
        const midY = (hy + ty) / 2 + Math.sin(time * 6 + i) * 3;
        ctx.quadraticCurveTo(midX, midY, tx, ty);
        ctx.stroke();

        // 親水ヘッド (親水性球体)
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(hx, hy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }

      ctx.fillStyle = '#1a2118';
      ctx.font = 'bold 10px "Noto Sans JP", sans-serif';
      ctx.fillText('アミノ酸球状ミセル', cx, cy + 50);

    } else if (isWO) {
      // 🟠 【W/O型エマルション (逆ミセル)】
      // 外相: 油相 (Amber) / 内相: 水滴 (Blue)
      // 親水基(ヘッド)が内側の水に向き、親油基(テール)が外側の油に広がる！
      
      // 外相ラベル
      ctx.fillStyle = '#b45309';
      ctx.font = '9px "Noto Sans JP", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('【外相: 油相 (Oil)】', cx - 80, cy - 70);

      // 内相水滴 (Water Droplet)
      const dropGrad = ctx.createRadialGradient(cx - 10, cy - 10, 5, cx, cy, baseDropR);
      dropGrad.addColorStop(0, '#bae6fd');
      dropGrad.addColorStop(0.7, '#0284c7');
      dropGrad.addColorStop(1, '#0369a1');
      ctx.fillStyle = dropGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseDropR - 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px "Noto Sans JP", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('内相: 水滴 (Water)', cx, cy + 4);

      // 界面活性剤分子 (逆ミセル配向)
      for (let i = 0; i < numMolecules; i++) {
        const ang = (i / numMolecules) * Math.PI * 2 + Math.sin(time * 3 + i) * 0.04;
        const headR = baseDropR - 6; // 親水基（内側水滴表面）
        const tailR = baseDropR + 22; // 親油基（外側油相へ伸びる）

        const hx = cx + Math.cos(ang) * headR;
        const hy = cy + Math.sin(ang) * headR;
        const tx = cx + Math.cos(ang) * tailR;
        const ty = cy + Math.sin(ang) * tailR;

        // 親油テール (外側油相へ放射状に伸びるオレンジのジグザグ炭化水素鎖)
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        const midX = (hx + tx) / 2 + Math.sin(time * 5 + i * 2) * 4;
        const midY = (hy + ty) / 2 + Math.cos(time * 5 + i * 2) * 4;
        ctx.quadraticCurveTo(midX, midY, tx, ty);
        ctx.stroke();

        // 親水ヘッド (内側の水滴に向く親水性球体)
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // 分子説明ラベル
      ctx.fillStyle = '#0369a1';
      ctx.font = '8.5px "Noto Sans JP", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('● 親水基 (内包水滴へ結合)', cx, cy + 70);
      ctx.fillStyle = '#b45309';
      ctx.fillText('〜 親油基 (外相油へ伸長)', cx, cy + 82);

    } else {
      // 🔵 【O/W型エマルション (正ミセル)】
      // 外相: 水相 (Blue) / 内相: 油滴 (Amber)
      // 親油基(テール)が内側の油滴に潜り、親水基(ヘッド)が外側の水に向く！

      // 外相ラベル
      ctx.fillStyle = '#0369a1';
      ctx.font = '9px "Noto Sans JP", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('【外相: 水相 (Water)】', cx - 80, cy - 70);

      // 内相油滴 (Oil Droplet)
      const dropGrad = ctx.createRadialGradient(cx - 10, cy - 10, 5, cx, cy, baseDropR);
      dropGrad.addColorStop(0, '#fef08a');
      dropGrad.addColorStop(0.7, '#f59e0b');
      dropGrad.addColorStop(1, '#d97706');
      ctx.fillStyle = dropGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseDropR - 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#1a2118';
      ctx.font = 'bold 10px "Noto Sans JP", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('内相: 油滴 (Oil)', cx, cy + 4);

      // 界面活性剤分子 (正ミセル配向)
      for (let i = 0; i < numMolecules; i++) {
        const ang = (i / numMolecules) * Math.PI * 2 + Math.sin(time * 3 + i) * 0.04;
        const headR = baseDropR + 8;  // 親水基（外側の水相へ向く）
        const tailR = baseDropR - 22; // 親油基（内側の油滴に潜り込む）

        const hx = cx + Math.cos(ang) * headR;
        const hy = cy + Math.sin(ang) * headR;
        const tx = cx + Math.cos(ang) * tailR;
        const ty = cy + Math.sin(ang) * tailR;

        // 親油テール (内側油滴へ潜り込む炭化水素鎖)
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        const midX = (hx + tx) / 2 + Math.sin(time * 5 + i * 2) * 3;
        const midY = (hy + ty) / 2 + Math.cos(time * 5 + i * 2) * 3;
        ctx.quadraticCurveTo(midX, midY, tx, ty);
        ctx.stroke();

        // 親水ヘッド (外側の水相に向くシアン球体)
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // 分子説明ラベル
      ctx.fillStyle = '#0369a1';
      ctx.font = '8.5px "Noto Sans JP", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('● 親水基 (外側水相へ整列)', cx, cy + 70);
      ctx.fillStyle = '#b45309';
      ctx.fillText('〜 親油基 (内側油滴へ挿入)', cx, cy + 82);
    }
  }

  // 🌐 レーザー回折風マルチドロップレット描画
  drawLaserDiffractionParticles(ctx, engine, p, scX, scY, scR) {
    const currentScale = engine.dropletSize / 50.0;
    const agitationEnergy = engine.homoRpm > 0 ? (engine.homoRpm / 2000.0) : 0.5;

    this.microDroplets.forEach((d) => {
      d.x += (Math.cos(this.time * 4 + d.phase) * d.vx * 0.08) * agitationEnergy;
      d.y += (Math.sin(this.time * 4 + d.phase) * d.vy * 0.08) * agitationEnergy;

      if (d.x > scR - 10) d.x = -scR + 10;
      if (d.x < -scR + 10) d.x = scR - 10;
      if (d.y > scR - 10) d.y = -scR + 10;
      if (d.y < -scR + 10) d.y = scR - 10;

      const r = Math.max(1.5, d.baseR * (0.15 + 0.85 * currentScale));
      const dGrad = ctx.createRadialGradient(scX + d.x - r * 0.3, scY + d.y - r * 0.3, r * 0.1, scX + d.x, scY + d.y, r);
      dGrad.addColorStop(0, '#ffffff');
      dGrad.addColorStop(0.4, p.dropletColor);
      dGrad.addColorStop(1, 'rgba(2, 132, 199, 0.4)');

      ctx.fillStyle = dGrad;
      ctx.beginPath();
      ctx.arc(scX + d.x, scY + d.y, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  drawAsepticBottlingLine(ctx, engine, p) {
    ctx.save();
    const bx = 890;
    const by = 370;
    const bw = 280;
    const bh = 100;

    ctx.fillStyle = 'rgba(255, 253, 246, 0.92)';
    ctx.strokeStyle = 'rgba(90, 159, 77, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#3a833d';
    ctx.font = 'bold 11px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('📦 クリーン充填・キャッピングライン', bx + 12, by + 18);

    const convY = by + 65;
    ctx.fillStyle = '#334155';
    ctx.fillRect(bx + 15, convY, bw - 30, 8);

    const nozX = bx + 90;
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(nozX - 3, by + 28, 6, 22);

    if (engine.stages.phase5.status === 'RUNNING') {
      ctx.fillStyle = p.liquidColor;
      ctx.fillRect(nozX - 1.5, by + 50, 3, 15);
    }

    const filledCount = engine.stages.phase5.unitsFilled || 0;
    const bottles = [
      { x: bx + 50, filled: filledCount > 2 },
      { x: bx + 90, filled: filledCount > 0 },
      { x: bx + 135, filled: true },
      { x: bx + 180, filled: true },
      { x: bx + 225, filled: true }
    ];

    bottles.forEach(bt => {
      ctx.fillStyle = bt.filled ? p.liquidColor : 'rgba(226, 232, 240, 0.7)';
      ctx.beginPath();
      ctx.roundRect(bt.x - 10, convY - 26, 20, 26, 4);
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.fillRect(bt.x - 6, convY - 32, 12, 6);
    });

    ctx.fillStyle = '#1a2118';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.floor(filledCount)} / ${engine.stages.phase5.targetUnits || 25} 本`, bx + bw - 15, by + 35);

    ctx.restore();
  }

  drawProcessHUD(ctx, engine, p) {
    ctx.save();
    const hudY = this.height - 75;
    const items = [
      { label: '主釜温度', val: `${engine.mainVesselTemp.toFixed(1)} ℃`, color: '#c2410c' },
      { label: '真空度', val: `${engine.currentVacuum.toFixed(3)} MPa`, color: '#0369a1' },
      { label: 'ホモミキサー', val: `${Math.round(engine.homoRpm)} rpm`, color: '#be185d' },
      { label: '実効 HLB 値', val: `HLB ${engine.effectiveHLB.toFixed(1)}`, color: engine.effectiveHLB < 7 ? '#b45309' : '#0369a1' },
      { label: '平均粒子径', val: `${engine.dropletSize.toFixed(2)} μm`, color: '#15803d' },
      { label: '粘度 (チキソ)', val: `${Math.round(engine.currentViscosity).toLocaleString()} mPa・s`, color: '#b45309' },
      { label: '真空脱泡率', val: `${engine.deaerationRate.toFixed(1)} %`, color: '#0e7490' }
    ];

    const itemW = (this.width - 60) / items.length;
    items.forEach((it, idx) => {
      const ix = 30 + idx * itemW;

      ctx.fillStyle = 'rgba(255, 253, 246, 0.92)';
      ctx.beginPath();
      ctx.roundRect(ix, hudY, itemW - 8, 55, 6);
      ctx.fill();
      ctx.strokeStyle = '#d8e4d3';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#4a5748';
      ctx.font = '10px "Noto Sans JP", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(it.label, ix + (itemW - 8) / 2, hudY + 18);

      ctx.fillStyle = it.color;
      ctx.font = 'bold 13px monospace';
      ctx.fillText(it.val, ix + (itemW - 8) / 2, hudY + 38);
    });

    ctx.restore();
  }
}

if (typeof window !== 'undefined') {
  window.FormulationVisualizer = FormulationVisualizer;
}
