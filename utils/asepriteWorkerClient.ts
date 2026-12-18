import { ColorMode, Frame, Layer, PixelGrid, ProjectState } from '../types';
import type {
  AsepriteEncodeInput,
  AsepriteCompressionLevel,
} from './aseprite';
import {
  extractRectPatch,
  getPixelGridDeltaEntry,
  markPixelGridDelta,
} from './pixelBuffer';
import { convertFramesColorMode } from './colorMode';
import type { OutlineOptions, OutlineOutputMode } from './outline';
import { SelectionMask } from './selectionMask';
import type { WorkerGridPatch } from './aseprite.worker';

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (err: unknown) => void;
  onProgress?: (percent: number) => void;
}

interface WorkerCachedCelMeta {
  width: number;
  height: number;
  pxLen: number;
  compressedKey: string;
  compressedLevel: number;
  paletteSig: string;
}

const WORKER_MAX_CEL_CACHE_ENTRIES = 48;
const WORKER_MIN_DELTA_GRID_PIXELS = 262_144;
const WORKER_MAX_DELTA_AREA_RATIO = 0.35;

let workerInstance: Worker | null = null;
let workerFailed = false;
let nextRequestId = 1;
let nextGridId = 1;
const pending = new Map<number, PendingRequest>();
const gridIdMap = new WeakMap<PixelGrid, number>();
// Mirrors the worker's bounded LRU cel cache so unchanged 33MB PixelGrids are never re-cloned across postMessage
const knownWorkerCelCache = new Map<number, WorkerCachedCelMeta>();
// Mirrors the worker's bounded raw PixelGrid cache so small dirty-rect edits send KB patches instead of 33MB clones
const knownWorkerRawGridIds = new Set<number>();

function getGridId(grid: PixelGrid): number {
  let id = gridIdMap.get(grid);
  if (id === undefined) {
    id = nextGridId++;
    gridIdMap.set(grid, id);
  }
  return id;
}

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (workerInstance) return workerInstance;

  try {
    const w = new Worker(new URL('./aseprite.worker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (event: MessageEvent<any>) => {
      const {
        id,
        ok,
        progress,
        buffer,
        state,
        decodedImage,
        cachedGridIds,
        cachedRawGridIds,
        convertedLayers,
        outlineLayers,
        error,
      } = event.data || {};
      const req = pending.get(id);
      if (!req) return;
      if (progress !== undefined && ok === undefined) {
        req.onProgress?.(progress);
        return;
      }
      pending.delete(id);
      if (!ok) {
        req.reject(new Error(error || 'Aseprite worker error'));
      } else if (decodedImage !== undefined) {
        req.resolve({
          width: decodedImage.width,
          height: decodedImage.height,
          pixels: new Uint32Array(decodedImage.buffer),
        });
      } else if (convertedLayers !== undefined) {
        req.resolve(convertedLayers);
      } else if (outlineLayers !== undefined) {
        req.resolve(outlineLayers);
      } else if (buffer !== undefined) {
        if (Array.isArray(cachedGridIds)) {
          const validIds = new Set<number>(cachedGridIds);
          for (const key of knownWorkerCelCache.keys()) {
            if (!validIds.has(key)) {
              knownWorkerCelCache.delete(key);
            }
          }
        }
        if (Array.isArray(cachedRawGridIds)) {
          knownWorkerRawGridIds.clear();
          for (let i = 0; i < cachedRawGridIds.length; i++) {
            knownWorkerRawGridIds.add(cachedRawGridIds[i]);
          }
        }
        req.resolve(new Uint8Array(buffer));
      } else {
        req.resolve(state);
      }
    };
    w.onerror = (err) => {
      console.warn('Aseprite worker encountered an error, falling back to main thread:', err);
      workerFailed = true;
      workerInstance = null;
      knownWorkerCelCache.clear();
      knownWorkerRawGridIds.clear();
      const errObj = new Error('Aseprite worker failed');
      pending.forEach((req) => req.reject(errObj));
      pending.clear();
    };
    workerInstance = w;
    return w;
  } catch (err) {
    console.warn('Unable to spawn Aseprite worker, using main thread:', err);
    workerFailed = true;
    return null;
  }
}

function buildCloneableEncodePayload(
  state: AsepriteEncodeInput,
  compressionLevel: AsepriteCompressionLevel
): {
  payload: AsepriteEncodeInput;
  frameGridIds: Record<string, number>[];
  gridPatches: WorkerGridPatch[];
  transferables: Transferable[];
  newlyCachedEntries: { gridId: number; meta: WorkerCachedCelMeta }[];
} {
  const effectivePalette =
    state.palette && state.palette.length > 0 ? state.palette : ['#000000', '#ffffff'];
  const paletteSig = effectivePalette.join(',');
  const isIndexed = state.colorMode === 'indexed';
  const effectiveTransparentIndex =
    state.transparentIndex !== undefined && state.transparentIndex >= 0
      ? state.transparentIndex
      : isIndexed
        ? effectivePalette.length <= 255
          ? 255
          : 0
        : 0;
  const compressedKey = `${isIndexed ? 1 : 0}:${effectiveTransparentIndex}`;

  const frameGridIds: Record<string, number>[] = [];
  const gridPatches: WorkerGridPatch[] = [];
  const transferables: Transferable[] = [];
  const newlyCachedEntries: { gridId: number; meta: WorkerCachedCelMeta }[] = [];
  const sentGridIdsInThisCall = new Set<number>();

  const frames = state.frames.map((frame, frameIdx) => {
    const filteredLayerData: Record<string, PixelGrid> = {};
    const gridIdsForFrame: Record<string, number> = {};

    for (const layerId in frame.layerData) {
      const grid = frame.layerData[layerId];
      if (!grid) continue;
      const gId = getGridId(grid);
      gridIdsForFrame[layerId] = gId;

      const existingMeta = knownWorkerCelCache.get(gId);
      const isWorkerCacheHit = Boolean(
        existingMeta &&
          existingMeta.width === state.width &&
          existingMeta.height === state.height &&
          existingMeta.pxLen === grid.length &&
          existingMeta.compressedKey === compressedKey &&
          existingMeta.compressedLevel >= compressionLevel &&
          existingMeta.paletteSig === paletteSig
      );

      if (isWorkerCacheHit) {
        knownWorkerCelCache.delete(gId);
        knownWorkerCelCache.set(gId, existingMeta!);
        continue;
      }

      if (sentGridIdsInThisCall.has(gId)) {
        continue;
      }

      // Delta-patch fast path: if worker already holds the parent raw 33 MB PixelGrid and
      // only a small dirty rect changed, extract & transfer just the KB dirty rect patch.
      let usedDeltaPatch = false;
      if (grid.length >= WORKER_MIN_DELTA_GRID_PIXELS) {
        const delta = getPixelGridDeltaEntry(grid);
        if (delta && delta.from.length === grid.length) {
          const baseId = gridIdMap.get(delta.from);
          const rectArea = delta.rect.w * delta.rect.h;
          if (
            baseId !== undefined &&
            knownWorkerRawGridIds.has(baseId) &&
            rectArea > 0 &&
            rectArea <= grid.length * WORKER_MAX_DELTA_AREA_RATIO
          ) {
            const patchData = extractRectPatch(
              grid,
              state.width,
              delta.rect.x,
              delta.rect.y,
              delta.rect.w,
              delta.rect.h
            );
            gridPatches.push({
              baseGridId: baseId,
              newGridId: gId,
              frameIndex: frameIdx,
              layerId,
              width: state.width,
              x: delta.rect.x,
              y: delta.rect.y,
              w: delta.rect.w,
              h: delta.rect.h,
              data: patchData,
            });
            transferables.push(patchData.buffer as ArrayBuffer);
            usedDeltaPatch = true;
          }
        }
      }

      sentGridIdsInThisCall.add(gId);
      if (!usedDeltaPatch) {
        filteredLayerData[layerId] = grid;
      }
      newlyCachedEntries.push({
        gridId: gId,
        meta: {
          width: state.width,
          height: state.height,
          pxLen: grid.length,
          compressedKey,
          compressedLevel: compressionLevel,
          paletteSig,
        },
      });
    }

    frameGridIds.push(gridIdsForFrame);
    return {
      id: frame.id,
      duration: frame.duration,
      layerData: filteredLayerData,
    };
  });

  return {
    payload: {
      width: state.width,
      height: state.height,
      colorMode: state.colorMode,
      palette: state.palette,
      paletteNames: state.paletteNames,
      layers: state.layers,
      frames,
      tags: state.tags,
      slices: state.slices,
      tilesets: state.tilesets,
      externalFiles: state.externalFiles,
      colorProfile: state.colorProfile,
      transparentIndex: state.transparentIndex,
      grid: state.grid,
      pixelRatio: state.pixelRatio,
      userData: state.userData,
    },
    frameGridIds,
    gridPatches,
    transferables,
    newlyCachedEntries,
  };
}

/**
 * Encodes a ProjectState to Aseprite binary off the main thread via Web Worker.
 * Tracks worker-cached cels by grid identity and transfers tiny dirty-rect patches for
 * modified 4K layers instead of structured-cloning 33 MB across postMessage.
 */
export async function encodeAsepriteAsync(
  state: AsepriteEncodeInput,
  options?: { compressionLevel?: AsepriteCompressionLevel }
): Promise<Uint8Array> {
  const compressionLevel: AsepriteCompressionLevel = options?.compressionLevel ?? 6;
  const worker = getWorker();
  if (!worker) {
    const { encodeAseprite } = await import('./aseprite');
    return encodeAseprite(state, { compressionLevel });
  }

  const id = nextRequestId++;
  const { payload, frameGridIds, gridPatches, transferables, newlyCachedEntries } =
    buildCloneableEncodePayload(state, compressionLevel);

  for (let i = 0; i < newlyCachedEntries.length; i++) {
    const { gridId, meta } = newlyCachedEntries[i];
    knownWorkerCelCache.delete(gridId);
    knownWorkerCelCache.set(gridId, meta);
    while (knownWorkerCelCache.size > WORKER_MAX_CEL_CACHE_ENTRIES) {
      const oldestKey = knownWorkerCelCache.keys().next().value;
      if (oldestKey === undefined) break;
      knownWorkerCelCache.delete(oldestKey);
    }
  }

  try {
    return await new Promise<Uint8Array>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage(
        {
          id,
          type: 'encode',
          payload,
          compressionLevel,
          frameGridIds,
          gridPatches: gridPatches.length > 0 ? gridPatches : undefined,
        },
        transferables
      );
    });
  } catch {
    knownWorkerCelCache.clear();
    knownWorkerRawGridIds.clear();
    const { encodeAseprite } = await import('./aseprite');
    return encodeAseprite(state, { compressionLevel });
  }
}

/**
 * Parses an Aseprite binary buffer off the main thread via Web Worker.
 */
export async function parseAsepriteAsync(
  buffer: ArrayBuffer,
  filename = 'imported',
  options?: { transfer?: boolean }
): Promise<ProjectState> {
  const worker = getWorker();
  if (!worker) {
    const { parseAseprite } = await import('./aseprite');
    return parseAseprite(buffer, filename);
  }

  const id = nextRequestId++;
  const workerBuffer = options?.transfer ? buffer : buffer.slice(0);

  try {
    return await new Promise<ProjectState>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, type: 'parse', buffer: workerBuffer, filename }, [workerBuffer]);
    });
  } catch {
    if (options?.transfer) {
      throw new Error('Failed to parse Aseprite buffer in worker');
    }
    const { parseAseprite } = await import('./aseprite');
    return parseAseprite(buffer, filename);
  }
}

/**
 * Decodes an image file (PNG/JPEG/WebP/etc.) off the main thread using createImageBitmap + OffscreenCanvas.
 */
export async function decodeImageFileAsync(
  file: Blob
): Promise<{ width: number; height: number; pixels: PixelGrid } | null> {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const worker = getWorker();
  if (!worker) return null;

  const id = nextRequestId++;
  try {
    return await new Promise<{ width: number; height: number; pixels: PixelGrid }>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, type: 'decode-image', file });
    });
  } catch {
    return null;
  }
}

/**
 * Encodes RGBA frame buffers into an animated GIF off the main thread using 5-bit histogram quantization.
 */
export async function encodeGifAsync(
  width: number,
  height: number,
  frames: Array<{ rgba: Uint8Array; delayCentiseconds: number }>,
  loop: number,
  allowTransparency: boolean,
  onProgress?: (percent: number) => void
): Promise<Uint8Array> {
  const worker = getWorker();
  if (!worker) {
    const { encodeGifFromRgbaFrames } = await import('./gifEncoder');
    return encodeGifFromRgbaFrames(width, height, frames, loop, allowTransparency, onProgress);
  }

  const id = nextRequestId++;
  const transferables: Transferable[] = [];
  const workerFrames = frames.map((f) => {
    const exactBuf =
      f.rgba.byteOffset === 0 && f.rgba.byteLength === f.rgba.buffer.byteLength
        ? (f.rgba.buffer as ArrayBuffer)
        : f.rgba.slice().buffer;
    transferables.push(exactBuf);
    return { buffer: exactBuf, delayCentiseconds: f.delayCentiseconds };
  });

  try {
    return await new Promise<Uint8Array>((resolve, reject) => {
      pending.set(id, { resolve, reject, onProgress });
      worker.postMessage(
        {
          id,
          type: 'encode-gif',
          width,
          height,
          frames: workerFrames,
          loop,
          allowTransparency,
        },
        transferables
      );
    });
  } catch {
    const { encodeGifFromRgbaFrames } = await import('./gifEncoder');
    return encodeGifFromRgbaFrames(width, height, frames, loop, allowTransparency, onProgress);
  }
}

/**
 * Converts all project frames between RGBA and Indexed color modes off the main thread for large canvases.
 */
export async function convertFramesColorModeAsync(
  frames: Frame[],
  width: number,
  height: number,
  targetMode: ColorMode,
  palette: string[],
  ditheringEnabled: boolean
): Promise<Frame[]> {
  if (targetMode === 'indexed' && palette.length === 0) return frames;
  const totalPixels = width * height;
  const worker = totalPixels >= 262_144 ? getWorker() : null;
  if (!worker) {
    return convertFramesColorMode(frames, width, height, targetMode, palette, ditheringEnabled);
  }

  const layersToConvert: Array<{ frameIndex: number; layerId: string; pixels: Uint32Array }> = [];
  for (let f = 0; f < frames.length; f++) {
    const ld = frames[f].layerData;
    for (const lid in ld) {
      const grid = ld[lid];
      if (grid && grid.length > 0) {
        layersToConvert.push({ frameIndex: f, layerId: lid, pixels: grid });
      }
    }
  }
  if (layersToConvert.length === 0) return frames;

  const id = nextRequestId++;
  try {
    const converted: Array<{ frameIndex: number; layerId: string; buffer: ArrayBuffer }> =
      await new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        worker.postMessage({
          id,
          type: 'convert-color-mode',
          width,
          height,
          targetMode,
          palette,
          ditheringEnabled,
          layers: layersToConvert,
        });
      });

    const byFrame = new Map<number, Record<string, PixelGrid>>();
    for (let i = 0; i < converted.length; i++) {
      const item = converted[i];
      let map = byFrame.get(item.frameIndex);
      if (!map) {
        map = { ...frames[item.frameIndex].layerData };
        byFrame.set(item.frameIndex, map);
      }
      map[item.layerId] = new Uint32Array(item.buffer);
    }

    return frames.map((f, idx) => {
      const updated = byFrame.get(idx);
      return updated ? { ...f, layerData: updated } : f;
    });
  } catch {
    return convertFramesColorMode(frames, width, height, targetMode, palette, ditheringEnabled);
  }
}

/**
 * Applies Outline FX off the main thread for large canvases (>= 256K px) using O(W*H) BFS.
 */
export async function applyOutlineEffectAsync(
  state: ProjectState,
  options: OutlineOptions
): Promise<{ newState: ProjectState; actionSummary: string }> {
  const { width, height, activeLayerId, activeFrameIndex, frames, layers, colorMode, palette, selection } = state;
  const totalPixels = width * height;
  const worker = totalPixels >= 262_144 ? getWorker() : null;
  if (!worker) {
    const { applyOutlineEffect } = await import('./outline');
    return applyOutlineEffect(state, options);
  }

  const framesToProcess =
    options.targetFrames === 'all' ? frames.map((_, i) => i) : [activeFrameIndex];
  const workerLayers: Array<{ frameIndex: number; sourceGrid: Uint32Array }> = [];
  for (let i = 0; i < framesToProcess.length; i++) {
    const fIdx = framesToProcess[i];
    const sourceGrid = frames[fIdx]?.layerData[activeLayerId];
    if (sourceGrid && sourceGrid.length > 0) {
      workerLayers.push({ frameIndex: fIdx, sourceGrid });
    }
  }

  if (workerLayers.length === 0) {
    const { applyOutlineEffect } = await import('./outline');
    return applyOutlineEffect(state, options);
  }

  const outputMode: OutlineOutputMode = options.targetLayer === 'new' ? 'outline-only' : 'combined';
  const selectionBits = selection && selection.size > 0 ? selection.getBits() : null;
  const selectionSize = selection ? selection.size : 0;

  const id = nextRequestId++;
  try {
    const results: Array<{
      frameIndex: number;
      buffer: ArrayBuffer;
      dirtyRect: { x: number; y: number; w: number; h: number } | null;
      outlineMaskBits: ArrayBuffer | null;
      outlineMaskSize: number;
    }> = await new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({
        id,
        type: 'outline',
        width,
        height,
        options,
        colorMode,
        palette,
        outputMode,
        selectionBits,
        selectionSize,
        layers: workerLayers,
      });
    });

    const activeLayer = layers.find((l) => l.id === activeLayerId);
    const activeLayerName = activeLayer?.name || 'Layer';
    const newLayers = [...layers];
    let newActiveLayerId = activeLayerId;
    let targetLayerId = activeLayerId;

    if (options.targetLayer === 'new') {
      const newId = `layer-outline-${Date.now()}`;
      const baseName = `${activeLayerName} Outline`;
      let name = baseName;
      let counter = 1;
      while (newLayers.some((l) => l.name === name)) {
        name = `${baseName} ${counter++}`;
      }
      const activeIdx = layers.findIndex((l) => l.id === activeLayerId);
      const insertIdx = options.placement === 'outside' ? Math.max(0, activeIdx) : activeIdx + 1;
      const newLayer: Layer = {
        id: newId,
        name,
        visible: true,
        locked: false,
        opacity: 100,
        blendMode: 'normal',
        childLevel: activeLayer?.childLevel ?? 0,
        parentId: activeLayer?.parentId ?? null,
      };
      newLayers.splice(insertIdx, 0, newLayer);
      targetLayerId = newId;
      newActiveLayerId = newId;
    }

    const resultByFrame = new Map<number, (typeof results)[number]>();
    for (let i = 0; i < results.length; i++) {
      resultByFrame.set(results[i].frameIndex, results[i]);
    }

    let expandedSelection: SelectionMask | null = selection ? selection.clone() : null;
    const newFrames: Frame[] = frames.map((frame, fIdx) => {
      const res = resultByFrame.get(fIdx);
      if (!res) return frame;
      const nextGrid = new Uint32Array(res.buffer);
      if (options.targetLayer === 'active' && res.dirtyRect) {
        markPixelGridDelta(nextGrid, frame.layerData[activeLayerId], res.dirtyRect);
      }
      if (expandedSelection && res.outlineMaskBits && res.outlineMaskSize > 0) {
        const mask = new SelectionMask(width, height, {
          bits: new Uint32Array(res.outlineMaskBits),
          size: res.outlineMaskSize,
        });
        expandedSelection = expandedSelection.union(mask);
      }
      return {
        ...frame,
        layerData: {
          ...frame.layerData,
          [targetLayerId]: nextGrid,
        },
      };
    });

    const placementLabel = options.placement.charAt(0).toUpperCase() + options.placement.slice(1);
    const actionSummary = `Outline (${placementLabel}, ${options.thickness}px)`;

    return {
      newState: {
        ...state,
        layers: newLayers,
        frames: newFrames,
        activeLayerId: newActiveLayerId,
        selectedLayerIds: [newActiveLayerId],
        selection: expandedSelection && expandedSelection.size > 0 ? expandedSelection : null,
      },
      actionSummary,
    };
  } catch {
    const { applyOutlineEffect } = await import('./outline');
    return applyOutlineEffect(state, options);
  }
}
