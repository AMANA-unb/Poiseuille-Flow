import type {
  FluidConfig,
  HoleLoop,
  Point2D,
  RichardsonVerification,
  SolverFieldResult,
  SolverMetrics,
  SolverQuality,
} from '../types/duct';
import { verifyMeshes, type MeshSample } from './meshVerification';
import { minimumFluidGap } from './fluidGap';
import { annulusExact } from './annulusExact';
import { rectangleSeries } from './rectangleSeries';
import { computeDomainGeometry, getBoundingBox, validateDomain } from './geometry';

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

// Directions with a wall between two fluid nodes, including subgrid baffles.
const WEST = 1, EAST = 2, SOUTH = 4, NORTH = 8;
const SW = 16, SE = 32, NW = 64, NE = 128;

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
  isCutCell: Uint8Array;
  blocked: Uint8Array;
  hiddenEdges: number;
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

  // The half-open crossings above determine parity. Add vertices on grid
  // lines afterwards: a tangent tip or a collinear edge is also a wall.
  const rowTips = new Map<number, number[]>();
  const colTips = new Map<number, number[]>();
  const addTip = (tips: Map<number, number[]>, index: number, value: number) => {
    const group = tips.get(index);
    if (group) group.push(value);
    else tips.set(index, [value]);
  };
  for (const {x1, y1} of segments) {
    const i = Math.round((x1 - minX) / h);
    const j = Math.round((y1 - minY) / h);
    const onRow = j > 0 && j < ny - 1 && Math.abs(minY + j * h - y1) <= eps;
    const onCol = i > 0 && i < nx - 1 && Math.abs(minX + i * h - x1) <= eps;
    if (onRow) addTip(rowTips, j, x1);
    if (onCol) addTip(colTips, i, y1);
    if (onRow && onCol) insideMask[j * nx + i] = 0;
  }
  for (const [j, xs] of rowTips) rowCrossings[j] = Float64Array.from([...rowCrossings[j], ...xs]).sort();
  for (const [i, ys] of colTips) colCrossings[i] = Float64Array.from([...colCrossings[i], ...ys]).sort();

  // Mark each intercepted fluid-fluid link once, in both directions. Each
  // side uses its OWN nearest wall in the Shortley-Weller stencil below.
  const blocked = new Uint8Array(total);
  let hiddenEdges = 0;
  // In a cell crossed by a baffle, also suppress both diagonal transfers.
  // Otherwise bilinear interpolation can carry coarse errors through a wall.
  const blockDiagonals = (sw: number) => {
    blocked[sw] |= NE;
    blocked[sw + 1] |= NW;
    blocked[sw + nx] |= SE;
    blocked[sw + nx + 1] |= SW;
  };
  const block = (a: number, b: number, forward: number, backward: number) => {
    if (insideMask[a] && insideMask[b] && !(blocked[a] & forward)) {
      blocked[a] |= forward;
      blocked[b] |= backward;
      blockDiagonals(a);
      blockDiagonals(a - (forward === EAST ? nx : 1));
      hiddenEdges++;
    }
  };
  for (let j = 1; j < ny - 1; j++) {
    for (const x of rowCrossings[j]) {
      const i = Math.floor((x - minX) / h);
      if (i < 1 || i >= nx - 2) continue;
      const a = j * nx + i;
      block(a, a + 1, EAST, WEST);
    }
  }
  for (let i = 1; i < nx - 1; i++) {
    for (const y of colCrossings[i]) {
      const j = Math.floor((y - minY) / h);
      if (j < 1 || j >= ny - 2) continue;
      const a = j * nx + i;
      block(a, a + nx, NORTH, SOUTH);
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
        (blocked[idx] & (WEST | EAST | NORTH | SOUTH)) ||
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

    const openW = insideMask[idx - 1] && !(blocked[idx] & WEST);
    const thW = openW ? 1.0 : findNearestBelow(rowCrossings[j], x, h);
    const openE = insideMask[idx + 1] && !(blocked[idx] & EAST);
    const thE = openE ? 1.0 : findNearestAbove(rowCrossings[j], x, h);
    const openS = insideMask[idx - nx] && !(blocked[idx] & SOUTH);
    const thS = openS ? 1.0 : findNearestBelow(colCrossings[i], y, h);
    const openN = insideMask[idx + nx] && !(blocked[idx] & NORTH);
    const thN = openN ? 1.0 : findNearestAbove(colCrossings[i], y, h);

    cutTW[c] = thW;
    cutTE[c] = thE;
    cutTS[c] = thS;
    cutTN[c] = thN;

    const cW = 1.0 / (thW * (thW + thE));
    const cE = 1.0 / (thE * (thW + thE));
    const cS = 1.0 / (thS * (thS + thN));
    const cN = 1.0 / (thN * (thS + thN));
    const cC = 1.0 / (thW * thE) + 1.0 / (thS * thN);

    cutAW[c] = openW ? cW : 0;
    cutAE[c] = openE ? cE : 0;
    cutAS[c] = openS ? cS : 0;
    cutAN[c] = openN ? cN : 0;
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
    blocked,
    hiddenEdges,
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
 * R = P^T / 4. Both transfer operators skip the same intercepted links.
 * Outside nodes and blocked contributions have zero value, without renormalization.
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
      const mask = fine.blocked[fIdx];
      crhs[cIdx] =
        0.25 * fres[fIdx] +
        0.125 * ((mask & WEST ? 0 : fres[fIdx - 1]) +
                   (mask & EAST ? 0 : fres[fIdx + 1]) +
                   (mask & SOUTH ? 0 : fres[fIdx - fnx]) +
                   (mask & NORTH ? 0 : fres[fIdx + fnx])) +
        0.0625 *
          ((mask & SW ? 0 : fres[fIdx - fnx - 1]) +
            (mask & SE ? 0 : fres[fIdx - fnx + 1]) +
            (mask & NW ? 0 : fres[fIdx + fnx - 1]) +
            (mask & NE ? 0 : fres[fIdx + fnx + 1]));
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

      const mask = fine.blocked[fIdx];
      if (dx === 0 && dy === 0) {
        fu[fIdx] += cu[crow0 + ic];
      } else if (dx === 1 && dy === 0) {
        fu[fIdx] += 0.5 * ((mask & WEST ? 0 : cu[crow0 + ic]) +
                             (mask & EAST ? 0 : cu[crow0 + ic + 1]));
      } else if (dx === 0 && dy === 1) {
        fu[fIdx] += 0.5 * ((mask & SOUTH ? 0 : cu[crow0 + ic]) +
                             (mask & NORTH ? 0 : cu[crow1 + ic]));
      } else {
        fu[fIdx] += 0.25 * ((mask & SW ? 0 : cu[crow0 + ic]) +
                              (mask & SE ? 0 : cu[crow0 + ic + 1]) +
                              (mask & NW ? 0 : cu[crow1 + ic]) +
                              (mask & NE ? 0 : cu[crow1 + ic + 1]));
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

function gridLayout(outerLoop: Point2D[], holes: HoleLoop[], targetRes: number) {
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

  // Use exact uniform spacing h from cellsX / cellsY
  const h0 = Math.max(bbox.width / Math.max(1, cellsX - 4), bbox.height / Math.max(1, cellsY - 4));
  const minX0 = bbox.cx - 0.5 * cellsX * h0;
  const minY0 = bbox.cy - 0.5 * cellsY * h0;

  return { h0, cellsX, cellsY, numLevels, minX0, minY0 };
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
  const { h0, cellsX, cellsY, numLevels, minX0, minY0 } = gridLayout(outerLoop, holes, targetRes);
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
    return { fine, poDarcy: NaN, wMean: NaN, wMax: NaN, integralW: 0, vCycles: 0, residual: Infinity };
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

  // Stop on the discrete RMS residual. This is separate from spatial accuracy.
  const maxCycles = 26;
  const targetTol = 1e-10;
  let cycles = 1;
  let residual = computeResidual(fine);

  while (cycles < maxCycles && residual > targetTol) {
    vCycle(levels, 0);
    cycles++;
    residual = computeResidual(fine);
  }

  // Cut-cell composite trapezoidal quadrature for integralW = int_Omega w dA.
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

  // Estimate the maximum wall gradient before display decimation.
  let wallShearMaxGrad = 0;
  for (let c = 0; c < cutIndices.length; c++) {
    const idx = cutIndices[c];
    const w = u[idx];
    const thW = cutTW[c];
    const thE = cutTE[c];
    const thS = cutTS[c];
    const thN = cutTN[c];

    const gW = !fine.cutAW[c] ? w / (thW * h) + 0.5 * thW * h : 0;
    const gE = !fine.cutAE[c] ? w / (thE * h) + 0.5 * thE * h : 0;
    const gS = !fine.cutAS[c] ? w / (thS * h) + 0.5 * thS * h : 0;
    const gN = !fine.cutAN[c] ? w / (thN * h) + 0.5 * thN * h : 0;
    const mag = Math.hypot(Math.max(gW, gE), Math.max(gS, gN));
    if (mag > wallShearMaxGrad) wallShearMaxGrad = mag;
  }

  // Decimate each axis independently. A common stride may discard nearly
  // every transverse sample in a long duct, including valid probe locations.
  const strideX = Math.ceil(nx / maxDisplayDim);
  const strideY = Math.ceil(ny / maxDisplayDim);
  const dnx = Math.floor((nx - 1) / strideX) + 1;
  const dny = Math.floor((ny - 1) / strideY) + 1;
  const dTotal = dnx * dny;

  const dMask = new Uint8Array(dTotal);
  const dW = new Float64Array(dTotal);
  const dShear = new Float64Array(dTotal);
  const dx = h * strideX, dy = h * strideY;

  for (let dj = 0; dj < dny; dj++) {
    const fj = Math.min(ny - 1, dj * strideY);
    const fRow = fj * nx;
    const dRow = dj * dnx;
    for (let di = 0; di < dnx; di++) {
      const fi = Math.min(nx - 1, di * strideX);
      const fIdx = fRow + fi;
      const dIdx = dRow + di;

      if (!insideMask[fIdx]) continue;
      dMask[dIdx] = 1;
      dW[dIdx] = u[fIdx];

      // Local gradient magnitude on fine grid
      if (fi > 0 && fi < nx - 1 && fj > 0 && fj < ny - 1) {
        if (isCutCell[fIdx]) {
          const c = cutMap.get(fIdx)!;
          const wW = fine.cutAW[c] ? u[fIdx - 1] : 0;
          const wE = fine.cutAE[c] ? u[fIdx + 1] : 0;
          const wS = fine.cutAS[c] ? u[fIdx - nx] : 0;
          const wN = fine.cutAN[c] ? u[fIdx + nx] : 0;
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
    maxX: minX + (dnx - 1) * dx,
    minY,
    maxY: minY + (dny - 1) * dy,
    dx,
    dy,
    insideMask: dMask,
    wField: dW,
    wallShearField: dShear,
    wallShearMaxGrad,
  };
}

export interface MultigridSolveOptions {
  useRichardson?: boolean;
  /** Increase N up to 2048 when mesh checks fail. Fixed by default for reproducibility. */
  autoRefine?: boolean;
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
  const { useRichardson = false, autoRefine = false, onProgress } = options;
  const requestedN = Math.min(2048, Math.max(64, Math.round(fluid.meshResolution || 256)));
  let fineRes = requestedN;
  const annular = annulusExact(outerLoop, holes, fineRes);
  if (!annular) validateDomain(outerLoop, holes);
  const { areaMm2, perimeterMm, dhMm } = annular ?? computeDomainGeometry(outerLoop, holes);
  if (!annular && !(areaMm2 >= 1e-6 && dhMm >= 1e-6 && Number.isFinite(dhMm)))
    throw new Error('Área ou diâmetro hidráulico fora da faixa numérica.');

  const series = annular ? undefined : rectangleSeries(outerLoop, holes, fineRes);
  const analytic = annular ?? series;
  const quality: SolverQuality = {
    status: analytic ? 'analytic' : 'review', requestedN, effectiveN: fineRes,
    warnings: [], history: [],
  };
  let richardson: RichardsonVerification | undefined;
  let finalPoDarcy: number;
  let finalWMean: number;
  let finalWMax: number;
  let finalIntegralW: number;
  let fineSolution: ReturnType<typeof solveSingleGridMultigrid> | undefined;

  if (analytic) {
    onProgress?.(annular ? 'Calculando perfil radial' : 'Integrando série retangular', 75);
    finalPoDarcy = analytic.poDarcy;
    finalWMean = analytic.wMean;
    finalWMax = analytic.wMax;
    finalIntegralW = analytic.integralW;
  } else {
    const gap = minimumFluidGap(outerLoop, holes);
    quality.gapMm = gap;
    // A solid baffle needs longitudinal extent, not a minimum thickness.
    const feature = Math.min(dhMm, ...holes.map(hole => {
      const { width, height } = getBoundingBox(hole.points, []);
      return Math.max(width, height);
    }));
    const segments = collectSegments(outerLoop, holes);
    const cache = new Map<number, MeshSample>();
    const run = (n: number) => solveSingleGridMultigrid(outerLoop, holes, segments, n, areaMm2, dhMm);
    const enough = (h: number) => feature > 4 * h && (gap === undefined || gap >= 2 * h);
    const summarize = (n: number, s: ReturnType<typeof run>): MeshSample => ({
      n, h: s.fine.h, po: s.poDarcy, mean: s.wMean, peak: s.wMax, rms: s.residual,
      resolved: s.fine.insideCount > 0 && enough(s.fine.h) && s.residual <= 1e-10 &&
        Number.isFinite(s.poDarcy) && s.poDarcy > 0 && s.wMean > 0 && s.wMax > 0,
    });
    // Only scalar summaries survive refinement. Never cache full grid hierarchies.
    const auxiliary = (n: number) => {
      const sample = cache.get(n) ?? summarize(n, run(n));
      cache.set(n, sample);
      return sample;
    };
    let previous: number | undefined;
    for (;;) {
      const canRefine = autoRefine && fineRes < 2048;
      const next = Math.min(2048, 2 * fineRes);
      const check = useRichardson && fineRes >= 256;
      const { h0 } = gridLayout(outerLoop, holes, fineRes);
      if (!enough(h0)) {
        if (canRefine) { fineRes = next; continue; }
        const detail = gap !== undefined && gap < 2 * h0
          ? ` A passagem de ${gap.toPrecision(4)} mm tem menos de dois passos de malha.` : '';
        throw new Error(`Malha insuficiente para a seção ou um dos furos em N=${fineRes}.${detail} ` +
          (fineRes === 2048 ? 'Limite de refinamento atingido.' : 'Refine a malha.'));
      }
      onProgress?.(`Verificando malhas para N=${fineRes}`, 20);
      const coarse = check ? auxiliary(Math.round(fineRes / 4)) : undefined;
      const medium = check ? auxiliary(Math.round(fineRes / 2)) : undefined;
      onProgress?.(`Resolvendo malha N=${fineRes}`, 65);
      const sol = run(fineRes);
      const fine = summarize(fineRes, sol);
      cache.set(fineRes, fine);
      if (Number.isFinite(fine.po) && Number.isFinite(fine.rms))
        quality.history.push({ n: fineRes, po: fine.po, rms: fine.rms });
      if (!fine.resolved) {
        if (canRefine) { fineRes = next; continue; }
        if (!sol.fine.insideCount) throw new Error('Malha insuficiente. Nenhum nó interno.');
        throw new Error('O solucionador não convergiu. Verifique os contornos e a malha.');
      }

      const cells = gap === undefined ? undefined : gap / fine.h;
      const narrow = cells !== undefined && cells < 6;
      const comparison = !narrow && coarse && medium ? verifyMeshes(coarse, medium, fine) : undefined;
      richardson = comparison?.verification;
      finalPoDarcy = richardson?.poExtrapolated ?? fine.po;
      const change = medium?.resolved ? 100 * Math.abs(medium.po - fine.po) / fine.po : undefined;
      const peakChange = medium?.resolved
        ? 100 * Math.abs((medium.peak / medium.mean) / (fine.peak / fine.mean) - 1) : undefined;
      const indicator = comparison && Math.max(comparison.indicator,
        previous === undefined ? 0 : 125 * Math.abs(previous - finalPoDarcy) / finalPoDarcy);
      const uncertain = indicator === undefined || indicator > 0.1 ||
        peakChange === undefined || peakChange > 0.5;
      const noFit = !richardson?.extrapolationApplied;
      // Require one additional check even for a small, non-monotone sequence.
      if (canRefine && (narrow || (useRichardson && (uncertain || (noFit && previous === undefined))))) {
        previous = finalPoDarcy;
        fineRes = next;
        continue;
      }
      quality.effectiveN = fineRes;
      quality.hMm = fine.h;
      quality.gapCells = cells;
      quality.estimatedErrorPct = indicator;
      quality.lastChangePct = change;
      if (narrow) quality.warnings.push('Passagem com menos de seis passos de malha. Verifique a resolução local.');
      if (!check) quality.warnings.push('Sem verificação em três malhas.');
      else if (!comparison && !narrow) quality.warnings.push('Malhas auxiliares insuficientes para verificar a convergência.');
      else if (comparison && noFit) quality.warnings.push('Ordem não confirmada. Mantido o valor da malha fina, sem GCI.');
      if (indicator !== undefined && indicator > 0.1) quality.warnings.push('Indicador de variação de Po acima de 0,1%.');
      if (peakChange !== undefined && peakChange > 0.5) quality.warnings.push('Velocidade máxima variou mais de 0,5%.');
      if (!quality.warnings.length) quality.status = 'estimated';
      else if (autoRefine && fineRes === 2048) quality.warnings.push('Limite de refinamento atingido.');
      fineSolution = sol;
      finalWMean = noFit ? fine.mean : 2 * dhMm * dhMm / finalPoDarcy;
      finalIntegralW = noFit ? sol.integralW : finalWMean * areaMm2;
      // The fitted order is for the integral, not the pointwise maximum.
      finalWMax = fine.peak;
      break;
    }
  }
  if (!(finalIntegralW > 0) || !Number.isFinite(finalIntegralW) ||
      !(finalPoDarcy > 0) || !(finalWMax > 0) || !Number.isFinite(finalPoDarcy) || !Number.isFinite(finalWMax))
    throw new Error('O solucionador não convergiu. Verifique os contornos e a malha.');

  onProgress?.('Gerando campo de velocidades', 95);
  const display = analytic?.display ?? buildDisplayField(fineSolution!.fine, 240);

  const poDarcy = finalPoDarcy;
  const poFanning = poDarcy / 4;
  const shapeFactorVsCircle = poDarcy / 64.0;
  const velocityRatio = finalWMax / finalWMean;
  const saintVenantEff = Math.min(100, ((8 * Math.PI * finalIntegralW) / (areaMm2 * areaMm2)) * 100);
  const intrinsicResistanceM4 = 1e12 / finalIntegralW;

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

  const darcyFrictionFactor = reynolds > 0 ? poDarcy / reynolds : 0;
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
    iterations: fineSolution?.vCycles ?? 0,
    residual: fineSolution?.residual ?? null,
    seriesTerms: series?.terms,
    seriesRelativeTail: series?.truncation,
    solveTimeMs,
    quality,
    annulus: annular ? holes[0].concentric : undefined,
    solverMethod: annular
      ? 'Anel concêntrico analítico'
      : series
      ? 'Série de Fourier retangular'
      : richardson?.extrapolationApplied
      ? `Multigrid FMG/V-Cycle + Richardson (N=${fineRes})`
      : `Multigrid FMG/V-Cycle (N=${fineRes})`,
    activeGridNodes: fineSolution?.fine.insideCount,
    blockedGridEdges: fineSolution?.fine.hiddenEdges,
    richardson,
  };

  return {
    samplingDomain: { outerLoop, holes },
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
