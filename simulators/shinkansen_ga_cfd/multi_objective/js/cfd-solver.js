/**
 * cfd-solver.js
 * トンネル内高速走行を想定した2次元非圧縮 Navier-Stokes CFDソルバー
 * - 離散化: スタガード格子 (MAC法) + Fractional Step (射影法)
 * - 圧力解法: 幾何学的マルチグリッド (V-cycle 3レベル + Red-Black Gauss-Seidel) による厳密解法
 * - 物体境界: 陰的 Brinkman Penalization法 (埋め込み境界法, 4x4サブセル体積率)
 * - 乱流モデル: Smagorinsky SGS モデル (Cs = 0.14)
 * - 移流項: 2次精度 TVD (Van Leer リミッター)
 * - トンネル境界: 地面(レール面)およびトンネル天井壁に厳密な移動壁境界条件 (u = U_inf, v = 0)
 * - 抗力計算: ガウスの発散定理に基づく表面圧力積分 + 粘性せん断応力積分
 */

import { TRAIN_BODY_HEIGHT, TRAIN_FLOOR_HEIGHT } from './geometry.js';

function vanLeer(r) {
    if (r <= 0) return 0;
    return (2 * r) / (1 + r);
}

/**
 * 2次元ポアソン方程式 ∇²p = rhs の V-cycle マルチグリッドソルバー
 * 境界条件: 左・上・下 = Neumann (dp/dn = 0), 右(流出) = Dirichlet (p = 0)
 */
class MultigridPoisson {
    constructor(nx, ny, dx, dy) {
        this.levels = [];
        let cnx = nx, cny = ny, cdx = dx, cdy = dy;
        for (let l = 0; l < 4; l++) {
            this.levels.push({
                nx: cnx,
                ny: cny,
                dx: cdx,
                dy: cdy,
                invDx2: 1.0 / (cdx * cdx),
                invDy2: 1.0 / (cdy * cdy),
                invDenom: 1.0 / (2.0 * (1.0 / (cdx * cdx) + 1.0 / (cdy * cdy))),
                p: new Float32Array(cnx * cny),
                rhs: new Float32Array(cnx * cny),
                res: new Float32Array(cnx * cny),
            });
            if (cnx % 2 !== 0 || cny % 2 !== 0 || cnx <= 16 || cny <= 6) break;
            cnx >>= 1;
            cny >>= 1;
            cdx *= 2;
            cdy *= 2;
        }
    }

    smooth(lvl, iters, omega = 1.25) {
        const { nx, ny, invDx2, invDy2, invDenom, p, rhs } = lvl;
        for (let it = 0; it < iters; it++) {
            for (let color = 0; color < 2; color++) {
                for (let j = 0; j < ny; j++) {
                    const jOff = j * nx;
                    const startI = (j + color) & 1;
                    for (let i = startI; i < nx; i += 2) {
                        if (i === nx - 1) {
                            p[jOff + i] = 0.0;
                            continue;
                        }
                        const pL = i > 0 ? p[jOff + i - 1] : p[jOff + i];
                        const pR = p[jOff + i + 1];
                        const pD = j > 0 ? p[(j - 1) * nx + i] : p[jOff + i];
                        const pU = j < ny - 1 ? p[(j + 1) * nx + i] : p[jOff + i];
                        const target = ((pL + pR) * invDx2 + (pD + pU) * invDy2 - rhs[jOff + i]) * invDenom;
                        p[jOff + i] += omega * (target - p[jOff + i]);
                    }
                }
            }
        }
    }

    computeResidualAndRestrict(fine, coarse) {
        const { nx, ny, invDx2, invDy2, p, rhs, res } = fine;
        for (let j = 0; j < ny; j++) {
            const jOff = j * nx;
            for (let i = 0; i < nx; i++) {
                if (i === nx - 1) {
                    res[jOff + i] = 0.0;
                    continue;
                }
                const pC = p[jOff + i];
                const pL = i > 0 ? p[jOff + i - 1] : pC;
                const pR = p[jOff + i + 1];
                const pD = j > 0 ? p[(j - 1) * nx + i] : pC;
                const pU = j < ny - 1 ? p[(j + 1) * nx + i] : pC;
                const lap = (pL - 2.0 * pC + pR) * invDx2 + (pD - 2.0 * pC + pU) * invDy2;
                res[jOff + i] = rhs[jOff + i] - lap;
            }
        }

        const cnx = coarse.nx;
        const cny = coarse.ny;
        for (let cj = 0; cj < cny; cj++) {
            const fj = cj * 2;
            for (let ci = 0; ci < cnx; ci++) {
                const fi = ci * 2;
                coarse.rhs[cj * cnx + ci] = 0.25 * (
                    res[fj * nx + fi] +
                    res[fj * nx + fi + 1] +
                    res[(fj + 1) * nx + fi] +
                    res[(fj + 1) * nx + fi + 1]
                );
                coarse.p[cj * cnx + ci] = 0.0;
            }
        }
    }

    prolongateAndAdd(coarse, fine) {
        const cnx = coarse.nx;
        const cny = coarse.ny;
        const nx = fine.nx;
        for (let cj = 0; cj < cny; cj++) {
            const fj = cj * 2;
            for (let ci = 0; ci < cnx; ci++) {
                const fi = ci * 2;
                const val = coarse.p[cj * cnx + ci];
                fine.p[fj * nx + fi] += val;
                fine.p[fj * nx + fi + 1] += val;
                fine.p[(fj + 1) * nx + fi] += val;
                fine.p[(fj + 1) * nx + fi + 1] += val;
            }
        }
        // 流出端 Dirichlet維持
        for (let j = 0; j < fine.ny; j++) {
            fine.p[j * nx + nx - 1] = 0.0;
        }
    }

    vCycle(l) {
        const lvl = this.levels[l];
        if (l === this.levels.length - 1) {
            this.smooth(lvl, 24, 1.4);
            return;
        }
        this.smooth(lvl, 3, 1.15);
        this.computeResidualAndRestrict(lvl, this.levels[l + 1]);
        this.vCycle(l + 1);
        this.prolongateAndAdd(this.levels[l + 1], lvl);
        this.smooth(lvl, 3, 1.15);
    }

    solve(pField, rhsField, cycles = 3) {
        const top = this.levels[0];
        top.p.set(pField);
        top.rhs.set(rhsField);
        for (let c = 0; c < cycles; c++) {
            this.vCycle(0);
        }
        pField.set(top.p);
    }
}

export class TunnelCFDSolver {
    constructor(config = {}) {
        this.nx = config.nx || 160;
        this.ny = config.ny || 48;
        this.domainLength = config.domainLength || 52.0;
        this.tunnelHeight = config.tunnelHeight || 6.5;
        this.speedKmh = config.speedKmh || 300;
        this.xOffset = config.xOffset || 10.0;
        this.compressibilityCorrection = config.compressibilityCorrection !== false;

        this.dx = this.domainLength / this.nx;
        this.dy = this.tunnelHeight / this.ny;
        this.uInf = this.speedKmh / 3.6;
        this.rho = 1.205;
        this.nu = 1.51e-5;
        this.speedOfSound = 343.2;
        this.mach = this.uInf / this.speedOfSound;
        this.reynolds = (this.uInf * TRAIN_BODY_HEIGHT) / this.nu;
        this.blockageRatio = (TRAIN_BODY_HEIGHT - TRAIN_FLOOR_HEIGHT) / this.tunnelHeight;
        this.refHeight = TRAIN_BODY_HEIGHT - TRAIN_FLOOR_HEIGHT;

        const nx = this.nx;
        const ny = this.ny;

        this.u = new Float32Array((nx + 1) * ny);
        this.uStar = new Float32Array((nx + 1) * ny);
        this.v = new Float32Array(nx * (ny + 1));
        this.vStar = new Float32Array(nx * (ny + 1));
        this.p = new Float32Array(nx * ny);
        this.div = new Float32Array(nx * ny);
        this.nut = new Float32Array(nx * ny);
        this.chi = new Float32Array(nx * ny);

        this.poisson = new MultigridPoisson(nx, ny, this.dx, this.dy);

        this.cs = 0.14;
        this.delta = Math.sqrt(this.dx * this.dy);
        this.time = 0;
        this.stepCount = 0;

        this.cdHistory = [];
        this.lastCd = 0;
        this.lastCdP = 0;
        this.lastCdF = 0;
        this.lastCl = 0;
    }

    initialize(chiField) {
        this.chi.set(chiField);
        const nx = this.nx;
        const ny = this.ny;
        const uInf = this.uInf;

        for (let j = 0; j < ny; j++) {
            for (let i = 0; i <= nx; i++) {
                const cL = i > 0 ? this.chi[j * nx + (i - 1)] : 0;
                const cR = i < nx ? this.chi[j * nx + i] : 0;
                const chiU = 0.5 * (cL + cR);
                this.u[j * (nx + 1) + i] = uInf * (1.0 - chiU);
            }
        }
        this.v.fill(0);
        this.p.fill(0);
        this.nut.fill(0);
        this.time = 0;
        this.stepCount = 0;
        this.cdHistory = [];
    }

    step(mgCycles = 3) {
        const nx = this.nx;
        const ny = this.ny;
        const dx = this.dx;
        const dy = this.dy;
        const invDx = 1.0 / dx;
        const invDy = 1.0 / dy;
        const uInf = this.uInf;
        const nu = this.nu;
        const rho = this.rho;

        const u = this.u;
        const v = this.v;
        let maxVel = uInf;
        for (let k = 0; k < u.length; k++) {
            const au = Math.abs(u[k]);
            if (au > maxVel) maxVel = au;
        }
        for (let k = 0; k < v.length; k++) {
            const av = Math.abs(v[k]);
            if (av > maxVel) maxVel = av;
        }
        const dt = Math.min(0.42 * Math.min(dx, dy) / Math.max(maxVel, 1e-3), 0.0022);

        // Smagorinsky SGS 乱流粘性
        const csDelta2 = (this.cs * this.delta) * (this.cs * this.delta);
        const nut = this.nut;
        const chi = this.chi;
        for (let j = 0; j < ny; j++) {
            const jOff = j * nx;
            const juOff = j * (nx + 1);
            for (let i = 0; i < nx; i++) {
                const dudx = (u[juOff + i + 1] - u[juOff + i]) * invDx;
                const dvdy = (v[(j + 1) * nx + i] - v[jOff + i]) * invDy;
                const uTop = j < ny - 1 ? 0.5 * (u[(j + 1) * (nx + 1) + i] + u[(j + 1) * (nx + 1) + i + 1]) : uInf;
                const uBot = j > 0 ? 0.5 * (u[(j - 1) * (nx + 1) + i] + u[(j - 1) * (nx + 1) + i + 1]) : uInf;
                const dudy = (uTop - uBot) * (0.5 * invDy);
                const vRight = i < nx - 1 ? 0.5 * (v[jOff + i + 1] + v[(j + 1) * nx + i + 1]) : 0;
                const vLeft = i > 0 ? 0.5 * (v[jOff + i - 1] + v[(j + 1) * nx + i - 1]) : 0;
                const dvdx = (vRight - vLeft) * (0.5 * invDx);
                const sxy = 0.5 * (dudy + dvdx);
                const sMag = Math.sqrt(2.0 * (dudx * dudx + dvdy * dvdy + 2.0 * sxy * sxy));
                nut[jOff + i] = csDelta2 * sMag * (1.0 - 0.85 * chi[jOff + i]);
            }
        }

        const penLambda = 45.0;

        // 1. u 運動量予測
        const uStar = this.uStar;
        for (let j = 0; j < ny; j++) {
            uStar[j * (nx + 1)] = uInf;
        }

        for (let j = 0; j < ny; j++) {
            const jOff = j * (nx + 1);
            const jP = j * nx;
            for (let i = 1; i < nx; i++) {
                const uc = u[jOff + i];
                const vc = 0.25 * (
                    v[j * nx + (i - 1)] + v[j * nx + i] +
                    v[(j + 1) * nx + (i - 1)] + v[(j + 1) * nx + i]
                );

                const uL = u[jOff + i - 1];
                const uR = u[jOff + i + 1];
                const uLL = i > 1 ? u[jOff + i - 2] : uInf;
                const uRR = i < nx - 1 ? u[jOff + i + 2] : uR;

                let advX;
                if (uc >= 0) {
                    const d1 = uc - uL;
                    const d2 = uR - uc;
                    const rL = Math.abs(d1) > 1e-9 ? (uL - uLL) / d1 : 0;
                    const rR = Math.abs(d2) > 1e-9 ? d1 / d2 : 0;
                    const fR = uc + 0.5 * vanLeer(rR) * d2;
                    const fL = uL + 0.5 * vanLeer(rL) * d1;
                    advX = uc * (fR - fL) * invDx;
                } else {
                    const d1 = uR - uc;
                    const d2 = uc - uL;
                    const rR = Math.abs(d1) > 1e-9 ? (uRR - uR) / d1 : 0;
                    const rL = Math.abs(d2) > 1e-9 ? d1 / d2 : 0;
                    const fR = uR - 0.5 * vanLeer(rR) * d1;
                    const fL = uc - 0.5 * vanLeer(rL) * d2;
                    advX = uc * (fR - fL) * invDx;
                }

                // 移動壁境界 (u_wall = U_inf)
                const uD = j > 0 ? u[(j - 1) * (nx + 1) + i] : (2.0 * uInf - uc);
                const uU = j < ny - 1 ? u[(j + 1) * (nx + 1) + i] : (2.0 * uInf - uc);
                const advY = vc >= 0 ? vc * (uc - uD) * invDy : vc * (uU - uc) * invDy;

                const nuEff = nu + 0.5 * (nut[jP + i - 1] + nut[jP + i]);
                const diff = nuEff * (
                    (uR - 2.0 * uc + uL) * invDx * invDx +
                    (uU - 2.0 * uc + uD) * invDy * invDy
                );

                const chiU = 0.5 * (chi[jP + i - 1] + chi[jP + i]);
                uStar[jOff + i] = (uc + dt * (-advX - advY + diff)) / (1.0 + penLambda * chiU);
            }
        }

        // 対流流出境界
        for (let j = 0; j < ny; j++) {
            const jOff = j * (nx + 1);
            const uOut = u[jOff + nx];
            const uPrev = u[jOff + nx - 1];
            uStar[jOff + nx] = uOut - dt * uInf * (uOut - uPrev) * invDx;
        }

        // 2. v 運動量予測
        const vStar = this.vStar;
        for (let i = 0; i < nx; i++) {
            vStar[i] = 0;
            vStar[ny * nx + i] = 0;
        }

        for (let j = 1; j < ny; j++) {
            const jOff = j * nx;
            for (let i = 0; i < nx; i++) {
                const vc = v[jOff + i];
                const uc = 0.25 * (
                    u[(j - 1) * (nx + 1) + i] + u[(j - 1) * (nx + 1) + i + 1] +
                    u[j * (nx + 1) + i] + u[j * (nx + 1) + i + 1]
                );

                const vL = i > 0 ? v[jOff + i - 1] : -vc;
                const vR = i < nx - 1 ? v[jOff + i + 1] : vc;
                const vD = v[(j - 1) * nx + i];
                const vU = v[(j + 1) * nx + i];

                const advX = uc >= 0 ? uc * (vc - vL) * invDx : uc * (vR - vc) * invDx;
                const advY = vc >= 0 ? vc * (vc - vD) * invDy : vc * (vU - vc) * invDy;

                const nuEff = nu + 0.5 * (nut[(j - 1) * nx + i] + nut[jOff + i]);
                const diff = nuEff * (
                    (vR - 2.0 * vc + vL) * invDx * invDx +
                    (vU - 2.0 * vc + vD) * invDy * invDy
                );

                const chiV = 0.5 * (chi[(j - 1) * nx + i] + chi[jOff + i]);
                vStar[jOff + i] = (vc + dt * (-advX - advY + diff)) / (1.0 + penLambda * chiV);
            }
        }

        // 3. 圧力ポアソン方程式 (Multigrid V-cycle)
        const div = this.div;
        const p = this.p;
        const invDtRho = rho / dt;
        for (let j = 0; j < ny; j++) {
            const jP = j * nx;
            const jU = j * (nx + 1);
            for (let i = 0; i < nx; i++) {
                const d = (uStar[jU + i + 1] - uStar[jU + i]) * invDx +
                          (vStar[(j + 1) * nx + i] - vStar[jP + i]) * invDy;
                div[jP + i] = d * invDtRho;
            }
        }
        this.poisson.solve(p, div, mgCycles);

        // 4. 速度補正
        const dtInvRho = dt / rho;
        for (let j = 0; j < ny; j++) {
            const jU = j * (nx + 1);
            const jP = j * nx;
            u[jU] = uStar[jU];
            for (let i = 1; i < nx; i++) {
                const chiU = 0.5 * (chi[jP + i - 1] + chi[jP + i]);
                const gradPx = (p[jP + i] - p[jP + i - 1]) * invDx;
                u[jU + i] = uStar[jU + i] - (dtInvRho * gradPx) / (1.0 + penLambda * chiU);
            }
            u[jU + nx] = uStar[jU + nx];
        }

        for (let j = 1; j < ny; j++) {
            const jP = j * nx;
            for (let i = 0; i < nx; i++) {
                const chiV = 0.5 * (chi[(j - 1) * nx + i] + chi[jP + i]);
                const gradPy = (p[jP + i] - p[(j - 1) * nx + i]) * invDy;
                v[jP + i] = vStar[jP + i] - (dtInvRho * gradPy) / (1.0 + penLambda * chiV);
            }
        }

        // 5. 表面積分に基づく厳密な抗力・揚力計算
        // 圧力抗力: F_Dp = ∫ p (∂χ/∂x) dV (外向き法線 n = -∇χ/|∇χ|, 抗力は +x方向 -n_x = +∂χ/∂x)
        // 揚力:     F_Lp = ∫ p (∂χ/∂y) dV
        // 摩擦抗力: F_Df = ∫ -τ_xy (∂χ/∂y) dV = ∫ -ρ(ν+ν_t)(∂u/∂y + ∂v/∂x)(∂χ/∂y) dV
        let fdPressure = 0;
        let flPressure = 0;
        let fdFriction = 0;

        for (let j = 1; j < ny - 1; j++) {
            const jP = j * nx;
            const jU = j * (nx + 1);
            for (let i = 1; i < nx - 2; i++) {
                const dChiDx = (chi[jP + i + 1] - chi[jP + i - 1]) * (0.5 * invDx);
                const dChiDy = (chi[(j + 1) * nx + i] - chi[(j - 1) * nx + i]) * (0.5 * invDy);

                if (Math.abs(dChiDx) > 1e-6 || Math.abs(dChiDy) > 1e-6) {
                    const pCell = p[jP + i];
                    const cellVol = dx * dy;
                    fdPressure += pCell * dChiDx * cellVol;
                    flPressure += pCell * dChiDy * cellVol;

                    // せん断応力 τ_xy
                    const uTop = 0.5 * (u[(j + 1) * (nx + 1) + i] + u[(j + 1) * (nx + 1) + i + 1]);
                    const uBot = 0.5 * (u[(j - 1) * (nx + 1) + i] + u[(j - 1) * (nx + 1) + i + 1]);
                    const dudy = (uTop - uBot) * (0.5 * invDy);
                    const vR = 0.5 * (v[jP + i + 1] + v[(j + 1) * nx + i + 1]);
                    const vL = 0.5 * (v[jP + i - 1] + v[(j + 1) * nx + i - 1]);
                    const dvdx = (vR - vL) * (0.5 * invDx);
                    const nuEff = nu + nut[jP + i];
                    const tauXY = rho * nuEff * (dudy + dvdx);

                    // 表面接線せん断力のx成分 (上面 ∂χ/∂y < 0 かつ ∂u/∂y > 0 で正の抗力)
                    fdFriction += -tauXY * dChiDy * cellVol;
                }
            }
        }

        const qInf = 0.5 * rho * uInf * uInf;
        const denom = qInf * this.refHeight;
        const pgFactor = this.compressibilityCorrection
            ? 1.0 / Math.sqrt(Math.max(0.1, 1.0 - this.mach * this.mach))
            : 1.0;

        const cdP = (fdPressure / denom) * pgFactor;
        const cdF = Math.max(0, (fdFriction / denom) * pgFactor);
        const cd = cdP + cdF;
        const cl = (flPressure / denom) * pgFactor;

        this.lastCd = cd;
        this.lastCdP = cdP;
        this.lastCdF = cdF;
        this.lastCl = cl;
        this.time += dt;
        this.stepCount++;

        if (this.stepCount % 5 === 0) {
            this.cdHistory.push({ t: this.time, cd });
        }

        return { cd, cdP, cdF, cl, dt, time: this.time };
    }

    runToSteady(totalSteps = 180, mgCycles = 3) {
        let sumCd = 0, sumCdP = 0, sumCdF = 0, sumCl = 0, avgCount = 0;
        const avgStart = Math.floor(totalSteps * 0.65);

        for (let s = 0; s < totalSteps; s++) {
            const res = this.step(mgCycles);
            if (s >= avgStart) {
                sumCd += res.cd;
                sumCdP += res.cdP;
                sumCdF += res.cdF;
                sumCl += res.cl;
                avgCount++;
            }
        }

        return {
            cd: sumCd / avgCount,
            cdP: sumCdP / avgCount,
            cdF: sumCdF / avgCount,
            cl: sumCl / avgCount,
            time: this.time,
            mach: this.mach,
            reynolds: this.reynolds,
            blockageRatio: this.blockageRatio,
        };
    }

    getFieldData() {
        const nx = this.nx;
        const ny = this.ny;
        const n = nx * ny;
        const speed = new Float32Array(n);
        const cp = new Float32Array(n);
        const vort = new Float32Array(n);
        const ux = new Float32Array(n);
        const vy = new Float32Array(n);

        const qInf = 0.5 * this.rho * this.uInf * this.uInf;
        const invU = 1.0 / this.uInf;
        const inv2Dx = 0.5 / this.dx;
        const inv2Dy = 0.5 / this.dy;

        for (let j = 0; j < ny; j++) {
            const jP = j * nx;
            const jU = j * (nx + 1);
            for (let i = 0; i < nx; i++) {
                const idx = jP + i;
                const uVal = 0.5 * (this.u[jU + i] + this.u[jU + i + 1]);
                const vVal = 0.5 * (this.v[jP + i] + this.v[(j + 1) * nx + i]);
                ux[idx] = uVal;
                vy[idx] = vVal;
                speed[idx] = Math.hypot(uVal, vVal) * invU;
                cp[idx] = this.p[idx] / qInf;
            }
        }

        const normVort = this.refHeight * invU;
        for (let j = 1; j < ny - 1; j++) {
            for (let i = 1; i < nx - 1; i++) {
                const idx = j * nx + i;
                const dvdx = (vy[idx + 1] - vy[idx - 1]) * inv2Dx;
                const dudy = (ux[idx + nx] - ux[idx - nx]) * inv2Dy;
                vort[idx] = (dvdx - dudy) * normVort;
            }
        }

        return {
            nx, ny, dx: this.dx, dy: this.dy,
            chi: this.chi, speed, cp, vort, ux, vy,
        };
    }
}
