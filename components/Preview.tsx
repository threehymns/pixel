import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ColorMode, Frame, FrameTag, Layer } from "../types";
import { getFrameDurationMs } from "../utils/timelineUtils";
import { useLiveZoom } from "../hooks/useCursorStore";
import { requestCanvasFit, requestCanvasZoom, useCanvasViewport } from "../hooks/useViewportStore";
import { PreviewStage } from "./preview/PreviewStage";
import { PreviewFooterBar, PreviewHeaderBar } from "./preview/PreviewPlaybackBar";
import {
  resolvePreviewSequence,
  type PreviewBackdrop,
  type PreviewDirectionOverride,
  type PreviewScaleMode,
  type PreviewSpeedMultiplier,
  type PreviewTagFilter,
} from "./preview/previewUtils";
import { MAX_ZOOM, MIN_ZOOM } from "../constants";

const PREFS_STORAGE_KEY = "pixelforge.preview.prefs.v1";

interface PreviewPreferences {
  scaleMode: PreviewScaleMode;
  backdrop: PreviewBackdrop;
  customBackdropColor: string;
  showViewportBox: boolean;
  flipX: boolean;
  grayscale: boolean;
  tiledPreview: boolean;
  syncTimelineFrame: boolean;
  useFrameDurations: boolean;
  speedMultiplier: PreviewSpeedMultiplier;
  fps: number;
  directionOverride: PreviewDirectionOverride;
}

const DEFAULT_PREFS: PreviewPreferences = {
  scaleMode: "auto-int",
  backdrop: "checker-dark",
  customBackdropColor: "#334155",
  showViewportBox: true,
  flipX: false,
  grayscale: false,
  tiledPreview: false,
  syncTimelineFrame: false,
  useFrameDurations: true,
  speedMultiplier: 1,
  fps: 12,
  directionOverride: "tag",
};

function loadPreviewPrefs(): PreviewPreferences {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<PreviewPreferences>;
    return { ...DEFAULT_PREFS, ...parsed };
  } catch {
    return DEFAULT_PREFS;
  }
}

export interface PreviewProps {
  width?: number;
  projectId?: string;
  frames: Frame[];
  layers: Layer[];
  tags?: FrameTag[];
  palette: string[];
  colorMode?: ColorMode;
  spriteWidth: number;
  spriteHeight: number;
  activeFrameIndex: number;
  zoom?: number;
  onZoom?: (zoom: number) => void;
  onZoomFit?: () => void;
  onSelectFrame?: (frameIndex: number) => void;
  onClose?: () => void;
  isFloating?: boolean;
  density?: "compact" | "touch";
}

export const Preview: React.FC<PreviewProps> = ({
  projectId,
  frames,
  layers,
  tags,
  palette,
  colorMode,
  spriteWidth,
  spriteHeight,
  activeFrameIndex,
  zoom,
  onZoom,
  onZoomFit,
  onSelectFrame,
  onClose,
  density = "compact",
}) => {
  const [prefs, setPrefs] = useState<PreviewPreferences>(loadPreviewPrefs);
  const [isPlaying, setIsPlaying] = useState(false);
  const [inspectedFrame, setInspectedFrame] = useState(activeFrameIndex);
  const [isDetached, setIsDetached] = useState(false);
  const [tagFilter, setTagFilter] = useState<PreviewTagFilter>("follow");

  const stepRef = useRef(0);
  const lastActiveFrameRef = useRef(activeFrameIndex);
  const isTouch = density === "touch";

  const liveZoom = useLiveZoom();
  const viewport = useCanvasViewport();

  const updatePrefs = useCallback((patch: Partial<PreviewPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore quota or storage restriction errors.
        }
      }
      return next;
    });
  }, []);

  const resetPrefs = useCallback(() => {
    setTagFilter("follow");
    updatePrefs(DEFAULT_PREFS);
  }, [updatePrefs]);

  useEffect(() => {
    if (tagFilter !== "follow" && tagFilter !== "all") {
      const stillExists = tags?.some((t) => t.id === tagFilter) ?? false;
      if (!stillExists) setTagFilter("follow");
    }
  }, [tags, tagFilter]);

  const resolved = useMemo(
    () =>
      resolvePreviewSequence(
        frames.length,
        tags,
        activeFrameIndex,
        tagFilter,
        prefs.directionOverride
      ),
    [frames.length, tags, activeFrameIndex, tagFilter, prefs.directionOverride]
  );

  useEffect(() => {
    if (lastActiveFrameRef.current !== activeFrameIndex) {
      lastActiveFrameRef.current = activeFrameIndex;
      if (!isPlaying) {
        setInspectedFrame(activeFrameIndex);
        setIsDetached(false);
        const pos = resolved.sequence.indexOf(activeFrameIndex);
        stepRef.current = pos >= 0 ? pos : 0;
      }
    }
  }, [activeFrameIndex, isPlaying, resolved.sequence]);

  useEffect(() => {
    if (frames.length === 0) {
      setInspectedFrame(0);
      setIsDetached(false);
      return;
    }
    if (inspectedFrame >= frames.length) {
      setInspectedFrame(frames.length - 1);
    }
  }, [inspectedFrame, frames.length]);

  useEffect(() => {
    if (!isPlaying || resolved.sequence.length <= 1) return;

    let rafId = 0;
    let lastTs = performance.now();
    let elapsed = 0;

    const currentPos = stepRef.current % resolved.sequence.length;
    stepRef.current = currentPos;

    const tick = (now: number) => {
      const dt = Math.min(250, Math.max(0, now - lastTs));
      lastTs = now;
      elapsed += dt;

      const curIdx = resolved.sequence[stepRef.current] ?? 0;
      const baseDelay = prefs.useFrameDurations
        ? getFrameDurationMs(frames[curIdx]) / Math.max(0.1, prefs.speedMultiplier)
        : 1000 / Math.max(1, prefs.fps);
      const delayMs = Math.max(16, baseDelay);

      if (elapsed >= delayMs) {
        elapsed = elapsed % delayMs;
        const nextPos = (stepRef.current + 1) % resolved.sequence.length;
        stepRef.current = nextPos;
        const nextFrame = resolved.sequence[nextPos] ?? 0;
        setInspectedFrame(nextFrame);
        if (prefs.syncTimelineFrame) {
          onSelectFrame?.(nextFrame);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    isPlaying,
    resolved.sequence,
    frames,
    prefs.useFrameDurations,
    prefs.speedMultiplier,
    prefs.fps,
    prefs.syncTimelineFrame,
    onSelectFrame,
  ]);

  const shownIndex = Math.max(
    0,
    Math.min(frames.length - 1, isPlaying || isDetached ? inspectedFrame : activeFrameIndex)
  );
  const currentFrameNumber = frames.length > 0 ? shownIndex + 1 : 0;
  const shownDurationMs = getFrameDurationMs(frames[shownIndex]);
  const canAnimate = resolved.sequence.length > 1 || frames.length > 1;
  const showDetachedJump = !isPlaying && isDetached && shownIndex !== activeFrameIndex;

  const handleTogglePlay = useCallback(
    (nextPlaying: boolean) => {
      if (nextPlaying) {
        const pos = resolved.sequence.indexOf(shownIndex);
        stepRef.current = pos >= 0 ? pos : 0;
        setInspectedFrame(resolved.sequence[stepRef.current] ?? shownIndex);
      }
      setIsPlaying(nextPlaying);
    },
    [resolved.sequence, shownIndex]
  );

  const handleStepFrame = useCallback(
    (delta: -1 | 1) => {
      if (frames.length <= 1) return;
      setIsPlaying(false);
      const nextFrame = (shownIndex + delta + frames.length) % frames.length;
      setInspectedFrame(nextFrame);
      const pos = resolved.sequence.indexOf(nextFrame);
      if (pos >= 0) stepRef.current = pos;

      if (prefs.syncTimelineFrame && onSelectFrame) {
        onSelectFrame(nextFrame);
        setIsDetached(false);
      } else {
        setIsDetached(nextFrame !== activeFrameIndex);
      }
    },
    [frames.length, shownIndex, resolved.sequence, prefs.syncTimelineFrame, onSelectFrame, activeFrameIndex]
  );

  const handleScrubFrame = useCallback(
    (frameIndex: number) => {
      if (frames.length === 0) return;
      const clamped = Math.max(0, Math.min(frames.length - 1, Math.round(frameIndex)));
      setIsPlaying(false);
      setInspectedFrame(clamped);
      const pos = resolved.sequence.indexOf(clamped);
      if (pos >= 0) stepRef.current = pos;

      if (prefs.syncTimelineFrame && onSelectFrame) {
        onSelectFrame(clamped);
        setIsDetached(false);
      } else {
        setIsDetached(clamped !== activeFrameIndex);
      }
    },
    [frames.length, resolved.sequence, prefs.syncTimelineFrame, onSelectFrame, activeFrameIndex]
  );

  const handleJumpToPreviewFrame = useCallback(() => {
    if (!onSelectFrame) return;
    onSelectFrame(shownIndex);
    setIsDetached(false);
  }, [onSelectFrame, shownIndex]);

  const handleResyncToActiveFrame = useCallback(() => {
    setIsPlaying(false);
    setInspectedFrame(activeFrameIndex);
    setIsDetached(false);
  }, [activeFrameIndex]);

  const effectiveMainZoom =
    liveZoom ??
    (viewport && (!projectId || viewport.projectId === projectId) ? viewport.zoom : undefined) ??
    zoom;

  const handleChangeMainZoom = useCallback(
    (nextZoom: number, commit: boolean) => {
      const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
      if (projectId) {
        requestCanvasZoom(projectId, clamped, { commit });
      }
      if (commit) {
        onZoom?.(clamped);
      }
    },
    [projectId, onZoom]
  );

  const handleFitMainCanvas = useCallback(() => {
    if (onZoomFit) {
      onZoomFit();
    } else if (projectId) {
      requestCanvasFit(projectId);
    }
  }, [onZoomFit, projectId]);

  return (
    <div className="flex h-full w-full flex-col bg-card select-none">
      <PreviewHeaderBar
        currentFrameNumber={currentFrameNumber}
        frameCount={frames.length}
        shownDurationMs={shownDurationMs}
        isDetachedFrame={showDetachedJump}
        onJumpToPreviewFrame={onSelectFrame ? handleJumpToPreviewFrame : undefined}
        onResyncToActiveFrame={handleResyncToActiveFrame}
        tags={tags}
        tagFilter={tagFilter}
        onChangeTagFilter={setTagFilter}
        rangeLabel={resolved.rangeLabel}
        flipX={prefs.flipX}
        onToggleFlipX={(flipX) => updatePrefs({ flipX })}
        grayscale={prefs.grayscale}
        onToggleGrayscale={(grayscale) => updatePrefs({ grayscale })}
        tiledPreview={prefs.tiledPreview}
        onToggleTiledPreview={(tiledPreview) => updatePrefs({ tiledPreview })}
        settingsProps={{
          scaleMode: prefs.scaleMode,
          onChangeScaleMode: (scaleMode) => updatePrefs({ scaleMode }),
          backdrop: prefs.backdrop,
          onChangeBackdrop: (backdrop) => updatePrefs({ backdrop }),
          customBackdropColor: prefs.customBackdropColor,
          onChangeCustomBackdropColor: (customBackdropColor) =>
            updatePrefs({ customBackdropColor }),
          showViewportBox: prefs.showViewportBox,
          onToggleViewportBox: (showViewportBox) => updatePrefs({ showViewportBox }),
          flipX: prefs.flipX,
          onToggleFlipX: (flipX) => updatePrefs({ flipX }),
          grayscale: prefs.grayscale,
          onToggleGrayscale: (grayscale) => updatePrefs({ grayscale }),
          tiledPreview: prefs.tiledPreview,
          onToggleTiledPreview: (tiledPreview) => updatePrefs({ tiledPreview }),
          syncTimelineFrame: prefs.syncTimelineFrame,
          onToggleSyncTimelineFrame: (syncTimelineFrame) => updatePrefs({ syncTimelineFrame }),
          directionOverride: prefs.directionOverride,
          onChangeDirectionOverride: (directionOverride) => updatePrefs({ directionOverride }),
          onResetDefaults: resetPrefs,
          palette,
        }}
        onClose={onClose}
        isTouch={isTouch}
      />

      <PreviewStage
        projectId={projectId}
        frames={frames}
        layers={layers}
        palette={palette}
        colorMode={colorMode}
        spriteWidth={spriteWidth}
        spriteHeight={spriteHeight}
        shownFrameIndex={shownIndex}
        activeFrameIndex={activeFrameIndex}
        scaleMode={prefs.scaleMode}
        onChangeScaleMode={(scaleMode) => updatePrefs({ scaleMode })}
        backdrop={prefs.backdrop}
        customBackdropColor={prefs.customBackdropColor}
        flipX={prefs.flipX}
        grayscale={prefs.grayscale}
        tiledPreview={prefs.tiledPreview}
        showViewportBox={prefs.showViewportBox}
        onZoom={onZoom}
        onZoomFit={handleFitMainCanvas}
      />

      <PreviewFooterBar
        frameCount={frames.length}
        shownFrameIndex={shownIndex}
        isPlaying={isPlaying}
        canAnimate={canAnimate}
        onTogglePlay={handleTogglePlay}
        onStepFrame={handleStepFrame}
        onScrubFrame={handleScrubFrame}
        useFrameDurations={prefs.useFrameDurations}
        onToggleUseFrameDurations={(useFrameDurations) => updatePrefs({ useFrameDurations })}
        speedMultiplier={prefs.speedMultiplier}
        onChangeSpeedMultiplier={(speedMultiplier) => updatePrefs({ speedMultiplier })}
        fps={prefs.fps}
        onChangeFps={(fps) => updatePrefs({ fps })}
        rangeLabel={resolved.rangeLabel}
        mainZoom={effectiveMainZoom}
        onChangeMainZoom={
          projectId || onZoom ? handleChangeMainZoom : undefined
        }
        onFitMainCanvas={onZoomFit || projectId ? handleFitMainCanvas : undefined}
        isTouch={isTouch}
      />
    </div>
  );
};
