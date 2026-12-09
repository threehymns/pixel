import React, { useEffect, useRef, useState } from 'react';
import { ProjectState } from '../../types';
import {
  ExportFormat,
  ExportLayerScope,
  ExportResamplingMode,
  GifTimingMode,
  PixelBounds,
  SpriteSheetLayout,
  canvasToBlob,
  formatBytes,
  renderCustomSpriteSheetCanvas,
  renderExportFrameCanvas,
  resolveGifFrameDelayCs,
} from '../../utils/exportUtils';
import { formatDurationCompact, getFrameDurationMs } from '../../utils/timelineUtils';
import {
  GridIcon,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from '../Icons';
import { IconButton } from '../ui/button';
import { Toggle, ToggleGroup } from '../ui/toggle';
import { Toolbar, ToolbarGroup, ToolbarSeparator } from '../ui/toolbar';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';

export type PreviewBackdrop = 'checker' | 'dark' | 'mid' | 'light';
export type PreviewZoomMode = 'fit' | '1' | '2' | '4';

export interface ExportPreviewPaneProps {
  state: ProjectState;
  format: ExportFormat;
  scale: number;
  bounds: PixelBounds;
  layerScope: ExportLayerScope;
  resampling: ExportResamplingMode;
  effectiveBgColor: string | null;
  quality: number;
  singleFrameIndex: number;
  targetFrames: number[];
  gifTimingMode: GifTimingMode;
  gifFps: number;
  gifSpeed: number;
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
}

const BACKDROP_STYLES: Record<PreviewBackdrop, React.CSSProperties> = {
  checker: {
    backgroundImage:
      'linear-gradient(45deg, #27272a 25%, transparent 25%), linear-gradient(-45deg, #27272a 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #27272a 75%), linear-gradient(-45deg, transparent 75%, #27272a 75%)',
    backgroundSize: '12px 12px',
    backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0px',
    backgroundColor: '#18181b',
  },
  dark: { backgroundColor: '#09090b' },
  mid: { backgroundColor: '#52525b' },
  light: { backgroundColor: '#f4f4f5' },
};

export const ExportPreviewPane: React.FC<ExportPreviewPaneProps> = ({
  state,
  format,
  scale,
  bounds,
  layerScope,
  resampling,
  effectiveBgColor,
  quality,
  singleFrameIndex,
  targetFrames,
  gifTimingMode,
  gifFps,
  gifSpeed,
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
}) => {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [backdrop, setBackdrop] = useState<PreviewBackdrop>('checker');
  const [zoomMode, setZoomMode] = useState<PreviewZoomMode>('fit');
  const [showSheetGrid, setShowSheetGrid] = useState(true);
  const [gifStepIndex, setGifStepIndex] = useState(0);
  const [estimatedBytes, setEstimatedBytes] = useState<number | null>(null);
  const [isEstimating, setIsEstimating] = useState(false);

  const safeStepIndex = targetFrames.length > 0 ? gifStepIndex % targetFrames.length : 0;
  const activeGifFrameIndex = targetFrames[safeStepIndex] ?? state.activeFrameIndex;
  const activeGifDelayMs =
    resolveGifFrameDelayCs({
      frameDurationMs: state.frames[activeGifFrameIndex]?.duration,
      timingMode: gifTimingMode,
      fps: gifFps,
      speedMultiplier: gifSpeed,
    }) * 10;

  const totalGifDurationMs = targetFrames.reduce((sum, frameIdx) => {
    const cs = resolveGifFrameDelayCs({
      frameDurationMs: state.frames[frameIdx]?.duration,
      timingMode: gifTimingMode,
      fps: gifFps,
      speedMultiplier: gifSpeed,
    });
    return sum + cs * 10;
  }, 0);

  useEffect(() => {
    setGifStepIndex(0);
  }, [targetFrames.length, format]);

  useEffect(() => {
    if (format !== 'gif' || !isPlaying || targetFrames.length <= 1) return;
    const timer = window.setTimeout(() => {
      setGifStepIndex((prev) => (prev + 1) % targetFrames.length);
    }, Math.max(20, activeGifDelayMs));
    return () => window.clearTimeout(timer);
  }, [format, isPlaying, targetFrames.length, safeStepIndex, activeGifDelayMs]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const MAX_PREVIEW_DIM = 768;

    let rendered: HTMLCanvasElement;
    let overlayScale = 1;

    if (format === 'spritesheet') {
      const sheetScale = Math.min(
        scale,
        Math.max(
          1,
          Math.floor(
            MAX_PREVIEW_DIM /
              Math.max(1, sheetLayout.sheetWidth / Math.max(1, scale), sheetLayout.sheetHeight / Math.max(1, scale))
          )
        )
      );
      const previewRatio = sheetScale / Math.max(1, scale);
      overlayScale = previewRatio;
      rendered = renderCustomSpriteSheetCanvas({
        state,
        scale: sheetScale,
        layout: 'columns',
        columns: sheetLayout.cols,
        borderPadding: Math.round(sheetPadding * previewRatio),
        cellSpacing: Math.round(sheetSpacing * previewRatio),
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

    canvas.width = Math.max(1, rendered.width);
    canvas.height = Math.max(1, rendered.height);
    ctx.imageSmoothingEnabled = resampling === 'smooth';
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(rendered, 0, 0);

    if (format === 'spritesheet' && showSheetGrid && sheetLayout.cells.length > 0) {
      ctx.save();
      ctx.lineWidth = Math.max(1, Math.round(canvas.width / 320));
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
      ctx.fillStyle = 'rgba(9, 9, 11, 0.72)';
      for (let i = 0; i < sheetLayout.cells.length; i++) {
        const cell = sheetLayout.cells[i];
        const rx = Math.round(cell.x * overlayScale) + 0.5;
        const ry = Math.round(cell.y * overlayScale) + 0.5;
        const rw = Math.max(1, Math.round(cell.w * overlayScale) - 1);
        const rh = Math.max(1, Math.round(cell.h * overlayScale) - 1);
        ctx.strokeRect(rx, ry, rw, rh);
        if (rw >= 18 && rh >= 14) {
          const label = String(cell.frameIndex + 1);
          const fontSize = Math.max(9, Math.min(12, Math.floor(rh * 0.25)));
          ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, monospace`;
          const badgeW = Math.ceil(ctx.measureText(label).width) + 6;
          const badgeH = fontSize + 4;
          ctx.fillRect(rx, ry, badgeW, badgeH);
          ctx.fillStyle = '#38bdf8';
          ctx.fillText(label, rx + 3, ry + fontSize + 1);
          ctx.fillStyle = 'rgba(9, 9, 11, 0.72)';
        }
      }
      ctx.restore();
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
    singleFrameIndex,
    activeGifFrameIndex,
    targetFrames,
    sheetLayout,
    sheetPadding,
    sheetSpacing,
    sheetPowerOfTwo,
    showSheetGrid,
  ]);

  useEffect(() => {
    if (format === 'aseprite' || format === 'gif') {
      setEstimatedBytes(null);
      setIsEstimating(false);
      return;
    }

    const totalPixels = outputWidth * outputHeight;
    if (totalPixels > 16_777_216) {
      setEstimatedBytes(null);
      setIsEstimating(false);
      return;
    }

    let cancelled = false;
    setIsEstimating(true);

    const timer = window.setTimeout(async () => {
      let tempCanvas: HTMLCanvasElement | null = null;
      try {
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
        const blob = await canvasToBlob(tempCanvas, mime, quality / 100);
        if (!cancelled) {
          setEstimatedBytes(blob.size);
        }
      } catch {
        if (!cancelled) {
          setEstimatedBytes(null);
        }
      } finally {
        if (tempCanvas) {
          tempCanvas.width = 0;
          tempCanvas.height = 0;
        }
        if (!cancelled) {
          setIsEstimating(false);
        }
      }
    }, 180);

    return () => {
      cancelled = true;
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
    quality,
    singleFrameIndex,
    targetFrames,
    sheetLayout.cols,
    sheetPadding,
    sheetSpacing,
    sheetPowerOfTwo,
    outputWidth,
    outputHeight,
  ]);

  const isCropped =
    bounds.x !== 0 || bounds.y !== 0 || bounds.w !== state.width || bounds.h !== state.height;

  const zoomFactor = zoomMode === 'fit' ? null : Number(zoomMode);
  const canvasStyle: React.CSSProperties =
    zoomFactor !== null
      ? {
          width: `${Math.max(1, outputWidth * zoomFactor)}px`,
          height: `${Math.max(1, outputHeight * zoomFactor)}px`,
          imageRendering: resampling === 'nearest' ? 'pixelated' : 'auto',
        }
      : {
          imageRendering: resampling === 'nearest' ? 'pixelated' : 'auto',
        };

  return (
    <div className="flex min-h-[260px] flex-col overflow-hidden rounded-lg border border-border bg-background/80">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-2.5 py-1.5">
        <Toolbar aria-label="Preview display controls" className="w-full justify-between">
          <ToolbarGroup aria-label="Preview zoom" className="gap-1">
            <ToggleGroup<PreviewZoomMode>
              deselectable={false}
              aria-label="Preview zoom level"
              value={[zoomMode]}
              onValueChange={(next) => {
                const chosen = next[0];
                if (chosen) setZoomMode(chosen);
              }}
            >
              {(
                [
                  { value: 'fit', label: 'Fit' },
                  { value: '1', label: '100%' },
                  { value: '2', label: '200%' },
                  { value: '4', label: '400%' },
                ] as const
              ).map((item) => (
                <Toggle
                  key={item.value}
                  value={item.value}
                  variant="tint"
                  size="xs"
                  aria-label={`Preview zoom ${item.label}`}
                  className="font-mono text-[10px] px-1.5"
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
                if (chosen) setBackdrop(chosen);
              }}
            >
              {(
                [
                  { value: 'checker', label: 'Checkerboard backdrop', text: 'Grid' },
                  { value: 'dark', label: 'Dark backdrop', text: 'Dark' },
                  { value: 'mid', label: 'Mid-gray backdrop', text: 'Mid' },
                  { value: 'light', label: 'Light backdrop', text: 'Light' },
                ] as const
              ).map((bg) => (
                <Toggle
                  key={bg.value}
                  value={bg.value}
                  variant="tint"
                  size="xs"
                  aria-label={bg.label}
                  className="text-[10px] px-1.5"
                >
                  {bg.text}
                </Toggle>
              ))}
            </ToggleGroup>

            {format === 'spritesheet' && (
              <>
                <ToolbarSeparator />
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Toggle
                        pressed={showSheetGrid}
                        onPressedChange={setShowSheetGrid}
                        variant="tint"
                        size="xs"
                        aria-label="Toggle sprite sheet cell overlay"
                        className="px-1.5 text-[10px]"
                      />
                    }
                  >
                    <GridIcon className="h-3 w-3" />
                    <span>Cells</span>
                  </TooltipTrigger>
                  <TooltipContent>Preview frame boundaries and indices (not exported)</TooltipContent>
                </Tooltip>
              </>
            )}
          </ToolbarGroup>
        </Toolbar>
      </div>

      <div
        className="relative flex flex-1 items-center justify-center overflow-auto p-4 min-h-[210px] max-h-[380px]"
        style={BACKDROP_STYLES[backdrop]}
      >
        <canvas
          ref={previewCanvasRef}
          aria-label="Export preview"
          className={
            zoomMode === 'fit'
              ? 'max-h-[330px] max-w-full rounded-xs shadow-lg ring-1 ring-white/10'
              : 'shrink-0 rounded-xs shadow-lg ring-1 ring-white/10'
          }
          style={canvasStyle}
        />
      </div>

      {format === 'gif' && targetFrames.length > 1 && (
        <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/25 px-3 py-1.5">
          <div className="flex items-center gap-1">
            <IconButton
              variant="ghost"
              size="xs"
              aria-label="Previous preview frame"
              onClick={() =>
                setGifStepIndex((prev) => (prev - 1 + targetFrames.length) % targetFrames.length)
              }
            >
              <SkipBack className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              variant="secondary"
              size="xs"
              aria-label={isPlaying ? 'Pause GIF preview' : 'Play GIF preview'}
              onClick={onTogglePlaying}
            >
              {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            </IconButton>
            <IconButton
              variant="ghost"
              size="xs"
              aria-label="Next preview frame"
              onClick={() => setGifStepIndex((prev) => (prev + 1) % targetFrames.length)}
            >
              <SkipForward className="h-3.5 w-3.5" />
            </IconButton>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-muted-foreground">
            <span className="text-foreground">
              Frame {safeStepIndex + 1}/{targetFrames.length}
            </span>
            <span className="text-border-strong">•</span>
            <span>{activeGifDelayMs}ms</span>
            <span className="text-border-strong">•</span>
            <span>Loop {formatDurationCompact(totalGifDurationMs)}</span>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border bg-card/80 px-3 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
          <span className="font-semibold text-foreground">
            {outputWidth} × {outputHeight} px
          </span>
          {format === 'spritesheet' && (
            <span className="text-muted-foreground">
              {sheetLayout.cols}×{sheetLayout.rows} ({sheetLayout.cells.length}f)
              {sheetPowerOfTwo ? ' • POT' : ''}
            </span>
          )}
          {format !== 'aseprite' && isCropped && (
            <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] text-primary">
              Crop {bounds.w}×{bounds.h} @{bounds.x},{bounds.y}
            </span>
          )}
          {format === 'png' || format === 'webp' || format === 'jpeg' ? (
            <span className="text-muted-foreground">
              F{singleFrameIndex + 1} ({getFrameDurationMs(state.frames[singleFrameIndex])}ms)
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2 font-mono tabular-nums text-muted-foreground">
          {format === 'aseprite' ? (
            <span>
              {state.layers.length}L • {state.frames.length}F • {state.colorMode.toUpperCase()}
            </span>
          ) : format === 'gif' ? (
            <span>
              {targetFrames.length}f • {gifTimingMode === 'timeline' ? `Timeline ${gifSpeed}×` : `${gifFps} FPS`}
            </span>
          ) : (
            <span>
              {isEstimating
                ? 'Sizing…'
                : estimatedBytes !== null
                  ? `≈ ${formatBytes(estimatedBytes)}`
                  : 'Large export'}
              {format === 'spritesheet' && sheetIncludeJson && (
                <span className="ml-1 text-primary">+ {formatBytes(sheetJsonBytes)} JSON</span>
              )}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
