import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ColorMode, Frame, Layer } from "../../types";
import { renderFrameToDownsampledCanvas } from "../../utils";
import {
  getLiveLayerOpacity,
  getLiveShapePreview,
  getLiveStroke,
  subscribeLiveLayerOpacity,
  subscribeLiveShapePreview,
  subscribeLiveStroke,
} from "../../hooks/useLiveStrokeStore";
import {
  requestCanvasCenterOn,
  requestCanvasFit,
  requestCanvasZoom,
  useCanvasViewport,
} from "../../hooks/useViewportStore";
import {
  NavigatorViewport,
  NavigatorViewportBox,
  NavigatorViewportSurface,
  type NavigatorPoint,
} from "./navigator-viewport-react";
import {
  computeNavigatorViewportBox,
  computePreviewScale,
  formatScaleLabel,
  normalizedPointToSpriteCoords,
  stepScaleMode,
  type PreviewBackdrop,
  type PreviewScaleMode,
} from "./previewUtils";
import { MAX_ZOOM, MIN_ZOOM } from "../../constants";
import { cn } from "../../lib/utils";

const MAX_PREVIEW_DIM = 512;

interface CachedFrameRender {
  layers: Layer[];
  palette: string[];
  colorMode?: ColorMode;
  width: number;
  height: number;
  canvas: HTMLCanvasElement;
}

export interface PreviewStageProps {
  projectId?: string;
  frames: Frame[];
  layers: Layer[];
  palette: string[];
  colorMode?: ColorMode;
  spriteWidth: number;
  spriteHeight: number;
  shownFrameIndex: number;
  activeFrameIndex: number;
  scaleMode: PreviewScaleMode;
  onChangeScaleMode: (mode: PreviewScaleMode) => void;
  backdrop: PreviewBackdrop;
  customBackdropColor: string;
  flipX: boolean;
  grayscale: boolean;
  tiledPreview: boolean;
  showViewportBox: boolean;
  onZoom?: (zoom: number) => void;
  onZoomFit?: () => void;
}

export const PreviewStage: React.FC<PreviewStageProps> = ({
  projectId,
  frames,
  layers,
  palette,
  colorMode,
  spriteWidth,
  spriteHeight,
  shownFrameIndex,
  activeFrameIndex,
  scaleMode,
  onChangeScaleMode,
  backdrop,
  customBackdropColor,
  flipX,
  grayscale,
  tiledPreview,
  showViewportBox,
  onZoom,
  onZoomFit,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameCacheRef = useRef<WeakMap<Frame, CachedFrameRender>>(new WeakMap());
  const liveRafRef = useRef<number | null>(null);

  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 220,
    height: 150,
  });

  const viewport = useCanvasViewport();
  const activeViewport =
    viewport && (!projectId || viewport.projectId === projectId) ? viewport : null;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.max(16, Math.floor(rect.width - 16));
      const nextH = Math.max(16, Math.floor(rect.height - 16));
      setContainerSize((prev) =>
        prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const computedScale = useMemo(
    () =>
      computePreviewScale(
        spriteWidth,
        spriteHeight,
        containerSize.width,
        containerSize.height,
        scaleMode,
        tiledPreview
      ),
    [spriteWidth, spriteHeight, containerSize.width, containerSize.height, scaleMode, tiledPreview]
  );

  const navBox = useMemo(() => {
    if (!showViewportBox || tiledPreview) return null;
    return computeNavigatorViewportBox(activeViewport, spriteWidth, spriteHeight, flipX);
  }, [showViewportBox, tiledPreview, activeViewport, spriteWidth, spriteHeight, flipX]);

  const safeSpriteW = Math.max(1, spriteWidth);
  const safeSpriteH = Math.max(1, spriteHeight);
  const maxSpriteDim = Math.max(safeSpriteW, safeSpriteH);
  const baseCanvasScale = maxSpriteDim > MAX_PREVIEW_DIM ? MAX_PREVIEW_DIM / maxSpriteDim : 1;
  const baseCanvasW = Math.max(1, Math.round(safeSpriteW * baseCanvasScale));
  const baseCanvasH = Math.max(1, Math.round(safeSpriteH * baseCanvasScale));
  const tileFactor = tiledPreview ? 3 : 1;
  const canvasW = baseCanvasW * tileFactor;
  const canvasH = baseCanvasH * tileFactor;

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const frame = frames[shownFrameIndex];
    if (!frame) return;

    const liveStroke = getLiveStroke();
    const liveOpacity = getLiveLayerOpacity();
    const liveShape = getLiveShapePreview();

    const matchesLiveStroke =
      liveStroke !== null &&
      (!projectId || liveStroke.projectId === projectId) &&
      liveStroke.frameIndex === shownFrameIndex;

    const matchesLiveShape =
      liveShape !== null &&
      (!projectId || liveShape.projectId === projectId) &&
      shownFrameIndex === activeFrameIndex;

    let sourceCanvas: HTMLCanvasElement;

    if (matchesLiveStroke || liveOpacity !== null) {
      const effectiveLayers =
        liveOpacity !== null
          ? layers.map((layer) => {
              const applies =
                layer.id === liveOpacity.layerId ||
                (liveOpacity.layerIds?.includes(layer.id) ?? false);
              if (!applies) return layer;
              return {
                ...layer,
                opacity: liveOpacity.opacity ?? layer.opacity,
                blendMode: liveOpacity.blendMode ?? layer.blendMode,
              };
            })
          : layers;

      const effectiveFrames = matchesLiveStroke
        ? frames.map((f, idx) =>
            idx === shownFrameIndex
              ? {
                  ...f,
                  layerData: {
                    ...f.layerData,
                    [liveStroke.layerId]: liveStroke.pixels,
                  },
                }
              : f
          )
        : frames;

      sourceCanvas = renderFrameToDownsampledCanvas(
        {
          width: spriteWidth,
          height: spriteHeight,
          frames: effectiveFrames,
          palette,
          layers: effectiveLayers,
          colorMode,
        },
        shownFrameIndex,
        MAX_PREVIEW_DIM
      );
    } else {
      let cached = frameCacheRef.current.get(frame);
      if (
        !cached ||
        cached.layers !== layers ||
        cached.palette !== palette ||
        cached.colorMode !== colorMode ||
        cached.width !== spriteWidth ||
        cached.height !== spriteHeight
      ) {
        cached = {
          layers,
          palette,
          colorMode,
          width: spriteWidth,
          height: spriteHeight,
          canvas: renderFrameToDownsampledCanvas(
            {
              width: spriteWidth,
              height: spriteHeight,
              frames,
              palette,
              layers,
              colorMode,
            },
            shownFrameIndex,
            MAX_PREVIEW_DIM
          ),
        };
        frameCacheRef.current.set(frame, cached);
      }
      sourceCanvas = cached.canvas;
    }

    ctx.save();
    if (flipX) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }

    const drawTileWithShape = (offsetX: number, offsetY: number) => {
      ctx.drawImage(sourceCanvas, offsetX, offsetY, baseCanvasW, baseCanvasH);

      if (matchesLiveShape && liveShape && liveShape.renderVectorFill) {
        const sx = baseCanvasW / safeSpriteW;
        const sy = baseCanvasH / safeSpriteH;
        const x = offsetX + liveShape.left * sx;
        const y = offsetY + liveShape.top * sy;
        const w = Math.max(1, (liveShape.right - liveShape.left + 1) * sx);
        const h = Math.max(1, (liveShape.bottom - liveShape.top + 1) * sy);
        ctx.save();
        ctx.globalAlpha = liveShape.opacity ?? 1;
        ctx.fillStyle = liveShape.colorHex;
        if (liveShape.tool === "filled-ellipse") {
          ctx.beginPath();
          ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(x, y, w, h);
        }
        ctx.restore();
      }
    };

    if (tiledPreview) {
      for (let ty = 0; ty < 3; ty++) {
        for (let tx = 0; tx < 3; tx++) {
          drawTileWithShape(tx * baseCanvasW, ty * baseCanvasH);
        }
      }
    } else {
      drawTileWithShape(0, 0);
    }

    ctx.restore();
  }, [
    frames,
    layers,
    palette,
    colorMode,
    spriteWidth,
    spriteHeight,
    safeSpriteW,
    safeSpriteH,
    baseCanvasW,
    baseCanvasH,
    shownFrameIndex,
    activeFrameIndex,
    projectId,
    flipX,
    tiledPreview,
  ]);

  useEffect(() => {
    drawFrame();
  }, [drawFrame, canvasW, canvasH]);

  useEffect(() => {
    const scheduleRedraw = () => {
      if (liveRafRef.current !== null) return;
      liveRafRef.current = window.requestAnimationFrame(() => {
        liveRafRef.current = null;
        drawFrame();
      });
    };

    const unsubStroke = subscribeLiveStroke(scheduleRedraw);
    const unsubShape = subscribeLiveShapePreview(scheduleRedraw);
    const unsubOpacity = subscribeLiveLayerOpacity(scheduleRedraw);

    return () => {
      unsubStroke();
      unsubShape();
      unsubOpacity();
      if (liveRafRef.current !== null) {
        window.cancelAnimationFrame(liveRafRef.current);
        liveRafRef.current = null;
      }
    };
  }, [drawFrame]);

  const canNavigateMainCanvas = Boolean(projectId && showViewportBox && !tiledPreview);

  const handleNavigatorPan = useCallback(
    (point: NavigatorPoint, commit: boolean) => {
      if (!projectId || !canNavigateMainCanvas) return;
      const spritePt = normalizedPointToSpriteCoords(
        point.x,
        point.y,
        spriteWidth,
        spriteHeight,
        flipX
      );
      requestCanvasCenterOn(projectId, spritePt.x, spritePt.y, { commit });
    },
    [projectId, canNavigateMainCanvas, spriteWidth, spriteHeight, flipX]
  );

  const handleMainCanvasStepZoom = useCallback(
    (direction: 1 | -1) => {
      if (!projectId) return;
      const currentZoom = activeViewport?.zoom ?? 1;
      const factor = direction > 0 ? 1.5 : 1 / 1.5;
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, currentZoom * factor));
      requestCanvasZoom(projectId, nextZoom, { commit: true });
      onZoom?.(nextZoom);
    },
    [projectId, activeViewport?.zoom, onZoom]
  );

  const handleMainCanvasResetZoom = useCallback(() => {
    if (onZoomFit) {
      onZoomFit();
    } else if (projectId) {
      requestCanvasFit(projectId);
    }
  }, [onZoomFit, projectId]);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      const direction: 1 | -1 = e.deltaY < 0 ? 1 : -1;
      if (e.ctrlKey || e.metaKey) {
        handleMainCanvasStepZoom(direction);
      } else {
        onChangeScaleMode(stepScaleMode(scaleMode, direction));
      }
    },
    [handleMainCanvasStepZoom, onChangeScaleMode, scaleMode]
  );

  const backdropClass =
    backdrop === "checker-dark"
      ? "checkerboard-alpha"
      : backdrop === "checker-light"
        ? "checkerboard-alpha-light"
        : backdrop === "dark"
          ? "bg-zinc-900"
          : backdrop === "gray"
            ? "bg-neutral-500"
            : backdrop === "light"
              ? "bg-white"
              : "";

  const backdropStyle =
    backdrop === "custom" ? { backgroundColor: customBackdropColor } : undefined;

  const scaleBadge = formatScaleLabel(scaleMode, computedScale.scale);
  const navigatorCenter: NavigatorPoint = navBox
    ? { x: flipX ? 1 - navBox.centerX : navBox.centerX, y: navBox.centerY }
    : { x: 0.5, y: 0.5 };

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      className="relative flex min-h-[120px] flex-1 items-center justify-center overflow-auto bg-canvas p-2"
    >
      <NavigatorViewport
        value={navigatorCenter}
        disabled={!canNavigateMainCanvas}
        boxVisible={Boolean(navBox?.isClipped)}
        onValueChange={(pt) => handleNavigatorPan(pt, false)}
        onValueCommit={(pt) => handleNavigatorPan(pt, true)}
        onZoomIn={() => handleMainCanvasStepZoom(1)}
        onZoomOut={() => handleMainCanvasStepZoom(-1)}
        onResetZoom={handleMainCanvasResetZoom}
        className="relative flex items-center justify-center shrink-0"
      >
        <NavigatorViewportSurface
          aria-label="Canvas navigator viewport"
          style={{
            width: `${computedScale.drawWidth}px`,
            height: `${computedScale.drawHeight}px`,
            ...backdropStyle,
          }}
          className={cn(
            "relative shrink-0 overflow-hidden rounded-sm border border-border shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring touch-none",
            canNavigateMainCanvas ? "cursor-grab data-[dragging]:cursor-grabbing" : "cursor-default",
            backdropClass
          )}
        >
          <canvas
            ref={canvasRef}
            width={canvasW}
            height={canvasH}
            className={cn(
              "pixelated block h-full w-full pointer-events-none",
              grayscale && "grayscale"
            )}
          />

          {tiledPreview && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/3 top-1/3 h-1/3 w-1/3 border border-dashed border-primary/80 shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
            />
          )}

          {navBox && navBox.isClipped && (
            <NavigatorViewportBox
              style={{
                left: `${navBox.leftPct}%`,
                top: `${navBox.topPct}%`,
                width: `${Math.max(2, navBox.widthPct)}%`,
                height: `${Math.max(2, navBox.heightPct)}%`,
              }}
              className="pointer-events-none absolute rounded-[1px] border-[1.5px] border-rose-500 bg-rose-500/10 shadow-[0_0_0_9999px_rgba(0,0,0,0.38)] data-[dragging]:border-primary data-[dragging]:bg-primary/15"
            />
          )}
        </NavigatorViewportSurface>
      </NavigatorViewport>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded bg-background/85 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground border border-border/70 backdrop-blur-xs tabular-nums"
      >
        <span>{scaleBadge}</span>
        {tiledPreview && <span className="text-primary">3×3</span>}
        {flipX && <span className="text-primary">Flip</span>}
        {grayscale && <span className="text-primary">Val</span>}
      </div>
    </div>
  );
};
