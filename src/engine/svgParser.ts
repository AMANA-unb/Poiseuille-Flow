import type { HoleLoop, Point2D } from '../types/duct';
import { ensureCCW, ensureCW, polygonArea, validateDomain } from './geometry';

export interface SvgPreset {
  id: string;
  label: string;
  description: string;
  widthMm: number;
  svg: string;
}

export const SVG_PRESETS: SvgPreset[] = [
  {
    id: 'l_duct',
    label: 'Duto em L Industrial',
    description: 'Seção não convexa com canto reentrante',
    widthMm: 30,
    svg: `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <path d="M 10 10 L 90 10 L 90 42 L 42 42 L 42 90 L 10 90 Z" />
</svg>`,
  },
  {
    id: 'teardrop',
    label: 'Perfil Gota / Aerodinâmico',
    description: 'Contorno curvo assimétrico via Bézier cúbica',
    widthMm: 28,
    svg: `<svg viewBox="0 0 120 100" xmlns="http://www.w3.org/2000/svg">
  <path d="M 108 50 C 86 24, 52 10, 32 18 C 12 26, 12 74, 32 82 C 52 90, 86 76, 108 50 Z" />
</svg>`,
  },
  {
    id: 'double_core',
    label: 'Trocador com 2 Núcleos',
    description: 'Seção multiplamente conexa (casco + dois tubos internos)',
    widthMm: 36,
    svg: `<svg viewBox="0 0 140 80" xmlns="http://www.w3.org/2000/svg">
  <rect x="8" y="8" width="124" height="64" rx="26" ry="26" />
  <circle cx="46" cy="40" r="14" />
  <circle cx="94" cy="40" r="14" />
</svg>`,
  },
];

function sampleCubicBezier(p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D, steps = 16): Point2D[] {
  const out: Point2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x =
      mt * mt * mt * p0.x +
      3 * mt * mt * t * p1.x +
      3 * mt * t * t * p2.x +
      t * t * t * p3.x;
    const y =
      mt * mt * mt * p0.y +
      3 * mt * mt * t * p1.y +
      3 * mt * t * t * p2.y +
      t * t * t * p3.y;
    out.push({ x, y });
  }
  return out;
}

function sampleQuadBezier(p0: Point2D, p1: Point2D, p2: Point2D, steps = 12): Point2D[] {
  const out: Point2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    out.push({
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
    });
  }
  return out;
}

function sampleSvgArc(
  p0: Point2D,
  rxIn: number,
  ryIn: number,
  xAxisRotDeg: number,
  largeArcFlag: number,
  sweepFlag: number,
  p1: Point2D
): Point2D[] {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-6 || ry < 1e-6 || (Math.abs(p0.x - p1.x) < 1e-9 && Math.abs(p0.y - p1.y) < 1e-9)) {
    return [p1];
  }

  const phi = (xAxisRotDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx2 = (p0.x - p1.x) / 2;
  const dy2 = (p0.y - p1.y) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }

  const num = Math.max(0, rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p);
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const sign = largeArcFlag === sweepFlag ? -1 : 1;
  const coef = sign * Math.sqrt(den > 1e-12 ? num / den : 0);

  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;

  const cx = cosPhi * cxp - sinPhi * cyp + (p0.x + p1.x) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (p0.y + p1.y) / 2;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const ang = Math.acos(Math.max(-1, Math.min(1, dot / Math.max(1e-12, len))));
    return ux * vy - uy * vx < 0 ? -ang : ang;
  };

  const theta1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dTheta = vecAngle(
    (x1p - cxp) / rx,
    (y1p - cyp) / ry,
    (-x1p - cxp) / rx,
    (-y1p - cyp) / ry
  );
  if (!sweepFlag && dTheta > 0) dTheta -= 2 * Math.PI;
  if (sweepFlag && dTheta < 0) dTheta += 2 * Math.PI;

  // Keep angular sampling independent of the PDE grid. A fixed 18 chords
  // per command caused a 0.127% area bias even for a quarter ellipse.
  const steps = Math.max(18, Math.round(288 * Math.abs(dTheta) / (Math.PI / 2)));

  const out: Point2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = theta1 + (dTheta * i) / steps;
    const cosT = Math.cos(t);
    const sinT = Math.sin(t);
    out.push({
      x: cx + cosPhi * rx * cosT - sinPhi * ry * sinT,
      y: cy + sinPhi * rx * cosT + cosPhi * ry * sinT,
    });
  }
  return out;
}

function parseSvgPathData(d: string): Point2D[][] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return [];

  const loops: Point2D[][] = [];
  let currentLoop: Point2D[] = [];
  let idx = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastCtrlX = 0;
  let lastCtrlY = 0;
  let lastCmd = '';

  const readNum = () => {
    const v = parseFloat(tokens[idx++]);
    return Number.isFinite(v) ? v : 0;
  };

  const isCommand = (t: string) => /^[a-zA-Z]$/.test(t);

  const flushLoop = () => {
    if (currentLoop.length >= 3) {
      loops.push(currentLoop);
    }
    currentLoop = [];
  };

  while (idx < tokens.length) {
    if (isCommand(tokens[idx])) {
      cmd = tokens[idx++];
    } else if (!cmd) {
      break;
    }

    switch (cmd) {
      case 'M':
      case 'm': {
        flushLoop();
        const x = readNum() + (cmd === 'm' ? cx : 0);
        const y = readNum() + (cmd === 'm' ? cy : 0);
        cx = x;
        cy = y;
        sx = x;
        sy = y;
        currentLoop.push({ x, y });
        lastCmd = cmd;
        cmd = cmd === 'M' ? 'L' : 'l';
        break;
      }
      case 'L':
      case 'l': {
        const x = readNum() + (cmd === 'l' ? cx : 0);
        const y = readNum() + (cmd === 'l' ? cy : 0);
        cx = x;
        cy = y;
        currentLoop.push({ x, y });
        lastCmd = cmd;
        break;
      }
      case 'H':
      case 'h': {
        const x = readNum() + (cmd === 'h' ? cx : 0);
        cx = x;
        currentLoop.push({ x: cx, y: cy });
        lastCmd = cmd;
        break;
      }
      case 'V':
      case 'v': {
        const y = readNum() + (cmd === 'v' ? cy : 0);
        cy = y;
        currentLoop.push({ x: cx, y: cy });
        lastCmd = cmd;
        break;
      }
      case 'C':
      case 'c': {
        const rel = cmd === 'c';
        const x1 = readNum() + (rel ? cx : 0);
        const y1 = readNum() + (rel ? cy : 0);
        const x2 = readNum() + (rel ? cx : 0);
        const y2 = readNum() + (rel ? cy : 0);
        const x = readNum() + (rel ? cx : 0);
        const y = readNum() + (rel ? cy : 0);
        currentLoop.push(...sampleCubicBezier({ x: cx, y: cy }, { x: x1, y: y1 }, { x: x2, y: y2 }, { x, y }));
        lastCtrlX = x2;
        lastCtrlY = y2;
        cx = x;
        cy = y;
        lastCmd = cmd;
        break;
      }
      case 'S':
      case 's': {
        const rel = cmd === 's';
        const x1 = /[CcSs]/.test(lastCmd) ? 2 * cx - lastCtrlX : cx;
        const y1 = /[CcSs]/.test(lastCmd) ? 2 * cy - lastCtrlY : cy;
        const x2 = readNum() + (rel ? cx : 0);
        const y2 = readNum() + (rel ? cy : 0);
        const x = readNum() + (rel ? cx : 0);
        const y = readNum() + (rel ? cy : 0);
        currentLoop.push(...sampleCubicBezier({ x: cx, y: cy }, { x: x1, y: y1 }, { x: x2, y: y2 }, { x, y }));
        lastCtrlX = x2;
        lastCtrlY = y2;
        cx = x;
        cy = y;
        lastCmd = cmd;
        break;
      }
      case 'Q':
      case 'q': {
        const rel = cmd === 'q';
        const x1 = readNum() + (rel ? cx : 0);
        const y1 = readNum() + (rel ? cy : 0);
        const x = readNum() + (rel ? cx : 0);
        const y = readNum() + (rel ? cy : 0);
        currentLoop.push(...sampleQuadBezier({ x: cx, y: cy }, { x: x1, y: y1 }, { x, y }));
        lastCtrlX = x1;
        lastCtrlY = y1;
        cx = x;
        cy = y;
        lastCmd = cmd;
        break;
      }
      case 'T':
      case 't': {
        const rel = cmd === 't';
        const x1 = /[QqTt]/.test(lastCmd) ? 2 * cx - lastCtrlX : cx;
        const y1 = /[QqTt]/.test(lastCmd) ? 2 * cy - lastCtrlY : cy;
        const x = readNum() + (rel ? cx : 0);
        const y = readNum() + (rel ? cy : 0);
        currentLoop.push(...sampleQuadBezier({ x: cx, y: cy }, { x: x1, y: y1 }, { x, y }));
        lastCtrlX = x1;
        lastCtrlY = y1;
        cx = x;
        cy = y;
        lastCmd = cmd;
        break;
      }
      case 'A':
      case 'a': {
        const rel = cmd === 'a';
        const rx = readNum();
        const ry = readNum();
        const rot = readNum();
        const large = readNum();
        const sweep = readNum();
        const x = readNum() + (rel ? cx : 0);
        const y = readNum() + (rel ? cy : 0);
        currentLoop.push(...sampleSvgArc({ x: cx, y: cy }, rx, ry, rot, large, sweep, { x, y }));
        cx = x;
        cy = y;
        lastCmd = cmd;
        break;
      }
      case 'Z':
      case 'z': {
        cx = sx;
        cy = sy;
        flushLoop();
        lastCmd = cmd;
        cmd = '';
        break;
      }
      default:
        idx++;
        break;
    }
  }

  flushLoop();
  return loops;
}

function cleanLoop(pts: Point2D[]): Point2D[] {
  const out: Point2D[] = [];
  for (const p of pts) {
    if (out.length === 0 || Math.hypot(p.x - out[out.length - 1].x, p.y - out[out.length - 1].y) > 1e-4) {
      out.push(p);
    }
  }
  if (out.length > 2 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) < 1e-4) {
    out.pop();
  }
  return out;
}

/**
 * Safely parses an SVG string using DOMParser (no HTML injection) and extracts
 * the outer cross-section contour plus up to 4 internal holes, scaled to targetWidthMm.
 */
export function parseSvgToCrossSection(
  svgText: string,
  targetWidthMm: number
): { outerLoop: Point2D[]; holes: HoleLoop[] } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('SVG inválido: verifique se a estrutura XML do arquivo está correta.');
  }

  if (doc.querySelector('[transform]'))
    throw new Error('Aplique as transformações aos vértices antes de importar o SVG.');
  const rawLoops: Point2D[][] = [];

  // <path>
  doc.querySelectorAll('path').forEach((el) => {
    const d = el.getAttribute('d');
    if (d) {
      rawLoops.push(...parseSvgPathData(d));
    }
  });

  // <polygon> & <polyline>
  doc.querySelectorAll('polygon, polyline').forEach((el) => {
    const raw = el.getAttribute('points') || '';
    const nums = raw.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
    if (nums && nums.length >= 6) {
      const pts: Point2D[] = [];
      for (let i = 0; i + 1 < nums.length; i += 2) {
        pts.push({ x: parseFloat(nums[i]), y: parseFloat(nums[i + 1]) });
      }
      rawLoops.push(pts);
    }
  });

  // <rect>
  doc.querySelectorAll('rect').forEach((el) => {
    const x = parseFloat(el.getAttribute('x') || '0');
    const y = parseFloat(el.getAttribute('y') || '0');
    const w = parseFloat(el.getAttribute('width') || '0');
    const h = parseFloat(el.getAttribute('height') || '0');
    if (w <= 0 || h <= 0) return;
    const rxRaw = parseFloat(el.getAttribute('rx') || el.getAttribute('ry') || '0');
    const ryRaw = parseFloat(el.getAttribute('ry') || el.getAttribute('rx') || '0');
    const rx = Math.min(w / 2, Math.max(0, rxRaw));
    const ry = Math.min(h / 2, Math.max(0, ryRaw));
    if (rx < 1e-3 && ry < 1e-3) {
      rawLoops.push([
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ]);
    } else {
      const pts: Point2D[] = [];
      const segs = 10;
      const corners = [
        { cx: x + w - rx, cy: y + ry, a0: -Math.PI / 2, a1: 0 },
        { cx: x + w - rx, cy: y + h - ry, a0: 0, a1: Math.PI / 2 },
        { cx: x + rx, cy: y + h - ry, a0: Math.PI / 2, a1: Math.PI },
        { cx: x + rx, cy: y + ry, a0: Math.PI, a1: 1.5 * Math.PI },
      ];
      for (const c of corners) {
        for (let i = 0; i <= segs; i++) {
          const a = c.a0 + ((c.a1 - c.a0) * i) / segs;
          pts.push({ x: c.cx + rx * Math.cos(a), y: c.cy + ry * Math.sin(a) });
        }
      }
      rawLoops.push(pts);
    }
  });

  // <circle>
  doc.querySelectorAll('circle').forEach((el) => {
    const cx = parseFloat(el.getAttribute('cx') || '0');
    const cy = parseFloat(el.getAttribute('cy') || '0');
    const r = parseFloat(el.getAttribute('r') || '0');
    if (r <= 0) return;
    const pts: Point2D[] = [];
    const n = 512;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
    }
    rawLoops.push(pts);
  });

  // <ellipse>
  doc.querySelectorAll('ellipse').forEach((el) => {
    const cx = parseFloat(el.getAttribute('cx') || '0');
    const cy = parseFloat(el.getAttribute('cy') || '0');
    const rx = parseFloat(el.getAttribute('rx') || '0');
    const ry = parseFloat(el.getAttribute('ry') || '0');
    if (rx <= 0 || ry <= 0) return;
    const pts: Point2D[] = [];
    const n = 512;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      pts.push({ x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) });
    }
    rawLoops.push(pts);
  });

  const validLoops = rawLoops
    .map(cleanLoop)
    .filter((loop) => loop.length >= 3 && polygonArea(loop) > 1e-4)
    .sort((a, b) => polygonArea(b) - polygonArea(a));

  if (validLoops.length === 0) {
    throw new Error(
      'Nenhuma geometria fechada encontrada no SVG. Utilize elementos <path>, <polygon>, <rect>, <circle> ou <ellipse>.'
    );
  }

  if (validLoops.length !== rawLoops.length || validLoops.length > 5)
    throw new Error('Use um contorno válido com até quatro furos internos válidos.');
  const [primary, ...rawHoles] = validLoops;

  // Flip Y (SVG Y-down -> Cartesian Y-up), center at origin, and scale to targetWidthMm
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of primary) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const width = Math.max(1e-6, maxX - minX);
  const cx = 0.5 * (minX + maxX);
  const cy = 0.5 * (minY + maxY);
  const scale = Math.max(1, targetWidthMm) / width;

  const transform = (pts: Point2D[]): Point2D[] =>
    pts.map((p) => ({
      x: (p.x - cx) * scale,
      y: -(p.y - cy) * scale,
    }));

  const outerLoop = ensureCCW(transform(primary));
  const holes: HoleLoop[] = rawHoles.map((h, i) => ({
    id: `svg_hole_${i + 1}`,
    points: ensureCW(transform(h)),
  }));

  validateDomain(outerLoop, holes);
  return { outerLoop, holes };
}
