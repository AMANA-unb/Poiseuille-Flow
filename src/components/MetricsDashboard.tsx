import React from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { FluidConfig, SolverMetrics } from '../types/duct';
import { formatNumber, formatSmart } from '../utils/formatters';

interface MetricsDashboardProps {
  metrics: SolverMetrics;
  fluid: FluidConfig;
}

export const MetricsDashboard: React.FC<MetricsDashboardProps> = ({ metrics, fluid }) => {
  const regimeInfo =
    metrics.regime === 'laminar'
      ? {
          icon: CheckCircle2,
          tone: 'text-emerald-700 dark:text-emerald-400',
          label: 'Regime Laminar (Re < 2.300)',
          detail: 'Perda de carga laminar plenamente válida para esta condição operacional.',
        }
      : metrics.regime === 'transition'
        ? {
            icon: Info,
            tone: 'text-amber-700 dark:text-amber-400',
            label: 'Regime de Transição (2.300 ≤ Re ≤ 4.000)',
            detail:
              'O Número de Poiseuille (f·Re) é propriedade geométrica fixa; a perda real pode oscilar na transição.',
          }
        : {
            icon: AlertTriangle,
            tone: 'text-rose-700 dark:text-rose-400',
            label: 'Regime Turbulento (Re > 4.000)',
            detail:
              'O Poiseuille inerente da seção segue exato, mas a perda de carga real nesta vazão exige regime turbulento.',
          };

  const RegimeIcon = regimeInfo.icon;
  const uncertaintyAbs = metrics.richardson?.uncertaintyAbs;

  return (
    <div className="space-y-4">
      {/* Primary 4-column Calibrated KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {/* KPI 1: Poiseuille Darcy + concise uncertainty */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-4 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Número de Poiseuille (Darcy · f·Re)
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-mono font-bold tabular-nums tracking-tight text-blue-700 dark:text-cyan-400">
              {formatNumber(metrics.poDarcy, 4)}
            </span>
            {uncertaintyAbs !== undefined && (
              <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                ± {formatNumber(uncertaintyAbs, 4)}
              </span>
            )}
          </div>
          <div className="mt-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2">
            <span>Fanning: {formatNumber(metrics.poFanning, 4)}</span>
            <span aria-hidden="true">·</span>
            <span>Po/64: {formatNumber(metrics.shapeFactorVsCircle, 4)}</span>
          </div>
        </div>

        {/* KPI 2: Pressure Drop per meter */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-4 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Perda de Carga por Metro (ΔP/L)
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-mono font-bold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {formatSmart(metrics.dpPerMeterPa)}
            </span>
            <span className="text-xs font-mono text-slate-400 dark:text-slate-500">Pa/m</span>
          </div>
          <div className="mt-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Total ({formatNumber(fluid.lengthM, 1)} m): {formatSmart(metrics.totalDpPa)} Pa · hf ={' '}
            {formatSmart(metrics.headLossM)} m
          </div>
        </div>

        {/* KPI 3: Hydraulic Diameter */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-4 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Diâmetro Hidráulico (Dh = 4A/P)
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-mono font-bold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {formatNumber(metrics.dhMm, 3)}
            </span>
            <span className="text-xs font-mono text-slate-400 dark:text-slate-500">mm</span>
          </div>
          <div className="mt-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            A = {formatNumber(metrics.areaMm2, 2)} mm² · P = {formatNumber(metrics.perimeterMm, 2)} mm
          </div>
        </div>

        {/* KPI 4: Saint-Venant Efficiency */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-4 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Eficiência Hidráulica (vs. Circular)
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-mono font-bold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {formatNumber(metrics.saintVenantEff, 2)}
            </span>
            <span className="text-xs font-mono text-slate-400 dark:text-slate-500">%</span>
          </div>
          <div className="mt-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            u_max/ū: {formatNumber(metrics.velocityRatio, 3)} · {fluid.name}
          </div>
        </div>
      </div>

      {/* Flow Regime Banner & Detailed Hydrodynamic Ledger */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] divide-y divide-slate-200/80 dark:divide-slate-800">
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5">
            <RegimeIcon className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${regimeInfo.tone}`} />
            <div className="text-xs">
              <span className={`font-semibold ${regimeInfo.tone}`}>{regimeInfo.label}</span>
              <span className="text-slate-500 dark:text-slate-400 ml-2">{regimeInfo.detail}</span>
            </div>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
            Re ={' '}
            <strong className="text-slate-900 dark:text-slate-100">
              {formatNumber(metrics.reynolds, 1)}
            </strong>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/70 dark:divide-slate-800/80">
          {[
            {
              label: 'Velocidade Média (ū)',
              val: formatSmart(metrics.meanVelocityMS),
              unit: 'm/s',
            },
            {
              label: 'Velocidade Máxima',
              val: formatSmart(metrics.maxVelocityMS),
              unit: 'm/s',
            },
            {
              label: 'Fator de Atrito (f_D)',
              val: formatSmart(metrics.darcyFrictionFactor),
              unit: '—',
            },
            {
              label: 'Tensão Parede Média',
              val: formatSmart(metrics.wallShearAvgPa),
              unit: 'Pa',
            },
            {
              label: 'Tensão Parede Máx.',
              val: formatSmart(metrics.wallShearMaxPa),
              unit: 'Pa',
            },
            {
              label: 'Potência Dissipada',
              val: formatSmart(metrics.pumpingPowerW * 1000),
              unit: 'mW',
            },
          ].map((item) => (
            <div key={item.label} className="px-4 py-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {item.label}
              </div>
              <div className="mt-1 flex items-baseline gap-1 font-mono tabular-nums">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {item.val}
                </span>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">{item.unit}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
