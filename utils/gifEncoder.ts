import { GifWriter } from 'omggif';

export interface GifFrameInput {
  rgba: Uint8Array;
  delayCentiseconds: number;
}

interface PaletteResult {
  indexedPixels: Uint8Array;
  palette: number[];
  transparentIndex: number;
}

/**
 * Fast, bounded-memory palette quantizer suitable for both pixel art (exact <= 256 colors)
 * and 4K photos (5-bit RGB histogram with 32,768 bins + O(1) LUT pixel mapping, zero unbounded Map).
 */
export function quantizeRgbaFrameForGif(
  imgData: Uint8Array | Uint8ClampedArray,
  totalPixels: number,
  allowTransparency: boolean
): PaletteResult {
  let hasTransparent = false;
  const exactColorMap = new Map<number, number>();
  let exceededExactCap = false;

  // Pass 1a: exact color check up to 256 colors (zero quality loss for pixel art)
  for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
    if (imgData[p + 3] < 128 && allowTransparency) {
      hasTransparent = true;
    } else if (!exceededExactCap) {
      const rgb = (imgData[p] << 16) | (imgData[p + 1] << 8) | imgData[p + 2];
      if (!exactColorMap.has(rgb)) {
        if (exactColorMap.size >= 256) {
          exceededExactCap = true;
          exactColorMap.clear();
        } else {
          exactColorMap.set(rgb, exactColorMap.size);
        }
      }
    }
  }

  const transparentIndex = hasTransparent ? 0 : -1;
  const maxOpaqueColors = hasTransparent ? 255 : 256;
  const palette: number[] = [];
  if (hasTransparent) {
    palette.push(0x000000);
  }

  const indexedPixels = new Uint8Array(totalPixels);

  // Fast exact path (<= 255/256 unique colors)
  if (!exceededExactCap && exactColorMap.size <= maxOpaqueColors) {
    const colorToIdx = new Map<number, number>();
    exactColorMap.forEach((_v, rgb) => {
      const pIdx = palette.length;
      palette.push(rgb);
      colorToIdx.set(rgb, pIdx);
    });
    while (palette.length < 2) palette.push(0x000000);

    for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
      if (imgData[p + 3] < 128 && allowTransparency) {
        indexedPixels[i] = transparentIndex;
      } else {
        const rgb = (imgData[p] << 16) | (imgData[p + 1] << 8) | imgData[p + 2];
        indexedPixels[i] = colorToIdx.get(rgb) ?? (hasTransparent ? 1 : 0);
      }
    }

    return { indexedPixels, palette, transparentIndex };
  }

  // High-color / 4K photographic path: fixed 5-bit RGB histogram (32,768 bins)
  const BIN_COUNT = 32768;
  const counts = new Uint32Array(BIN_COUNT);
  const sumR = new Float64Array(BIN_COUNT);
  const sumG = new Float64Array(BIN_COUNT);
  const sumB = new Float64Array(BIN_COUNT);

  // Sample every 2nd pixel on >2MP frames for histogram building (2x faster, virtually identical palette)
  const stride = totalPixels > 2_000_000 ? 2 : 1;
  for (let i = 0; i < totalPixels; i += stride) {
    const p = i * 4;
    if (imgData[p + 3] < 128 && allowTransparency) continue;
    const r = imgData[p];
    const g = imgData[p + 1];
    const b = imgData[p + 2];
    const bin = ((r >>> 3) << 10) | ((g >>> 3) << 5) | (b >>> 3);
    counts[bin]++;
    sumR[bin] += r;
    sumG[bin] += g;
    sumB[bin] += b;
  }

  const populatedBins: number[] = [];
  for (let bin = 0; bin < BIN_COUNT; bin++) {
    if (counts[bin] > 0) populatedBins.push(bin);
  }
  populatedBins.sort((a, b) => counts[b] - counts[a]);

  // Select up to maxOpaqueColors representative centroids
  const topCount = Math.min(maxOpaqueColors, populatedBins.length);
  const palR = new Uint8Array(topCount + (hasTransparent ? 1 : 0));
  const palG = new Uint8Array(topCount + (hasTransparent ? 1 : 0));
  const palB = new Uint8Array(topCount + (hasTransparent ? 1 : 0));

  for (let i = 0; i < topCount; i++) {
    const bin = populatedBins[i];
    const c = counts[bin];
    const r = Math.min(255, Math.max(0, Math.round(sumR[bin] / c)));
    const g = Math.min(255, Math.max(0, Math.round(sumG[bin] / c)));
    const b = Math.min(255, Math.max(0, Math.round(sumB[bin] / c)));
    const pIdx = palette.length;
    palette.push((r << 16) | (g << 8) | b);
    palR[pIdx] = r;
    palG[pIdx] = g;
    palB[pIdx] = b;
  }
  while (palette.length < 2) {
    palette.push(0x000000);
  }

  // Lazy 5-bit RGB LUT (32 KB) so mapping 8.3M pixels is O(1) per pixel
  const lut = new Int16Array(BIN_COUNT);
  lut.fill(-1);
  const startIdx = hasTransparent ? 1 : 0;
  const palLen = palette.length;

  for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
    if (imgData[p + 3] < 128 && allowTransparency) {
      indexedPixels[i] = transparentIndex;
      continue;
    }
    const r5 = imgData[p] >>> 3;
    const g5 = imgData[p + 1] >>> 3;
    const b5 = imgData[p + 2] >>> 3;
    const bin = (r5 << 10) | (g5 << 5) | b5;
    let mapped = lut[bin];
    if (mapped < 0) {
      const qr = (r5 << 3) | (r5 >>> 2);
      const qg = (g5 << 3) | (g5 >>> 2);
      const qb = (b5 << 3) | (b5 >>> 2);
      let minDist = Infinity;
      let bestIdx = startIdx;
      for (let pi = startIdx; pi < palLen; pi++) {
        const dr = qr - palR[pi];
        const dg = qg - palG[pi];
        const db = qb - palB[pi];
        const dist = 0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db;
        if (dist < minDist) {
          minDist = dist;
          bestIdx = pi;
          if (dist === 0) break;
        }
      }
      lut[bin] = bestIdx;
      mapped = bestIdx;
    }
    indexedPixels[i] = mapped;
  }

  return { indexedPixels, palette, transparentIndex };
}

/**
 * Encodes an array of RGBA frames into a GIF Uint8Array (worker-safe, zero DOM dependencies).
 */
export function encodeGifFromRgbaFrames(
  width: number,
  height: number,
  frames: GifFrameInput[],
  loop: number,
  allowTransparency: boolean,
  onProgress?: (percent: number) => void
): Uint8Array {
  const totalPixels = width * height;
  // Estimate safe upper bound for LZW output without allocating 5x uncompressed size on 4K
  const perFrameBudget = Math.ceil(totalPixels * 1.35) + 4096;
  const maxBufferSize = perFrameBudget * frames.length + 4096;
  const buffer = new Uint8Array(maxBufferSize);
  const writer = new GifWriter(buffer, width, height, { loop });

  for (let f = 0; f < frames.length; f++) {
    const frame = frames[f];
    const { indexedPixels, palette, transparentIndex } = quantizeRgbaFrameForGif(
      frame.rgba,
      totalPixels,
      allowTransparency
    );

    // Ensure palette size is a power of 2 (omggif requires 2^n length >= 2, <= 256)
    let pow2 = 2;
    while (pow2 < palette.length && pow2 < 256) pow2 <<= 1;
    while (palette.length < pow2) palette.push(0x000000);

    writer.addFrame(0, 0, width, height, indexedPixels as unknown as number[], {
      delay: frame.delayCentiseconds,
      palette,
      transparent: transparentIndex >= 0 ? transparentIndex : undefined,
      disposal: 2,
    });

    if (onProgress) {
      onProgress(Math.round(((f + 1) / frames.length) * 100));
    }
  }

  const endPos = writer.end();
  return buffer.slice(0, endPos);
}
