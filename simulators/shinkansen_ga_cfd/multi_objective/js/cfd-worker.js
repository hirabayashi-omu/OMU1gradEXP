/**
 * cfd-worker.js
 * バックグラウンドスレッドでトンネル内高速走行CFDを並列実行するWeb Worker
 */

import { buildTrainProfile, rasterizeTrainToGrid } from './geometry.js';
import { TunnelCFDSolver } from './cfd-solver.js';

self.onmessage = function (e) {
    const { taskId, genes, cfdConfig, totalSteps, sorIters, includeField } = e.data;

    try {
        const solver = new TunnelCFDSolver(cfdConfig);
        const profile = buildTrainProfile(genes, cfdConfig.domainLength);
        const chi = rasterizeTrainToGrid(
            profile,
            solver.nx,
            solver.ny,
            solver.dx,
            solver.dy,
            solver.xOffset,
            cfdConfig.extendToOutlet !== false
        );

        solver.initialize(chi);
        const result = solver.runToSteady(totalSteps || 180, sorIters || 3);

        const payload = {
            taskId,
            ok: true,
            result,
            genes: profile.genes,
        };

        if (includeField) {
            const field = solver.getFieldData();
            payload.field = field;
        }

        self.postMessage(payload);
    } catch (err) {
        self.postMessage({
            taskId,
            ok: false,
            error: err.message || String(err),
        });
    }
};
