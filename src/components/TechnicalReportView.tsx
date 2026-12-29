import React, { useMemo } from 'react';
import { Download, FileJson, ImageDown, Printer } from 'lucide-react';
import { AnalyticalProfile } from './AnalyticalProfile';
import { ComparisonQuality, QualityNotice, metricLabel, regimeNote } from './QualityNotice';
import { getBoundingBox } from '../engine/geometry';
import type {
  ComparisonItem,
  FluidConfig,
  HoleLoop,
  Point2D,
  ShapeType,
  SolverMetrics,
} from '../types/duct';
import {
  exportStudyCsv,
  formatNumber,
  formatSmart,
  getShapeLabel,
  triggerFileDownload,
} from '../utils/formatters';

interface TechnicalReportViewProps {
  studyTitle: string;
  onStudyTitleChange: (val: string) => void;
  studyNotes: string;
  onStudyNotesChange: (val: string) => void;
  shapeType: ShapeType;
  outerLoop: Point2D[];
  holes: HoleLoop[];
  fluid: FluidConfig;
  metrics: SolverMetrics;
  comparisonItems: ComparisonItem[];
  snapshotDataUrl: string | null;
}

function CrossSectionBlueprintSvg({
  outerLoop,
  holes,
  dhMm,
}: {
  outerLoop: Point2D[];
  holes: HoleLoop[];
  dhMm: number;
}) {
  const geom = useMemo(() => {
    const W = 380;
    const H = 260;
    const padLeft = 32;
    const padRight = 116; // Height dimension and unit
    const padTop = 30;
    const padBottom = 44;
    const plotW = W - padLeft - padRight;
    const plotH = H - padTop - padBottom;

    const bbox = getBoundingBox(outerLoop, holes);
    const scale = Math.min(plotW / Math.max(1e-3, bbox.width), plotH / Math.max(1e-3, bbox.height));
    const cxPx = padLeft + plotW * 0.5;
    const cyPx = padTop + plotH * 0.5;

    const toSvg = (p: Point2D) => ({
      x: cxPx + (p.x - bbox.cx) * scale,
      y: cyPx - (p.y - bbox.cy) * scale,
    });

    const loopPath = (pts: Point2D[]) =>
      pts
        .map((p, idx) => {
          const sp = toSvg(p);
          return `${idx === 0 ? 'M' : 'L'} ${sp.x.toFixed(6)} ${sp.y.toFixed(6)}`;
        })
        .join(' ') + ' Z';

    const outerD = outerLoop.length >= 3 ? loopPath(outerLoop) : '';
    const holesD = holes.filter((h) => h.points.length >= 3).map((h) => loopPath(h.points));
    const combinedD = [outerD, ...holesD].filter(Boolean).join(' ');

    const leftPx = cxPx - (bbox.width * scale) / 2;
    const rightPx = cxPx + (bbox.width * scale) / 2;
    const topPx = cyPx - (bbox.height * scale) / 2;
    const botPx = cyPx + (bbox.height * scale) / 2;

    return {
      W,
      H,
      bbox,
      combinedD,
      holesD,
      leftPx,
      rightPx,
      topPx,
      botPx,
      cxPx,
      cyPx,
    };
  }, [outerLoop, holes]);

  return (
    <svg
      viewBox={`0 0 ${geom.W} ${geom.H}`}
      className="w-full h-full max-h-[260px] block bg-slate-50"
      role="img"
      aria-label="Desenho técnico cotado da geometria da seção transversal analisada"
    >
      <defs>
        <pattern id="holeHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" stroke="#94A3B8" strokeWidth="1.2" />
        </pattern>
      </defs>

      {/* Centerlines */}
      <line
        x1={geom.cxPx}
        y1={14}
        x2={geom.cxPx}
        y2={geom.H - 30}
        stroke="#CBD5E1"
        strokeWidth="0.9"
        strokeDasharray="4 3"
      />
      <line
        x1={22}
        y1={geom.cyPx}
        x2={geom.W - 22}
        y2={geom.cyPx}
        stroke="#CBD5E1"
        strokeWidth="0.9"
        strokeDasharray="4 3"
      />

      {/* Cross-section fluid domain */}
      <path
        d={geom.combinedD}
        fillRule="evenodd"
        fill="rgba(29, 78, 216, 0.12)"
        stroke="#0F172A"
        strokeWidth="1.8"
      />

      {/* Hatched internal solid cores/holes */}
      {geom.holesD.map((d, idx) => (
        <path key={idx} d={d} fill="url(#holeHatch)" stroke="#0F172A" strokeWidth="1.4" />
      ))}

      {/* Width dimension line (bottom) */}
      <g stroke="#475569" strokeWidth="0.9">
        <line x1={geom.leftPx} y1={geom.botPx + 5} x2={geom.leftPx} y2={geom.botPx + 20} />
        <line x1={geom.rightPx} y1={geom.botPx + 5} x2={geom.rightPx} y2={geom.botPx + 20} />
        <line x1={geom.leftPx} y1={geom.botPx + 14} x2={geom.rightPx} y2={geom.botPx + 14} />
      </g>
      <text
        x={geom.cxPx}
        y={geom.botPx + 28}
        textAnchor="middle"
        fill="#1E293B"
        fontSize="10.5"
        fontFamily="JetBrains Mono, monospace"
      >
        L = {metricLabel(geom.bbox.width, 2)} mm
      </text>

      {/* Height dimension line (right) */}
      <g stroke="#475569" strokeWidth="0.9">
        <line x1={geom.rightPx + 5} y1={geom.topPx} x2={geom.rightPx + 20} y2={geom.topPx} />
        <line x1={geom.rightPx + 5} y1={geom.botPx} x2={geom.rightPx + 20} y2={geom.botPx} />
        <line x1={geom.rightPx + 14} y1={geom.topPx} x2={geom.rightPx + 14} y2={geom.botPx} />
      </g>
      <text
        x={geom.rightPx + 24}
        y={geom.cyPx + 3}
        textAnchor="start"
        fill="#1E293B"
        fontSize="10"
        fontFamily="JetBrains Mono, monospace"
      >
        H = {metricLabel(geom.bbox.height, 2)} mm
      </text>

      {/* Compact Dh callout in top-left corner */}
      <text
        x="12"
        y="18"
        fill="#475569"
        fontSize="10"
        fontFamily="JetBrains Mono, monospace"
      >
        Dh = {metricLabel(dhMm, 3)} mm{holes.length > 0 ? ` · ${holes.length} núcleo(s)` : ''}
      </text>
    </svg>
  );
}

export const TechnicalReportView: React.FC<TechnicalReportViewProps> = ({
  studyTitle,
  onStudyTitleChange,
  studyNotes,
  onStudyNotesChange,
  shapeType,
  outerLoop,
  holes,
  fluid,
  metrics,
  comparisonItems,
  snapshotDataUrl,
}) => {
  const generatedAt = new Date().toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const hasProfile = Boolean(metrics.seriesTerms || metrics.annulus);

  const regimeLabel =
    metrics.regime === 'laminar'
      ? 'Laminar (Re < 2.300)'
      : metrics.regime === 'transition'
        ? 'Transição (2.300 ≤ Re ≤ 4.000)'
        : 'Turbulento (Re > 4.000)';

  const handleExportJson = () => {
    const payload = {
      software: 'Poiseuille Studio',
      generatedAt: new Date().toISOString(),
      studyTitle,
      notes: studyNotes,
      shapeType,
      geometry: {
        outerVertexCount: outerLoop.length,
        holeCount: holes.length,
        outerLoopMm: outerLoop,
        holesMm: holes,
      },
      fluid,
      metrics,
    };
    const safe = studyTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40) || 'estudo';
    triggerFileDownload(
      `poiseuille_${safe}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8;'
    );
  };

  const handleExportPng = () => {
    if (!snapshotDataUrl) return;
    const a = document.createElement('a');
    a.href = snapshotDataUrl;
    const safe = studyTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40) || 'estudo';
    a.download = `poiseuille_campo_${safe}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="space-y-6 print:space-y-0">
      <style>{`
        @media print {
          div:has(> main .duct-sheet) { background: white !important; }
          main:has(.duct-sheet) { padding: 0 !important; margin: 0 !important; }
          .duct-sheet { overflow-wrap: anywhere; }
          .duct-sheet > * { margin-block: 0 8px !important; }
          .duct-sheet > header { padding-bottom: 7px; }
          .duct-sheet > header > div:last-child { display: none; }
          .duct-sheet h2 { font-size: 18px; line-height: 1.15; }
          .duct-sheet h3 { font-size: 13px; line-height: 1.25; margin-bottom: 4px; }
          .duct-sheet .cards { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
          .duct-sheet .cards > div { padding: 7px; }
          .duct-sheet .cards .text-lg { font-size: 15px; line-height: 1.2; }
          .duct-sheet .pair { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
          .duct-sheet .pair svg, .duct-sheet .pair img { max-height: 172px; }
          .duct-sheet .pair .p-2, .duct-sheet .pair .py-2 { padding: 4px 7px; }
          .duct-sheet td, .duct-sheet th { padding: 3px 6px; font-size: 11px; line-height: 1.2; }
          .duct-sheet .analytical-profile, .duct-sheet [data-quality] { padding: 6px 9px; }
          .duct-sheet [data-quality], .duct-sheet footer { font-size: 11px; line-height: 1.3; }
          .duct-sheet footer { break-before: avoid; padding-top: 5px; }
          .duct-sheet footer > * { margin: 0; }
        }
      `}</style>
      {/* Export Toolbar (Hidden when printing) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Relatório Técnico de Engenharia
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Relatório A4 com a geometria da seção, o perfil de velocidades e a perda de carga no modelo laminar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 dark:bg-cyan-600 text-white hover:bg-blue-800 dark:hover:bg-cyan-500 transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir / Salvar PDF
          </button>
          <button
            type="button"
            onClick={() => exportStudyCsv(studyTitle, shapeType, fluid, metrics)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <FileJson className="w-3.5 h-3.5" />
            JSON
          </button>
          {snapshotDataUrl && (
            <button
              type="button"
              onClick={handleExportPng}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <ImageDown className="w-3.5 h-3.5" />
              Figura PNG
            </button>
          )}
        </div>
      </div>

      {/* Editable Report Metadata (Screen Only) */}
      <div className="no-print grid grid-cols-1 md:grid-cols-2 gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-4">
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Título do Estudo / Projeto
          </label>
          <input
            type="text"
            value={studyTitle}
            maxLength={120}
            onChange={(e) => onStudyTitleChange(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Observações Técnicas / Cliente
          </label>
          <input
            type="text"
            value={studyNotes}
            maxLength={1000}
            onChange={(e) => onStudyNotesChange(e.target.value)}
            placeholder="Ex.: Dimensionamento de duto para linha de processo / cliente..."
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      {/* Printable A4 Executive Engineering Sheet */}
      <article className="duct-sheet mx-auto max-w-[920px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white text-slate-900 p-8 sm:p-10 space-y-6 print:border-0 print:p-0 print:max-w-none">
        {/* Official Authorship Header */}
        <header className="border-b border-slate-200 pb-4 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-mono text-blue-700 font-semibold">
              Poiseuille Studio · Relatório de Desempenho Hidráulico de Seção
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              {studyTitle || 'Análise de Perda de Carga em Seção Transversal'}
            </h2>
            <p className="text-xs text-slate-500">
              Seção: {getShapeLabel(shapeType)} · Fluido: {fluid.name} · Emitido em {generatedAt}
              {metrics.seriesTerms && <> · Série retangular de {metrics.seriesTerms} termos</>}
            </p>
          </div>
          <div className="text-right text-xs space-y-0.5">
            <div className="font-semibold text-slate-900">Poiseuille Studio</div>
            <div className="text-slate-500">Análise de Escoamento em Dutos</div>
          </div>
        </header>

        {studyNotes.trim() && (
          <section className="text-xs text-slate-700 break-words bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
            <strong className="text-slate-900">Observações: </strong>
            {studyNotes}
          </section>
        )}

        {/* Executive Deliverable KPIs */}
        <section className="cards grid grid-cols-2 sm:grid-cols-4 gap-3 print-break-inside-avoid">
          {[
            {
              label: 'Número de Poiseuille (f·Re)',
              value: formatNumber(metrics.poDarcy, 4),
              sub: `Fanning: ${formatNumber(metrics.poFanning, 4)}`,
            },
            {
              label: 'Perda de Carga (ΔP/L)',
              value: `${formatSmart(metrics.dpPerMeterPa)} Pa/m`,
              sub: `Total (${formatNumber(fluid.lengthM, 1)} m): ${formatSmart(metrics.totalDpPa)} Pa`,
            },
            {
              label: 'Perda Manométrica (hf)',
              value: `${formatSmart(metrics.headLossM)} m`,
              sub: `Potência: ${formatSmart(metrics.pumpingPowerW * 1000)} mW`,
            },
            {
              label: 'Eficiência vs. Circular',
              value: `${metricLabel(metrics.saintVenantEff, 2)}%`,
              sub: `Dh = ${metricLabel(metrics.dhMm, 3)} mm`,
            },
          ].map((k) => (
            <div key={k.label} className="rounded-lg border border-slate-200 p-3">
              <div className="text-[11px] text-slate-500">{k.label}</div>
              <div className="mt-1 text-lg font-mono font-bold tabular-nums text-slate-900">
                {k.value}
              </div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">{k.sub}</div>
            </div>
          ))}
        </section>

        <QualityNotice metrics={metrics} print />

        {/* Visual Deliverables: Geometry Blueprint + Velocity Map side by side */}
        <section className="space-y-2.5 print-break-inside-avoid">
          <h3 className="text-sm font-semibold text-slate-900">
            1. Geometria Analisada e Perfil de Velocidades
          </h3>
          <div className={`pair grid grid-cols-1 ${snapshotDataUrl ? 'md:grid-cols-2' : ''} gap-4`}>
            <div className="rounded-lg border border-slate-200 overflow-hidden bg-slate-50 flex flex-col">
              <div className="flex-1 flex items-center justify-center p-2">
                <CrossSectionBlueprintSvg
                  outerLoop={outerLoop}
                  holes={holes}
                  dhMm={metrics.dhMm}
                />
              </div>
              <div className="px-3 py-2 border-t border-slate-200 bg-white text-[11px] text-slate-600">
                <strong>Figura 1</strong> — Geometria cotada da seção transversal ({getShapeLabel(shapeType)}).
              </div>
            </div>

            {snapshotDataUrl && (
              <div className="rounded-lg border border-slate-200 overflow-hidden bg-slate-50 flex flex-col">
                <div className="flex-1 flex items-center justify-center p-2">
                  <img
                    src={snapshotDataUrl}
                    alt="Mapa de distribuição de velocidades na seção transversal do duto"
                    referrerPolicy="no-referrer"
                    className="w-full h-auto max-h-[260px] object-contain mx-auto"
                  />
                </div>
                <div className="px-3 py-2 border-t border-slate-200 bg-white text-[11px] text-slate-600">
                  <strong>Figura 2</strong> — Distribuição espacial de velocidade (u_max = {formatSmart(metrics.maxVelocityMS)} m/s).
                </div>
              </div>
            )}
          </div>
        </section>

        {hasProfile && <AnalyticalProfile outerLoop={outerLoop} metrics={metrics} report />}

        <div className="print-break-inside-avoid space-y-2">
        {/* Deliverable Engineering Parameters */}
        <section className="space-y-2.5 print-break-inside-avoid">
          <h3 className="text-sm font-semibold text-slate-900">
            2. Resultados Geométricos e Hidráulicos
          </h3>
          <div className="pair grid grid-cols-1 md:grid-cols-2 gap-4">
            <table className="w-full text-xs border border-slate-200">
              <tbody>
                {[
                  ['Área Transversal (A)', `${metricLabel(metrics.areaMm2, 3)} mm²`],
                  ['Perímetro Molhado (P)', `${formatNumber(metrics.perimeterMm, 3)} mm`],
                  ['Diâmetro Hidráulico (Dh)', `${metricLabel(metrics.dhMm, 3)} mm`],
                  ['Poiseuille Darcy (f_D·Re)', formatNumber(metrics.poDarcy, 4)],
                  ['Poiseuille Fanning (f_F·Re)', formatNumber(metrics.poFanning, 4)],
                  ['Velocidade Máxima', `${formatSmart(metrics.maxVelocityMS)} m/s`],
                  ['Fator de Forma (Po/64)', formatNumber(metrics.shapeFactorVsCircle, 4)],
                  ['Razão de Velocidade (u_max/ū)', formatNumber(metrics.velocityRatio, 3)],
                  ['Eficiência vs. Circular (mesma área)', `${metricLabel(metrics.saintVenantEff, 2)} %`],
                ].map(([label, val]) => (
                  <tr key={label} className="border-b border-slate-200 last:border-b-0">
                    <td className="py-1.5 px-3 text-slate-600 bg-slate-50/70">{label}</td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                      {val}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <table className="w-full text-xs border border-slate-200">
              <tbody>
                {[
                  ['Fluido de Trabalho', fluid.name],
                  ['Viscosidade Dinâmica (μ)', `${formatSmart(fluid.viscosityPaS * 1000)} mPa·s`],
                  ['Massa Específica (ρ)', `${formatNumber(fluid.densityKgM3, 2)} kg/m³`],
                  ['Comprimento do Duto (L)', `${formatNumber(fluid.lengthM, 2)} m`],
                  ['Vazão Volumétrica (Q)', `${formatSmart(metrics.flowRateLMin)} L/min`],
                  ['Velocidade Média (ū)', `${formatSmart(metrics.meanVelocityMS)} m/s`],
                  ['Número de Reynolds (Re)', `${formatNumber(metrics.reynolds, 1)} · ${regimeLabel}`],
                  ['Queda de Pressão Total (ΔP)', `${formatSmart(metrics.totalDpPa)} Pa`],
                  ['Tensão na Parede (Média / Máx.)', `${formatSmart(metrics.wallShearAvgPa)} / ${formatSmart(metrics.wallShearMaxPa)} Pa`],
                ].map(([label, val]) => (
                  <tr key={label} className="border-b border-slate-200 last:border-b-0">
                    <td className="py-1.5 px-3 text-slate-600 bg-slate-50/70">{label}</td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                      {val}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="border-t border-slate-200 pt-3.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>{regimeNote(metrics.regime)}</span>
        </footer>
        </div>

        {/* Optional Comparative Table */}
        {comparisonItems.length > 0 && (
          <section className="space-y-2 print-break-inside-avoid">
            <h3 className="text-sm font-semibold text-slate-900">
              3. Quadro Comparativo de Seções
            </h3>
            <table className="w-full text-xs border border-slate-200">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2 px-3 text-left">Seção</th>
                  <th className="py-2 px-2 text-right">Dh (mm)</th>
                  <th className="py-2 px-2 text-right">Po (f_D·Re)</th>
                  <th className="py-2 px-2 text-right">ΔP/L (Pa/m)</th>
                  <th className="py-2 px-2 text-right">Eficiência (%)</th>
                </tr>
              </thead>
              <tbody>
                {comparisonItems.map((item) => (
                  <tr key={item.id} className="border-b border-slate-200 last:border-b-0 print-break-inside-avoid">
                    <td className="py-1.5 px-3 font-medium text-slate-900 wrap-anywhere">
                      {item.label}
                      <ComparisonQuality metrics={item.metrics} print />
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                      {formatNumber(item.metrics.dhMm, 3)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums font-semibold">
                      {formatNumber(item.metrics.poDarcy, 4)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                      {formatSmart(item.metrics.dpPerMeterPa)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                      {metricLabel(item.metrics.saintVenantEff, 2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}


      </article>
    </div>
  );
};
