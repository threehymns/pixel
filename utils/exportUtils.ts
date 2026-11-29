import { ProjectState } from '../types';
import { renderFrameToCanvas } from '../utils';
import { encodeGifAsync } from './asepriteWorkerClient';

export interface ExportPngOptions {
  state: ProjectState;
  scale?: number;
  frameIndex?: number;
  backgroundColor?: string | null;
}

export interface ExportSpriteSheetOptions {
  state: ProjectState;
  scale?: number;
  columns?: number;
  frameIndices?: number[];
  backgroundColor?: string | null;
}

export interface ExportGifOptions {
  state: ProjectState;
  scale?: number;
  fps?: number;
  loop?: number; // 0 = infinite
  frameIndices?: number[];
  backgroundColor?: string | null;
  transparent?: boolean;
  onProgress?: (percent: number) => void;
}

export const MAX_EXPORT_EDGE = 16_384;
export const MAX_EXPORT_TOTAL_PIXELS = 67_108_864; // 64 MP safety ceiling (~256 MB RGBA)

export const computeMaxSafeExportScale = (
  width: number,
  height: number,
  cols: number = 1,
  rows: number = 1,
  maxAllowedScale: number = 32
): number => {
  const baseW = Math.max(1, width * Math.max(1, cols));
  const baseH = Math.max(1, height * Math.max(1, rows));
  const byEdgeW = Math.floor(MAX_EXPORT_EDGE / baseW);
  const byEdgeH = Math.floor(MAX_EXPORT_EDGE / baseH);
  const byArea = Math.floor(Math.sqrt(MAX_EXPORT_TOTAL_PIXELS / (baseW * baseH)));
  return Math.max(1, Math.min(maxAllowedScale, byEdgeW, byEdgeH, byArea));
};

export const renderScaledFrameCanvas = (
  state: ProjectState,
  frameIndex: number,
  scale: number = 1,
  backgroundColor?: string | null
): HTMLCanvasElement => {
  const rawCanvas = renderFrameToCanvas(state, frameIndex);
  const hasSolidBg = Boolean(backgroundColor && backgroundColor !== 'transparent');

  // Avoid allocating and blitting a duplicate 4K canvas at 1x with transparent background
  if (scale === 1 && !hasSolidBg) {
    return rawCanvas;
  }

  const targetW = state.width * scale;
  const targetH = state.height * scale;

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawCanvas;

  ctx.imageSmoothingEnabled = false;

  if (hasSolidBg && backgroundColor) {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, targetW, targetH);
  }

  ctx.drawImage(rawCanvas, 0, 0, state.width, state.height, 0, 0, targetW, targetH);
  rawCanvas.width = 0;
  rawCanvas.height = 0;
  return canvas;
};

export const renderCustomSpriteSheetCanvas = (options: ExportSpriteSheetOptions): HTMLCanvasElement => {
  const { state, scale = 1, columns, frameIndices, backgroundColor } = options;
  const targetFrames = frameIndices && frameIndices.length > 0
    ? frameIndices
    : state.frames.map((_, i) => i);

  const cols = columns && columns > 0 ? columns : targetFrames.length;
  const rows = Math.ceil(targetFrames.length / cols);

  const frameW = state.width * scale;
  const frameH = state.height * scale;

  const canvas = document.createElement('canvas');
  canvas.width = cols * frameW;
  canvas.height = rows * frameH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = false;

  if (backgroundColor && backgroundColor !== 'transparent') {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  targetFrames.forEach((frameIdx, i) => {
    const rawFrameCanvas = renderFrameToCanvas(state, frameIdx);
    const col = i % cols;
    const row = Math.floor(i / cols);
    ctx.drawImage(
      rawFrameCanvas,
      0, 0, state.width, state.height,
      col * frameW, row * frameH, frameW, frameH
    );
    rawFrameCanvas.width = 0;
    rawFrameCanvas.height = 0;
  });

  return canvas;
};

export const generateGifBlob = async (options: ExportGifOptions): Promise<Blob> => {
  const {
    state,
    scale = 1,
    fps = 10,
    loop = 0,
    frameIndices,
    backgroundColor,
    transparent = true,
    onProgress,
  } = options;

  const targetFrames = frameIndices && frameIndices.length > 0
    ? frameIndices
    : state.frames.map((_, i) => i);

  const width = state.width * scale;
  const height = state.height * scale;
  const delayCentiseconds = Math.max(1, Math.round(100 / Math.max(1, fps)));
  const allowTransparency = transparent && (!backgroundColor || backgroundColor === 'transparent');

  const scaledCanvas = document.createElement('canvas');
  scaledCanvas.width = width;
  scaledCanvas.height = height;
  const ctx = scaledCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Unable to create 2D canvas context for GIF export');
  }
  ctx.imageSmoothingEnabled = false;

  const workerFrames: Array<{ rgba: Uint8Array; delayCentiseconds: number }> = [];

  try {
    for (let f = 0; f < targetFrames.length; f++) {
      const frameIdx = targetFrames[f];
      const frame = state.frames[frameIdx];
      const rawCanvas = renderFrameToCanvas(state, frameIdx);

      ctx.clearRect(0, 0, width, height);
      if (backgroundColor && backgroundColor !== 'transparent') {
        ctx.fillStyle = backgroundColor;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(rawCanvas, 0, 0, state.width, state.height, 0, 0, width, height);
      rawCanvas.width = 0;
      rawCanvas.height = 0;

      const imgData = ctx.getImageData(0, 0, width, height).data;
      const rgbaBytes = new Uint8Array(imgData.buffer, imgData.byteOffset, imgData.byteLength);

      const frameDelayCentiseconds = frame?.duration
        ? Math.max(1, Math.round(frame.duration / 10))
        : delayCentiseconds;

      workerFrames.push({
        rgba: rgbaBytes,
        delayCentiseconds: frameDelayCentiseconds,
      });

      if (onProgress) {
        // First 20% represents frame rasterization; remaining 80% is worker quantization + LZW
        onProgress(Math.round(((f + 1) / targetFrames.length) * 20));
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  } finally {
    scaledCanvas.width = 0;
    scaledCanvas.height = 0;
  }

  const gifBytes = await encodeGifAsync(
    width,
    height,
    workerFrames,
    loop,
    allowTransparency,
    onProgress ? (pct) => onProgress(20 + Math.round(pct * 0.8)) : undefined
  );

  return new Blob([gifBytes.buffer as ArrayBuffer], { type: 'image/gif' });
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
