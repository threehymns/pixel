import { Layer, ProjectState } from '../types';
import { getLayerParentMap, getLayersContentBounds, isLayerVisible, renderFrameToCanvas } from '../utils';
import { encodeGifAsync } from './asepriteWorkerClient';
import { getFrameDurationMs } from './timelineUtils';
import {
  ExportAreaMode,
  ExportLayerScope,
  ExportResamplingMode,
  GifTimingMode,
  PixelBounds,
  SpriteSheetLayoutMode,
  computeSpriteSheetLayout,
  resolveGifFrameDelayCs,
  resolveSliceBounds,
} from './exportModel';

export * from './exportModel';

export interface ExportFrameOptions {
  state: ProjectState;
  frameIndex: number;
  scale?: number;
  bounds?: PixelBounds;
  layerScope?: ExportLayerScope;
  backgroundColor?: string | null;
  resampling?: ExportResamplingMode;
}

export interface ExportPngOptions {
  state: ProjectState;
  scale?: number;
  frameIndex?: number;
  backgroundColor?: string | null;
}

export interface ExportSpriteSheetOptions {
  state: ProjectState;
  scale?: number;
  layout?: SpriteSheetLayoutMode;
  columns?: number;
  rows?: number;
  borderPadding?: number;
  cellSpacing?: number;
  powerOfTwo?: boolean;
  frameIndices?: number[];
  bounds?: PixelBounds;
  layerScope?: ExportLayerScope;
  resampling?: ExportResamplingMode;
  backgroundColor?: string | null;
}

export interface ExportGifOptions {
  state: ProjectState;
  scale?: number;
  fps?: number;
  timingMode?: GifTimingMode;
  speedMultiplier?: number;
  loop?: number;
  frameIndices?: number[];
  bounds?: PixelBounds;
  layerScope?: ExportLayerScope;
  resampling?: ExportResamplingMode;
  backgroundColor?: string | null;
  transparent?: boolean;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

const collectTargetLayerIds = (
  layers: Layer[],
  seedIds: string[]
): { includeIds: Set<string>; ancestorIds: Set<string> } => {
  const byId = new Map(layers.map((l) => [l.id, l]));
  const includeIds = new Set<string>();
  const ancestorIds = new Set<string>();

  const addDescendants = (parentId: string) => {
    for (const layer of layers) {
      if (layer.parentId === parentId && !includeIds.has(layer.id)) {
        includeIds.add(layer.id);
        if (layer.type === 'group') addDescendants(layer.id);
      }
    }
  };

  for (const id of seedIds) {
    const layer = byId.get(id);
    if (!layer) continue;
    includeIds.add(layer.id);
    if (layer.type === 'group') {
      addDescendants(layer.id);
    }
    let parentId = layer.parentId;
    while (parentId) {
      ancestorIds.add(parentId);
      parentId = byId.get(parentId)?.parentId ?? null;
    }
  }

  return { includeIds, ancestorIds };
};

export const createFilteredProjectState = (
  state: ProjectState,
  layerScope: ExportLayerScope
): ProjectState => {
  if (layerScope === 'visible') return state;
  const seeds =
    layerScope === 'active'
      ? [state.activeLayerId]
      : state.selectedLayerIds.length > 0
        ? state.selectedLayerIds
        : [state.activeLayerId];

  const { includeIds, ancestorIds } = collectTargetLayerIds(state.layers, seeds);
  const filteredLayers = state.layers.map((layer) => {
    if (includeIds.has(layer.id) || ancestorIds.has(layer.id)) {
      return layer.visible ? layer : { ...layer, visible: true };
    }
    return layer.visible ? { ...layer, visible: false } : layer;
  });

  return {
    ...state,
    layers: filteredLayers,
  };
};

export const resolveExportBounds = (
  state: ProjectState,
  options: {
    areaMode: ExportAreaMode;
    frameIndices: number[];
    layerScope: ExportLayerScope;
    sliceId?: string | null;
  }
): PixelBounds => {
  const full: PixelBounds = { x: 0, y: 0, w: state.width, h: state.height };
  if (options.areaMode === 'canvas') return full;

  if (options.areaMode === 'selection') {
    const selBox =
      state.selection && !state.selection.isEmpty ? state.selection.getBoundingBox() : null;
    if (selBox && selBox.w > 0 && selBox.h > 0) {
      return selBox;
    }
    return full;
  }

  if (options.areaMode === 'slice') {
    const slice = state.slices?.find((s) => s.id === options.sliceId) ?? state.slices?.[0];
    const firstFrame = options.frameIndices[0] ?? state.activeFrameIndex;
    if (slice) {
      return resolveSliceBounds(slice, firstFrame, state.width, state.height) ?? full;
    }
    return full;
  }

  const filtered = createFilteredProjectState(state, options.layerScope);
  const parentMap = getLayerParentMap(filtered.layers);
  const visibleLayerIds = filtered.layers
    .filter((l) => l.type !== 'group' && isLayerVisible(l, filtered.layers, parentMap))
    .map((l) => l.id);

  if (visibleLayerIds.length === 0) return full;

  const targetFrames =
    options.frameIndices.length > 0 ? options.frameIndices : [state.activeFrameIndex];
  let minX = state.width;
  let minY = state.height;
  let maxX = -1;
  let maxY = -1;

  for (const frameIdx of targetFrames) {
    const frame = filtered.frames[frameIdx];
    if (!frame) continue;
    const b = getLayersContentBounds(frame.layerData, visibleLayerIds, state.width, state.height);
    if (!b) continue;
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w - 1 > maxX) maxX = b.x + b.w - 1;
    if (b.y + b.h - 1 > maxY) maxY = b.y + b.h - 1;
  }

  if (maxX < minX || maxY < minY) return full;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
};

const configureCanvasResampling = (
  ctx: CanvasRenderingContext2D,
  resampling: ExportResamplingMode
) => {
  if (resampling === 'smooth') {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
  } else {
    ctx.imageSmoothingEnabled = false;
  }
};

export const renderExportFrameCanvas = (options: ExportFrameOptions): HTMLCanvasElement => {
  const {
    state,
    frameIndex,
    scale = 1,
    bounds,
    layerScope = 'visible',
    backgroundColor,
    resampling = 'nearest',
  } = options;

  const filteredState = createFilteredProjectState(state, layerScope);
  const rawCanvas = renderFrameToCanvas(filteredState, frameIndex);
  const crop: PixelBounds = bounds ?? { x: 0, y: 0, w: state.width, h: state.height };
  const hasSolidBg = Boolean(backgroundColor && backgroundColor !== 'transparent');
  const isFullCanvas =
    crop.x === 0 && crop.y === 0 && crop.w === state.width && crop.h === state.height;

  if (scale === 1 && !hasSolidBg && isFullCanvas) {
    return rawCanvas;
  }

  const targetW = Math.max(1, Math.round(crop.w * scale));
  const targetH = Math.max(1, Math.round(crop.h * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawCanvas;

  configureCanvasResampling(ctx, resampling);

  if (hasSolidBg && backgroundColor) {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, targetW, targetH);
  }

  ctx.drawImage(rawCanvas, crop.x, crop.y, crop.w, crop.h, 0, 0, targetW, targetH);
  rawCanvas.width = 0;
  rawCanvas.height = 0;
  return canvas;
};

export const renderScaledFrameCanvas = (
  state: ProjectState,
  frameIndex: number,
  scale: number = 1,
  backgroundColor?: string | null
): HTMLCanvasElement =>
  renderExportFrameCanvas({
    state,
    frameIndex,
    scale,
    backgroundColor,
    resampling: 'nearest',
  });

export const renderCustomSpriteSheetCanvas = (
  options: ExportSpriteSheetOptions
): HTMLCanvasElement => {
  const {
    state,
    scale = 1,
    layout: layoutMode,
    columns,
    rows,
    borderPadding = 0,
    cellSpacing = 0,
    powerOfTwo = false,
    frameIndices,
    bounds,
    layerScope = 'visible',
    resampling = 'nearest',
    backgroundColor,
  } = options;

  const targetFrames =
    frameIndices && frameIndices.length > 0 ? frameIndices : state.frames.map((_, i) => i);
  const crop: PixelBounds = bounds ?? { x: 0, y: 0, w: state.width, h: state.height };
  const resolvedLayoutMode: SpriteSheetLayoutMode =
    layoutMode ?? (columns && columns > 0 ? 'columns' : 'horizontal');

  const sheetLayout = computeSpriteSheetLayout({
    frameIndices: targetFrames,
    frameDurationsMs: targetFrames.map((idx) => getFrameDurationMs(state.frames[idx])),
    cellWidth: Math.max(1, Math.round(crop.w * scale)),
    cellHeight: Math.max(1, Math.round(crop.h * scale)),
    layout: resolvedLayoutMode,
    columns,
    rows,
    borderPadding,
    cellSpacing,
    powerOfTwo,
  });

  const canvas = document.createElement('canvas');
  canvas.width = sheetLayout.sheetWidth;
  canvas.height = sheetLayout.sheetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  configureCanvasResampling(ctx, resampling);

  if (backgroundColor && backgroundColor !== 'transparent') {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  const filteredState = createFilteredProjectState(state, layerScope);

  for (const cell of sheetLayout.cells) {
    const rawFrameCanvas = renderFrameToCanvas(filteredState, cell.frameIndex);
    ctx.drawImage(
      rawFrameCanvas,
      crop.x,
      crop.y,
      crop.w,
      crop.h,
      cell.x,
      cell.y,
      cell.w,
      cell.h
    );
    rawFrameCanvas.width = 0;
    rawFrameCanvas.height = 0;
  }

  return canvas;
};

export const generateGifBlob = async (options: ExportGifOptions): Promise<Blob> => {
  const {
    state,
    scale = 1,
    fps = 10,
    timingMode = 'timeline',
    speedMultiplier = 1,
    loop = 0,
    frameIndices,
    bounds,
    layerScope = 'visible',
    resampling = 'nearest',
    backgroundColor,
    transparent = true,
    onProgress,
    signal,
  } = options;

  const assertNotAborted = () => {
    if (signal?.aborted) {
      throw new DOMException('GIF export cancelled', 'AbortError');
    }
  };
  assertNotAborted();

  const targetFrames =
    frameIndices && frameIndices.length > 0 ? frameIndices : state.frames.map((_, i) => i);
  const crop: PixelBounds = bounds ?? { x: 0, y: 0, w: state.width, h: state.height };
  const width = Math.max(1, Math.round(crop.w * scale));
  const height = Math.max(1, Math.round(crop.h * scale));
  const allowTransparency = transparent && (!backgroundColor || backgroundColor === 'transparent');

  const scaledCanvas = document.createElement('canvas');
  scaledCanvas.width = width;
  scaledCanvas.height = height;
  const ctx = scaledCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Unable to create 2D canvas context for GIF export');
  }
  configureCanvasResampling(ctx, resampling);

  const filteredState = createFilteredProjectState(state, layerScope);
  const workerFrames: Array<{ rgba: Uint8Array; delayCentiseconds: number }> = [];

  try {
    for (let f = 0; f < targetFrames.length; f++) {
      assertNotAborted();
      const frameIdx = targetFrames[f];
      const frame = state.frames[frameIdx];
      const rawCanvas = renderFrameToCanvas(filteredState, frameIdx);

      ctx.clearRect(0, 0, width, height);
      if (backgroundColor && backgroundColor !== 'transparent') {
        ctx.fillStyle = backgroundColor;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(rawCanvas, crop.x, crop.y, crop.w, crop.h, 0, 0, width, height);
      rawCanvas.width = 0;
      rawCanvas.height = 0;

      const imgData = ctx.getImageData(0, 0, width, height).data;
      const rgbaBytes = new Uint8Array(imgData.buffer, imgData.byteOffset, imgData.byteLength);

      const frameDelayCentiseconds = resolveGifFrameDelayCs({
        frameDurationMs: frame?.duration,
        timingMode,
        fps,
        speedMultiplier,
      });

      workerFrames.push({
        rgba: rgbaBytes,
        delayCentiseconds: frameDelayCentiseconds,
      });

      if (onProgress) {
        onProgress(Math.round(((f + 1) / targetFrames.length) * 20));
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  } finally {
    scaledCanvas.width = 0;
    scaledCanvas.height = 0;
  }

  assertNotAborted();
  const gifBytes = await encodeGifAsync(
    width,
    height,
    workerFrames,
    loop,
    allowTransparency,
    onProgress ? (pct) => onProgress(20 + Math.round(pct * 0.8)) : undefined
  );
  assertNotAborted();

  return new Blob([gifBytes.buffer as ArrayBuffer], { type: 'image/gif' });
};

export interface CanvasPixelStats {
  hasAnyTransparent: boolean;
  hasSemiTransparent: boolean;
  uniqueOpaqueColors: number;
  capped: boolean;
}

export const inspectCanvasPixels = (
  canvas: HTMLCanvasElement,
  colorCap = 256,
  maxSamples = 262_144
): CanvasPixelStats => {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width <= 0 || canvas.height <= 0) {
    return {
      hasAnyTransparent: false,
      hasSemiTransparent: false,
      uniqueOpaqueColors: 0,
      capped: false,
    };
  }
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const totalPixels = canvas.width * canvas.height;
  const stride = Math.max(1, Math.ceil(totalPixels / maxSamples));
  const seen = new Set<number>();
  let hasAnyTransparent = false;
  let hasSemiTransparent = false;
  let capped = false;

  for (let i = 0; i < totalPixels; i += stride) {
    const p = i * 4;
    const a = data[p + 3];
    if (a === 0) {
      hasAnyTransparent = true;
    } else if (a < 255) {
      hasAnyTransparent = true;
      hasSemiTransparent = true;
    }
    if (a > 0 && !capped) {
      const rgb = (data[p] << 16) | (data[p + 1] << 8) | data[p + 2];
      seen.add(rgb);
      if (seen.size > colorCap) {
        capped = true;
      }
    }
    if (hasAnyTransparent && hasSemiTransparent && capped) break;
  }

  return {
    hasAnyTransparent,
    hasSemiTransparent,
    uniqueOpaqueColors: capped ? colorCap : seen.size,
    capped,
  };
};

export const applyBinaryAlphaToCanvas = (canvas: HTMLCanvasElement, threshold = 128): void => {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width <= 0 || canvas.height <= 0) return;
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imageData.data;
  for (let p = 3; p < d.length; p += 4) {
    d[p] = d[p] < threshold ? 0 : 255;
  }
  ctx.putImageData(imageData, 0, 0);
};

export const isAbortError = (err: unknown): boolean =>
  err instanceof DOMException
    ? err.name === 'AbortError'
    : err instanceof Error && err.name === 'AbortError';

export const canvasToBlob = (
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/webp' | 'image/jpeg',
  quality?: number
): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`Browser failed to encode ${mimeType} image.`));
          return;
        }
        resolve(blob);
      },
      mimeType,
      mimeType === 'image/png' ? undefined : quality
    );
  });

export const copyCanvasPngToClipboard = async (canvas: HTMLCanvasElement): Promise<void> => {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    throw new Error('Clipboard image copy is not supported in this browser.');
  }
  const blob = await canvasToBlob(canvas, 'image/png');
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
};

export const copyTextToClipboard = async (text: string): Promise<void> => {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    throw new Error('Clipboard text copy is not supported in this browser.');
  }
  await navigator.clipboard.writeText(text);
};

export const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const downloadTextFile = (
  content: string,
  filename: string,
  mimeType = 'application/json;charset=utf-8'
) => {
  const blob = new Blob([content], { type: mimeType });
  downloadBlob(blob, filename);
};
