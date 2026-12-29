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
    ['Área Transversal (A)', metrics.areaMm2.toFixed(4), 'mm²'],
    ['Perímetro Molhado (P)', metrics.perimeterMm.toFixed(4), 'mm'],
    ['Diâmetro Hidráulico (Dh)', metrics.dhMm.toFixed(4), 'mm'],
    ['Número de Poiseuille Darcy (Po = f_D·Re)', metrics.poDarcy.toFixed(4), 'adimensional'],
    ['Número de Poiseuille Fanning (f_F·Re)', metrics.poFanning.toFixed(4), 'adimensional'],
    ['Fator de Forma vs. Circular (Po/64)', metrics.shapeFactorVsCircle.toFixed(4), 'adimensional'],
    ['Razão de Velocidade (u_max / u_média)', metrics.velocityRatio.toFixed(4), 'adimensional'],
    ['Eficiência de Saint-Venant (mesma área)', metrics.saintVenantEff.toFixed(2), '%'],
    ['Resistência Hidráulica Intrínseca (Rh*)', metrics.intrinsicResistanceM4.toExponential(4), 'm^-4'],
    ['Fluido', fluid.name, ''],
    ['Viscosidade Dinâmica (μ)', fluid.viscosityPaS.toExponential(4), 'Pa·s'],
    ['Massa Específica (ρ)', fluid.densityKgM3.toFixed(2), 'kg/m³'],
    ['Comprimento do Duto (L)', fluid.lengthM.toFixed(3), 'm'],
    ['Vazão Volumétrica (Q)', metrics.flowRateLMin.toFixed(5), 'L/min'],
    ['Velocidade Média (ū)', metrics.meanVelocityMS.toFixed(5), 'm/s'],
    ['Velocidade Máxima (u_max)', metrics.maxVelocityMS.toFixed(5), 'm/s'],
    ['Número de Reynolds (Re)', metrics.reynolds.toFixed(2), 'adimensional'],
    ['Fator de Atrito de Darcy (f_D)', metrics.darcyFrictionFactor.toExponential(4), 'adimensional'],
    ['Gradiente de Pressão (ΔP/L)', metrics.dpPerMeterPa.toFixed(4), 'Pa/m'],
    ['Queda de Pressão Total (ΔP)', metrics.totalDpPa.toFixed(4), 'Pa'],
    ['Perda de Carga Manométrica (hf)', metrics.headLossM.toFixed(6), 'm.c.f.'],
    ['Tensão Média na Parede (τ_w médio)', metrics.wallShearAvgPa.toFixed(5), 'Pa'],
    ['Tensão Máxima na Parede (τ_w máx)', metrics.wallShearMaxPa.toFixed(5), 'Pa'],
    ['Potência Hidráulica Dissipada (W_f)', metrics.pumpingPowerW.toExponential(4), 'W'],
  ];

  const csv =
    '\uFEFF' +
    ['Parâmetro;Valor;Unidade', ...rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(';'))].join(
      '\n'
    );
  const safeName = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40) || 'estudo';
  triggerFileDownload(`poiseuille_${safeName}.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportComparisonCsv(items: ComparisonItem[]) {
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
  ];
  const lines = items.map((item) =>
    [
      item.label,
      getShapeLabel(item.shapeType),
      item.metrics.areaMm2.toFixed(3),
      item.metrics.perimeterMm.toFixed(3),
      item.metrics.dhMm.toFixed(3),
      item.metrics.poDarcy.toFixed(3),
      item.metrics.poFanning.toFixed(3),
      item.metrics.velocityRatio.toFixed(3),
      item.metrics.saintVenantEff.toFixed(2),
      item.metrics.reynolds.toFixed(1),
      item.metrics.dpPerMeterPa.toFixed(4),
      item.metrics.headLossM.toFixed(6),
    ]
      .map((c) => `"${String(c).replace(/"/g, '""')}"`)
      .join(';')
  );
  const csv = '\uFEFF' + [header.join(';'), ...lines].join('\n');
  triggerFileDownload('poiseuille_comparativo_secoes.csv', csv, 'text/csv;charset=utf-8;');
}
