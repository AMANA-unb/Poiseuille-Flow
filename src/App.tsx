import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Check,
  Droplets,
  GitCompare,
  Grid3x3,
  ImageDown,
  LogIn,
  Moon,
  Save,
  Sun,
  Waves,
  X,
} from 'lucide-react';
import { ComparatorView } from './components/ComparatorView';
import { FlowViewportCanvas, type FlowViewportHandle } from './components/FlowViewportCanvas';
import { GeometryControlPanel, normalizeAnnulus, type CadTool } from './components/GeometryControlPanel';
import { LibraryView } from './components/LibraryView';
import { MetricsDashboard } from './components/MetricsDashboard';
import { TechnicalReportView } from './components/TechnicalReportView';
import {
  DEFAULT_FLUID_CONFIG,
  DEFAULT_PARAMETRIC_PARAMS,
  ensureCCW,
  ensureCW,
  FLUID_PRESETS,
  generateParametricGeometry,
  getAnalyticalPoiseuilleRef,
  getBoundingBox,
  smoothClosedPolygon,
} from './engine/geometry';
import { solvePoiseuilleMultigrid } from './engine/multigridSolver';
import type { SolverWorkerRequest, SolverWorkerResponse } from './engine/solver.worker';
import { parseSvgToCrossSection, SVG_PRESETS } from './engine/svgParser';
import {
  auth,
  createUserStudy,
  deleteUserStudy,
  listUserStudies,
  signInWithGoogle,
  signOutUser,
  updateStudyMetadata,
} from './lib/firebase';
import type {
  ActiveTab,
  ColorMapId,
  ComparisonItem,
  FluidConfig,
  HoleLoop,
  InputMode,
  ParametricParams,
  ParametricShapeType,
  Point2D,
  SavedStudy,
  ShapeType,
  SolverFieldResult,
  VisualizationMode,
} from './types/duct';
import { formatNumber, getShapeLabel } from './utils/formatters';

export default function App() {
  // Dual-Theme state ("Papel Técnico CAD" Light vs "Estação CFD" Dark)
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('poiseuille_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('poiseuille_theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, [isDark]);

  // Navigation
  const [activeTab, setActiveTab] = useState<ActiveTab>('simulator');

  // Study Metadata
  const [studyTitle, setStudyTitle] = useState<string>('Seção Circular');
  const [studyNotes, setStudyNotes] = useState<string>('');

  // Geometry State
  const [inputMode, setInputMode] = useState<InputMode>('parametric');
  const [parametricShape, setParametricShape] = useState<ParametricShapeType>('circle');
  const [params, setParams] = useState<ParametricParams>(DEFAULT_PARAMETRIC_PARAMS);
  const [customOuterLoop, setCustomOuterLoop] = useState<Point2D[]>(() =>
    generateParametricGeometry('polygon', { ...DEFAULT_PARAMETRIC_PARAMS, sides: 6, diameterMm: 24 }).outerLoop
  );
  const [customHoles, setCustomHoles] = useState<HoleLoop[]>([]);
  const [svgOuterLoop, setSvgOuterLoop] = useState<Point2D[]>(() =>
    parseSvgToCrossSection(SVG_PRESETS[0].svg, SVG_PRESETS[0].widthMm).outerLoop
  );
  const [svgHoles, setSvgHoles] = useState<HoleLoop[]>([]);
  const [svgInputText, setSvgInputText] = useState<string>(SVG_PRESETS[0].svg);
  const [svgTargetWidthMm, setSvgTargetWidthMm] = useState<number>(SVG_PRESETS[0].widthMm);
  const [svgError, setSvgError] = useState<string | null>(null);

  // CAD Editor State
  const [cadTool, setCadTool] = useState<CadTool>('edit');
  const [cadSnap, setCadSnap] = useState<boolean>(true);

  // Fluid & Mesh State (512 with Richardson under the hood for 4-decimal accuracy)
  const [fluid, setFluid] = useState<FluidConfig>({
    ...DEFAULT_FLUID_CONFIG,
    meshResolution: 512,
  });
  const useRichardson = true;
  const [solverResult, setSolverResult] = useState<SolverFieldResult | null>(null);
  const [solvingState, setSolvingState] = useState<{ active: boolean; stage: string; pct: number }>({
    active: false,
    stage: '',
    pct: 0,
  });
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef<number>(0);

  // Viewport Controls
  const [vizMode, setVizMode] = useState<VisualizationMode>('velocity2d');
  const [colorMap, setColorMap] = useState<ColorMapId>('viridis');
  const [showIsolines, setShowIsolines] = useState<boolean>(true);
  const [showMesh, setShowMesh] = useState<boolean>(false);
  const viewportRef = useRef<FlowViewportHandle>(null);
  const [reportSnapshotUrl, setReportSnapshotUrl] = useState<string | null>(null);

  // Comparator State
  const [comparisonItems, setComparisonItems] = useState<ComparisonItem[]>([]);

  // Firebase Auth & Cloud Studies State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [savedStudies, setSavedStudies] = useState<SavedStudy[]>([]);
  const [studiesLoading, setStudiesLoading] = useState<boolean>(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  // Save Modal & Toast Feedback
  const [saveModalOpen, setSaveModalOpen] = useState<boolean>(false);
  const [savingCloud, setSavingCloud] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 3200);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  // Subscribe to Firebase Auth
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const refreshCloudStudies = useCallback(async (uid: string) => {
    setStudiesLoading(true);
    setCloudError(null);
    try {
      const list = await listUserStudies(uid);
      setSavedStudies(list);
    } catch (err) {
      setCloudError(
        err instanceof Error
          ? 'Não foi possível carregar os estudos da nuvem. Verifique sua conexão ou permissões.'
          : 'Erro ao carregar estudos.'
      );
    } finally {
      setStudiesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setSavedStudies([]);
      return;
    }
    void refreshCloudStudies(user.uid);
  }, [authReady, user, refreshCloudStudies]);

  // Active cross-section geometry derived from input mode
  const activeGeometry = useMemo<{
    outerLoop: Point2D[];
    holes: HoleLoop[];
    shapeType: ShapeType;
    analyticalRefPo?: number;
  }>(() => {
    if (inputMode === 'parametric') {
      const geom = generateParametricGeometry(parametricShape, params);
      const refPo = getAnalyticalPoiseuilleRef(parametricShape, params);
      return {
        outerLoop: geom.outerLoop,
        holes: geom.holes,
        shapeType: parametricShape,
        analyticalRefPo: refPo,
      };
    }
    if (inputMode === 'svg') {
      return {
        outerLoop: svgOuterLoop,
        holes: svgHoles,
        shapeType: 'svg',
      };
    }
    return {
      outerLoop: customOuterLoop,
      holes: customHoles,
      shapeType: 'custom',
    };
  }, [inputMode, parametricShape, params, svgOuterLoop, svgHoles, customOuterLoop, customHoles]);

  const [solveError, setSolveError] = useState<string | null>(null);
  const failSolve = useCallback((reason: unknown) => {
    setSolverResult(null);
    setReportSnapshotUrl(null);
    setSolvingState({ active: false, stage: '', pct: 0 });
    setSolveError(reason instanceof Error ? reason.message : 'Não foi possível calcular esta seção.');
  }, []);

  // Initialize persistent Web Worker for non-blocking Multigrid + Richardson solves
  useEffect(() => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./engine/solver.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      // The request timer also supports a synchronous solve without a worker.
      return;
    }
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<SolverWorkerResponse>) => {
      const msg = event.data;
      if (msg.requestId !== requestIdRef.current) return;

      if (msg.type === 'progress') {
        setSolvingState({ active: true, stage: msg.stage, pct: msg.pct });
      } else if (msg.type === 'result') {
        setSolverResult(msg.result);
        setSolvingState({ active: false, stage: '', pct: 100 });
      } else if (msg.type === 'error') {
        failSolve(new Error(msg.message));
      }
    };

    worker.onerror = () => {
      worker.terminate();
      workerRef.current = null;
      failSolve(new Error('Falha no worker. Altere um parâmetro para recalcular localmente.'));
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, [failSolve]);

  // Invalidate old results before painting changed inputs, even during debounce.
  React.useLayoutEffect(() => {
    const reqId = ++requestIdRef.current;
    setSolveError(null);
    setSolverResult(null);
    setReportSnapshotUrl(null);
    setSolvingState({ active: false, stage: '', pct: 0 });
    if (activeGeometry.outerLoop.length < 3) return;

    const delayMs = fluid.meshResolution >= 1024 ? 140 : 40;

    const timer = window.setTimeout(() => {
      const worker = workerRef.current;
      if (worker) {
        setSolvingState({
          active: true,
          stage: `Calculando campo de velocidades (${fluid.meshResolution}×${fluid.meshResolution})...`,
          pct: 10,
        });
        const payload: SolverWorkerRequest = {
          requestId: reqId,
          outerLoop: activeGeometry.outerLoop,
          holes: activeGeometry.holes,
          fluid,
          analyticalRefPo: activeGeometry.analyticalRefPo,
          useRichardson,
          autoRefine: true,
        };
        worker.postMessage(payload);
      } else {
        try {
          const res = solvePoiseuilleMultigrid(
            activeGeometry.outerLoop,
            activeGeometry.holes,
            fluid,
            activeGeometry.analyticalRefPo,
            { useRichardson, autoRefine: true }
          );
          if (reqId === requestIdRef.current) {
            setSolverResult(res);
            setSolvingState({ active: false, stage: '', pct: 100 });
          }
        } catch (err) {
          if (reqId === requestIdRef.current) failSolve(err);
        }
      }
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [activeGeometry, fluid, useRichardson, failSolve]);

  // Update default study title cleanly when changing parametric preset
  const handleSelectParametricShape = (shape: ParametricShapeType) => {
    // The shared controls have different bounds outside rectangle mode.
    if (['ellipse', 'trapezoid', 'triangle', 'stadium'].includes(shape)) {
      setParams(p => ({
        ...p,
        widthMm: Math.max(shape === 'stadium' ? 6 : 4, Math.min(100, p.widthMm)),
        heightMm: Math.max(4, Math.min(shape === 'stadium' ? 80 : 100, p.heightMm)),
      }));
    }
    if (shape === 'annulus') setParams(normalizeAnnulus);
    setParametricShape(shape);
    setStudyTitle(`Seção ${getShapeLabel(shape)}`);
  };

  const handleInputModeChange = (mode: InputMode) => {
    if (mode === 'freehand' && inputMode === 'parametric') {
      // Seed CAD editor with a clean editable polygon if coming from parametric with <= 32 vertices, otherwise clean hexagon
      if (activeGeometry.outerLoop.length <= 24) {
        setCustomOuterLoop(activeGeometry.outerLoop);
        setCustomHoles(activeGeometry.holes);
      }
      setStudyTitle('Seção Personalizada CAD');
    } else if (mode === 'svg') {
      setStudyTitle('Seção Importada via SVG');
    } else if (mode === 'parametric') {
      setStudyTitle(`Seção ${getShapeLabel(parametricShape)}`);
    }
    setInputMode(mode);
  };

  const handleApplySvg = (svgText: string, widthMm: number) => {
    try {
      const parsed = parseSvgToCrossSection(svgText, widthMm);
      setSvgOuterLoop(parsed.outerLoop);
      setSvgHoles(parsed.holes);
      setSvgError(null);
      showToast('Contorno SVG importado. Aguardando cálculo.');
    } catch (err) {
      setSvgOuterLoop([]);
      setSvgHoles([]);
      setToastMsg(null);
      setSvgError(err instanceof Error ? err.message : 'Erro ao interpretar arquivo SVG.');
    }
  };

  // CAD actions
  const handleSmoothCad = () => {
    setCustomOuterLoop((prev) => ensureCCW(smoothClosedPolygon(prev, 1)));
  };

  const handleAddQuickHole = () => {
    if (customHoles.length >= 4) return;
    const bbox = getBoundingBox(customOuterLoop, customHoles);
    const r = Math.max(1.5, Math.min(bbox.width, bbox.height) * 0.16);
    const offset = customHoles.length * r * 1.4;
    const pts: Point2D[] = [];
    const n = 20;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      pts.push({
        x: bbox.cx + (customHoles.length % 2 === 0 ? offset * 0.4 : -offset * 0.4) + r * Math.cos(a),
        y: bbox.cy + r * Math.sin(a),
      });
    }
    setCustomHoles((prev) => [...prev, { id: `core_${Date.now()}`, points: ensureCW(pts) }]);
  };

  const handleClearHoles = () => {
    setCustomHoles([]);
  };

  const handleResetCad = () => {
    const hex = generateParametricGeometry('polygon', {
      ...DEFAULT_PARAMETRIC_PARAMS,
      sides: 6,
      diameterMm: 24,
    });
    setCustomOuterLoop(hex.outerLoop);
    setCustomHoles([]);
    setCadTool('edit');
  };

  // Add current simulated section to Comparator
  const handleAddCurrentToComparator = () => {
    if (!solverResult) return;
    const label =
      studyTitle.trim() ||
      `${getShapeLabel(activeGeometry.shapeType)} (Dh=${formatNumber(solverResult.metrics.dhMm, 1)} mm)`;
    const item: ComparisonItem = {
      id: `cmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      shapeType: activeGeometry.shapeType,
      inputMode,
      outerLoop: activeGeometry.outerLoop,
      holes: activeGeometry.holes,
      fluid: { ...fluid },
      metrics: solverResult.metrics,
      addedAtMs: Date.now(),
    };
    setComparisonItems((prev) => [...prev, item]);
    showToast(`"${label}" adicionado ao Comparador.`);
  };

  // Seed classic textbook benchmarks into Comparator using current fluid
  const handleSeedBenchmarks = () => {
    try {
      const specs: { label: string; shape: ParametricShapeType; overrides: Partial<ParametricParams> }[] = [
        { label: 'Circular (D = 20 mm)', shape: 'circle', overrides: { diameterMm: 20 } },
        { label: 'Quadrada (17,7 × 17,7 mm · mesma área)', shape: 'rectangle', overrides: { widthMm: 17.72, heightMm: 17.72, cornerRadiusMm: 0 } },
        { label: 'Retangular 4:1 (35,4 × 8,9 mm)', shape: 'rectangle', overrides: { widthMm: 35.45, heightMm: 8.86, cornerRadiusMm: 0 } },
        { label: 'Triângulo Equilátero (mesma área)', shape: 'triangle', overrides: { widthMm: 26.94, heightMm: 23.33 } },
        { label: 'Anular Concêntrico (Do=24, Di=13,3 mm)', shape: 'annulus', overrides: { diameterMm: 24, innerDiameterMm: 13.27, eccentricityMm: 0 } },
      ];

      const benchItems: ComparisonItem[] = specs.map((spec, idx) => {
        const p = { ...DEFAULT_PARAMETRIC_PARAMS, ...spec.overrides };
        const geom = generateParametricGeometry(spec.shape, p);
        const ref = getAnalyticalPoiseuilleRef(spec.shape, p);
        const solved = solvePoiseuilleMultigrid(
          geom.outerLoop,
          geom.holes,
          { ...fluid, meshResolution: 256 },
          ref,
          { useRichardson: true, autoRefine: true }
        );
        return {
          id: `bench_${Date.now()}_${idx}`,
          label: spec.label,
          shapeType: spec.shape,
          inputMode: 'parametric',
          outerLoop: geom.outerLoop,
          holes: geom.holes,
          fluid: { ...fluid },
          metrics: solved.metrics,
          addedAtMs: Date.now() + idx,
        };
      });

      setComparisonItems((prev) => [...prev, ...benchItems]);
      showToast('5 seções clássicas de referência carregadas.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Não foi possível calcular a comparação.');
    }
  };

  // The report always uses a fresh velocity map for its own current result,
  // independently of the last simulator mode, pointer and navigation path.
  const reportCanvasRef = useRef<FlowViewportHandle>(null);
  React.useLayoutEffect(() => {
    setReportSnapshotUrl(
      activeTab === 'report' && solverResult
        ? reportCanvasRef.current?.exportPngDataUrl() ?? null
        : null
    );
  }, [activeTab, solverResult]);

  const handleNavigate = (tab: ActiveTab) => {
    if (tab === 'report' && !solverResult) return;
    setActiveTab(tab);
  };

  // Firebase Auth handlers
  const handleSignIn = async () => {
    setCloudError(null);
    try {
      await signInWithGoogle();
      showToast('Sessão Google conectada.');
    } catch (err) {
      setCloudError(
        err instanceof Error
          ? `Falha no login Google: ${err.message}`
          : 'Não foi possível concluir o login.'
      );
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    showToast('Sessão encerrada.');
  };

  // Save study to Firestore
  const handleConfirmSaveStudy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !solverResult) return;
    setSavingCloud(true);
    setCloudError(null);
    try {
      const m = solverResult.metrics;
      await createUserStudy({
        uid: user.uid,
        title: studyTitle,
        notes: studyNotes,
        inputMode,
        shapeType: activeGeometry.shapeType,
        outerLoop: activeGeometry.outerLoop,
        holes: activeGeometry.holes,
        parametricParams: params,
        fluid,
        results: {
          areaMm2: m.areaMm2,
          perimeterMm: m.perimeterMm,
          dhMm: m.dhMm,
          poDarcy: m.poDarcy,
          poFanning: m.poFanning,
          velocityRatio: m.velocityRatio,
          saintVenantEff: m.saintVenantEff,
          reynolds: m.reynolds,
          dpPerMeterPa: m.dpPerMeterPa,
          totalDpPa: m.totalDpPa,
          headLossM: m.headLossM,
          wallShearAvgPa: m.wallShearAvgPa,
          wallShearMaxPa: m.wallShearMaxPa,
          pumpingPowerW: m.pumpingPowerW,
        },
      });
      await refreshCloudStudies(user.uid);
      setSaveModalOpen(false);
      showToast('Estudo salvo na nuvem com sucesso.');
    } catch (err) {
      setCloudError(
        err instanceof Error ? 'Erro ao salvar na nuvem. Verifique sua conta e tente novamente.' : 'Erro ao salvar.'
      );
    } finally {
      setSavingCloud(false);
    }
  };

  const handleLoadStudy = (study: SavedStudy) => {
    setStudyTitle(study.title);
    setStudyNotes(study.notes);
    setFluid(study.fluid);
    if (study.inputMode === 'parametric' && study.shapeType !== 'custom' && study.shapeType !== 'svg') {
      setParametricShape(study.shapeType);
      if (study.params) setParams(study.params);
      setInputMode('parametric');
    } else if (study.inputMode === 'svg') {
      setSvgOuterLoop(study.outerLoop);
      setSvgHoles(study.holes);
      setInputMode('svg');
    } else {
      setCustomOuterLoop(study.outerLoop);
      setCustomHoles(study.holes);
      setInputMode('freehand');
    }
    setActiveTab('simulator');
    showToast(`Estudo "${study.title}" carregado no Simulador.`);
  };

  const handleCompareStudy = (study: SavedStudy) => {
    try {
      const refPo =
        study.inputMode === 'parametric' && study.shapeType !== 'custom' && study.shapeType !== 'svg'
          ? getAnalyticalPoiseuilleRef(study.shapeType, study.params)
          : undefined;
      const section = study.inputMode === 'parametric' && study.shapeType === 'annulus'
        ? generateParametricGeometry('annulus', study.params) : study;
      const solved = solvePoiseuilleMultigrid(
        section.outerLoop,
        section.holes,
        { ...study.fluid, meshResolution: Math.min(512, study.fluid.meshResolution || 256) },
        refPo,
        { useRichardson: true, autoRefine: true }
      );
      setComparisonItems((prev) => [
        ...prev,
        {
          id: `cloud_${study.id}_${Date.now()}`,
          label: study.title,
          shapeType: study.shapeType,
          inputMode: study.inputMode,
          outerLoop: study.outerLoop,
          holes: study.holes,
          fluid: study.fluid,
          metrics: solved.metrics,
          addedAtMs: Date.now(),
        },
      ]);
      setActiveTab('comparator');
      showToast(`"${study.title}" enviado ao Comparador.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Não foi possível calcular a comparação.');
    }
  };

  const handleRenameStudy = async (studyId: string, title: string, notes: string) => {
    if (!user) return;
    await updateStudyMetadata(studyId, title, notes);
    await refreshCloudStudies(user.uid);
    showToast('Estudo atualizado.');
  };

  const handleDeleteStudy = async (studyId: string) => {
    if (!user) return;
    await deleteUserStudy(studyId);
    await refreshCloudStudies(user.uid);
    showToast('Estudo removido da biblioteca.');
  };

  const handleDownloadCanvasPng = () => {
    const dataUrl = viewportRef.current?.exportPngDataUrl();
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    const safe = studyTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40) || 'secao';
    a.download = `poiseuille_${safe}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#07090E] dark:text-slate-100 transition-colors">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="no-print sticky top-0 z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B0E17]/95 backdrop-blur-xs">
        <div className="max-w-[1440px] h-full mx-auto px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => handleNavigate('simulator')}
            className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            Poiseuille Studio
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav className="flex items-center gap-5 sm:gap-7 text-sm font-medium overflow-x-auto">
            {(
              [
                { id: 'simulator', label: 'Simulador' },
                { id: 'comparator', label: `Comparador${comparisonItems.length > 0 ? ` (${comparisonItems.length})` : ''}` },
                { id: 'library', label: 'Biblioteca' },
                { id: 'report', label: 'Relatório' },
              ] as const
            ).map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.id === 'report' && !solverResult}
                  onClick={() => handleNavigate(item.id)}
                  className={`disabled:opacity-50 relative py-4 text-xs sm:text-sm transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-blue-700 dark:text-cyan-400 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-700 dark:bg-cyan-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              disabled={!solverResult}
              onClick={() => setSaveModalOpen(true)}
              className="disabled:opacity-50 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-700 dark:bg-cyan-600 text-white hover:bg-blue-800 dark:hover:bg-cyan-500 transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              Salvar Estudo
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container (1440px baseline) */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
        {activeTab === 'simulator' && (
          <div className="flex flex-col lg:flex-row items-start gap-5">
            {/* Left Parameter & Geometry Column */}
            <GeometryControlPanel
              inputMode={inputMode}
              onInputModeChange={handleInputModeChange}
              parametricShape={parametricShape}
              onParametricShapeChange={handleSelectParametricShape}
              params={params}
              onParamsChange={setParams}
              fluid={fluid}
              onFluidChange={setFluid}
              cadTool={cadTool}
              onCadToolChange={setCadTool}
              cadSnap={cadSnap}
              onCadSnapChange={setCadSnap}
              holeCount={activeGeometry.holes.length}
              vertexCount={activeGeometry.outerLoop.length}
              onSmoothCad={handleSmoothCad}
              onAddQuickHole={handleAddQuickHole}
              onClearHoles={handleClearHoles}
              onResetCad={handleResetCad}
              svgInputText={svgInputText}
              onSvgInputTextChange={setSvgInputText}
              svgTargetWidthMm={svgTargetWidthMm}
              onSvgTargetWidthChange={setSvgTargetWidthMm}
              svgError={svgError}
              onApplySvg={handleApplySvg}
            />

            {/* Right / Main Viewport & Calibrated Metrics Stage */}
            <div className="flex-1 min-w-0 w-full space-y-4">
              {solveError && (
                <div role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-100">
                  {solveError}
                </div>
              )}
              {/* Workspace Instrument Toolbar (includes live Light CAD / Dark CFD Theme Switcher) */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] px-3.5 py-2.5">
                {/* Visualization Mode Segmented Control */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                    {(
                      [
                        { id: 'velocity2d', label: 'Mapa 2D' },
                        { id: 'profile25d', label: 'Perfil 2.5D' },
                        { id: 'wallShear', label: 'Tensão Parede' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setVizMode(m.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          vizMode === m.id
                            ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-cyan-400 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {/* Overlay Toggles */}
                  {vizMode !== 'profile25d' && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowIsolines((v) => !v)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                          showIsolines
                            ? 'border-blue-600/40 dark:border-cyan-500/40 bg-blue-50/70 dark:bg-cyan-500/10 text-blue-700 dark:text-cyan-300'
                            : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <Waves className="w-3.5 h-3.5" />
                        Isolinhas
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowMesh((v) => !v)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                          showMesh
                            ? 'border-blue-600/40 dark:border-cyan-500/40 bg-blue-50/70 dark:bg-cyan-500/10 text-blue-700 dark:text-cyan-300'
                            : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <Grid3x3 className="w-3.5 h-3.5" />
                        Malha
                      </button>
                    </div>
                  )}

                  {/* Color scale selector */}
                  <select
                    aria-label="Escala de cores"
                    value={colorMap}
                    onChange={(e) => setColorMap(e.target.value as ColorMapId)}
                    className="px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
                  >
                    <option value="viridis">Escala Viridis</option>
                    <option value="cyanAmber">Escala Ciano-Âmbar</option>
                    <option value="thermal">Escala Térmica</option>
                  </select>
                </div>

                {/* Right side of toolbar: Quick Fluid + Precision + Compare + PNG + Theme Toggle */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <Droplets className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400 shrink-0" />
                    <select
                      aria-label="Fluido de trabalho rápido"
                      value={
                        FLUID_PRESETS.find(
                          (p) =>
                            p.name === fluid.name &&
                            Math.abs(p.viscosityPaS - fluid.viscosityPaS) < 1e-7 &&
                            Math.abs(p.densityKgM3 - fluid.densityKgM3) < 0.5
                        )?.id ?? 'custom'
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'custom') {
                          const isPresetName = FLUID_PRESETS.some((p) => p.name === fluid.name);
                          setFluid({
                            ...fluid,
                            name: isPresetName ? 'Fluido Personalizado' : fluid.name,
                          });
                          window.setTimeout(() => {
                            const input = document.getElementById('custom-fluid-name');
                            input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            input?.focus();
                          }, 50);
                          return;
                        }
                        const found = FLUID_PRESETS.find((p) => p.id === val);
                        if (found) {
                          setFluid({
                            ...fluid,
                            name: found.name,
                            viscosityPaS: found.viscosityPaS,
                            densityKgM3: found.densityKgM3,
                          });
                        }
                      }}
                      className="text-xs font-medium bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none max-w-[148px]"
                    >
                      {FLUID_PRESETS.map((p) => (
                        <option key={p.id} value={p.id} className="bg-white dark:bg-slate-900">
                          {p.name}
                        </option>
                      ))}
                      <option value="custom" className="bg-white dark:bg-slate-900">
                        Outro (Personalizado)
                      </option>
                    </select>
                  </div>

                  <select
                    aria-label="Precisão de cálculo"
                    value={fluid.meshResolution}
                    onChange={(e) =>
                      setFluid({ ...fluid, meshResolution: Number(e.target.value) })
                    }
                    className="px-2 py-1 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
                  >
                    <option value={256}>Rápida (256)</option>
                    <option value={512}>Precisa (512)</option>
                    <option value={1024}>Alta (1024)</option>
                    <option value={2048}>Ultra (2048)</option>
                  </select>

                  <button
                    type="button"
                    disabled={!solverResult}
                    onClick={handleAddCurrentToComparator}
                    className="disabled:opacity-50 inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <GitCompare className="w-3.5 h-3.5" />
                    Comparar
                  </button>

                  <button
                    type="button"
                    disabled={!solverResult}
                    onClick={handleDownloadCanvasPng}
                    title="Baixar imagem PNG da simulação"
                    className="disabled:opacity-50 p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <ImageDown className="w-3.5 h-3.5" />
                  </button>

                  {/* Live Theme Switcher (Papel Técnico Claro vs Estação CFD Escura) */}
                  <button
                    type="button"
                    onClick={() => setIsDark((d) => !d)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-600 dark:hover:border-cyan-500 transition-colors whitespace-nowrap"
                  >
                    {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-blue-700" />}
                    {isDark ? 'Claro CAD' : 'Escuro CFD'}
                  </button>
                </div>
              </div>

              {/* Non-blocking Web Worker Progress Strip for heavy 1024/2048 solves */}
              {solvingState.active && (
                <div className="rounded-lg border border-blue-200 dark:border-cyan-900/70 bg-blue-50/70 dark:bg-cyan-950/30 px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
                  <span className="font-medium text-blue-800 dark:text-cyan-300">
                    {solvingState.stage || 'Resolvendo campo de velocidades...'}
                  </span>
                  <div className="w-36 h-1.5 rounded-full bg-blue-200/70 dark:bg-slate-800 overflow-hidden shrink-0">
                    <div
                      style={{ width: `${Math.max(10, solvingState.pct)}%` }}
                      className="h-full bg-blue-700 dark:bg-cyan-400 transition-all duration-150"
                    />
                  </div>
                </div>
              )}

              {/* Focal Canvas Viewport */}
              <FlowViewportCanvas
                ref={viewportRef}
                outerLoop={activeGeometry.outerLoop}
                holes={activeGeometry.holes}
                solverResult={solverResult}
                vizMode={vizMode}
                colorMap={colorMap}
                showIsolines={showIsolines}
                showMesh={showMesh}
                isDark={isDark}
                inputMode={inputMode}
                cadTool={cadTool}
                cadSnap={cadSnap}
                onGeometryEdit={(nextOuter, nextHoles) => {
                  setCustomOuterLoop(nextOuter);
                  setCustomHoles(nextHoles);
                }}
              />

              {/* Calibrated Metrics Dashboard */}
              {solverResult && <MetricsDashboard metrics={solverResult.metrics} fluid={fluid} />}
            </div>
          </div>
        )}

        {activeTab === 'comparator' && (
          <ComparatorView
            items={comparisonItems}
            onAddCurrent={solverResult ? handleAddCurrentToComparator : undefined}
            onSeedBenchmarks={handleSeedBenchmarks}
            onRemoveItem={(id) => setComparisonItems((prev) => prev.filter((i) => i.id !== id))}
            onClearAll={() => setComparisonItems([])}
          />
        )}

        {activeTab === 'library' && (
          <LibraryView
            user={user}
            authReady={authReady}
            studies={savedStudies}
            loading={studiesLoading}
            errorMsg={cloudError}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onLoadStudy={handleLoadStudy}
            onCompareStudy={handleCompareStudy}
            onRenameStudy={handleRenameStudy}
            onDeleteStudy={handleDeleteStudy}
          />
        )}

        {activeTab === 'report' && solverResult && (
          <div aria-hidden="true" className="no-print fixed -left-[2000px] top-0 w-[760px] pointer-events-none">
            <FlowViewportCanvas
              ref={reportCanvasRef}
              outerLoop={activeGeometry.outerLoop}
              holes={activeGeometry.holes}
              solverResult={solverResult}
              vizMode="velocity2d"
              colorMap={colorMap}
              showIsolines={showIsolines}
              showMesh={false}
              isDark={false}
              inputMode="parametric"
              cadTool="edit"
              cadSnap={false}
              onGeometryEdit={() => {}}
            />
          </div>
        )}

        {activeTab === 'report' && solverResult && (
          <TechnicalReportView
            studyTitle={studyTitle}
            onStudyTitleChange={setStudyTitle}
            studyNotes={studyNotes}
            onStudyNotesChange={setStudyNotes}
            shapeType={activeGeometry.shapeType}
            outerLoop={activeGeometry.outerLoop}
            holes={activeGeometry.holes}
            fluid={fluid}
            metrics={solverResult.metrics}
            comparisonItems={comparisonItems}
            snapshotDataUrl={reportSnapshotUrl}
          />
        )}
      </main>

      {/* Quiet Footer (No ornamental telemetry) */}
      <footer className="no-print border-t border-slate-200/80 dark:border-slate-800/80 mt-8 py-4">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>
            <strong className="font-semibold text-slate-700 dark:text-slate-200">
              Poiseuille Studio
            </strong>{' '}
            · Engenharia de Escoamento em Dutos
          </span>
        </div>
      </footer>

      {/* Save Study Modal */}
      {saveModalOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2
                id="save-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Salvar Estudo na Nuvem
              </h2>
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!user ? (
              <div className="space-y-4 py-2">
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Conecte sua conta Google para salvar este estudo de seção transversal (Po ={' '}
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {solverResult ? formatNumber(solverResult.metrics.poDarcy, 3) : '—'}
                  </span>
                  ) na sua biblioteca em nuvem.
                </p>
                {cloudError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{cloudError}</p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSaveModalOpen(false)}
                    className="px-3.5 py-2 text-xs text-slate-600 dark:text-slate-300"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignIn()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 dark:bg-cyan-600 text-white hover:bg-blue-800 dark:hover:bg-cyan-500"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    Entrar com Google
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleConfirmSaveStudy(e)} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Título do Estudo
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={studyTitle}
                    onChange={(e) => setStudyTitle(e.target.value)}
                    placeholder="Ex.: Duto Retangular 24×16 mm"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-600 dark:focus:ring-cyan-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Notas Técnicas (opcional)
                  </label>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={studyNotes}
                    onChange={(e) => setStudyNotes(e.target.value)}
                    placeholder="Observações de projeto, fluido ou referência de patente..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-600 dark:focus:ring-cyan-500"
                  />
                </div>

                {solverResult && (
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs font-mono tabular-nums flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <span>Po = {formatNumber(solverResult.metrics.poDarcy, 4)}</span>
                    <span>Dh = {formatNumber(solverResult.metrics.dhMm, 3)} mm</span>
                    <span>η_SV = {formatNumber(solverResult.metrics.saintVenantEff, 2)}%</span>
                  </div>
                )}

                {cloudError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{cloudError}</p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSaveModalOpen(false)}
                    className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingCloud || !solverResult}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 dark:bg-cyan-600 text-white hover:bg-blue-800 dark:hover:bg-cyan-500 disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingCloud ? 'Salvando...' : 'Salvar na Nuvem'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Subtle Toast Confirmation */}
      {toastMsg && (
        <div className="no-print fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium shadow-lg">
          <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
