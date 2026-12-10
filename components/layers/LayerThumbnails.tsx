import React, { useEffect, useRef, useState } from 'react';
import { Frame, Layer, PixelGrid } from '../../types';
import {
  compositeLayersToPixelGrid,
  getGroupChildren,
  getPackedPalette255,
  pixelToPackedImageData,
} from '../../utils';
import { getPendingLayerBitmap } from '../../utils/layerBitmapCache';
import { cn } from '../../lib/utils';
import { computeLayerContentBounds, ThumbnailBounds, ThumbnailSize } from './layerUtils';

const THUMB_PX_MAP: Record<Exclude<ThumbnailSize, 'none'>, number> = {
  small: 20,
  medium: 28,
  large: 40,
};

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
    const safeW = Math.max(1, width);
    const safeH = Math.max(1, height);
    const scale = Math.min(thumbPx / safeW, thumbPx / safeH);
    const dstW = Math.max(1, Math.min(thumbPx, Math.round(safeW * scale)));
    const dstH = Math.max(1, Math.min(thumbPx, Math.round(safeH * scale)));
    const dstX = Math.floor((thumbPx - dstW) / 2);
    const dstY = Math.floor((thumbPx - dstH) / 2);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(pendingBmp.bitmap, dstX, dstY, dstW, dstH);
    return true;
  }

  const contentBounds = computeLayerContentBounds(pixels, width, height);
  if (!contentBounds) return false;

  const srcX = boundsMode === 'layer' ? contentBounds.minX : 0;
  const srcY = boundsMode === 'layer' ? contentBounds.minY : 0;
  const srcW = boundsMode === 'layer' ? contentBounds.w : width;
  const srcH = boundsMode === 'layer' ? contentBounds.h : height;

  const pad = boundsMode === 'layer' ? 2 : 0;
  const avail = Math.max(1, thumbPx - pad * 2);
  const scale = Math.min(avail / srcW, avail / srcH);
  const dstW = Math.max(1, Math.min(avail, Math.round(srcW * scale)));
  const dstH = Math.max(1, Math.min(avail, Math.round(srcH * scale)));
  const dstX = Math.floor((thumbPx - dstW) / 2);
  const dstY = Math.floor((thumbPx - dstH) / 2);

  const imageData = ctx.createImageData(thumbPx, thumbPx);
  const target32 = new Uint32Array(imageData.data.buffer);
  const paletteUint32 = getPackedPalette255(palette);
  const totalSrc = pixels.length;

  for (let ty = 0; ty < dstH; ty++) {
    const sy = srcY + Math.min(srcH - 1, Math.floor((ty * srcH) / dstH));
    const srcRow = sy * width;
    const dstRow = (dstY + ty) * thumbPx + dstX;
    for (let tx = 0; tx < dstW; tx++) {
      const sx = srcX + Math.min(srcW - 1, Math.floor((tx * srcW) / dstW));
      const srcIdx = srcRow + sx;
      if (srcIdx >= totalSrc) continue;
      const val = pixels[srcIdx];
      if (val !== 0) {
        target32[dstRow + tx] = pixelToPackedImageData(val, paletteUint32);
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return true;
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
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isEmpty, setIsEmpty] = useState(true);
  const px = THUMB_PX_MAP[size];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const hasPixels = drawPixelGridToCanvas(canvas, pixelGrid, palette, width, height, bounds, px);
    setIsEmpty(!hasPixels);
  }, [pixelGrid, palette, width, height, bounds, px]);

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
      title={
        isEmpty
          ? 'Empty layer · Ctrl+Click thumbnail to select layer pixels'
          : 'Ctrl+Click thumbnail to select pixels (+Shift add, +Alt subtract)'
      }
    >
      <canvas ref={canvasRef} width={px} height={px} className="pixelated h-full w-full block" />
      {isEmpty && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 border border-dashed border-muted-foreground/25 rounded-sm"
        />
      )}
    </div>
  );
};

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
  const px = THUMB_PX_MAP[size];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!activeFrame || width <= 0 || height <= 0) {
      ctx.clearRect(0, 0, px, px);
      return;
    }

    const descendants = getGroupChildren(groupId, layers).filter((l) => l.type !== 'group');
    if (descendants.length === 0) {
      ctx.clearRect(0, 0, px, px);
      return;
    }

    const composed = compositeLayersToPixelGrid(
      descendants,
      layers,
      activeFrame.layerData,
      width,
      height,
      'rgba',
      palette,
      true
    );
    drawPixelGridToCanvas(canvas, composed, palette, width, height, bounds, px);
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
      title="Group preview · Ctrl+Click thumbnail to select all visible pixels in group"
    >
      <canvas ref={canvasRef} width={px} height={px} className="pixelated h-full w-full block" />
    </div>
  );
};
