import type { Point2D, HoleLoop } from '../types/duct';

// Long side a, short side b (mm). Local coordinates are along and across the duct.
type Frame = {
  a: number; b: number; cx: number; cy: number; ux: number; uy: number; tol: number;
  minX: number; minY: number; maxX: number; maxY: number;
};

function identify(outer: Point2D[]): Frame | undefined {
  if (outer.length !== 4 || outer.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return;
  const edges = outer.map((p, i) => ({
    x: outer[(i + 1) % 4].x - p.x,
    y: outer[(i + 1) % 4].y - p.y,
  }));
  const lengths = edges.map(e => Math.hypot(e.x, e.y));
  const k = lengths[0] >= lengths[1] ? 0 : 1;
  const a = (lengths[k] + lengths[k + 2]) / 2;
  const b = (lengths[1 - k] + lengths[3 - k]) / 2;
  if (!(b > 0 && Number.isFinite(a) && a >= 20 * b * (1 - 1e-13))) return;
  const xs = outer.map(p => p.x), ys = outer.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.max(a, Math.abs(minX), Math.abs(maxX), Math.abs(minY), Math.abs(maxY));
  const tol = Math.min(1e-9 * b, 32 * Number.EPSILON * scale);
  // Opposite sides must be opposite vectors; parallelograms also need a right angle.
  for (let i = 0; i < 2; i++) {
    if (Math.hypot(edges[i].x + edges[i + 2].x, edges[i].y + edges[i + 2].y) > tol) return;
  }
  const ux = edges[k].x / lengths[k], uy = edges[k].y / lengths[k];
  const side = edges[1 - k];
  if (Math.abs(ux * side.x + uy * side.y) > tol) return;
  return { a, b, ux, uy, tol, cx: minX + (maxX - minX) / 2, cy: minY + (maxY - minY) / 2,
    minX, maxX, minY, maxY };
}

const pi = Math.PI;
const empty = () => ({ inside: false, w: 0, gradient: 0 });

// Near the short end, direct differentiation of the sine series converges
// slowly. Integrate sum_{n odd} exp(n*pi*z)/n = log(-coth(pi*z/2))/2 twice,
// for z = -d + i*t. The regular part of the log has Taylor coefficients
// (-1)^(j-1) * eta(2j)/j, eta(s) = (1 - 2^(1-s))*zeta(s).
// |z|^2 <= 0.254 here. Retain 24 powers, with eta rounded to 1 for j > 12.
// This approximation affects only field sampling, not the hydraulic integral.
const eta = [
  0.8224670334241132, 0.9470328294972459, 0.9855510912974352, 0.996233001852648,
  0.9990395075982714, 0.9997576851438582, 0.9999391703459798, 0.9999847642149061,
  0.9999961878696102, 0.9999990466115815, 0.9999997616132308, 0.9999999403988924,
];

function nearEnd(d: number, t: number) {
  const re = d * d - t * t, im = -2 * d * t;
  const logR = Math.log(2 / (pi * Math.hypot(d, t))), angle = Math.atan2(t, d);
  let aRe = (logR + 1) / 2, aIm = angle / 2;
  let bRe = (logR + 1.5) / 4, bIm = angle / 4;
  let pr = re, pIm = im;
  for (let j = 1; j <= 24; j++) {
    const c = (eta[j - 1] ?? 1) / (2 * j * (2 * j + 1));
    aRe += pr * c;
    aIm += pIm * c;
    bRe += pr * c / (2 * j + 2);
    bIm += pIm * c / (2 * j + 2);
    const next = -re * pr + im * pIm;
    pIm = -re * pIm - im * pr;
    pr = next;
  }
  const w = -t * t / 2 - 4 / pi * (re * bIm + im * bRe);
  const gx = 4 / pi * (t * aRe - d * aIm);
  const gy = -t + 4 / pi * (d * aRe + t * aIm);
  return { w, gx, gy };
}

function evaluate(f: Frame, x: number, y: number) {
  const px = x - f.cx, py = y - f.cy;
  const end = f.a / 2 - Math.abs(px * f.ux + py * f.uy);
  const side = f.b / 2 - Math.abs(py * f.ux - px * f.uy);
  if (!(end >= -f.tol && side >= -f.tol)) return empty();
  const d = end <= f.tol ? 0 : end / f.b;
  const t = side <= f.tol ? 0 : side / f.b;
  if (d === 0 && t === 0) return empty();
  const inside = d > 0 && t > 0;
  // w/b^2 is the plane Poiseuille parabola minus the harmonic extension
  // of its two end values. For a/b >= 20 the omitted denominator correction
  // 1 + exp(-n*pi*a/b) differs from unity by less than 6e-28.
  let w = t * (1 - t) / 2, gx = 0, gy = 0.5 - t;
  if (d <= 1 / 16) {
    // The opposite end contributes less than 7e-28 at these distances.
    ({ w, gx, gy } = nearEnd(d, t));
  } else if (d < 13) {
    const far = f.a / f.b - d;
    for (let n = 1; n <= 255; n += 2) {
      const k = n * pi, en = Math.exp(-k * d);
      if (en < 1e-18) break;
      const ef = Math.exp(-k * far), sin = Math.sin(k * t), c = 4 / (k * k);
      w -= c * sin * (en + ef) / k;
      gx += c * sin * (en - ef);
      gy -= c * Math.cos(k * t) * (en + ef);
    }
  }
  return { inside, w: inside ? Math.max(0, w) * f.b * f.b : 0, gradient: f.b * Math.hypot(gx, gy) };
}

/** Return w [mm²] and |grad w| [mm] at a physical point, independent of the display raster. */
export function sampleRectangle(outer: Point2D[], x: number, y: number) {
  const f = identify(outer);
  return f ? evaluate(f, x, y) : empty();
}

function render(f: Frame, resolution: number, wallShearMaxGrad: number) {
  const { minX, maxX, minY, maxY } = f;
  const nominal = Number.isFinite(resolution) ? resolution : 256;
  const long = 2 * Math.ceil(Math.max(128, Math.min(1024, nominal)) / 2);
  const short = Math.min(128, Math.max(48, 2 * Math.ceil(long / 8)));
  // For oblique rectangles the same (even) count along both axes keeps
  // the center and a diagonal through the thin duct. At most 769² samples.
  const oblique = Math.min(768, Math.max(long, 2 * Math.ceil(4 * f.a / f.b)));
  const horizontal = Math.abs(f.uy) <= 1e-14, vertical = Math.abs(f.ux) <= 1e-14;
  const nx = 1 + (horizontal ? long : vertical ? short : oblique);
  const ny = 1 + (horizontal ? short : vertical ? long : oblique);
  const dx = (maxX - minX) / (nx - 1), dy = (maxY - minY) / (ny - 1);
  const insideMask = new Uint8Array(nx * ny);
  const wField = new Float64Array(nx * ny), wallShearField = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const r = evaluate(f, minX + i * dx, minY + j * dy);
      const idx = j * nx + i;
      insideMask[idx] = r.inside ? 1 : 0;
      wField[idx] = r.w;
      wallShearField[idx] = r.gradient;
    }
  }
  return { nx, ny, minX, maxX, minY, maxY, dx, dy, insideMask, wField, wallShearField, wallShearMaxGrad };
}

/** Analytic rectangle solution for -Δw = 1 with no-slip boundaries.
 * Returns undefined for other domains. The display is never integrated.
 */
export function rectangleSeries(outer: Point2D[], holes: HoleLoop[], resolution: number) {
  if (holes.length !== 0) return;
  const f = identify(outer);
  if (!f) return;
  const { a, b } = f;
  const terms = 256, last = 2 * terms - 1;
  let sum = 0;
  for (let n = last; n >= 1; n -= 2) sum += Math.tanh(n * pi * a / (2 * b)) / n ** 5;
  const factor = 192 / pi ** 5 * (b / a);
  const correction = 1 - factor * sum;
  const wMean = b * b / 12 * correction;
  const dh = 2 * b / (1 + b / a);
  const wMax = evaluate(f, f.cx, f.cy).w;
  // Symmetry and monotonicity place the shear maximum at a long-side midpoint.
  const wallShearMaxGrad = evaluate(f, f.cx - f.uy * b / 2, f.cy + f.ux * b / 2).gradient;
  // Sum of omitted positive odd 1/n^5 <= integral_last^infinity dx/(2*x^5).
  // Relative bound for mean and Po only, excluding floating-point roundoff.
  const tail = factor / (8 * last ** 4);
  return {
    display: render(f, resolution, wallShearMaxGrad),
    wMean, wMax, integralW: a * b * wMean, poDarcy: 2 * dh * dh / wMean,
    terms, truncation: tail / (correction - tail),
  };
}
