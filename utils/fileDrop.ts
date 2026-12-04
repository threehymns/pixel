import React from 'react';
import { PixelGrid } from '../types';
import {
  createPixelGrid,
  isLittleEndian,
  setPixelGridHasContent,
} from './pixelBuffer';

const IMAGE_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.svg',
  '.avif',
  '.ico',
];

const PROJECT_EXTENSIONS = ['.aseprite', '.ase', '.json', '.pxa'];

export function isImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) {
    return true;
  }
  const lower = file.name.toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function isOpenableFile(file: File): boolean {
  if (isImageFile(file)) return true;
  const lower = file.name.toLowerCase();
  return PROJECT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function isFileDragEvent(e: React.DragEvent | DragEvent): boolean {
  const dt = e.dataTransfer;
  if (!dt) return false;
  const types = dt.types;
  if (!types) return false;
  for (let i = 0; i < types.length; i++) {
    if (types[i] === 'Files') return true;
  }
  return false;
}

export function extractDroppedFiles(e: React.DragEvent | DragEvent): File[] {
  const files = e.dataTransfer?.files;
  if (!files || files.length === 0) return [];
  return Array.from(files);
}

/**
 * Decodes an image File directly into a canvas-sized RGBA PixelGrid.
 * Images smaller than or equal to the canvas are centered at 1:1 pixel fidelity.
 * Larger images are proportionally fit inside the canvas bounds and centered.
 */
export async function decodeImageFileFittedToCanvas(
  file: File,
  canvasWidth: number,
  canvasHeight: number
): Promise<PixelGrid> {
  const renderSourceToGrid = (
    source: CanvasImageSource,
    srcW: number,
    srcH: number
  ): PixelGrid => {
    const safeSrcW = Math.max(1, srcW);
    const safeSrcH = Math.max(1, srcH);
    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Failed to get canvas context');

    let dstW = safeSrcW;
    let dstH = safeSrcH;
    const needsScale = safeSrcW > canvasWidth || safeSrcH > canvasHeight;
    if (needsScale) {
      const scale = Math.min(canvasWidth / safeSrcW, canvasHeight / safeSrcH);
      dstW = Math.max(1, Math.round(safeSrcW * scale));
      dstH = Math.max(1, Math.round(safeSrcH * scale));
    }

    const offsetX = Math.floor((canvasWidth - dstW) / 2);
    const offsetY = Math.floor((canvasHeight - dstH) / 2);

    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
    ctx.imageSmoothingEnabled = needsScale;
    if (needsScale && 'imageSmoothingQuality' in ctx) {
      ctx.imageSmoothingQuality = 'high';
    }
    ctx.drawImage(source, offsetX, offsetY, dstW, dstH);

    const imageData = ctx.getImageData(0, 0, canvasWidth, canvasHeight);
    canvas.width = 0;
    canvas.height = 0;

    const raw = imageData.data;
    const pixelCount = canvasWidth * canvasHeight;
    let hasContent = false;

    if (
      isLittleEndian &&
      raw.byteOffset === 0 &&
      raw.byteLength === raw.buffer.byteLength
    ) {
      const u32 = new Uint32Array(raw.buffer, 0, pixelCount);
      for (let i = 0; i < pixelCount; i++) {
        if ((u32[i] >>> 24) === 0) {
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
        pixels[i] =
          ((a << 24) | (raw[p + 2] << 16) | (raw[p + 1] << 8) | raw[p]) >>> 0;
        hasContent = true;
      }
    }
    setPixelGridHasContent(pixels, hasContent);
    return pixels;
  };

  const lowerName = file.name.toLowerCase();
  if (typeof createImageBitmap === 'function' && !lowerName.endsWith('.svg')) {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        return renderSourceToGrid(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall back to HTMLImageElement below
    }
  }

  return new Promise<PixelGrid>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || canvasWidth;
        const h = img.naturalHeight || img.height || canvasHeight;
        resolve(renderSourceToGrid(img, w, h));
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Failed to decode image "${file.name}"`));
    };
    img.src = objectUrl;
  });
}
