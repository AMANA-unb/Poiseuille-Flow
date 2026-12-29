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
const { generateParametricGeometry } = await import('../src/engine/geometry.ts');
const { solvePoiseuilleMultigrid } = await import('../src/engine/multigridSolver.ts');

const resolution = Number(process.argv[2] ?? 256);
assert(Number.isInteger(resolution) && resolution >= 256 && resolution <= 2048, 'Use a resolution from 256 to 2048.');
const fluid = {name:'Water', viscosityPaS:1e-3, densityKgM3:1000, lengthM:1,
  flowInputMode:'velocity', flowRateLMin:1, meanVelocityMS:0.01, meshResolution:resolution };
const params = {diameterMm:20, widthMm:20, heightMm:20, cornerRadiusMm:0,
  innerDiameterMm:10, eccentricityMm:0,sides:4,topWidthMm:10,finCount:5,finDepthRatio:0.2,cutRatio:0.5};

function rectangularPo(r) {
  let sum = 0;
  for (let n=1;n<=9999;n+=2) sum += Math.tanh(n*Math.PI*r/2)/n**5;
  return 24*(2*r/(r+1))**2/(1-192*sum/(Math.PI**5*r));
}
function semicircularPo() {
  let sum = 0;
  for (let n=1;n<=9999;n+=2) sum += 1/(n*n*(n+2)**2);
  const mean = 4*sum/Math.PI**2;
  return 2*(2*Math.PI/(Math.PI+2))**2/mean;
}
const eta = 0.5;
const annularPo = 64*(1-eta)**2/(1+eta**2-(1-eta**2)/Math.log(1/eta));
const cases = [
  ['Círculo','circle',{},64],
  ['Quadrado','rectangle',{},rectangularPo(1)],
  ['Retângulo 4:1','rectangle',{widthMm:80},rectangularPo(4)],
  ['Semicírculo','semicircle',{cutRatio:0},semicircularPo()],
  ['Anel concêntrico 1:2','annulus',{},annularPo],
];
for (const [name, shape, overrides, expected] of cases) {
  const {outerLoop,holes} = generateParametricGeometry(shape,{...params,...overrides});
  const m = solvePoiseuilleMultigrid(outerLoop, holes, fluid, expected, {useRichardson:true}).metrics;
  const errorPct=100*Math.abs(m.poDarcy-expected)/expected;
  console.log(JSON.stringify({name,resolution,expected,computed:m.poDarcy,errorPct,residual:m.residual,
    poFine:m.richardson?.poFine, order:m.richardson?.observedOrderP, gci:m.richardson?.gciFinePct}));
  assert(Number.isFinite(errorPct)&&errorPct<0.1, name+': erro de Po acima de 0,1%');
  assert(Math.abs(m.poFanning*4-m.poDarcy)<1e-12);
}


const circle = generateParametricGeometry('circle', params);
const low = solvePoiseuilleMultigrid(circle.outerLoop, circle.holes, {...fluid,meshResolution:128}, 64, {useRichardson:true}).metrics;
assert.equal(low.richardson, undefined, 'Sem estimativa de três malhas para resolução abaixo de 256');
