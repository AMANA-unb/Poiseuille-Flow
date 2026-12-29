import type { ColorMapId } from '../types/duct';

export function sampleColorMap(tRaw: number, map: ColorMapId): [number, number, number] {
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
