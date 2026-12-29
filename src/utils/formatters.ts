import type { ComparisonItem, FluidConfig, ShapeType, SolverMetrics } from '../types/duct';

export function formatNumber(val: number, decimals = 2): string {
  if (!Number.isFinite(val)) return '—';
  return val.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatSmart(val: number): string {
  if (!Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  if (abs === 0) return '0,00';
  if (abs >= 10000 || abs < 0.001) {
    return val.toExponential(3).replace('.', ',');
  }
  if (abs >= 100) return formatNumber(val, 2);
  if (abs >= 1) return formatNumber(val, 3);
  return formatNumber(val, 4);
}

export function formatSignedPct(val: number): string {
  if (!Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${formatNumber(val, 2)}%`;
}

export function getShapeLabel(shape: ShapeType): string {
  const labels: Record<ShapeType, string> = {
    circle: 'Circular',
    rectangle: 'Retangular',
    ellipse: 'Elíptica',
    triangle: 'Triangular',
    trapezoid: 'Trapezoidal',
    polygon: 'Polígono Regular',
    annulus: 'Anular',
    semicircle: 'Semicircular / D',
    stadium: 'Oblongo / Estádio',
    star: 'Aletado / Estrelado',
    custom: 'Desenho Livre CAD',
    svg: 'Contorno SVG',
  };
  return labels[shape] || shape;
}

export function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Preserve small non-zero values (e.g. efficiency in a very thin annulus).
function decimal(value: number, digits: number) {
  return value !== 0 && Math.abs(value) < 10 ** -digits
    ? value.toExponential(5) : value.toFixed(digits);
}

export function exportStudyCsv(
  title: string,
  shapeType: ShapeType,
  fluid: FluidConfig,
  metrics: SolverMetrics
) {
  const rows: [string, string, string][] = [
    ['Software', 'Poiseuille Studio', ''],
    ['Estudo', title, ''],
    ['Tipo de Seção', getShapeLabel(shapeType), ''],
    ['Área Transversal (A)', decimal(metrics.areaMm2, 4), 'mm²'],
    ['Perímetro Molhado (P)', decimal(metrics.perimeterMm, 4), 'mm'],
    ['Diâmetro Hidráulico (Dh)', decimal(metrics.dhMm, 4), 'mm'],
    ['Número de Poiseuille Darcy (Po = f_D·Re)', decimal(metrics.poDarcy, 4), 'adimensional'],
    ['Número de Poiseuille Fanning (f_F·Re)', decimal(metrics.poFanning, 4), 'adimensional'],
    ['Fator de Forma vs. Circular (Po/64)', decimal(metrics.shapeFactorVsCircle, 4), 'adimensional'],
    ['Razão de Velocidade (u_max / u_média)', decimal(metrics.velocityRatio, 4), 'adimensional'],
    ['Eficiência de Saint-Venant (mesma área)', decimal(metrics.saintVenantEff, 2), '%'],
    ['Resistência Hidráulica Intrínseca (Rh*)', metrics.intrinsicResistanceM4.toExponential(4), 'm^-4'],
    ['Fluido', fluid.name, ''],
    ['Viscosidade Dinâmica (μ)', fluid.viscosityPaS.toExponential(4), 'Pa·s'],
    ['Massa Específica (ρ)', fluid.densityKgM3.toFixed(2), 'kg/m³'],
    ['Comprimento do Duto (L)', fluid.lengthM.toFixed(3), 'm'],
    ['Vazão Volumétrica (Q)', decimal(metrics.flowRateLMin, 5), 'L/min'],
    ['Velocidade Média (ū)', decimal(metrics.meanVelocityMS, 5), 'm/s'],
    ['Velocidade Máxima (u_max)', decimal(metrics.maxVelocityMS, 5), 'm/s'],
    ['Número de Reynolds (Re)', decimal(metrics.reynolds, 2), 'adimensional'],
    ['Fator de Atrito de Darcy (f_D)', metrics.darcyFrictionFactor.toExponential(4), 'adimensional'],
    ['Gradiente de Pressão (ΔP/L)', decimal(metrics.dpPerMeterPa, 4), 'Pa/m'],
    ['Queda de Pressão Total (ΔP)', decimal(metrics.totalDpPa, 4), 'Pa'],
    ['Perda de Carga Manométrica (hf)', decimal(metrics.headLossM, 6), 'm.c.f.'],
    ['Tensão Média na Parede (τ_w médio)', decimal(metrics.wallShearAvgPa, 5), 'Pa'],
    ['Tensão Máxima na Parede (τ_w máx)', decimal(metrics.wallShearMaxPa, 5), 'Pa'],
    ['Potência Hidráulica Dissipada (W_f)', metrics.pumpingPowerW.toExponential(4), 'W'],
  ];

  const q = metrics.quality;
  if (q) {
    rows.push(['Método', metrics.solverMethod ?? '', ''], ['Estado numérico', q.status, '']);
    if (q.status !== 'analytic') {
      rows.push(['N solicitado', String(q.requestedN), ''], ['N efetivo', String(q.effectiveN), '']);
      if (q.hMm !== undefined) rows.push(['Passo efetivo', String(q.hMm), 'mm']);
      if (q.gapMm !== undefined) rows.push(['Passagem detectada', String(q.gapMm), 'mm']);
      if (q.gapCells !== undefined) rows.push(['Resolução da passagem', String(q.gapCells), 'passos']);
      if (q.estimatedErrorPct !== undefined) rows.push(['Indicador de malha para Po', String(q.estimatedErrorPct), '%']);
      const r = metrics.richardson;
      if (r?.gciFinePct !== undefined) {
        rows.push(['Po da malha fina', String(r.poFine), ''], ['GCI da malha fina', String(r.gciFinePct), '%']);
      }
    }
    for (const message of q.warnings) rows.push(['Aviso', message, '']);
  }
  const csv =
    '\uFEFF' +
    ['Parâmetro;Valor;Unidade', ...rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(';'))].join(
      '\n'
    );
  const safeName = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40) || 'estudo';
  triggerFileDownload(`poiseuille_${safeName}.csv`, csv, 'text/csv;charset=utf-8;');
}

// Read the metadata stored with this result, never the current simulator controls.
export function getComparisonQuality(metrics: SolverMetrics) {
  const q = metrics.quality;
  const status = q?.status === 'analytic' || q?.status === 'estimated' || q?.status === 'review'
    ? q.status : 'unknown';
  // Analytical solutions use N only to sample the image.
  const effectiveN = q && status !== 'analytic' && Number.isInteger(q.effectiveN) && q.effectiveN > 0
    ? q.effectiveN : undefined;
  return {
    status,
    method: metrics.solverMethod || 'Não informado',
    effectiveN,
    warnings: q?.warnings ?? [],
  } as const;
}

export function formatComparisonCsv(items: ComparisonItem[]) {
  const header = [
    'Seção',
    'Tipo',
    'Área (mm²)',
    'Perímetro (mm)',
    'Dh (mm)',
    'Po Darcy (f_D·Re)',
    'Po Fanning (f_F·Re)',
    'u_max/ū',
    'Eficiência Saint-Venant (%)',
    'Re',
    'ΔP/L (Pa/m)',
    'Perda de Carga hf (m.c.f.)',
    'Estado numérico',
    'Método',
    'N efetivo',
    'Avisos',
  ];
  const lines = items.map((item) => {
    const quality = getComparisonQuality(item.metrics);
    return [
      item.label,
      getShapeLabel(item.shapeType),
      decimal(item.metrics.areaMm2, 3),
      decimal(item.metrics.perimeterMm, 3),
      decimal(item.metrics.dhMm, 3),
      decimal(item.metrics.poDarcy, 3),
      decimal(item.metrics.poFanning, 3),
      decimal(item.metrics.velocityRatio, 3),
      decimal(item.metrics.saintVenantEff, 2),
      decimal(item.metrics.reynolds, 1),
      decimal(item.metrics.dpPerMeterPa, 4),
      decimal(item.metrics.headLossM, 6),
      quality.status,
      quality.method,
      quality.effectiveN ?? '',
      quality.warnings.join(' | '),
    ]
      .map((c) => `"${String(c).replace(/"/g, '""')}"`)
      .join(';');
  });
  return '\uFEFF' + [header.join(';'), ...lines].join('\n');
}

export function exportComparisonCsv(items: ComparisonItem[]) {
  const csv = formatComparisonCsv(items);
  triggerFileDownload('poiseuille_comparativo_secoes.csv', csv, 'text/csv;charset=utf-8;');
}
