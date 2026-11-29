import { ColorMode, Frame, PixelGrid } from '../types';
import {
  EMPTY_PIXEL,
  createPixelGrid,
  encodeIndexedPixel,
  findNearestPaletteIndex,
  getPackedPalette255,
  hexToRgb,
  packRGBA,
  pixelToPackedImageData,
} from './pixelBuffer';

function buildPaletteRgbFlat(palette: string[]): Uint8Array {
  const len = palette.length;
  const out = new Uint8Array(len * 3);
  for (let i = 0; i < len; i++) {
    const hex = palette[i];
    if (hex) {
      const [r, g, b] = hexToRgb(hex);
      const off = i * 3;
      out[off] = r;
      out[off + 1] = g;
      out[off + 2] = b;
    }
  }
  return out;
}

/**
 * Memory-efficient Floyd-Steinberg dithering using a 2-row rolling error buffer
 * (~92 KB on 4K instead of ~100 MB for three full-frame Float32Arrays) and inline
 * bitwise RGB unpacking (zero per-pixel array allocations).
 */
export function applyFloydSteinbergDitherFast(
  sourceGrid: PixelGrid,
  targetGrid: PixelGrid,
  width: number,
  height: number,
  sourcePalette: string[],
  newPalette: string[]
): void {
  if (width <= 0 || height <= 0 || newPalette.length === 0) return;

  const srcPalRgb = buildPaletteRgbFlat(sourcePalette);
  const newPalRgb = buildPaletteRgbFlat(newPalette);
  const srcPalLen = sourcePalette.length;

  // Padded by 1 pixel on left and right to avoid inner-loop boundary checks
  const rowStride = (width + 2) * 3;
  let curErr = new Float32Array(rowStride);
  let nextErr = new Float32Array(rowStride);

  const srcLen = sourceGrid.length;
  const maxPx = Math.min(srcLen, width * height);

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    if (rowOff >= maxPx) break;
    const rowEnd = Math.min(width, maxPx - rowOff);

    for (let x = 0; x < rowEnd; x++) {
      const i = rowOff + x;
      const val = sourceGrid[i];
      if (val === EMPTY_PIXEL) continue;

      let sr: number;
      let sg: number;
      let sb: number;
      if ((val >>> 24) !== 0) {
        sr = val & 0xff;
        sg = (val >>> 8) & 0xff;
        sb = (val >>> 16) & 0xff;
      } else {
        const idx = val - 1;
        if (idx < 0 || idx >= srcPalLen) continue;
        const pOff = idx * 3;
        sr = srcPalRgb[pOff];
        sg = srcPalRgb[pOff + 1];
        sb = srcPalRgb[pOff + 2];
      }

      const eOff = (x + 1) * 3;
      let curR = sr + curErr[eOff];
      let curG = sg + curErr[eOff + 1];
      let curB = sb + curErr[eOff + 2];
      if (curR < 0) curR = 0;
      else if (curR > 255) curR = 255;
      if (curG < 0) curG = 0;
      else if (curG > 255) curG = 255;
      if (curB < 0) curB = 0;
      else if (curB > 255) curB = 255;

      const paletteIndex = findNearestPaletteIndex(curR, curG, curB, newPalette);
      targetGrid[i] = encodeIndexedPixel(paletteIndex);

      const npOff = paletteIndex * 3;
      const errR = curR - newPalRgb[npOff];
      const errG = curG - newPalRgb[npOff + 1];
      const errB = curB - newPalRgb[npOff + 2];

      // (x + 1, y): 7/16
      const rightOff = eOff + 3;
      curErr[rightOff] += errR * (7 / 16);
      curErr[rightOff + 1] += errG * (7 / 16);
      curErr[rightOff + 2] += errB * (7 / 16);

      // (x - 1, y + 1): 3/16
      const blOff = eOff - 3;
      nextErr[blOff] += errR * (3 / 16);
      nextErr[blOff + 1] += errG * (3 / 16);
      nextErr[blOff + 2] += errB * (3 / 16);

      // (x, y + 1): 5/16
      nextErr[eOff] += errR * (5 / 16);
      nextErr[eOff + 1] += errG * (5 / 16);
      nextErr[eOff + 2] += errB * (5 / 16);

      // (x + 1, y + 1): 1/16
      nextErr[rightOff] += errR * (1 / 16);
      nextErr[rightOff + 1] += errG * (1 / 16);
      nextErr[rightOff + 2] += errB * (1 / 16);
    }

    // Swap rolling error rows and zero the next row
    const tmp = curErr;
    curErr = nextErr;
    nextErr = tmp;
    nextErr.fill(0);
  }
}

export function convertLayerColorMode(
  sourceGrid: PixelGrid,
  width: number,
  height: number,
  targetMode: ColorMode,
  palette: string[],
  ditheringEnabled: boolean
): PixelGrid {
  const totalPixels = width * height;
  if (targetMode === 'indexed') {
    if (palette.length === 0) return sourceGrid;
    const targetGrid = createPixelGrid(totalPixels);
    if (ditheringEnabled) {
      applyFloydSteinbergDitherFast(sourceGrid, targetGrid, width, height, palette, palette);
      return targetGrid;
    }

    const palRgb = buildPaletteRgbFlat(palette);
    const palLen = palette.length;
    const len = Math.min(sourceGrid.length, totalPixels);
    for (let i = 0; i < len; i++) {
      const val = sourceGrid[i];
      if (val === EMPTY_PIXEL) continue;
      let r: number;
      let g: number;
      let b: number;
      if ((val >>> 24) !== 0) {
        r = val & 0xff;
        g = (val >>> 8) & 0xff;
        b = (val >>> 16) & 0xff;
      } else {
        const idx = val - 1;
        if (idx < 0 || idx >= palLen) continue;
        const off = idx * 3;
        r = palRgb[off];
        g = palRgb[off + 1];
        b = palRgb[off + 2];
      }
      targetGrid[i] = encodeIndexedPixel(findNearestPaletteIndex(r, g, b, palette));
    }
    return targetGrid;
  }

  // Indexed -> RGBA
  const paletteUint32 = getPackedPalette255(palette);
  const fallbackBlack = packRGBA(0, 0, 0, 255);
  const dst = createPixelGrid(sourceGrid.length);
  for (let i = 0; i < sourceGrid.length; i++) {
    const val = sourceGrid[i];
    if (val === EMPTY_PIXEL) continue;
    const packed = pixelToPackedImageData(val, paletteUint32);
    dst[i] = packed !== 0 ? packed : fallbackBlack;
  }
  return dst;
}

export function convertFramesColorMode(
  frames: Frame[],
  width: number,
  height: number,
  targetMode: ColorMode,
  palette: string[],
  ditheringEnabled: boolean
): Frame[] {
  if (targetMode === 'indexed' && palette.length === 0) return frames;
  return frames.map((f) => {
    const newLayerData: Record<string, PixelGrid> = {};
    const keys = Object.keys(f.layerData);
    for (let k = 0; k < keys.length; k++) {
      const lid = keys[k];
      newLayerData[lid] = convertLayerColorMode(
        f.layerData[lid],
        width,
        height,
        targetMode,
        palette,
        ditheringEnabled
      );
    }
    return { ...f, layerData: newLayerData };
  });
}
