import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ensureCCW, ensureCW, getBoundingBox, simplifyPolygonRDP } from '../engine/geometry';
import { probeSolverField } from '../engine/poissonSolver';
import type {
  ColorMapId,
  HoleLoop,
  InputMode,
  Point2D,
  SolverFieldResult,
  VisualizationMode,
} from '../types/duct';
import { formatNumber } from '../utils/formatters';
import type { CadTool } from './GeometryControlPanel';

export interface FlowViewportHandle {
  exportPngDataUrl: () => string | null;
}

interface FlowViewportCanvasProps {
  outerLoop: Point2D[];
  holes: HoleLoop[];
  solverResult: SolverFieldResult | null;
  vizMode: VisualizationMode;
  colorMap: ColorMapId;
  showIsolines: boolean;
  showMesh: boolean;
  isDark: boolean;
  inputMode: InputMode;
  cadTool: CadTool;
  cadSnap: boolean;
  onGeometryEdit: (outerLoop: Point2D[], holes: HoleLoop[]) => void;
}

function sampleColorMap(tRaw: number, map: ColorMapId): [number, number, number] {
  const t = Math.max(0, Math.min(1, tRaw));
  const stops: Record<ColorMapId, [number, number, number][]> = {
    viridis: [
      [68, 1, 84],
      [59, 82, 139],
      [33, 145, 140],
      [94, 201, 98],
      [253, 231, 37],
    ],
    cyanAmber: [
      [12, 26, 52],
      [14, 96, 152],
      [6, 182, 212],
      [245, 158, 11],
      [254, 243, 199],
    ],
    thermal: [
      [18, 22, 58],
      [104, 34, 134],
      [196, 62, 74],
      [246, 148, 34],
      [252, 250, 178],
    ],
  };

  const palette = stops[map];
  const scaled = t * (palette.length - 1);
  const idx = Math.min(palette.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const c0 = palette[idx];
  const c1 = palette[idx + 1];
  return [
    Math.round(c0[0] + (c1[0] - c0[0]) * frac),
    Math.round(c0[1] + (c1[1] - c0[1]) * frac),
    Math.round(c0[2] + (c1[2] - c0[2]) * frac),
  ];
}

export const FlowViewportCanvas = React.forwardRef<FlowViewportHandle, FlowViewportCanvasProps>(
  (
    {
      outerLoop,
      holes,
      solverResult,
      vizMode,
      colorMap,
      showIsolines,
      showMesh,
      isDark,
      inputMode,
      cadTool,
      cadSnap,
      onGeometryEdit,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [canvasSize, setCanvasSize] = useState({ width: 760, height: 520 });
    const [isoYawDeg, setIsoYawDeg] = useState(38);

    const [probe, setProbe] = useState<{
      xMm: number;
      yMm: number;
      inside: boolean;
      uLocalMS: number;
      uNormMean: number;
      uNormMax: number;
      shearPa: number;
    } | null>(null);

    // CAD interactive state
    const [draftPoints, setDraftPoints] = useState<Point2D[]>([]);
    const [isFreehandDrawing, setIsFreehandDrawing] = useState(false);
    const [dragTarget, setDragTarget] = useState<{
      kind: 'outer' | 'hole';
      holeIdx?: number;
      ptIdx: number;
    } | null>(null);

    useImperativeHandle(ref, () => ({
      exportPngDataUrl: () => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        return canvas.toDataURL('image/png');
      },
    }));

    // Observe responsive container width
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const obs = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.max(320, Math.floor(entry.contentRect.width));
          const h = Math.max(380, Math.min(560, Math.floor(w * 0.66)));
          setCanvasSize({ width: w, height: h });
        }
      });
      obs.observe(el);
      return () => obs.disconnect();
    }, []);

    // Clear incomplete drafts when switching mode/tool
    useEffect(() => {
      setDraftPoints([]);
      setIsFreehandDrawing(false);
      setDragTarget(null);
    }, [inputMode, cadTool]);

    // Compute world <-> canvas mapping
    const getViewTransform = useCallback(() => {
      const padLeft = 56;
      const padRight = 84; // Room for calibrated color bar
      const padTop = 32;
      const padBottom = 42;
      const plotW = Math.max(120, canvasSize.width - padLeft - padRight);
      const plotH = Math.max(120, canvasSize.height - padTop - padBottom);

      const bbox = getBoundingBox(outerLoop, holes);
      // In CAD drawing mode, keep a comfortable symmetric span so users have room to draw
      const spanX = inputMode === 'freehand' ? Math.max(bbox.width * 1.45, 36) : bbox.width * 1.24;
      const spanY = inputMode === 'freehand' ? Math.max(bbox.height * 1.45, 36) : bbox.height * 1.24;
      const scale = Math.min(plotW / Math.max(1e-3, spanX), plotH / Math.max(1e-3, spanY));

      const originPxX = padLeft + plotW * 0.5 - bbox.cx * scale;
      const originPxY = padTop + plotH * 0.5 + bbox.cy * scale;

      const worldToCanvas = (x: number, y: number) => ({
        px: originPxX + x * scale,
        py: originPxY - y * scale,
      });

      const canvasToWorld = (px: number, py: number) => ({
        x: (px - originPxX) / scale,
        y: (originPxY - py) / scale,
      });

      return {
        padLeft,
        padRight,
        padTop,
        padBottom,
        plotW,
        plotH,
        scale,
        bbox,
        worldToCanvas,
        canvasToWorld,
      };
    }, [canvasSize, outerLoop, holes, inputMode]);

    // Main High-DPI Canvas Render Loop
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(canvasSize.width * dpr);
      canvas.height = Math.round(canvasSize.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const { width: W, height: H } = canvasSize;
      const bg = isDark ? '#0B0E17' : '#FFFFFF';
      const gridColor = isDark ? 'rgba(148, 163, 184, 0.11)' : 'rgba(15, 23, 42, 0.07)';
      const axisColor = isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.25)';
      const textMuted = isDark ? '#94A3B8' : '#64748B';
      const wallStroke = isDark ? '#E2E8F0' : '#0F172A';

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const tf = getViewTransform();

      // 2.5D Isometric Projection Mode
      if (vizMode === 'profile25d' && solverResult) {
        const { nx, ny, minX, minY, dx, dy, insideMask, wField, wMax } = solverResult;
        const cx = 0.5 * (solverResult.minX + solverResult.maxX);
        const cy = 0.5 * (solverResult.minY + solverResult.maxY);
        const maxSpan = Math.max(solverResult.maxX - solverResult.minX, solverResult.maxY - solverResult.minY, 1);

        const yaw = (isoYawDeg * Math.PI) / 180;
        const pitch = (30 * Math.PI) / 180;
        const cosY = Math.cos(yaw);
        const sinY = Math.sin(yaw);
        const cosP = Math.cos(pitch);
        const sinP = Math.sin(pitch);

        const projScale = Math.min(tf.plotW, tf.plotH) * 0.68 / maxSpan;
        const heightScale = maxSpan * 0.42;
        const centerPxX = tf.padLeft + tf.plotW * 0.5;
        const centerPxY = tf.padTop + tf.plotH * 0.64;

        const project = (wx: number, wy: number, wzNorm: number) => {
          const rx = (wx - cx) * cosY - (wy - cy) * sinY;
          const ry = (wx - cx) * sinY + (wy - cy) * cosY;
          const z = wzNorm * heightScale;
          return {
            px: centerPxX + rx * projScale,
            py: centerPxY + (ry * sinP - z * cosP) * projScale,
            depth: ry,
          };
        };

        // Subtle base plane grid
        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        const half = maxSpan * 0.62;
        const steps = 8;
        for (let s = 0; s <= steps; s++) {
          const v = -half + (2 * half * s) / steps;
          const pA = project(cx + v, cy - half, 0);
          const pB = project(cx + v, cy + half, 0);
          ctx.beginPath();
          ctx.moveTo(pA.px, pA.py);
          ctx.lineTo(pB.px, pB.py);
          ctx.stroke();

          const pC = project(cx - half, cy + v, 0);
          const pD = project(cx + half, cy + v, 0);
          ctx.beginPath();
          ctx.moveTo(pC.px, pC.py);
          ctx.lineTo(pD.px, pD.py);
          ctx.stroke();
        }

        // Draw base cross-section outline at z = 0
        const drawIsoLoop = (pts: Point2D[], strokeStyle: string, lineWidth: number) => {
          if (pts.length < 3) return;
          ctx.beginPath();
          pts.forEach((p, idx) => {
            const pr = project(p.x, p.y, 0);
            if (idx === 0) ctx.moveTo(pr.px, pr.py);
            else ctx.lineTo(pr.px, pr.py);
          });
          ctx.closePath();
          ctx.strokeStyle = strokeStyle;
          ctx.lineWidth = lineWidth;
          ctx.stroke();
        };

        drawIsoLoop(outerLoop, wallStroke, 1.8);
        holes.forEach((h) => drawIsoLoop(h.points, wallStroke, 1.4));

        // Subsample grid into depth-sorted quads for smooth painter's algorithm surface
        const step = Math.max(1, Math.round(Math.max(nx, ny) / 48));
        const quads: {
          pts: { px: number; py: number }[];
          depth: number;
          valNorm: number;
        }[] = [];

        for (let j = 0; j < ny - step; j += step) {
          for (let i = 0; i < nx - step; i += step) {
            const idx00 = j * nx + i;
            const idx10 = j * nx + (i + step);
            const idx11 = (j + step) * nx + (i + step);
            const idx01 = (j + step) * nx + i;
            if (!insideMask[idx00] && !insideMask[idx10] && !insideMask[idx11] && !insideMask[idx01]) {
              continue;
            }
            const x0 = minX + i * dx;
            const x1 = minX + (i + step) * dx;
            const y0 = minY + j * dy;
            const y1 = minY + (j + step) * dy;

            const z00 = wMax > 1e-12 ? wField[idx00] / wMax : 0;
            const z10 = wMax > 1e-12 ? wField[idx10] / wMax : 0;
            const z11 = wMax > 1e-12 ? wField[idx11] / wMax : 0;
            const z01 = wMax > 1e-12 ? wField[idx01] / wMax : 0;

            const p00 = project(x0, y0, z00);
            const p10 = project(x1, y0, z10);
            const p11 = project(x1, y1, z11);
            const p01 = project(x0, y1, z01);

            quads.push({
              pts: [p00, p10, p11, p01],
              depth: 0.25 * (p00.depth + p10.depth + p11.depth + p01.depth),
              valNorm: 0.25 * (z00 + z10 + z11 + z01),
            });
          }
        }

        quads.sort((a, b) => a.depth - b.depth);

        for (const q of quads) {
          const [r, g, b] = sampleColorMap(q.valNorm, colorMap);
          ctx.beginPath();
          ctx.moveTo(q.pts[0].px, q.pts[0].py);
          ctx.lineTo(q.pts[1].px, q.pts[1].py);
          ctx.lineTo(q.pts[2].px, q.pts[2].py);
          ctx.lineTo(q.pts[3].px, q.pts[3].py);
          ctx.closePath();
          ctx.fillStyle = `rgba(${r},${g},${b},0.92)`;
          ctx.fill();
          ctx.strokeStyle = isDark ? 'rgba(15,23,42,0.28)' : 'rgba(255,255,255,0.28)';
          ctx.lineWidth = 0.5;
          ctx.stroke();
        }

        // Draw calibrated vertical legend bar
        drawColorBar(ctx, W, H, tf, colorMap, isDark, 'u / u_max', solverResult.metrics.maxVelocityMS, 'm/s');
        return;
      }

      // 2D Modes: Coordinate Grid & Millimeter Rulers
      const rawStepMm = 65 / Math.max(tf.scale, 1e-3);
      const mag = Math.pow(10, Math.floor(Math.log10(rawStepMm)));
      const norm = rawStepMm / mag;
      const gridStepMm = norm < 1.5 ? mag : norm < 3.5 ? 2 * mag : norm < 7.5 ? 5 * mag : 10 * mag;

      const worldTopLeft = tf.canvasToWorld(tf.padLeft, tf.padTop);
      const worldBotRight = tf.canvasToWorld(tf.padLeft + tf.plotW, tf.padTop + tf.plotH);

      const startX = Math.floor(worldTopLeft.x / gridStepMm) * gridStepMm;
      const endX = Math.ceil(worldBotRight.x / gridStepMm) * gridStepMm;
      const startY = Math.floor(worldBotRight.y / gridStepMm) * gridStepMm;
      const endY = Math.ceil(worldTopLeft.y / gridStepMm) * gridStepMm;

      ctx.save();
      ctx.beginPath();
      ctx.rect(tf.padLeft, tf.padTop, tf.plotW, tf.plotH);
      ctx.clip();

      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      for (let gx = startX; gx <= endX; gx += gridStepMm) {
        const { px } = tf.worldToCanvas(gx, 0);
        ctx.beginPath();
        ctx.moveTo(px, tf.padTop);
        ctx.lineTo(px, tf.padTop + tf.plotH);
        ctx.stroke();
      }
      for (let gy = startY; gy <= endY; gy += gridStepMm) {
        const { py } = tf.worldToCanvas(0, gy);
        ctx.beginPath();
        ctx.moveTo(tf.padLeft, py);
        ctx.lineTo(tf.padLeft + tf.plotW, py);
        ctx.stroke();
      }

      // Origin crosshair axes
      const origin = tf.worldToCanvas(0, 0);
      ctx.strokeStyle = axisColor;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(origin.px, tf.padTop);
      ctx.lineTo(origin.px, tf.padTop + tf.plotH);
      ctx.moveTo(tf.padLeft, origin.py);
      ctx.lineTo(tf.padLeft + tf.plotW, origin.py);
      ctx.stroke();
      ctx.setLineDash([]);

      // Render 2D Scalar Field clipped tightly to the exact vector geometry!
      if (solverResult) {
        ctx.save();
        ctx.beginPath();
        const traceLoop = (pts: Point2D[]) => {
          if (pts.length < 3) return;
          pts.forEach((p, idx) => {
            const { px, py } = tf.worldToCanvas(p.x, p.y);
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.closePath();
        };
        traceLoop(outerLoop);
        holes.forEach((h) => traceLoop(h.points));
        ctx.clip('evenodd');

        const { nx, ny, minX, maxX, minY, maxY, wField, wMax, wallShearField, wallShearMaxGrad, insideMask } =
          solverResult;

        const off = document.createElement('canvas');
        off.width = nx;
        off.height = ny;
        const offCtx = off.getContext('2d');
        if (offCtx) {
          const img = offCtx.createImageData(nx, ny);
          const data = img.data;
          const isShear = vizMode === 'wallShear';
          const denom = isShear ? Math.max(1e-12, wallShearMaxGrad) : Math.max(1e-12, wMax);
          const field = isShear ? wallShearField : wField;

          for (let j = 0; j < ny; j++) {
            const flippedRow = (ny - 1 - j) * nx;
            const srcRow = j * nx;
            for (let i = 0; i < nx; i++) {
              const srcIdx = srcRow + i;
              const dstIdx = (flippedRow + i) * 4;
              const val = field[srcIdx] / denom;
              const [r, g, b] = sampleColorMap(val, colorMap);
              data[dstIdx] = r;
              data[dstIdx + 1] = g;
              data[dstIdx + 2] = b;
              // Fill slightly outside too so bilinear smoothing never shows white fringe inside clip
              data[dstIdx + 3] = insideMask[srcIdx] ? 245 : 220;
            }
          }
          offCtx.putImageData(img, 0, 0);

          const pMin = tf.worldToCanvas(minX, maxY);
          const pMax = tf.worldToCanvas(maxX, minY);
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(off, pMin.px, pMin.py, pMax.px - pMin.px, pMax.py - pMin.py);
        }

        // Velocity / Shear Isolines (Marching Squares edges)
        if (showIsolines) {
          const isShear = vizMode === 'wallShear';
          const denom = isShear ? Math.max(1e-12, wallShearMaxGrad) : Math.max(1e-12, wMax);
          const field = isShear ? wallShearField : wField;
          const levels = [0.15, 0.3, 0.45, 0.6, 0.75, 0.9];

          ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.42)' : 'rgba(15,23,42,0.34)';
          ctx.lineWidth = 1;

          for (const lvl of levels) {
            ctx.beginPath();
            for (let j = 0; j < ny - 1; j++) {
              const y0 = minY + j * solverResult.dy;
              const y1 = y0 + solverResult.dy;
              for (let i = 0; i < nx - 1; i++) {
                const idx00 = j * nx + i;
                const idx10 = idx00 + 1;
                const idx01 = idx00 + nx;
                const idx11 = idx01 + 1;
                if (
                  !insideMask[idx00] &&
                  !insideMask[idx10] &&
                  !insideMask[idx01] &&
                  !insideMask[idx11]
                ) {
                  continue;
                }

                const v00 = field[idx00] / denom;
                const v10 = field[idx10] / denom;
                const v11 = field[idx11] / denom;
                const v01 = field[idx01] / denom;

                const x0 = minX + i * solverResult.dx;
                const x1 = x0 + solverResult.dx;

                const crossings: { px: number; py: number }[] = [];
                const interp = (va: number, vb: number, ax: number, ay: number, bx: number, by: number) => {
                  if ((va < lvl && vb >= lvl) || (vb < lvl && va >= lvl)) {
                    const t = (lvl - va) / (vb - va + 1e-12);
                    crossings.push(tf.worldToCanvas(ax + t * (bx - ax), ay + t * (by - ay)));
                  }
                };
                interp(v00, v10, x0, y0, x1, y0);
                interp(v10, v11, x1, y0, x1, y1);
                interp(v11, v01, x1, y1, x0, y1);
                interp(v01, v00, x0, y1, x0, y0);

                if (crossings.length === 2) {
                  ctx.moveTo(crossings[0].px, crossings[0].py);
                  ctx.lineTo(crossings[1].px, crossings[1].py);
                }
              }
            }
            ctx.stroke();
          }
        }

        // Computational Finite Difference Mesh Overlay
        if (showMesh) {
          const meshStep = Math.max(1, Math.round(nx / 45));
          ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.22)' : 'rgba(15, 23, 42, 0.18)';
          ctx.lineWidth = 0.6;
          ctx.beginPath();
          for (let i = 0; i < nx; i += meshStep) {
            const x = minX + i * solverResult.dx;
            const a = tf.worldToCanvas(x, minY);
            const b = tf.worldToCanvas(x, maxY);
            ctx.moveTo(a.px, a.py);
            ctx.lineTo(b.px, b.py);
          }
          for (let j = 0; j < ny; j += meshStep) {
            const y = minY + j * solverResult.dy;
            const a = tf.worldToCanvas(minX, y);
            const b = tf.worldToCanvas(maxX, y);
            ctx.moveTo(a.px, a.py);
            ctx.lineTo(b.px, b.py);
          }
          ctx.stroke();
        }

        ctx.restore();
      }

      // Draw crisp cross-section walls (outer wall + hatched internal holes)
      const strokeLoop = (pts: Point2D[], fillHole = false) => {
        if (pts.length < 3) return;
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const { px, py } = tf.worldToCanvas(p.x, p.y);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        if (fillHole) {
          ctx.fillStyle = isDark ? '#111827' : '#F1F5F9';
          ctx.fill();
        }
        ctx.strokeStyle = wallStroke;
        ctx.lineWidth = 2;
        ctx.stroke();
      };

      strokeLoop(outerLoop, false);
      holes.forEach((h) => strokeLoop(h.points, true));

      // CAD Interactive Vertex Handles & Active Draft
      if (inputMode === 'freehand') {
        const drawHandles = (pts: Point2D[], color: string) => {
          for (const p of pts) {
            const { px, py } = tf.worldToCanvas(p.x, p.y);
            ctx.beginPath();
            ctx.arc(px, py, 4.5, 0, Math.PI * 2);
            ctx.fillStyle = isDark ? '#0B0E17' : '#FFFFFF';
            ctx.fill();
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        };

        if (cadTool === 'edit' && outerLoop.length <= 80) {
          drawHandles(outerLoop, isDark ? '#06B6D4' : '#1D4ED8');
          holes.forEach((h) => {
            if (h.points.length <= 48) {
              drawHandles(h.points, '#F59E0B');
            }
          });
        }

        if (draftPoints.length > 0) {
          ctx.beginPath();
          draftPoints.forEach((p, idx) => {
            const { px, py } = tf.worldToCanvas(p.x, p.y);
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.strokeStyle = cadTool === 'hole' ? '#F59E0B' : isDark ? '#06B6D4' : '#1D4ED8';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
          drawHandles(draftPoints, cadTool === 'hole' ? '#F59E0B' : isDark ? '#06B6D4' : '#1D4ED8');
        }
      }

      // Crosshair Probe Overlay
      if (probe && vizMode !== 'profile25d') {
        const { px, py } = tf.worldToCanvas(probe.xMm, probe.yMm);
        ctx.strokeStyle = isDark ? 'rgba(248, 250, 252, 0.55)' : 'rgba(15, 23, 42, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(px, tf.padTop);
        ctx.lineTo(px, tf.padTop + tf.plotH);
        ctx.moveTo(tf.padLeft, py);
        ctx.lineTo(tf.padLeft + tf.plotW, py);
        ctx.stroke();
        ctx.setLineDash([]);

        if (probe.inside) {
          ctx.beginPath();
          ctx.arc(px, py, 4, 0, Math.PI * 2);
          ctx.fillStyle = isDark ? '#06B6D4' : '#1D4ED8';
          ctx.fill();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      ctx.restore();

      // Plot border & Axis labels (mm)
      ctx.strokeStyle = isDark ? '#1E293B' : '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.strokeRect(tf.padLeft, tf.padTop, tf.plotW, tf.plotH);

      ctx.fillStyle = textMuted;
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let gx = startX; gx <= endX; gx += gridStepMm) {
        const { px } = tf.worldToCanvas(gx, 0);
        if (px >= tf.padLeft + 10 && px <= tf.padLeft + tf.plotW - 10) {
          ctx.fillText(`${Number(gx.toFixed(1))}`, px, tf.padTop + tf.plotH + 7);
        }
      }
      ctx.fillText('x (mm)', tf.padLeft + tf.plotW * 0.5, tf.padTop + tf.plotH + 23);

      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let gy = startY; gy <= endY; gy += gridStepMm) {
        const { py } = tf.worldToCanvas(0, gy);
        if (py >= tf.padTop + 8 && py <= tf.padTop + tf.plotH - 8) {
          ctx.fillText(`${Number(gy.toFixed(1))}`, tf.padLeft - 8, py);
        }
      }

      // Vertical Color Legend Bar
      if (solverResult) {
        const isShear = vizMode === 'wallShear';
        drawColorBar(
          ctx,
          W,
          H,
          tf,
          colorMap,
          isDark,
          isShear ? 'τ (Pa)' : 'u (m/s)',
          isShear ? solverResult.metrics.wallShearMaxPa : solverResult.metrics.maxVelocityMS,
          isShear ? 'Pa' : 'm/s'
        );
      }
    }, [
      canvasSize,
      outerLoop,
      holes,
      solverResult,
      vizMode,
      colorMap,
      showIsolines,
      showMesh,
      isDark,
      inputMode,
      cadTool,
      draftPoints,
      probe,
      isoYawDeg,
      getViewTransform,
    ]);

    const getCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      return {
        px: e.clientX - rect.left,
        py: e.clientY - rect.top,
      };
    };

    const snapPoint = (pt: Point2D): Point2D =>
      cadSnap ? { x: Math.round(pt.x), y: Math.round(pt.y) } : { x: Number(pt.x.toFixed(2)), y: Number(pt.y.toFixed(2)) };

    const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (vizMode === 'profile25d' || inputMode !== 'freehand') return;
      const { px, py } = getCanvasCoords(e);
      const tf = getViewTransform();
      const world = snapPoint(tf.canvasToWorld(px, py));

      if (cadTool === 'edit') {
        // Check right click to delete vertex
        const hitRadius = 10;
        for (let i = 0; i < outerLoop.length; i++) {
          const p = tf.worldToCanvas(outerLoop[i].x, outerLoop[i].y);
          if (Math.hypot(p.px - px, p.py - py) <= hitRadius) {
            if (e.button === 2 && outerLoop.length > 3) {
              const next = outerLoop.filter((_, idx) => idx !== i);
              onGeometryEdit(ensureCCW(next), holes);
              return;
            }
            setDragTarget({ kind: 'outer', ptIdx: i });
            return;
          }
        }
        for (let hIdx = 0; hIdx < holes.length; hIdx++) {
          const hPts = holes[hIdx].points;
          for (let i = 0; i < hPts.length; i++) {
            const p = tf.worldToCanvas(hPts[i].x, hPts[i].y);
            if (Math.hypot(p.px - px, p.py - py) <= hitRadius) {
              if (e.button === 2 && hPts.length > 3) {
                const nextHoles = holes.map((h, idx) =>
                  idx === hIdx ? { ...h, points: ensureCW(h.points.filter((_, pi) => pi !== i)) } : h
                );
                onGeometryEdit(outerLoop, nextHoles);
                return;
              }
              setDragTarget({ kind: 'hole', holeIdx: hIdx, ptIdx: i });
              return;
            }
          }
        }

        // Click near an outer edge inserts a new vertex
        if (e.button === 0 && outerLoop.length < 120) {
          let bestIdx = -1;
          let bestDist = 9;
          for (let i = 0; i < outerLoop.length; i++) {
            const a = tf.worldToCanvas(outerLoop[i].x, outerLoop[i].y);
            const b = tf.worldToCanvas(
              outerLoop[(i + 1) % outerLoop.length].x,
              outerLoop[(i + 1) % outerLoop.length].y
            );
            const dx = b.px - a.px;
            const dy = b.py - a.py;
            const lenSq = dx * dx + dy * dy;
            if (lenSq < 1) continue;
            const t = Math.max(0.1, Math.min(0.9, ((px - a.px) * dx + (py - a.py) * dy) / lenSq));
            const dist = Math.hypot(px - (a.px + t * dx), py - (a.py + t * dy));
            if (dist < bestDist) {
              bestDist = dist;
              bestIdx = i + 1;
            }
          }
          if (bestIdx >= 0) {
            const next = [...outerLoop];
            next.splice(bestIdx, 0, world);
            onGeometryEdit(ensureCCW(next), holes);
            setDragTarget({ kind: 'outer', ptIdx: bestIdx });
          }
        }
        return;
      }

      if (cadTool === 'freehand' && e.button === 0) {
        setIsFreehandDrawing(true);
        setDraftPoints([world]);
        return;
      }

      if ((cadTool === 'polygon' || cadTool === 'hole') && e.button === 0) {
        // Close loop if clicking near start vertex
        if (draftPoints.length >= 3) {
          const firstPx = tf.worldToCanvas(draftPoints[0].x, draftPoints[0].y);
          if (Math.hypot(firstPx.px - px, firstPx.py - py) < 12) {
            commitDraftPolygon(draftPoints);
            return;
          }
        }
        setDraftPoints((prev) => [...prev, world]);
      }
    };

    const commitDraftPolygon = (pts: Point2D[]) => {
      if (pts.length < 3) {
        setDraftPoints([]);
        return;
      }
      if (cadTool === 'hole') {
        if (holes.length < 4) {
          const nextHole: HoleLoop = {
            id: `cad_hole_${Date.now()}`,
            points: ensureCW(pts),
          };
          onGeometryEdit(outerLoop, [...holes, nextHole]);
        }
      } else {
        onGeometryEdit(ensureCCW(pts), []);
      }
      setDraftPoints([]);
    };

    const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
      const { px, py } = getCanvasCoords(e);
      const tf = getViewTransform();
      const rawWorld = tf.canvasToWorld(px, py);

      // Update solver field probe
      if (solverResult && vizMode !== 'profile25d') {
        const sample = probeSolverField(solverResult, rawWorld.x, rawWorld.y);
        setProbe({
          xMm: rawWorld.x,
          yMm: rawWorld.y,
          ...sample,
        });
      }

      if (inputMode !== 'freehand' || vizMode === 'profile25d') return;

      if (dragTarget) {
        const pt = snapPoint(rawWorld);
        if (dragTarget.kind === 'outer') {
          const next = outerLoop.map((p, idx) => (idx === dragTarget.ptIdx ? pt : p));
          onGeometryEdit(next, holes);
        } else if (dragTarget.kind === 'hole' && dragTarget.holeIdx !== undefined) {
          const nextHoles = holes.map((h, hIdx) =>
            hIdx === dragTarget.holeIdx
              ? { ...h, points: h.points.map((p, pi) => (pi === dragTarget.ptIdx ? pt : p)) }
              : h
          );
          onGeometryEdit(outerLoop, nextHoles);
        }
        return;
      }

      if (isFreehandDrawing && cadTool === 'freehand') {
        setDraftPoints((prev) => {
          const last = prev[prev.length - 1];
          if (!last || Math.hypot(rawWorld.x - last.x, rawWorld.y - last.y) > 0.6) {
            return [...prev, { x: Number(rawWorld.x.toFixed(2)), y: Number(rawWorld.y.toFixed(2)) }];
          }
          return prev;
        });
      }
    };

    const handleMouseUp = () => {
      if (dragTarget) {
        setDragTarget(null);
        onGeometryEdit(ensureCCW(outerLoop), holes);
      }
      if (isFreehandDrawing) {
        setIsFreehandDrawing(false);
        if (draftPoints.length >= 5) {
          const simplified = simplifyPolygonRDP(draftPoints, 0.55);
          if (simplified.length >= 3) {
            onGeometryEdit(ensureCCW(simplified), []);
          }
        }
        setDraftPoints([]);
      }
    };

    const handleDoubleClick = () => {
      if (inputMode === 'freehand' && (cadTool === 'polygon' || cadTool === 'hole') && draftPoints.length >= 3) {
        commitDraftPolygon(draftPoints);
      }
    };

    return (
      <div
        ref={containerRef}
        className="relative w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0E17] overflow-hidden"
      >
        <canvas
          ref={canvasRef}
          style={{ width: canvasSize.width, height: canvasSize.height }}
          className={`block w-full select-none ${
            inputMode === 'freehand' && vizMode !== 'profile25d'
              ? cadTool === 'edit'
                ? 'cursor-grab'
                : 'cursor-crosshair'
              : 'cursor-crosshair'
          }`}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onDoubleClick={handleDoubleClick}
          onContextMenu={(e) => {
            if (inputMode === 'freehand') e.preventDefault();
          }}
          onMouseLeave={() => {
            setProbe(null);
            if (dragTarget) setDragTarget(null);
          }}
        />

        {/* Isometric rotation control when in 2.5D mode */}
        {vizMode === 'profile25d' && (
          <div className="absolute top-3 left-3 flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 text-xs">
            <span className="text-slate-600 dark:text-slate-300 font-medium whitespace-nowrap">
              Azimute 2.5D
            </span>
            <input
              type="range"
              min={-90}
              max={90}
              step={2}
              value={isoYawDeg}
              onChange={(e) => setIsoYawDeg(Number(e.target.value))}
              className="w-24 h-1.5"
            />
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200 w-9 text-right">
              {isoYawDeg}°
            </span>
          </div>
        )}

        {/* Live Monospace Crosshair Probe HUD */}
        {probe && vizMode !== 'profile25d' && (
          <div className="pointer-events-none absolute bottom-3 left-16 flex flex-wrap items-center gap-x-3 gap-y-0.5 px-2.5 py-1 rounded-md bg-white/92 dark:bg-slate-950/90 border border-slate-200 dark:border-slate-800 text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-200">
            <span>
              x={formatNumber(probe.xMm, 2)} y={formatNumber(probe.yMm, 2)} mm
            </span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            {probe.inside ? (
              <>
                <span className="font-semibold text-blue-700 dark:text-cyan-400">
                  u={formatNumber(probe.uLocalMS, 4)} m/s
                </span>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span>u/ū={formatNumber(probe.uNormMean, 2)}</span>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span>τ={formatNumber(probe.shearPa, 3)} Pa</span>
              </>
            ) : (
              <span className="text-slate-500 dark:text-slate-400">Parede / Exterior (u = 0)</span>
            )}
          </div>
        )}

        {/* Draft polygon indicator */}
        {inputMode === 'freehand' && draftPoints.length > 0 && (cadTool === 'polygon' || cadTool === 'hole') && (
          <div className="absolute top-3 right-24 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-blue-600/40 dark:border-cyan-500/40 text-xs">
            <span className="text-slate-700 dark:text-slate-200">
              {draftPoints.length} vértices marcados
            </span>
            {draftPoints.length >= 3 && (
              <button
                type="button"
                onClick={() => commitDraftPolygon(draftPoints)}
                className="px-2 py-0.5 rounded bg-blue-700 dark:bg-cyan-600 text-white font-medium"
              >
                Fechar
              </button>
            )}
            <button
              type="button"
              onClick={() => setDraftPoints([])}
              className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Cancelar
            </button>
          </div>
        )}
      </div>
    );
  }
);

FlowViewportCanvas.displayName = 'FlowViewportCanvas';

function drawColorBar(
  ctx: CanvasRenderingContext2D,
  W: number,
  _H: number,
  tf: { padTop: number; plotH: number; padLeft: number; plotW: number },
  colorMap: ColorMapId,
  isDark: boolean,
  title: string,
  maxVal: number,
  unit: string
) {
  const barX = tf.padLeft + tf.plotW + 18;
  const barW = 14;
  const barY = tf.padTop + 18;
  const barH = Math.max(80, tf.plotH - 36);

  for (let row = 0; row < barH; row++) {
    const t = 1 - row / barH;
    const [r, g, b] = sampleColorMap(t, colorMap);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(barX, barY + row, barW, 1.5);
  }

  ctx.strokeStyle = isDark ? '#334155' : '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.strokeRect(barX, barY, barW, barH);

  ctx.fillStyle = isDark ? '#CBD5E1' : '#334155';
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(title, barX - 2, barY - 5);

  const fmt = (v: number) => (v >= 100 || (v > 0 && v < 0.01) ? v.toExponential(1) : v.toFixed(2));
  ctx.fillStyle = isDark ? '#94A3B8' : '#64748B';
  ctx.textBaseline = 'top';
  ctx.fillText(fmt(maxVal), barX + barW + 5, barY);
  ctx.textBaseline = 'middle';
  ctx.fillText(fmt(maxVal * 0.5), barX + barW + 5, barY + barH * 0.5);
  ctx.textBaseline = 'bottom';
  ctx.fillText(`0 ${unit}`, barX + barW + 5, barY + barH);
  void W;
}
