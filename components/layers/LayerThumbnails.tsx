import React, { useEffect, useRef } from 'react';
import { Frame, Layer, PixelGrid } from '../../types';
import {
  applyCustomBlendOnCanvas,
  getCompositeOp,
  getEffectiveLayerOpacity,
  getGroupChildren,
  getLayerParentMap,
  getPackedPalette255,
  isLayerVisible,
  pixelToPackedImageData,
} from '../../utils';
import { getPendingLayerBitmap, resolveHydratedPixelGrid } from '../../utils/layerBitmapCache';
import { cn } from '../../lib/utils';
import {
  computeLayerContentBounds,
  LayerContentBounds,
  ThumbnailBounds,
  ThumbnailSize,
} from './layerUtils';

const THUMB_PX_MAP: Record<Exclude<ThumbnailSize, 'none'>, number> = {
  small: 20,
  medium: 28,
  large: 40,
};

interface ThumbScratch {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  imageData: ImageData;
  data32: Uint32Array;
}

const scratchBySize = new Map<number, ThumbScratch>();

function getThumbScratch(thumbPx: number): ThumbScratch | null {
  const existing = scratchBySize.get(thumbPx);
  if (existing) return existing;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = thumbPx;
  canvas.height = thumbPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const imageData = ctx.createImageData(thumbPx, thumbPx);
  const data32 = new Uint32Array(imageData.data.buffer);
  const created: ThumbScratch = { canvas, ctx, imageData, data32 };
  scratchBySize.set(thumbPx, created);
  return created;
}

function getThumbPlacement(
  srcW: number,
  srcH: number,
  boundsMode: ThumbnailBounds,
  thumbPx: number
): { dstX: number; dstY: number; dstW: number; dstH: number } {
  const pad = boundsMode === 'layer' ? 2 : 0;
  const avail = Math.max(1, thumbPx - pad * 2);
  const scale = Math.min(avail / Math.max(1, srcW), avail / Math.max(1, srcH));
  const dstW = Math.max(1, Math.min(avail, Math.round(srcW * scale)));
  const dstH = Math.max(1, Math.min(avail, Math.round(srcH * scale)));
  const dstX = Math.floor((thumbPx - dstW) / 2);
  const dstY = Math.floor((thumbPx - dstH) / 2);
  return { dstX, dstY, dstW, dstH };
}

function rasterizeDownsampledGrid(
  target32: Uint32Array,
  pixels: PixelGrid,
  paletteUint32: Uint32Array,
  width: number,
  height: number,
  srcX: number,
  srcY: number,
  srcW: number,
  srcH: number,
  dstX: number,
  dstY: number,
  dstW: number,
  dstH: number,
  thumbPx: number
): void {
  const totalSrc = pixels.length;
  target32.fill(0);
  for (let ty = 0; ty < dstH; ty++) {
    const sy = srcY + Math.min(srcH - 1, Math.floor((ty * srcH) / dstH));
    if (sy < 0 || sy >= height) continue;
    const srcRow = sy * width;
    const dstRow = (dstY + ty) * thumbPx + dstX;
    for (let tx = 0; tx < dstW; tx++) {
      const sx = srcX + Math.min(srcW - 1, Math.floor((tx * srcW) / dstW));
      if (sx < 0 || sx >= width) continue;
      const srcIdx = srcRow + sx;
      if (srcIdx >= totalSrc) continue;
      const val = pixels[srcIdx];
      if (val !== 0) {
        target32[dstRow + tx] = pixelToPackedImageData(val, paletteUint32);
      }
    }
  }
}

function drawPixelGridToCanvas(
  canvas: HTMLCanvasElement,
  pixels: PixelGrid | undefined,
  palette: string[],
  width: number,
  height: number,
  boundsMode: ThumbnailBounds,
  thumbPx: number
): boolean {
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.clearRect(0, 0, thumbPx, thumbPx);

  if (!pixels || width <= 0 || height <= 0) return false;

  const pendingBmp = getPendingLayerBitmap(pixels);
  if (pendingBmp) {
    const { dstX, dstY, dstW, dstH } = getThumbPlacement(width, height, 'canvas', thumbPx);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(pendingBmp.bitmap, dstX, dstY, dstW, dstH);
    return true;
  }

  const hydrated = resolveHydratedPixelGrid(pixels);
  if (!hydrated) return false;

  let srcX = 0;
  let srcY = 0;
  let srcW = width;
  let srcH = height;

  if (boundsMode === 'layer') {
    const contentBounds = computeLayerContentBounds(hydrated, width, height);
    if (!contentBounds) return false;
    srcX = contentBounds.minX;
    srcY = contentBounds.minY;
    srcW = contentBounds.w;
    srcH = contentBounds.h;
  }

  const { dstX, dstY, dstW, dstH } = getThumbPlacement(srcW, srcH, boundsMode, thumbPx);
  const scratch = getThumbScratch(thumbPx);
  if (!scratch) return false;

  const paletteUint32 = getPackedPalette255(palette);
  rasterizeDownsampledGrid(
    scratch.data32,
    hydrated,
    paletteUint32,
    width,
    height,
    srcX,
    srcY,
    srcW,
    srcH,
    dstX,
    dstY,
    dstW,
    dstH,
    thumbPx
  );

  // Check if any pixel in the downsampled region was opaque; for 'canvas' bounds verify content exists.
  let hasVisible = false;
  for (let i = 0; i < scratch.data32.length; i++) {
    if (scratch.data32[i] !== 0) {
      hasVisible = true;
      break;
    }
  }
  if (!hasVisible && boundsMode === 'canvas') {
    const contentBounds = computeLayerContentBounds(hydrated, width, height);
    if (!contentBounds) return false;
    hasVisible = true;
  }

  ctx.putImageData(scratch.imageData, 0, 0);
  return hasVisible;
}

export interface PixelLayerThumbnailProps {
  pixelGrid: PixelGrid | undefined;
  palette: string[];
  width: number;
  height: number;
  size: Exclude<ThumbnailSize, 'none'>;
  bounds: ThumbnailBounds;
  isActive: boolean;
  onSelectPixels?: (e: React.MouseEvent) => void;
}

export const PixelLayerThumbnail: React.FC<PixelLayerThumbnailProps> = ({
  pixelGrid,
  palette,
  width,
  height,
  size,
  bounds,
  isActive,
  onSelectPixels,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const px = THUMB_PX_MAP[size];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const hasPixels = drawPixelGridToCanvas(canvas, pixelGrid, palette, width, height, bounds, px);
    if (containerRef.current) {
      containerRef.current.dataset.empty = hasPixels ? 'false' : 'true';
    }
  }, [pixelGrid, palette, width, height, bounds, px]);

  return (
    <div
      ref={containerRef}
      data-empty="true"
      style={{ width: px, height: px }}
      className={cn(
        'group/thumb checkerboard-alpha relative flex shrink-0 items-center justify-center overflow-hidden rounded-sm border transition-colors',
        isActive
          ? 'border-primary/80 ring-1 ring-primary/35'
          : 'border-border group-hover/row:border-border-strong',
        onSelectPixels && 'cursor-pointer'
      )}
      onClick={(e) => {
        if ((e.ctrlKey || e.metaKey) && onSelectPixels) {
          e.stopPropagation();
          onSelectPixels(e);
        }
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <canvas ref={canvasRef} width={px} height={px} className="pixelated h-full w-full block" />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden rounded-sm border border-dashed border-muted-foreground/25 group-data-[empty=true]/thumb:block"
      />
    </div>
  );
};

interface GroupLayerSnapshot {
  id: string;
  blendMode: Layer['blendMode'];
  effectiveOpacity: number;
  pixels: PixelGrid;
}

interface GroupRenderSignature {
  palette: string[];
  width: number;
  height: number;
  bounds: ThumbnailBounds;
  thumbPx: number;
  items: GroupLayerSnapshot[];
}

function sameGroupSignature(a: GroupRenderSignature | null, b: GroupRenderSignature): boolean {
  if (!a) return false;
  if (
    a.palette !== b.palette ||
    a.width !== b.width ||
    a.height !== b.height ||
    a.bounds !== b.bounds ||
    a.thumbPx !== b.thumbPx ||
    a.items.length !== b.items.length
  ) {
    return false;
  }
  for (let i = 0; i < a.items.length; i++) {
    const ai = a.items[i];
    const bi = b.items[i];
    if (
      ai.id !== bi.id ||
      ai.blendMode !== bi.blendMode ||
      ai.effectiveOpacity !== bi.effectiveOpacity ||
      ai.pixels !== bi.pixels
    ) {
      return false;
    }
  }
  return true;
}

export interface GroupCompositeThumbnailProps {
  groupId: string;
  layers: Layer[];
  activeFrame: Frame | undefined;
  palette: string[];
  width: number;
  height: number;
  size: Exclude<ThumbnailSize, 'none'>;
  bounds: ThumbnailBounds;
  isActive: boolean;
  onSelectPixels?: (e: React.MouseEvent) => void;
}

export const GroupCompositeThumbnail: React.FC<GroupCompositeThumbnailProps> = ({
  groupId,
  layers,
  activeFrame,
  palette,
  width,
  height,
  size,
  bounds,
  isActive,
  onSelectPixels,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastSigRef = useRef<GroupRenderSignature | null>(null);
  const px = THUMB_PX_MAP[size];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!activeFrame || width <= 0 || height <= 0) {
      lastSigRef.current = null;
      ctx.clearRect(0, 0, px, px);
      return;
    }

    const parentMap = getLayerParentMap(layers);
    const descendants = getGroupChildren(groupId, layers).filter((l) => l.type !== 'group');
    const items: GroupLayerSnapshot[] = [];

    for (let i = 0; i < descendants.length; i++) {
      const l = descendants[i];
      if (!isLayerVisible(l, layers, parentMap)) continue;
      const rawPx = activeFrame.layerData[l.id];
      if (!rawPx) continue;
      const effectiveOpacity = getEffectiveLayerOpacity(l, layers, parentMap);
      if (effectiveOpacity <= 0) continue;
      items.push({
        id: l.id,
        blendMode: l.blendMode,
        effectiveOpacity,
        pixels: rawPx,
      });
    }

    const nextSig: GroupRenderSignature = {
      palette,
      width,
      height,
      bounds,
      thumbPx: px,
      items,
    };

    if (sameGroupSignature(lastSigRef.current, nextSig)) return;
    lastSigRef.current = nextSig;

    ctx.clearRect(0, 0, px, px);
    if (items.length === 0) return;

    const scratch = getThumbScratch(px);
    if (!scratch) return;

    // Composite directly at thumbnail resolution to avoid full-canvas allocations and GPU readbacks.
    let srcX = 0;
    let srcY = 0;
    let srcW = width;
    let srcH = height;

    if (bounds === 'layer') {
      let union: LayerContentBounds | null = null;
      let hasPendingBmp = false;
      for (let i = 0; i < items.length; i++) {
        const pending = getPendingLayerBitmap(items[i].pixels);
        if (pending) {
          hasPendingBmp = true;
          break;
        }
        const hydrated = resolveHydratedPixelGrid(items[i].pixels);
        const b = computeLayerContentBounds(hydrated ?? undefined, width, height);
        if (!b) continue;
        if (!union) {
          union = { ...b };
        } else {
          union.minX = Math.min(union.minX, b.minX);
          union.minY = Math.min(union.minY, b.minY);
          union.maxX = Math.max(union.maxX, b.maxX);
          union.maxY = Math.max(union.maxY, b.maxY);
          union.w = union.maxX - union.minX + 1;
          union.h = union.maxY - union.minY + 1;
        }
      }
      if (!hasPendingBmp) {
        if (!union) return;
        srcX = union.minX;
        srcY = union.minY;
        srcW = union.w;
        srcH = union.h;
      }
    }

    const { dstX, dstY, dstW, dstH } = getThumbPlacement(srcW, srcH, bounds, px);
    const paletteUint32 = getPackedPalette255(palette);

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const pendingBmp = getPendingLayerBitmap(item.pixels);
      let drawSrc: CanvasImageSource = scratch.canvas;
      let sx = 0;
      let sy = 0;
      let sw = px;
      let sh = px;

      if (pendingBmp) {
        drawSrc = pendingBmp.bitmap;
        sx = srcX;
        sy = srcY;
        sw = srcW;
        sh = srcH;
      } else {
        const hydrated = resolveHydratedPixelGrid(item.pixels);
        if (!hydrated) continue;
        rasterizeDownsampledGrid(
          scratch.data32,
          hydrated,
          paletteUint32,
          width,
          height,
          srcX,
          srcY,
          srcW,
          srcH,
          dstX,
          dstY,
          dstW,
          dstH,
          px
        );
        scratch.ctx.putImageData(scratch.imageData, 0, 0);
      }

      if (item.blendMode === 'subtract' || item.blendMode === 'divide') {
        applyCustomBlendOnCanvas(
          ctx,
          drawSrc,
          item.blendMode,
          item.effectiveOpacity / 100,
          sx,
          sy,
          sw,
          sh,
          pendingBmp ? dstX : 0,
          pendingBmp ? dstY : 0,
          pendingBmp ? dstW : px,
          pendingBmp ? dstH : px
        );
      } else {
        ctx.globalAlpha = item.effectiveOpacity / 100;
        ctx.globalCompositeOperation = getCompositeOp(item.blendMode);
        if (pendingBmp) {
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(drawSrc, sx, sy, sw, sh, dstX, dstY, dstW, dstH);
        } else {
          ctx.drawImage(drawSrc, 0, 0);
        }
      }
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }, [groupId, layers, activeFrame, palette, width, height, bounds, px]);

  return (
    <div
      style={{ width: px, height: px }}
      className={cn(
        'checkerboard-alpha relative flex shrink-0 items-center justify-center overflow-hidden rounded-sm border transition-colors',
        isActive
          ? 'border-primary/80 ring-1 ring-primary/35'
          : 'border-border group-hover/row:border-border-strong',
        onSelectPixels && 'cursor-pointer'
      )}
      onClick={(e) => {
        if ((e.ctrlKey || e.metaKey) && onSelectPixels) {
          e.stopPropagation();
          onSelectPixels(e);
        }
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <canvas ref={canvasRef} width={px} height={px} className="pixelated h-full w-full block" />
    </div>
  );
};
