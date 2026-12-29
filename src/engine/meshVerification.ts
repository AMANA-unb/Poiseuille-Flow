import type { RichardsonVerification } from '../types/duct';

export interface MeshSample {
  n: number;
  h: number;
  po: number;
  peak: number;
  mean: number;
  rms: number;
  resolved: boolean;
}

export function verifyMeshes(coarse: MeshSample, medium: MeshSample, fine: MeshSample) {
  if (![coarse, medium, fine].every(m => m.resolved)) return;
  const f3 = coarse.po, f2 = medium.po, f1 = fine.po;
  const diff32 = f3 - f2, diff21 = f2 - f1;
  const r21 = medium.h / fine.h, r32 = coarse.h / medium.h;
  if (!(r21 > 1 && r32 > 1)) return;
  const verification: RichardsonVerification = {
    coarseRes: coarse.n, mediumRes: medium.n, fineRes: fine.n,
    poCoarse: f3, poMedium: f2, poFine: f1, extrapolationApplied: false,
  };
  // Fit f(h) = f(0) + C h^p with the actual, possibly unequal refinement ratios.
  if (diff32 * diff21 > 0 && Math.min(Math.abs(diff21), Math.abs(diff32)) > 1e-8) {
    const ratio = diff32 / diff21;
    const model = (p: number) => r21 ** p * Math.expm1(p * Math.log(r32)) / Math.expm1(p * Math.log(r21));
    let lo = 1.1, hi = 2.6;
    if (ratio >= model(lo) && ratio <= model(hi)) {
      for (let i = 0; i < 48; i++) {
        const mid = (lo + hi) / 2;
        if (model(mid) < ratio) lo = mid; else hi = mid;
      }
      const p = (lo + hi) / 2;
      const correction = -diff21 / Math.expm1(p * Math.log(r21));
      const estimate = f1 + correction;
      if (Number.isFinite(estimate) && estimate > 0) {
        verification.extrapolationApplied = true;
        verification.poExtrapolated = estimate;
        verification.observedOrderP = p;
        verification.uncertaintyAbs = 1.25 * Math.abs(correction);
        verification.gciFinePct = 100 * verification.uncertaintyAbs / f1;
      }
    }
  }
  // Empirical screening only. Keep the GCI tied to the raw fine solution.
  // Without an accepted fit, retain the full spread of the three observations.
  const spread = Math.max(f1, f2, f3) - Math.min(f1, f2, f3);
  const indicator = verification.gciFinePct === undefined
    ? 125 * spread / f1
    : Math.max(verification.gciFinePct, 125 * Math.abs(diff21) / (f1 * (r21 ** 2 - 1)));
  return { verification, indicator };
}
