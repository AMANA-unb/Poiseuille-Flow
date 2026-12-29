// Node 24. No network, application startup or dependencies required.
// Numerical references and independent assembly are described in the V2 audit.
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL && !/\.[a-z]+$/i.test(specifier)) {
      const url = new URL(specifier + '.ts', context.parentURL);
      if (url.protocol === 'file:' && existsSync(url)) return nextResolve(url.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { solvePoiseuilleMultigrid: solve } = await import('../src/engine/multigridSolver.ts');
const { probeSolverField: probe } = await import('../src/engine/poissonSolver.ts');
const { generateParametricGeometry, DEFAULT_PARAMETRIC_PARAMS } = await import('../src/engine/geometry.ts');

const fluid = {
  name: 'Sintético', viscosityPaS: 0.002, densityKgM3: 1000, lengthM: 1.5,
  flowInputMode: 'velocity', flowRateLMin: 0.096, meanVelocityMS: 0.01, meshResolution: 512,
};
const rect = (x, y, w, h) => [[x,y], [x+w,y], [x+w,y+h], [x,y+h]].map(([x,y]) => ({x,y}));
function relative(value, target, tolerance) {
  assert.ok(Math.abs(value / target - 1) < tolerance, value + ' vs. ' + target);
}
const emit = data => console.log(JSON.stringify(data));

// Two 20 micrometre baffles in a 20 mm square. Sparse LU on the same
// cut grid checks the operator. Fitted biquadratic elements check the PDE.
const square = rect(-10, -10, 20, 20);
for (const [x, ref, count, lu] of [
  [5.01, 64.586476916644, 814, 64.585023508046],
  [4.99, 64.917574510577, 0, 64.923964677084],
]) {
  for (const horizontal of [false, true]) {
    const holes = [rect(x,-8,.02,16),rect(-x-.02,-8,.02,16)].map((points, id) => ({
      id: String(id), points: horizontal ? points.map(({x,y}) => ({x:y, y:x})) : points,
    }));
    const result = solve(square, holes, fluid, undefined, { useRichardson: true });
    const m = result.metrics;
    assert.equal(m.blockedGridEdges, count);
    assert.ok(Number.isFinite(m.residual) && m.residual <= 1e-10);
    relative(m.poDarcy, ref, 1e-4);
    relative(m.richardson?.poFine ?? m.poDarcy, lu, 1e-10);
    assert.equal(m.poDarcy, 4 * m.poFanning);
    for (const sign of [-1, 1]) {
      for (const p of [x, x + .01, x + .02]) {
        const sample = horizontal ? probe(result, 0, sign*p) : probe(result, sign*p, 0);
        assert.equal(sample.inside, false);
        assert.equal(sample.uLocalMS, 0);
      }
    }
    assert.ok(probe(result, 0, 0).uLocalMS > 0);
    emit({x, horizontal, blocked: count, po: m.poDarcy, ref, rms: m.residual});
  }
}

// For a/b = 1000, tanh(n*pi*a/(2*b)) differs from 1 by < 2 exp(-1000*pi).
// The odd inverse fifth powers sum to 31*zeta(5)/32.
const zeta5 = 1.0369277551433699263;
const mean = .02**2 / 12 * (1 - 192 * 31 * zeta5 / (32 * 1000 * Math.PI**5));
const dh = 2 * .02 / 1.001;
const po = 2 * dh**2 / mean;
const {outerLoop} = generateParametricGeometry('rectangle', {
  ...DEFAULT_PARAMETRIC_PARAMS, widthMm: 20, heightMm: .02, cornerRadiusMm: 0,
});
for (const n of [256, 512, 1024, 2048]) {
  // An intentionally incorrect optional comparison value must not change the solution.
  const result = solve(outerLoop, [], {...fluid, meshResolution: n}, 64, {useRichardson: true});
  const m = result.metrics;
  relative(m.areaMm2, .4, 1e-12);
  relative(result.wMean, mean, 1e-12);
  relative(m.poDarcy, po, 1e-12);
  relative(m.poFanning, po / 4, 1e-12);
  relative(m.totalDpPa, fluid.viscosityPaS * fluid.meanVelocityMS * fluid.lengthM / (mean * 1e-6), 1e-12);
  relative(m.pumpingPowerW, .4e-6 * fluid.meanVelocityMS * m.totalDpPa, 1e-12);
  relative(m.wallShearAvgPa, m.dpPerMeterPa * dh * .001 / 4, 1e-12);
  relative(probe(result, 0, .0091).uNormMean, (.01**2 - .0091**2) / (2 * mean), 1e-12);
  assert.equal(probe(result, 0, .01).inside, false);
  assert.equal(m.richardson, undefined);
  assert.equal(m.residual, null);
  assert.ok(m.seriesTerms > 0 && m.seriesRelativeTail < 1e-12);
  emit({n, po: m.poDarcy, ref: po, dp: m.totalDpPa, power: m.pumpingPowerW});
}

const translated = solve(rect(1e7, 1e7, 20, .02), [], fluid);
relative(translated.metrics.areaMm2, .4, 1e-7);
relative(translated.metrics.totalDpPa, fluid.viscosityPaS * fluid.meanVelocityMS * fluid.lengthM / (mean * 1e-6), 1e-7);
// Neither a near-rectangle nor a perforated rectangle is eligible for the series.
const trap = outerLoop.map((p,i) => i === 2 ? {...p, x:p.x-.001} : p);
assert.throws(() => solve(trap, [], fluid), /Malha insuficiente/);
assert.throws(() => solve(outerLoop, [{id:'h', points:rect(-1,-.005,2,.01)}], fluid), /Malha insuficiente/);
assert.throws(() => solve(square, [{id:'h', points:rect(-9.99,-9.99,19.98,19.98)}], fluid), /Malha insuficiente/);
