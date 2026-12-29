import type { SolverMetrics } from '../types/duct';
import { formatNumber, formatSmart, getComparisonQuality } from '../utils/formatters';

const label = {
  analytic: 'Solução analítica',
  estimated: 'Estimativa numérica',
  review: 'Revisão necessária',
  unknown: 'Sem avaliação de confiabilidade',
};

export function ComparisonQuality({
  metrics, compact = false, print = false,
}: { metrics: SolverMetrics; compact?: boolean; print?: boolean }) {
  const { status, method, effectiveN, warnings } = getComparisonQuality(metrics);
  const caution = status === 'review' || status === 'unknown';
  const color = caution
    ? 'text-amber-800' + (print ? '' : ' dark:text-amber-300')
    : 'text-slate-700' + (print ? '' : ' dark:text-slate-300');
  const state = <strong className={color}>{label[status]}</strong>;
  if (compact) return state;

  return (
    <div data-quality={status} className={'mt-1 text-[11px] leading-snug font-normal wrap-anywhere ' + color}>
      <p>{state} · {method}</p>
      {status === 'analytic' && <p>Sem malha de integração</p>}
      {effectiveN != null && <p>N efetivo {effectiveN}</p>}
      {warnings.map((warning, i) => <p key={i} className="font-semibold">{warning}</p>)}
    </div>
  );
}

export function regimeNote(regime: SolverMetrics['regime']) {
  if (regime === 'transition') {
    return 'A perda de carga na transição pode divergir do modelo laminar. Verifique as condições de entrada.';
  }
  if (regime === 'turbulent') {
    return 'Os resultados usam o modelo laminar. Para dimensionar em regime turbulento, use um modelo adequado a esse regime.';
  }
  return 'O modelo pressupõe fluido newtoniano incompressível e escoamento plenamente desenvolvido.';
}

// Preserve the significant digits of small measurements, even for a submicron gap.
export function metricLabel(mm: number, minDigits = 2) {
  const decimals = Math.max(minDigits, Math.min(9, -Math.floor(Math.log10(Math.abs(mm) || 1)) + 3));
  return mm.toLocaleString('pt-BR', { minimumFractionDigits: minDigits, maximumFractionDigits: decimals });
}

export function QualityNotice({ metrics, print = false }: { metrics: SolverMetrics; print?: boolean }) {
  const q = metrics.quality;
  const r = metrics.richardson;
  const analytic = q?.status === 'analytic';
  const review = !q || q.status === 'review';
  const details = [
    q && (analytic
      ? 'N solicitado ' + q.requestedN + ' · cálculo sem malha de integração'
      : 'N solicitado → efetivo ' + q.requestedN + ' → ' + q.effectiveN),
    q?.hMm != null && 'h = ' + metricLabel(q.hMm, 3) + ' mm',
    q?.gapMm != null && 'Folga = ' + metricLabel(q.gapMm, 3) + ' mm',
    q?.gapCells != null && 'Folga/h = ' + formatNumber(q.gapCells, 2),
    !analytic && q?.lastChangePct != null && 'Última variação de Po = ' + formatSmart(q.lastChangePct) + '%',
    !analytic && (q?.estimatedErrorPct != null
      ? 'Erro estimado de Po (indicador) = ' + formatSmart(q.estimatedErrorPct) + '%'
      : 'Erro de Po sem estimativa'),
    analytic && metrics.seriesRelativeTail != null &&
      'Limite de truncamento da série em Po = ' + formatSmart(100 * metrics.seriesRelativeTail) + '%',
    r?.gciFinePct != null && 'GCI = ' + formatSmart(r.gciFinePct) + '% apenas para Po da malha fina (' +
      formatNumber(r.poFine, 5) + ')',
  ].filter(Boolean);

  const colors = review
    ? 'border-amber-300 bg-amber-50 text-amber-950' + (print ? '' : ' dark:bg-amber-950/30 dark:text-amber-200 dark:border-amber-800')
    : 'border-slate-200 bg-slate-50 text-slate-800' + (print ? '' : ' dark:bg-slate-900 dark:text-slate-200 dark:border-slate-800');
  return (
    <section data-quality={q?.status ?? 'review'} aria-label="Confiabilidade do cálculo"
      className={'rounded-lg border px-3 py-2 text-xs leading-relaxed ' + colors}>
      <p><strong>{q ? label[q.status] : 'Sem avaliação de confiabilidade'}</strong>
        {metrics.solverMethod && <span> · {metrics.solverMethod}</span>}
      </p>
      {details.length > 0 && <p className="tabular-nums">{details.join(' · ')}</p>}
      {analytic
        ? <p>Antes de usar as pressões calculadas, confira se a velocidade e a pressão admitem o modelo incompressível.</p>
        : <p>A estimativa de malha não cobre erros do contorno ou das hipóteses físicas.</p>}
      {q?.warnings.map((warning, i) => <p key={i} className="font-semibold">{warning}</p>)}
    </section>
  );
}
