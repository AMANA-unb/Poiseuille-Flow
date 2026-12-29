import { ComparisonQuality, metricLabel } from './QualityNotice';
import React, { useMemo, useState } from 'react';
import { Download, Layers, Plus, Trash2 } from 'lucide-react';
import type { ComparisonItem, HoleLoop, Point2D } from '../types/duct';
import {
  exportComparisonCsv,
  formatNumber,
  formatSignedPct,
  formatSmart,
  getShapeLabel,
} from '../utils/formatters';

interface ComparatorViewProps {
  items: ComparisonItem[];
  onAddCurrent?: () => void;
  onSeedBenchmarks: () => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
}

export function MiniCrossSectionSvg({
  outerLoop,
  holes,
  size = 40,
}: {
  outerLoop: Point2D[];
  holes: HoleLoop[];
  size?: number;
}) {
  const pathData = useMemo(() => {
    if (outerLoop.length < 3) return '';
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of outerLoop) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const w = Math.max(1e-3, maxX - minX);
    const h = Math.max(1e-3, maxY - minY);
    const pad = 4;
    const scale = (size - 2 * pad) / Math.max(w, h);
    const cx = 0.5 * (minX + maxX);
    const cy = 0.5 * (minY + maxY);

    const loopToD = (pts: Point2D[]) =>
      pts
        .map((p, idx) => {
          const x = size * 0.5 + (p.x - cx) * scale;
          const y = size * 0.5 - (p.y - cy) * scale;
          return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join(' ') + ' Z';

    return [loopToD(outerLoop), ...holes.map((hole) => loopToD(hole.points))].join(' ');
  }, [outerLoop, holes, size]);

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
      <path
        d={pathData}
        fillRule="evenodd"
        className="fill-blue-600/15 dark:fill-cyan-500/20 stroke-blue-700 dark:stroke-cyan-400"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export const ComparatorView: React.FC<ComparatorViewProps> = ({
  items,
  onAddCurrent,
  onSeedBenchmarks,
  onRemoveItem,
  onClearAll,
}) => {
  const [baselineId, setBaselineId] = useState<string>('');

  const effectiveBaseline =
    items.find((i) => i.id === baselineId) ?? items[0] ?? null;

  const maxPo = Math.max(100, ...items.map((i) => i.metrics.poDarcy));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Comparador de Seções Transversais
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Compare o Número de Poiseuille (f·Re), eficiência de Saint-Venant e perda de carga entre diferentes geometrias.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onAddCurrent}
            disabled={!onAddCurrent}
            className="disabled:opacity-50 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-700 dark:bg-cyan-600 text-white hover:bg-blue-800 dark:hover:bg-cyan-500 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Adicionar Seção Atual
          </button>
          <button
            type="button"
            onClick={onSeedBenchmarks}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" />
            Carregar Benchmarks Clássicos
          </button>
          {items.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => exportComparisonCsv(items)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar CSV
              </button>
              <button
                type="button"
                onClick={onClearAll}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Limpar
              </button>
            </>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D111A] p-12 text-center space-y-3">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Nenhuma seção adicionada ao comparador ainda.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Adicione a seção atualmente simulada ou carregue os benchmarks clássicos (Circular, Quadrada, Triângulo Equilátero e Anular) para visualizar as diferenças de perda de carga.
          </p>
          <div className="pt-2 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={onAddCurrent}
              disabled={!onAddCurrent}
              className="disabled:opacity-50 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 dark:bg-cyan-600 text-white hover:bg-blue-800 dark:hover:bg-cyan-500 transition-colors"
            >
              Adicionar Seção Atual
            </button>
            <button
              type="button"
              onClick={onSeedBenchmarks}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Carregar Benchmarks
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Visual Bar Comparison: Poiseuille Number & Saint-Venant Efficiency */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Número de Poiseuille (Po = f_D · Re)
                </h2>
                <span className="text-xs font-mono text-slate-400">Circular = 64,00</span>
              </div>
              <div className="space-y-3">
                {items.map((item) => {
                  const pct = Math.min(100, (item.metrics.poDarcy / maxPo) * 100);
                  const isBase = effectiveBaseline?.id === item.id;
                  return (
                    <div key={item.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700 dark:text-slate-200 truncate pr-2">
                          {item.label}
                          {isBase ? ' (Base)' : ''}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                          {formatNumber(item.metrics.poDarcy, 3)}
                        </span>
                      </div>
                      <div className="text-[11px]"><ComparisonQuality metrics={item.metrics} compact /></div>
                      <div className="h-2.5 w-full rounded bg-slate-100 dark:bg-slate-800/80 overflow-hidden">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full rounded transition-all ${
                            isBase
                              ? 'bg-blue-700 dark:bg-cyan-500'
                              : 'bg-slate-400 dark:bg-slate-500'
                          }`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Eficiência Hidráulica de Saint-Venant (η_SV)
                </h2>
                <span className="text-xs font-mono text-slate-400">Mesma área · Máx 100%</span>
              </div>
              <div className="space-y-3">
                {items.map((item) => {
                  const pct = Math.min(100, Math.max(0, item.metrics.saintVenantEff));
                  return (
                    <div key={item.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700 dark:text-slate-200 truncate pr-2">
                          {item.label}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                          {metricLabel(item.metrics.saintVenantEff, 2)}%
                        </span>
                      </div>
                      <div className="text-[11px]"><ComparisonQuality metrics={item.metrics} compact /></div>
                      <div className="h-2.5 w-full rounded bg-slate-100 dark:bg-slate-800/80 overflow-hidden">
                        <div
                          style={{ width: `${pct}%` }}
                          className="h-full rounded bg-emerald-600 dark:bg-emerald-500 transition-all"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Complete Tabular Comparison Matrix */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Base</th>
                    <th className="py-3 px-4">Seção</th>
                    <th className="py-3 px-3 text-right">Área (mm²)</th>
                    <th className="py-3 px-3 text-right">Dh (mm)</th>
                    <th className="py-3 px-3 text-right">Po (f_D·Re)</th>
                    <th className="py-3 px-3 text-right">Δ Po vs Base</th>
                    <th className="py-3 px-3 text-right">ΔP/L (Pa/m)</th>
                    <th className="py-3 px-3 text-right">Δ (ΔP/L)</th>
                    <th className="py-3 px-3 text-right">η_SV (%)</th>
                    <th className="py-3 px-3 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80 text-xs">
                  {items.map((item) => {
                    const isBase = effectiveBaseline?.id === item.id;
                    const deltaPoPct =
                      effectiveBaseline && effectiveBaseline.metrics.poDarcy > 0
                        ? ((item.metrics.poDarcy - effectiveBaseline.metrics.poDarcy) /
                            effectiveBaseline.metrics.poDarcy) *
                          100
                        : 0;
                    const deltaDpPct =
                      effectiveBaseline && effectiveBaseline.metrics.dpPerMeterPa > 0
                        ? ((item.metrics.dpPerMeterPa - effectiveBaseline.metrics.dpPerMeterPa) /
                            effectiveBaseline.metrics.dpPerMeterPa) *
                          100
                        : 0;

                    return (
                      <tr
                        key={item.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-900/50 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <input
                            type="radio"
                            name="comparison-baseline"
                            checked={isBase}
                            onChange={() => setBaselineId(item.id)}
                            aria-label={`Definir ${item.label} como referência`}
                            className="cursor-pointer accent-blue-700 dark:accent-cyan-500"
                          />
                        </td>
                        <td className="py-3 px-4 min-w-64">
                          <div className="flex items-center gap-2.5">
                            <MiniCrossSectionSvg outerLoop={item.outerLoop} holes={item.holes} size={34} />
                            <div>
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {item.label}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {getShapeLabel(item.shapeType)} · {item.fluid.name}
                              </div>
                            </div>
                          </div>
                          <ComparisonQuality metrics={item.metrics} />
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {metricLabel(item.metrics.areaMm2, 2)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {metricLabel(item.metrics.dhMm, 3)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-blue-700 dark:text-cyan-400">
                          {formatNumber(item.metrics.poDarcy, 4)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {isBase ? 'Ref.' : formatSignedPct(deltaPoPct)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {formatSmart(item.metrics.dpPerMeterPa)}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono tabular-nums font-medium ${
                            isBase
                              ? 'text-slate-400'
                              : deltaDpPct < 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : deltaDpPct > 0
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-slate-500'
                          }`}
                        >
                          {isBase ? 'Ref.' : formatSignedPct(deltaDpPct)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {metricLabel(item.metrics.saintVenantEff, 2)}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.id)}
                            className="p-1.5 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                            aria-label={`Remover ${item.label}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
