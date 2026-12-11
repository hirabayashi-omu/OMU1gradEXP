/**
 * dxf-parser.js
 * ty21ky_3.dxf (N700系新幹線側面CAD図面) から抽出した基準形状データと、
 * ブラウザ上で任意の .dxf ファイルをパースして先頭車両外郭を抽出するパーサー。
 */

export const BASELINE_N700_SPEC = {
    name: 'N700系 (ty21ky_3.dxf 基準形状)',
    carLength: 27.35,       // 先頭車全長 [m]
    bodyHeight: 3.706,      // 一般部屋根高さ (レール面基準) [m]
    floorHeight: 0.38,      // 床下・スカート基準高さ [m]
    noseLength: 10.37,      // 先頭ノーズ長 [m] (最前列客席窓 x=10.375m まで)
    // DXFから抽出したN700系先頭車の基準パラメータ
    // 先頭カバー (x=0..1.05m) は連結器厚み確保のため固定曲率
    // h1..h4 はカバー後端〜ノーズ後端区間の [20%, 45%, 70%, 88%] における高さ比率
    genes: {
        noseLength: 10.37,  // ノーズ長 L_nose [m]
        h1: 0.34,           // 20%位置の高さ比率
        h2: 0.62,           // 45%位置の高さ比率
        h3: 0.85,           // 70%位置の高さ比率
        h4: 0.96,           // 88%位置の高さ比率
    },
    // DXF実測の正規化プロファイル点 (x[m], y_upper[m], y_lower[m])
    dxfRawProfile: [
        { x: 0.00, yTop: 1.05, yBot: 0.64 },
        { x: 0.25, yTop: 1.62, yBot: 0.50 },
        { x: 0.50, yTop: 1.84, yBot: 0.42 },
        { x: 1.00, yTop: 1.98, yBot: 0.36 },
        { x: 2.00, yTop: 2.22, yBot: 0.35 },
        { x: 3.50, yTop: 2.64, yBot: 0.35 },
        { x: 4.50, yTop: 2.86, yBot: 0.35 },
        { x: 5.50, yTop: 3.15, yBot: 0.36 },
        { x: 6.80, yTop: 3.46, yBot: 0.38 },
        { x: 8.20, yTop: 3.58, yBot: 0.38 },
        { x: 9.50, yTop: 3.66, yBot: 0.38 },
        { x: 10.50, yTop: 3.706, yBot: 0.38 },
        { x: 27.35, yTop: 3.706, yBot: 0.38 },
    ],
};

/**
 * テキスト形式のDXFファイルをパースして、LINEとARCエンティティを抽出し、
 * 先頭車両の物理寸法（m単位）および外郭プロファイルを返す。
 */
export function parseDXFText(dxfText) {
    const rawLines = dxfText.split(/\r?\n/);
    const pairs = [];
    for (let i = 0; i < rawLines.length - 1; i += 2) {
        pairs.push([rawLines[i].trim(), rawLines[i + 1].trim()]);
    }

    let inEntities = false;
    const entities = [];
    let current = null;

    for (const [code, val] of pairs) {
        if (code === '2' && val === 'ENTITIES') {
            inEntities = true;
            continue;
        }
        if (inEntities && code === '0' && val === 'ENDSEC') {
            if (current) entities.push(current);
            break;
        }
        if (inEntities) {
            if (code === '0') {
                if (current) entities.push(current);
                current = { type: val };
            } else if (current) {
                current[code] = val;
            }
        }
    }

    // 下段先頭車領域 (または全体バウンディングボックスから左端車両を検出)
    const samplePts = [];
    const cadRawLines = [];
    const cadRawArcs = [];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

    for (const e of entities) {
        if (e.type === 'LINE') {
            const x1 = parseFloat(e['10']), y1 = parseFloat(e['20']);
            const x2 = parseFloat(e['11']), y2 = parseFloat(e['21']);
            if ([x1, y1, x2, y2].some(Number.isNaN)) continue;
            // ty21ky_3.dxf の下段先頭車相当の領域フィルタ (y in [150, 4800], x in [200, 29000])
            if (Math.min(x1, x2) >= 200 && Math.max(x1, x2) <= 29000 &&
                Math.min(y1, y2) >= 150 && Math.max(y1, y2) <= 4800) {
                cadRawLines.push([x1, y1, x2, y2]);
                for (let s = 0; s <= 6; s++) {
                    const f = s / 6;
                    const x = x1 + f * (x2 - x1);
                    const y = y1 + f * (y2 - y1);
                    samplePts.push({ x, y });
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        } else if (e.type === 'ARC') {
            const cx = parseFloat(e['10']), cy = parseFloat(e['20']), r = parseFloat(e['40']);
            let a1 = parseFloat(e['50']), a2 = parseFloat(e['51']);
            if ([cx, cy, r, a1, a2].some(Number.isNaN)) continue;
            const a2Adj = a2 < a1 ? a2 + 360 : a2;
            const midRad = ((0.5 * (a1 + a2Adj)) * Math.PI) / 180;
            const mx = cx + r * Math.cos(midRad);
            const my = cy + r * Math.sin(midRad);
            if (mx >= 200 && mx <= 29000 && my >= 150 && my <= 4800) {
                cadRawArcs.push([cx, cy, r, a1, a2]);
                for (let s = 0; s <= 12; s++) {
                    const ang = ((a1 + (a2Adj - a1) * (s / 12)) * Math.PI) / 180;
                    const x = cx + r * Math.cos(ang);
                    const y = cy + r * Math.sin(ang);
                    samplePts.push({ x, y });
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
    }

    if (samplePts.length < 20) {
        throw new Error('DXFから有効な先頭車両エンティティを抽出できませんでした。');
    }

    // mm -> m 変換 (単位がmmと推定される場合)
    const scale = (maxX - minX) > 1000 ? 0.001 : 1.0;
    const xOrigin = minX;
    const yRail = minY;

    const normPts = samplePts.map(p => ({
        x: (p.x - xOrigin) * scale,
        y: (p.y - yRail) * scale,
    }));

    const cadLines = cadRawLines.map(([x1, y1, x2, y2]) => [
        (x1 - xOrigin) * scale,
        (y1 - yRail) * scale,
        (x2 - xOrigin) * scale,
        (y2 - yRail) * scale,
    ]);
    const cadArcs = cadRawArcs.map(([cx, cy, r, a1, a2]) => [
        (cx - xOrigin) * scale,
        (cy - yRail) * scale,
        r * scale,
        a1,
        a2,
    ]);

    const lengthM = (maxX - minX) * scale;
    const heightM = (maxY - minY) * scale;

    return {
        entityCount: entities.length,
        sampleCount: normPts.length,
        lengthM,
        heightM,
        normPts,
        cadLines,
        cadArcs,
    };
}
