/**
 * geometry.js
 * 新幹線先頭形状のパラメトリック生成、工学的制約、およびCFD格子への埋め込み境界（体積率χ）生成。
 * - 先頭連結器カバー部 (x = 0 .. 1.05 m) は連結器の厚み確保のため曲率・形状を完全固定。
 * - カバー後方 (x > 1.05 m) から一般部屋根接続部までを単調Hermiteスプラインで最適化。
 */

export const FRONT_WINDOW_X = 10.375;     // 一番前の客席窓の開始位置 [m] (これ以降は天井高さ3.706mを絶対保持)
export const NOSE_MAX_CONSTRAINED = 10.37;
export const NOSE_MAX_UNCONSTRAINED = 16.00;
export const COUPLER_COVER_LEN = 1.05;    // 連結器収納先頭カバー長さ [m] (曲率固定区間)
export const COUPLER_TIP_HEIGHT = 0.85;   // 先端高さ [m] (固定)
export const COUPLER_END_TOP_Y = 1.88;    // 先頭カバー後端の上面高さ [m] (固定)
export const TRAIN_BODY_HEIGHT = 3.706;   // 一般部屋根高さ (レール面基準) [m]
export const TRAIN_FLOOR_HEIGHT = 0.380;  // 床下・台車スカート下端 [m]
export const TRAIN_CAR_LENGTH = 27.35;    // 先頭車全長 [m]

export function getGeneSpecs(keepCeiling = true) {
    return [
        { key: 'noseLength', label: 'ノーズ長 L_nose [m]', min: 6.50, max: keepCeiling ? NOSE_MAX_CONSTRAINED : NOSE_MAX_UNCONSTRAINED, step: 0.02, unit: 'm' },
        { key: 'h1',         label: 'ノーズ高さ h1 (20%)', min: 0.05, max: 0.65, step: 0.01, unit: '' },
        { key: 'h2',         label: 'ノーズ高さ h2 (45%)', min: 0.20, max: 0.85, step: 0.01, unit: '' },
        { key: 'h3',         label: 'ノーズ高さ h3 (70%)', min: 0.45, max: 0.96, step: 0.01, unit: '' },
        { key: 'h4',         label: 'ノーズ高さ h4 (88%)', min: 0.72, max: 1.00, step: 0.01, unit: '' },
    ];
}

export const GENE_SPECS = getGeneSpecs(true);

/**
 * 遺伝子オブジェクトの制約クランプと単調性保証
 */
export function clampAndRepairGenes(raw, keepCeiling = true) {
    const specs = getGeneSpecs(keepCeiling);
    const g = {};
    for (const spec of specs) {
        const val = raw[spec.key] !== undefined ? Number(raw[spec.key]) : 0.5 * (spec.min + spec.max);
        g[spec.key] = Math.max(spec.min, Math.min(spec.max, val));
    }
    // 屋根プロファイルの単調非減少性を保証（凹みや非物理的折れ曲がりを防止）
    g.h2 = Math.max(g.h2, g.h1 + 0.05);
    g.h3 = Math.max(g.h3, g.h2 + 0.04);
    g.h4 = Math.max(g.h4, g.h3 + 0.02);
    for (const spec of specs) {
        g[spec.key] = Math.max(spec.min, Math.min(spec.max, g[spec.key]));
    }
    return g;
}

/**
 * ランダムな個体遺伝子を生成
 */
export function randomGenes(keepCeiling = true) {
    const specs = getGeneSpecs(keepCeiling);
    const g = {};
    for (const spec of specs) {
        g[spec.key] = spec.min + Math.random() * (spec.max - spec.min);
    }
    return clampAndRepairGenes(g, keepCeiling);
}

/**
 * 単調Hermite (PCHIP風) 補間評価
 */
function evalMonotoneSpline(xs, ys, x, initSlope = null) {
    const n = xs.length;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];

    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;

    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;

    const slope = (idx) => {
        if (idx === 0) return initSlope !== null ? initSlope : (ys[1] - ys[0]) / (xs[1] - xs[0]);
        if (idx === n - 1) return 0.0; // 車体接続部でC1連続 (傾き0)
        const d0 = (ys[idx] - ys[idx - 1]) / (xs[idx] - xs[idx - 1]);
        const d1 = (ys[idx + 1] - ys[idx]) / (xs[idx + 1] - xs[idx]);
        if (d0 * d1 <= 0) return 0;
        return (2 * d0 * d1) / (d0 + d1);
    };

    const m0 = slope(i);
    const m1 = slope(i + 1);

    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;

    return h00 * ys[i] + h10 * h * m0 + h01 * ys[i + 1] + h11 * h * m1;
}

/**
 * 遺伝子から新幹線形状の上面・下面プロファイル関数 yTop(x), yBot(x) を生成。
 * 先頭カバー部 [0, COUPLER_COVER_LEN] は連結器厚み確保のため曲率完全固定。
 */
export function buildTrainProfile(genes, totalLength = 27.35) {
    const g = clampAndRepairGenes(genes, false);
    const L = g.noseLength;
    const xc = COUPLER_COVER_LEN;
    const yTip = COUPLER_TIP_HEIGHT;
    const yc = COUPLER_END_TOP_Y;
    const H = TRAIN_BODY_HEIGHT;
    const F = TRAIN_FLOOR_HEIGHT;

    // 先頭カバー終端での接線勾配 (y = yTip + (yc - yTip)*(x/xc)^0.42 の x=xc での微分)
    const coverEndSlope = (0.42 * (yc - yTip)) / xc;

    const bodyNoseSpanX = L - xc;
    const spanY = H - yc;
    const ctrlX = [
        xc,
        xc + 0.20 * bodyNoseSpanX,
        xc + 0.45 * bodyNoseSpanX,
        xc + 0.70 * bodyNoseSpanX,
        xc + 0.88 * bodyNoseSpanX,
        L,
    ];
    const ctrlY = [
        yc,
        yc + g.h1 * spanY,
        yc + g.h2 * spanY,
        yc + g.h3 * spanY,
        yc + g.h4 * spanY,
        H,
    ];

    function yTop(x) {
        if (x <= 0) return yTip;
        if (x <= xc) {
            // 連結器先頭カバー固定曲率
            return yTip + (yc - yTip) * Math.pow(x / xc, 0.42);
        }
        if (x >= L) return H;
        return evalMonotoneSpline(ctrlX, ctrlY, x, coverEndSlope);
    }

    function yBot(x) {
        if (x <= 0) return yTip;
        if (x >= xc) return F;
        // 連結器先頭カバー下面固定曲率
        return yTip - (yTip - F) * Math.sqrt(x / xc);
    }

    const topPts = [];
    const botPts = [];
    const nNose = 52;
    for (let i = 0; i <= nNose; i++) {
        const theta = (Math.PI * 0.5 * i) / nNose;
        const x = L * (1 - Math.cos(theta));
        topPts.push({ x, y: yTop(x) });
        botPts.push({ x, y: yBot(x) });
    }
    if (totalLength > L) {
        topPts.push({ x: totalLength, y: H });
        botPts.push({ x: totalLength, y: F });
    }

    return {
        genes: g,
        noseLength: L,
        totalLength,
        yTop,
        yBot,
        topPts,
        botPts,
    };
}

/**
 * 2D直交スタガード格子上に新幹線形状の固体体積率 χ(i,j) ∈ [0, 1] を生成。
 */
export function rasterizeTrainToGrid(profile, nx, ny, dx, dy, xOffset, extendToOutlet = true) {
    const chi = new Float32Array(nx * ny);
    const domainLen = nx * dx;
    const xEnd = extendToOutlet ? domainLen + dx : xOffset + profile.totalLength;
    const sub = 4;
    const invSub2 = 1.0 / (sub * sub);

    for (let j = 0; j < ny; j++) {
        const yCell0 = j * dy;
        if (yCell0 > TRAIN_BODY_HEIGHT + dy || yCell0 + dy < TRAIN_FLOOR_HEIGHT - dy) {
            continue;
        }
        for (let i = 0; i < nx; i++) {
            const xCell0 = i * dx;
            if (xCell0 + dx < xOffset || xCell0 > xEnd) {
                continue;
            }
            let solidHits = 0;
            for (let sy = 0; sy < sub; sy++) {
                const y = yCell0 + ((sy + 0.5) / sub) * dy;
                for (let sx = 0; sx < sub; sx++) {
                    const x = xCell0 + ((sx + 0.5) / sub) * dx;
                    const xt = x - xOffset;
                    if (xt >= 0 && x <= xEnd) {
                        const yt = profile.yTop(xt);
                        const yb = profile.yBot(xt);
                        if (y >= yb && y <= yt) {
                            solidHits++;
                        }
                    }
                }
            }
            chi[j * nx + i] = solidHits * invSub2;
        }
    }

    return chi;
}
