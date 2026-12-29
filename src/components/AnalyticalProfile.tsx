import { useMemo, useState } from 'react';
import { sampleRectangle } from '../engine/rectangleSeries';
import { sampleAnnulus } from '../engine/annulusExact';
import type { Point2D, SolverMetrics } from '../types/duct';
import { formatNumber, formatSmart } from '../utils/formatters';
import { metricLabel } from './QualityNotice';
import { sampleColorMap } from './colorMap';

// The full section stays in the original canvas. This second coordinate
// system is never passed to the solver, the geometry editor or its probe.
function localCoordinates(outer: Point2D[], metrics: SolverMetrics) {
  if (metrics.annulus) {
    const { outerRadius: R, innerRadius: r } = metrics.annulus;
    return {
      length: 2 * Math.PI * R, gap: R - r,
      axis: 'r', label: 'Perfil radial',
      along: 'Arco externo s', across: 'r − Ri',
      description: 'Anel aberto em s, do raio interno ao externo',
      sample: (_s: number, t: number) => sampleAnnulus(R, r, r + (R - r) * t, 0).w,
    };
  }
  if (!metrics.seriesTerms || outer.length !== 4) return;
  const edge = (i: number) => {
    const x = outer[i + 1].x - outer[i].x, y = outer[i + 1].y - outer[i].y;
    return { x, y, size: Math.hypot(x, y) };
  };
  const [long, short] = [edge(0), edge(1)].sort((a, b) => b.size - a.size);
  const sign = long.x < 0 || (long.x === 0 && long.y < 0) ? -1 : 1;
  const ux = sign * long.x / long.size, uy = sign * long.y / long.size;
  const cx = outer[0].x + (outer[2].x - outer[0].x) / 2;
  const cy = outer[0].y + (outer[2].y - outer[0].y) / 2;
  const angle = Math.atan2(uy, ux) * 180 / Math.PI;
  return {
    length: long.size, gap: short.size,
    axis: 't', label: 'Perfil transversal',
    along: 'Eixo longo s', across: 't',
    description: 'Eixo s a ' + formatNumber(angle || 0, 2) + '° de x · t perpendicular a s',
    sample: (s: number, t: number) => {
      const a = long.size * (s - 0.5), b = short.size * (t - 0.5);
      return sampleRectangle(outer, cx + ux * a - uy * b, cy + uy * a + ux * b).w;
    },
  };
}

// A 4:1 drawing with explicit transverse magnification. Sample the continuous
// field in physical coordinates, even when the true gap is smaller than a pixel.
function makePlot(outer: Point2D[], metrics: SolverMetrics) {
  const local = localCoordinates(outer, metrics);
  if (!local) return;
  const gain = local.length / (4 * local.gap);
  const wMax = metrics.velocityRatio * 2 * metrics.dhMm ** 2 / metrics.poDarcy;
  const sample = (s: number, t: number) => Math.min(1, Math.max(0, local.sample(s, t) / wMax));
  const raster = document.createElement('canvas');
  const width = raster.width = 640, height = raster.height = 160;
  const context = raster.getContext('2d');
  if (!context) return;
  const pixels = context.createImageData(width, height);
  for (let j = 0; j < height; ++j) {
    const t = 1 - (j + 0.5) / height;
    const row = metrics.annulus ? sample(0.5, t) : null;
    for (let i = 0; i < width; ++i) {
      const value = row ?? sample((i + 0.5) / width, t);
      const [r, g, b] = sampleColorMap(value, 'viridis');
      const offset = 4 * (j * width + i);
      pixels.data[offset] = r;
      pixels.data[offset + 1] = g;
      pixels.data[offset + 2] = b;
      pixels.data[offset + 3] = 255;
    }
  }
  context.putImageData(pixels, 0, 0);
  const curve = Array.from({ length: 161 }, (_, i) =>
    (i === 0 ? 'M' : 'L') + (452 + i * 1.6).toFixed(2) + ' ' + (116 - 80 * sample(0.5, i / 160)).toFixed(3)
  ).join(' ');
  return { ...local, gain, curve, sample, image: raster.toDataURL('image/png') };
}

export function AnalyticalProfile({ outerLoop, metrics, report = false }: {
  outerLoop: Point2D[]; metrics: SolverMetrics; report?: boolean;
}) {
  const [position, setPosition] = useState(500);
  const plot = useMemo(() => makePlot(outerLoop, metrics), [outerLoop, metrics]);
  if (!plot) return null;
  const t = position / 1000;
  const fraction = plot.sample(0.5, t);
  const distance = (value: number) => metricLabel(value * plot.gap, 3);
  const max = formatSmart(metrics.maxVelocityMS) + ' m/s';
  const gain = plot.gain.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  return (
    <section aria-label="Vista ampliada da velocidade" data-magnification={plot.gain}
      className="analytical-profile rounded-lg border border-slate-200 bg-white text-slate-900 px-3 py-2 print-break-inside-avoid">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
        <strong>Vista ampliada · eixo {plot.axis} ×{gain}</strong>
        <span>{plot.description}</span>
      </header>
      <div className="overflow-x-auto print:overflow-visible">
        <svg role="img" aria-label={plot.label + ' de velocidade e detalhe ampliado'}
          viewBox="0 0 740 168" className="block w-full min-w-[588px] print:min-w-0" fontSize={12} fill="#334155">
          <text x="12" y="20" fontWeight="600">Velocidade de 0 a {max}</text>
          <image x="12" y="36" width="320" height="80" href={plot.image} />
          <rect x="12" y="36" width="320" height="80" stroke="#475569" strokeWidth=".8" fill="none" />
          <path d="M172 36 V116" stroke="white" strokeDasharray="4 4" />
          <text x="339" y="40">{distance(1)}</text>
          <text x="339" y="115">0</text>
          <text x="339" y="81">{plot.across} (mm)</text>
          <text x="12" y="139">{plot.along} = {metricLabel(plot.length)} mm</text>
          <text x="12" y="158">{metrics.annulus ? 'Folga radial' : 'Espessura'} = {distance(1)} mm</text>
          <text x="452" y="20" fontWeight="600">{plot.label} · u / u máx.</text>
          {[0, .5, 1].map(v => (
            <g key={v}>
              <path d={'M452 ' + (116 - v * 80) + ' h256'} stroke="#cbd5e1" />
              <text x="443" y={120 - v * 80} textAnchor="end">{formatNumber(v, 1)}</text>
              <text x={452 + v * 256} y="133" textAnchor="middle">{distance(v)}</text>
            </g>
          ))}
          <path d={plot.curve + ' L708 116 H452 Z'} fill="#dbeafe" />
          <path d={plot.curve} stroke="#1d4ed8" strokeWidth="2.4" fill="none" />
          {!report && <circle cx={452 + t * 256} cy={116 - 80 * fraction} r="4" stroke="white" fill="#0f172a" />}
          <text x="580" y="158" textAnchor="middle">{plot.across} (mm) · corte em s/2</text>
        </svg>
      </div>
      {!report && (
        <label className="flex flex-wrap items-center gap-3 text-xs">
          <strong>Sonda do perfil</strong>
          <input aria-label="Posição na folga" type="range" min={0} max={1000} value={position}
            className="min-w-36 flex-1" onChange={event => setPosition(Number(event.target.value))} />
          <output className="font-mono tabular-nums">
            {plot.across} = {distance(t)} mm · u = {formatSmart(metrics.maxVelocityMS * fraction)} m/s
          </output>
        </label>
      )}
    </section>
  );
}
