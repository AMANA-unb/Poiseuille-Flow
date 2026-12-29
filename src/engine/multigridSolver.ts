import type {
  FluidConfig,
  HoleLoop,
  Point2D,
  RichardsonVerification,
  SolverFieldResult,
  SolverMetrics,
} from '../types/duct';
import { computeDomainGeometry, getBoundingBox } from './geometry';

interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface MGLevel {
  nx: number;
  ny: number;
  minX: number;
  minY: number;
  h: number;
  insideMask: Uint8Array;
  // Compact boundary stencil list + uniform interior fast-path!
  // Interior nodes (all 4 neighbors inside) have uniform 5-point stencil:
  //   w = (wW + wE + wS + wN + h^2 * rhs) * 0.25
  // Only cut-cell boundary nodes (~O(N) nodes instead of O(N^2)) store Shortley-Weller weights!
  isCutCell: Uint8Array; // 1 if inside AND adjacent to at least one outside node
  cutIndices: Int32Array;
  cutAW: Float64Array;
  cutAE: Float64Array;
  cutAS: Float64Array;
  cutAN: Float64Array;
  cutInvAC: Float64Array;
  cutHalfH2: number;
  cutTW: Float32Array;
  cutTE: Float32Array;
  cutTS: Float32Array;
  cutTN: Float32Array;
  u: Float64Array;
  rhs: Float64Array;
  res: Float64Array;
  insideCount: number;
}

function collectSegments(outerLoop: Point2D[], holes: HoleLoop[]): Segment[] {
  const segs: Segment[] = [];
  const pushLoop = (pts: Point2D[]) => {
    const n = pts.length;
    if (n < 3) return;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-12) {
        segs.push({
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          minX: Math.min(a.x, b.x),
          maxX: Math.max(a.x, b.x),
          minY: Math.min(a.y, b.y),
          maxY: Math.max(a.y, b.y),
        });
      }
    }
  };
  pushLoop(outerLoop);
  for (const h of holes) pushLoop(h.points);
  return segs;
}

/**
 * Builds a single Multigrid level using O(N * M) exact horizontal & vertical scanlines.
 * Produces BOTH exact insideMask AND exact Shortley-Weller cut-cell fractions (thW, thE, thS, thN)
 * with ~1000x faster setup than per-node ray casting and minimal memory footprint!
 */
function buildLevel(
  nx: number,
  ny: number,
  minX: number,
  minY: number,
  h: number,
  segments: Segment[]
): MGLevel {
  const total = nx * ny;
  const insideMask = new Uint8Array(total);
  const eps = h * 1e-5;

  // Store sorted X-crossings per row (horizontal scanlines)
  const rowCrossings: Float64Array[] = new Array(ny);
  const xsTmp: number[] = [];

  for (let j = 1; j < ny - 1; j++) {
    const y = minY + j * h;
    xsTmp.length = 0;
    for (let k = 0; k < segments.length; k++) {
      const s = segments[k];
      if ((s.y1 > y) !== (s.y2 > y)) {
        const xInt = s.x1 + ((y - s.y1) * (s.x2 - s.x1)) / (s.y2 - s.y1);
        xsTmp.push(xInt);
      }
    }
    if (xsTmp.length >= 2) {
      xsTmp.sort((a, b) => a - b);
      rowCrossings[j] = Float64Array.from(xsTmp);

      const rowOff = j * nx;
      for (let pair = 0; pair + 1 < xsTmp.length; pair += 2) {
        const xStart = xsTmp[pair];
        const xEnd = xsTmp[pair + 1];
        if (xEnd - xStart <= 2 * eps) continue;

        let iStart = Math.ceil((xStart + eps - minX) / h);
        let iEnd = Math.floor((xEnd - eps - minX) / h);
        if (iStart < 1) iStart = 1;
        if (iEnd > nx - 2) iEnd = nx - 2;

        for (let i = iStart; i <= iEnd; i++) {
          insideMask[rowOff + i] = 1;
        }
      }
    } else {
      rowCrossings[j] = new Float64Array(0);
    }
  }

  // Also exclude nodes lying strictly on horizontal boundary segments (y == s.y1 == s.y2)
  for (let k = 0; k < segments.length; k++) {
    const s = segments[k];
    if (Math.abs(s.y2 - s.y1) <= eps) {
      const jApprox = Math.round((s.y1 - minY) / h);
      if (jApprox >= 1 && jApprox < ny - 1) {
        const y = minY + jApprox * h;
        if (Math.abs(y - s.y1) <= eps) {
          let iStart = Math.max(1, Math.floor((s.minX - eps - minX) / h));
          let iEnd = Math.min(nx - 2, Math.ceil((s.maxX + eps - minX) / h));
          const rowOff = jApprox * nx;
          for (let i = iStart; i <= iEnd; i++) {
            const x = minX + i * h;
            if (x >= s.minX - eps && x <= s.maxX + eps) {
              insideMask[rowOff + i] = 0;
            }
          }
        }
      }
    }
  }

  // Compute sorted Y-crossings per column (vertical scanlines) for exact thS & thN
  const colCrossings: Float64Array[] = new Array(nx);
  const ysTmp: number[] = [];

  for (let i = 1; i < nx - 1; i++) {
    const x = minX + i * h;
    ysTmp.length = 0;
    for (let k = 0; k < segments.length; k++) {
      const s = segments[k];
      if ((s.x1 > x) !== (s.x2 > x)) {
        const yInt = s.y1 + ((x - s.x1) * (s.y2 - s.y1)) / (s.x2 - s.x1);
        ysTmp.push(yInt);
      }
    }
    if (ysTmp.length > 0) {
      ysTmp.sort((a, b) => a - b);
      colCrossings[i] = Float64Array.from(ysTmp);
    } else {
      colCrossings[i] = new Float64Array(0);
    }
  }

  // Identify cut-cells and count interior nodes
  const isCutCell = new Uint8Array(total);
  const cutList: number[] = [];
  let insideCount = 0;

  for (let j = 1; j < ny - 1; j++) {
    const rowOff = j * nx;
    for (let i = 1; i < nx - 1; i++) {
      const idx = rowOff + i;
      if (!insideMask[idx]) continue;
      insideCount++;
      if (
        !insideMask[idx - 1] ||
        !insideMask[idx + 1] ||
        !insideMask[idx - nx] ||
        !insideMask[idx + nx]
      ) {
        isCutCell[idx] = 1;
        cutList.push(idx);
      }
    }
  }

  const cutCount = cutList.length;
  const cutIndices = Int32Array.from(cutList);
  const cutAW = new Float64Array(cutCount);
  const cutAE = new Float64Array(cutCount);
  const cutAS = new Float64Array(cutCount);
  const cutAN = new Float64Array(cutCount);
  const cutInvAC = new Float64Array(cutCount);
  const cutTW = new Float32Array(cutCount);
  const cutTE = new Float32Array(cutCount);
  const cutTS = new Float32Array(cutCount);
  const cutTN = new Float32Array(cutCount);

  const findNearestBelow = (arr: Float64Array, val: number, maxDist: number): number => {
    // Binary search for largest entry <= val + eps
    let lo = 0;
    let hi = arr.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid] <= val + eps) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (best >= 0) {
      const dist = val - arr[best];
      if (dist >= -eps && dist <= maxDist + eps) {
        return Math.max(0.02, Math.min(1.0, dist / maxDist));
      }
    }
    return 1.0;
  };

  const findNearestAbove = (arr: Float64Array, val: number, maxDist: number): number => {
    // Binary search for smallest entry >= val - eps
    let lo = 0;
    let hi = arr.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid] >= val - eps) {
        best = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    if (best >= 0) {
      const dist = arr[best] - val;
      if (dist >= -eps && dist <= maxDist + eps) {
        return Math.max(0.02, Math.min(1.0, dist / maxDist));
      }
    }
    return 1.0;
  };

  for (let c = 0; c < cutCount; c++) {
    const idx = cutIndices[c];
    const j = Math.floor(idx / nx);
    const i = idx - j * nx;
    const x = minX + i * h;
    const y = minY + j * h;

    const thW = insideMask[idx - 1] ? 1.0 : findNearestBelow(rowCrossings[j], x, h);
    const thE = insideMask[idx + 1] ? 1.0 : findNearestAbove(rowCrossings[j], x, h);
    const thS = insideMask[idx - nx] ? 1.0 : findNearestBelow(colCrossings[i], y, h);
    const thN = insideMask[idx + nx] ? 1.0 : findNearestAbove(colCrossings[i], y, h);

    cutTW[c] = thW;
    cutTE[c] = thE;
    cutTS[c] = thS;
    cutTN[c] = thN;

    const cW = 1.0 / (thW * (thW + thE));
    const cE = 1.0 / (thE * (thW + thE));
    const cS = 1.0 / (thS * (thS + thN));
    const cN = 1.0 / (thN * (thS + thN));
    const cC = 1.0 / (thW * thE) + 1.0 / (thS * thN);

    cutAW[c] = insideMask[idx - 1] ? cW : 0;
    cutAE[c] = insideMask[idx + 1] ? cE : 0;
    cutAS[c] = insideMask[idx - nx] ? cS : 0;
    cutAN[c] = insideMask[idx + nx] ? cN : 0;
    cutInvAC[c] = 1.0 / cC;
  }

  return {
    nx,
    ny,
    minX,
    minY,
    h,
    insideMask,
    isCutCell,
    cutIndices,
    cutAW,
    cutAE,
    cutAS,
    cutAN,
    cutInvAC,
    cutHalfH2: 0.5 * h * h,
    cutTW,
    cutTE,
    cutTS,
    cutTN,
    u: new Float64Array(total),
    rhs: new Float64Array(total),
    res: new Float64Array(total),
    insideCount,
  };
}

/**
 * Red-Black Gauss-Seidel smoother for -nabla^2 u = rhs on an arbitrary cut-cell level.
 * Note: Interior nodes use the fast 4-neighbor uniform stencil; cut-cells use exact Shortley-Weller.
 */
function smoothRBGS(lvl: MGLevel, sweeps: number, omega = 1.0) {
  const { nx, ny, insideMask, isCutCell, cutIndices, cutAW, cutAE, cutAS, cutAN, cutInvAC, u, rhs } =
    lvl;
  const h2 = lvl.h * lvl.h;
  const halfH2 = lvl.cutHalfH2;
  const cutCount = cutIndices.length;

  for (let s = 0; s < sweeps; s++) {
    for (let color = 0; color < 2; color++) {
      // Interior uniform nodes (branch-minimal inner loop!)
      for (let j = 1; j < ny - 1; j++) {
        const rowOff = j * nx;
        const iStart = 1 + ((j + color + 1) & 1);
        for (let i = iStart; i < nx - 1; i += 2) {
          const idx = rowOff + i;
          if (!insideMask[idx] || isCutCell[idx]) continue;
          const gs = 0.25 * (u[idx - 1] + u[idx + 1] + u[idx - nx] + u[idx + nx] + h2 * rhs[idx]);
          u[idx] = omega === 1.0 ? gs : u[idx] + omega * (gs - u[idx]);
        }
      }

      // Cut-cell boundary nodes (Shortley-Weller)
      for (let c = 0; c < cutCount; c++) {
        const idx = cutIndices[c];
        const j = Math.floor(idx / nx);
        const i = idx - j * nx;
        if (((i + j) & 1) !== color) continue;
        const gs =
          (cutAW[c] * u[idx - 1] +
            cutAE[c] * u[idx + 1] +
            cutAS[c] * u[idx - nx] +
            cutAN[c] * u[idx + nx] +
            halfH2 * rhs[idx]) *
          cutInvAC[c];
        u[idx] = omega === 1.0 ? gs : u[idx] + omega * (gs - u[idx]);
      }
    }
  }
}

/**
 * Computes residual r = rhs - (-nabla^2 u) = rhs + nabla^2 u and returns L2 norm.
 */
function computeResidual(lvl: MGLevel): number {
  const { nx, ny, insideMask, isCutCell, cutIndices, cutAW, cutAE, cutAS, cutAN, cutInvAC, u, rhs, res } =
    lvl;
  const invH2 = 1.0 / (lvl.h * lvl.h);
  const twoInvH2 = 2.0 * invH2;
  let sumSq = 0;

  res.fill(0);

  for (let j = 1; j < ny - 1; j++) {
    const rowOff = j * nx;
    for (let i = 1; i < nx - 1; i++) {
      const idx = rowOff + i;
      if (!insideMask[idx] || isCutCell[idx]) continue;
      const lap = (u[idx - 1] + u[idx + 1] + u[idx - nx] + u[idx + nx] - 4.0 * u[idx]) * invH2;
      const r = rhs[idx] + lap;
      res[idx] = r;
      sumSq += r * r;
    }
  }

  for (let c = 0; c < cutIndices.length; c++) {
    const idx = cutIndices[c];
    const cC = 1.0 / cutInvAC[c];
    const lap =
      (cutAW[c] * u[idx - 1] +
        cutAE[c] * u[idx + 1] +
        cutAS[c] * u[idx - nx] +
        cutAN[c] * u[idx + nx] -
        cC * u[idx]) *
      twoInvH2;
    const r = rhs[idx] + lap;
    res[idx] = r;
    sumSq += r * r;
  }

  return Math.sqrt(sumSq / Math.max(1, lvl.insideCount));
}

/**
 * Full-weighting restriction from fine residual -> coarse rhs.
 * Respects domain boundaries by clamping outside fine values to 0.
 */
function restrictResidual(fine: MGLevel, coarse: MGLevel) {
  const { nx: fnx, ny: fny, res: fres } = fine;
  const { nx: cnx, ny: cny, insideMask: cmask, rhs: crhs } = coarse;
  crhs.fill(0);

  for (let jc = 1; jc < cny - 1; jc++) {
    const jf = jc * 2;
    if (jf < 1 || jf >= fny - 1) continue;
    const crowOff = jc * cnx;
    const frowOff = jf * fnx;

    for (let ic = 1; ic < cnx - 1; ic++) {
      const cIdx = crowOff + ic;
      if (!cmask[cIdx]) continue;
      const ifine = ic * 2;
      if (ifine < 1 || ifine >= fnx - 1) continue;

      const fIdx = frowOff + ifine;
      crhs[cIdx] =
        0.25 * fres[fIdx] +
        0.125 * (fres[fIdx - 1] + fres[fIdx + 1] + fres[fIdx - fnx] + fres[fIdx + fnx]) +
        0.0625 *
          (fres[fIdx - fnx - 1] +
            fres[fIdx - fnx + 1] +
            fres[fIdx + fnx - 1] +
            fres[fIdx + fnx + 1]);
    }
  }
}

/**
 * Bilinear prolongation (coarse correction -> fine u += P * coarse.u), masked strictly to inside nodes.
 */
function prolongateAdd(coarse: MGLevel, fine: MGLevel) {
  const { nx: cnx, ny: cny, u: cu } = coarse;
  const { nx: fnx, ny: fny, insideMask: fmask, u: fu } = fine;

  for (let jf = 1; jf < fny - 1; jf++) {
    const jc = jf >> 1;
    const dy = jf & 1;
    if (jc >= cny - 1) continue;
    const frow = jf * fnx;
    const crow0 = jc * cnx;
    const crow1 = (jc + 1) * cnx;

    for (let ifine = 1; ifine < fnx - 1; ifine++) {
      const fIdx = frow + ifine;
      if (!fmask[fIdx]) continue;
      const ic = ifine >> 1;
      const dx = ifine & 1;
      if (ic >= cnx - 1) continue;

      if (dx === 0 && dy === 0) {
        fu[fIdx] += cu[crow0 + ic];
      } else if (dx === 1 && dy === 0) {
        fu[fIdx] += 0.5 * (cu[crow0 + ic] + cu[crow0 + ic + 1]);
      } else if (dx === 0 && dy === 1) {
        fu[fIdx] += 0.5 * (cu[crow0 + ic] + cu[crow1 + ic]);
      } else {
        fu[fIdx] += 0.25 * (cu[crow0 + ic] + cu[crow0 + ic + 1] + cu[crow1 + ic] + cu[crow1 + ic + 1]);
      }
    }
  }
}

function vCycle(levels: MGLevel[], levelIdx: number) {
  const lvl = levels[levelIdx];
  if (levelIdx === levels.length - 1) {
    // Coarsest grid: solve essentially to machine precision using RB-SOR
    const nEff = Math.max(8, Math.sqrt(Math.max(1, lvl.insideCount)));
    const omega = Math.min(1.82, Math.max(1.3, 2.0 / (1.0 + Math.sin(Math.PI / nEff))));
    smoothRBGS(lvl, 90, omega);
    return;
  }

  // Pre-smoothing
  smoothRBGS(lvl, 3, 1.0);
  computeResidual(lvl);

  const coarse = levels[levelIdx + 1];
  restrictResidual(lvl, coarse);
  coarse.u.fill(0);

  vCycle(levels, levelIdx + 1);

  prolongateAdd(coarse, lvl);

  // Post-smoothing
  smoothRBGS(lvl, 3, 1.0);
}

/**
 * Solves -nabla^2 w = 1 on a single target grid resolution using Geometric Multigrid (FMG + V-Cycles).
 */
function solveSingleGridMultigrid(
  outerLoop: Point2D[],
  holes: HoleLoop[],
  segments: Segment[],
  targetRes: number,
  areaMm2: number,
  dhMm: number
): {
  fine: MGLevel;
  poDarcy: number;
  wMean: number;
  wMax: number;
  integralW: number;
  vCycles: number;
  residual: number;
} {
  const bbox = getBoundingBox(outerLoop, holes);
  const maxDim = Math.max(bbox.width, bbox.height, 1e-3);

  // Align grid dimensions to 2^k * m + 1 so Multigrid coarsening (nx_c = (nx-1)/2 + 1) is exact!
  let numLevels = 1;
  let tmp = targetRes;
  while (tmp >= 28 && numLevels < 7) {
    tmp = Math.floor(tmp / 2);
    numLevels++;
  }
  const stride = 1 << (numLevels - 1);

  const hRaw = maxDim / Math.max(16, targetRes - 4);
  const cellsX = Math.ceil((Math.ceil(bbox.width / hRaw) + 4) / stride) * stride;
  const cellsY = Math.ceil((Math.ceil(bbox.height / hRaw) + 4) / stride) * stride;
  const nx0 = cellsX + 1;
  const ny0 = cellsY + 1;

  // Use exact uniform spacing h from cellsX / cellsY
  const h0 = Math.max(bbox.width / Math.max(1, cellsX - 4), bbox.height / Math.max(1, cellsY - 4));
  const minX0 = bbox.cx - 0.5 * cellsX * h0;
  const minY0 = bbox.cy - 0.5 * cellsY * h0;

  // Build Multigrid hierarchy from finest (0) to coarsest (numLevels - 1)
  const levels: MGLevel[] = [];
  for (let l = 0; l < numLevels; l++) {
    const factor = 1 << l;
    const nx = cellsX / factor + 1;
    const ny = cellsY / factor + 1;
    const h = h0 * factor;
    levels.push(buildLevel(nx, ny, minX0, minY0, h, segments));
  }

  const fine = levels[0];
  if (fine.insideCount === 0) {
    return { fine, poDarcy: 64, wMean: 1, wMax: 1, integralW: 1, vCycles: 0, residual: 0 };
  }

  // Full Multigrid (FMG) bootstrap: solve coarsest -> prolongate -> V-cycle up to finest
  for (let l = numLevels - 1; l >= 0; l--) {
    const lvl = levels[l];
    for (let i = 0; i < lvl.insideMask.length; i++) {
      lvl.rhs[i] = lvl.insideMask[i] ? 1.0 : 0.0;
    }
    if (l === numLevels - 1) {
      lvl.u.fill(0);
      vCycle(levels, l);
    } else {
      lvl.u.fill(0);
      prolongateAdd(levels[l + 1], lvl);
      vCycle(levels, l);
    }
  }

  // Additional V-cycles on finest grid until L2 residual < 1e-10 (machine-clean Poiseuille!)
  const maxCycles = 26;
  const targetTol = 1e-10;
  let cycles = 1;
  let residual = computeResidual(fine);

  while (cycles < maxCycles && residual > targetTol) {
    vCycle(levels, 0);
    cycles++;
    residual = computeResidual(fine);
  }

  // Exact cut-cell composite trapezoidal quadrature for integralW = int_Omega w dA!
  // Interior cell weight = h^2; cut-cell weight = ((thW + thE)/2) * ((thS + thN)/2) * h^2
  const h2 = fine.h * fine.h;
  const { insideMask, isCutCell, cutIndices, cutTW, cutTE, cutTS, cutTN, u } = fine;
  let integralW = 0;
  let wMax = 0;

  for (let i = 0; i < insideMask.length; i++) {
    if (!insideMask[i]) continue;
    const val = u[i];
    if (val > wMax) wMax = val;
    if (!isCutCell[i]) {
      integralW += val * h2;
    }
  }

  for (let c = 0; c < cutIndices.length; c++) {
    const idx = cutIndices[c];
    const weight = 0.25 * (cutTW[c] + cutTE[c]) * (cutTS[c] + cutTN[c]) * h2;
    integralW += u[idx] * weight;
  }

  const wMean = Math.max(1e-14, integralW / Math.max(1e-12, areaMm2));
  const poDarcy = (2 * dhMm * dhMm) / wMean;

  return {
    fine,
    poDarcy,
    wMean,
    wMax,
    integralW,
    vCycles: cycles,
    residual,
  };
}

/**
 * Downsamples a high-resolution solved field (e.g. 1024x1024) to a crisp display grid (<= 256x256)
 * so canvas rendering & Web Worker postMessage stay instantaneous while numerical metrics come from the full mesh!
 */
function buildDisplayField(fine: MGLevel, maxDisplayDim = 240) {
  const { nx, ny, minX, minY, h, insideMask, u, isCutCell, cutIndices, cutTW, cutTE, cutTS, cutTN } =
    fine;

  // Build lookup for cut-cell boundary distances on fine grid for accurate max wall shear
  const cutMap = new Map<number, number>();
  for (let c = 0; c < cutIndices.length; c++) {
    cutMap.set(cutIndices[c], c);
  }

  // Compute exact max wall shear gradient on the full fine grid first
  let wallShearMaxGrad = 0;
  for (let c = 0; c < cutIndices.length; c++) {
    const idx = cutIndices[c];
    const w = u[idx];
    const thW = cutTW[c];
    const thE = cutTE[c];
    const thS = cutTS[c];
    const thN = cutTN[c];

    const gW = !insideMask[idx - 1] ? w / (thW * h) + 0.5 * thW * h : 0;
    const gE = !insideMask[idx + 1] ? w / (thE * h) + 0.5 * thE * h : 0;
    const gS = !insideMask[idx - nx] ? w / (thS * h) + 0.5 * thS * h : 0;
    const gN = !insideMask[idx + nx] ? w / (thN * h) + 0.5 * thN * h : 0;
    const mag = Math.hypot(Math.max(gW, gE), Math.max(gS, gN));
    if (mag > wallShearMaxGrad) wallShearMaxGrad = mag;
  }

  const maxSide = Math.max(nx, ny);
  const stride = maxSide > maxDisplayDim ? Math.ceil(maxSide / maxDisplayDim) : 1;
  const dnx = Math.floor((nx - 1) / stride) + 1;
  const dny = Math.floor((ny - 1) / stride) + 1;
  const dTotal = dnx * dny;

  const dMask = new Uint8Array(dTotal);
  const dW = new Float64Array(dTotal);
  const dShear = new Float64Array(dTotal);
  const dh = h * stride;

  for (let dj = 0; dj < dny; dj++) {
    const fj = Math.min(ny - 1, dj * stride);
    const fRow = fj * nx;
    const dRow = dj * dnx;
    for (let di = 0; di < dnx; di++) {
      const fi = Math.min(nx - 1, di * stride);
      const fIdx = fRow + fi;
      const dIdx = dRow + di;

      if (!insideMask[fIdx]) continue;
      dMask[dIdx] = 1;
      dW[dIdx] = u[fIdx];

      // Local gradient magnitude on fine grid
      if (fi > 0 && fi < nx - 1 && fj > 0 && fj < ny - 1) {
        if (isCutCell[fIdx]) {
          const c = cutMap.get(fIdx)!;
          const wW = insideMask[fIdx - 1] ? u[fIdx - 1] : 0;
          const wE = insideMask[fIdx + 1] ? u[fIdx + 1] : 0;
          const wS = insideMask[fIdx - nx] ? u[fIdx - nx] : 0;
          const wN = insideMask[fIdx + nx] ? u[fIdx + nx] : 0;
          const dwDx = (wE - wW) / ((cutTE[c] + cutTW[c]) * h);
          const dwDy = (wN - wS) / ((cutTN[c] + cutTS[c]) * h);
          dShear[dIdx] = Math.hypot(dwDx, dwDy);
        } else {
          const dwDx = (u[fIdx + 1] - u[fIdx - 1]) / (2 * h);
          const dwDy = (u[fIdx + nx] - u[fIdx - nx]) / (2 * h);
          dShear[dIdx] = Math.hypot(dwDx, dwDy);
        }
        if (dShear[dIdx] > wallShearMaxGrad) wallShearMaxGrad = dShear[dIdx];
      }
    }
  }

  return {
    nx: dnx,
    ny: dny,
    minX,
    maxX: minX + (dnx - 1) * dh,
    minY,
    maxY: minY + (dny - 1) * dh,
    dx: dh,
    dy: dh,
    insideMask: dMask,
    wField: dW,
    wallShearField: dShear,
    wallShearMaxGrad,
  };
}

export interface MultigridSolveOptions {
  useRichardson?: boolean;
  onProgress?: (stage: string, pct: number) => void;
}

/**
 * Multigrid Poiseuille solver with optional three-grid Richardson extrapolation.
 * Grid uncertainty is estimated only for suitable refinement sequences.
 */
export function solvePoiseuilleMultigrid(
  outerLoop: Point2D[],
  holes: HoleLoop[],
  fluid: FluidConfig,
  analyticalRefPo?: number,
  options: MultigridSolveOptions = {}
): SolverFieldResult {
  const tStart = performance.now();
  const { useRichardson = false, onProgress } = options;

  const geom = computeDomainGeometry(outerLoop, holes);
  const areaMm2 = Math.max(1e-6, geom.areaMm2);
  const perimeterMm = Math.max(1e-6, geom.perimeterMm);
  const dhMm = Math.max(1e-6, geom.dhMm);
  const segments = collectSegments(outerLoop, holes);

  const fineRes = Math.min(2048, Math.max(64, Math.round(fluid.meshResolution || 256)));

  let richardson: RichardsonVerification | undefined;
  let finalPoDarcy: number;
  let finalWMean: number;
  let finalWMax: number;
  let finalIntegralW: number;
  let fineSolution: ReturnType<typeof solveSingleGridMultigrid>;

  if (useRichardson && fineRes >= 256) {
    const resCoarse = Math.max(64, Math.round(fineRes / 4));
    const resMed = Math.max(128, Math.round(fineRes / 2));

    onProgress?.('Calculando escoamento base...', 20);
    const sol3 = solveSingleGridMultigrid(outerLoop, holes, segments, resCoarse, areaMm2, dhMm);

    onProgress?.('Refinando campo de velocidades...', 48);
    const sol2 = solveSingleGridMultigrid(outerLoop, holes, segments, resMed, areaMm2, dhMm);

    onProgress?.(`Finalizando resolução ${fineRes}×${fineRes}...`, 78);
    const sol1 = solveSingleGridMultigrid(outerLoop, holes, segments, fineRes, areaMm2, dhMm);
    fineSolution = sol1;

    const f3 = sol3.poDarcy;
    const f2 = sol2.poDarcy;
    const f1 = sol1.poDarcy;

    const diff32 = f3 - f2;
    const diff21 = f2 - f1;

    const r21 = sol2.fine.h / sol1.fine.h;
    const r32 = sol3.fine.h / sol2.fine.h;
    // Fit f(h) = f(0) + C h^p using actual mesh spacings, not nominal resolutions.
    let observedOrderP: number | undefined;
    const resolved = [sol1, sol2, sol3].every(sol => sol.fine.insideCount > 0 && sol.residual <= 1e-10);
    if (resolved && r21 > 1 && r32 > 1 && diff32 * diff21 > 0 &&
        Math.min(Math.abs(diff21), Math.abs(diff32)) > 1e-8) {
      const ratio = diff32 / diff21;
      const model = (p: number) => r21 ** p * Math.expm1(p * Math.log(r32)) / Math.expm1(p * Math.log(r21));
      let lo = 1.1, hi = 2.6;
      if (ratio >= model(lo) && ratio <= model(hi)) {
        for (let i = 0; i < 48; i++) {
          const mid = (lo + hi) / 2;
          if (model(mid) < ratio) lo = mid; else hi = mid;
        }
        observedOrderP = (lo + hi) / 2;
      }
    }
    const denom = observedOrderP === undefined ? undefined : Math.expm1(observedOrderP * Math.log(r21));
    const estimate = denom === undefined ? undefined : f1 + (f1 - f2) / denom;
    const extrapolationApplied = estimate !== undefined && Number.isFinite(estimate) && estimate > 0;
    const uncertaintyAbs = extrapolationApplied ? 1.25 * Math.abs((f1 - f2) / denom!) : undefined;
    finalPoDarcy = extrapolationApplied ? estimate! : f1;
    finalWMean = extrapolationApplied ? (2 * dhMm * dhMm) / finalPoDarcy : sol1.wMean;
    finalIntegralW = extrapolationApplied ? finalWMean * areaMm2 : sol1.integralW;
    finalWMax = extrapolationApplied ? Math.max(sol1.wMax, sol1.wMax + (sol1.wMax - sol2.wMax) / denom!) : sol1.wMax;
    richardson = {
      coarseRes: resCoarse, mediumRes: resMed, fineRes,
      poCoarse: f3, poMedium: f2, poFine: f1,
      extrapolationApplied,
      poExtrapolated: extrapolationApplied ? estimate : undefined,
      observedOrderP: extrapolationApplied ? observedOrderP : undefined,
      gciFinePct: uncertaintyAbs === undefined ? undefined : (100 * uncertaintyAbs) / f1,
      uncertaintyAbs,
    };
  } else {
    onProgress?.(`Resolvendo malha ${fineRes}×${fineRes}`, 50);
    fineSolution = solveSingleGridMultigrid(outerLoop, holes, segments, fineRes, areaMm2, dhMm);
    finalPoDarcy = fineSolution.poDarcy;
    finalWMean = fineSolution.wMean;
    finalWMax = fineSolution.wMax;
    finalIntegralW = fineSolution.integralW;
  }

  onProgress?.('Gerando campo de velocidades', 95);
  const display = buildDisplayField(fineSolution.fine, 240);

  const poDarcy = finalPoDarcy;
  const poFanning = poDarcy / 4;
  const shapeFactorVsCircle = poDarcy / 64.0;
  const velocityRatio = finalWMax / Math.max(1e-14, finalWMean);
  const saintVenantEff = Math.min(100, ((8 * Math.PI * finalIntegralW) / (areaMm2 * areaMm2)) * 100);
  const intrinsicResistanceM4 = 1e12 / Math.max(1e-12, finalIntegralW);

  // Dimensional hydraulics
  const areaM2 = areaMm2 * 1e-6;
  const dhM = dhMm * 1e-3;
  const mu = Math.max(1e-9, fluid.viscosityPaS);
  const rho = Math.max(1e-6, fluid.densityKgM3);
  const lengthM = Math.max(1e-6, fluid.lengthM);

  let flowRateM3S: number;
  let meanVelocityMS: number;

  if (fluid.flowInputMode === 'flowRate') {
    flowRateM3S = Math.max(1e-12, fluid.flowRateLMin / 60000);
    meanVelocityMS = flowRateM3S / areaM2;
  } else {
    meanVelocityMS = Math.max(1e-9, fluid.meanVelocityMS);
    flowRateM3S = meanVelocityMS * areaM2;
  }

  const flowRateLMin = flowRateM3S * 60000;
  const maxVelocityMS = meanVelocityMS * velocityRatio;

  const reynolds = (rho * meanVelocityMS * dhM) / mu;
  const regime: 'laminar' | 'transition' | 'turbulent' =
    reynolds < 2300 ? 'laminar' : reynolds <= 4000 ? 'transition' : 'turbulent';

  const darcyFrictionFactor = reynolds > 1e-12 ? poDarcy / reynolds : 0;
  const dpPerMeterPa = (poDarcy * mu * meanVelocityMS) / (2 * dhM * dhM);
  const totalDpPa = dpPerMeterPa * lengthM;
  const headLossM = totalDpPa / (rho * 9.80665);

  const wallShearAvgPa = (dhM / 4) * dpPerMeterPa;
  const wallShearMaxPa = Math.max(wallShearAvgPa, dpPerMeterPa * display.wallShearMaxGrad * 1e-3);
  const pumpingPowerW = totalDpPa * flowRateM3S;

  const analyticalErrorPct =
    analyticalRefPo !== undefined && analyticalRefPo > 0
      ? ((poDarcy - analyticalRefPo) / analyticalRefPo) * 100
      : undefined;

  const solveTimeMs = performance.now() - tStart;

  const metrics: SolverMetrics = {
    areaMm2,
    perimeterMm,
    dhMm,
    poDarcy,
    poFanning,
    shapeFactorVsCircle,
    velocityRatio,
    saintVenantEff,
    intrinsicResistanceM4,
    reynolds,
    regime,
    darcyFrictionFactor,
    meanVelocityMS,
    maxVelocityMS,
    flowRateLMin,
    dpPerMeterPa,
    totalDpPa,
    headLossM,
    wallShearAvgPa,
    wallShearMaxPa,
    pumpingPowerW,
    analyticalRefPo,
    analyticalErrorPct,
    iterations: fineSolution.vCycles,
    residual: fineSolution.residual,
    solveTimeMs,
    solverMethod: richardson?.extrapolationApplied
      ? `Multigrid FMG/V-Cycle + Richardson (${fineRes}×${fineRes})`
      : `Multigrid FMG/V-Cycle (${fineRes}×${fineRes})`,
    activeGridNodes: fineSolution.fine.insideCount,
    richardson,
  };

  return {
    nx: display.nx,
    ny: display.ny,
    minX: display.minX,
    maxX: display.maxX,
    minY: display.minY,
    maxY: display.maxY,
    dx: display.dx,
    dy: display.dy,
    insideMask: display.insideMask,
    wField: display.wField,
    wMax: finalWMax,
    wMean: finalWMean,
    wallShearField: display.wallShearField,
    wallShearMaxGrad: display.wallShearMaxGrad,
    metrics,
  };
}
