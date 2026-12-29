// After installing dependencies, run: node --import tsx scripts/validate-comparison.mjs
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ComparatorView } from '../src/components/ComparatorView.tsx';
import { formatComparisonCsv } from '../src/utils/formatters.ts';

// Synthetic results isolate the comparator, including data predating SolverQuality.
function item(label, solverMethod, quality) {
  return {
    id: label, label, shapeType: 'svg', outerLoop: [], holes: [],
    fluid: { name: 'Teste', meshResolution: 256 },
    metrics: {
      areaMm2: 1, perimeterMm: 4, dhMm: 1, poDarcy: 64, poFanning: 16, velocityRatio: 2,
      saintVenantEff: 100, reynolds: 10, dpPerMeterPa: 1, headLossM: 0.25,
      solverMethod, quality,
    },
  };
}

const items = [
  item('A', 'Série', { status: 'analytic', effectiveN: 256, warnings: [] }),
  item('B', 'FMG', { status: 'estimated', effectiveN: 512, warnings: [] }),
  item('C; "SVG"', 'FMG', {
    status: 'review', effectiveN: 2048, warnings: ['Folga; "fina"', 'Limite atingido.'],
  }),
  item('Antigo'),
  item('Parcial', 'Outro', { warnings: ['Verificar.'] }),
];

const [header, analytic, estimated, review, legacy, partial] = formatComparisonCsv(items).split('\n');
assert.ok(header.startsWith('\uFEFFSeção;Tipo;') && header.split(';').length === 16);
assert.ok(header.endsWith(';Estado numérico;Método;N efetivo;Avisos'));
assert.ok(analytic.endsWith(';"analytic";"Série";"";""'));
assert.ok(estimated.endsWith(';"estimated";"FMG";"512";""'));
assert.ok(review.startsWith('"C; ""SVG""";'));
assert.ok(review.endsWith(';"review";"FMG";"2048";"Folga; ""fina"" | Limite atingido."'));
assert.ok(legacy.endsWith(';"unknown";"Não informado";"";""'));
assert.ok(partial.endsWith(';"unknown";"Outro";"";"Verificar."'));

const html = renderToStaticMarkup(createElement(ComparatorView, { items }));
const rows = html.match(/<tr\b.*?<\/tr>/gs).slice(1);
assert.equal(rows.length, items.length);
assert.match(rows[0], /Solução analítica.*Série.*Sem malha de integração/);
assert.doesNotMatch(rows[0], /N efetivo/);
assert.match(rows[1], /Estimativa numérica.*FMG.*N efetivo 512/);
assert.match(rows[2], /Revisão necessária.*FMG.*N efetivo 2048.*Folga; &quot;fina&quot;.*Limite atingido/);
for (const row of rows.slice(3)) {
  assert.match(row, /data-quality="unknown".*Sem avaliação de confiabilidade/);
  assert.doesNotMatch(row, /N efetivo|Solução analítica|Estimativa numérica/);
}
assert.match(rows[4], /Outro.*Verificar/);
console.log('Comparador e CSV OK (analítico, estimativa, revisão, legado e metadados parciais).');
