import { PixelGrid, ProjectState } from '../types';
import { createPixelGrid, isLittleEndian, setPixelGridHasContent } from './pixelBuffer';
import { decodeImageFileAsync } from './asepriteWorkerClient';

export interface PendingLayerBitmap {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  file: File;
  hydratedGrid: PixelGrid | null;
  released: boolean;
  closed: boolean;
  bitmapClosed: boolean;
  hydrationStarted: boolean;
  seedCleanupTimer: number | null;
  onHydrated?: (hydrated: PixelGrid) => void;
  notified: boolean;
}

// Placeholder (zero-length) PixelGrid -> pending ImageBitmap entry
const pendingBitmapByPlaceholder = new WeakMap<PixelGrid, PendingLayerBitmap>();

// Hydrated PixelGrid -> original placeholder PixelGrid whose ImageBitmap was already drawn to layerCanvasCache
const placeholderByHydratedGrid = new WeakMap<PixelGrid, PixelGrid>();

// Hydrated PixelGrid -> entry whose GPU ImageBitmap is still open for fast GPU-to-GPU seeding into layerCanvasCache
const seedEntryByHydratedGrid = new WeakMap<PixelGrid, PendingLayerBitmap>();

const SEED_BITMAP_CLEANUP_MS = 15_000;

function closeEntryBitmap(entry: PendingLayerBitmap): void {
  if (entry.seedCleanupTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(entry.seedCleanupTimer);
    entry.seedCleanupTimer = null;
  }
  if (entry.bitmapClosed) return;
  entry.bitmapClosed = true;
  try {
    entry.bitmap.close();
  } catch {
    // Ignore already-closed bitmap
  }
}

function notifyHydrated(entry: PendingLayerBitmap, hydrated: PixelGrid): void {
  if (entry.notified || entry.closed) return;
  const cb = entry.onHydrated;
  if (!cb) return;
  entry.notified = true;
  entry.onHydrated = undefined;
  queueMicrotask(() => {
    if (!entry.closed) {
      cb(hydrated);
    }
  });
}

function finalizeHydration(
  placeholder: PixelGrid,
  entry: PendingLayerBitmap,
  hydrated: PixelGrid
): PixelGrid {
  entry.hydratedGrid = hydrated;
  entry.released = true;
  placeholderByHydratedGrid.set(hydrated, placeholder);

  // Keep entry.bitmap open briefly so Canvas can GPU-blit it into layerCanvasCache
  // (1-2 ms GPU copy instead of 33 MB CPU->GPU putImageData + mipmap rebuild),
  // with an automatic safety timeout if the tab is never rendered.
  if (!entry.closed && !entry.bitmapClosed) {
    seedEntryByHydratedGrid.set(hydrated, entry);
    if (typeof window !== 'undefined' && entry.seedCleanupTimer === null) {
      entry.seedCleanupTimer = window.setTimeout(() => {
        entry.seedCleanupTimer = null;
        closeEntryBitmap(entry);
      }, SEED_BITMAP_CLEANUP_MS);
    }
  } else {
    closeEntryBitmap(entry);
  }

  notifyHydrated(entry, hydrated);
  return hydrated;
}

function extractBitmapToPixelGridSync(
  bitmap: ImageBitmap,
  width: number,
  height: number
): PixelGrid {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    const empty = createPixelGrid(width * height);
    setPixelGridHasContent(empty, false);
    return empty;
  }
  ctx.drawImage(bitmap, 0, 0);
  const imageData = ctx.getImageData(0, 0, width, height);
  canvas.width = 0;
  canvas.height = 0;

  const raw = imageData.data;
  const pixelCount = width * height;
  let hasContent = false;
  if (isLittleEndian && raw.byteOffset === 0 && raw.byteLength === raw.buffer.byteLength) {
    const u32 = new Uint32Array(raw.buffer);
    for (let i = 0; i < pixelCount; i++) {
      const val = u32[i];
      if ((val >>> 24) === 0) {
        u32[i] = 0;
      } else {
        hasContent = true;
      }
    }
    setPixelGridHasContent(u32, hasContent);
    return u32;
  }

  const pixels = createPixelGrid(pixelCount);
  for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
    const a = raw[p + 3];
    if (a !== 0) {
      pixels[i] = ((a << 24) | (raw[p + 2] << 16) | (raw[p + 1] << 8) | raw[p]) >>> 0;
      hasContent = true;
    }
  }
  setPixelGridHasContent(pixels, hasContent);
  return pixels;
}

/**
 * Creates a lightweight 0-byte placeholder PixelGrid backed by an already-decoded ImageBitmap.
 * Canvas and thumbnail renderers draw the GPU-ready ImageBitmap directly with zero readback,
 * while background worker hydration populates the full Uint32Array off the main thread.
 */
export function createPendingBitmapGrid(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  file: File
): PixelGrid {
  const placeholder = new Uint32Array(0);
  pendingBitmapByPlaceholder.set(placeholder, {
    bitmap,
    width,
    height,
    file,
    hydratedGrid: null,
    released: false,
    closed: false,
    bitmapClosed: false,
    hydrationStarted: false,
    seedCleanupTimer: null,
    notified: false,
  });
  return placeholder;
}

export function getPendingLayerBitmap(grid: PixelGrid | null | undefined): PendingLayerBitmap | null {
  if (!grid || grid.length !== 0) return null;
  const entry = pendingBitmapByPlaceholder.get(grid);
  if (!entry || entry.released || entry.closed || entry.bitmapClosed) return null;
  return entry;
}

/**
 * Returns the still-open GPU ImageBitmap for a recently hydrated PixelGrid so Canvas can
 * seed its per-layer GPU canvas via drawImage() instead of a 33 MB CPU->GPU putImageData.
 * Call releaseHydratedSeedBitmap(grid) immediately after blitting.
 */
export function getHydratedSeedBitmap(grid: PixelGrid | null | undefined): ImageBitmap | null {
  if (!grid || grid.length === 0) return null;
  const entry = seedEntryByHydratedGrid.get(grid);
  if (!entry || entry.closed || entry.bitmapClosed) return null;
  return entry.bitmap;
}

export function releaseHydratedSeedBitmap(grid: PixelGrid | null | undefined): void {
  if (!grid || grid.length === 0) return;
  const entry = seedEntryByHydratedGrid.get(grid);
  if (!entry) return;
  seedEntryByHydratedGrid.delete(grid);
  closeEntryBitmap(entry);
}

/**
 * Checks whether a hydrated PixelGrid came directly from a placeholder whose ImageBitmap
 * was already painted into a layer canvas cache (allowing Canvas to skip putImageData).
 */
export function isHydratedReplacementFor(
  hydratedGrid: PixelGrid,
  previousCachedGrid: PixelGrid | null
): boolean {
  if (!previousCachedGrid) return false;
  return placeholderByHydratedGrid.get(hydratedGrid) === previousCachedGrid;
}

/**
 * Returns the real PixelGrid for a layer. If the layer is still backed by a pending ImageBitmap
 * (e.g. user clicked a tool in the first ~250ms after opening a 4K photo), synchronously hydrates
 * it on demand so no tool or export ever sees empty pixels.
 */
export function resolveHydratedPixelGrid(grid: PixelGrid | null | undefined): PixelGrid | null {
  if (!grid) return null;
  if (grid.length > 0) return grid;

  const entry = pendingBitmapByPlaceholder.get(grid);
  if (!entry) return grid;
  if (entry.hydratedGrid) {
    notifyHydrated(entry, entry.hydratedGrid);
    return entry.hydratedGrid;
  }
  if (entry.released || entry.closed || entry.bitmapClosed) {
    return createPixelGrid(entry.width * entry.height);
  }

  const hydrated = extractBitmapToPixelGridSync(entry.bitmap, entry.width, entry.height);
  return finalizeHydration(grid, entry, hydrated);
}

/**
 * Ensures every layer in a ProjectState has a hydrated PixelGrid (synchronously if still pending).
 */
export function ensureProjectHydrated(state: ProjectState): ProjectState {
  let anyChanged = false;
  const nextFrames = state.frames.map((frame) => {
    let frameChanged = false;
    let nextLayerData: Record<string, PixelGrid> | null = null;
    for (const layerId in frame.layerData) {
      const grid = frame.layerData[layerId];
      if (grid && grid.length === 0 && pendingBitmapByPlaceholder.has(grid)) {
        const hydrated = resolveHydratedPixelGrid(grid);
        if (hydrated && hydrated !== grid) {
          if (!nextLayerData) nextLayerData = { ...frame.layerData };
          nextLayerData[layerId] = hydrated;
          frameChanged = true;
          anyChanged = true;
        }
      }
    }
    return frameChanged && nextLayerData ? { ...frame, layerData: nextLayerData } : frame;
  });
  return anyChanged ? { ...state, frames: nextFrames } : state;
}

let samplePixelCanvas: HTMLCanvasElement | null = null;
let samplePixelCtx: CanvasRenderingContext2D | null = null;

/**
 * Samples a single pixel from an unhydrated PendingLayerBitmap using a 1x1 canvas
 * without triggering a full 33 MB CPU readback (e.g. for Eyedropper on a 4K photo).
 * Returns null if the grid is not a pending bitmap.
 */
export function samplePendingBitmapPixel(
  grid: PixelGrid | null | undefined,
  x: number,
  y: number
): number | null {
  const entry = getPendingLayerBitmap(grid);
  if (!entry) return null;
  if (x < 0 || y < 0 || x >= entry.width || y >= entry.height) return 0;

  if (!samplePixelCanvas) {
    samplePixelCanvas = document.createElement('canvas');
    samplePixelCanvas.width = 1;
    samplePixelCanvas.height = 1;
    samplePixelCtx = samplePixelCanvas.getContext('2d', { willReadFrequently: true });
  }
  const ctx = samplePixelCtx;
  if (!ctx) return null;
  ctx.clearRect(0, 0, 1, 1);
  ctx.drawImage(entry.bitmap, x, y, 1, 1, 0, 0, 1, 1);
  const d = ctx.getImageData(0, 0, 1, 1).data;
  const a = d[3];
  if (a === 0) return 0;
  return (((a << 24) | (d[2] << 16) | (d[1] << 8) | d[0]) >>> 0);
}

/**
 * Registers lazy on-demand hydration callbacks for any pending ImageBitmap layers
 * WITHOUT triggering an immediate second file decode or 33 MB CPU readback on open.
 */
export function registerProjectHydrationCallback(
  state: ProjectState,
  onHydrated: (frameIndex: number, layerId: string, placeholder: PixelGrid, hydrated: PixelGrid) => void
): void {
  for (let fIdx = 0; fIdx < state.frames.length; fIdx++) {
    const frame = state.frames[fIdx];
    for (const layerId in frame.layerData) {
      const placeholder = frame.layerData[layerId];
      if (!placeholder || placeholder.length !== 0) continue;
      const entry = pendingBitmapByPlaceholder.get(placeholder);
      if (!entry || entry.closed) continue;

      entry.onHydrated = (hydrated) => onHydrated(fIdx, layerId, placeholder, hydrated);
      if (entry.hydratedGrid) {
        notifyHydrated(entry, entry.hydratedGrid);
      }
    }
  }
}

/**
 * Kicks off off-main-thread CPU pixel extraction for any pending ImageBitmap layers in a newly opened project.
 * Calls onHydrated with the hydrated PixelGrid once ready (if not already hydrated or released).
 */
export function startBackgroundProjectHydration(
  state: ProjectState,
  onHydrated: (frameIndex: number, layerId: string, placeholder: PixelGrid, hydrated: PixelGrid) => void
): void {
  for (let fIdx = 0; fIdx < state.frames.length; fIdx++) {
    const frame = state.frames[fIdx];
    for (const layerId in frame.layerData) {
      const placeholder = frame.layerData[layerId];
      if (!placeholder || placeholder.length !== 0) continue;
      const entry = pendingBitmapByPlaceholder.get(placeholder);
      if (!entry || entry.closed) continue;

      entry.onHydrated = (hydrated) => onHydrated(fIdx, layerId, placeholder, hydrated);

      if (entry.hydratedGrid) {
        notifyHydrated(entry, entry.hydratedGrid);
        continue;
      }
      if (entry.released || entry.hydrationStarted) continue;
      entry.hydrationStarted = true;

      decodeImageFileAsync(entry.file)
        .then((decoded) => {
          if (entry.closed) return;
          if (entry.hydratedGrid) {
            notifyHydrated(entry, entry.hydratedGrid);
            return;
          }
          if (entry.released) return;
          const hydrated = decoded
            ? decoded.pixels
            : extractBitmapToPixelGridSync(entry.bitmap, entry.width, entry.height);
          finalizeHydration(placeholder, entry, hydrated);
        })
        .catch(() => {
          if (entry.closed) return;
          if (entry.hydratedGrid) {
            notifyHydrated(entry, entry.hydratedGrid);
            return;
          }
          if (entry.released || entry.bitmapClosed) return;
          const hydrated = extractBitmapToPixelGridSync(entry.bitmap, entry.width, entry.height);
          finalizeHydration(placeholder, entry, hydrated);
        });
    }
  }
}

/**
 * Registers immediate sync-fallback callbacks on open, then schedules off-main-thread
 * worker hydration once the initial paint settles (via delay + requestIdleCallback).
 * Eliminates the 150-400ms first-click freeze on opened 4K photos without slowing initial paint.
 */
export function scheduleBackgroundProjectHydration(
  state: ProjectState,
  onHydrated: (frameIndex: number, layerId: string, placeholder: PixelGrid, hydrated: PixelGrid) => void,
  delayMs: number = 250
): () => void {
  registerProjectHydrationCallback(state, onHydrated);

  let cancelled = false;
  let timerId: number | null = null;
  let idleId: number | null = null;

  const kickOff = () => {
    if (cancelled) return;
    startBackgroundProjectHydration(state, onHydrated);
  };

  if (typeof window !== 'undefined') {
    timerId = window.setTimeout(() => {
      timerId = null;
      if (cancelled) return;
      const ric = (window as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      }).requestIdleCallback;
      if (typeof ric === 'function') {
        idleId = ric(() => {
          idleId = null;
          kickOff();
        }, { timeout: 1000 });
      } else {
        kickOff();
      }
    }, delayMs);
  } else {
    kickOff();
  }

  return () => {
    cancelled = true;
    if (timerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(timerId);
      timerId = null;
    }
    if (idleId !== null && typeof window !== 'undefined') {
      const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (typeof cic === 'function') {
        cic(idleId);
      }
      idleId = null;
    }
  };
}

/**
 * Releases any still-pending or seed ImageBitmaps when a project is closed.
 */
export function releasePendingProjectBitmaps(state: ProjectState): void {
  for (let fIdx = 0; fIdx < state.frames.length; fIdx++) {
    const layerData = state.frames[fIdx].layerData;
    for (const layerId in layerData) {
      const grid = layerData[layerId];
      if (!grid) continue;
      if (grid.length === 0) {
        const entry = pendingBitmapByPlaceholder.get(grid);
        if (entry) {
          entry.closed = true;
          entry.onHydrated = undefined;
          entry.released = true;
          closeEntryBitmap(entry);
        }
      } else {
        const seedEntry = seedEntryByHydratedGrid.get(grid);
        if (seedEntry) {
          seedEntry.closed = true;
          seedEntry.onHydrated = undefined;
          seedEntryByHydratedGrid.delete(grid);
          closeEntryBitmap(seedEntry);
        }
      }
    }
  }
}
