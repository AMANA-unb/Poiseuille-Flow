import type { Point2D, HoleLoop } from '../types/duct';

export const ANNULUS_OUTER_N = 2048;

/** A polygon with fewer sides may intersect the outer chords at tiny gaps.
 * In that case use matching, angularly aligned sides on both boundaries. */
export function annulusInnerN(R: number, r: number, eccentricity: number) {
  return r + eccentricity < R * Math.cos(Math.PI / ANNULUS_OUTER_N) ? 1536 : ANNULUS_OUTER_N;
}

function matches(points: Point2D[], radius: number, n: number, clockwise: boolean) {
  if (points.length !== n) return false;
  // Require exactly the generated, origin-centered contour. Structured cloning
  // preserves these doubles. Edits, reordering and resampling invalidate it.
  for (let i = 0; i < n; i++) {
    const theta = (2 * Math.PI * i) / n;
    const p = points[clockwise ? n - 1 - i : i];
    if (p.x !== radius * Math.cos(theta) || p.y !== radius * Math.sin(theta)) return false;
  }
  return true;
}

function parameters(R: number, r: number) {
  if (!(Number.isFinite(R) && r > 0 && r < R)) return;
  const gap = R - r, sum = R + r, z = gap / sum, zz = z * z;
  const logRatio = Math.log1p(gap / r);
  // C is the squared radial location of the maximum. B avoids the
  // cancellation in R² + r² - 2C for nearly identical radii:
  // C = (sum/2)² (1 - z² B), B = (1 - z / atanh(z)) / z².
  let B: number;
  if (z <= 0.25) {
    let q = 0;
    for (let j = 13; j >= 0; j--) q = 1 / (2 * j + 3) + zz * q;
    B = q / (1 + zz * q);
  } else {
    B = (1 - 2 * z / logRatio) / zz;
  }
  const C = gap * sum / (2 * logRatio);
  const peak = Math.sqrt(C);
  // Do not subtract nearly equal radii when evaluating the maximum.
  const dPeak = z <= 0.25
    ? gap / 2 * (1 - z * B / (1 + Math.sqrt(1 - zz * B)))
    : peak - r;
  const gInner = z <= 0.25 ? gap * (2 - z * (1 + B)) / (4 * (1 - z)) : (C / r - r) / 2;
  const gOuter = z <= 0.25 ? -gap * (2 + z * (1 + B)) / (4 * (1 + z)) : (C / R - R) / 2;
  const wMean = gap * gap * (1 + B) / 16;
  const poDarcy = 128 / (1 + B);
  return { R, r, gap, z, B, C, dPeak, gInner, gOuter, wMean, poDarcy };
}
type Model = NonNullable<ReturnType<typeof parameters>>;

export function annulusPo(R: number, r: number) {
  return parameters(R, r)?.poDarcy;
}

// Signed displacement s from a wall of radius a, whose signed slope is g.
// Use the local remainder of log1p(s/a) so w stays accurate as s -> 0.
function value(C: number, a: number, g: number, s: number) {
  const x = s / a;
  if (Math.abs(x) > 0.125) return C / 2 * Math.log1p(x) - s * (2 * a + s) / 4;
  let q = 0;
  for (let n = 18; n >= 2; n--) q = 1 / n - x * q;
  return s * g - s * s / 4 - C / 2 * x * x * q;
}

const empty = () => ({ inside: false, w: 0, gradient: 0 });

function radial(m: Model, rho: number) {
  const { R, r, C, gap, gInner, gOuter, z, B } = m;
  const inner = rho - r, outer = R - rho;
  const tol = Math.min(gap * 1e-6, Number.EPSILON * 8 * R);
  if (!(inner >= -tol && outer >= -tol)) return empty();
  if (inner <= tol || outer <= tol)
    return { inside: false, w: 0, gradient: inner <= tol ? gInner : -gOuter };
  const w = inner <= outer ? value(C, r, gInner, inner) : value(C, R, gOuter, -outer);
  const u = (inner - outer) / gap;
  const gradient = z <= 0.25
    ? gap * Math.abs(2 * u + z * (B + u * u)) / (4 * (1 + z * u))
    : Math.abs(C / rho - rho) / 2;
  return { inside: true, w, gradient };
}

/** Sample the continuous solution in mm. The gradient magnitude is in mm. */
export function sampleAnnulus(outerRadius: number, innerRadius: number, x: number, y: number) {
  const m = parameters(outerRadius, innerRadius);
  return m ? radial(m, Math.hypot(x, y)) : empty();
}

function render(m: Model, resolution: number) {
  // A raster cannot resolve an arbitrarily thin ring. For subpixel gaps
  // choose a radius with many lattice samples (325² = i²+j²), including
  // the four axial maxima. Neither the integral nor the probe uses pixels.
  const requested = Number.isFinite(resolution) ? resolution : 256;
  const half = Math.max(80, Math.min(384, Math.ceil(requested / 2)));
  const thin = half * m.gap / m.R < 2;
  const dx = thin ? (m.r + m.dPeak) / 325 : m.R / half;
  const cells = thin ? Math.ceil(m.R / dx) : half;
  const extent = cells * dx, n = 2 * cells + 1;
  const insideMask = new Uint8Array(n * n);
  const wField = new Float64Array(n * n);
  const wallShearField = new Float64Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const idx = j * n + i;
      const p = radial(m, dx * Math.hypot(i - cells, j - cells));
      insideMask[idx] = p.inside ? 1 : 0;
      wField[idx] = p.w;
      wallShearField[idx] = p.gradient;
    }
  }
  return {
    nx: n, ny: n, minX: -extent, maxX: extent, minY: -extent, maxY: extent, dx, dy: dx,
    insideMask, wField, wallShearField, wallShearMaxGrad: m.gInner,
  };
}

/** Only labeled, unmodified parametric concentric annuli use this branch. */
export function annulusExact(outer: Point2D[], holes: HoleLoop[], resolution: number) {
  if (holes.length !== 1 || holes[0].id !== 'core_annulus' || !holes[0].concentric) return;
  const { outerRadius: R, innerRadius: r } = holes[0].concentric;
  const m = parameters(R, r);
  if (!m || !matches(outer, R, ANNULUS_OUTER_N, false) ||
      !matches(holes[0].points, r, annulusInnerN(R, r, 0), true)) return;
  const perimeterMm = 2 * Math.PI * (R + r);
  const areaMm2 = perimeterMm * m.gap / 2;
  const dhMm = 2 * m.gap;
  return {
    display: render(m, resolution),
    wMean: m.wMean, wMax: value(m.C, r, m.gInner, m.dPeak),
    integralW: m.wMean * areaMm2, poDarcy: m.poDarcy,
    areaMm2, perimeterMm, dhMm,
  };
}
