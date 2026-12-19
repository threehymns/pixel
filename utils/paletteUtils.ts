import {
  colorDistance,
  contrastRatio,
  convertColor,
  formatColor,
  mixColor,
  parseColor,
  toGamut,
  type ColorHueInterpolation,
} from '@ui-sdk/core/color';
import type { ColorMode, Frame, PixelGrid } from '../types';
import { EMPTY_PIXEL, encodeIndexedPixel, hexToRgb, packedToHex, rgbToHex } from './pixelBuffer';
import { getPendingLayerBitmap } from './layerBitmapCache';

export type PaletteSortMode = 'hue' | 'lightness' | 'chroma' | 'luminance' | 'reverse';
export type RampInterpolationSpace = 'oklch' | 'oklab' | 'srgb';

export interface PaletteColorReadout {
  hex: string;
  rgb: string;
  hsl: string;
  oklch: string;
}

export type ColorReadoutMode = keyof PaletteColorReadout;

export interface PaletteMatchResult {
  exactIndex: number;
  nearestIndex: number;
  nearestHex: string | null;
  distance: number;
}

export interface ColorHarmonies {
  shades: string[];
  complementary: string[];
  analogous: string[];
  triadic: string[];
  splitComplementary: string[];
}

export interface PaletteTransformResult {
  palette: string[];
  paletteNames: Record<number, string>;
  indexMap: number[];
}

export function normalizeHex(input: string): string {
  const parsed = parseColor(input.trim());
  if (!parsed) {
    const [r, g, b] = hexToRgb(input);
    return rgbToHex(r, g, b);
  }
  const srgb = toGamut(convertColor(parsed, 'srgb'), 'srgb');
  const hex = formatColor(srgb, 'hex').toLowerCase();
  return hex.length === 9 ? hex.slice(0, 7) : hex;
}

export function formatColorReadout(hex: string): PaletteColorReadout {
  const parsed = parseColor(hex) ?? parseColor('#000000')!;
  const srgb = toGamut(convertColor(parsed, 'srgb'), 'srgb');
  const hsl = convertColor(srgb, 'hsl');
  const oklch = convertColor(srgb, 'oklch');

  const r = Math.round((srgb.coords[0] ?? 0) * 255);
  const g = Math.round((srgb.coords[1] ?? 0) * 255);
  const b = Math.round((srgb.coords[2] ?? 0) * 255);

  const h = Math.round(hsl.coords[0] ?? 0);
  const s = Math.round(hsl.coords[1] ?? 0);
  const l = Math.round(hsl.coords[2] ?? 0);

  const ol = ((oklch.coords[0] ?? 0) * 100).toFixed(0);
  const oc = (oklch.coords[1] ?? 0).toFixed(3);
  const oh = oklch.coords[2] === null ? '—' : `${Math.round(oklch.coords[2])}°`;

  return {
    hex: normalizeHex(hex).toUpperCase(),
    rgb: `${r}, ${g}, ${b}`,
    hsl: `${h}° ${s}% ${l}%`,
    oklch: `${ol}% ${oc} ${oh}`,
  };
}

export function getContrastingIndicatorColor(hex: string): '#000000' | '#ffffff' {
  const parsed = parseColor(hex);
  if (!parsed) return '#ffffff';
  const white = parseColor('#ffffff')!;
  const black = parseColor('#000000')!;
  return contrastRatio(parsed, white) >= contrastRatio(parsed, black) ? '#ffffff' : '#000000';
}

export function findExactOrNearestPaletteMatch(
  hex: string,
  palette: string[]
): PaletteMatchResult {
  if (palette.length === 0) {
    return { exactIndex: -1, nearestIndex: -1, nearestHex: null, distance: Infinity };
  }
  const normalized = normalizeHex(hex);
  for (let i = 0; i < palette.length; i++) {
    if (palette[i]?.toLowerCase() === normalized) {
      return { exactIndex: i, nearestIndex: i, nearestHex: palette[i], distance: 0 };
    }
  }
  const target = parseColor(normalized);
  if (!target) {
    return { exactIndex: -1, nearestIndex: 0, nearestHex: palette[0] ?? null, distance: 1 };
  }
  let nearestIndex = 0;
  let minDistance = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const candidate = parseColor(palette[i]);
    if (!candidate) continue;
    const dist = colorDistance(target, candidate);
    if (dist < minDistance) {
      minDistance = dist;
      nearestIndex = i;
    }
  }
  return {
    exactIndex: -1,
    nearestIndex,
    nearestHex: palette[nearestIndex] ?? null,
    distance: minDistance,
  };
}

export function interpolateColorRamp(
  fromHex: string,
  toHex: string,
  steps: number,
  space: RampInterpolationSpace = 'oklch',
  hue: ColorHueInterpolation = 'shorter'
): string[] {
  const count = Math.max(2, Math.min(64, Math.round(steps)));
  const a = parseColor(fromHex);
  const b = parseColor(toHex);
  if (!a || !b) return [normalizeHex(fromHex), normalizeHex(toHex)];

  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1);
    const mixed = mixColor(a, b, t, space === 'oklch' ? { space, hue } : { space });
    result.push(formatColor(toGamut(mixed, 'srgb'), 'hex').toLowerCase());
  }
  return result;
}

function wrapHue(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function shiftHueToward(fromDeg: number, targetDeg: number, amount: number): number {
  let delta = ((targetDeg - fromDeg + 540) % 360) - 180;
  return wrapHue(fromDeg + delta * amount);
}

function oklchToHex(l: number, c: number, h: number | null): string {
  const clampedL = Math.max(0, Math.min(1, l));
  const clampedC = Math.max(0, c);
  const color = {
    space: 'oklch' as const,
    coords: [clampedL, clampedC, h] as [number, number, number | null],
    alpha: 1,
  };
  return formatColor(toGamut(color, 'srgb'), 'hex').toLowerCase();
}

export function generateHueShiftedRamp(baseHex: string, steps = 7): string[] {
  const parsed = parseColor(baseHex);
  if (!parsed) return [normalizeHex(baseHex)];
  const base = convertColor(toGamut(parsed, 'srgb'), 'oklch');
  const baseL = base.coords[0] ?? 0.5;
  const baseC = base.coords[1] ?? 0;
  const baseH = base.coords[2];
  const isNeutral = baseH === null || baseC < 0.012;

  const count = Math.max(3, Math.min(16, steps));
  const mid = Math.floor(count / 2);
  const ramp: string[] = [];

  for (let i = 0; i < count; i++) {
    if (i === mid) {
      ramp.push(normalizeHex(baseHex));
      continue;
    }
    const norm = (i - mid) / Math.max(1, mid);
    const shadowFloor = Math.min(baseL, Math.max(0.12, baseL * 0.25));
    const highlightCeil = Math.max(baseL, Math.min(0.95, 1 - (1 - baseL) * 0.18));
    const targetL =
      norm < 0
        ? baseL + (baseL - shadowFloor) * norm
        : baseL + (highlightCeil - baseL) * norm;

    if (isNeutral) {
      ramp.push(oklchToHex(targetL, baseC, baseH));
      continue;
    }

    // Pixel-art shading shifts shadows slightly cooler (toward 265deg) and highlights warmer (toward 85deg).
    const shiftedH =
      norm < 0
        ? shiftHueToward(baseH, 265, Math.min(0.32, Math.abs(norm) * 0.28))
        : shiftHueToward(baseH, 85, Math.min(0.28, norm * 0.24));
    const chromaBoost = norm < 0 ? 1 + Math.abs(norm) * 0.08 : 1 - norm * 0.18;
    ramp.push(oklchToHex(targetL, baseC * Math.max(0.35, chromaBoost), shiftedH));
  }
  return ramp;
}

export function generateColorHarmonies(baseHex: string): ColorHarmonies {
  const normalized = normalizeHex(baseHex);
  const parsed = parseColor(normalized);
  if (!parsed) {
    return {
      shades: [normalized],
      complementary: [normalized],
      analogous: [normalized],
      triadic: [normalized],
      splitComplementary: [normalized],
    };
  }
  const oklch = convertColor(toGamut(parsed, 'srgb'), 'oklch');
  const l = oklch.coords[0] ?? 0.5;
  const c = Math.max(oklch.coords[1] ?? 0, 0.02);
  const h = oklch.coords[2] ?? 0;

  const atHue = (offset: number) => oklchToHex(l, c, wrapHue(h + offset));

  return {
    shades: generateHueShiftedRamp(normalized, 7),
    complementary: [normalized, atHue(180)],
    analogous: [atHue(-30), normalized, atHue(30)],
    triadic: [normalized, atHue(120), atHue(240)],
    splitComplementary: [normalized, atHue(150), atHue(210)],
  };
}

function buildRemappedNames(
  paletteNames: Record<number, string> | undefined,
  indexMap: number[]
): Record<number, string> {
  if (!paletteNames) return {};
  const next: Record<number, string> = {};
  for (const [k, name] of Object.entries(paletteNames)) {
    const oldIdx = Number(k);
    if (!Number.isInteger(oldIdx) || !name) continue;
    const newIdx = indexMap[oldIdx];
    if (newIdx !== undefined && newIdx >= 0 && next[newIdx] === undefined) {
      next[newIdx] = name;
    }
  }
  return next;
}

export function sortPaletteColors(
  palette: string[],
  paletteNames: Record<number, string> | undefined,
  mode: PaletteSortMode
): PaletteTransformResult {
  const entries = palette.map((hex, originalIndex) => {
    const parsed = parseColor(hex) ?? parseColor('#000000')!;
    const srgb = toGamut(convertColor(parsed, 'srgb'), 'srgb');
    const oklch = convertColor(srgb, 'oklch');
    const [r, g, b] = srgb.coords.map((v) => v ?? 0);
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const l = oklch.coords[0] ?? 0;
    const c = oklch.coords[1] ?? 0;
    const h = oklch.coords[2];
    const isNeutral = h === null || c < 0.015;
    return { hex, originalIndex, l, c, h: h ?? 0, isNeutral, luminance };
  });

  if (mode === 'reverse') {
    entries.reverse();
  } else {
    entries.sort((a, b) => {
      switch (mode) {
        case 'hue': {
          if (a.isNeutral !== b.isNeutral) return a.isNeutral ? -1 : 1;
          if (a.isNeutral && b.isNeutral) return a.l - b.l;
          const hueBinA = Math.floor(a.h / 18);
          const hueBinB = Math.floor(b.h / 18);
          if (hueBinA !== hueBinB) return hueBinA - hueBinB;
          if (Math.abs(a.l - b.l) > 0.01) return a.l - b.l;
          return a.h - b.h;
        }
        case 'lightness':
          return a.l - b.l || a.c - b.c || a.h - b.h;
        case 'chroma':
          return a.c - b.c || a.h - b.h || a.l - b.l;
        case 'luminance':
          return a.luminance - b.luminance || a.h - b.h;
        default:
          return 0;
      }
    });
  }

  const nextPalette = entries.map((e) => e.hex);
  const indexMap = new Array<number>(palette.length);
  entries.forEach((entry, newIdx) => {
    indexMap[entry.originalIndex] = newIdx;
  });

  return {
    palette: nextPalette,
    paletteNames: buildRemappedNames(paletteNames, indexMap),
    indexMap,
  };
}

export function reorderPaletteIndices(
  palette: string[],
  fromIndices: number[],
  targetIndex: number,
  paletteNames?: Record<number, string>
): PaletteTransformResult {
  const validSet = new Set(
    fromIndices.filter((i) => Number.isInteger(i) && i >= 0 && i < palette.length)
  );
  if (validSet.size === 0) {
    return {
      palette: [...palette],
      paletteNames: paletteNames ? { ...paletteNames } : {},
      indexMap: palette.map((_, i) => i),
    };
  }

  const clampedTarget = Math.max(0, Math.min(palette.length, targetIndex));
  const moving = Array.from(validSet)
    .sort((a, b) => a - b)
    .map((idx) => ({ idx, hex: palette[idx] }));
  const remaining = palette
    .map((hex, idx) => ({ idx, hex }))
    .filter((item) => !validSet.has(item.idx));

  let insertAt = 0;
  for (let i = 0; i < clampedTarget; i++) {
    if (!validSet.has(i)) insertAt++;
  }

  const reordered = [
    ...remaining.slice(0, insertAt),
    ...moving,
    ...remaining.slice(insertAt),
  ];

  const nextPalette = reordered.map((item) => item.hex);
  const indexMap = new Array<number>(palette.length);
  reordered.forEach((item, newIdx) => {
    indexMap[item.idx] = newIdx;
  });

  return {
    palette: nextPalette,
    paletteNames: buildRemappedNames(paletteNames, indexMap),
    indexMap,
  };
}

export function deletePaletteIndices(
  palette: string[],
  indicesToDelete: number[],
  paletteNames?: Record<number, string>
): PaletteTransformResult & { deletedCount: number } {
  const deleteSet = new Set(
    indicesToDelete.filter((i) => Number.isInteger(i) && i >= 0 && i < palette.length)
  );
  if (deleteSet.size === 0 || deleteSet.size >= palette.length) {
    return {
      palette: [...palette],
      paletteNames: paletteNames ? { ...paletteNames } : {},
      indexMap: palette.map((_, i) => i),
      deletedCount: 0,
    };
  }

  const surviving: { idx: number; hex: string }[] = [];
  for (let i = 0; i < palette.length; i++) {
    if (!deleteSet.has(i)) surviving.push({ idx: i, hex: palette[i] });
  }

  const nextPalette = surviving.map((s) => s.hex);
  const indexMap = new Array<number>(palette.length);

  surviving.forEach((s, newIdx) => {
    indexMap[s.idx] = newIdx;
  });

  for (const deletedIdx of deleteSet) {
    const match = findExactOrNearestPaletteMatch(palette[deletedIdx], nextPalette);
    indexMap[deletedIdx] = match.nearestIndex >= 0 ? match.nearestIndex : 0;
  }

  return {
    palette: nextPalette,
    paletteNames: buildRemappedNames(paletteNames, indexMap),
    indexMap,
    deletedCount: deleteSet.size,
  };
}

export function deduplicatePalette(
  palette: string[],
  paletteNames?: Record<number, string>
): PaletteTransformResult & { removedCount: number } {
  const seen = new Map<string, number>();
  const nextPalette: string[] = [];
  const indexMap = new Array<number>(palette.length);

  for (let i = 0; i < palette.length; i++) {
    const normalized = normalizeHex(palette[i]);
    const existing = seen.get(normalized);
    if (existing !== undefined) {
      indexMap[i] = existing;
    } else {
      const nextIdx = nextPalette.length;
      seen.set(normalized, nextIdx);
      nextPalette.push(palette[i]);
      indexMap[i] = nextIdx;
    }
  }

  return {
    palette: nextPalette,
    paletteNames: buildRemappedNames(paletteNames, indexMap),
    indexMap,
    removedCount: palette.length - nextPalette.length,
  };
}

export function remapIndexedFrames(frames: Frame[], indexMap: number[]): Frame[] {
  let isIdentity = true;
  for (let i = 0; i < indexMap.length; i++) {
    if (indexMap[i] !== i) {
      isIdentity = false;
      break;
    }
  }
  if (isIdentity) return frames;

  return frames.map((frame) => {
    let frameChanged = false;
    const nextLayerData: Record<string, PixelGrid> = {};

    for (const [layerId, grid] of Object.entries(frame.layerData)) {
      if (!grid || grid.length === 0) {
        nextLayerData[layerId] = grid;
        continue;
      }

      let layerChanged = false;
      for (let i = 0; i < grid.length; i++) {
        const val = grid[i];
        if (val !== EMPTY_PIXEL && (val >>> 24) === 0) {
          const oldIdx = val - 1;
          const mapped = indexMap[oldIdx];
          if (mapped !== undefined && mapped !== oldIdx) {
            layerChanged = true;
            break;
          }
        }
      }

      if (!layerChanged) {
        nextLayerData[layerId] = grid;
        continue;
      }

      frameChanged = true;
      const cloned = new Uint32Array(grid.length);
      for (let i = 0; i < grid.length; i++) {
        const val = grid[i];
        if (val === EMPTY_PIXEL || (val >>> 24) !== 0) {
          cloned[i] = val;
        } else {
          const oldIdx = val - 1;
          const mapped = indexMap[oldIdx];
          cloned[i] =
            mapped === undefined
              ? val
              : mapped < 0
                ? EMPTY_PIXEL
                : encodeIndexedPixel(mapped);
        }
      }
      nextLayerData[layerId] = cloned;
    }

    return frameChanged ? { ...frame, layerData: nextLayerData } : frame;
  });
}

export function getUsedPaletteIndices(
  frames: Frame[],
  palette: string[],
  colorMode: ColorMode
): { usedIndices: Set<number>; usageCounts: Map<number, number> } {
  const usedIndices = new Set<number>();
  const usageCounts = new Map<number, number>();
  const hexToIndex = colorMode === 'indexed' ? null : new Map<string, number>();

  if (hexToIndex) {
    for (let i = 0; i < palette.length; i++) {
      const key = palette[i]?.toLowerCase();
      if (key && !hexToIndex.has(key)) hexToIndex.set(key, i);
    }
  }

  for (const frame of frames) {
    for (const grid of Object.values(frame.layerData)) {
      if (!grid || grid.length === 0) continue;
      if (getPendingLayerBitmap(grid)) continue;
      for (let i = 0; i < grid.length; i++) {
        const val = grid[i];
        if (val === EMPTY_PIXEL) continue;
        let idx: number | undefined;
        if ((val >>> 24) === 0) {
          idx = val - 1;
          if (idx < 0 || idx >= palette.length) idx = undefined;
        } else if (hexToIndex) {
          idx = hexToIndex.get(packedToHex(val));
        }
        if (idx !== undefined) {
          usedIndices.add(idx);
          usageCounts.set(idx, (usageCounts.get(idx) ?? 0) + 1);
        }
      }
    }
  }

  return { usedIndices, usageCounts };
}

export function extractPaletteFromSprite(
  frames: Frame[],
  currentPalette: string[],
  maxColors = 256
): { palette: string[]; indexMap: number[] } {
  const colorCounts = new Map<string, number>();

  for (const frame of frames) {
    for (const grid of Object.values(frame.layerData)) {
      if (!grid || grid.length === 0) continue;
      for (let i = 0; i < grid.length; i++) {
        const val = grid[i];
        if (val === EMPTY_PIXEL) continue;
        let hex: string | null = null;
        if ((val >>> 24) !== 0) {
          hex = packedToHex(val);
        } else {
          const idx = val - 1;
          if (idx >= 0 && idx < currentPalette.length) {
            hex = normalizeHex(currentPalette[idx]);
          }
        }
        if (hex) {
          colorCounts.set(hex, (colorCounts.get(hex) ?? 0) + 1);
        }
      }
    }
  }

  const topColors = Array.from(colorCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxColors)
    .map(([hex]) => hex);

  if (topColors.length === 0) {
    return { palette: [], indexMap: currentPalette.map((_, i) => i) };
  }

  const sorted = sortPaletteColors(topColors, undefined, 'hue').palette;
  const indexMap = currentPalette.map((oldHex) => {
    const match = findExactOrNearestPaletteMatch(oldHex, sorted);
    return match.nearestIndex >= 0 ? match.nearestIndex : 0;
  });

  return { palette: sorted, indexMap };
}

export function parseGPLWithNames(text: string): {
  name?: string;
  colors: string[];
  names: Record<number, string>;
} {
  const lines = text.split(/\r?\n/);
  const colors: string[] = [];
  const names: Record<number, string> = {};
  let paletteName: string | undefined;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('GIMP Palette')) continue;
    const nameMatch = trimmed.match(/^Name\s*:\s*(.+)$/i);
    if (nameMatch) {
      paletteName = nameMatch[1].trim() || undefined;
      continue;
    }
    if (/^Columns\s*:/i.test(trimmed)) continue;
    const match = trimmed.match(/^(\d+)\s+(\d+)\s+(\d+)(?:\s+(.*))?$/);
    if (!match) continue;
    const r = Number(match[1]);
    const g = Number(match[2]);
    const b = Number(match[3]);
    const idx = colors.length;
    colors.push(rgbToHex(r, g, b));
    const swatchName = match[4]?.trim();
    if (swatchName && swatchName.toLowerCase() !== 'untitled') {
      names[idx] = swatchName;
    }
  }

  return { name: paletteName, colors, names };
}

export function parseHexPalette(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const colors: string[] = [];

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('//')) continue;
    // Paint.NET .txt lines use AARRGGBB hex (8 digits).
    const paintNet = trimmed.match(/^([0-9a-fA-F]{2})([0-9a-fA-F]{6})$/);
    if (paintNet) {
      if (parseInt(paintNet[1], 16) > 0) {
        colors.push(`#${paintNet[2].toLowerCase()}`);
      }
      continue;
    }
    const hexMatch = trimmed.match(/^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/);
    if (hexMatch) {
      colors.push(normalizeHex(`#${hexMatch[1]}`));
    }
  }

  return colors;
}

export function serializeGPL(
  name: string,
  colors: string[],
  paletteNames?: Record<number, string>
): string {
  const lines = [
    'GIMP Palette',
    `Name: ${name || 'Palette'}`,
    'Columns: 8',
    '#',
  ];
  colors.forEach((hex, idx) => {
    const [r, g, b] = hexToRgb(normalizeHex(hex));
    const pad = (n: number) => String(n).padStart(3, ' ');
    const label = paletteNames?.[idx]?.trim() || hex.toUpperCase();
    lines.push(`${pad(r)} ${pad(g)} ${pad(b)}\t${label}`);
  });
  return `${lines.join('\n')}\n`;
}

export function serializeHexPalette(colors: string[]): string {
  return `${colors.map((c) => normalizeHex(c).slice(1)).join('\n')}\n`;
}

export function renderPaletteToPngBlob(
  colors: string[],
  swatchSize = 16
): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (colors.length === 0) {
      resolve(null);
      return;
    }
    const cols = Math.min(16, Math.max(1, colors.length));
    const rows = Math.ceil(colors.length / cols);
    const canvas = document.createElement('canvas');
    canvas.width = cols * swatchSize;
    canvas.height = rows * swatchSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      resolve(null);
      return;
    }
    colors.forEach((hex, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      ctx.fillStyle = normalizeHex(hex);
      ctx.fillRect(col * swatchSize, row * swatchSize, swatchSize, swatchSize);
    });
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}
