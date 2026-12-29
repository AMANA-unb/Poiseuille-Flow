import React, { useRef, useState } from 'react';
import {
  CircleDot,
  Droplets,
  FileCode2,
  Grid2x2,
  MousePointer2,
  PenTool,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  FLUID_PRESETS,
  PARAMETRIC_SHAPES,
} from '../engine/geometry';
import { SVG_PRESETS } from '../engine/svgParser';
import type {
  FluidConfig,
  InputMode,
  ParametricParams,
  ParametricShapeType,
} from '../types/duct';

export type CadTool = 'polygon' | 'freehand' | 'edit' | 'hole';

interface GeometryControlPanelProps {
  inputMode: InputMode;
  onInputModeChange: (mode: InputMode) => void;
  parametricShape: ParametricShapeType;
  onParametricShapeChange: (shape: ParametricShapeType) => void;
  params: ParametricParams;
  onParamsChange: (next: ParametricParams) => void;
  fluid: FluidConfig;
  onFluidChange: (next: FluidConfig) => void;
  cadTool: CadTool;
  onCadToolChange: (tool: CadTool) => void;
  cadSnap: boolean;
  onCadSnapChange: (snap: boolean) => void;
  holeCount: number;
  vertexCount: number;
  onSmoothCad: () => void;
  onAddQuickHole: () => void;
  onClearHoles: () => void;
  onResetCad: () => void;
  svgInputText: string;
  onSvgInputTextChange: (val: string) => void;
  svgTargetWidthMm: number;
  onSvgTargetWidthChange: (val: number) => void;
  svgError: string | null;
  onApplySvg: (svgText: string, widthMm: number) => void;
}

function ShapeMiniIcon({ shape }: { shape: ParametricShapeType }) {
  const stroke = 'currentColor';
  switch (shape) {
    case 'circle':
      return (
        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke={stroke} strokeWidth="1.8">
          <circle cx="12" cy="12" r="8" />
        </svg>
      );
    case 'rectangle':
      return (
        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke={stroke} strokeWidth="1.8">
          <rect x="4" y="6" width="16" height="12" rx="1.5" />
        </svg>
      );
    case 'ellipse':
      return (
        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke={stroke} strokeWidth="1.8">
          <ellipse cx="12" cy="12" rx="9" ry="5.5" />
        </svg>
      );
    case 'triangle':
      return (
        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke={stroke} strokeWidth="1.8">
          <polygon points="12,4 20,19 4,19" />
        </svg>
      );
    case 'trapezoid':
      return (
        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke={stroke} strokeWidth="1.8">
          <polygon points="7,6 17,6 20,18 4,18" />
        </svg>
      );
    case 'polygon':
      return (
        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke={stroke} strokeWidth="1.8">
          <polygon points="12,3.5 19.5,8 19.5,16 12,20.5 4.5,16 4.5,8" />
        </svg>
      );
    case 'annulus':
      return (
        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke={stroke} strokeWidth="1.8">
          <circle cx="12" cy="12" r="8.5" />
          <circle cx="12" cy="12" r="4" />
        </svg>
      );
    case 'semicircle':
      return (
        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke={stroke} strokeWidth="1.8">
          <path d="M 4 16 A 8 8 0 0 1 20 16 Z" />
        </svg>
      );
    case 'stadium':
      return (
        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke={stroke} strokeWidth="1.8">
          <rect x="3" y="7" width="18" height="10" rx="5" />
        </svg>
      );
    case 'star':
      return (
        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke={stroke} strokeWidth="1.7">
          <path d="M12 3.5 L14.4 7.8 L19.2 7.8 L16.8 12 L19.2 16.2 L14.4 16.2 L12 20.5 L9.6 16.2 L4.8 16.2 L7.2 12 L4.8 7.8 L9.6 7.8 Z" />
        </svg>
      );
  }
}

// Annular entries are edited to 1 nm (10⁻⁶ mm). Keep finite, strictly
// positive clearances even after converting from the range input.
const annularStep = 0.000001;
const maxInner = (diameter: number) => Math.floor(diameter * 999990) / 1e6;
const maxOffset = (outer: number, inner: number) =>
  Math.max(0, Math.floor((outer - inner) * 499995) / 1e6);

export function normalizeAnnulus(p: ParametricParams): ParametricParams {
  const diameterMm = Math.max(8, Math.min(100, p.diameterMm));
  const innerDiameterMm = Math.max(annularStep, Math.min(maxInner(diameterMm), p.innerDiameterMm));
  const eccentricityMm = Math.max(0, Math.min(maxOffset(diameterMm, innerDiameterMm), p.eccentricityMm));
  return { ...p, diameterMm, innerDiameterMm, eccentricityMm };
}

function ParamSlider({
  label,
  unit,
  value,
  min,
  max,
  step,
  onChange,
  allowSubmillimetre = false,
}: {
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step: number;
  allowSubmillimetre?: boolean;
  onChange: (v: number) => void;
}) {
  // Keep the intermediate "0" while a submillimetre value is being typed.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-slate-600 dark:text-slate-300 font-medium">{label}</span>
        <div className="flex items-center gap-1">
          <input
            type="number"
            value={draft ?? Number(value.toFixed(step <= annularStep ? 6 : step < 0.1 ? 3 : 2))}
            onBlur={(e) => {
              if (draft !== null && e.target.value !== '' && !e.target.validity.valid) {
                onChange(Math.min(max, Math.max(min, Number(e.target.value))));
              }
              setDraft(null);
            }}
            min={min}
            max={max}
            step={step}
            onChange={(e) => {
              const parsed = parseFloat(e.target.value);
              if (allowSubmillimetre) {
                setDraft(e.target.value);
                if (!Number.isFinite(parsed) || parsed < min || parsed > max) return;
              }
              if (Number.isFinite(parsed)) {
                onChange(Math.min(max, Math.max(min, parsed)));
              }
            }}
            aria-label={label}
            className="w-24 px-1.5 py-0.5 text-right font-mono tabular-nums text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-600 dark:focus:ring-cyan-500"
          />
          <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 w-8">{unit}</span>
        </div>
      </div>
      <input
        type="range"
        aria-label={label + ' · ajuste'}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer"
      />
    </div>
  );
}

export const GeometryControlPanel: React.FC<GeometryControlPanelProps> = ({
  inputMode,
  onInputModeChange,
  parametricShape,
  onParametricShapeChange,
  params,
  onParamsChange,
  fluid,
  onFluidChange,
  cadTool,
  onCadToolChange,
  cadSnap,
  onCadSnapChange,
  holeCount,
  vertexCount,
  onSmoothCad,
  onAddQuickHole,
  onClearHoles,
  onResetCad,
  svgInputText,
  onSvgInputTextChange,
  svgTargetWidthMm,
  onSvgTargetWidthChange,
  svgError,
  onApplySvg,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fluidOpen, setFluidOpen] = useState(true);

  const updateParam = <K extends keyof ParametricParams>(key: K, value: ParametricParams[K]) => {
    const next = { ...params, [key]: value };
    if (parametricShape === 'rectangle' && (key === 'widthMm' || key === 'heightMm')) {
      next.cornerRadiusMm = Math.min(next.cornerRadiusMm, Math.floor(Math.min(next.widthMm, next.heightMm) * 0.45));
    }
    onParamsChange(parametricShape === 'annulus' ? normalizeAnnulus(next) : next);
  };

  const handleSvgFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      onSvgInputTextChange(text);
      onApplySvg(text, svgTargetWidthMm);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const matchedFluidPreset = FLUID_PRESETS.find(
    (p) =>
      p.name === fluid.name &&
      Math.abs(p.viscosityPaS - fluid.viscosityPaS) < 1e-7 &&
      Math.abs(p.densityKgM3 - fluid.densityKgM3) < 0.5
  );

  const activeFluidPresetId = matchedFluidPreset ? matchedFluidPreset.id : 'custom';

  return (
    <aside className="w-full lg:w-[356px] shrink-0 flex flex-col gap-4">
      {/* Geometry Definition Panel */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Geometria da Seção
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {vertexCount} vértices{holeCount > 0 ? ` · ${holeCount} furo${holeCount > 1 ? 's' : ''}` : ''}
          </span>
        </div>

        {/* Input Mode Segmented Switch */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-800">
          {(
            [
              { id: 'parametric', label: 'Paramétrica' },
              { id: 'freehand', label: 'Desenho CAD' },
              { id: 'svg', label: 'Importar SVG' },
            ] as const
          ).map((tab) => {
            const active = inputMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onInputModeChange(tab.id)}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-cyan-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Mode 1: Parametric Library */}
        {inputMode === 'parametric' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-1.5">
              {PARAMETRIC_SHAPES.map((shape) => {
                const selected = parametricShape === shape.id;
                return (
                  <button
                    key={shape.id}
                    type="button"
                    onClick={() => onParametricShapeChange(shape.id)}
                    className={`flex items-center gap-2 px-2.5 py-2 text-left text-xs font-medium rounded-lg border transition-colors ${
                      selected
                        ? 'border-blue-600 dark:border-cyan-500 bg-blue-50/70 dark:bg-cyan-500/10 text-blue-800 dark:text-cyan-300'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <ShapeMiniIcon shape={shape.id} />
                    <span className="truncate">{shape.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
              {parametricShape === 'circle' && (
                <ParamSlider
                  label="Diâmetro Interno (D)"
                  unit="mm"
                  value={params.diameterMm}
                  min={2}
                  max={100}
                  step={0.5}
                  onChange={(v) => updateParam('diameterMm', v)}
                />
              )}

              {parametricShape === 'rectangle' && (
                <>
                  <ParamSlider
                    allowSubmillimetre
                    label="Largura (a)"
                    unit="mm"
                    value={params.widthMm}
                    min={0.01}
                    max={100}
                    step={0.01}
                    onChange={(v) => updateParam('widthMm', v)}
                  />
                  <ParamSlider
                    allowSubmillimetre
                    label="Altura (b)"
                    unit="mm"
                    value={params.heightMm}
                    min={0.01}
                    max={100}
                    step={0.01}
                    onChange={(v) => updateParam('heightMm', v)}
                  />
                  <ParamSlider
                    label="Raio de Concordância (rc)"
                    unit="mm"
                    value={params.cornerRadiusMm}
                    min={0}
                    max={Math.floor(Math.min(params.widthMm, params.heightMm) * 0.45)}
                    step={0.5}
                    onChange={(v) => updateParam('cornerRadiusMm', v)}
                  />
                </>
              )}

              {parametricShape === 'ellipse' && (
                <>
                  <ParamSlider
                    label="Eixo Horizontal (2a)"
                    unit="mm"
                    value={params.widthMm}
                    min={4}
                    max={100}
                    step={0.5}
                    onChange={(v) => updateParam('widthMm', v)}
                  />
                  <ParamSlider
                    label="Eixo Vertical (2b)"
                    unit="mm"
                    value={params.heightMm}
                    min={4}
                    max={100}
                    step={0.5}
                    onChange={(v) => updateParam('heightMm', v)}
                  />
                </>
              )}

              {parametricShape === 'triangle' && (
                <>
                  <ParamSlider
                    label="Base (b)"
                    unit="mm"
                    value={params.widthMm}
                    min={4}
                    max={100}
                    step={0.5}
                    onChange={(v) => updateParam('widthMm', v)}
                  />
                  <ParamSlider
                    label="Altura (h)"
                    unit="mm"
                    value={params.heightMm}
                    min={4}
                    max={100}
                    step={0.5}
                    onChange={(v) => updateParam('heightMm', v)}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateParam('heightMm', Number(((params.widthMm * Math.sqrt(3)) / 2).toFixed(2)))
                    }
                    className="text-xs font-medium text-blue-700 dark:text-cyan-400 hover:underline"
                  >
                    Ajustar para triângulo equilátero
                  </button>
                </>
              )}

              {parametricShape === 'trapezoid' && (
                <>
                  <ParamSlider
                    label="Base Inferior (B)"
                    unit="mm"
                    value={params.widthMm}
                    min={4}
                    max={100}
                    step={0.5}
                    onChange={(v) => updateParam('widthMm', v)}
                  />
                  <ParamSlider
                    label="Base Superior (b)"
                    unit="mm"
                    value={params.topWidthMm}
                    min={2}
                    max={100}
                    step={0.5}
                    onChange={(v) => updateParam('topWidthMm', v)}
                  />
                  <ParamSlider
                    label="Altura (h)"
                    unit="mm"
                    value={params.heightMm}
                    min={4}
                    max={100}
                    step={0.5}
                    onChange={(v) => updateParam('heightMm', v)}
                  />
                </>
              )}

              {parametricShape === 'polygon' && (
                <>
                  <ParamSlider
                    label="Número de Lados (N)"
                    unit="un"
                    value={params.sides}
                    min={3}
                    max={12}
                    step={1}
                    onChange={(v) => updateParam('sides', v)}
                  />
                  <ParamSlider
                    label="Diâmetro Circunscrito"
                    unit="mm"
                    value={params.diameterMm}
                    min={4}
                    max={100}
                    step={0.5}
                    onChange={(v) => updateParam('diameterMm', v)}
                  />
                </>
              )}

              {parametricShape === 'annulus' && (
                <>
                  <ParamSlider
                    label="Diâmetro Externo (Do)"
                    unit="mm"
                    value={params.diameterMm}
                    min={8}
                    max={100}
                    step={0.5}
                    onChange={(v) => updateParam('diameterMm', v)}
                  />
                  <ParamSlider
                    label="Diâmetro Interno (Di)"
                    unit="mm"
                    value={params.innerDiameterMm}
                    min={annularStep}
                    max={maxInner(params.diameterMm)}
                    step={annularStep}
                    allowSubmillimetre
                    onChange={(v) => updateParam('innerDiameterMm', v)}
                  />
                  <ParamSlider
                    label="Excentricidade (e)"
                    unit="mm"
                    value={params.eccentricityMm}
                    min={0}
                    max={maxOffset(params.diameterMm, params.innerDiameterMm)}
                    step={annularStep}
                    allowSubmillimetre
                    onChange={(v) => updateParam('eccentricityMm', v)}
                  />
                  <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                    Di/Do = {(params.innerDiameterMm / params.diameterMm).toLocaleString('pt-BR', { maximumSignificantDigits: 8 })}
                    {' · '}Folga mínima = {((params.diameterMm - params.innerDiameterMm) / 2 - params.eccentricityMm)
                      .toLocaleString('pt-BR', { maximumFractionDigits: 9 })} mm
                  </p>
                </>
              )}

              {parametricShape === 'semicircle' && (
                <>
                  <ParamSlider
                    label="Diâmetro Base (D)"
                    unit="mm"
                    value={params.diameterMm}
                    min={4}
                    max={100}
                    step={0.5}
                    onChange={(v) => updateParam('diameterMm', v)}
                  />
                  <ParamSlider
                    label="Plano de Corte (y/R)"
                    unit="rel"
                    value={params.cutRatio}
                    min={-0.55}
                    max={0.55}
                    step={0.05}
                    onChange={(v) => updateParam('cutRatio', v)}
                  />
                </>
              )}

              {parametricShape === 'stadium' && (
                <>
                  <ParamSlider
                    label="Comprimento Total (W)"
                    unit="mm"
                    value={params.widthMm}
                    min={6}
                    max={100}
                    step={0.5}
                    onChange={(v) => updateParam('widthMm', v)}
                  />
                  <ParamSlider
                    label="Altura / Espessura (H)"
                    unit="mm"
                    value={params.heightMm}
                    min={4}
                    max={80}
                    step={0.5}
                    onChange={(v) => updateParam('heightMm', v)}
                  />
                </>
              )}

              {parametricShape === 'star' && (
                <>
                  <ParamSlider
                    label="Diâmetro Externo"
                    unit="mm"
                    value={params.diameterMm}
                    min={6}
                    max={100}
                    step={0.5}
                    onChange={(v) => updateParam('diameterMm', v)}
                  />
                  <ParamSlider
                    label="Número de Aletas"
                    unit="un"
                    value={params.finCount}
                    min={3}
                    max={12}
                    step={1}
                    onChange={(v) => updateParam('finCount', v)}
                  />
                  <ParamSlider
                    label="Profundidade das Aletas"
                    unit="rel"
                    value={params.finDepthRatio}
                    min={0.1}
                    max={0.5}
                    step={0.02}
                    onChange={(v) => updateParam('finDepthRatio', v)}
                  />
                </>
              )}
            </div>
          </div>
        )}

        {/* Mode 2: Freehand CAD 2D */}
        {inputMode === 'freehand' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Edite diretamente na área gráfica central. Arraste vértices, desenhe contornos livres ou insira núcleos internos (furos) para seções multiplamente conexas.
            </p>

            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'edit', label: 'Mover Vértices', icon: MousePointer2 },
                  { id: 'polygon', label: 'Novo Polígono', icon: PenTool },
                  { id: 'freehand', label: 'Traço Livre', icon: Sparkles },
                  { id: 'hole', label: 'Desenhar Furo', icon: CircleDot },
                ] as const
              ).map((tool) => {
                const Icon = tool.icon;
                const active = cadTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => onCadToolChange(tool.id)}
                    className={`flex items-center gap-2 px-2.5 py-2 text-xs font-medium rounded-lg border transition-colors ${
                      active
                        ? 'border-blue-600 dark:border-cyan-500 bg-blue-50/70 dark:bg-cyan-500/10 text-blue-800 dark:text-cyan-300'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{tool.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cadSnap}
                  onChange={(e) => onCadSnapChange(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700"
                />
                <Grid2x2 className="w-3.5 h-3.5 text-slate-400" />
                Snap na grade (1 mm)
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={onSmoothCad}
                className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Suavizar Cantos
              </button>
              <button
                type="button"
                onClick={onAddQuickHole}
                disabled={holeCount >= 4}
                className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 transition-colors"
              >
                + Núcleo Circular
              </button>
              <button
                type="button"
                onClick={onClearHoles}
                disabled={holeCount === 0}
                className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Limpar Furos
              </button>
              <button
                type="button"
                onClick={onResetCad}
                className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Resetar Forma
              </button>
            </div>

            <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5 bg-slate-50 dark:bg-slate-900/70 rounded-lg p-2.5 border border-slate-200/70 dark:border-slate-800">
              {cadTool === 'edit' && (
                <p>Arraste qualquer vértice azul. Clique em uma aresta para inserir ponto; clique direito no vértice para remover.</p>
              )}
              {cadTool === 'polygon' && (
                <p>Clique no canvas para marcar os vértices do novo contorno e clique no primeiro ponto (ou duplo clique) para fechar.</p>
              )}
              {cadTool === 'freehand' && (
                <p>Mantenha o botão pressionado e desenhe o perfil contínuo do duto; ao soltar, o contorno fecha e calcula automaticamente.</p>
              )}
              {cadTool === 'hole' && (
                <p>Marque os vértices de um obstáculo interno dentro do duto (duplo clique para fechar). Máximo de 4 núcleos.</p>
              )}
            </div>
          </div>
        )}

        {/* Mode 3: SVG Import */}
        {inputMode === 'svg' && (
          <div className="space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".svg,image/svg+xml"
              onChange={handleSvgFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/60 text-slate-700 dark:text-slate-200 hover:border-blue-600 dark:hover:border-cyan-500 transition-colors"
            >
              <Upload className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
              Carregar arquivo .SVG do computador
            </button>

            <ParamSlider
              label="Largura Real Calibrada"
              unit="mm"
              value={svgTargetWidthMm}
              min={4}
              max={200}
              step={0.001}
              allowSubmillimetre
              onChange={(v) => {
                onSvgTargetWidthChange(v);
                if (svgInputText.trim()) {
                  onApplySvg(svgInputText, v);
                }
              }}
            />

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300 font-medium flex items-center gap-1.5">
                  <FileCode2 className="w-3.5 h-3.5" />
                  Código SVG
                </span>
                <button
                  type="button"
                  onClick={() => onApplySvg(svgInputText, svgTargetWidthMm)}
                  className="text-xs font-semibold text-blue-700 dark:text-cyan-400 hover:underline"
                >
                  Aplicar contorno
                </button>
              </div>
              <textarea
                rows={4}
                value={svgInputText}
                onChange={(e) => onSvgInputTextChange(e.target.value)}
                placeholder='<svg viewBox="0 0 100 100"><path d="M 10 10 L 90 10 L 90 90 L 10 90 Z"/></svg>'
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 font-mono text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-600 dark:focus:ring-cyan-500"
              />
            </div>

            {svgError && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-lg px-2.5 py-2">
                {svgError}
              </p>
            )}

            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Exemplos SVG Prontos
              </span>
              <div className="grid grid-cols-1 gap-1.5">
                {SVG_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      onSvgInputTextChange(preset.svg);
                      onSvgTargetWidthChange(preset.widthMm);
                      onApplySvg(preset.svg, preset.widthMm);
                    }}
                    className="flex flex-col text-left px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-600 dark:hover:border-cyan-500 bg-slate-50/50 dark:bg-slate-900/50 transition-colors"
                  >
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {preset.label}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {preset.description}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Fluid & Operating Conditions Panel */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-4 space-y-3">
        <button
          type="button"
          onClick={() => setFluidOpen((o) => !o)}
          className="w-full flex items-center justify-between text-left"
        >
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Droplets className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
            Fluido e Operação
          </span>
          <span className="flex items-center gap-2">
            {!fluidOpen && (
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate max-w-[130px]">
                {fluid.name}
              </span>
            )}
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
          </span>
        </button>

        {fluidOpen && (
          <div className="space-y-3 pt-1">
            <div className="space-y-1">
              <label
                htmlFor="fluid-preset-select"
                className="text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Fluido de Trabalho
              </label>
              <select
                id="fluid-preset-select"
                value={activeFluidPresetId}
                onChange={(e) => {
                  const selectedValue = e.target.value;
                  if (selectedValue === 'custom') {
                    const isPresetName = FLUID_PRESETS.some((p) => p.name === fluid.name);
                    onFluidChange({
                      ...fluid,
                      name: isPresetName ? 'Fluido Personalizado' : fluid.name,
                    });
                    return;
                  }
                  const found = FLUID_PRESETS.find((p) => p.id === selectedValue);
                  if (found) {
                    onFluidChange({
                      ...fluid,
                      name: found.name,
                      viscosityPaS: found.viscosityPaS,
                      densityKgM3: found.densityKgM3,
                    });
                  }
                }}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-600 dark:focus:ring-cyan-500"
              >
                {FLUID_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                <option value="custom">Outro (Personalizado)</option>
              </select>
            </div>

            {activeFluidPresetId === 'custom' && (
              <div className="space-y-1">
                <label
                  htmlFor="custom-fluid-name"
                  className="text-[11px] font-medium text-slate-500 dark:text-slate-400"
                >
                  Nome do Fluido Personalizado
                </label>
                <input
                  id="custom-fluid-name"
                  type="text"
                  maxLength={80}
                  value={fluid.name}
                  placeholder="Ex.: Óleo Térmico, Etanol, Solução Salina..."
                  onChange={(e) => {
                    onFluidChange({
                      ...fluid,
                      name: e.target.value,
                    });
                  }}
                  onBlur={() => {
                    if (!fluid.name.trim()) {
                      onFluidChange({
                        ...fluid,
                        name: 'Fluido Personalizado',
                      });
                    }
                  }}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-blue-200 dark:border-cyan-800/70 bg-blue-50/40 dark:bg-cyan-950/20 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-600 dark:focus:ring-cyan-500"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Viscosidade μ (mPa·s)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.001"
                  max="10000000"
                  value={Number((fluid.viscosityPaS * 1000).toPrecision(5))}
                  onChange={(e) => {
                    const mPas = parseFloat(e.target.value);
                    if (Number.isFinite(mPas) && mPas > 0) {
                      const isPresetName = FLUID_PRESETS.some((p) => p.name === fluid.name);
                      onFluidChange({
                        ...fluid,
                        name: isPresetName ? 'Fluido Personalizado' : fluid.name,
                        viscosityPaS: mPas / 1000,
                      });
                    }
                  }}
                  className="w-full px-2 py-1.5 font-mono tabular-nums text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Densidade ρ (kg/m³)
                </label>
                <input
                  type="number"
                  step="1"
                  min="0.1"
                  max="25000"
                  value={fluid.densityKgM3}
                  onChange={(e) => {
                    const rho = parseFloat(e.target.value);
                    if (Number.isFinite(rho) && rho > 0) {
                      const isPresetName = FLUID_PRESETS.some((p) => p.name === fluid.name);
                      onFluidChange({
                        ...fluid,
                        name: isPresetName ? 'Fluido Personalizado' : fluid.name,
                        densityKgM3: rho,
                      });
                    }
                  }}
                  className="w-full px-2 py-1.5 font-mono tabular-nums text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onFluidChange({ ...fluid, flowInputMode: 'flowRate' })}
                  className={`py-1 text-xs font-medium rounded-md transition-colors ${
                    fluid.flowInputMode === 'flowRate'
                      ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-cyan-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Vazão (L/min)
                </button>
                <button
                  type="button"
                  onClick={() => onFluidChange({ ...fluid, flowInputMode: 'velocity' })}
                  className={`py-1 text-xs font-medium rounded-md transition-colors ${
                    fluid.flowInputMode === 'velocity'
                      ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-cyan-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Velocidade (m/s)
                </button>
              </div>

              {fluid.flowInputMode === 'flowRate' ? (
                <ParamSlider
                  label="Vazão Volumétrica (Q)"
                  unit="L/min"
                  value={fluid.flowRateLMin}
                  min={0.01}
                  max={50}
                  step={0.05}
                  onChange={(v) => onFluidChange({ ...fluid, flowRateLMin: v })}
                />
              ) : (
                <ParamSlider
                  label="Velocidade Média (ū)"
                  unit="m/s"
                  value={fluid.meanVelocityMS}
                  min={0.002}
                  max={5}
                  step={0.005}
                  onChange={(v) => onFluidChange({ ...fluid, meanVelocityMS: v })}
                />
              )}

              <ParamSlider
                label="Comprimento do Duto (L)"
                unit="m"
                value={fluid.lengthM}
                min={0.1}
                max={100}
                step={0.1}
                onChange={(v) => onFluidChange({ ...fluid, lengthM: v })}
              />
            </div>
          </div>
        )}
      </section>
    </aside>
  );
};
