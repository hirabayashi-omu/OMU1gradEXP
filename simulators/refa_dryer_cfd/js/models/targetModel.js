/**
 * targetModel.js
 * 受熱ターゲット（毛髪ヘッドモデル / サーモセンサープレート）
 * 表面温度ヒートマップの動的更新とセンシング温度の計測
 */

class TargetModel {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'TargetRoot';
    this.targetType = 'head'; // 'head' または 'plate'
    this.distance = 20; // cm (2.0 in 3D units)

    // 熱センサーグリッド (解像度 24x24)
    this.gridRes = 24;
    this.temperatures = new Float32Array(this.gridRes * this.gridRes);
    this.ambientTemp = 25.0; // ℃
    this.simTime = 0;
    this.resetTemperatures();

    // 頂点カラーマテリアル
    this.heatMapMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.6,
      metalness: 0.1,
      side: THREE.DoubleSide
    });

    this.hairStrandMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.38,
      metalness: 0.14,
      side: THREE.DoubleSide
    });

    this._buildHeadModel();
    this._buildPlateModel();
    this.setTargetType('head');
    this.updatePosition(this.distance);
  }

  resetTemperatures() {
    for (let i = 0; i < this.temperatures.length; i++) {
      this.temperatures[i] = this.ambientTemp;
    }
    if (this.hairStrands) {
      for (let s = 0; s < this.hairStrands.length; s++) {
        const st = this.hairStrands[s];
        for (let k = 0; k < st.nodeTemps.length; k++) {
          st.nodeTemps[k] = this.ambientTemp;
        }
      }
    }
  }

  setTargetType(type) {
    this.targetType = type;
    if (this.headMeshGroup) this.headMeshGroup.visible = (type === 'head');
    if (this.plateMesh) this.plateMesh.visible = (type === 'plate');
  }

  updatePosition(distanceCm) {
    this.distance = distanceCm;
    // 3D座標系: 吹出ノズル先端が (1.4, 0, 0)
    // distanceCm = 20cm => 3D unit = 1.4 + 20 * 0.1 = 3.4
    const xPos = 1.4 + distanceCm * 0.1;
    this.root.position.set(xPos, 0, 0);
  }

  // 1. ヘッド＆毛髪モデル
  // 頭部スカルプト補助（顔面: -X, 頭頂: +Y, 左右: ±Z）
  // 人間の頭蓋比率（横幅スリム・後頭部の膨らみ・うなじのくびれ・額と顎のライン）を再現
  _sculptHeadPoint(x, y, z) {
    const nx = x / 0.86;
    const ny = y / 0.86;
    const nz = z / 0.86;

    // 人間の頭蓋基本比率: 前後(X)長め、左右(Z)スリム (頭長幅示数 ~0.82)
    let sx = nx * 0.78;
    let sy = ny * 0.90;
    let sz = nz * 0.66;

    // 1. 後頭部の丸み（上半分）とうなじの切れ込み（下半分）
    if (nx > 0) {
      const occip = Math.exp(-Math.pow((ny - 0.18) * 1.9, 2));
      sx += 0.11 * nx * occip;

      if (ny < -0.10) {
        const napeT = Math.min(1, (-0.10 - ny) / 0.85) * Math.min(1, nx / 0.85);
        sx -= napeT * 0.44;
        sy += napeT * 0.18;
        sz *= 1.0 - napeT * 0.32;
      }
    }

    // 2. 額の自然な傾斜と顔面平面の整理（球面的な膨らみを抑える）
    if (nx < -0.25) {
      const frontT = Math.min(1, (-0.25 - nx) / 0.75);
      if (ny > 0.28) {
        sx += frontT * Math.min(1, (ny - 0.28) / 0.7) * 0.15;
      }
      // 顔下半分の輪郭を卵型に引き締め
      const lowerMask = Math.max(0, Math.min(1, (0.15 - ny) / 1.05));
      sz *= 1.0 - frontT * lowerMask * 0.36;
    }

    // 3. エラ〜顎先（オトガイ）のフェイスライン
    if (ny < -0.12) {
      const jawT = Math.min(1, (-0.12 - ny) / 0.85);
      const frontMask = Math.max(0, Math.min(1, (-nx + 0.30) / 1.1));
      sz *= 1.0 - 0.38 * jawT * frontMask;
      if (nx < 0.1) {
        sx *= 1.0 - 0.10 * jawT;
      }
      // 顎先の輪郭
      const chinDist = Math.hypot((ny + 0.78) * 1.6, nz * 2.4);
      if (nx < -0.15 && chinDist < 0.48) {
        const cAmt = 0.48 - chinDist;
        sx -= cAmt * 0.16;
        sy -= cAmt * 0.08;
      }
    }

    // 4. 頬骨の自然な膨らみ
    if (nx < -0.15) {
      const cheekL = Math.hypot((ny + 0.10) * 2.2, (nz - 0.42) * 2.2);
      const cheekR = Math.hypot((ny + 0.10) * 2.2, (nz + 0.42) * 2.2);
      const cheekAmt = Math.max(0, 0.36 - Math.min(cheekL, cheekR));
      sx -= cheekAmt * 0.11;
      sz += Math.sign(nz) * cheekAmt * 0.06;
    }

    // 5. 眼窩（まぶた周辺）のくぼみ
    if (nx < -0.40) {
      const eyeL = Math.hypot((ny - 0.13) * 3.0, (nz - 0.30) * 2.8);
      const eyeR = Math.hypot((ny - 0.13) * 3.0, (nz + 0.30) * 2.8);
      const eyeRecess = Math.max(0, 0.36 - Math.min(eyeL, eyeR));
      sx += eyeRecess * 0.15;
    }

    // 6. 眉弓（額下部のわずかな隆起）
    if (nx < -0.40) {
      const browDist = Math.abs(ny - 0.30) * 3.8 + Math.max(0, Math.abs(nz) - 0.38) * 2.4;
      if (browDist < 0.45) {
        sx -= (0.45 - browDist) * 0.07;
      }
    }

    return new THREE.Vector3(sx, sy, sz);
  }

  // 1. ヘッド＆毛髪モデル (リアルな美容サロンマネキン + 物理シミュレーション毛髪)
  _buildHeadModel() {
    this.headMeshGroup = new THREE.Group();

    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xf4d5c4,
      roughness: 0.48,
      metalness: 0.04
    });
    const lipMat = new THREE.MeshStandardMaterial({
      color: 0xd98f88,
      roughness: 0.42,
      metalness: 0.05
    });
    const browLashMat = new THREE.MeshStandardMaterial({
      color: 0x3b2419,
      roughness: 0.55,
      metalness: 0.05
    });

    // --- A. スカルプト頭部（顔・頭蓋） ---
    const headGeo = new THREE.SphereGeometry(0.86, 48, 36);
    const hPos = headGeo.attributes.position;
    for (let i = 0; i < hPos.count; i++) {
      const p = this._sculptHeadPoint(hPos.getX(i), hPos.getY(i), hPos.getZ(i));
      hPos.setXYZ(i, p.x, p.y, p.z);
    }
    headGeo.computeVertexNormals();
    const headMesh = new THREE.Mesh(headGeo, skinMat);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    this.headMeshGroup.add(headMesh);

    // --- B. 解剖学的フェイスディテール (-X向き) ---
    // 鼻筋（滑らかなテーパー形状） + 鼻先 + 小鼻
    const noseBridgeGeo = new THREE.CylinderGeometry(0.025, 0.046, 0.28, 16);
    const noseBridge = new THREE.Mesh(noseBridgeGeo, skinMat);
    noseBridge.position.set(-0.71, 0.02, 0);
    noseBridge.rotation.z = -0.36;
    noseBridge.scale.set(1.05, 1.0, 0.80);
    noseBridge.castShadow = true;
    this.headMeshGroup.add(noseBridge);

    const noseTipGeo = new THREE.SphereGeometry(0.048, 16, 12);
    const noseTip = new THREE.Mesh(noseTipGeo, skinMat);
    noseTip.position.set(-0.78, -0.09, 0);
    noseTip.scale.set(1.05, 0.85, 0.90);
    noseTip.castShadow = true;
    this.headMeshGroup.add(noseTip);

    for (const side of [-1, 1]) {
      const nostrilWing = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), skinMat);
      nostrilWing.position.set(-0.71, -0.105, side * 0.046);
      nostrilWing.scale.set(0.95, 0.8, 0.9);
      this.headMeshGroup.add(nostrilWing);

      // 閉じた上まぶた & まつ毛ライン（サロンマネキン風）
      const eyelid = new THREE.Mesh(new THREE.SphereGeometry(0.082, 16, 12), skinMat);
      eyelid.position.set(-0.59, 0.11, side * 0.185);
      eyelid.scale.set(0.55, 0.65, 1.05);
      this.headMeshGroup.add(eyelid);

      const lashGeo = new THREE.TorusGeometry(0.080, 0.008, 8, 18, Math.PI * 0.72);
      const lash = new THREE.Mesh(lashGeo, browLashMat);
      lash.position.set(-0.635, 0.10, side * 0.185);
      lash.rotation.y = Math.PI / 2;
      lash.rotation.z = Math.PI + 0.36;
      lash.rotation.x = side * 0.12;
      this.headMeshGroup.add(lash);

      // 眉毛（自然なアーチ）
      const browGeo = new THREE.TorusGeometry(0.125, 0.011, 8, 18, Math.PI * 0.56);
      const brow = new THREE.Mesh(browGeo, browLashMat);
      brow.position.set(-0.61, 0.145, side * 0.185);
      brow.rotation.y = Math.PI / 2 + side * 0.18;
      brow.rotation.z = 0.68;
      this.headMeshGroup.add(brow);

      // 耳（外耳・耳たぶ）
      const earHelix = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.024, 10, 20, Math.PI * 1.45), skinMat);
      earHelix.position.set(0.06, -0.02, side * 0.61);
      earHelix.rotation.y = side * 0.15;
      earHelix.rotation.z = -0.35;
      earHelix.scale.set(0.75, 1.15, 0.7);
      this.headMeshGroup.add(earHelix);

      const earLobe = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), skinMat);
      earLobe.position.set(0.07, -0.12, side * 0.61);
      earLobe.scale.set(0.7, 1.1, 0.65);
      this.headMeshGroup.add(earLobe);
    }

    // 唇（上唇のキューピッドボウ + ふっくらした下唇）
    for (const side of [-1, 1]) {
      const upperLobe = new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 10), lipMat);
      upperLobe.position.set(-0.64, -0.32, side * 0.040);
      upperLobe.scale.set(0.75, 0.55, 1.35);
      upperLobe.rotation.y = -side * 0.22;
      this.headMeshGroup.add(upperLobe);
    }
    const lowerLip = new THREE.Mesh(new THREE.SphereGeometry(0.048, 16, 12), lipMat);
    lowerLip.position.set(-0.63, -0.365, 0);
    lowerLip.scale.set(0.78, 0.58, 1.65);
    this.headMeshGroup.add(lowerLip);

    // --- C. 首・鎖骨・肩バスト & サロンスタンド ---
    const neckPoints = [
      new THREE.Vector2(0.24, 0.0),
      new THREE.Vector2(0.225, -0.22),
      new THREE.Vector2(0.25, -0.48),
      new THREE.Vector2(0.36, -0.70),
      new THREE.Vector2(0.64, -0.92),
      new THREE.Vector2(0.68, -1.08),
      new THREE.Vector2(0.0, -1.08)
    ];
    const neckGeo = new THREE.LatheGeometry(neckPoints, 32);
    const neckMesh = new THREE.Mesh(neckGeo, skinMat);
    neckMesh.position.set(0.11, -0.64, 0);
    neckMesh.scale.set(0.84, 1.0, 1.10);
    neckMesh.castShadow = true;
    neckMesh.receiveShadow = true;
    this.headMeshGroup.add(neckMesh);

    const collarRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.62, 0.08, 32),
      new THREE.MeshStandardMaterial({ color: 0xc0c6d0, metalness: 0.78, roughness: 0.25 })
    );
    collarRing.position.set(0.06, -1.55, 0);
    this.headMeshGroup.add(collarRing);

    const baseGeo = new THREE.CylinderGeometry(0.76, 0.82, 0.14, 32);
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x22252a, metalness: 0.75, roughness: 0.32 });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.set(0.06, -1.65, 0);
    baseMesh.receiveShadow = true;
    this.headMeshGroup.add(baseMesh);

    // --- D. 頭皮ベースキャップ（額・目元を覆わない自然な生え際ライン） ---
    const hairGeo = new THREE.SphereGeometry(0.865, this.gridRes, this.gridRes, 0, Math.PI * 2, 0, Math.PI * 0.56);
    const cPos = hairGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      let vx = cPos.getX(i);
      let vy = cPos.getY(i);
      let vz = cPos.getZ(i);
      // 顔面(-X)側の生え際を額の上(vy >= 0.40)に保ち、後頭部にかけて下げる
      const frontBlend = Math.max(0, Math.min(1, (-vx + 0.15) / 0.75));
      const minHairlineY = -0.18 + frontBlend * 0.58;
      if (vy < minHairlineY) {
        const horiz = Math.hypot(vx, vz) || 1e-4;
        const targetHoriz = Math.sqrt(Math.max(0.01, 0.865 * 0.865 - minHairlineY * minHairlineY));
        vx = (vx / horiz) * targetHoriz;
        vz = (vz / horiz) * targetHoriz;
        vy = minHairlineY;
      }
      const p = this._sculptHeadPoint(vx, vy, vz);
      cPos.setXYZ(i, p.x * 1.012 + 0.005, p.y * 1.012 + 0.01, p.z * 1.012);
    }
    hairGeo.computeVertexNormals();

    const count = hairGeo.attributes.position.count;
    const colors = new Float32Array(count * 3);
    const baseColor = new THREE.Color(0x382218);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = baseColor.r;
      colors[i * 3 + 1] = baseColor.g;
      colors[i * 3 + 2] = baseColor.b;
    }
    hairGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.hairMesh = new THREE.Mesh(hairGeo, this.heatMapMaterial);
    this.hairMesh.castShadow = true;
    this.hairMesh.receiveShadow = true;
    this.headMeshGroup.add(this.hairMesh);

    // --- E. 3D物理シミュレーション毛髪ストランド ---
    this._buildHairStrands();

    // 顔に直接風を当てず、側頭部〜後頭部の毛髪にドライヤーの風を当てる自然な配置
    // カメラ(+Z側)からは顔の輪郭が見えつつ、毛髪側がノズル(-X)を向く
    this.headMeshGroup.rotation.y = Math.PI * 0.65;
    this.headMeshGroup.position.set(0, -0.22, 0);

    this.root.add(this.headMeshGroup);
  }

  // 毛髪ストランド（リボンメッシュ＋Verlet物理ノード）の構築
  _buildHairStrands() {
    const N_NODES = 12;
    const strands = [];

    // 頭皮上に自然な毛束を高密度・多層に配置（頭頂・側頭部・後頭部・顔周り）
    const numRows = 24;
    for (let r = 0; r < numRows; r++) {
      const phiFrac = (r + 0.3) / numRows; // 0.01..0.97
      const phi = 0.05 + phiFrac * (Math.PI * 0.54);
      const ringCount = Math.max(14, Math.round(Math.sin(phi) * 68));

      for (let c = 0; c < ringCount; c++) {
        const hash1 = Math.sin(r * 12.9898 + c * 78.233) * 43758.5453;
        const rand1 = hash1 - Math.floor(hash1);
        const hash2 = Math.sin(r * 39.346 + c * 11.135) * 24634.6345;
        const rand2 = hash2 - Math.floor(hash2);

        const thetaJitter = (rand1 - 0.5) * (Math.PI * 1.4 / ringCount);
        const theta = (c / ringCount) * Math.PI * 2 + (r % 2) * (Math.PI / ringCount) + thetaJitter;
        const dirX = Math.sin(phi) * Math.cos(theta);
        const dirY = Math.cos(phi);
        const dirZ = Math.sin(phi) * Math.sin(theta);

        // 顔正面（-X側かつ額より下）は毛を生やさず、おでこ・目・鼻・口を露出
        const isFront = dirX < -0.18;
        if (isFront && dirY < 0.50) continue;

        const rootRaw = new THREE.Vector3(dirX * 0.87, dirY * 0.87, dirZ * 0.87);
        const rootPos = this._sculptHeadPoint(rootRaw.x, rootRaw.y, rootRaw.z);
        // 多層ボリューム感のためのわずかな厚みレイヤー
        rootPos.multiplyScalar(1.010 + rand2 * 0.025);

        // 部位に応じた毛の長さ（サロンマネキン風のロング〜セミロング）
        const isBangs = isFront && dirY >= 0.50;
        const totalLen = isBangs
          ? 0.55 + rand1 * 0.22
          : 1.42 + (1 - phiFrac * 0.35) * 0.42 + rand1 * 0.24;
        const segLen = totalLen / (N_NODES - 1);

        // 外向き法線・自然な垂れ下がり（レストポーズ）
        const outDir = new THREE.Vector3(dirX, Math.max(0.08, dirY * 0.72), dirZ).normalize();
        const nodes = [];
        const prevNodes = [];
        const restNodes = [];
        const nodeTemps = new Float32Array(N_NODES);

        let cur = rootPos.clone();
        for (let k = 0; k < N_NODES; k++) {
          nodeTemps[k] = this.ambientTemp;
          if (k === 0) {
            nodes.push(cur.clone());
            prevNodes.push(cur.clone());
            restNodes.push(cur.clone());
          } else {
            const t = k / (N_NODES - 1);
            const outwardWeight = isBangs ? 0.38 * (1 - t) : 0.48 * Math.pow(1 - t, 1.2);
            const downWeight = isBangs ? 0.62 + t * 0.38 : 0.58 + t * 0.78;
            const sideFlow = isBangs ? Math.sign(dirZ || 1) * 0.48 : (rand2 - 0.5) * 0.08;
            const stepDir = new THREE.Vector3(
              outDir.x * outwardWeight + (isFront ? -0.05 : 0.12 * t),
              outDir.y * outwardWeight - downWeight,
              outDir.z * outwardWeight + sideFlow
            ).normalize();
            cur = cur.clone().addScaledVector(stepDir, segLen);

            this._constrainToHeadSurface(cur, 0.022 + rand2 * 0.02);

            nodes.push(cur.clone());
            prevNodes.push(cur.clone());
            restNodes.push(cur.clone());
          }
        }

        const shade = 0.84 + rand1 * 0.34;
        strands.push({
          nodes,
          prevNodes,
          restNodes,
          nodeTemps,
          segLen,
          phase: (r * 1.7 + c * 2.3 + rand1 * 3.1) % (Math.PI * 2),
          baseWidth: isBangs ? 0.026 : 0.036,
          baseR: Math.min(1, 0.24 * shade),
          baseG: Math.min(1, 0.14 * shade),
          baseB: Math.min(1, 0.095 * shade)
        });
      }
    }

    this.hairStrands = strands;
    this.hairNodesPerStrand = N_NODES;

    // リボンジオメトリの構築 (各ノードにつき左右2頂点)
    const numStrands = strands.length;
    const vertsPerStrand = N_NODES * 2;
    const totalVerts = numStrands * vertsPerStrand;
    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const colors = new Float32Array(totalVerts * 3);
    const indices = [];

    for (let s = 0; s < numStrands; s++) {
      const baseV = s * vertsPerStrand;
      for (let k = 0; k < N_NODES - 1; k++) {
        const a = baseV + k * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const strandGeo = new THREE.BufferGeometry();
    strandGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    strandGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    strandGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    strandGeo.setIndex(indices);

    this.hairStrandsMesh = new THREE.Mesh(strandGeo, this.hairStrandMaterial);
    this.hairStrandsMesh.castShadow = true;
    this.hairStrandsMesh.receiveShadow = true;
    this.headMeshGroup.add(this.hairStrandsMesh);

    // 初期姿勢をバッファへ反映
    this._syncHairRibbonGeometry();
  }

  // 頭部・首表面との衝突押し出し（顔や頭蓋に毛髪がめり込まないようにする）
  _constrainToHeadSurface(p, margin = 0.025) {
    // 人間頭蓋比率に合わせた楕円体中心 (0, 0.02, 0), 半径 (0.74, 0.87, 0.64)
    const rx = 0.74 + margin;
    const ry = 0.87 + margin;
    const rz = 0.64 + margin;
    const nx = p.x / rx;
    const ny = (p.y - 0.02) / ry;
    const nz = p.z / rz;
    const d2 = nx * nx + ny * ny + nz * nz;
    if (d2 < 1.0 && d2 > 1e-6) {
      const inv = 1.0 / Math.sqrt(d2);
      p.x = nx * inv * rx;
      p.y = 0.02 + ny * inv * ry;
      p.z = nz * inv * rz;
    }

    // 首・肩円柱との衝突 (y < -0.62)
    if (p.y < -0.62 && p.y > -1.72) {
      const t = Math.min(1, (-0.62 - p.y) / 1.02);
      const neckR = 0.24 + t * 0.36 + margin;
      const dx = p.x - 0.11;
      const dz = p.z;
      const r2 = dx * dx + dz * dz;
      if (r2 < neckR * neckR && r2 > 1e-6) {
        const inv = neckR / Math.sqrt(r2);
        p.x = 0.11 + dx * inv;
        p.z = dz * inv;
      }
    }
  }

  // 3D毛髪物理演算（Verlet積分 + CFD風力場 + 乱流揺らぎ + 剛性復元 + 衝突）
  _updateHairPhysics(hits, dt, windSpeed) {
    if (!this.hairStrands || this.hairStrands.length === 0) return;

    const clampedDt = Math.min(dt, 0.033);
    this.simTime += clampedDt;
    const tNow = this.simTime;

    // ドライヤー風速の推定（未指定時は衝突粒子数から算出）
    const effectiveSpeed = (typeof windSpeed === 'number')
      ? windSpeed
      : Math.min(18.0, (hits ? hits.length : 0) * 0.45);

    // 距離減衰と全体風力係数
    const distScale = 1.0 / (1.0 + Math.max(0, this.distance - 10) * 0.025);
    const jetPower = effectiveSpeed * distScale;

    // 衝突粒子から平均温度・重心偏りを簡易取得
    let avgHitTemp = this.ambientTemp;
    if (hits && hits.length > 0) {
      let sumT = 0;
      for (let i = 0; i < hits.length; i++) sumT += hits[i].temp;
      avgHitTemp = sumT / hits.length;
    }

    const halfSpan = 1.2;
    const N = this.hairNodesPerStrand;
    const damping = 0.86;
    const dt2 = clampedDt * clampedDt;

    // headMeshGroupの回転・オフセットを考慮して、ワールド主流(+X)をローカル空間に変換
    const rotY = this.headMeshGroup ? this.headMeshGroup.rotation.y : 0;
    const posY = this.headMeshGroup ? this.headMeshGroup.position.y : 0;
    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);
    // world (+1, 0, 0) -> local (cosR, 0, sinR)
    const windDirX = cosR;
    const windDirZ = sinR;

    for (let s = 0; s < this.hairStrands.length; s++) {
      const st = this.hairStrands[s];
      const nodes = st.nodes;
      const prev = st.prevNodes;
      const rest = st.restNodes;

      for (let k = 1; k < N; k++) {
        const p = nodes[k];
        const pp = prev[k];

        // 1. 慣性（Verlet）
        const vx = (p.x - pp.x) * damping;
        const vy = (p.y - pp.y) * damping;
        const vz = (p.z - pp.z) * damping;
        pp.copy(p);

        // 2. 重力 (-Y) + 柔らかい毛髪弾性復元力
        const frac = k / (N - 1);
        const stiff = 7.5 * (1.0 - frac * 0.78);
        let ax = (rest[k].x - p.x) * stiff;
        let ay = -4.6 + (rest[k].y - p.y) * stiff;
        let az = (rest[k].z - p.z) * stiff;

        // ローカル座標 -> ルート空間座標 (熱グリッド・風軸との整合)
        const rootX = p.x * cosR + p.z * sinR;
        const rootY = p.y + posY;
        const rootZ = -p.x * sinR + p.z * cosR;

        // 3. CFD空力ドラッグ（ドライヤー噴流 + 頭部回り込み剥離流 + 乱流フラッタリング）
        if (jetPower > 0.05) {
          const radialDist = Math.hypot(rootY, rootZ);
          const coneRadius = 0.82 + this.distance * 0.025;
          const coneProfile = Math.exp(-(radialDist * radialDist) / (coneRadius * coneRadius));

          // ノズル対向側(rootX < 0)ほど強い直風を受け、側面・後ろへ流れる
          const frontExposure = Math.max(0.25, Math.min(1.25, 0.85 - rootX * 0.65));
          const localWind = jetPower * coneProfile * frontExposure;

          // 風上側からの回り込み拡散 (ルート空間で放射状外向き)
          const radialLen = Math.max(0.15, radialDist);
          const rootDeflectY = (rootY / radialLen) * 0.55 + 0.22;
          const rootDeflectZ = (rootZ / radialLen) * 0.75;
          // ルート空間の風力ベクトル (1.0, rootDeflectY, rootDeflectZ) をローカルへ戻す
          const fLocalX = windDirX * 1.0 - sinR * rootDeflectZ;
          const fLocalZ = windDirZ * 1.0 + cosR * rootDeflectZ;

          const flutter1 = Math.sin(tNow * (12.0 + jetPower * 0.45) + st.phase + k * 0.65);
          const flutter2 = Math.cos(tNow * 21.0 + st.phase * 1.7 - k * 0.9);
          const turbAmp = localWind * (0.45 + frac * 1.25);

          const dragGain = 11.5 * (0.35 + frac * 0.95);
          ax += localWind * dragGain * fLocalX + flutter2 * turbAmp * 2.4;
          ay += localWind * dragGain * rootDeflectY * 0.75 + flutter1 * turbAmp * 3.2;
          az += localWind * dragGain * fLocalZ + (flutter1 * 0.6 + flutter2 * 0.4) * turbAmp * 2.8;
        }

        p.x += vx + ax * dt2;
        p.y += vy + ay * dt2;
        p.z += vz + az * dt2;

        // 局所温度のサンプリング（ルート空間のグリッドから取得）
        const gx = Math.floor(((rootZ + halfSpan) / (halfSpan * 2)) * this.gridRes);
        const gy = Math.floor(((rootY + halfSpan) / (halfSpan * 2)) * this.gridRes);
        let targetT = this.ambientTemp;
        if (gx >= 0 && gx < this.gridRes && gy >= 0 && gy < this.gridRes) {
          const gridT = this.temperatures[gy * this.gridRes + gx];
          const exp = Math.max(0.18, Math.min(1.0, -rootX * 0.95 + 0.38));
          targetT = this.ambientTemp + (Math.max(gridT, avgHitTemp * 0.85) - this.ambientTemp) * exp;
        }
        st.nodeTemps[k] += (targetT - st.nodeTemps[k]) * Math.min(1, clampedDt * 5.0);
      }

      // 4. セグメント長拘束（3反復）＋頭部表面との衝突解決
      for (let iter = 0; iter < 3; iter++) {
        for (let k = 1; k < N; k++) {
          const a = nodes[k - 1];
          const b = nodes[k];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dy, dz) || 1e-5;
          const diff = (dist - st.segLen) / dist;
          if (k === 1) {
            b.x -= dx * diff;
            b.y -= dy * diff;
            b.z -= dz * diff;
          } else {
            a.x += dx * diff * 0.35;
            a.y += dy * diff * 0.35;
            a.z += dz * diff * 0.35;
            b.x -= dx * diff * 0.65;
            b.y -= dy * diff * 0.65;
            b.z -= dz * diff * 0.65;
          }
          this._constrainToHeadSurface(b, 0.025);
        }
      }
    }

    this._syncHairRibbonGeometry();
  }

  // 物理ノード位置と温度をリボンメッシュ頂点バッファへ同期
  _syncHairRibbonGeometry() {
    if (!this.hairStrandsMesh || !this.hairStrands) return;
    const geo = this.hairStrandsMesh.geometry;
    const posAttr = geo.attributes.position;
    const normAttr = geo.attributes.normal;
    const colAttr = geo.attributes.color;
    const N = this.hairNodesPerStrand;

    const tan = new THREE.Vector3();
    const out = new THREE.Vector3();
    const side = new THREE.Vector3();

    for (let s = 0; s < this.hairStrands.length; s++) {
      const st = this.hairStrands[s];
      const nodes = st.nodes;
      const baseV = s * N * 2;

      for (let k = 0; k < N; k++) {
        const p = nodes[k];
        const pPrev = nodes[Math.max(0, k - 1)];
        const pNext = nodes[Math.min(N - 1, k + 1)];
        tan.subVectors(pNext, pPrev).normalize();

        out.set(p.x, p.y * 0.5, p.z).normalize();
        if (out.lengthSq() < 1e-4) out.set(0, 1, 0);

        side.crossVectors(tan, out);
        if (side.lengthSq() < 1e-5) side.set(0, 0, 1);
        side.normalize();

        // 根元から毛先にかけて細くなるテーパー幅
        const taper = 1.0 - (k / (N - 1)) * 0.78;
        const hw = st.baseWidth * taper;

        const vL = baseV + k * 2;
        const vR = vL + 1;
        posAttr.setXYZ(vL, p.x - side.x * hw, p.y - side.y * hw, p.z - side.z * hw);
        posAttr.setXYZ(vR, p.x + side.x * hw, p.y + side.y * hw, p.z + side.z * hw);

        normAttr.setXYZ(vL, out.x, out.y, out.z);
        normAttr.setXYZ(vR, out.x, out.y, out.z);

        // 毛髪固有色と熱画像のブレンド
        const temp = st.nodeTemps[k];
        const rgb = TargetModel.getThermalColor(temp);
        const blend = Math.min(0.92, Math.max(0.0, (temp - 28.0) / 42.0));
        // 毛先に向けてわずかなツヤのハイライト
        const tipGlow = 1.0 + (k / (N - 1)) * 0.14;
        const r = Math.min(1, st.baseR * tipGlow * (1 - blend) + rgb.r * blend);
        const g = Math.min(1, st.baseG * tipGlow * (1 - blend) + rgb.g * blend);
        const b = Math.min(1, st.baseB * tipGlow * (1 - blend) + rgb.b * blend);
        colAttr.setXYZ(vL, r, g, b);
        colAttr.setXYZ(vR, r, g, b);
      }
    }

    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  // 2. サーモセンサープレート（平坦面での明瞭な等温ヒートマップ用）
  _buildPlateModel() {
    const plateGeo = new THREE.PlaneGeometry(2.4, 2.4, this.gridRes - 1, this.gridRes - 1);
    plateGeo.rotateY(-Math.PI / 2); // -X方向（ドライヤー向き）に対面

    const count = plateGeo.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = 0.15;
      colors[i * 3 + 1] = 0.2;
      colors[i * 3 + 2] = 0.3;
    }
    plateGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.plateMesh = new THREE.Mesh(plateGeo, this.heatMapMaterial);
    this.plateMesh.receiveShadow = true;

    // プレートのフレーム枠
    const frameGeo = new THREE.BoxGeometry(0.08, 2.5, 2.5);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.7, roughness: 0.4 });
    const frameMesh = new THREE.Mesh(frameGeo, frameMat);
    frameMesh.position.set(0.04, 0, 0);
    this.plateMesh.add(frameMesh);

    // スタンド脚
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.08, 1.4, 16);
    const poleMesh = new THREE.Mesh(poleGeo, frameMat);
    poleMesh.position.set(0.04, -1.6, 0);
    this.plateMesh.add(poleMesh);

    this.root.add(this.plateMesh);
  }

  /**
   * 衝突粒子データから表面温度を更新し、頂点カラーおよび3D毛髪物理に反映
   * @param {Array<{dy: number, dz: number, temp: number, weight: number}>} hits
   * @param {number} dt
   * @param {number} [windSpeed]
   */
  updateThermalImpact(hits, dt, windSpeed) {
    const decayRate = 1.2 * dt; // 外気（25℃）への放熱係数
    let maxT = this.ambientTemp;
    let avgT = 0;
    let hitCount = 0;

    // グリッドセル単位で熱流束を蓄積
    const gridCellHits = new Float32Array(this.gridRes * this.gridRes);
    const gridCellTemp = new Float32Array(this.gridRes * this.gridRes);

    const halfSpan = 1.2; // 2.4m / 2
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      const gx = Math.floor(((h.dz + halfSpan) / (halfSpan * 2)) * this.gridRes);
      const gy = Math.floor(((h.dy + halfSpan) / (halfSpan * 2)) * this.gridRes);
      if (gx >= 0 && gx < this.gridRes && gy >= 0 && gy < this.gridRes) {
        const idx = gy * this.gridRes + gx;
        gridCellHits[idx] += 1;
        gridCellTemp[idx] += h.temp;
      }
    }

    // ターゲット温度の更新
    for (let i = 0; i < this.temperatures.length; i++) {
      if (gridCellHits[i] > 0) {
        const targetT = gridCellTemp[i] / gridCellHits[i];
        // 対流熱伝達 (受熱)
        const heatTransferCoeff = 4.0 * dt;
        this.temperatures[i] += (targetT - this.temperatures[i]) * Math.min(heatTransferCoeff, 0.8);
        hitCount += gridCellHits[i];
      } else {
        // 自然放熱
        this.temperatures[i] += (this.ambientTemp - this.temperatures[i]) * decayRate;
      }

      if (this.temperatures[i] > maxT) {
        maxT = this.temperatures[i];
      }
      avgT += this.temperatures[i];
    }
    avgT /= this.temperatures.length;

    // 頂点カラーに温度マップを反映
    const activeMesh = (this.targetType === 'head') ? this.hairMesh : this.plateMesh;
    if (activeMesh && activeMesh.geometry.attributes.color && activeMesh.geometry.attributes.position) {
      const colorAttr = activeMesh.geometry.attributes.color;
      const posAttr = activeMesh.geometry.attributes.position;
      const count = colorAttr.count;

      const rotY = (this.targetType === 'head' && this.headMeshGroup) ? this.headMeshGroup.rotation.y : 0;
      const posY = (this.targetType === 'head' && this.headMeshGroup) ? this.headMeshGroup.position.y : 0;
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);

      for (let i = 0; i < count; i++) {
        const lvy = posAttr.getY(i);
        const lvz = posAttr.getZ(i);
        const lvx = posAttr.getX(i);

        const vx = (this.targetType === 'head') ? (lvx * cosR + lvz * sinR) : lvx;
        const vy = (this.targetType === 'head') ? (lvy + posY) : lvy;
        const vz = (this.targetType === 'head') ? (-lvx * sinR + lvz * cosR) : lvz;

        const gx = Math.floor(((vz + halfSpan) / (halfSpan * 2)) * this.gridRes);
        const gy = Math.floor(((vy + halfSpan) / (halfSpan * 2)) * this.gridRes);
        let t = this.ambientTemp;

        if (gx >= 0 && gx < this.gridRes && gy >= 0 && gy < this.gridRes) {
          const gridIdx = gy * this.gridRes + gx;
          const gridT = this.temperatures[gridIdx];
          // 前面(-X)ほど強く受熱
          const exposure = (this.targetType === 'head') ? Math.max(0.15, Math.min(1.0, -vx * 1.1 + 0.3)) : 1.0;
          t = this.ambientTemp + (gridT - this.ambientTemp) * exposure;
        }

        const rgb = TargetModel.getThermalColor(t);
        
        if (this.targetType === 'head') {
          // 毛髪テクスチャ色と熱色をブレンド
          const blend = Math.min(1.0, Math.max(0.0, (t - 30) / 45));
          colorAttr.setXYZ(i, 
            0.22 * (1 - blend) + rgb.r * blend,
            0.13 * (1 - blend) + rgb.g * blend,
            0.09 * (1 - blend) + rgb.b * blend
          );
        } else {
          colorAttr.setXYZ(i, rgb.r, rgb.g, rgb.b);
        }
      }
      colorAttr.needsUpdate = true;
    }

    if (this.targetType === 'head') {
      this._updateHairPhysics(hits, dt, windSpeed);
    }

    return { maxTemp: maxT, avgTemp: avgT, hitCount };
  }

  // 温度カラーマップ（青 20℃ -> 緑 50℃ -> 黄 60℃(ReFa境界) -> 赤 80℃+）
  static getThermalColor(temp) {
    // 20℃ ~ 90℃ の範囲を 0.0 ~ 1.0 に正規化
    const norm = Math.max(0, Math.min(1, (temp - 20) / 70));
    const r = Math.max(0, Math.min(1, 1.5 * norm - 0.5));
    const g = Math.max(0, Math.min(1, 1.0 - Math.abs(norm - 0.5) * 2));
    const b = Math.max(0, Math.min(1, 1.0 - 2.0 * norm));
    return { r, g, b };
  }
}

window.TargetModel = TargetModel;
