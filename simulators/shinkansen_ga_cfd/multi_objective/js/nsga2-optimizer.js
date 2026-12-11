/**
 * nsga2-optimizer.js
 * 多目的遺伝的アルゴリズム (NSGA-II: Non-dominated Sorting Genetic Algorithm II)
 * 目的1: トンネル内抗力係数 Cd の最小化
 * 目的2: 先頭車客室座席数 (effectiveSeats) の最大化
 */

import {
    getGeneSpecs,
    clampAndRepairGenes,
    randomGenes,
    buildTrainProfile,
    rasterizeTrainToGrid,
    FRONT_WINDOW_X,
} from './geometry.js';
import { TunnelCFDSolver } from './cfd-solver.js';

/**
 * 形状遺伝子から先頭車の客室確保座席数を算出する
 * N700系先頭車基準: 13列 × 5席 = 65席, シートピッチ 1.04m, 最前列窓位置 x = 10.375m
 */
export function evaluateSeats(genes, options = {}) {
    const baseSeats = options.baseSeats || 65;
    const seatPitch = options.seatPitch || 1.04;
    const seatsPerRow = options.seatsPerRow || 5;
    const minCabinHeight = options.minCabinHeight || 3.58; // 客室快適性維持のための最低屋根高さ [m]

    const prof = buildTrainProfile(genes, 27.35);
    const L = prof.noseLength;

    // 屋根高さが minCabinHeight に達する x 座標を二分探索で求める
    let xUsable = L;
    if (prof.yTop(L) >= minCabinHeight) {
        let lo = 0;
        let hi = L;
        for (let k = 0; k < 24; k++) {
            const mid = 0.5 * (lo + hi);
            if (prof.yTop(mid) >= minCabinHeight) hi = mid;
            else lo = mid;
        }
        xUsable = hi;
    }

    const intrusion = Math.max(0, xUsable - FRONT_WINDOW_X);
    const lostRowsContinuous = intrusion / seatPitch;
    const effectiveSeats = Math.max(15, baseSeats - lostRowsContinuous * seatsPerRow);
    const lostRowsDiscrete = Math.ceil(Math.max(0, intrusion - 1e-4) / seatPitch);
    const discreteSeats = Math.max(15, baseSeats - lostRowsDiscrete * seatsPerRow);

    return {
        xUsable,
        intrusion,
        effectiveSeats,
        discreteSeats,
        seatRetentionPct: (effectiveSeats / baseSeats) * 100,
    };
}

/**
 * 優越関係判定 (最小化問題: obj1 = cd, obj2 = -effectiveSeats)
 * 制約違反がある場合は制約支配 (Constrained-Domination) を適用
 */
function dominates(a, b) {
    if (a.violation > 0 && b.violation > 0) {
        return a.violation < b.violation;
    }
    if (a.violation > 0 && b.violation === 0) return false;
    if (a.violation === 0 && b.violation > 0) return true;

    const betterOrEqual = a.cd <= b.cd && a.effectiveSeats >= b.effectiveSeats;
    const strictlyBetter = a.cd < b.cd || a.effectiveSeats > b.effectiveSeats;
    return betterOrEqual && strictlyBetter;
}

/**
 * 高速非優越ソート (Fast Non-dominated Sort)
 */
function fastNonDominatedSort(pop) {
    const fronts = [[]];
    const S = new Map();
    const n = new Map();

    for (const p of pop) {
        S.set(p, []);
        n.set(p, 0);
        for (const q of pop) {
            if (p === q) continue;
            if (dominates(p, q)) {
                S.get(p).push(q);
            } else if (dominates(q, p)) {
                n.set(p, n.get(p) + 1);
            }
        }
        if (n.get(p) === 0) {
            p.rank = 0;
            fronts[0].push(p);
        }
    }

    let i = 0;
    while (fronts[i].length > 0) {
        const nextFront = [];
        for (const p of fronts[i]) {
            for (const q of S.get(p)) {
                n.set(q, n.get(q) - 1);
                if (n.get(q) === 0) {
                    q.rank = i + 1;
                    nextFront.push(q);
                }
            }
        }
        i++;
        fronts.push(nextFront);
    }
    fronts.pop();
    return fronts;
}

/**
 * 混雑度距離 (Crowding Distance) の計算
 */
function assignCrowdingDistance(front) {
    const l = front.length;
    if (l === 0) return;
    for (const ind of front) ind.crowding = 0;
    if (l <= 2) {
        for (const ind of front) ind.crowding = Infinity;
        return;
    }

    // 目的1: cd (最小化)
    front.sort((a, b) => a.cd - b.cd);
    front[0].crowding = Infinity;
    front[l - 1].crowding = Infinity;
    const cdSpan = Math.max(1e-9, front[l - 1].cd - front[0].cd);
    for (let i = 1; i < l - 1; i++) {
        if (Number.isFinite(front[i].crowding)) {
            front[i].crowding += (front[i + 1].cd - front[i - 1].cd) / cdSpan;
        }
    }

    // 目的2: effectiveSeats (最大化)
    front.sort((a, b) => a.effectiveSeats - b.effectiveSeats);
    front[0].crowding = Infinity;
    front[l - 1].crowding = Infinity;
    const seatSpan = Math.max(1e-9, front[l - 1].effectiveSeats - front[0].effectiveSeats);
    for (let i = 1; i < l - 1; i++) {
        if (Number.isFinite(front[i].crowding)) {
            front[i].crowding += (front[i + 1].effectiveSeats - front[i - 1].effectiveSeats) / seatSpan;
        }
    }
}

export class NSGA2Optimizer {
    constructor(options = {}) {
        this.populationSize = options.populationSize || 20;
        this.maxGenerations = options.maxGenerations || 15;
        this.crossoverRate = options.crossoverRate ?? 0.88;
        this.mutationRate = options.mutationRate ?? 0.20;
        this.minSeatsRequired = options.minSeatsRequired ?? 35;
        this.etaC = 15;
        this.etaM = 20;

        // 多目的GAではノーズ長全範囲 [6.50 .. 16.00] を探索対象にする
        this.geneSpecs = getGeneSpecs(false);
        this.baselineGenes = clampAndRepairGenes(options.baselineGenes, false);
        this.cfdConfig = options.cfdConfig || {};
        this.totalSteps = options.totalSteps || 150;
        this.mgCycles = options.mgCycles || 3;

        this.population = [];
        this.paretoFront = [];
        this.baselineIndividual = null;
        this.running = false;
        this.stopRequested = false;

        this.workers = [];
        this.useWorkers = false;
        this.onProgress = options.onProgress || (() => {});
        this.onGenerationComplete = options.onGenerationComplete || (() => {});
        this.onLog = options.onLog || (() => {});
    }

    initWorkers(count = Math.min(4, navigator.hardwareConcurrency || 4)) {
        this.terminateWorkers();
        if (typeof Worker === 'undefined') {
            this.useWorkers = false;
            return;
        }
        try {
            const url = new URL('./cfd-worker.js', import.meta.url);
            for (let i = 0; i < count; i++) {
                this.workers.push(new Worker(url, { type: 'module' }));
            }
            this.useWorkers = true;
            this.onLog(`並列CFDワーカーを ${count} スレッド起動しました。`);
        } catch {
            this.useWorkers = false;
            this.workers = [];
            this.onLog('Web Workerが利用できないため、非同期メインスレッドCFDモードで実行します。');
        }
    }

    terminateWorkers() {
        for (const w of this.workers) {
            try { w.terminate(); } catch {}
        }
        this.workers = [];
        this.useWorkers = false;
    }

    makeIndividual(id, genes, isBaseline = false) {
        const g = clampAndRepairGenes(genes, false);
        const seatInfo = evaluateSeats(g);
        const violation = Math.max(0, this.minSeatsRequired - seatInfo.effectiveSeats);
        return {
            id,
            genes: g,
            isBaseline,
            evaluated: false,
            cd: Infinity,
            result: null,
            effectiveSeats: seatInfo.effectiveSeats,
            discreteSeats: seatInfo.discreteSeats,
            seatRetentionPct: seatInfo.seatRetentionPct,
            intrusion: seatInfo.intrusion,
            violation,
            rank: 0,
            crowding: 0,
        };
    }

    /**
     * 初期個体群生成: 基準N700 + 65席近傍 + 全ノーズ長範囲への均一分布
     */
    createInitialPopulation() {
        const pop = [];
        pop.push(this.makeIndividual('g0_0', this.baselineGenes, true));

        for (let i = 1; i < this.populationSize; i++) {
            let g;
            if (i < Math.ceil(this.populationSize * 0.3)) {
                // N700系（65席維持）近傍の探索
                g = { ...this.baselineGenes };
                for (const spec of this.geneSpecs) {
                    if (spec.key === 'noseLength') {
                        g.noseLength = 7.5 + Math.random() * 2.87;
                    } else {
                        const span = spec.max - spec.min;
                        g[spec.key] += (Math.random() - 0.5) * 0.5 * span;
                    }
                }
            } else {
                // 全ノーズ長 [6.5 .. 16.0m] を均等にカバーして初期パレート多様性を確保
                g = randomGenes(false);
                const frac = (i - Math.ceil(this.populationSize * 0.3)) /
                    Math.max(1, this.populationSize - Math.ceil(this.populationSize * 0.3));
                g.noseLength = 6.5 + frac * (16.0 - 6.5);
            }
            pop.push(this.makeIndividual(`g0_${i}`, g, false));
        }
        this.population = pop;
    }

    evaluateSingleAsync(ind) {
        return new Promise((resolve) => {
            setTimeout(() => {
                const solver = new TunnelCFDSolver(this.cfdConfig);
                const profile = buildTrainProfile(ind.genes, this.cfdConfig.domainLength);
                const chi = rasterizeTrainToGrid(
                    profile,
                    solver.nx,
                    solver.ny,
                    solver.dx,
                    solver.dy,
                    solver.xOffset,
                    this.cfdConfig.extendToOutlet !== false
                );
                solver.initialize(chi);
                const result = solver.runToSteady(this.totalSteps, this.mgCycles);
                resolve({ result });
            }, 0);
        });
    }

    async evaluatePopulation(pop, genIndex) {
        const pending = pop.filter((ind) => !ind.evaluated);
        if (pending.length === 0) return;

        let completed = pop.length - pending.length;
        const total = pop.length;

        if (this.useWorkers && this.workers.length > 0) {
            let nextIdx = 0;
            const runWorker = (worker) =>
                new Promise((resolve) => {
                    const dispatchNext = () => {
                        if (this.stopRequested || nextIdx >= pending.length) {
                            resolve();
                            return;
                        }
                        const ind = pending[nextIdx++];
                        const taskId = ind.id;

                        const onMsg = (ev) => {
                            if (ev.data.taskId !== taskId) return;
                            worker.removeEventListener('message', onMsg);
                            worker.removeEventListener('error', onErr);
                            if (ev.data.ok) {
                                ind.result = ev.data.result;
                                ind.cd = ev.data.result.cd;
                                ind.evaluated = true;
                            } else {
                                ind.cd = 99.0;
                                ind.evaluated = true;
                            }
                            completed++;
                            this.onProgress({
                                generation: genIndex,
                                completed,
                                total,
                                lastCd: ind.cd,
                                lastSeats: ind.effectiveSeats,
                            });
                            dispatchNext();
                        };

                        const onErr = () => {
                            worker.removeEventListener('message', onMsg);
                            worker.removeEventListener('error', onErr);
                            this.useWorkers = false;
                            resolve();
                        };

                        worker.addEventListener('message', onMsg);
                        worker.addEventListener('error', onErr);
                        worker.postMessage({
                            taskId,
                            genes: ind.genes,
                            cfdConfig: this.cfdConfig,
                            totalSteps: this.totalSteps,
                            sorIters: this.mgCycles,
                            includeField: false,
                        });
                    };
                    dispatchNext();
                });

            await Promise.all(this.workers.map((w) => runWorker(w)));
        }

        for (const ind of pending) {
            if (this.stopRequested) break;
            if (ind.evaluated) continue;
            const { result } = await this.evaluateSingleAsync(ind);
            ind.result = result;
            ind.cd = result.cd;
            ind.evaluated = true;
            completed++;
            this.onProgress({
                generation: genIndex,
                completed,
                total,
                lastCd: ind.cd,
                lastSeats: ind.effectiveSeats,
            });
        }
    }

    /**
     * 混雑比較演算子によるトーナメント選択
     */
    crowdedTournamentSelect(pop) {
        const a = pop[Math.floor(Math.random() * pop.length)];
        const b = pop[Math.floor(Math.random() * pop.length)];
        if (a.rank !== b.rank) return a.rank < b.rank ? a : b;
        if (a.crowding !== b.crowding) return a.crowding > b.crowding ? a : b;
        return Math.random() < 0.5 ? a : b;
    }

    crossoverSBX(p1, p2) {
        if (Math.random() > this.crossoverRate) {
            return [{ ...p1.genes }, { ...p2.genes }];
        }
        const c1 = {};
        const c2 = {};
        const eta = this.etaC;

        for (const spec of this.geneSpecs) {
            const key = spec.key;
            const y1 = p1.genes[key];
            const y2 = p2.genes[key];
            if (Math.random() <= 0.5 && Math.abs(y1 - y2) > 1e-9) {
                const lo = Math.min(y1, y2);
                const hi = Math.max(y1, y2);
                const u = Math.random();
                const beta =
                    u <= 0.5
                        ? Math.pow(2 * u, 1.0 / (eta + 1.0))
                        : Math.pow(1.0 / (2.0 * (1.0 - u)), 1.0 / (eta + 1.0));
                const v1 = 0.5 * ((lo + hi) - beta * (hi - lo));
                const v2 = 0.5 * ((lo + hi) + beta * (hi - lo));
                c1[key] = Math.random() < 0.5 ? v1 : v2;
                c2[key] = Math.random() < 0.5 ? v2 : v1;
            } else {
                c1[key] = y1;
                c2[key] = y2;
            }
        }
        return [clampAndRepairGenes(c1, false), clampAndRepairGenes(c2, false)];
    }

    mutatePolynomial(genes) {
        const out = { ...genes };
        const eta = this.etaM;
        for (const spec of this.geneSpecs) {
            if (Math.random() > this.mutationRate) continue;
            const key = spec.key;
            const y = out[key];
            const yl = spec.min;
            const yu = spec.max;
            const delta1 = (y - yl) / (yu - yl);
            const delta2 = (yu - y) / (yu - yl);
            const u = Math.random();
            const mutPow = 1.0 / (eta + 1.0);
            let deltaq;
            if (u <= 0.5) {
                const xy = 1.0 - delta1;
                const val = 2.0 * u + (1.0 - 2.0 * u) * Math.pow(xy, eta + 1.0);
                deltaq = Math.pow(val, mutPow) - 1.0;
            } else {
                const xy = 1.0 - delta2;
                const val = 2.0 * (1.0 - u) + 2.0 * (u - 0.5) * Math.pow(xy, eta + 1.0);
                deltaq = 1.0 - Math.pow(val, mutPow);
            }
            out[key] = y + deltaq * (yu - yl);
        }
        return clampAndRepairGenes(out, false);
    }

    createOffspring(pop, genIndex) {
        const children = [];
        let idx = 0;
        while (children.length < this.populationSize) {
            const p1 = this.crowdedTournamentSelect(pop);
            const p2 = this.crowdedTournamentSelect(pop);
            const [g1, g2] = this.crossoverSBX(p1, p2);
            children.push(this.makeIndividual(`g${genIndex}_c${idx++}`, this.mutatePolynomial(g1), false));
            if (children.length < this.populationSize) {
                children.push(this.makeIndividual(`g${genIndex}_c${idx++}`, this.mutatePolynomial(g2), false));
            }
        }
        return children;
    }

    async run() {
        this.running = true;
        this.stopRequested = false;
        this.initWorkers();
        this.createInitialPopulation();

        this.onLog(`NSGA-II多目的GA開始: 個体数=${this.populationSize}, 最大世代=${this.maxGenerations}, 最低座席=${this.minSeatsRequired}席`);

        // 世代0評価
        await this.evaluatePopulation(this.population, 0);
        if (!this.stopRequested) {
            this.baselineIndividual = this.population.find((p) => p.isBaseline) || null;
            const fronts = fastNonDominatedSort(this.population);
            fronts.forEach(assignCrowdingDistance);
            this.paretoFront = [...fronts[0]].sort((a, b) => a.effectiveSeats - b.effectiveSeats);
            this.onGenerationComplete(0, this.paretoFront, this.population, this.baselineIndividual);
        }

        for (let gen = 1; gen < this.maxGenerations; gen++) {
            if (this.stopRequested) break;

            const offspring = this.createOffspring(this.population, gen);
            await this.evaluatePopulation(offspring, gen);
            if (this.stopRequested) break;

            // (μ + λ) 統合集団を非優越ソート + 混雑度選択
            const combined = [...this.population, ...offspring];
            const fronts = fastNonDominatedSort(combined);
            const nextPop = [];
            for (const f of fronts) {
                assignCrowdingDistance(f);
                if (nextPop.length + f.length <= this.populationSize) {
                    nextPop.push(...f);
                } else {
                    f.sort((a, b) => b.crowding - a.crowding);
                    const need = this.populationSize - nextPop.length;
                    nextPop.push(...f.slice(0, need));
                    break;
                }
            }

            this.population = nextPop;
            const finalFronts = fastNonDominatedSort(this.population);
            finalFronts.forEach(assignCrowdingDistance);
            this.paretoFront = [...finalFronts[0]].sort((a, b) => a.effectiveSeats - b.effectiveSeats);
            this.onGenerationComplete(gen, this.paretoFront, this.population, this.baselineIndividual);
        }

        this.terminateWorkers();
        this.running = false;
        this.onLog(this.stopRequested ? 'NSGA-IIを停止しました。' : 'NSGA-II 多目的最適化が完了しました。');
    }

    stop() {
        this.stopRequested = true;
    }
}
