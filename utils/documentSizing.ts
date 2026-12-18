import {
  CanvasGuide,
  ColorMode,
  Frame,
  Layer,
  PixelGrid,
  PixelValue,
  ProjectState,
  Slice,
} from '../types';
import { MAX_CANVAS_DIM, MIN_CANVAS_DIM } from '../constants';
import {
  EMPTY_PIXEL,
  createPixelGrid,
  encodeIndexedPixel,
  findNearestPaletteIndex,
  getPackedPalette255,
  packRGBA,
  pixelToPackedImageData,
  resolveColorToPixel,
} from './pixelBuffer';
import { SelectionMask } from './selectionMask';
import { resolveHydratedPixelGrid } from './layerBitmapCache';

export type AnchorId = 'tl' | 'tc' | 'tr' | 'cl' | 'cc' | 'cr' | 'bl' | 'bc' | 'br';
export type SizeUnit = 'px' | 'percent' | 'tiles';
export type CanvasFillMode = 'transparent' | 'secondary' | 'primary' | 'custom';
export type ResampleAlgorithm = 'nearest' | 'scale2x' | 'bilinear' | 'area';

export interface CanvasMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface CanvasResizeOptions {
  anchor?: AnchorId;
  offsetX?: number;
  offsetY?: number;
  fillHex?: string | null;
  shiftGuides?: boolean;
  shiftSlices?: boolean;
  preserveSelection?: boolean;
}

export interface SpriteResampleOptions {
  algorithm: ResampleAlgorithm;
  scaleGuides?: boolean;
  scaleSlices?: boolean;
  scaleGrid?: boolean;
  scaleSelection?: boolean;
}

export interface CropLossSummary {
  clippedPixels: number;
  affectedFrames: number;
  willCrop: boolean;
}

export const ANCHOR_ITEMS: readonly {
  id: AnchorId;
  label: string;
  row: number;
  col: number;
}[] = [
  { id: 'tl', label: 'Top Left', row: 0, col: 0 },
  { id: 'tc', label: 'Top Center', row: 0, col: 1 },
  { id: 'tr', label: 'Top Right', row: 0, col: 2 },
  { id: 'cl', label: 'Center Left', row: 1, col: 0 },
  { id: 'cc', label: 'Center', row: 1, col: 1 },
  { id: 'cr', label: 'Center Right', row: 1, col: 2 },
  { id: 'bl', label: 'Bottom Left', row: 2, col: 0 },
  { id: 'bc', label: 'Bottom Center', row: 2, col: 1 },
  { id: 'br', label: 'Bottom Right', row: 2, col: 2 },
];

export const RESAMPLE_ALGORITHM_INFO: Record<
  ResampleAlgorithm,
  { label: string; shortLabel: string; description: string }
> = {
  nearest: {
    label: 'Nearest Neighbor',
    shortLabel: 'Nearest',
    description: 'Hard pixel edges with zero blending. Preserves exact palette indices.',
  },
  scale2x: {
    label: 'Scale2x / EPX',
    shortLabel: 'Scale2x',
    description: 'Edge-preserving pixel-art upscaler. Smooths diagonals without adding colors.',
  },
  bilinear: {
    label: 'Bilinear',
    shortLabel: 'Bilinear',
    description: 'Premultiplied-alpha smooth interpolation for soft gradients and illustrations.',
  },
  area: {
    label: 'Area Average',
    shortLabel: 'Area Box',
    description: 'Weighted box filter for clean downscaling without dropped 1px lines or aliasing.',
  },
};

export function clampCanvasDim(value: number, fallback: number = 32): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(MIN_CANVAS_DIM, Math.min(MAX_CANVAS_DIM, Math.round(value)));
}

export function isValidAnchor(value: string): value is AnchorId {
  return ANCHOR_ITEMS.some((a) => a.id === value);
}

export function computeAnchorOffsets(
  oldWidth: number,
  oldHeight: number,
  newWidth: number,
  newHeight: number,
  anchor: AnchorId | string = 'cc'
): { ox: number; oy: number } {
  let ox: number;
  if (anchor.includes('l')) ox = 0;
  else if (anchor.includes('r')) ox = newWidth - oldWidth;
  else ox = Math.floor((newWidth - oldWidth) / 2);

  let oy: number;
  if (anchor.includes('t')) oy = 0;
  else if (anchor.includes('b')) oy = newHeight - oldHeight;
  else oy = Math.floor((newHeight - oldHeight) / 2);

  return { ox, oy };
}

export function computeMarginsFromAnchor(
  oldWidth: number,
  oldHeight: number,
  newWidth: number,
  newHeight: number,
  anchor: AnchorId | string = 'cc'
): CanvasMargins {
  const { ox, oy } = computeAnchorOffsets(oldWidth, oldHeight, newWidth, newHeight, anchor);
  return {
    left: ox,
    top: oy,
    right: newWidth - oldWidth - ox,
    bottom: newHeight - oldHeight - oy,
  };
}

export function computeDimensionsFromMargins(
  oldWidth: number,
  oldHeight: number,
  margins: CanvasMargins
): { width: number; height: number; ox: number; oy: number } {
  const left = Math.round(margins.left);
  const right = Math.round(margins.right);
  const top = Math.round(margins.top);
  const bottom = Math.round(margins.bottom);
  return {
    width: clampCanvasDim(oldWidth + left + right, oldWidth),
    height: clampCanvasDim(oldHeight + top + bottom, oldHeight),
    ox: left,
    oy: top,
  };
}

export function pxToDisplayUnit(
  px: number,
  basePx: number,
  tileSize: number,
  unit: SizeUnit
): number {
  if (unit === 'percent') {
    return Math.round((px / Math.max(1, basePx)) * 1000) / 10;
  }
  if (unit === 'tiles') {
    return Math.round((px / Math.max(1, tileSize)) * 100) / 100;
  }
  return Math.round(px);
}

export function displayUnitToPx(
  value: number,
  basePx: number,
  tileSize: number,
  unit: SizeUnit
): number {
  if (!Number.isFinite(value)) return basePx;
  if (unit === 'percent') {
    return clampCanvasDim((value / 100) * Math.max(1, basePx), basePx);
  }
  if (unit === 'tiles') {
    return clampCanvasDim(value * Math.max(1, tileSize), basePx);
  }
  return clampCanvasDim(value, basePx);
}

export function nextPowerOfTwo(value: number): number {
  const clamped = clampCanvasDim(value);
  let p = 1;
  while (p < clamped && p < MAX_CANVAS_DIM) {
    p <<= 1;
  }
  return Math.min(MAX_CANVAS_DIM, p);
}

export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function formatAspectRatio(width: number, height: number): string {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const d = gcd(w, h);
  const rw = w / d;
  const rh = h / d;
  if (rw > 32 || rh > 32) {
    return `${(w / h).toFixed(2)}:1`;
  }
  return `${rw}:${rh}`;
}

export function formatByteEstimate(
  width: number,
  height: number,
  layerCount: number,
  frameCount: number,
  colorMode: ColorMode
): string {
  const bytesPerPixel = colorMode === 'indexed' ? 1 : 4;
  const totalBytes =
    Math.max(1, width) *
    Math.max(1, height) *
    Math.max(1, layerCount) *
    Math.max(1, frameCount) *
    bytesPerPixel;
  if (totalBytes < 1024) return `${totalBytes} B`;
  if (totalBytes < 1024 * 1024) return `${(totalBytes / 1024).toFixed(1)} KB`;
  return `${(totalBytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function recommendResampleAlgorithm(
  oldWidth: number,
  oldHeight: number,
  newWidth: number,
  newHeight: number,
  colorMode: ColorMode
): ResampleAlgorithm {
  if (newWidth < oldWidth || newHeight < oldHeight) {
    return colorMode === 'rgba' ? 'area' : 'nearest';
  }
  const rx = newWidth / Math.max(1, oldWidth);
  const ry = newHeight / Math.max(1, oldHeight);
  if (rx === ry && (rx === 2 || rx === 4) && oldWidth <= 512 && oldHeight <= 512) {
    return 'scale2x';
  }
  return 'nearest';
}

export function analyzeCanvasResizeCropLoss(
  frames: ReadonlyArray<Frame>,
  oldWidth: number,
  oldHeight: number,
  newWidth: number,
  newHeight: number,
  ox: number,
  oy: number
): CropLossSummary {
  const keepX0 = Math.max(0, -ox);
  const keepY0 = Math.max(0, -oy);
  const keepX1 = Math.min(oldWidth, newWidth - ox);
  const keepY1 = Math.min(oldHeight, newHeight - oy);

  if (keepX0 === 0 && keepY0 === 0 && keepX1 === oldWidth && keepY1 === oldHeight) {
    return { clippedPixels: 0, affectedFrames: 0, willCrop: false };
  }

  let clippedPixels = 0;
  let affectedFrames = 0;

  for (let fi = 0; fi < frames.length; fi++) {
    const frame = frames[fi];
    let frameClipped = 0;
    const layerIds = Object.keys(frame.layerData);
    for (let li = 0; li < layerIds.length; li++) {
      const raw = frame.layerData[layerIds[li]];
      if (!raw) continue;
      const pixels = resolveHydratedPixelGrid(raw);
      if (!pixels || pixels.length === 0) continue;

      for (let y = 0; y < oldHeight; y++) {
        const rowOff = y * oldWidth;
        if (y < keepY0 || y >= keepY1) {
          for (let x = 0; x < oldWidth; x++) {
            if (pixels[rowOff + x] !== EMPTY_PIXEL) frameClipped++;
          }
        } else {
          for (let x = 0; x < keepX0; x++) {
            if (pixels[rowOff + x] !== EMPTY_PIXEL) frameClipped++;
          }
          for (let x = keepX1; x < oldWidth; x++) {
            if (pixels[rowOff + x] !== EMPTY_PIXEL) frameClipped++;
          }
        }
      }
    }
    if (frameClipped > 0) {
      clippedPixels += frameClipped;
      affectedFrames++;
    }
  }

  return {
    clippedPixels,
    affectedFrames,
    willCrop: clippedPixels > 0,
  };
}

export function resizePixelGridWithOffset(
  oldGrid: PixelGrid | undefined,
  oldWidth: number,
  oldHeight: number,
  newWidth: number,
  newHeight: number,
  ox: number,
  oy: number,
  fillPixel: PixelValue = EMPTY_PIXEL
): PixelGrid {
  const newGrid = createPixelGrid(newWidth * newHeight);
  if (fillPixel !== EMPTY_PIXEL) {
    newGrid.fill(fillPixel);
  }

  const srcXStart = Math.max(0, -ox);
  const srcXEnd = Math.min(oldWidth, newWidth - ox);
  const copyWidth = srcXEnd - srcXStart;
  if (copyWidth <= 0) return newGrid;

  const dstXStart = srcXStart + ox;
  for (let y = 0; y < oldHeight; y++) {
    const ny = y + oy;
    if (ny < 0 || ny >= newHeight) continue;
    const dstOff = ny * newWidth + dstXStart;
    if (oldGrid) {
      const srcOff = y * oldWidth + srcXStart;
      newGrid.set(oldGrid.subarray(srcOff, srcOff + copyWidth), dstOff);
    } else if (fillPixel !== EMPTY_PIXEL) {
      newGrid.fill(EMPTY_PIXEL, dstOff, dstOff + copyWidth);
    }
  }

  return newGrid;
}

export function shiftSelectionMask(
  selection: SelectionMask | null,
  newWidth: number,
  newHeight: number,
  ox: number,
  oy: number
): SelectionMask | null {
  if (!selection || selection.isEmpty) return null;
  if (selection.isRect && selection.rect) {
    const r = selection.rect;
    const next = SelectionMask.fromRect(r.x + ox, r.y + oy, r.w, r.h, newWidth, newHeight);
    return next.isEmpty ? null : next;
  }
  const out = SelectionMask.empty(newWidth, newHeight);
  selection.forEachCoord((x, y) => {
    const nx = x + ox;
    const ny = y + oy;
    if (nx >= 0 && nx < newWidth && ny >= 0 && ny < newHeight) {
      out.addCoord(nx, ny);
    }
  });
  return out.isEmpty ? null : out;
}

export function shiftCanvasGuides(
  guides: CanvasGuide[] | undefined,
  newWidth: number,
  newHeight: number,
  ox: number,
  oy: number
): CanvasGuide[] | undefined {
  if (!guides || guides.length === 0) return guides;
  return guides
    .map((g) => ({
      ...g,
      position: g.position + (g.orientation === 'vertical' ? ox : oy),
    }))
    .filter((g) =>
      g.orientation === 'vertical'
        ? g.position >= 0 && g.position <= newWidth
        : g.position >= 0 && g.position <= newHeight
    );
}

export function shiftSlices(
  slices: Slice[] | undefined,
  ox: number,
  oy: number
): Slice[] | undefined {
  if (!slices || slices.length === 0) return slices;
  return slices.map((slice) => ({
    ...slice,
    keys: slice.keys.map((k) => ({
      ...k,
      x: k.x + ox,
      y: k.y + oy,
    })),
  }));
}

export function findCanvasFillTargetLayerId(layers: ReadonlyArray<Layer>): string | null {
  const bg = layers.find((l) => l.type !== 'group' && l.isBackground);
  if (bg) return bg.id;
  const lowest = layers.find((l) => l.type !== 'group');
  return lowest?.id ?? null;
}

export function applyCanvasResizeToState(
  state: ProjectState,
  rawWidth: number,
  rawHeight: number,
  options: CanvasResizeOptions = {}
): ProjectState {
  const newWidth = clampCanvasDim(rawWidth, state.width);
  const newHeight = clampCanvasDim(rawHeight, state.height);
  const oldWidth = state.width;
  const oldHeight = state.height;

  const anchor = options.anchor ?? 'cc';
  const anchorOffsets = computeAnchorOffsets(oldWidth, oldHeight, newWidth, newHeight, anchor);
  const ox = options.offsetX !== undefined ? Math.round(options.offsetX) : anchorOffsets.ox;
  const oy = options.offsetY !== undefined ? Math.round(options.offsetY) : anchorOffsets.oy;

  const fillPixel = options.fillHex
    ? resolveColorToPixel(options.fillHex, state.colorMode, state.palette)
    : EMPTY_PIXEL;
  const fillLayerId =
    fillPixel !== EMPTY_PIXEL ? findCanvasFillTargetLayerId(state.layers) : null;

  const newFrames = state.frames.map((frame) => {
    const newLayerData: Record<string, PixelGrid> = {};
    const layerIds = new Set(Object.keys(frame.layerData));
    if (fillLayerId) layerIds.add(fillLayerId);

    for (const lid of layerIds) {
      const oldGrid = frame.layerData[lid];
      const layerFill = lid === fillLayerId ? fillPixel : EMPTY_PIXEL;
      newLayerData[lid] = resizePixelGridWithOffset(
        oldGrid,
        oldWidth,
        oldHeight,
        newWidth,
        newHeight,
        ox,
        oy,
        layerFill
      );
    }
    return { ...frame, layerData: newLayerData };
  });

  const nextGuides =
    options.shiftGuides === false
      ? state.guides
      : shiftCanvasGuides(state.guides, newWidth, newHeight, ox, oy);
  const nextSlices =
    options.shiftSlices === false ? state.slices : shiftSlices(state.slices, ox, oy);
  const nextSelection =
    options.preserveSelection === false
      ? null
      : shiftSelectionMask(state.selection, newWidth, newHeight, ox, oy);
  const nextRefImage =
    state.referenceImage && options.shiftGuides !== false
      ? {
          ...state.referenceImage,
          x: state.referenceImage.x + ox,
          y: state.referenceImage.y + oy,
        }
      : state.referenceImage;

  return {
    ...state,
    width: newWidth,
    height: newHeight,
    frames: newFrames,
    guides: nextGuides,
    slices: nextSlices,
    selection: nextSelection,
    referenceImage: nextRefImage,
  };
}

function resampleNearest(
  src: PixelGrid,
  oldW: number,
  oldH: number,
  newW: number,
  newH: number
): PixelGrid {
  const dst = createPixelGrid(newW * newH);
  const xMap = new Int32Array(newW);
  for (let x = 0; x < newW; x++) {
    xMap[x] = Math.min(oldW - 1, Math.floor(((x + 0.5) * oldW) / newW));
  }
  for (let y = 0; y < newH; y++) {
    const sy = Math.min(oldH - 1, Math.floor(((y + 0.5) * oldH) / newH));
    const srcRow = sy * oldW;
    const dstRow = y * newW;
    for (let x = 0; x < newW; x++) {
      dst[dstRow + x] = src[srcRow + xMap[x]];
    }
  }
  return dst;
}

function scale2xPass(src: PixelGrid, w: number, h: number): PixelGrid {
  const outW = w * 2;
  const outH = h * 2;
  const dst = createPixelGrid(outW * outH);

  for (let y = 0; y < h; y++) {
    const yUp = y > 0 ? y - 1 : 0;
    const yDown = y + 1 < h ? y + 1 : h - 1;
    const row = y * w;
    const rowUp = yUp * w;
    const rowDown = yDown * w;
    const dstRow0 = y * 2 * outW;
    const dstRow1 = dstRow0 + outW;

    for (let x = 0; x < w; x++) {
      const xLeft = x > 0 ? x - 1 : 0;
      const xRight = x + 1 < w ? x + 1 : w - 1;
      const p = src[row + x];
      const a = src[rowUp + x];
      const b = src[row + xRight];
      const c = src[row + xLeft];
      const d = src[rowDown + x];

      let e0 = p;
      let e1 = p;
      let e2 = p;
      let e3 = p;
      if (a !== d && c !== b) {
        if (c === a) e0 = c;
        if (a === b) e1 = b;
        if (c === d) e2 = c;
        if (d === b) e3 = b;
      }

      const dx = x * 2;
      dst[dstRow0 + dx] = e0;
      dst[dstRow0 + dx + 1] = e1;
      dst[dstRow1 + dx] = e2;
      dst[dstRow1 + dx + 1] = e3;
    }
  }
  return dst;
}

function resampleScale2x(
  src: PixelGrid,
  oldW: number,
  oldH: number,
  newW: number,
  newH: number
): PixelGrid {
  let cur = src;
  let curW = oldW;
  let curH = oldH;

  const isUpscaling = newW > oldW || newH > oldH;
  if (isUpscaling) {
    let passes = 0;
    while (passes < 3 && (curW < newW || curH < newH)) {
      if (curW * 2 > MAX_CANVAS_DIM * 2 || curH * 2 > MAX_CANVAS_DIM * 2) break;
      cur = scale2xPass(cur, curW, curH);
      curW *= 2;
      curH *= 2;
      passes++;
      if (curW >= newW && curH >= newH) break;
    }
  }

  if (curW === newW && curH === newH) return cur;
  return resampleNearest(cur, curW, curH, newW, newH);
}

function resolveRgbaSource(
  src: PixelGrid,
  colorMode: ColorMode,
  palette: string[]
): Uint32Array {
  if (colorMode === 'rgba') return src;
  const pal32 = getPackedPalette255(palette);
  const out = new Uint32Array(src.length);
  for (let i = 0; i < src.length; i++) {
    out[i] = pixelToPackedImageData(src[i], pal32);
  }
  return out;
}

function encodeResampledPixel(
  r: number,
  g: number,
  b: number,
  a: number,
  colorMode: ColorMode,
  palette: string[]
): PixelValue {
  if (colorMode === 'indexed') {
    if (a < 128) return EMPTY_PIXEL;
    if (palette.length === 0) return packRGBA(r, g, b, 255);
    return encodeIndexedPixel(findNearestPaletteIndex(r, g, b, palette));
  }
  const alpha = Math.max(0, Math.min(255, Math.round(a)));
  if (alpha === 0) return EMPTY_PIXEL;
  return packRGBA(
    Math.max(0, Math.min(255, Math.round(r))),
    Math.max(0, Math.min(255, Math.round(g))),
    Math.max(0, Math.min(255, Math.round(b))),
    alpha
  );
}

function resampleBilinear(
  src: PixelGrid,
  oldW: number,
  oldH: number,
  newW: number,
  newH: number,
  colorMode: ColorMode,
  palette: string[]
): PixelGrid {
  const rgba = resolveRgbaSource(src, colorMode, palette);
  const dst = createPixelGrid(newW * newH);
  const scaleX = oldW / newW;
  const scaleY = oldH / newH;

  for (let y = 0; y < newH; y++) {
    const sy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(oldH - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(oldH - 1, y0 + 1));
    const fy = Math.max(0, Math.min(1, sy - y0));
    const wy0 = 1 - fy;
    const wy1 = fy;
    const row0 = y0 * oldW;
    const row1 = y1 * oldW;
    const dstRow = y * newW;

    for (let x = 0; x < newW; x++) {
      const sx = (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(oldW - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(oldW - 1, x0 + 1));
      const fx = Math.max(0, Math.min(1, sx - x0));
      const wx0 = 1 - fx;
      const wx1 = fx;

      const p00 = rgba[row0 + x0];
      const p10 = rgba[row0 + x1];
      const p01 = rgba[row1 + x0];
      const p11 = rgba[row1 + x1];

      const w00 = wx0 * wy0;
      const w10 = wx1 * wy0;
      const w01 = wx0 * wy1;
      const w11 = wx1 * wy1;

      const a00 = (p00 >>> 24) & 0xff;
      const a10 = (p10 >>> 24) & 0xff;
      const a01 = (p01 >>> 24) & 0xff;
      const a11 = (p11 >>> 24) & 0xff;

      const aSum = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
      if (aSum <= 0.5) continue;

      const rSum =
        (p00 & 0xff) * a00 * w00 +
        (p10 & 0xff) * a10 * w10 +
        (p01 & 0xff) * a01 * w01 +
        (p11 & 0xff) * a11 * w11;
      const gSum =
        ((p00 >>> 8) & 0xff) * a00 * w00 +
        ((p10 >>> 8) & 0xff) * a10 * w10 +
        ((p01 >>> 8) & 0xff) * a01 * w01 +
        ((p11 >>> 8) & 0xff) * a11 * w11;
      const bSum =
        ((p00 >>> 16) & 0xff) * a00 * w00 +
        ((p10 >>> 16) & 0xff) * a10 * w10 +
        ((p01 >>> 16) & 0xff) * a01 * w01 +
        ((p11 >>> 16) & 0xff) * a11 * w11;

      dst[dstRow + x] = encodeResampledPixel(
        rSum / aSum,
        gSum / aSum,
        bSum / aSum,
        aSum,
        colorMode,
        palette
      );
    }
  }
  return dst;
}

function resampleArea(
  src: PixelGrid,
  oldW: number,
  oldH: number,
  newW: number,
  newH: number,
  colorMode: ColorMode,
  palette: string[]
): PixelGrid {
  if (newW >= oldW && newH >= oldH) {
    return resampleBilinear(src, oldW, oldH, newW, newH, colorMode, palette);
  }

  const rgba = resolveRgbaSource(src, colorMode, palette);
  const dst = createPixelGrid(newW * newH);
  const scaleX = oldW / newW;
  const scaleY = oldH / newH;

  for (let y = 0; y < newH; y++) {
    const sy0 = y * scaleY;
    const sy1 = (y + 1) * scaleY;
    const iy0 = Math.max(0, Math.floor(sy0));
    const iy1 = Math.min(oldH - 1, Math.ceil(sy1) - 1);
    const dstRow = y * newW;

    for (let x = 0; x < newW; x++) {
      const sx0 = x * scaleX;
      const sx1 = (x + 1) * scaleX;
      const ix0 = Math.max(0, Math.floor(sx0));
      const ix1 = Math.min(oldW - 1, Math.ceil(sx1) - 1);

      let totalArea = 0;
      let aAccum = 0;
      let rAccum = 0;
      let gAccum = 0;
      let bAccum = 0;

      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (wy <= 0) continue;
        const srcRow = sy * oldW;
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (wx <= 0) continue;
          const area = wx * wy;
          totalArea += area;
          const p = rgba[srcRow + sx];
          const a = (p >>> 24) & 0xff;
          if (a === 0) continue;
          const wa = area * a;
          aAccum += wa;
          rAccum += (p & 0xff) * wa;
          gAccum += ((p >>> 8) & 0xff) * wa;
          bAccum += ((p >>> 16) & 0xff) * wa;
        }
      }

      if (totalArea <= 0 || aAccum <= 0) continue;
      const avgAlpha = aAccum / totalArea;
      if (avgAlpha <= 0.5) continue;

      dst[dstRow + x] = encodeResampledPixel(
        rAccum / aAccum,
        gAccum / aAccum,
        bAccum / aAccum,
        avgAlpha,
        colorMode,
        palette
      );
    }
  }
  return dst;
}

export function resamplePixelGrid(
  src: PixelGrid,
  oldWidth: number,
  oldHeight: number,
  newWidth: number,
  newHeight: number,
  algorithm: ResampleAlgorithm,
  colorMode: ColorMode,
  palette: string[]
): PixelGrid {
  if (oldWidth === newWidth && oldHeight === newHeight) {
    return new Uint32Array(src);
  }
  switch (algorithm) {
    case 'scale2x':
      return resampleScale2x(src, oldWidth, oldHeight, newWidth, newHeight);
    case 'bilinear':
      return resampleBilinear(src, oldWidth, oldHeight, newWidth, newHeight, colorMode, palette);
    case 'area':
      return resampleArea(src, oldWidth, oldHeight, newWidth, newHeight, colorMode, palette);
    case 'nearest':
    default:
      return resampleNearest(src, oldWidth, oldHeight, newWidth, newHeight);
  }
}

export function scaleSelectionMask(
  selection: SelectionMask | null,
  newWidth: number,
  newHeight: number
): SelectionMask | null {
  if (!selection || selection.isEmpty) return null;
  const oldW = selection.width;
  const oldH = selection.height;
  const scaleX = newWidth / Math.max(1, oldW);
  const scaleY = newHeight / Math.max(1, oldH);

  if (selection.isRect && selection.rect) {
    const r = selection.rect;
    const nx = Math.round(r.x * scaleX);
    const ny = Math.round(r.y * scaleY);
    const nw = Math.max(1, Math.round(r.w * scaleX));
    const nh = Math.max(1, Math.round(r.h * scaleY));
    const next = SelectionMask.fromRect(nx, ny, nw, nh, newWidth, newHeight);
    return next.isEmpty ? null : next;
  }

  const out = SelectionMask.empty(newWidth, newHeight);
  for (let y = 0; y < newHeight; y++) {
    const sy = Math.min(oldH - 1, Math.floor(((y + 0.5) * oldH) / newHeight));
    for (let x = 0; x < newWidth; x++) {
      const sx = Math.min(oldW - 1, Math.floor(((x + 0.5) * oldW) / newWidth));
      if (selection.hasCoord(sx, sy)) {
        out.addCoord(x, y);
      }
    }
  }
  return out.isEmpty ? null : out;
}

export function scaleCanvasGuides(
  guides: CanvasGuide[] | undefined,
  scaleX: number,
  scaleY: number,
  newWidth: number,
  newHeight: number
): CanvasGuide[] | undefined {
  if (!guides || guides.length === 0) return guides;
  return guides.map((g) => ({
    ...g,
    position: Math.max(
      0,
      Math.min(
        g.orientation === 'vertical' ? newWidth : newHeight,
        Math.round(g.position * (g.orientation === 'vertical' ? scaleX : scaleY))
      )
    ),
  }));
}

export function scaleSlices(
  slices: Slice[] | undefined,
  scaleX: number,
  scaleY: number
): Slice[] | undefined {
  if (!slices || slices.length === 0) return slices;
  return slices.map((slice) => ({
    ...slice,
    keys: slice.keys.map((k) => ({
      ...k,
      x: Math.round(k.x * scaleX),
      y: Math.round(k.y * scaleY),
      w: Math.max(1, Math.round(k.w * scaleX)),
      h: Math.max(1, Math.round(k.h * scaleY)),
      center: k.center
        ? {
            x: Math.round(k.center.x * scaleX),
            y: Math.round(k.center.y * scaleY),
            w: Math.max(1, Math.round(k.center.w * scaleX)),
            h: Math.max(1, Math.round(k.center.h * scaleY)),
          }
        : undefined,
      pivot: k.pivot
        ? {
            x: Math.round(k.pivot.x * scaleX),
            y: Math.round(k.pivot.y * scaleY),
          }
        : undefined,
    })),
  }));
}

export function applySpriteResampleToState(
  state: ProjectState,
  rawWidth: number,
  rawHeight: number,
  options: SpriteResampleOptions
): ProjectState {
  const newWidth = clampCanvasDim(rawWidth, state.width);
  const newHeight = clampCanvasDim(rawHeight, state.height);
  const oldWidth = state.width;
  const oldHeight = state.height;
  if (newWidth === oldWidth && newHeight === oldHeight) return state;

  const scaleX = newWidth / Math.max(1, oldWidth);
  const scaleY = newHeight / Math.max(1, oldHeight);

  const newFrames = state.frames.map((frame) => {
    const newLayerData: Record<string, PixelGrid> = {};
    for (const lid of Object.keys(frame.layerData)) {
      const oldGrid = frame.layerData[lid];
      newLayerData[lid] = resamplePixelGrid(
        oldGrid,
        oldWidth,
        oldHeight,
        newWidth,
        newHeight,
        options.algorithm,
        state.colorMode,
        state.palette
      );
    }
    return { ...frame, layerData: newLayerData };
  });

  const nextGuides =
    options.scaleGuides === false
      ? state.guides
      : scaleCanvasGuides(state.guides, scaleX, scaleY, newWidth, newHeight);
  const nextSlices =
    options.scaleSlices === false ? state.slices : scaleSlices(state.slices, scaleX, scaleY);
  const nextSelection =
    options.scaleSelection === false
      ? null
      : scaleSelectionMask(state.selection, newWidth, newHeight);
  const nextGrid =
    options.scaleGrid === false || !state.grid
      ? state.grid
      : {
          x: Math.round(state.grid.x * scaleX),
          y: Math.round(state.grid.y * scaleY),
          width: Math.max(1, Math.round(state.grid.width * scaleX)),
          height: Math.max(1, Math.round(state.grid.height * scaleY)),
        };
  const nextRefImage = state.referenceImage
    ? {
        ...state.referenceImage,
        x: Math.round(state.referenceImage.x * scaleX),
        y: Math.round(state.referenceImage.y * scaleY),
        scale: state.referenceImage.scale * ((scaleX + scaleY) / 2),
      }
    : state.referenceImage;

  return {
    ...state,
    width: newWidth,
    height: newHeight,
    frames: newFrames,
    guides: nextGuides,
    slices: nextSlices,
    selection: nextSelection,
    grid: nextGrid,
    referenceImage: nextRefImage,
  };
}
