import { FrameTag, Layer, Slice } from '../types';
import { buildPlaybackSequence, DEFAULT_FRAME_DURATION_MS } from './timelineUtils';

export type ExportFormat = 'png' | 'webp' | 'jpeg' | 'gif' | 'spritesheet' | 'aseprite';
export type ExportLayerScope = 'visible' | 'active' | 'selected';
export type ExportAreaMode = 'canvas' | 'trim' | 'selection' | 'slice';
export type ExportFrameScope = 'all' | 'current' | 'selected' | 'tag';
export type ExportResamplingMode = 'nearest' | 'smooth';
export type GifTimingMode = 'timeline' | 'fixed-fps';
export type SpriteSheetLayoutMode = 'horizontal' | 'vertical' | 'columns' | 'rows' | 'packed';
export type SpriteSheetJsonFormat = 'hash' | 'array';

export interface PixelBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpriteSheetCell {
  frameIndex: number;
  col: number;
  row: number;
  x: number;
  y: number;
  w: number;
  h: number;
  durationMs: number;
}

export interface SpriteSheetLayout {
  cols: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  sheetWidth: number;
  sheetHeight: number;
  borderPadding: number;
  cellSpacing: number;
  cells: SpriteSheetCell[];
}

export const MAX_EXPORT_EDGE = 16_384;
export const MAX_EXPORT_TOTAL_PIXELS = 67_108_864;

export const nextPowerOfTwo = (value: number): number => {
  const n = Math.max(1, Math.ceil(value));
  let p = 1;
  while (p < n) p *= 2;
  return p;
};

export const sanitizeExportFilename = (raw: string, fallback = 'pixel_art'): string => {
  const cleaned = raw
    .trim()
    .replace(/\.(png|webp|jpe?g|gif|aseprite|ase|json)$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
};

export const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export const getExportExtension = (format: ExportFormat): string => {
  switch (format) {
    case 'webp':
      return '.webp';
    case 'jpeg':
      return '.jpg';
    case 'gif':
      return '.gif';
    case 'aseprite':
      return '.aseprite';
    case 'spritesheet':
    case 'png':
    default:
      return '.png';
  }
};

export const buildExportFilename = (options: {
  baseName: string;
  format: ExportFormat;
  frameCount: number;
  frameIndex?: number;
  tagName?: string | null;
  sliceName?: string | null;
  includeFrameNumber?: boolean;
}): string => {
  const base = sanitizeExportFilename(options.baseName);
  const ext = getExportExtension(options.format);
  const sliceSuffix = options.sliceName
    ? `_${sanitizeExportFilename(options.sliceName, 'slice')}`
    : '';
  const tagSuffix = options.tagName ? `_${sanitizeExportFilename(options.tagName, 'tag')}` : '';

  if (options.format === 'aseprite') {
    return `${base}${ext}`;
  }

  if (options.format === 'spritesheet') {
    return `${base}${tagSuffix}${sliceSuffix}_sheet${ext}`;
  }

  if (options.format === 'gif') {
    return `${base}${tagSuffix}${sliceSuffix}${ext}`;
  }

  const wantsFrameNum =
    options.includeFrameNumber ?? (options.frameCount > 1 && options.frameIndex !== undefined);
  const frameSuffix =
    wantsFrameNum && options.frameIndex !== undefined ? `_f${options.frameIndex + 1}` : '';
  return `${base}${sliceSuffix}${frameSuffix}${ext}`;
};

export const getSidecarJsonFilename = (imageFilename: string): string => {
  const trimmed = imageFilename.trim();
  if (!trimmed) return 'pixel_art.json';
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx > 0) {
    return `${trimmed.slice(0, dotIdx)}.json`;
  }
  return `${trimmed}.json`;
};

export interface GifTimingAnalysis {
  totalMs: number;
  roundedCount: number;
  clampedCount: number;
  effectiveDelaysMs: number[];
}

export const analyzeGifTiming = (options: {
  frameDurationsMs: readonly (number | undefined)[];
  timingMode: GifTimingMode;
  fps: number;
  speedMultiplier?: number;
}): GifTimingAnalysis => {
  const effectiveDelaysMs: number[] = [];
  let totalMs = 0;
  let roundedCount = 0;
  let clampedCount = 0;
  const speed = Math.max(0.1, Math.min(8, options.speedMultiplier ?? 1));

  for (const rawDuration of options.frameDurationsMs) {
    const cs = resolveGifFrameDelayCs({
      frameDurationMs: rawDuration,
      timingMode: options.timingMode,
      fps: options.fps,
      speedMultiplier: speed,
    });
    const quantizedMs = cs * 10;
    effectiveDelaysMs.push(quantizedMs);
    totalMs += quantizedMs;

    const idealMs =
      options.timingMode === 'fixed-fps'
        ? 1000 / Math.max(1, Math.min(50, options.fps))
        : Math.max(10, rawDuration !== undefined && Number.isFinite(rawDuration) ? rawDuration : DEFAULT_FRAME_DURATION_MS) / speed;

    if (idealMs < 19.5) {
      clampedCount++;
    } else if (Math.abs(idealMs - quantizedMs) >= 1) {
      roundedCount++;
    }
  }

  return { totalMs, roundedCount, clampedCount, effectiveDelaysMs };
};

export const computeExportSavingsPercent = (
  baselineBytes: number | null,
  encodedBytes: number | null
): number | null => {
  if (
    baselineBytes === null ||
    encodedBytes === null ||
    !Number.isFinite(baselineBytes) ||
    !Number.isFinite(encodedBytes) ||
    baselineBytes <= 0
  ) {
    return null;
  }
  return Math.round(((encodedBytes - baselineBytes) / baselineBytes) * 100);
};

export const formatSavingsLabel = (
  baselineBytes: number | null,
  encodedBytes: number | null
): string | null => {
  const delta = computeExportSavingsPercent(baselineBytes, encodedBytes);
  if (delta === null) return null;
  if (delta === 0) return '0%';
  return delta < 0 ? `−${Math.abs(delta)}%` : `+${delta}%`;
};

export const resolveExportFrameIndices = (options: {
  frameCount: number;
  scope: ExportFrameScope;
  activeFrameIndex: number;
  selectedFrameIndices?: number[];
  tags?: FrameTag[];
  tagId?: string | null;
  applyTagDirection?: boolean;
}): number[] => {
  const count = Math.max(0, options.frameCount);
  if (count === 0) return [];
  const safeActive = Math.max(0, Math.min(count - 1, options.activeFrameIndex));

  if (options.scope === 'current') {
    return [safeActive];
  }

  if (options.scope === 'selected') {
    const valid = Array.from(
      new Set((options.selectedFrameIndices ?? []).filter((idx) => idx >= 0 && idx < count))
    ).sort((a, b) => a - b);
    return valid.length > 0 ? valid : [safeActive];
  }

  if (options.scope === 'tag' && options.tags && options.tags.length > 0) {
    const tag = options.tags.find((t) => t.id === options.tagId) ?? options.tags[0];
    if (tag) {
      if (options.applyTagDirection) {
        return buildPlaybackSequence(count, tag);
      }
      const from = Math.max(0, Math.min(count - 1, tag.from));
      const to = Math.max(from, Math.min(count - 1, tag.to));
      const range: number[] = [];
      for (let i = from; i <= to; i++) range.push(i);
      return range;
    }
  }

  const all: number[] = [];
  for (let i = 0; i < count; i++) all.push(i);
  return all;
};

export const resolveGifFrameDelayCs = (options: {
  frameDurationMs?: number;
  timingMode: GifTimingMode;
  fps: number;
  speedMultiplier?: number;
}): number => {
  // Browsers throttle GIF delays < 2cs (20ms) to 100ms, so clamp at 2cs minimum.
  if (options.timingMode === 'fixed-fps') {
    const safeFps = Math.max(1, Math.min(50, options.fps));
    return Math.max(2, Math.round(100 / safeFps));
  }
  const baseMs =
    options.frameDurationMs !== undefined && Number.isFinite(options.frameDurationMs)
      ? Math.max(10, options.frameDurationMs)
      : DEFAULT_FRAME_DURATION_MS;
  const speed = Math.max(0.1, Math.min(8, options.speedMultiplier ?? 1));
  return Math.max(2, Math.round(baseMs / speed / 10));
};

export const computeSpriteSheetLayout = (options: {
  frameIndices: number[];
  frameDurationsMs?: number[];
  cellWidth: number;
  cellHeight: number;
  layout: SpriteSheetLayoutMode;
  columns?: number;
  rows?: number;
  borderPadding?: number;
  cellSpacing?: number;
  powerOfTwo?: boolean;
}): SpriteSheetLayout => {
  const frames = options.frameIndices.length > 0 ? options.frameIndices : [0];
  const count = frames.length;
  const cellW = Math.max(1, Math.round(options.cellWidth));
  const cellH = Math.max(1, Math.round(options.cellHeight));
  const borderPadding = Math.max(0, Math.round(options.borderPadding ?? 0));
  const cellSpacing = Math.max(0, Math.round(options.cellSpacing ?? 0));

  let cols = count;
  let rows = 1;

  switch (options.layout) {
    case 'vertical':
      cols = 1;
      rows = count;
      break;
    case 'columns':
      cols = Math.max(1, Math.min(count, Math.round(options.columns ?? 4)));
      rows = Math.ceil(count / cols);
      break;
    case 'rows':
      rows = Math.max(1, Math.min(count, Math.round(options.rows ?? 2)));
      cols = Math.ceil(count / rows);
      break;
    case 'packed': {
      let bestCols = 1;
      let bestScore = Number.POSITIVE_INFINITY;
      for (let c = 1; c <= count; c++) {
        const r = Math.ceil(count / c);
        const w = borderPadding * 2 + c * cellW + Math.max(0, c - 1) * cellSpacing;
        const h = borderPadding * 2 + r * cellH + Math.max(0, r - 1) * cellSpacing;
        const finalW = options.powerOfTwo ? nextPowerOfTwo(w) : w;
        const finalH = options.powerOfTwo ? nextPowerOfTwo(h) : h;
        const area = finalW * finalH;
        const aspectPenalty = Math.max(finalW / finalH, finalH / finalW);
        const score = area * (1 + (aspectPenalty - 1) * 0.15);
        if (score < bestScore) {
          bestScore = score;
          bestCols = c;
        }
      }
      cols = bestCols;
      rows = Math.ceil(count / cols);
      break;
    }
    case 'horizontal':
    default:
      cols = count;
      rows = 1;
      break;
  }

  const rawWidth = borderPadding * 2 + cols * cellW + Math.max(0, cols - 1) * cellSpacing;
  const rawHeight = borderPadding * 2 + rows * cellH + Math.max(0, rows - 1) * cellSpacing;
  const sheetWidth = options.powerOfTwo ? nextPowerOfTwo(rawWidth) : rawWidth;
  const sheetHeight = options.powerOfTwo ? nextPowerOfTwo(rawHeight) : rawHeight;

  const cells: SpriteSheetCell[] = frames.map((frameIndex, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return {
      frameIndex,
      col,
      row,
      x: borderPadding + col * (cellW + cellSpacing),
      y: borderPadding + row * (cellH + cellSpacing),
      w: cellW,
      h: cellH,
      durationMs: options.frameDurationsMs?.[i] ?? DEFAULT_FRAME_DURATION_MS,
    };
  });

  return {
    cols,
    rows,
    cellWidth: cellW,
    cellHeight: cellH,
    sheetWidth,
    sheetHeight,
    borderPadding,
    cellSpacing,
    cells,
  };
};

export const computeMaxSafeExportScale = (
  width: number,
  height: number,
  cols: number = 1,
  rows: number = 1,
  maxAllowedScale: number = 32,
  borderPadding: number = 0,
  cellSpacing: number = 0,
  powerOfTwo: boolean = false
): number => {
  const safeCols = Math.max(1, cols);
  const safeRows = Math.max(1, rows);
  const safeMax = Math.max(1, Math.floor(maxAllowedScale));
  const padX =
    Math.max(0, borderPadding) * 2 + Math.max(0, safeCols - 1) * Math.max(0, cellSpacing);
  const padY =
    Math.max(0, borderPadding) * 2 + Math.max(0, safeRows - 1) * Math.max(0, cellSpacing);
  const baseW = Math.max(1, width * safeCols);
  const baseH = Math.max(1, height * safeRows);

  if (powerOfTwo) {
    for (let s = safeMax; s >= 1; s--) {
      const sheetW = nextPowerOfTwo(baseW * s + padX);
      const sheetH = nextPowerOfTwo(baseH * s + padY);
      if (
        sheetW <= MAX_EXPORT_EDGE &&
        sheetH <= MAX_EXPORT_EDGE &&
        sheetW * sheetH <= MAX_EXPORT_TOTAL_PIXELS
      ) {
        return s;
      }
    }
    return 1;
  }

  const availW = Math.max(1, MAX_EXPORT_EDGE - padX);
  const availH = Math.max(1, MAX_EXPORT_EDGE - padY);
  const byEdgeW = Math.floor(availW / baseW);
  const byEdgeH = Math.floor(availH / baseH);
  const byArea = Math.floor(Math.sqrt(MAX_EXPORT_TOTAL_PIXELS / (baseW * baseH)));
  return Math.max(1, Math.min(safeMax, byEdgeW, byEdgeH, byArea));
};

export const generateSpriteSheetJson = (options: {
  imageFilename: string;
  layout: SpriteSheetLayout;
  scale: number;
  sourceBounds: PixelBounds;
  canvasWidth: number;
  canvasHeight: number;
  jsonFormat: SpriteSheetJsonFormat;
  colorMode?: 'rgba' | 'indexed';
  tags?: FrameTag[];
  layers?: Layer[];
  slices?: Slice[];
  baseName: string;
}): string => {
  const {
    imageFilename,
    layout,
    scale,
    sourceBounds,
    canvasWidth,
    canvasHeight,
    jsonFormat,
    colorMode,
    tags,
    layers,
    slices,
    baseName,
  } = options;

  const trimmed =
    sourceBounds.x !== 0 ||
    sourceBounds.y !== 0 ||
    sourceBounds.w !== canvasWidth ||
    sourceBounds.h !== canvasHeight;

  const cleanBase = sanitizeExportFilename(baseName);
  const frameEntries = layout.cells.map((cell) => ({
    filename: `${cleanBase} ${cell.frameIndex}.png`,
    frame: { x: cell.x, y: cell.y, w: cell.w, h: cell.h },
    rotated: false,
    trimmed,
    spriteSourceSize: {
      x: sourceBounds.x * scale,
      y: sourceBounds.y * scale,
      w: sourceBounds.w * scale,
      h: sourceBounds.h * scale,
    },
    sourceSize: {
      w: canvasWidth * scale,
      h: canvasHeight * scale,
    },
    duration: cell.durationMs,
  }));

  const framesField =
    jsonFormat === 'array'
      ? frameEntries
      : Object.fromEntries(frameEntries.map(({ filename, ...rest }) => [filename, rest]));

  const origToSeq = new Map<number, number[]>();
  layout.cells.forEach((cell, idx) => {
    const list = origToSeq.get(cell.frameIndex) ?? [];
    list.push(idx);
    origToSeq.set(cell.frameIndex, list);
  });

  const frameTags = (tags ?? [])
    .map((tag) => {
      const mapped: number[] = [];
      for (let f = tag.from; f <= tag.to; f++) {
        const positions = origToSeq.get(f);
        if (positions) mapped.push(...positions);
      }
      if (mapped.length === 0) return null;
      return {
        name: tag.name,
        from: Math.min(...mapped),
        to: Math.max(...mapped),
        direction: tag.direction ?? 'forward',
        ...(tag.color ? { color: tag.color } : {}),
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const layerMeta = (layers ?? []).map((layer) => ({
    name: layer.name,
    opacity: Math.round((layer.opacity / 100) * 255),
    blendMode: layer.blendMode,
  }));

  const sliceMeta = (slices ?? []).map((slice) => ({
    name: slice.name,
    ...(slice.color ? { color: slice.color } : {}),
    keys: slice.keys.map((key) => ({
      frame: key.frameIndex ?? key.frame ?? 0,
      bounds: {
        x: (key.x - sourceBounds.x) * scale,
        y: (key.y - sourceBounds.y) * scale,
        w: key.w * scale,
        h: key.h * scale,
      },
      ...(key.center
        ? {
            center: {
              x: key.center.x * scale,
              y: key.center.y * scale,
              w: key.center.w * scale,
              h: key.center.h * scale,
            },
          }
        : {}),
      ...(key.pivot
        ? {
            pivot: {
              x: key.pivot.x * scale,
              y: key.pivot.y * scale,
            },
          }
        : {}),
    })),
  }));

  return JSON.stringify(
    {
      frames: framesField,
      meta: {
        app: 'PixelForge Studio',
        version: '1.0',
        image: imageFilename,
        format: colorMode === 'indexed' ? 'I8' : 'RGBA8888',
        size: { w: layout.sheetWidth, h: layout.sheetHeight },
        scale: String(scale),
        frameTags,
        layers: layerMeta,
        slices: sliceMeta,
      },
    },
    null,
    2
  );
};

export const resolveSliceBounds = (
  slice: Slice,
  frameIndex: number,
  canvasWidth: number,
  canvasHeight: number
): PixelBounds | null => {
  if (!slice.keys || slice.keys.length === 0) return null;
  let chosen = slice.keys[0];
  for (const key of slice.keys) {
    const keyFrame = key.frameIndex ?? key.frame ?? 0;
    const chosenFrame = chosen.frameIndex ?? chosen.frame ?? 0;
    if (keyFrame <= frameIndex && keyFrame >= chosenFrame) {
      chosen = key;
    }
  }
  const x = Math.max(0, Math.min(canvasWidth - 1, Math.round(chosen.x)));
  const y = Math.max(0, Math.min(canvasHeight - 1, Math.round(chosen.y)));
  const x2 = Math.max(x + 1, Math.min(canvasWidth, Math.round(chosen.x + chosen.w)));
  const y2 = Math.max(y + 1, Math.min(canvasHeight, Math.round(chosen.y + chosen.h)));
  return { x, y, w: x2 - x, h: y2 - y };
};
