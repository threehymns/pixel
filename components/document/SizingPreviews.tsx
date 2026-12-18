import React, { useEffect, useRef } from 'react';
import { ProjectState } from '../../types';
import {
  AnchorId,
  ResampleAlgorithm,
  resamplePixelGrid,
} from '../../utils/documentSizing';
import { getPackedPalette255, pixelToPackedImageData } from '../../utils/pixelBuffer';
import { resolveHydratedPixelGrid } from '../../utils/layerBitmapCache';
import { getLayerParentMap, isLayerVisible } from '../../utils';
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
} from '../Icons';

interface AnchorGlyphProps {
  cellRow: number;
  cellCol: number;
  selectedRow: number;
  selectedCol: number;
  deltaW: number;
  deltaH: number;
}

export const AnchorCellGlyph: React.FC<AnchorGlyphProps> = ({
  cellRow,
  cellCol,
  selectedRow,
  selectedCol,
  deltaW,
  deltaH,
}) => {
  if (cellRow === selectedRow && cellCol === selectedCol) {
    return (
      <span
        className="h-2.5 w-2.5 rounded-[2px] bg-primary-foreground shadow-xs"
        aria-hidden="true"
      />
    );
  }

  const dx = Math.sign(cellCol - selectedCol);
  const dy = Math.sign(cellRow - selectedRow);
  const isAdjacent = Math.abs(cellCol - selectedCol) <= 1 && Math.abs(cellRow - selectedRow) <= 1;
  if (!isAdjacent || (deltaW === 0 && deltaH === 0)) {
    return <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/45" aria-hidden="true" />;
  }

  // Flip arrow inward when cropping along an axis, outward when expanding.
  const vx = deltaW === 0 ? 0 : deltaW > 0 ? dx : -dx;
  const vy = deltaH === 0 ? 0 : deltaH > 0 ? dy : -dy;
  if (vx === 0 && vy === 0) {
    return <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/45" aria-hidden="true" />;
  }

  const tone =
    (dx !== 0 && deltaW < 0) || (dy !== 0 && deltaH < 0)
      ? 'text-destructive/85'
      : 'text-primary/90';

  if (vx < 0 && vy < 0) return <ArrowUpLeft size={12} className={tone} aria-hidden="true" />;
  if (vx === 0 && vy < 0) return <ArrowUp size={12} className={tone} aria-hidden="true" />;
  if (vx > 0 && vy < 0) return <ArrowUpRight size={12} className={tone} aria-hidden="true" />;
  if (vx < 0 && vy === 0) return <ArrowLeft size={12} className={tone} aria-hidden="true" />;
  if (vx > 0 && vy === 0) return <ArrowRight size={12} className={tone} aria-hidden="true" />;
  if (vx < 0 && vy > 0) return <ArrowDownLeft size={12} className={tone} aria-hidden="true" />;
  if (vx === 0 && vy > 0) return <ArrowDown size={12} className={tone} aria-hidden="true" />;
  return <ArrowDownRight size={12} className={tone} aria-hidden="true" />;
};

interface CanvasBoundsDiagramProps {
  oldWidth: number;
  oldHeight: number;
  newWidth: number;
  newHeight: number;
  ox: number;
  oy: number;
  anchor: AnchorId;
  fillHex: string | null;
}

export const CanvasBoundsDiagram: React.FC<CanvasBoundsDiagramProps> = ({
  oldWidth,
  oldHeight,
  newWidth,
  newHeight,
  ox,
  oy,
  fillHex,
}) => {
  const minX = Math.min(0, ox);
  const minY = Math.min(0, oy);
  const maxX = Math.max(newWidth, ox + oldWidth);
  const maxY = Math.max(newHeight, oy + oldHeight);
  const spanW = Math.max(1, maxX - minX);
  const spanH = Math.max(1, maxY - minY);

  const boxW = 148;
  const boxH = 88;
  const scale = Math.min(boxW / spanW, boxH / spanH);

  const drawW = spanW * scale;
  const drawH = spanH * scale;
  const padX = (boxW - drawW) / 2;
  const padY = (boxH - drawH) / 2;

  const newRect = {
    x: padX + (0 - minX) * scale,
    y: padY + (0 - minY) * scale,
    w: Math.max(4, newWidth * scale),
    h: Math.max(4, newHeight * scale),
  };

  const oldRect = {
    x: padX + (ox - minX) * scale,
    y: padY + (oy - minY) * scale,
    w: Math.max(4, oldWidth * scale),
    h: Math.max(4, oldHeight * scale),
  };

  const dw = newWidth - oldWidth;
  const dh = newHeight - oldHeight;

  return (
    <div className="flex flex-col items-center gap-1.5 rounded-lg border border-border bg-canvas/90 p-2.5 select-none">
      <svg
        width={boxW}
        height={boxH}
        viewBox={`0 0 ${boxW} ${boxH}`}
        className="overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <pattern
            id="pf-crop-hatch"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="6"
              stroke="currentColor"
              strokeWidth="1.5"
              className="text-destructive/55"
            />
          </pattern>
        </defs>

        <rect
          x={oldRect.x}
          y={oldRect.y}
          width={oldRect.w}
          height={oldRect.h}
          fill="url(#pf-crop-hatch)"
          stroke="currentColor"
          strokeDasharray="3 2"
          strokeWidth="1"
          className="text-destructive/75"
        />

        <rect
          x={newRect.x}
          y={newRect.y}
          width={newRect.w}
          height={newRect.h}
          fill={fillHex ?? 'rgba(59, 130, 246, 0.14)'}
          fillOpacity={fillHex ? 0.5 : 1}
          stroke="currentColor"
          strokeWidth="1.5"
          className="text-primary"
        />

        <rect
          x={Math.max(oldRect.x, newRect.x)}
          y={Math.max(oldRect.y, newRect.y)}
          width={Math.max(
            0,
            Math.min(oldRect.x + oldRect.w, newRect.x + newRect.w) -
              Math.max(oldRect.x, newRect.x)
          )}
          height={Math.max(
            0,
            Math.min(oldRect.y + oldRect.h, newRect.y + newRect.h) -
              Math.max(oldRect.y, newRect.y)
          )}
          fill="currentColor"
          fillOpacity={0.22}
          className="text-foreground"
        />
      </svg>

      <div className="flex w-full items-center justify-between font-mono text-[10px] text-muted-foreground tabular-nums">
        <span>
          {oldWidth}×{oldHeight} → {newWidth}×{newHeight}
        </span>
        <span>
          {dw >= 0 ? `+${dw}` : dw}W · {dh >= 0 ? `+${dh}` : dh}H
        </span>
      </div>
    </div>
  );
};

function compositeActiveFrameRgba(
  state: ProjectState,
  cropSize: number
): { buffer: Uint32Array; width: number; height: number } {
  const frame = state.frames[state.activeFrameIndex] ?? state.frames[0];
  const srcW = state.width;
  const srcH = state.height;
  const roiW = Math.min(srcW, cropSize);
  const roiH = Math.min(srcH, cropSize);
  const startX = Math.floor((srcW - roiW) / 2);
  const startY = Math.floor((srcH - roiH) / 2);

  const out = new Uint32Array(roiW * roiH);
  if (!frame) return { buffer: out, width: roiW, height: roiH };

  const parentMap = getLayerParentMap(state.layers);
  const pal32 = getPackedPalette255(state.palette);

  for (let li = 0; li < state.layers.length; li++) {
    const layer = state.layers[li];
    if (layer.type === 'group' || !isLayerVisible(layer, state.layers, parentMap)) continue;
    const raw = frame.layerData[layer.id];
    if (!raw) continue;
    const pixels = resolveHydratedPixelGrid(raw);
    if (!pixels || pixels.length === 0) continue;
    const layerOpacity = Math.max(0, Math.min(1, (layer.opacity ?? 100) / 100));
    if (layerOpacity <= 0) continue;

    for (let y = 0; y < roiH; y++) {
      const sRow = (startY + y) * srcW + startX;
      const dRow = y * roiW;
      for (let x = 0; x < roiW; x++) {
        const packed = pixelToPackedImageData(pixels[sRow + x], pal32);
        if (packed === 0) continue;
        const sa = Math.round(((packed >>> 24) & 0xff) * layerOpacity);
        if (sa === 0) continue;
        if (sa === 255 || out[dRow + x] === 0) {
          out[dRow + x] = ((sa << 24) | (packed & 0x00ffffff)) >>> 0;
          continue;
        }
        const dst = out[dRow + x];
        const da = (dst >>> 24) & 0xff;
        const aOut = sa + Math.round((da * (255 - sa)) / 255);
        if (aOut === 0) continue;
        const r = Math.round(((packed & 0xff) * sa + (dst & 0xff) * da * (1 - sa / 255)) / aOut);
        const g = Math.round(
          (((packed >>> 8) & 0xff) * sa + ((dst >>> 8) & 0xff) * da * (1 - sa / 255)) / aOut
        );
        const b = Math.round(
          (((packed >>> 16) & 0xff) * sa + ((dst >>> 16) & 0xff) * da * (1 - sa / 255)) / aOut
        );
        out[dRow + x] = ((aOut << 24) | (b << 16) | (g << 8) | r) >>> 0;
      }
    }
  }

  return { buffer: out, width: roiW, height: roiH };
}

function paintRgbaBufferToCanvas(
  canvas: HTMLCanvasElement | null,
  buffer: Uint32Array,
  width: number,
  height: number,
  palette: string[],
  colorMode: ProjectState['colorMode']
) {
  if (!canvas || typeof ImageData === 'undefined') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const rgba = new Uint32Array(width * height);
  if (colorMode === 'indexed') {
    const pal32 = getPackedPalette255(palette);
    for (let i = 0; i < buffer.length; i++) {
      rgba[i] = pixelToPackedImageData(buffer[i], pal32);
    }
  } else {
    rgba.set(buffer);
  }
  const bytes = new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  ctx.putImageData(new ImageData(bytes, width, height), 0, 0);
}

interface SpriteResamplePreviewProps {
  state: ProjectState;
  targetWidth: number;
  targetHeight: number;
  algorithm: ResampleAlgorithm;
}

export const SpriteResamplePreview: React.FC<SpriteResamplePreviewProps> = ({
  state,
  targetWidth,
  targetHeight,
  algorithm,
}) => {
  const beforeCanvasRef = useRef<HTMLCanvasElement>(null);
  const afterCanvasRef = useRef<HTMLCanvasElement>(null);

  const scaleX = targetWidth / Math.max(1, state.width);
  const scaleY = targetHeight / Math.max(1, state.height);

  useEffect(() => {
    const maxSampleDim = 128;
    const { buffer, width: sampleW, height: sampleH } = compositeActiveFrameRgba(
      state,
      maxSampleDim
    );
    const outW = Math.max(1, Math.min(256, Math.round(sampleW * scaleX)));
    const outH = Math.max(1, Math.min(256, Math.round(sampleH * scaleY)));

    paintRgbaBufferToCanvas(beforeCanvasRef.current, buffer, sampleW, sampleH, state.palette, 'rgba');
    const resampled = resamplePixelGrid(
      buffer,
      sampleW,
      sampleH,
      outW,
      outH,
      algorithm,
      state.colorMode,
      state.palette
    );
    paintRgbaBufferToCanvas(
      afterCanvasRef.current,
      resampled,
      outW,
      outH,
      state.palette,
      state.colorMode
    );
  }, [state, scaleX, scaleY, algorithm]);

  return (
    <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-canvas/90 p-2">
      <div className="flex flex-col items-center gap-1">
        <div className="checkerboard-alpha flex h-24 w-full items-center justify-center overflow-hidden rounded border border-border/80">
          <canvas
            ref={beforeCanvasRef}
            className="max-h-full max-w-full object-contain"
            style={{ imageRendering: 'pixelated' }}
            aria-label="Original sprite preview"
          />
        </div>
        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
          Before · {state.width}×{state.height}
        </span>
      </div>
      <div className="flex flex-col items-center gap-1">
        <div className="checkerboard-alpha flex h-24 w-full items-center justify-center overflow-hidden rounded border border-primary/50">
          <canvas
            ref={afterCanvasRef}
            className="max-h-full max-w-full object-contain"
            style={{ imageRendering: 'pixelated' }}
            aria-label="Resampled sprite preview"
          />
        </div>
        <span className="font-mono text-[10px] text-primary tabular-nums">
          After · {targetWidth}×{targetHeight}
        </span>
      </div>
    </div>
  );
};
