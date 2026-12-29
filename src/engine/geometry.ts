import { ANNULUS_OUTER_N, annulusInnerN, annulusPo } from './annulusExact';
import type {
  FluidConfig,
  HoleLoop,
  ParametricParams,
  ParametricShapeType,
  Point2D,
} from '../types/duct';

export interface FluidPreset {
  id: string;
  name: string;
  viscosityPaS: number;
  densityKgM3: number;
  note: string;
}

export const FLUID_PRESETS: FluidPreset[] = [
  {
    id: 'water_20',
    name: 'Água (20 °C)',
    viscosityPaS: 0.001002,
    densityKgM3: 998.2,
    note: 'Fluido de referência hidráulica padrão',
  },
  {
    id: 'air_20',
    name: 'Ar Seco (20 °C, 1 atm)',
    viscosityPaS: 0.00001825,
    densityKgM3: 1.204,
    note: 'Dutos HVAC e ventilação industrial',
  },
  {
    id: 'oil_vg46',
    name: 'Óleo Hidráulico ISO VG 46 (40 °C)',
    viscosityPaS: 0.0405,
    densityKgM3: 875.0,
    note: 'Sistemas óleo-hidráulicos laminares',
  },
  {
    id: 'glycerin_20',
    name: 'Glicerina Pura (20 °C)',
    viscosityPaS: 1.412,
    densityKgM3: 1261.0,
    note: 'Alta viscosidade (escoamento de Stokes)',
  },
  {
    id: 'glycol_50',
    name: 'Etilenoglicol 50% (20 °C)',
    viscosityPaS: 0.0041,
    densityKgM3: 1072.0,
    note: 'Trocadores de calor e refrigeração',
  },
  {
    id: 'blood_37',
    name: 'Fluido Biomédico / Sangue (37 °C)',
    viscosityPaS: 0.0035,
    densityKgM3: 1060.0,
    note: 'Microfluídica e bioengenharia',
  },
];

export interface ParametricShapeMeta {
  id: ParametricShapeType;
  label: string;
  shortLabel: string;
  description: string;
}

export const PARAMETRIC_SHAPES: ParametricShapeMeta[] = [
  {
    id: 'circle',
    label: 'Circular',
    shortLabel: 'Circular',
    description: 'Referência clássica de Hagen-Poiseuille (Po = 64,00)',
  },
  {
    id: 'rectangle',
    label: 'Retangular / Quadrada',
    shortLabel: 'Retangular',
    description: 'Dutos planos e quadrados com raio de concordância opcional',
  },
  {
    id: 'ellipse',
    label: 'Elíptica',
    shortLabel: 'Elíptica',
    description: 'Seção ovalizada com solução analítica exata',
  },
  {
    id: 'triangle',
    label: 'Triangular',
    shortLabel: 'Triangular',
    description: 'Triângulo equilátero ou isósceles (Po = 53,33 equilátero)',
  },
  {
    id: 'trapezoid',
    label: 'Trapezoidal',
    shortLabel: 'Trapezoidal',
    description: 'Canais usinados e microcanais em silício/polímero',
  },
  {
    id: 'polygon',
    label: 'Polígono Regular',
    shortLabel: 'Polígono N',
    description: 'Pentágono, hexágono (Po = 60,22), octógono e N lados',
  },
  {
    id: 'annulus',
    label: 'Anular (Concêntrico / Excêntrico)',
    shortLabel: 'Anular',
    description: 'Tubo duplo com núcleo interno deslocável',
  },
  {
    id: 'semicircle',
    label: 'Semicircular / Duto em D',
    shortLabel: 'Duto em D',
    description: 'Seção circular truncada por plano secante',
  },
  {
    id: 'stadium',
    label: 'Oblongo / Estádio',
    shortLabel: 'Oblongo',
    description: 'Duto industrial de perfil plano com extremidades semicirculares',
  },
  {
    id: 'star',
    label: 'Aletado / Estrelado',
    shortLabel: 'Aletado',
    description: 'Seção com ranhuras internas para troca térmica intensificada',
  },
];

export const DEFAULT_PARAMETRIC_PARAMS: ParametricParams = {
  diameterMm: 20,
  widthMm: 24,
  heightMm: 16,
  cornerRadiusMm: 0,
  innerDiameterMm: 10,
  eccentricityMm: 0,
  sides: 6,
  topWidthMm: 12,
  finCount: 6,
  finDepthRatio: 0.28,
  cutRatio: 0,
};

export const DEFAULT_FLUID_CONFIG: FluidConfig = {
  name: 'Água (20 °C)',
  viscosityPaS: 0.001002,
  densityKgM3: 998.2,
  lengthM: 2.0,
  flowInputMode: 'flowRate',
  flowRateLMin: 0.6,
  meanVelocityMS: 0.0318,
  meshResolution: 256,
};

export function polygonSignedArea(pts: Point2D[]): number {
  const n = pts.length;
  if (n < 3) return 0;
  // Form the cross products in local coordinates. At a large translation
  // the two global products can cancel out the area of a narrow rectangle.
  const { cx, cy } = getBoundingBox(pts);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    sum += (a.x - cx) * (b.y - cy) - (b.x - cx) * (a.y - cy);
  }
  return 0.5 * sum;
}

export function polygonArea(pts: Point2D[]): number {
  return Math.abs(polygonSignedArea(pts));
}

export function polygonPerimeter(pts: Point2D[]): number {
  const n = pts.length;
  if (n < 2) return 0;
  let p = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    p += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return p;
}

export function ensureCCW(pts: Point2D[]): Point2D[] {
  return polygonSignedArea(pts) < 0 ? [...pts].reverse() : [...pts];
}

export function ensureCW(pts: Point2D[]): Point2D[] {
  return polygonSignedArea(pts) > 0 ? [...pts].reverse() : [...pts];
}

export function getBoundingBox(outerLoop: Point2D[], holes: HoleLoop[] = []) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const visit = (pts: Point2D[]) => {
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  };

  visit(outerLoop);
  for (const h of holes) visit(h.points);

  if (!Number.isFinite(minX)) {
    return { minX: -10, maxX: 10, minY: -10, maxY: 10, width: 20, height: 20, cx: 0, cy: 0 };
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: Math.max(1e-6, maxX - minX),
    height: Math.max(1e-6, maxY - minY),
    cx: 0.5 * (minX + maxX),
    cy: 0.5 * (minY + maxY),
  };
}

export function pointInPolygon(x: number, y: number, poly: Point2D[]): boolean {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;

    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-18) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInDomain(x: number, y: number, outerLoop: Point2D[], holes: HoleLoop[]): boolean {
  if (!pointInPolygon(x, y, outerLoop)) return false;
  for (const hole of holes) {
    if (hole.points.length >= 3 && pointInPolygon(x, y, hole.points)) {
      return false;
    }
  }
  return true;
}

export function computeDomainGeometry(outerLoop: Point2D[], holes: HoleLoop[]) {
  const outerArea = polygonArea(outerLoop);
  let holeArea = 0;
  let perimeter = polygonPerimeter(outerLoop);

  for (const h of holes) {
    if (h.points.length >= 3) {
      holeArea += polygonArea(h.points);
      perimeter += polygonPerimeter(h.points);
    }
  }

  const areaMm2 = Math.max(0, outerArea - holeArea);
  const dhMm = perimeter > 1e-9 ? (4 * areaMm2) / perimeter : 0;
  return { areaMm2, perimeterMm: perimeter, dhMm };
}


/** Validate simple, mutually disjoint rings before subtracting hole areas. */
export function validateDomain(outer: Point2D[], holes: HoleLoop[]) {
  const rings = [outer, ...holes.map(h => h.points)];
  const cross = (a: Point2D, b: Point2D, c: Point2D) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const edges = rings.flatMap((ring, id) => {
    if (ring.length < 3 || !ring.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)) ||
        !(polygonArea(ring) > 0)) throw new Error('Contorno degenerado ou coordenadas inválidas.');
    return ring.map((a, i) => {
      const b = ring[(i+1) % ring.length], c = ring[(i+2) % ring.length];
      if (Math.hypot(a.x-b.x, a.y-b.y) <= 1e-12 ||
          (cross(a,b,c) === 0 && (a.x-b.x)*(c.x-b.x)+(a.y-b.y)*(c.y-b.y) > 0))
        throw new Error('Aresta nula ou sobreposta. Remova vértices repetidos.');
      return {a, b, i, id, x0: Math.min(a.x,b.x), x1: Math.max(a.x,b.x),
        y0: Math.min(a.y,b.y), y1: Math.max(a.y,b.y)};
    });
  }).sort((u,v) => u.x0 - v.x0);
  for (let i = 0; i < edges.length; i++) {
    const u = edges[i];
    for (let j = i + 1; j < edges.length && edges[j].x0 <= u.x1; j++) {
      const v = edges[j], gap = Math.abs(v.i-u.i);
      if (u.id === v.id && (gap === 1 || gap === rings[u.id].length - 1)) continue;
      if (v.y0 > u.y1 || v.y1 < u.y0) continue;
      if (cross(u.a,u.b,v.a) * cross(u.a,u.b,v.b) <= 0 &&
          cross(v.a,v.b,u.a) * cross(v.a,v.b,u.b) <= 0)
        throw new Error('Há cruzamento ou contato entre bordas. Revise os contornos e furos.');
    }
  }
  for (const hole of holes) {
    const {x,y} = hole.points[0];
    if (!pointInPolygon(x,y,outer) ||
        holes.some(h => h !== hole && pointInPolygon(x,y,h.points)))
      throw new Error('Os furos devem ser internos e sem sobreposição ou aninhamento.');
  }
}

export function generateParametricGeometry(
  shape: ParametricShapeType,
  params: ParametricParams
): { outerLoop: Point2D[]; holes: HoleLoop[] } {
  const pts: Point2D[] = [];
  const holes: HoleLoop[] = [];

  switch (shape) {
    case 'circle': {
      const r = Math.max(0.5, params.diameterMm / 2);
      const n = 2048;
      for (let i = 0; i < n; i++) {
        const theta = (2 * Math.PI * i) / n;
        pts.push({ x: r * Math.cos(theta), y: r * Math.sin(theta) });
      }
      break;
    }

    case 'rectangle': {
      const w = params.widthMm;
      const h = params.heightMm;
      if (!(w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h))) break;
      const maxR = Math.min(w, h) * 0.48;
      const cr = Math.min(maxR, Math.max(0, params.cornerRadiusMm));
      if (cr < 0.05) {
        pts.push(
          { x: -w / 2, y: -h / 2 },
          { x: w / 2, y: -h / 2 },
          { x: w / 2, y: h / 2 },
          { x: -w / 2, y: h / 2 }
        );
      } else {
        const segs = 48;
        const corners = [
          { cx: w / 2 - cr, cy: -h / 2 + cr, a0: -Math.PI / 2, a1: 0 },
          { cx: w / 2 - cr, cy: h / 2 - cr, a0: 0, a1: Math.PI / 2 },
          { cx: -w / 2 + cr, cy: h / 2 - cr, a0: Math.PI / 2, a1: Math.PI },
          { cx: -w / 2 + cr, cy: -h / 2 + cr, a0: Math.PI, a1: 1.5 * Math.PI },
        ];
        for (const c of corners) {
          for (let i = 0; i <= segs; i++) {
            const a = c.a0 + ((c.a1 - c.a0) * i) / segs;
            pts.push({ x: c.cx + cr * Math.cos(a), y: c.cy + cr * Math.sin(a) });
          }
        }
      }
      break;
    }

    case 'ellipse': {
      const a = Math.max(0.5, params.widthMm / 2);
      const b = Math.max(0.5, params.heightMm / 2);
      const n = 2048;
      for (let i = 0; i < n; i++) {
        const theta = (2 * Math.PI * i) / n;
        pts.push({ x: a * Math.cos(theta), y: b * Math.sin(theta) });
      }
      break;
    }

    case 'triangle': {
      const base = Math.max(1, params.widthMm);
      const height = Math.max(1, params.heightMm);
      const cy = height / 3;
      pts.push(
        { x: -base / 2, y: -cy },
        { x: base / 2, y: -cy },
        { x: 0, y: height - cy }
      );
      break;
    }

    case 'trapezoid': {
      const bBot = Math.max(1, params.widthMm);
      const bTop = Math.max(0.5, params.topWidthMm);
      const h = Math.max(1, params.heightMm);
      pts.push(
        { x: -bBot / 2, y: -h / 2 },
        { x: bBot / 2, y: -h / 2 },
        { x: bTop / 2, y: h / 2 },
        { x: -bTop / 2, y: h / 2 }
      );
      break;
    }

    case 'polygon': {
      const r = Math.max(0.5, params.diameterMm / 2);
      const sides = Math.min(16, Math.max(3, Math.round(params.sides)));
      const offset = sides % 2 === 0 ? Math.PI / sides : Math.PI / 2;
      for (let i = 0; i < sides; i++) {
        const theta = offset + (2 * Math.PI * i) / sides;
        pts.push({ x: r * Math.cos(theta), y: r * Math.sin(theta) });
      }
      break;
    }

    case 'annulus': {
      const ro = params.diameterMm / 2;
      const ri = params.innerDiameterMm / 2;
      if (!(Number.isFinite(ro) && ri > 0 && ri < ro &&
          Number.isFinite(params.eccentricityMm) && params.eccentricityMm >= 0)) break;
      const ecc = Math.min((ro - ri) * 0.99999, params.eccentricityMm);
      const n = ANNULUS_OUTER_N;
      for (let i = 0; i < n; i++) {
        const theta = (2 * Math.PI * i) / n;
        pts.push({ x: ro * Math.cos(theta), y: ro * Math.sin(theta) });
      }
      const holePts: Point2D[] = [];
      const nh = annulusInnerN(ro, ri, ecc);
      for (let i = 0; i < nh; i++) {
        const theta = (2 * Math.PI * i) / nh;
        holePts.push({ x: ecc + ri * Math.cos(theta), y: ri * Math.sin(theta) });
      }
      const core: HoleLoop = { id: 'core_annulus', points: ensureCW(holePts) };
      if (params.eccentricityMm === 0) core.concentric = { outerRadius: ro, innerRadius: ri };
      holes.push(core);
      break;
    }

    case 'semicircle': {
      const r = Math.max(1, params.diameterMm / 2);
      const yCut = Math.min(r * 0.65, Math.max(-r * 0.65, params.cutRatio * r));
      const alpha = Math.asin(yCut / r);
      const startAngle = alpha;
      const endAngle = Math.PI - alpha;
      const n = 768;
      for (let i = 0; i <= n; i++) {
        const theta = startAngle + ((endAngle - startAngle) * i) / n;
        pts.push({ x: r * Math.cos(theta), y: r * Math.sin(theta) - yCut * 0.5 });
      }
      break;
    }

    case 'stadium': {
      const w = Math.max(2, params.widthMm);
      const h = Math.max(1, params.heightMm);
      const r = Math.min(w, h) / 2;
      if (w === h) return generateParametricGeometry('circle', { ...params, diameterMm: w });
      const straight = Math.abs(w - h);
      const horizontal = w >= h;
      const segs = 192;
      if (horizontal) {
        const dx = straight / 2;
        for (let i = 0; i <= segs; i++) {
          const a = -Math.PI / 2 + (Math.PI * i) / segs;
          pts.push({ x: dx + r * Math.cos(a), y: r * Math.sin(a) });
        }
        for (let i = 0; i <= segs; i++) {
          const a = Math.PI / 2 + (Math.PI * i) / segs;
          pts.push({ x: -dx + r * Math.cos(a), y: r * Math.sin(a) });
        }
      } else {
        const dy = straight / 2;
        for (let i = 0; i <= segs; i++) {
          const a = (Math.PI * i) / segs;
          pts.push({ x: r * Math.cos(a), y: dy + r * Math.sin(a) });
        }
        for (let i = 0; i <= segs; i++) {
          const a = Math.PI + (Math.PI * i) / segs;
          pts.push({ x: r * Math.cos(a), y: -dy + r * Math.sin(a) });
        }
      }
      break;
    }

    case 'star': {
      const ro = Math.max(2, params.diameterMm / 2);
      const lobes = Math.min(12, Math.max(3, Math.round(params.finCount)));
      const depth = Math.min(0.55, Math.max(0.08, params.finDepthRatio));
      const n = lobes * 96;
      for (let i = 0; i < n; i++) {
        const theta = (2 * Math.PI * i) / n;
        const wave = 0.5 * (1 + Math.cos(lobes * theta));
        const r = ro * (1 - depth * (1 - wave));
        pts.push({ x: r * Math.cos(theta), y: r * Math.sin(theta) });
      }
      break;
    }
  }

  return { outerLoop: ensureCCW(pts), holes };
}

/**
 * Analytical or tabulated Poiseuille Number (Darcy convention: f_D * Re)
 * for standard geometries, used to verify solver accuracy.
 */
export function getAnalyticalPoiseuilleRef(
  shape: ParametricShapeType,
  params: ParametricParams
): number | undefined {
  switch (shape) {
    case 'circle':
      return 64.0;

    case 'rectangle': {
      if (params.cornerRadiusMm >= 0.05) return undefined;
      const a = Math.min(params.widthMm, params.heightMm);
      const b = Math.max(params.widthMm, params.heightMm);
      if (!(a > 0 && Number.isFinite(b))) return undefined;
      const alpha = a / b;
      let sum = 0;
      for (let n = 1; n <= 25; n += 2) {
        sum += Math.tanh((n * Math.PI) / (2 * alpha)) / Math.pow(n, 5);
      }
      const denom = Math.pow(1 + alpha, 2) * (1 - (192 * alpha * sum) / Math.pow(Math.PI, 5));
      // Wait: Shah & London exact series uses (192 / (pi^5)) * alpha * sum(tanh(n*pi/(2*alpha))/n^5) for alpha <= 1!
      // Verify at alpha = 1: denom = 4 * (1 - 0.627426 * 0.9195) = 4 * 0.4231 = 1.6924; 96/1.6924 = 56.72?
      // Wait: check tanh(n*pi/(2*alpha)) vs tanh(n*pi*alpha/2):
      // For alpha = a/b <= 1, Shah & London eq (329):
      // f_F * Re = 24 / [ (1 + alpha)^2 * (1 - (192*alpha/pi^5) * sum_{n=1,3,..} tanh(n*pi/(2*alpha))/n^5) ]
      // Let's check alpha -> 0: 192*alpha/pi^5 -> 0, so denom -> 1, f_F*Re -> 24, f_D*Re -> 96!
      // At alpha = 1: sum = tanh(pi/2) + tanh(3pi/2)/243 + ... = 0.9171523 + 0.0041145 + 0.00032 = 0.921587
      // 192 / pi^5 = 192 / 306.01968 = 0.6274106
      // 0.6274106 * 0.921587 = 0.578214 -> 1 - 0.578214 = 0.421786
      // 96 / (4 * 0.421786) = 96 / 1.68714 = 56.901 (exact textbook: 56.91!)
      return 96 / denom;
    }

    case 'ellipse': {
      const a = Math.max(0.5, params.widthMm / 2);
      const b = Math.max(0.5, params.heightMm / 2);
      const area = Math.PI * a * b;
      // High-precision Ramanujan II approximation for ellipse perimeter
      const h = Math.pow(a - b, 2) / Math.pow(a + b, 2);
      const perim = Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
      const dh = (4 * area) / perim;
      return (8 * dh * dh * (a * a + b * b)) / (a * a * b * b);
    }

    case 'triangle': {
      const ratio = params.heightMm / params.widthMm;
      if (Math.abs(ratio - Math.sqrt(3) / 2) < 1e-12) {
        return 160 / 3; // 53.333... exact equilateral triangle
      }
      return undefined;
    }

    case 'polygon': {
      const n = Math.round(params.sides);
      const table: Record<number, number> = {
        3: 160 / 3,
        4: 56.90830753912458,
        5: 58.94951,
        6: 60.218543,
        8: 61.650772,
      };
      return table[n];
    }

    case 'annulus': {
      if (params.eccentricityMm !== 0) return undefined;
      return annulusPo(params.diameterMm / 2, params.innerDiameterMm / 2);
    }

    case 'semicircle': {
      if (params.cutRatio === 0) {
        const dh = 2 * Math.PI / (Math.PI + 2);
        return 2 * dh * dh / (1 / 4 - 2 / Math.PI ** 2);
      }
      return undefined;
    }

    default:
      return undefined;
  }
}

/**
 * Ramer-Douglas-Peucker simplification for freehand sketching.
 */
export function simplifyPolygonRDP(points: Point2D[], epsilon: number): Point2D[] {
  if (points.length <= 4) return points;

  const perpDist = (p: Point2D, a: Point2D, b: Point2D) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  };

  const rdp = (pts: Point2D[]): Point2D[] => {
    let maxDist = 0;
    let index = 0;
    const end = pts.length - 1;
    for (let i = 1; i < end; i++) {
      const d = perpDist(pts[i], pts[0], pts[end]);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (maxDist > epsilon) {
      const left = rdp(pts.slice(0, index + 1));
      const right = rdp(pts.slice(index));
      return [...left.slice(0, -1), ...right];
    }
    return [pts[0], pts[end]];
  };

  const simplified = rdp(points);
  return simplified.length >= 3 ? simplified : points.slice(0, 3);
}

/**
 * Closed Chaikin corner-cutting smoothing for organic / chamfered ducts.
 */
export function smoothClosedPolygon(points: Point2D[], passes = 1): Point2D[] {
  let current = [...points];
  for (let pass = 0; pass < passes; pass++) {
    if (current.length < 3 || current.length > 180) break;
    const next: Point2D[] = [];
    const n = current.length;
    for (let i = 0; i < n; i++) {
      const a = current[i];
      const b = current[(i + 1) % n];
      next.push(
        { x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y },
        { x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y }
      );
    }
    current = next;
  }
  return current;
}
