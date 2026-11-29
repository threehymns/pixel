import {
  encodeAseprite,
  parseAseprite,
  precompressLargeCelsInCache,
  AsepriteEncodeInput,
  AsepriteCompressionLevel,
  CachedEncodedCel,
} from './aseprite';
import { applyRectPatch, isLittleEndian } from './pixelBuffer';
import { encodeGifFromRgbaFrames } from './gifEncoder';
import { convertLayerColorMode } from './colorMode';
import { processOutlineGrid, OutlineOptions, OutlineOutputMode } from './outline';
import { SelectionMask } from './selectionMask';
import { ColorMode } from '../types';

const WORKER_MAX_CEL_CACHE_ENTRIES = 48;
const WORKER_MAX_CEL_CACHE_BYTES = 96 * 1024 * 1024; // 96 MB compressed cel cache cap
const workerCelCache = new Map<number, CachedEncodedCel>();

// Bounded LRU of recent raw large PixelGrids (>= 256K px) so autosave only transfers
// tiny dirty-rect patches instead of structured-cloning 33 MB on every edit.
const WORKER_MAX_RAW_GRID_ENTRIES = 4;
const WORKER_MAX_RAW_GRID_BYTES = 136 * 1024 * 1024; // ~4 full 4K RGBA buffers
const RAW_GRID_MIN_PIXELS = 262_144;
const workerRawGridCache = new Map<number, Uint32Array>();

function storeRawGridInCache(gridId: number, grid: Uint32Array): void {
  if (grid.length < RAW_GRID_MIN_PIXELS || grid.byteLength > WORKER_MAX_RAW_GRID_BYTES) return;
  workerRawGridCache.delete(gridId);
  workerRawGridCache.set(gridId, grid);

  let totalBytes = 0;
  workerRawGridCache.forEach((g) => {
    totalBytes += g.byteLength;
  });

  while (
    workerRawGridCache.size > WORKER_MAX_RAW_GRID_ENTRIES ||
    (totalBytes > WORKER_MAX_RAW_GRID_BYTES && workerRawGridCache.size > 1)
  ) {
    const oldest = workerRawGridCache.entries().next().value;
    if (!oldest) break;
    workerRawGridCache.delete(oldest[0]);
    totalBytes -= oldest[1].byteLength;
  }
}

export interface WorkerGridPatch {
  baseGridId: number;
  newGridId: number;
  frameIndex: number;
  layerId: string;
  width: number;
  x: number;
  y: number;
  w: number;
  h: number;
  data: Uint32Array;
}

type WorkerRequest =
  | {
      id: number;
      type: 'encode';
      payload: AsepriteEncodeInput;
      compressionLevel?: AsepriteCompressionLevel;
      frameGridIds?: Record<string, number>[];
      gridPatches?: WorkerGridPatch[];
    }
  | {
      id: number;
      type: 'parse';
      buffer: ArrayBuffer;
      filename: string;
    }
  | {
      id: number;
      type: 'decode-image';
      file: Blob;
    }
  | {
      id: number;
      type: 'encode-gif';
      width: number;
      height: number;
      frames: Array<{ buffer: ArrayBuffer; delayCentiseconds: number }>;
      loop: number;
      allowTransparency: boolean;
    }
  | {
      id: number;
      type: 'convert-color-mode';
      width: number;
      height: number;
      targetMode: ColorMode;
      palette: string[];
      ditheringEnabled: boolean;
      layers: Array<{ frameIndex: number; layerId: string; pixels: Uint32Array }>;
    }
  | {
      id: number;
      type: 'outline';
      width: number;
      height: number;
      options: OutlineOptions;
      colorMode: ColorMode;
      palette: string[];
      outputMode: OutlineOutputMode;
      selectionBits: Uint32Array | null;
      selectionSize: number;
      layers: Array<{ frameIndex: number; sourceGrid: Uint32Array }>;
    };

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'encode') {
      // Reconstruct any dirty-rect patched large cels from workerRawGridCache
      if (msg.gridPatches && msg.gridPatches.length > 0) {
        const reconstructedByNewId = new Map<number, Uint32Array>();
        for (let i = 0; i < msg.gridPatches.length; i++) {
          const patch = msg.gridPatches[i];
          let nextGrid = reconstructedByNewId.get(patch.newGridId);
          if (!nextGrid) {
            const base = workerRawGridCache.get(patch.baseGridId);
            if (!base) {
              throw new Error(`Missing base raw grid ${patch.baseGridId} in worker cache`);
            }
            nextGrid = new Uint32Array(base);
            applyRectPatch(nextGrid, patch.width, patch.x, patch.y, patch.w, patch.h, patch.data);
            reconstructedByNewId.set(patch.newGridId, nextGrid);
            storeRawGridInCache(patch.newGridId, nextGrid);
          }
          const targetFrame = msg.payload.frames[patch.frameIndex];
          if (targetFrame) {
            targetFrame.layerData[patch.layerId] = nextGrid;
          }
        }
      }

      // Cache any freshly sent large raw grids for future delta-patch autosaves
      if (msg.frameGridIds) {
        for (let f = 0; f < msg.payload.frames.length; f++) {
          const ld = msg.payload.frames[f].layerData;
          const gIds = msg.frameGridIds[f];
          if (!gIds) continue;
          for (const lid in ld) {
            const grid = ld[lid];
            const gId = gIds[lid];
            if (grid && gId !== undefined && grid.length >= RAW_GRID_MIN_PIXELS) {
              storeRawGridInCache(gId, grid);
            }
          }
        }
      }

      const encodeOpts = {
        compressionLevel: msg.compressionLevel,
        frameGridIds: msg.frameGridIds,
        externalCelCache: workerCelCache,
        maxExternalCacheEntries: WORKER_MAX_CEL_CACHE_ENTRIES,
        maxExternalCacheBytes: WORKER_MAX_CEL_CACHE_BYTES,
      };
      await precompressLargeCelsInCache(msg.payload, encodeOpts);
      const encoded = encodeAseprite(msg.payload, encodeOpts);
      const exactBuffer =
        encoded.byteOffset === 0 && encoded.byteLength === encoded.buffer.byteLength
          ? (encoded.buffer as ArrayBuffer)
          : encoded.slice().buffer;
      const cachedGridIds = Array.from(workerCelCache.keys());
      const cachedRawGridIds = Array.from(workerRawGridCache.keys());
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, buffer: exactBuffer, cachedGridIds, cachedRawGridIds },
        [exactBuffer]
      );
    } else if (msg.type === 'parse') {
      const state = await parseAseprite(msg.buffer, msg.filename);
      const transferables: Transferable[] = [];
      const seenBuffers = new Set<ArrayBufferLike>();
      for (let f = 0; f < state.frames.length; f++) {
        const layerData = state.frames[f].layerData;
        for (const key in layerData) {
          const grid = layerData[key];
          if (grid && grid.buffer && !seenBuffers.has(grid.buffer)) {
            seenBuffers.add(grid.buffer);
            transferables.push(grid.buffer as ArrayBuffer);
          }
        }
      }
      if (state.tilesets) {
        for (const ts of state.tilesets) {
          if (ts.pixels && ts.pixels.buffer && !seenBuffers.has(ts.pixels.buffer)) {
            seenBuffers.add(ts.pixels.buffer);
            transferables.push(ts.pixels.buffer as ArrayBuffer);
          }
        }
      }
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, state },
        transferables
      );
    } else if (msg.type === 'decode-image') {
      if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
        throw new Error('OffscreenCanvas decode not supported in worker');
      }
      const bitmap = await createImageBitmap(msg.file);
      let width = 0;
      let height = 0;
      let imageData: ImageData;
      try {
        width = bitmap.width;
        height = bitmap.height;
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Failed to get OffscreenCanvas 2d context');
        ctx.drawImage(bitmap, 0, 0);
        imageData = ctx.getImageData(0, 0, width, height);
      } finally {
        bitmap.close();
      }

      const raw = imageData.data;
      const pixelCount = width * height;
      let outBuffer: ArrayBuffer;

      if (isLittleEndian && raw.byteOffset === 0 && raw.byteLength === raw.buffer.byteLength) {
        const u32 = new Uint32Array(raw.buffer);
        for (let i = 0; i < pixelCount; i++) {
          if ((u32[i] >>> 24) === 0) {
            u32[i] = 0;
          }
        }
        outBuffer = raw.buffer as ArrayBuffer;
      } else {
        const pixels = new Uint32Array(pixelCount);
        for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
          const a = raw[p + 3];
          if (a !== 0) {
            pixels[i] = ((a << 24) | (raw[p + 2] << 16) | (raw[p + 1] << 8) | raw[p]) >>> 0;
          }
        }
        outBuffer = pixels.buffer as ArrayBuffer;
      }

      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, decodedImage: { width, height, buffer: outBuffer } },
        [outBuffer]
      );
    } else if (msg.type === 'encode-gif') {
      const gifFrames = msg.frames.map((f) => ({
        rgba: new Uint8Array(f.buffer),
        delayCentiseconds: f.delayCentiseconds,
      }));
      const gifBytes = encodeGifFromRgbaFrames(
        msg.width,
        msg.height,
        gifFrames,
        msg.loop,
        msg.allowTransparency,
        (percent) => {
          (self as unknown as Worker).postMessage({ id: msg.id, progress: percent });
        }
      );
      const exactBuffer =
        gifBytes.byteOffset === 0 && gifBytes.byteLength === gifBytes.buffer.byteLength
          ? (gifBytes.buffer as ArrayBuffer)
          : gifBytes.slice().buffer;
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, buffer: exactBuffer },
        [exactBuffer]
      );
    } else if (msg.type === 'convert-color-mode') {
      const transferables: Transferable[] = [];
      const results: Array<{ frameIndex: number; layerId: string; buffer: ArrayBuffer }> = [];
      for (let i = 0; i < msg.layers.length; i++) {
        const item = msg.layers[i];
        const converted = convertLayerColorMode(
          item.pixels,
          msg.width,
          msg.height,
          msg.targetMode,
          msg.palette,
          msg.ditheringEnabled
        );
        const exactBuf =
          converted.byteOffset === 0 && converted.byteLength === converted.buffer.byteLength
            ? (converted.buffer as ArrayBuffer)
            : converted.slice().buffer;
        transferables.push(exactBuf);
        results.push({
          frameIndex: item.frameIndex,
          layerId: item.layerId,
          buffer: exactBuf,
        });
      }
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, convertedLayers: results },
        transferables
      );
    } else if (msg.type === 'outline') {
      const selection =
        msg.selectionBits && msg.selectionSize > 0
          ? new SelectionMask(msg.width, msg.height, {
              bits: msg.selectionBits,
              size: msg.selectionSize,
            })
          : null;

      const transferables: Transferable[] = [];
      const results: Array<{
        frameIndex: number;
        buffer: ArrayBuffer;
        dirtyRect: { x: number; y: number; w: number; h: number } | null;
        outlineMaskBits: ArrayBuffer | null;
        outlineMaskSize: number;
      }> = [];

      for (let i = 0; i < msg.layers.length; i++) {
        const item = msg.layers[i];
        const out = processOutlineGrid(
          item.sourceGrid,
          msg.width,
          msg.height,
          msg.options,
          msg.colorMode,
          msg.palette,
          selection,
          msg.outputMode
        );
        const targetGrid = msg.outputMode === 'outline-only' ? out.outlineOnlyPixels : out.resultPixels;
        const exactBuf =
          targetGrid.byteOffset === 0 && targetGrid.byteLength === targetGrid.buffer.byteLength
            ? (targetGrid.buffer as ArrayBuffer)
            : targetGrid.slice().buffer;
        transferables.push(exactBuf);

        let maskBuf: ArrayBuffer | null = null;
        let maskSize = 0;
        if (out.outlineMask && out.outlineMask.size > 0) {
          const bits = out.outlineMask.getBits();
          maskBuf =
            bits.byteOffset === 0 && bits.byteLength === bits.buffer.byteLength
              ? (bits.buffer as ArrayBuffer)
              : bits.slice().buffer;
          maskSize = out.outlineMask.size;
          transferables.push(maskBuf);
        }

        results.push({
          frameIndex: item.frameIndex,
          buffer: exactBuf,
          dirtyRect: out.dirtyRect,
          outlineMaskBits: maskBuf,
          outlineMaskSize: maskSize,
        });
      }

      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, outlineLayers: results },
        transferables
      );
    }
  } catch (err) {
    (self as unknown as Worker).postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
