export interface Point2D {
  x: number;
  y: number;
}

export interface HoleLoop {
  id: string;
  points: Point2D[];
  concentric?: { outerRadius: number; innerRadius: number };
}

export type InputMode = 'parametric' | 'freehand' | 'svg';

export type ParametricShapeType =
  | 'circle'
  | 'rectangle'
  | 'ellipse'
  | 'triangle'
  | 'trapezoid'
  | 'polygon'
  | 'annulus'
  | 'semicircle'
  | 'star'
  | 'stadium';

export type ShapeType = ParametricShapeType | 'custom' | 'svg';

export interface ParametricParams {
  diameterMm: number;
  widthMm: number;
  heightMm: number;
  cornerRadiusMm: number;
  innerDiameterMm: number;
  eccentricityMm: number;
  sides: number;
  topWidthMm: number;
  finCount: number;
  finDepthRatio: number;
  cutRatio: number;
}

export interface FluidConfig {
  name: string;
  viscosityPaS: number; // Pa·s (kg/(m·s))
  densityKgM3: number; // kg/m³
  lengthM: number; // m
  flowInputMode: 'flowRate' | 'velocity';
  flowRateLMin: number; // L/min
  meanVelocityMS: number; // m/s
  meshResolution: number; // Nominal starting resolution, automatic mode may refine it
}

export interface RichardsonVerification {
  coarseRes: number;
  mediumRes: number;
  fineRes: number;
  poCoarse: number;
  poMedium: number;
  poFine: number;
  poExtrapolated?: number;
  observedOrderP?: number;
  gciFinePct?: number;
  uncertaintyAbs?: number;
  extrapolationApplied: boolean;
}

export interface SolverQuality {
  status: 'analytic' | 'estimated' | 'review';
  requestedN: number;
  effectiveN: number;
  hMm?: number;
  gapMm?: number;
  gapCells?: number;
  estimatedErrorPct?: number;
  lastChangePct?: number;
  warnings: string[];
  history: { n: number; po: number; rms: number }[];
}

export interface SolverMetrics {
  annulus?: { outerRadius: number; innerRadius: number };
  quality?: SolverQuality;
  areaMm2: number;
  perimeterMm: number;
  dhMm: number;
  poDarcy: number; // f_D * Re (64 for circle)
  poFanning: number; // f_F * Re (16 for circle)
  shapeFactorVsCircle: number; // Po_D / 64
  velocityRatio: number; // u_max / u_mean
  saintVenantEff: number; // % efficiency vs equal-area circle (<= 100%)
  intrinsicResistanceM4: number; // (dp/dz)/(mu * Q) in m^-4
  reynolds: number;
  regime: 'laminar' | 'transition' | 'turbulent';
  darcyFrictionFactor: number; // f_D = Po_D / Re
  meanVelocityMS: number;
  maxVelocityMS: number;
  flowRateLMin: number;
  dpPerMeterPa: number; // Pa/m
  totalDpPa: number; // Pa
  headLossM: number; // m.c.f.
  wallShearAvgPa: number; // Pa
  wallShearMaxPa: number; // Pa
  pumpingPowerW: number; // W
  analyticalRefPo?: number; // Theoretical reference if available
  analyticalErrorPct?: number;
  iterations: number;
  residual: number | null; // RMS of the discrete PDE, absent for the analytical series
  seriesTerms?: number;
  seriesRelativeTail?: number; // relative truncation bound of mean w and Po, not a GCI
  solveTimeMs: number;
  solverMethod?: string;
  activeGridNodes?: number;
  blockedGridEdges?: number;
  richardson?: RichardsonVerification;
}

export interface SolverFieldResult {
  samplingDomain?: { outerLoop: Point2D[]; holes: HoleLoop[] };
  nx: number;
  ny: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  dx: number; // mm
  dy: number; // mm
  insideMask: Uint8Array;
  wField: Float64Array; // Normalized velocity w(x,y) where nabla^2 w = -1 (mm^2)
  wMax: number;
  wMean: number;
  wallShearField: Float64Array; // |grad w| magnitude for visualization
  wallShearMaxGrad: number;
  metrics: SolverMetrics;
}

export interface StudyResultsSnapshot {
  areaMm2: number;
  perimeterMm: number;
  dhMm: number;
  poDarcy: number;
  poFanning: number;
  velocityRatio: number;
  saintVenantEff: number;
  reynolds: number;
  dpPerMeterPa: number;
  totalDpPa: number;
  headLossM: number;
  wallShearAvgPa: number;
  wallShearMaxPa: number;
  pumpingPowerW: number;
}

export interface SavedStudy {
  id: string;
  ownerId: string;
  title: string;
  notes: string;
  inputMode: InputMode;
  shapeType: ShapeType;
  outerLoop: Point2D[];
  holes: HoleLoop[];
  params: ParametricParams;
  fluid: FluidConfig;
  results: StudyResultsSnapshot;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ComparisonItem {
  id: string;
  label: string;
  shapeType: ShapeType;
  inputMode: InputMode;
  outerLoop: Point2D[];
  holes: HoleLoop[];
  fluid: FluidConfig;
  metrics: SolverMetrics;
  addedAtMs: number;
}

export type VisualizationMode = 'velocity2d' | 'profile25d' | 'wallShear';
export type ColorMapId = 'viridis' | 'cyanAmber' | 'thermal';
export type ActiveTab = 'simulator' | 'comparator' | 'library' | 'report';
