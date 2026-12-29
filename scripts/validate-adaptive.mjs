// Node 24. Run with node scripts/validate-adaptive.mjs. No network required.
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
const { generateParametricGeometry: generate, DEFAULT_PARAMETRIC_PARAMS } = await import('../src/engine/geometry.ts');
const { verifyMeshes } = await import('../src/engine/meshVerification.ts');
const { minimumFluidGap } = await import('../src/engine/fluidGap.ts');
const fluid = {
  name: 'Sintético', viscosityPaS: 0.001, densityKgM3: 1000, lengthM: 1,
  flowInputMode: 'velocity', flowRateLMin: 0.12, meanVelocityMS: 0.01, meshResolution: 256,
};
const run = ({outerLoop, holes}, autoRefine = true, useRichardson = true) =>
  solve(outerLoop, holes, fluid, undefined, {useRichardson, autoRefine});
const section = (type, params) => generate(type, {...DEFAULT_PARAMETRIC_PARAMS, ...params});
const rect = (x,y,w,h) => [[x,y],[x+w,y],[x+w,y+h],[x,y+h]].map(([x,y]) => ({x,y}));
const log = (test, data) => console.log(JSON.stringify({test, ...data}));

for (const [innerDiameterMm, ref] of [[10, 95.250160636451], [19.9, 95.99995979913206], [19.999999, 96]]) {
  const g = section('annulus', {diameterMm:20, innerDiameterMm, eccentricityMm:0});
  const result = run(structuredClone(g));
  const m = result.metrics;
  assert.equal(m.quality.status, 'analytic');
  assert.equal(m.richardson, undefined);
  assert.equal(m.residual, null);
  assert.ok(Math.abs(m.poDarcy-ref) < 1e-11);
  assert.equal(m.dhMm, 20-innerDiameterMm);
  assert.equal(probe(result, 0, 0).inside, false);
  const p = probe(result, (20+innerDiameterMm)/4, 0);
  assert.ok(p.inside && p.uNormMean > 1.4 && p.uNormMean < 1.6);
  log('anel', {innerDiameterMm, po:m.poDarcy, ratio:p.uNormMean});
}
const edited = section('annulus', {diameterMm:20, innerDiameterMm:10, eccentricityMm:0});
edited.holes[0].points[0].x += 0.001;
assert.equal(run(edited, false).metrics.annulus, undefined);
const thin = section('rectangle', {widthMm:20, heightMm:0.02, cornerRadiusMm:0});
const exact = run(thin).metrics;
assert.ok(exact.seriesTerms && exact.quality.status === 'analytic');
log('retângulo 1000:1', {po:exact.poDarcy});

const duct = {outerLoop:rect(-16,-1,32,2), holes:[]};
const manual = run(duct, false).metrics;
assert.equal(manual.quality.status, 'review');
assert.equal(manual.quality.effectiveN, 256);
const automatic = run(duct).metrics;
assert.equal(automatic.quality.status, 'estimated');
assert.ok(automatic.quality.effectiveN > 256 && automatic.quality.effectiveN <= 2048);
assert.ok(automatic.quality.estimatedErrorPct <= 0.1);
assert.equal(automatic.quality.history[0].po, manual.richardson.poFine);
const fixed = run(duct, false, false).metrics;
assert.equal(fixed.poDarcy, manual.richardson.poFine);
assert.equal(fixed.richardson, undefined);
log('refinamento', automatic.quality);

const holes = [5.01,-5.03].map((x,i) => ({id:String(i),points:rect(x,-8,0.02,16)}));
const outerLoop = rect(-10,-10,20,20);
assert.equal(minimumFluidGap(outerLoop,holes), 2);
const wall = run({outerLoop,holes}).metrics;
assert.ok(Math.abs(wall.poDarcy / 64.586476916644 - 1) < 0.001);
assert.equal(wall.quality.status, 'review');
assert.equal(wall.richardson?.gciFinePct, undefined);
log('paredes', {po:wall.poDarcy, ...wall.quality});
const slit = {outerLoop,holes:[{id:'a',points:rect(0,-2,9.99,4)}]};
assert.throws(() => run(slit), /Malha insuficiente.*2048/);
log('passagem', {mm:0.01, blocked:true});

const sample = (h,n,po=70+h**1.7) => ({h,n,po,peak:2,mean:1,rms:0,resolved:true});
const a=sample(0.33,83), b=sample(0.19,167), c=sample(0.08,333);
const v=verifyMeshes(a,b,c).verification;
assert.ok(Math.abs(v.observedOrderP-1.7)<1e-10 && Math.abs(v.poExtrapolated-70)<1e-12);
const swing=verifyMeshes(a,b,sample(0.08,333,70.1));
assert.equal(swing.verification.extrapolationApplied, false);
assert.equal(swing.verification.gciFinePct, undefined);
assert.ok(swing.indicator>0);
assert.equal(verifyMeshes(a,{...b,resolved:false},c), undefined);
log('verificação', {p:v.observedOrderP, po:v.poExtrapolated, oscillating:swing.indicator});

const ellipse = section('ellipse',{widthMm:200, heightMm:4});
const field = run(ellipse);
const local = probe(field,0,1.82);
const expected = 2 * fluid.meanVelocityMS * (1 - 0.91 ** 2);
assert.ok(field.dy < field.dx && local.inside);
assert.ok(Math.abs(local.uLocalMS-expected) < 0.005 * (2*fluid.meanVelocityMS));
log('sonda elíptica', {velocity:local.uLocalMS, expected});
