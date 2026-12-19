import React, { useEffect, useRef, useState } from 'react';
import { ProjectState } from '../../types';
import {
  CanvasPixelStats,
  ExportFormat,
  ExportLayerScope,
  ExportResamplingMode,
  GifTimingAnalysis,
  GifTimingMode,
  PixelBounds,
  SpriteSheetLayout,
  applyBinaryAlphaToCanvas,
  canvasToBlob,
  formatBytes,
  formatSavingsLabel,
  generateGifBlob,
  inspectCanvasPixels,
  isAbortError,
  renderCustomSpriteSheetCanvas,
  renderExportFrameCanvas,
  resolveGifFrameDelayCs,
} from '../../utils/exportUtils';
import { encodeAsepriteAsync } from '../../utils/asepriteWorkerClient';
import { formatDurationCompact, getFrameDurationMs } from '../../utils/timelineUtils';
import {
  AlertTriangle,
  GridIcon,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SplitSquareHorizontal,
} from '../Icons';
import { IconButton } from '../ui/button';
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '../ui/slider';
import { Toggle, ToggleGroup } from '../ui/toggle';
import { Toolbar, ToolbarGroup, ToolbarSeparator } from '../ui/toolbar';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { cn } from '../../lib/utils';
import type { PreviewBackdrop, PreviewZoomMode } from './exportPreferences';

export type { PreviewBackdrop, PreviewZoomMode };

export interface ExportPreviewPaneProps {
  state: ProjectState;
  format: ExportFormat;
  scale: number;
  bounds: PixelBounds;
  layerScope: ExportLayerScope;
  resampling: ExportResamplingMode;
  effectiveBgColor: string | null;
  bgMode: 'transparent' | 'solid';
  quality: number;
  singleFrameIndex: number;
  targetFrames: number[];
  gifTimingMode: GifTimingMode;
  gifFps: number;
  gifSpeed: number;
  gifTimingAnalysis: GifTimingAnalysis;
  isPlaying: boolean;
  onTogglePlaying: () => void;
  sheetLayout: SpriteSheetLayout;
  sheetPadding: number;
  sheetSpacing: number;
  sheetPowerOfTwo: boolean;
  sheetIncludeJson: boolean;
  sheetJsonBytes: number;
  outputWidth: number;
  outputHeight: number;
  backdrop: PreviewBackdrop;
  onBackdropChange: (backdrop: PreviewBackdrop) => void;
  zoomMode: PreviewZoomMode;
  onZoomModeChange: (mode: PreviewZoomMode) => void;
  showSheetGrid: boolean;
  onShowSheetGridChange: (show: boolean) => void;
  showPixelGrid: boolean;
  onShowPixelGridChange: (show: boolean) => void;
  simulateGifAlpha: boolean;
  onSimulateGifAlphaChange: (simulate: boolean) => void;
  compareSplit: boolean;
  onCompareSplitChange: (compare: boolean) => void;
}

const ZOOM_STEPS: readonly PreviewZoomMode[] = ['fit', '0.5', '1', '2', '4', '8'];
const ZOOM_OPTIONS: readonly { value: PreviewZoomMode; label: string }[] = [
  { value: 'fit', label: 'Fit' },
  { value: '0.5', label: '50%' },
  { value: '1', label: '100%' },
  { value: '2', label: '200%' },
  { value: '4', label: '400%' },
  { value: '8', label: '800%' },
];

const BACKDROP_OPTIONS: readonly {
  value: PreviewBackdrop;
  label: string;
  text: string;
  swatchClass: string;
}[] = [
  { value: 'checker', label: 'Checkerboard transparency backdrop', text: 'Grid', swatchClass: 'checkerboard-alpha' },
  { value: 'dark', label: 'Dark matte backdrop', text: 'Dark', swatchClass: 'bg-canvas' },
  { value: 'mid', label: 'Mid-gray matte backdrop', text: 'Mid', swatchClass: 'bg-[oklch(0.45_0_0)]' },
  { value: 'light', label: 'Light matte backdrop', text: 'Light', swatchClass: 'bg-foreground' },
];

const MAX_PREVIEW_DIM = 1024;
const MAX_GIF_ESTIMATE_VOLUME = 4_000_000;
const MAX_SIZE_ESTIMATE_PIXELS = 16_777_216;

interface SizeEstimateState {
  bytes: number | null;
  baselinePngBytes: number | null;
  isEstimating: boolean;
}

async function decodeBlobToDrawable(blob: Blob): Promise<{
  source: CanvasImageSource;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    return {
      source: bitmap,
      cleanup: () => bitmap.close(),
    };
  }
  const url = URL.createObjectURL(blob);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to decode preview image'));
    el.src = url;
  });
  return {
    source: img,
    cleanup: () => URL.revokeObjectURL(url),
  };
}

function drawSpriteSheetOverlay(
  canvas: HTMLCanvasElement,
  sheetLayout: SpriteSheetLayout,
  displayWidth: number,
  displayHeight: number,
  strokeColor: string,
  badgeBgColor: string,
  badgeTextColor: string
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const targetW = Math.max(1, Math.round(displayWidth));
  const targetH = Math.max(1, Math.round(displayHeight));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  } else {
    ctx.clearRect(0, 0, targetW, targetH);
  }
  if (sheetLayout.sheetWidth <= 0 || sheetLayout.sheetHeight <= 0) return;

  const scaleX = targetW / sheetLayout.sheetWidth;
  const scaleY = targetH / sheetLayout.sheetHeight;

  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = strokeColor;

  for (let i = 0; i < sheetLayout.cells.length; i++) {
    const cell = sheetLayout.cells[i];
    const rx = Math.round(cell.x * scaleX) + 0.5;
    const ry = Math.round(cell.y * scaleY) + 0.5;
    const rw = Math.max(1, Math.round((cell.x + cell.w) * scaleX) - Math.round(cell.x * scaleX) - 1);
    const rh = Math.max(1, Math.round((cell.y + cell.h) * scaleY) - Math.round(cell.y * scaleY) - 1);
    ctx.strokeRect(rx, ry, rw, rh);

    if (rw >= 20 && rh >= 16) {
      const label = String(cell.frameIndex + 1);
      const fontSize = Math.max(9, Math.min(11, Math.floor(rh * 0.28)));
      ctx.font = `600 ${fontSize}px var(--font-mono), ui-monospace, SFMono-Regular, monospace`;
      const badgeW = Math.ceil(ctx.measureText(label).width) + 6;
      const badgeH = fontSize + 4;
      ctx.fillStyle = badgeBgColor;
      ctx.fillRect(rx + 1, ry + 1, badgeW, badgeH);
      ctx.fillStyle = badgeTextColor;
      ctx.textBaseline = 'top';
      ctx.fillText(label, rx + 4, ry + 3);
    }
  }
  ctx.restore();
}

export const ExportPreviewPane: React.FC<ExportPreviewPaneProps> = ({
  state,
  format,
  scale,
  bounds,
  layerScope,
  resampling,
  effectiveBgColor,
  bgMode,
  quality,
  singleFrameIndex,
  targetFrames,
  gifTimingMode,
  gifFps,
  gifSpeed,
  gifTimingAnalysis,
  isPlaying,
  onTogglePlaying,
  sheetLayout,
  sheetPadding,
  sheetSpacing,
  sheetPowerOfTwo,
  sheetIncludeJson,
  sheetJsonBytes,
  outputWidth,
  outputHeight,
  backdrop,
  onBackdropChange,
  zoomMode,
  onZoomModeChange,
  showSheetGrid,
  onShowSheetGridChange,
  showPixelGrid,
  onShowPixelGridChange,
  simulateGifAlpha,
  onSimulateGifAlphaChange,
  compareSplit,
  onCompareSplitChange,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const encodedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const [gifStepIndex, setGifStepIndex] = useState(0);
  const [splitPercent, setSplitPercent] = useState(50);
  const [isPanning, setIsPanning] = useState(false);
  const [viewportSize, setViewportSize] = useState({ width: 420, height: 320 });
  const [pixelStats, setPixelStats] = useState<CanvasPixelStats | null>(null);
  const [hasEncodedFrame, setHasEncodedFrame] = useState(false);
  const [sizeEstimate, setSizeEstimate] = useState<SizeEstimateState>({
    bytes: null,
    baselinePngBytes: null,
    isEstimating: false,
  });

  const safeStepIndex = targetFrames.length > 0 ? gifStepIndex % targetFrames.length : 0;
  const activeGifFrameIndex = targetFrames[safeStepIndex] ?? state.activeFrameIndex;
  const activeGifDelayMs =
    resolveGifFrameDelayCs({
      frameDurationMs: state.frames[activeGifFrameIndex]?.duration,
      timingMode: gifTimingMode,
      fps: gifFps,
      speedMultiplier: gifSpeed,
    }) * 10;

  const isLossyFormat = format === 'webp' || format === 'jpeg';
  const canCompareSplit =
    (isLossyFormat && hasEncodedFrame) ||
    (format === 'gif' && bgMode === 'transparent' && Boolean(pixelStats?.hasSemiTransparent));

  const showSplitOverlay = compareSplit && canCompareSplit;

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      setViewportSize({
        width: Math.max(120, Math.floor(rect.width - 32)),
        height: Math.max(120, Math.floor(rect.height - 32)),
      });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setGifStepIndex(0);
    setHasEncodedFrame(false);
  }, [targetFrames.length, format]);

  useEffect(() => {
    if (format !== 'gif' || !isPlaying || targetFrames.length <= 1) return;
    const timer = window.setTimeout(() => {
      setGifStepIndex((prev) => (prev + 1) % targetFrames.length);
    }, Math.max(20, activeGifDelayMs));
    return () => window.clearTimeout(timer);
  }, [format, isPlaying, targetFrames.length, safeStepIndex, activeGifDelayMs]);

  const computePreviewDimensions = () => {
    const safeOutW = Math.max(1, outputWidth);
    const safeOutH = Math.max(1, outputHeight);
    if (zoomMode === 'fit') {
      const fitScale = Math.min(viewportSize.width / safeOutW, viewportSize.height / safeOutH);
      return {
        width: Math.max(1, Math.round(safeOutW * fitScale)),
        height: Math.max(1, Math.round(safeOutH * fitScale)),
      };
    }
    const factor = Number(zoomMode);
    return {
      width: Math.max(1, Math.round(safeOutW * factor)),
      height: Math.max(1, Math.round(safeOutH * factor)),
    };
  };

  const displaySize = computePreviewDimensions();
  const effectivePixelWidth =
    format === 'aseprite'
      ? displaySize.width / Math.max(1, state.width)
      : format === 'spritesheet'
        ? displaySize.width / Math.max(1, sheetLayout.sheetWidth)
        : displaySize.width / Math.max(1, bounds.w);
  const canShowPixelGrid = showPixelGrid && effectivePixelWidth >= 4;

  // Immediate crisp visual render of the lossless source preview frame + pixel diagnostics
  useEffect(() => {
    const originalCanvas = originalCanvasRef.current;
    if (!originalCanvas) return;
    const originalCtx = originalCanvas.getContext('2d');
    if (!originalCtx) return;

    let rendered: HTMLCanvasElement;

    if (format === 'spritesheet') {
      const baseSheetW = Math.max(1, sheetLayout.sheetWidth);
      const baseSheetH = Math.max(1, sheetLayout.sheetHeight);
      const previewRatio = Math.min(1, MAX_PREVIEW_DIM / Math.max(baseSheetW, baseSheetH));
      const previewScale = Math.max(1, Math.floor(scale * previewRatio));
      rendered = renderCustomSpriteSheetCanvas({
        state,
        scale: previewScale,
        layout: 'columns',
        columns: sheetLayout.cols,
        borderPadding: Math.round(sheetPadding * (previewScale / Math.max(1, scale))),
        cellSpacing: Math.round(sheetSpacing * (previewScale / Math.max(1, scale))),
        powerOfTwo: sheetPowerOfTwo,
        frameIndices: targetFrames,
        bounds,
        layerScope,
        resampling,
        backgroundColor: effectiveBgColor,
      });
    } else if (format === 'aseprite') {
      rendered = renderExportFrameCanvas({
        state,
        frameIndex: state.activeFrameIndex,
        scale: 1,
        layerScope: 'visible',
        resampling: 'nearest',
      });
    } else {
      const previewScale = Math.min(
        scale,
        Math.max(1, Math.floor(MAX_PREVIEW_DIM / Math.max(1, bounds.w, bounds.h)))
      );
      const fIdx = format === 'gif' ? activeGifFrameIndex : singleFrameIndex;
      rendered = renderExportFrameCanvas({
        state,
        frameIndex: fIdx,
        scale: previewScale,
        bounds,
        layerScope,
        resampling,
        backgroundColor: effectiveBgColor,
      });
    }

    originalCanvas.width = Math.max(1, rendered.width);
    originalCanvas.height = Math.max(1, rendered.height);
    originalCtx.imageSmoothingEnabled = resampling === 'smooth';
    originalCtx.clearRect(0, 0, originalCanvas.width, originalCanvas.height);
    originalCtx.drawImage(rendered, 0, 0);

    setPixelStats(inspectCanvasPixels(rendered, 256));

    // For GIF binary-alpha preview, render the thresholded result into encodedCanvas synchronously
    if (format === 'gif' && bgMode === 'transparent') {
      const encCanvas = encodedCanvasRef.current;
      if (encCanvas) {
        const encCtx = encCanvas.getContext('2d');
        if (encCtx) {
          encCanvas.width = rendered.width;
          encCanvas.height = rendered.height;
          encCtx.clearRect(0, 0, encCanvas.width, encCanvas.height);
          encCtx.drawImage(rendered, 0, 0);
          applyBinaryAlphaToCanvas(encCanvas, 128);
          setHasEncodedFrame(true);
        }
      }
    } else if (!isLossyFormat) {
      setHasEncodedFrame(false);
    }

    rendered.width = 0;
    rendered.height = 0;
  }, [
    state,
    format,
    scale,
    bounds,
    layerScope,
    resampling,
    effectiveBgColor,
    bgMode,
    singleFrameIndex,
    activeGifFrameIndex,
    targetFrames,
    sheetLayout.cols,
    sheetLayout.sheetWidth,
    sheetLayout.sheetHeight,
    sheetPadding,
    sheetSpacing,
    sheetPowerOfTwo,
    isLossyFormat,
  ]);

  // Separate lightweight overlay canvas for sprite sheet cell guides so guides never bake into image pixels
  useEffect(() => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    if (format !== 'spritesheet' || !showSheetGrid || sheetLayout.cells.length === 0) {
      const ctx = overlay.getContext('2d');
      ctx?.clearRect(0, 0, overlay.width, overlay.height);
      return;
    }

    const styles = window.getComputedStyle(overlay);
    const primary = styles.getPropertyValue('--primary').trim() || '#3b82f6';
    const badgeBg =
      backdrop === 'light'
        ? 'rgba(24, 24, 27, 0.88)'
        : 'rgba(9, 9, 11, 0.84)';

    drawSpriteSheetOverlay(
      overlay,
      sheetLayout,
      displaySize.width,
      displaySize.height,
      primary,
      badgeBg,
      '#fafafa'
    );
  }, [format, showSheetGrid, sheetLayout, displaySize.width, displaySize.height, backdrop]);

  // Debounced single-pass encoding pass: produces exact byte sizes + real compressed WebP/JPEG preview bitmap
  useEffect(() => {
    const totalPixels = outputWidth * outputHeight;
    if (format !== 'aseprite' && format !== 'gif' && totalPixels > MAX_SIZE_ESTIMATE_PIXELS) {
      setSizeEstimate({ bytes: null, baselinePngBytes: null, isEstimating: false });
      setHasEncodedFrame(false);
      return;
    }
    if (format === 'gif' && totalPixels * Math.max(1, targetFrames.length) > MAX_GIF_ESTIMATE_VOLUME) {
      setSizeEstimate({ bytes: null, baselinePngBytes: null, isEstimating: false });
      return;
    }

    let cancelled = false;
    const abortController = new AbortController();
    setSizeEstimate((prev) => ({ ...prev, isEstimating: true }));

    const timer = window.setTimeout(async () => {
      let tempCanvas: HTMLCanvasElement | null = null;
      let decoded: { source: CanvasImageSource; cleanup: () => void } | null = null;

      try {
        if (format === 'aseprite') {
          const bytes = await encodeAsepriteAsync(state);
          if (!cancelled) {
            setSizeEstimate({ bytes: bytes.byteLength, baselinePngBytes: null, isEstimating: false });
          }
          return;
        }

        if (format === 'gif') {
          const blob = await generateGifBlob({
            state,
            scale,
            fps: gifFps,
            timingMode: gifTimingMode,
            speedMultiplier: gifSpeed,
            loop: 0,
            frameIndices: targetFrames,
            bounds,
            layerScope,
            resampling,
            backgroundColor: effectiveBgColor,
            transparent: bgMode === 'transparent',
            signal: abortController.signal,
          });
          if (!cancelled) {
            setSizeEstimate({ bytes: blob.size, baselinePngBytes: null, isEstimating: false });
          }
          return;
        }

        if (format === 'spritesheet') {
          tempCanvas = renderCustomSpriteSheetCanvas({
            state,
            scale,
            layout: 'columns',
            columns: sheetLayout.cols,
            borderPadding: sheetPadding,
            cellSpacing: sheetSpacing,
            powerOfTwo: sheetPowerOfTwo,
            frameIndices: targetFrames,
            bounds,
            layerScope,
            resampling,
            backgroundColor: effectiveBgColor,
          });
        } else {
          tempCanvas = renderExportFrameCanvas({
            state,
            frameIndex: singleFrameIndex,
            scale,
            bounds,
            layerScope,
            resampling,
            backgroundColor: effectiveBgColor,
          });
        }

        const mime: 'image/png' | 'image/webp' | 'image/jpeg' =
          format === 'webp' ? 'image/webp' : format === 'jpeg' ? 'image/jpeg' : 'image/png';

        const encodedBlob = await canvasToBlob(tempCanvas, mime, quality / 100);
        if (cancelled) return;

        let baselinePngBytes: number | null = null;
        if (format === 'webp' || format === 'jpeg') {
          const pngBlob = await canvasToBlob(tempCanvas, 'image/png');
          if (cancelled) return;
          baselinePngBytes = pngBlob.size;

          decoded = await decodeBlobToDrawable(encodedBlob);
          if (cancelled) return;

          const encCanvas = encodedCanvasRef.current;
          if (encCanvas) {
            const targetW = Math.min(tempCanvas.width, MAX_PREVIEW_DIM);
            const ratio = targetW / Math.max(1, tempCanvas.width);
            const targetH = Math.max(1, Math.round(tempCanvas.height * ratio));
            encCanvas.width = Math.max(1, targetW);
            encCanvas.height = targetH;
            const encCtx = encCanvas.getContext('2d');
            if (encCtx) {
              encCtx.imageSmoothingEnabled = resampling === 'smooth';
              encCtx.clearRect(0, 0, encCanvas.width, encCanvas.height);
              encCtx.drawImage(decoded.source, 0, 0, encCanvas.width, encCanvas.height);
              setHasEncodedFrame(true);
            }
          }
        }

        if (!cancelled) {
          setSizeEstimate({
            bytes: encodedBlob.size,
            baselinePngBytes,
            isEstimating: false,
          });
        }
      } catch (err) {
        if (!cancelled && !isAbortError(err)) {
          setSizeEstimate({ bytes: null, baselinePngBytes: null, isEstimating: false });
          if (isLossyFormat) setHasEncodedFrame(false);
        }
      } finally {
        decoded?.cleanup();
        if (tempCanvas) {
          tempCanvas.width = 0;
          tempCanvas.height = 0;
        }
      }
    }, format === 'gif' ? 260 : 160);

    return () => {
      cancelled = true;
      abortController.abort();
      window.clearTimeout(timer);
    };
  }, [
    state,
    format,
    scale,
    bounds,
    layerScope,
    resampling,
    effectiveBgColor,
    bgMode,
    quality,
    singleFrameIndex,
    targetFrames,
    gifTimingMode,
    gifFps,
    gifSpeed,
    sheetLayout.cols,
    sheetPadding,
    sheetSpacing,
    sheetPowerOfTwo,
    outputWidth,
    outputHeight,
    isLossyFormat,
  ]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const currentIdx = ZOOM_STEPS.indexOf(zoomMode);
    if (e.deltaY < 0) {
      const nextIdx = Math.min(ZOOM_STEPS.length - 1, currentIdx + 1);
      onZoomModeChange(ZOOM_STEPS[nextIdx]);
    } else if (e.deltaY > 0) {
      const nextIdx = Math.max(0, currentIdx - 1);
      onZoomModeChange(ZOOM_STEPS[nextIdx]);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoomMode === 'fit' || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-slot="slider"], [data-slot="slider-thumb"]')) {
      return;
    }
    const el = viewportRef.current;
    if (!el) return;
    el.setPointerCapture(e.pointerId);
    panDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    };
    setIsPanning(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    const el = viewportRef.current;
    if (!drag || !el || drag.pointerId !== e.pointerId) return;
    el.scrollLeft = drag.scrollLeft - (e.clientX - drag.startX);
    el.scrollTop = drag.scrollTop - (e.clientY - drag.startY);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panDragRef.current?.pointerId === e.pointerId) {
      viewportRef.current?.releasePointerCapture(e.pointerId);
      panDragRef.current = null;
      setIsPanning(false);
    }
  };

  const isCropped =
    bounds.x !== 0 || bounds.y !== 0 || bounds.w !== state.width || bounds.h !== state.height;

  const backdropClass =
    backdrop === 'checker'
      ? 'checkerboard-alpha'
      : backdrop === 'dark'
        ? 'bg-canvas'
        : backdrop === 'mid'
          ? 'bg-[oklch(0.45_0_0)]'
          : 'bg-foreground';

  const frameRingClass =
    backdrop === 'light'
      ? 'ring-1 ring-black/20 shadow-[0_8px_24px_rgba(0,0,0,0.18)]'
      : 'ring-1 ring-white/12 shadow-[0_8px_28px_rgba(0,0,0,0.5)]';

  const showEncodedFull =
    !showSplitOverlay &&
    ((isLossyFormat && hasEncodedFrame) ||
      (format === 'gif' && bgMode === 'transparent' && simulateGifAlpha && hasEncodedFrame));

  const savingsLabel = isLossyFormat
    ? formatSavingsLabel(sizeEstimate.baselinePngBytes, sizeEstimate.bytes)
    : null;
  const savingsIsPositive = savingsLabel?.startsWith('+');

  const warnings: string[] = [];
  if (format === 'gif') {
    if (bgMode === 'transparent' && pixelStats?.hasSemiTransparent) {
      warnings.push('Semi-transparent pixels clip to hard edges in GIF (alpha < 128 → clear)');
    }
    if (pixelStats?.capped) {
      warnings.push('Exceeds 256 colors — quantized per frame');
    }
    if (gifTimingAnalysis.clampedCount > 0) {
      warnings.push(
        `${gifTimingAnalysis.clampedCount} ${gifTimingAnalysis.clampedCount === 1 ? 'frame' : 'frames'} clamped to 20 ms GIF minimum`
      );
    } else if (gifTimingAnalysis.roundedCount > 0) {
      warnings.push(
        `${gifTimingAnalysis.roundedCount} ${gifTimingAnalysis.roundedCount === 1 ? 'frame' : 'frames'} rounded to 10 ms ticks`
      );
    }
  } else if (format === 'jpeg' && pixelStats?.hasAnyTransparent && bgMode === 'transparent') {
    warnings.push('JPEG flattens transparency onto matte color');
  }

  const pixelGridStyle: React.CSSProperties | undefined = canShowPixelGrid
    ? {
        backgroundImage:
          backdrop === 'light'
            ? 'linear-gradient(to right, rgba(0,0,0,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(0,0,0,0.12) 1px, transparent 1px)'
            : 'linear-gradient(to right, rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.12) 1px, transparent 1px)',
        backgroundSize: `${effectivePixelWidth}px ${effectivePixelWidth}px`,
      }
    : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-canvas">
      <div className="shrink-0 border-b border-border bg-muted/30 px-2 py-1.5">
        <Toolbar
          aria-label="Preview display controls"
          className="w-full flex-wrap justify-between gap-1.5"
        >
          <ToolbarGroup aria-label="Preview zoom" className="gap-0.5">
            <ToggleGroup<PreviewZoomMode>
              deselectable={false}
              aria-label="Preview zoom level"
              value={[zoomMode]}
              onValueChange={(next) => {
                const chosen = next[0];
                if (chosen) onZoomModeChange(chosen);
              }}
            >
              {ZOOM_OPTIONS.map((item) => (
                <Toggle
                  key={item.value}
                  value={item.value}
                  variant="tint"
                  size="xs"
                  aria-label={`Preview zoom ${item.label}`}
                  className="px-1.5 font-mono text-[10px]"
                >
                  {item.label}
                </Toggle>
              ))}
            </ToggleGroup>
          </ToolbarGroup>

          <ToolbarGroup aria-label="Preview backdrop and overlays" className="gap-1">
            <ToggleGroup<PreviewBackdrop>
              deselectable={false}
              aria-label="Preview backdrop matte"
              value={[backdrop]}
              onValueChange={(next) => {
                const chosen = next[0];
                if (chosen) onBackdropChange(chosen);
              }}
            >
              {BACKDROP_OPTIONS.map((bg) => (
                <Tooltip key={bg.value} delay={450}>
                  <TooltipTrigger
                    render={
                      <Toggle
                        value={bg.value}
                        variant="tint"
                        size="xs"
                        aria-label={bg.label}
                        className="gap-1 px-1.5 text-[10px]"
                      />
                    }
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-2.5 w-2.5 rounded-[2px] border border-border-strong',
                        bg.swatchClass
                      )}
                    />
                    <span className="hidden xl:inline">{bg.text}</span>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{bg.label}</TooltipContent>
                </Tooltip>
              ))}
            </ToggleGroup>

            <ToolbarSeparator />

            <Tooltip delay={350}>
              <TooltipTrigger
                render={
                  <Toggle
                    pressed={showPixelGrid}
                    onPressedChange={onShowPixelGridChange}
                    variant="tint"
                    size="xs"
                    aria-label="Toggle pixel grid overlay"
                    className="px-1.5 text-[10px]"
                  />
                }
              >
                <GridIcon className="h-3 w-3" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="bottom">
                Pixel grid overlay (visible at ≥ 4× screen scale)
              </TooltipContent>
            </Tooltip>

            {format === 'spritesheet' && (
              <Tooltip delay={350}>
                <TooltipTrigger
                  render={
                    <Toggle
                      pressed={showSheetGrid}
                      onPressedChange={onShowSheetGridChange}
                      variant="tint"
                      size="xs"
                      aria-label="Toggle sprite sheet cell overlay"
                      className="px-1.5 text-[10px]"
                    />
                  }
                >
                  <span>Cells</span>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  Show atlas cell bounds and frame indices (not exported)
                </TooltipContent>
              </Tooltip>
            )}

            {format === 'gif' && bgMode === 'transparent' && (
              <Tooltip delay={350}>
                <TooltipTrigger
                  render={
                    <Toggle
                      pressed={simulateGifAlpha}
                      onPressedChange={onSimulateGifAlphaChange}
                      variant="tint"
                      size="xs"
                      aria-label="Simulate GIF 1-bit transparency"
                      className="px-1.5 text-[10px]"
                    />
                  }
                >
                  <span>1-bit α</span>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  Preview binary GIF transparency clipping (alpha &lt; 128)
                </TooltipContent>
              </Tooltip>
            )}

            {canCompareSplit && (
              <Tooltip delay={350}>
                <TooltipTrigger
                  render={
                    <Toggle
                      pressed={compareSplit}
                      onPressedChange={onCompareSplitChange}
                      variant="tint"
                      size="xs"
                      aria-label="Compare original and encoded preview"
                      className="gap-1 px-1.5 text-[10px]"
                    />
                  }
                >
                  <SplitSquareHorizontal className="h-3 w-3" aria-hidden="true" />
                  <span>2-Up</span>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  Split compare lossless original vs encoded output
                </TooltipContent>
              </Tooltip>
            )}
          </ToolbarGroup>
        </Toolbar>
      </div>

      <div
        ref={viewportRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onDoubleClick={() => onZoomModeChange(zoomMode === 'fit' ? '1' : 'fit')}
        className={cn(
          'relative flex min-h-[220px] flex-1 items-center justify-center overflow-auto p-4',
          backdropClass,
          zoomMode !== 'fit' && (isPanning ? 'cursor-grabbing select-none' : 'cursor-grab')
        )}
      >
        <div
          className={cn('relative shrink-0 overflow-hidden rounded-[2px]', frameRingClass)}
          style={{
            width: `${displaySize.width}px`,
            height: `${displaySize.height}px`,
          }}
        >
          <canvas
            ref={originalCanvasRef}
            aria-label="Export preview source"
            className={cn(
              'absolute inset-0 h-full w-full',
              resampling === 'nearest' && 'pixelated',
              showEncodedFull && 'opacity-0'
            )}
          />

          <canvas
            ref={encodedCanvasRef}
            aria-label="Export preview encoded"
            className={cn(
              'absolute inset-0 h-full w-full',
              resampling === 'nearest' && 'pixelated',
              showEncodedFull || showSplitOverlay ? 'opacity-100' : 'opacity-0 pointer-events-none'
            )}
            style={
              showSplitOverlay
                ? { clipPath: `inset(0 0 0 ${splitPercent}%)` }
                : undefined
            }
          />

          {canShowPixelGrid && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={pixelGridStyle}
            />
          )}

          {format === 'spritesheet' && (
            <canvas
              ref={overlayCanvasRef}
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute inset-0 h-full w-full',
                !showSheetGrid && 'hidden'
              )}
            />
          )}

          {showSplitOverlay && (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-px bg-primary shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
                style={{ left: `${splitPercent}%` }}
              />
              <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-canvas/85 px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground ring-1 ring-border-strong">
                Original
              </span>
              <span className="pointer-events-none absolute right-1.5 top-1.5 rounded bg-canvas/85 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary ring-1 ring-primary/40">
                {format === 'gif' ? 'GIF 1-bit α' : `${format.toUpperCase()} ${quality}%`}
              </span>
            </>
          )}
        </div>

        {format === 'aseprite' && (
          <span className="pointer-events-none absolute bottom-2 right-2 rounded bg-canvas/85 px-2 py-0.5 text-[10px] font-medium text-muted-foreground ring-1 ring-border">
            Full source document
          </span>
        )}
      </div>

      {showSplitOverlay && (
        <div className="flex shrink-0 items-center gap-2.5 border-t border-border bg-muted/25 px-3 py-1.5">
          <span className="shrink-0 text-[10px] font-medium text-muted-foreground">Split</span>
          <Slider<number>
            value={splitPercent}
            onValueChange={(val) => setSplitPercent(Array.isArray(val) ? val[0] : val)}
            min={0}
            max={100}
            step={1}
            className="flex-1"
          >
            <SliderControl>
              <SliderTrack>
                <SliderIndicator />
                <SliderThumb aria-label="Comparison split position" />
              </SliderTrack>
            </SliderControl>
          </Slider>
          <span className="w-8 shrink-0 text-right font-mono text-[10px] tabular-nums text-foreground">
            {splitPercent}%
          </span>
        </div>
      )}

      {format === 'gif' && targetFrames.length > 1 && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-muted/25 px-3 py-1.5">
          <div className="flex items-center gap-1">
            <IconButton
              variant="ghost"
              size="xs"
              aria-label="Previous preview frame"
              onClick={() =>
                setGifStepIndex((prev) => (prev - 1 + targetFrames.length) % targetFrames.length)
              }
            >
              <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
            </IconButton>
            <IconButton
              variant="secondary"
              size="xs"
              aria-label={isPlaying ? 'Pause GIF preview' : 'Play GIF preview'}
              onClick={onTogglePlaying}
            >
              {isPlaying ? (
                <Pause className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Play className="h-3 w-3" aria-hidden="true" />
              )}
            </IconButton>
            <IconButton
              variant="ghost"
              size="xs"
              aria-label="Next preview frame"
              onClick={() => setGifStepIndex((prev) => (prev + 1) % targetFrames.length)}
            >
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            </IconButton>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-muted-foreground">
            <span className="text-foreground">
              Frame {safeStepIndex + 1}/{targetFrames.length}
            </span>
            <span className="text-border-strong">·</span>
            <span>{activeGifDelayMs}ms</span>
            <span className="text-border-strong">·</span>
            <span>Loop {formatDurationCompact(gifTimingAnalysis.totalMs)}</span>
          </div>
        </div>
      )}

      {warnings.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-warning/25 bg-warning/10 px-3 py-1.5 text-[11px] text-warning"
        >
          {warnings.map((msg) => (
            <span key={msg} className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{msg}</span>
            </span>
          ))}
        </div>
      )}

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border bg-card/90 px-3 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
          <span className="font-semibold text-foreground">
            {outputWidth} × {outputHeight} px
          </span>
          {format === 'spritesheet' && (
            <span className="text-muted-foreground">
              {sheetLayout.cols}×{sheetLayout.rows} ({sheetLayout.cells.length}f)
              {sheetPowerOfTwo ? ' · POT' : ''}
            </span>
          )}
          {format !== 'aseprite' && isCropped && (
            <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] text-primary">
              Crop {bounds.w}×{bounds.h} @{bounds.x},{bounds.y}
            </span>
          )}
          {(format === 'png' || format === 'webp' || format === 'jpeg') && (
            <span className="text-muted-foreground">
              F{singleFrameIndex + 1} ({getFrameDurationMs(state.frames[singleFrameIndex])}ms)
            </span>
          )}
          {pixelStats && (
            <span className="text-muted-foreground">
              {pixelStats.capped ? '>256 colors' : `${pixelStats.uniqueOpaqueColors} colors`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 font-mono tabular-nums">
          <span className="text-foreground">
            {sizeEstimate.isEstimating
              ? 'Sizing…'
              : sizeEstimate.bytes !== null
                ? `≈ ${formatBytes(sizeEstimate.bytes)}`
                : 'Large export'}
          </span>
          {savingsLabel && !sizeEstimate.isEstimating && (
            <span
              className={cn(
                'rounded px-1 py-0.5 text-[10px] font-medium',
                savingsIsPositive
                  ? 'bg-warning/15 text-warning'
                  : 'bg-success/15 text-success'
              )}
              title={
                sizeEstimate.baselinePngBytes !== null
                  ? `Compared to lossless PNG (${formatBytes(sizeEstimate.baselinePngBytes)})`
                  : undefined
              }
            >
              {savingsLabel}
            </span>
          )}
          {format === 'spritesheet' && sheetIncludeJson && (
            <span className="text-primary">+ {formatBytes(sheetJsonBytes)} JSON</span>
          )}
        </div>
      </div>
    </div>
  );
};
