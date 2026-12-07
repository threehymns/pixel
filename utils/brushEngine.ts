import { ColorMode, Layer, PixelGrid, PixelValue, Position, ProjectState } from '../types';
import {
  EMPTY_PIXEL,
  encodeIndexedPixel,
  findNearestPaletteIndex,
  getPackedPalette255,
  isIndexedPixel,
  packRGBA,
  pixelToPackedImageData,
  pixelToRgb,
  rgbToHex,
} from './pixelBuffer';
import {
  applyCustomBlendOnCanvas,
  getCompositeOp,
  getEffectiveLayerOpacity,
  getLayerParentMap,
  isLayerVisible,
} from '../utils';
import { getPendingLayerBitmap, resolveHydratedPixelGrid, samplePendingBitmapPixel } from './layerBitmapCache';
import type { SelectionMask } from './selectionMask';

// ============================================================================
// 1. Symmetric Brush Mask & Pixel-Exact Contour (Single Source of Truth)
// ============================================================================

export interface BrushMaskData {
  size: number;
  shape: 'circle' | 'square';
  /** Footprint anchor offset: local (0, 0) corresponds to (cx - offset, cy - offset). */
  offset: number;
  /** Flat interleaved [dx, dy, dx, dy, ...] relative to cursor center (cx, cy). */
  offsets: Int16Array;
  /** Number of pixels in the brush dab. */
  count: number;
  /** Row-major boolean occupancy grid (size * size) in local [0..size-1] coords. */
  grid: Uint8Array;
  /** Directed boundary edges [x0, y0, x1, y1] in local [0..size] coords for crisp outlines. */
  contourEdges: [number, number, number, number][];
}

const brushMaskCache = new Map<string, BrushMaskData>();

export function getBrushMask(rawSize: number, shape: 'circle' | 'square'): BrushMaskData {
  const size = Math.max(1, Math.min(64, Math.floor(rawSize)));
  const key = `${shape}:${size}`;
  const cached = brushMaskCache.get(key);
  if (cached) return cached;

  const offset = Math.floor(size / 2);
  const grid = new Uint8Array(size * size);
  const coords: number[] = [];

  if (shape === 'square' || size === 1) {
    grid.fill(1);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        coords.push(x - offset, y - offset);
      }
    }
  } else {
    // Symmetric circle centered at ((size - 1) / 2, (size - 1) / 2).
    // Works symmetrically for both odd (1, 3, 5, ...) and even (2, 4, 6, ...) sizes.
    const center = (size - 1) / 2;
    const r = size / 2 - 0.1;
    const rSq = r * r;
    for (let y = 0; y < size; y++) {
      const dy = y - center;
      const dySq = dy * dy;
      for (let x = 0; x < size; x++) {
        const dx = x - center;
        if (dx * dx + dySq <= rSq) {
          grid[y * size + x] = 1;
          coords.push(x - offset, y - offset);
        }
      }
    }
  }

  const contourEdges: [number, number, number, number][] = [];
  if (shape === 'square' || size === 1) {
    contourEdges.push(
      [0, 0, size, 0],
      [size, 0, size, size],
      [size, size, 0, size],
      [0, size, 0, 0]
    );
  } else {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (!grid[y * size + x]) continue;
        if (y === 0 || !grid[(y - 1) * size + x]) contourEdges.push([x, y, x + 1, y]);
        if (y === size - 1 || !grid[(y + 1) * size + x]) contourEdges.push([x, y + 1, x + 1, y + 1]);
        if (x === 0 || !grid[y * size + (x - 1)]) contourEdges.push([x, y, x, y + 1]);
        if (x === size - 1 || !grid[y * size + (x + 1)]) contourEdges.push([x + 1, y, x + 1, y + 1]);
      }
    }
  }

  const data: BrushMaskData = {
    size,
    shape,
    offset,
    offsets: new Int16Array(coords),
    count: coords.length >> 1,
    grid,
    contourEdges,
  };
  brushMaskCache.set(key, data);
  return data;
}

export function getBrushContour(size: number, shape: 'circle' | 'square'): [number, number, number, number][] {
  return getBrushMask(size, shape).contourEdges;
}

// ============================================================================
// 2. Geometry & Desktop Modifiers (15-deg Line Snap, 1:1 / Center Shapes)
// ============================================================================

/**
 * Snaps a line endpoint to the nearest 15-degree increment relative to origin,
 * with exact pixel locks at 0/90/180/270 and 45-degree diagonals.
 */
export function snapLineAngle(origin: Position, target: Position): Position {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  if (dx === 0 && dy === 0) return { x: origin.x, y: origin.y };

  const stepRad = Math.PI / 12; // 15 degrees
  const angle = Math.atan2(dy, dx);
  const stepIndex = Math.round(angle / stepRad);
  const norm = ((stepIndex % 24) + 24) % 24;

  // Cardinal horizontal (0 / 180 deg)
  if (norm === 0 || norm === 12) {
    return { x: target.x, y: origin.y };
  }
  // Cardinal vertical (90 / 270 deg)
  if (norm === 6 || norm === 18) {
    return { x: origin.x, y: target.y };
  }
  const len = Math.hypot(dx, dy);
  // Exact 45-degree diagonals (guaranteed |dx| === |dy|)
  if (norm === 3 || norm === 9 || norm === 15 || norm === 21) {
    const d = Math.max(1, Math.round(len * Math.SQRT1_2));
    const sx = norm === 3 || norm === 21 ? 1 : -1;
    const sy = norm === 3 || norm === 9 ? 1 : -1;
    return { x: origin.x + sx * d, y: origin.y + sy * d };
  }

  const snapped = stepIndex * stepRad;
  return {
    x: origin.x + Math.round(Math.cos(snapped) * len),
    y: origin.y + Math.round(Math.sin(snapped) * len),
  };
}

export interface ShapeBoundsResult {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * Computes shape endpoints for Rect / Ellipse / Line with desktop modifiers:
 * - square (Shift): enforces 1:1 aspect ratio without collapsing when dx === 0 or dy === 0
 * - fromCenter (Alt): expands symmetrically around origin
 */
export function computeShapeBounds(
  origin: Position,
  current: Position,
  options: { square: boolean; fromCenter: boolean; isLine?: boolean }
): ShapeBoundsResult {
  let endX = current.x;
  let endY = current.y;

  if (options.isLine) {
    if (options.square) {
      const snapped = snapLineAngle(origin, current);
      endX = snapped.x;
      endY = snapped.y;
    }
    const dx = endX - origin.x;
    const dy = endY - origin.y;
    const x0 = options.fromCenter ? origin.x - dx : origin.x;
    const y0 = options.fromCenter ? origin.y - dy : origin.y;
    const x1 = endX;
    const y1 = endY;
    const left = Math.min(x0, x1);
    const right = Math.max(x0, x1);
    const top = Math.min(y0, y1);
    const bottom = Math.max(y0, y1);
    return { x0, y0, x1, y1, left, top, right, bottom, width: right - left + 1, height: bottom - top + 1 };
  }

  let dx = current.x - origin.x;
  let dy = current.y - origin.y;

  if (options.square) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    if (side === 0) {
      dx = 0;
      dy = 0;
    } else {
      const sx = dx < 0 ? -1 : 1;
      const sy = dy < 0 ? -1 : 1;
      dx = sx * side;
      dy = sy * side;
    }
  }

  const x0 = options.fromCenter ? origin.x - dx : origin.x;
  const y0 = options.fromCenter ? origin.y - dy : origin.y;
  const x1 = origin.x + dx;
  const y1 = origin.y + dy;
  const left = Math.min(x0, x1);
  const right = Math.max(x0, x1);
  const top = Math.min(y0, y1);
  const bottom = Math.max(y0, y1);
  return { x0, y0, x1, y1, left, top, right, bottom, width: right - left + 1, height: bottom - top + 1 };
}

// ============================================================================
// 3. Non-Stacking RGBA Alpha Compositing & Opacity Eraser
// ============================================================================

/**
 * Porter-Duff source-over composite of (srcR, srcG, srcB, srcAlpha01) over packed ABGR dstPacked.
 */
export function blendRgbaOver(
  dstPacked: PixelValue,
  srcR: number,
  srcG: number,
  srcB: number,
  srcAlpha01: number,
  lockAlpha: boolean = false
): PixelValue {
  const sa = srcAlpha01 <= 0 ? 0 : srcAlpha01 >= 1 ? 1 : srcAlpha01;
  if (sa <= 0) return dstPacked;

  const daByte = (dstPacked >>> 24) & 0xff;
  if (dstPacked === EMPTY_PIXEL || daByte === 0) {
    if (lockAlpha) return EMPTY_PIXEL;
    const outA = Math.max(1, Math.min(255, Math.round(sa * 255)));
    return packRGBA(srcR, srcG, srcB, outA);
  }

  const dr = dstPacked & 0xff;
  const dg = (dstPacked >>> 8) & 0xff;
  const db = (dstPacked >>> 16) & 0xff;

  if (lockAlpha) {
    const inv = 1 - sa;
    const outR = Math.round(srcR * sa + dr * inv);
    const outG = Math.round(srcG * sa + dg * inv);
    const outB = Math.round(srcB * sa + db * inv);
    return packRGBA(outR, outG, outB, daByte);
  }

  if (sa >= 1) {
    return packRGBA(srcR, srcG, srcB, 255);
  }

  const da = daByte / 255;
  const invSa = 1 - sa;
  const outA = sa + da * invSa;
  if (outA <= 0.0005) return EMPTY_PIXEL;

  const dstWeight = da * invSa;
  const outR = Math.round((srcR * sa + dr * dstWeight) / outA);
  const outG = Math.round((srcG * sa + dg * dstWeight) / outA);
  const outB = Math.round((srcB * sa + db * dstWeight) / outA);
  const outAByte = Math.max(1, Math.min(255, Math.round(outA * 255)));
  return packRGBA(outR, outG, outB, outAByte);
}

/**
 * Reduces a packed RGBA pixel's alpha by opacity01 (0..1). At opacity01 >= 1, clears to EMPTY_PIXEL.
 */
export function eraseRgbaByOpacity(dstPacked: PixelValue, opacity01: number): PixelValue {
  if (dstPacked === EMPTY_PIXEL) return EMPTY_PIXEL;
  if (opacity01 >= 1) return EMPTY_PIXEL;
  if (opacity01 <= 0) return dstPacked;
  const daByte = (dstPacked >>> 24) & 0xff;
  const nextA = Math.round(daByte * (1 - opacity01));
  if (nextA <= 0) return EMPTY_PIXEL;
  return (((dstPacked & 0x00ffffff) | ((nextA & 0xff) << 24)) >>> 0);
}

// ============================================================================
// 4. Pixel RGBA Decoding & Tolerance Matching
// ============================================================================

export function decodePixelRgba(
  val: PixelValue,
  paletteUint32: Uint32Array
): [number, number, number, number] {
  if (val === EMPTY_PIXEL) return [0, 0, 0, 0];
  const packed = pixelToPackedImageData(val, paletteUint32);
  return [
    packed & 0xff,
    (packed >>> 8) & 0xff,
    (packed >>> 16) & 0xff,
    (packed >>> 24) & 0xff,
  ];
}

/**
 * Checks whether a candidate pixel matches a target RGBA color within tolerance (0..255).
 * Uses max-channel Chebyshev distance, matching Photoshop/Aseprite bucket/wand tolerance.
 */
export function packedMatchesTarget(
  candidateVal: PixelValue,
  paletteUint32: Uint32Array,
  targetR: number,
  targetG: number,
  targetB: number,
  targetA: number,
  tolerance: number
): boolean {
  if (candidateVal === EMPTY_PIXEL) {
    return targetA <= tolerance;
  }
  const packed = pixelToPackedImageData(candidateVal, paletteUint32);
  const ca = (packed >>> 24) & 0xff;
  if (targetA === 0) {
    return ca <= tolerance;
  }
  if (ca === 0) {
    return targetA <= tolerance;
  }
  const cr = packed & 0xff;
  const cg = (packed >>> 8) & 0xff;
  const cb = (packed >>> 16) & 0xff;
  if (tolerance <= 0) {
    return cr === targetR && cg === targetG && cb === targetB && ca === targetA;
  }
  return (
    Math.abs(cr - targetR) <= tolerance &&
    Math.abs(cg - targetG) <= tolerance &&
    Math.abs(cb - targetB) <= tolerance &&
    Math.abs(ca - targetA) <= tolerance
  );
}

export function colorsWithinToleranceRgb(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  tolerance: number
): boolean {
  if (tolerance <= 0) return r1 === r2 && g1 === g2 && b1 === b2;
  return (
    Math.abs(r1 - r2) <= tolerance &&
    Math.abs(g1 - g2) <= tolerance &&
    Math.abs(b1 - b2) <= tolerance
  );
}

// ============================================================================
// 5. Snapshot-Based Alpha-Safe Blur & Sharpen (No In-Place Feedback Explosion)
// ============================================================================

const BLUR_KERNEL_3X3 = [1, 2, 1, 2, 4, 2, 1, 2, 1];

export interface ConvolutionDabOptions {
  mode: 'blur' | 'sharpen';
  pixels: PixelGrid;
  width: number;
  height: number;
  dabCoords: { x: number; y: number }[];
  palette: string[];
  colorMode: ColorMode;
  strength: number; // 0.1 to 1.0
  lockAlpha: boolean;
  selection: SelectionMask | null;
  onBeforeWrite?: (idx: number, oldVal: PixelValue) => void;
  onAfterWrite?: (x: number, y: number, idx: number, newVal: PixelValue) => void;
}

/**
 * Applies alpha-safe Gaussian Blur or Unsharp-Mask Sharpen to a batch of brush coordinates
 * using an immutable pre-dab snapshot so earlier pixels never corrupt later pixels in the dab.
 */
export function applyConvolutionDab(opts: ConvolutionDabOptions): boolean {
  const {
    mode,
    pixels,
    width,
    height,
    dabCoords,
    palette,
    colorMode,
    strength,
    lockAlpha,
    selection,
    onBeforeWrite,
    onAfterWrite,
  } = opts;

  if (dabCoords.length === 0) return false;
  const clampedStrength = Math.max(0.05, Math.min(1, strength));
  const paletteUint32 = getPackedPalette255(palette);

  // Deduplicate coordinates & compute tight snapshot bounding box (+1px border for 3x3 kernel)
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  const seen = new Set<number>();
  const validTargets: number[] = [];

  for (let i = 0; i < dabCoords.length; i++) {
    const x = dabCoords[i].x;
    const y = dabCoords[i].y;
    if (x < 0 || x >= width || y < 0 || y >= height) continue;
    const idx = y * width + x;
    if (seen.has(idx)) continue;
    if (selection && !selection.has(idx)) continue;
    seen.add(idx);
    validTargets.push(idx);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  if (validTargets.length === 0) return false;

  const snapX0 = Math.max(0, minX - 1);
  const snapY0 = Math.max(0, minY - 1);
  const snapX1 = Math.min(width - 1, maxX + 1);
  const snapY1 = Math.min(height - 1, maxY + 1);
  const snapW = snapX1 - snapX0 + 1;
  const snapH = snapY1 - snapY0 + 1;

  // Read-only packed RGBA snapshot of the neighborhood
  const snap = new Uint32Array(snapW * snapH);
  for (let sy = 0; sy < snapH; sy++) {
    const srcRow = (snapY0 + sy) * width + snapX0;
    const dstRow = sy * snapW;
    for (let sx = 0; sx < snapW; sx++) {
      const val = pixels[srcRow + sx];
      snap[dstRow + sx] = val === EMPTY_PIXEL ? 0 : pixelToPackedImageData(val, paletteUint32);
    }
  }

  let changed = false;

  for (let t = 0; t < validTargets.length; t++) {
    const idx = validTargets[t];
    const x = idx % width;
    const y = (idx / width) | 0;
    const oldVal = pixels[idx];
    const centerPacked = snap[(y - snapY0) * snapW + (x - snapX0)];
    const centerA = (centerPacked >>> 24) & 0xff;

    if (lockAlpha && centerA === 0) continue;
    if (mode === 'sharpen' && centerA === 0) continue;

    // Premultiplied-alpha 3x3 Gaussian neighborhood accumulation
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumAlphaW = 0;
    let totalW = 0;

    let k = 0;
    for (let ky = -1; ky <= 1; ky++) {
      const ny = y + ky;
      for (let kx = -1; kx <= 1; kx++) {
        const kw = BLUR_KERNEL_3X3[k++];
        const nx = x + kx;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        totalW += kw;
        const nPacked = snap[(ny - snapY0) * snapW + (nx - snapX0)];
        const na = (nPacked >>> 24) & 0xff;
        if (na > 0) {
          const aNorm = na / 255;
          const aw = aNorm * kw;
          sumR += (nPacked & 0xff) * aw;
          sumG += ((nPacked >>> 8) & 0xff) * aw;
          sumB += ((nPacked >>> 16) & 0xff) * aw;
          sumAlphaW += aw;
        }
      }
    }

    if (totalW <= 0 || sumAlphaW <= 1e-6) continue;

    const blurR = sumR / sumAlphaW;
    const blurG = sumG / sumAlphaW;
    const blurB = sumB / sumAlphaW;
    const blurA = (sumAlphaW / totalW) * 255;

    const origR = centerPacked & 0xff;
    const origG = (centerPacked >>> 8) & 0xff;
    const origB = (centerPacked >>> 16) & 0xff;

    let outR: number;
    let outG: number;
    let outB: number;
    let outA: number;

    if (mode === 'blur') {
      if (centerA === 0) {
        // Bleeding color gently into empty pixels (only in RGBA without lockAlpha)
        if (colorMode === 'indexed' && blurA * clampedStrength < 128) continue;
        outR = Math.round(blurR);
        outG = Math.round(blurG);
        outB = Math.round(blurB);
        outA = Math.round(blurA * clampedStrength);
      } else {
        outR = Math.round(origR + (blurR - origR) * clampedStrength);
        outG = Math.round(origG + (blurG - origG) * clampedStrength);
        outB = Math.round(origB + (blurB - origB) * clampedStrength);
        outA = lockAlpha ? centerA : Math.round(centerA + (blurA - centerA) * clampedStrength);
      }
    } else {
      // Unsharp Mask: crisp, alpha-preserving, predictable scaling with strength
      const amount = clampedStrength * 1.5;
      outR = Math.round(origR + (origR - blurR) * amount);
      outG = Math.round(origG + (origG - blurG) * amount);
      outB = Math.round(origB + (origB - blurB) * amount);
      outA = centerA;
    }

    outR = Math.max(0, Math.min(255, outR));
    outG = Math.max(0, Math.min(255, outG));
    outB = Math.max(0, Math.min(255, outB));
    outA = Math.max(0, Math.min(255, outA));

    let nextVal: PixelValue;
    if (outA === 0) {
      nextVal = EMPTY_PIXEL;
    } else if (colorMode === 'indexed') {
      nextVal = encodeIndexedPixel(findNearestPaletteIndex(outR, outG, outB, palette));
    } else {
      nextVal = packRGBA(outR, outG, outB, outA);
    }

    if (nextVal !== oldVal) {
      onBeforeWrite?.(idx, oldVal);
      pixels[idx] = nextVal;
      onAfterWrite?.(x, y, idx, nextVal);
      changed = true;
    }
  }

  return changed;
}

// ============================================================================
// 6. Advanced Bucket Fill (Tolerance, Sample All Layers, Opacity, Lock Alpha)
// ============================================================================

export interface AdvancedFloodFillOptions {
  targetPixels: PixelGrid;
  samplePixels?: PixelGrid;
  startX: number;
  startY: number;
  width: number;
  height: number;
  fillValue: PixelValue;
  fillRgb: [number, number, number];
  colorMode: ColorMode;
  palette: string[];
  opacity01: number; // 0..1 (applied in RGBA mode)
  tolerance: number; // 0..255
  contiguous: boolean;
  lockAlpha: boolean;
  selection: SelectionMask | null;
  outBounds?: { minX: number; minY: number; maxX: number; maxY: number };
  recordSpans?: number[];
  onBeforeWrite?: (idx: number, oldVal: PixelValue) => void;
}

/**
 * Scanline / global flood fill supporting color tolerance, Sample All Layers,
 * RGBA brush opacity compositing, and Lock Alpha without infinite loops.
 */
export function floodFillAdvancedInPlace(opts: AdvancedFloodFillOptions): boolean {
  const {
    targetPixels,
    samplePixels,
    startX,
    startY,
    width,
    height,
    fillValue,
    fillRgb,
    colorMode,
    palette,
    opacity01,
    tolerance,
    contiguous,
    lockAlpha,
    selection,
    outBounds,
    recordSpans,
    onBeforeWrite,
  } = opts;

  if (startX < 0 || startX >= width || startY < 0 || startY >= height) return false;
  const startIdx = startY * width + startX;
  if (selection && !selection.has(startIdx)) return false;

  const srcGrid = samplePixels || targetPixels;
  const paletteUint32 = getPackedPalette255(palette);
  const seedVal = srcGrid[startIdx];
  const [seedR, seedG, seedB, seedA] = decodePixelRgba(seedVal, paletteUint32);
  const clampedTol = Math.max(0, Math.min(255, Math.round(tolerance)));
  const useAlphaBlend = colorMode === 'rgba' && (opacity01 < 0.999 || lockAlpha);

  const computeWriteValue = (existingTarget: PixelValue): PixelValue => {
    if (lockAlpha && existingTarget === EMPTY_PIXEL) return EMPTY_PIXEL;
    if (useAlphaBlend) {
      return blendRgbaOver(existingTarget, fillRgb[0], fillRgb[1], fillRgb[2], opacity01, lockAlpha);
    }
    return fillValue;
  };

  // Fast exact no-op check when sampling same layer, tolerance === 0, and target already equals fill
  if (!samplePixels && clampedTol === 0 && !useAlphaBlend && targetPixels[startIdx] === fillValue) {
    return false;
  }

  let changed = false;

  if (!contiguous) {
    const applyAt = (x: number, y: number, idx: number): boolean => {
      if (!packedMatchesTarget(srcGrid[idx], paletteUint32, seedR, seedG, seedB, seedA, clampedTol)) {
        return false;
      }
      const oldVal = targetPixels[idx];
      const nextVal = computeWriteValue(oldVal);
      if (nextVal === oldVal) return false;
      onBeforeWrite?.(idx, oldVal);
      targetPixels[idx] = nextVal;
      changed = true;
      return true;
    };

    if (selection) {
      selection.forEachCoord((x, y, idx) => {
        if (applyAt(x, y, idx)) {
          if (outBounds) {
            if (x < outBounds.minX) outBounds.minX = x;
            if (x > outBounds.maxX) outBounds.maxX = x;
            if (y < outBounds.minY) outBounds.minY = y;
            if (y > outBounds.maxY) outBounds.maxY = y;
          }
          if (recordSpans) recordSpans.push(y, x, x);
        }
      });
    } else {
      for (let y = 0; y < height; y++) {
        const rowOff = y * width;
        let runStart = -1;
        for (let x = 0; x < width; x++) {
          const idx = rowOff + x;
          if (applyAt(x, y, idx)) {
            if (runStart === -1) runStart = x;
          } else if (runStart !== -1) {
            const runEnd = x - 1;
            if (outBounds) {
              if (runStart < outBounds.minX) outBounds.minX = runStart;
              if (runEnd > outBounds.maxX) outBounds.maxX = runEnd;
              if (y < outBounds.minY) outBounds.minY = y;
              if (y > outBounds.maxY) outBounds.maxY = y;
            }
            if (recordSpans) recordSpans.push(y, runStart, runEnd);
            runStart = -1;
          }
        }
        if (runStart !== -1) {
          const runEnd = width - 1;
          if (outBounds) {
            if (runStart < outBounds.minX) outBounds.minX = runStart;
            if (runEnd > outBounds.maxX) outBounds.maxX = runEnd;
            if (y < outBounds.minY) outBounds.minY = y;
            if (y > outBounds.maxY) outBounds.maxY = y;
          }
          if (recordSpans) recordSpans.push(y, runStart, runEnd);
        }
      }
    }
    return changed;
  }

  // Contiguous scanline flood fill with a compact 1-bit visited bitset
  const totalPixels = width * height;
  const visited = new Uint8Array((totalPixels + 7) >> 3);
  const isVisited = (idx: number) => (visited[idx >> 3] & (1 << (idx & 7))) !== 0;
  const markVisited = (idx: number) => {
    visited[idx >> 3] |= 1 << (idx & 7);
  };

  const canFill = (idx: number): boolean => {
    if (isVisited(idx)) return false;
    if (selection && !selection.has(idx)) return false;
    return packedMatchesTarget(srcGrid[idx], paletteUint32, seedR, seedG, seedB, seedA, clampedTol);
  };

  const stackX: number[] = [startX];
  const stackY: number[] = [startY];

  while (stackX.length > 0) {
    const x = stackX.pop()!;
    const y = stackY.pop()!;
    const rowOff = y * width;
    if (!canFill(rowOff + x)) continue;

    let lx = x;
    while (lx > 0 && canFill(rowOff + lx - 1)) {
      lx--;
    }
    let rx = x;
    while (rx + 1 < width && canFill(rowOff + rx + 1)) {
      rx++;
    }

    let spanChanged = false;
    for (let sx = lx; sx <= rx; sx++) {
      const idx = rowOff + sx;
      markVisited(idx);
      const oldVal = targetPixels[idx];
      const nextVal = computeWriteValue(oldVal);
      if (nextVal !== oldVal) {
        onBeforeWrite?.(idx, oldVal);
        targetPixels[idx] = nextVal;
        spanChanged = true;
        changed = true;
      }
    }

    if (spanChanged) {
      if (outBounds) {
        if (lx < outBounds.minX) outBounds.minX = lx;
        if (rx > outBounds.maxX) outBounds.maxX = rx;
        if (y < outBounds.minY) outBounds.minY = y;
        if (y > outBounds.maxY) outBounds.maxY = y;
      }
      if (recordSpans) recordSpans.push(y, lx, rx);
    }

    if (y > 0) {
      const aboveY = y - 1;
      const aboveOff = aboveY * width;
      let inSpan = false;
      for (let sx = lx; sx <= rx; sx++) {
        if (canFill(aboveOff + sx)) {
          if (!inSpan) {
            stackX.push(sx);
            stackY.push(aboveY);
            inSpan = true;
          }
        } else {
          inSpan = false;
        }
      }
    }

    if (y + 1 < height) {
      const belowY = y + 1;
      const belowOff = belowY * width;
      let inSpan = false;
      for (let sx = lx; sx <= rx; sx++) {
        if (canFill(belowOff + sx)) {
          if (!inSpan) {
            stackX.push(sx);
            stackY.push(belowY);
            inSpan = true;
          }
        } else {
          inSpan = false;
        }
      }
    }
  }

  return changed;
}

// ============================================================================
// 7. Accurate 1x1 Composited Eyedropper Sampling (Blend Modes + Opacity + Bitmaps)
// ============================================================================

export interface SampledColor {
  hex: string;
  r: number;
  g: number;
  b: number;
  a: number;
}

let sampleDstCanvas: HTMLCanvasElement | null = null;
let sampleDstCtx: CanvasRenderingContext2D | null = null;
let sampleSrcCanvas: HTMLCanvasElement | null = null;
let sampleSrcCtx: CanvasRenderingContext2D | null = null;

function ensureSampleCanvases(): [CanvasRenderingContext2D, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  if (!sampleDstCanvas) {
    sampleDstCanvas = document.createElement('canvas');
    sampleDstCanvas.width = 1;
    sampleDstCanvas.height = 1;
    sampleDstCtx = sampleDstCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (!sampleSrcCanvas) {
    sampleSrcCanvas = document.createElement('canvas');
    sampleSrcCanvas.width = 1;
    sampleSrcCanvas.height = 1;
    sampleSrcCtx = sampleSrcCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (!sampleDstCtx || !sampleSrcCtx) return null;
  return [sampleDstCtx, sampleSrcCtx];
}

function readSingleLayerPixelRgba(
  rawPx: PixelGrid | undefined,
  x: number,
  y: number,
  width: number,
  palette: string[],
  paletteUint32: Uint32Array
): [number, number, number, number] | null {
  if (!rawPx) return null;
  const pendingVal = samplePendingBitmapPixel(rawPx, x, y);
  if (pendingVal !== null) {
    if (pendingVal === EMPTY_PIXEL) return null;
    const packed = pixelToPackedImageData(pendingVal, paletteUint32);
    const a = (packed >>> 24) & 0xff;
    if (a === 0) return null;
    return [packed & 0xff, (packed >>> 8) & 0xff, (packed >>> 16) & 0xff, a];
  }
  const px = resolveHydratedPixelGrid(rawPx) ?? rawPx;
  const idx = y * width + x;
  if (idx < 0 || idx >= px.length) return null;
  const val = px[idx];
  if (val === EMPTY_PIXEL) return null;
  if (isIndexedPixel(val)) {
    const rgb = pixelToRgb(val, palette);
    return rgb ? [rgb[0], rgb[1], rgb[2], 255] : null;
  }
  const a = (val >>> 24) & 0xff;
  if (a === 0) return null;
  return [val & 0xff, (val >>> 8) & 0xff, (val >>> 16) & 0xff, a];
}

/**
 * Samples the color at (x, y) either from the active layer alone or as an exact
 * bottom-to-top composited pixel across all visible layers (respecting group opacity,
 * layer opacity, all 19 blend modes, and unhydrated 4K ImageBitmaps).
 */
export function sampleCompositedPixelAt(
  state: Pick<ProjectState, 'width' | 'height' | 'layers' | 'frames' | 'activeLayerId' | 'palette'>,
  frameIndex: number,
  x: number,
  y: number,
  sampleAllLayers: boolean
): SampledColor | null {
  if (x < 0 || x >= state.width || y < 0 || y >= state.height) return null;
  const frame = state.frames[frameIndex];
  if (!frame) return null;

  const paletteUint32 = getPackedPalette255(state.palette);

  if (!sampleAllLayers) {
    const rawPx = frame.layerData[state.activeLayerId];
    const rgba = readSingleLayerPixelRgba(rawPx, x, y, state.width, state.palette, paletteUint32);
    if (!rgba || rgba[3] === 0) return null;
    return {
      r: rgba[0],
      g: rgba[1],
      b: rgba[2],
      a: rgba[3],
      hex: rgbToHex(rgba[0], rgba[1], rgba[2]),
    };
  }

  const parentMap = getLayerParentMap(state.layers);
  const canvases = ensureSampleCanvases();

  // Collect contributing visible layers (bottom-to-top, matching renderer order)
  const contributions: { layer: Layer; rgba: [number, number, number, number]; opacity: number }[] = [];
  for (let i = 0; i < state.layers.length; i++) {
    const layer = state.layers[i];
    if (layer.type === 'group') continue;
    if (!isLayerVisible(layer, state.layers, parentMap)) continue;
    const effOpacity = getEffectiveLayerOpacity(layer, state.layers, parentMap);
    if (effOpacity <= 0) continue;
    const rgba = readSingleLayerPixelRgba(
      frame.layerData[layer.id],
      x,
      y,
      state.width,
      state.palette,
      paletteUint32
    );
    if (!rgba || rgba[3] === 0) continue;
    contributions.push({ layer, rgba, opacity: effOpacity / 100 });
  }

  if (contributions.length === 0) return null;

  // Fast path: single normal-blend opaque pixel
  if (contributions.length === 1 && contributions[0].layer.blendMode === 'normal') {
    const { rgba, opacity } = contributions[0];
    const outA = Math.round(rgba[3] * opacity);
    if (outA <= 0) return null;
    return {
      r: rgba[0],
      g: rgba[1],
      b: rgba[2],
      a: outA,
      hex: rgbToHex(rgba[0], rgba[1], rgba[2]),
    };
  }

  // Exact 1x1 canvas composite supporting all 19 blend modes
  if (canvases) {
    const [dstCtx, srcCtx] = canvases;
    dstCtx.globalAlpha = 1;
    dstCtx.globalCompositeOperation = 'source-over';
    dstCtx.clearRect(0, 0, 1, 1);

    for (let i = 0; i < contributions.length; i++) {
      const { layer, rgba, opacity } = contributions[i];
      srcCtx.clearRect(0, 0, 1, 1);
      srcCtx.fillStyle = `rgba(${rgba[0]}, ${rgba[1]}, ${rgba[2]}, ${rgba[3] / 255})`;
      srcCtx.fillRect(0, 0, 1, 1);

      if (layer.blendMode === 'subtract' || layer.blendMode === 'divide') {
        applyCustomBlendOnCanvas(
          dstCtx,
          srcCtx.canvas,
          layer.blendMode,
          opacity,
          0,
          0,
          1,
          1,
          0,
          0,
          1,
          1
        );
      } else {
        dstCtx.globalAlpha = opacity;
        dstCtx.globalCompositeOperation = getCompositeOp(layer.blendMode);
        dstCtx.drawImage(srcCtx.canvas, 0, 0);
      }
    }
    dstCtx.globalAlpha = 1;
    dstCtx.globalCompositeOperation = 'source-over';

    const data = dstCtx.getImageData(0, 0, 1, 1).data;
    if (data[3] === 0) return null;
    return {
      r: data[0],
      g: data[1],
      b: data[2],
      a: data[3],
      hex: rgbToHex(data[0], data[1], data[2]),
    };
  }

  // Software fallback (e.g. Node unit tests without DOM canvas)
  let accPacked = EMPTY_PIXEL;
  for (let i = 0; i < contributions.length; i++) {
    const { rgba, opacity } = contributions[i];
    accPacked = blendRgbaOver(accPacked, rgba[0], rgba[1], rgba[2], (rgba[3] / 255) * opacity, false);
  }
  const outA = (accPacked >>> 24) & 0xff;
  if (outA === 0) return null;
  const outR = accPacked & 0xff;
  const outG = (accPacked >>> 8) & 0xff;
  const outB = (accPacked >>> 16) & 0xff;
  return { r: outR, g: outG, b: outB, a: outA, hex: rgbToHex(outR, outG, outB) };
}
