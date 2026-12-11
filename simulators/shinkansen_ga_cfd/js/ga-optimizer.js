/**
 * ga-optimizer.js
 * 単目的遺伝的アルゴリズム (Single-Objective GA: 抗力係数 Cd 最小化)
 * - 表現型: 実数値遺伝子 (GENE_SPECS)
 * - 選択: トーナメント選択
 * - 交叉: SBX (Simulated Binary Crossover)
 * - 突然変異: 多項式突然変異 (Polynomial Mutation)
 * - エリート保存戦略 (Elitism)
 * - 並列CFD評価: Web Workerプール (file://等でWorker不可時は非同期メインスレッドに自動フォールバック)
 */

import { getGeneSpecs, clampAndRepairGenes, randomGenes, buildTrainProfile, rasterizeTrainToGrid } from './geometry.js';
import { TunnelCFDSolver } from './cfd-solver.js';

export class SingleObjectiveGA {
    constructor(options = {}) {
        this.populationSize = options.populationSize || 16;
        this.maxGenerations = options.maxGenerations || 20;
        this.crossoverRate = options.crossoverRate ?? 0.85;
        this.mutationRate = options.mutationRate ?? 0.18;
        this.elitismCount = options.elitismCount || 2;
        this.tournamentSize = options.tournamentSize || 3;
        this.etaC = 15; // SBX分布指数
        this.etaM = 20; // 多項式突然変異分布指数
        this.keepCeiling = options.keepCeiling !== false;
        this.geneSpecs = getGeneSpecs(this.keepCeiling);

        this.baselineGenes = clampAndRepairGenes(options.baselineGenes, this.keepCeiling);
        this.cfdConfig = options.cfdConfig || {};
        this.totalSteps = options.totalSteps || 180;
        this.sorIters = options.sorIters || 3;

        this.generation = 0;
        this.population = [];
        this.history = []; // { gen, bestCd, meanCd, worstCd, bestGenes, baselineCd }
        this.baselineResult = null;
        this.bestIndividual = null;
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
                const w = new Worker(url, { type: 'module' });
                this.workers.push(w);
            }
            this.useWorkers = true;
            this.onLog(`並列CFDワーカーを ${count} スレッド起動しました。`);
        } catch (err) {
            this.useWorkers = false;
            this.workers = [];
            this.onLog('Web Workerが利用できない環境のため、非同期メインスレッドCFDモードで実行します。');
        }
    }

    terminateWorkers() {
        for (const w of this.workers) {
            try { w.terminate(); } catch {}
        }
        this.workers = [];
        this.useWorkers = false;
    }

    /**
     * 初期個体群を生成（ベースライン + 摂動 + 多様ランダム）
     */
    createInitialPopulation() {
        const pop = [];
        // 0番目は必ずDXFベースライン形状
        pop.push({
            id: `g0_0`,
            genes: { ...this.baselineGenes },
            isBaseline: true,
            evaluated: false,
            cd: Infinity,
            result: null,
        });

        for (let i = 1; i < this.populationSize; i++) {
            let genes;
            if (i < Math.ceil(this.populationSize * 0.45)) {
                // ベースライン近傍摂動
                genes = { ...this.baselineGenes };
                for (const spec of this.geneSpecs) {
                    const span = spec.max - spec.min;
                    genes[spec.key] += (Math.random() - 0.5) * 0.45 * span;
                }
                genes = clampAndRepairGenes(genes, this.keepCeiling);
            } else {
                // 全探索空間からランダム生成
                genes = randomGenes(this.keepCeiling);
            }
            pop.push({
                id: `g0_${i}`,
                genes,
                isBaseline: false,
                evaluated: false,
                cd: Infinity,
                result: null,
            });
        }
        this.population = pop;
    }

    /**
     * 単一個体のCFD評価 (Workerまたはメインスレッド非同期)
     */
    evaluateSingleAsync(ind, includeField = false) {
        if (this.useWorkers && this.workers.length > 0) {
            return null; // プール側で一括処理
        }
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
                const result = solver.runToSteady(this.totalSteps, this.sorIters);
                const field = includeField ? solver.getFieldData() : null;
                resolve({ result, field });
            }, 0);
        });
    }

    /**
     * 個体群の未評価個体を並列CFD評価
     */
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
                            });
                            dispatchNext();
                        };

                        const onErr = () => {
                            worker.removeEventListener('message', onMsg);
                            worker.removeEventListener('error', onErr);
                            // Worker失敗時はメインスレッドフォールバック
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
                            sorIters: this.sorIters,
                            includeField: false,
                        });
                    };
                    dispatchNext();
                });

            await Promise.all(this.workers.map((w) => runWorker(w)));
        }

        // もしWorkerがフォールバックされたか使えない場合、残りを非同期実行
        for (const ind of pending) {
            if (this.stopRequested) break;
            if (ind.evaluated) continue;
            const { result } = await this.evaluateSingleAsync(ind, false);
            ind.result = result;
            ind.cd = result.cd;
            ind.evaluated = true;
            completed++;
            this.onProgress({
                generation: genIndex,
                completed,
                total,
                lastCd: ind.cd,
            });
        }
    }

    tournamentSelect(pop) {
        let best = null;
        for (let k = 0; k < this.tournamentSize; k++) {
            const idx = Math.floor(Math.random() * pop.length);
            const cand = pop[idx];
            if (!best || cand.cd < best.cd) {
                best = cand;
            }
        }
        return best;
    }

    /**
     * SBX (Simulated Binary Crossover)
     */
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
        return [clampAndRepairGenes(c1, this.keepCeiling), clampAndRepairGenes(c2, this.keepCeiling)];
    }

    /**
     * 多項式突然変異 (Polynomial Mutation)
     */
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
        return clampAndRepairGenes(out, this.keepCeiling);
    }

    /**
     * 次世代個体の生成
     */
    reproduce(sortedPop, nextGenIndex) {
        const nextPop = [];
        // エリート保存
        for (let i = 0; i < Math.min(this.elitismCount, sortedPop.length); i++) {
            const elite = sortedPop[i];
            nextPop.push({
                id: `g${nextGenIndex}_${i}`,
                genes: { ...elite.genes },
                isBaseline: elite.isBaseline,
                evaluated: true,
                cd: elite.cd,
                result: elite.result,
            });
        }

        let idx = nextPop.length;
        while (nextPop.length < this.populationSize) {
            const p1 = this.tournamentSelect(sortedPop);
            const p2 = this.tournamentSelect(sortedPop);
            const [g1, g2] = this.crossoverSBX(p1, p2);
            const m1 = this.mutatePolynomial(g1);
            nextPop.push({
                id: `g${nextGenIndex}_${idx++}`,
                genes: m1,
                isBaseline: false,
                evaluated: false,
                cd: Infinity,
                result: null,
            });
            if (nextPop.length < this.populationSize) {
                const m2 = this.mutatePolynomial(g2);
                nextPop.push({
                    id: `g${nextGenIndex}_${idx++}`,
                    genes: m2,
                    isBaseline: false,
                    evaluated: false,
                    cd: Infinity,
                    result: null,
                });
            }
        }
        return nextPop;
    }

    /**
     * GA最適化ループの実行
     */
    async run() {
        this.running = true;
        this.stopRequested = false;
        this.generation = 0;
        this.history = [];
        this.initWorkers();
        this.createInitialPopulation();

        this.onLog(`単目的GA開始: 個体数=${this.populationSize}, 最大世代=${this.maxGenerations}, 速度=${this.cfdConfig.speedKmh} km/h`);

        for (let gen = 0; gen < this.maxGenerations; gen++) {
            if (this.stopRequested) break;
            this.generation = gen;

            await this.evaluatePopulation(this.population, gen);
            if (this.stopRequested) break;

            const sorted = [...this.population].sort((a, b) => a.cd - b.cd);
            if (gen === 0) {
                const base = this.population.find((p) => p.isBaseline);
                if (base) this.baselineResult = base.result;
            }

            this.bestIndividual = sorted[0];
            const cds = sorted.map((p) => p.cd);
            const meanCd = cds.reduce((a, b) => a + b, 0) / cds.length;

            const record = {
                gen,
                bestCd: sorted[0].cd,
                meanCd,
                worstCd: sorted[sorted.length - 1].cd,
                bestGenes: { ...sorted[0].genes },
                bestResult: sorted[0].result,
                baselineCd: this.baselineResult ? this.baselineResult.cd : sorted[0].cd,
            };
            this.history.push(record);

            this.onGenerationComplete(record, sorted);

            if (gen < this.maxGenerations - 1) {
                this.population = this.reproduce(sorted, gen + 1);
            }
        }

        this.terminateWorkers();
        this.running = false;
        this.onLog(this.stopRequested ? '最適化を停止しました。' : '単目的GA最適化が完了しました。');
    }

    stop() {
        this.stopRequested = true;
    }
}
