import React, { useEffect, useMemo, useRef, useState } from "react";
import { Frame, FrameTag, Layer } from "../types";
import { renderFrameToDownsampledCanvas } from "../utils";
import {
  buildPlaybackSequence,
  findActiveTagForFrame,
  getFrameDurationMs,
} from "../utils/timelineUtils";
import { Clock, Pause, Play, RefreshCcw, SkipBack, SkipForward, X } from "./Icons";
import { CustomSlider } from "./ui/slider";
import { IconButton } from "./ui/button";
import { Toggle } from "./ui/toggle";
import { Toolbar } from "./ui/toolbar";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";
import { cn } from "../lib/utils";

const MAX_PREVIEW_DIM = 256;

interface PreviewProps {
  width?: number;
  frames: Frame[];
  layers: Layer[];
  tags?: FrameTag[];
  palette: string[];
  spriteWidth: number;
  spriteHeight: number;
  activeFrameIndex: number;
  onClose?: () => void;
  isFloating?: boolean;
  density?: "compact" | "touch";
}

interface CachedFrameRender {
  layers: Layer[];
  palette: string[];
  width: number;
  height: number;
  canvas: HTMLCanvasElement;
}

export const Preview: React.FC<PreviewProps> = ({
  frames,
  layers,
  tags,
  palette,
  spriteWidth,
  spriteHeight,
  activeFrameIndex,
  onClose,
  density = "compact",
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameCacheRef = useRef<WeakMap<Frame, CachedFrameRender>>(new WeakMap());
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewFrame, setPreviewFrame] = useState(activeFrameIndex);
  const [useFrameDurations, setUseFrameDurations] = useState(true);
  const [loopActiveTag, setLoopActiveTag] = useState(true);
  const [fps, setFps] = useState(12);
  const stepRef = useRef(0);
  const isTouch = density === "touch";

  const activeTag = useMemo(
    () => findActiveTagForFrame(tags, activeFrameIndex),
    [tags, activeFrameIndex]
  );

  const sequence = useMemo(
    () =>
      buildPlaybackSequence(
        frames.length,
        loopActiveTag ? activeTag : null
      ),
    [frames.length, loopActiveTag, activeTag]
  );

  useEffect(() => {
    if (!isPlaying) {
      setPreviewFrame(activeFrameIndex);
      const pos = sequence.indexOf(activeFrameIndex);
      stepRef.current = pos >= 0 ? pos : 0;
    }
  }, [isPlaying, activeFrameIndex, sequence]);

  useEffect(() => {
    if (!isPlaying || sequence.length <= 1) return;

    const currentPos = stepRef.current % sequence.length;
    const currentIdx = sequence[currentPos] ?? 0;
    const delayMs = useFrameDurations
      ? getFrameDurationMs(frames[currentIdx])
      : Math.max(16, Math.round(1000 / Math.max(1, fps)));

    const timer = window.setTimeout(() => {
      const nextPos = (currentPos + 1) % sequence.length;
      stepRef.current = nextPos;
      setPreviewFrame(sequence[nextPos]);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [isPlaying, sequence, previewFrame, useFrameDurations, frames, fps]);

  useEffect(() => {
    if (previewFrame >= frames.length) {
      setPreviewFrame(0);
    }
  }, [previewFrame, frames.length]);

  const safeSpriteW = Math.max(1, spriteWidth);
  const safeSpriteH = Math.max(1, spriteHeight);
  const maxSpriteDim = Math.max(safeSpriteW, safeSpriteH);
  const previewScale =
    maxSpriteDim > MAX_PREVIEW_DIM
      ? MAX_PREVIEW_DIM / maxSpriteDim
      : maxSpriteDim < 64
        ? 64 / maxSpriteDim
        : 1;
  const previewCanvasW = Math.max(1, Math.round(safeSpriteW * previewScale));
  const previewCanvasH = Math.max(1, Math.round(safeSpriteH * previewScale));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const frameIndex = isPlaying ? previewFrame : activeFrameIndex;
    const frame = frames[frameIndex];
    if (frame) {
      let cached = frameCacheRef.current.get(frame);
      if (
        !cached ||
        cached.layers !== layers ||
        cached.palette !== palette ||
        cached.width !== spriteWidth ||
        cached.height !== spriteHeight
      ) {
        cached = {
          layers,
          palette,
          width: spriteWidth,
          height: spriteHeight,
          canvas: renderFrameToDownsampledCanvas(
            { width: spriteWidth, height: spriteHeight, frames, palette, layers },
            frameIndex,
            MAX_PREVIEW_DIM
          ),
        };
        frameCacheRef.current.set(frame, cached);
      }
      ctx.drawImage(cached.canvas, 0, 0, canvas.width, canvas.height);
    }
  }, [
    frames,
    layers,
    palette,
    spriteWidth,
    spriteHeight,
    previewCanvasW,
    previewCanvasH,
    activeFrameIndex,
    previewFrame,
    isPlaying,
  ]);

  const shownIndex = isPlaying ? previewFrame : activeFrameIndex;
  const currentFrameNumber = Math.min(frames.length, shownIndex + 1);
  const canAnimate = sequence.length > 1 || frames.length > 1;
  const shownDuration = getFrameDurationMs(frames[shownIndex]);

  return (
    <div className="flex h-full w-full flex-col bg-card select-none">
      <div
        className={cn(
          "flex shrink-0 items-center justify-between border-b border-border bg-background/50 px-2.5",
          isTouch ? "h-12" : "h-8"
        )}
      >
        <span className="font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
          F{currentFrameNumber}/{frames.length}
          <span className="ml-1.5 text-muted-foreground/75">{shownDuration}ms</span>
        </span>

        <Toolbar aria-label="Preview playback controls" className="gap-0.5">
          {canAnimate && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    type="button"
                    variant="ghost"
                    size={isTouch ? "touch" : "xs"}
                    onClick={() => {
                      setIsPlaying(false);
                      setPreviewFrame((prev) => (prev - 1 + frames.length) % frames.length);
                    }}
                    aria-label="Previous preview frame"
                  />
                }
              >
                <SkipBack size={isTouch ? 15 : 12} />
              </TooltipTrigger>
              <TooltipContent side="top">Previous Frame</TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger
              render={
                <Toggle
                  pressed={isPlaying}
                  onPressedChange={setIsPlaying}
                  disabled={!canAnimate}
                  variant="tint"
                  size={isTouch ? "touch" : "icon-sm"}
                  aria-label={isPlaying ? "Pause Animation" : "Play Animation"}
                  className={cn(!isTouch && "h-6 w-6")}
                />
              }
            >
              {isPlaying ? <Pause size={isTouch ? 15 : 12} /> : <Play size={isTouch ? 15 : 12} />}
            </TooltipTrigger>
            <TooltipContent side="top">
              {!canAnimate
                ? "Add more frames to animate"
                : isPlaying
                  ? "Pause Animation"
                  : "Play Animation"}
            </TooltipContent>
          </Tooltip>

          {canAnimate && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    type="button"
                    variant="ghost"
                    size={isTouch ? "touch" : "xs"}
                    onClick={() => {
                      setIsPlaying(false);
                      setPreviewFrame((prev) => (prev + 1) % frames.length);
                    }}
                    aria-label="Next preview frame"
                  />
                }
              >
                <SkipForward size={isTouch ? 15 : 12} />
              </TooltipTrigger>
              <TooltipContent side="top">Next Frame</TooltipContent>
            </Tooltip>
          )}

          {activeTag && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Toggle
                    pressed={loopActiveTag}
                    onPressedChange={setLoopActiveTag}
                    variant="tint"
                    size={isTouch ? "touch" : "icon-sm"}
                    aria-label={`Loop tag ${activeTag.name}`}
                    className={cn(!isTouch && "h-6 w-6")}
                  />
                }
              >
                <RefreshCcw size={isTouch ? 14 : 11} />
              </TooltipTrigger>
              <TooltipContent side="top">
                {loopActiveTag
                  ? `Looping tag "${activeTag.name}" (${activeTag.direction})`
                  : "Playing all frames"}
              </TooltipContent>
            </Tooltip>
          )}

          {onClose && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    type="button"
                    variant="ghost"
                    size={isTouch ? "touch" : "xs"}
                    onClick={onClose}
                    aria-label="Close Preview"
                    className="hover:bg-destructive/15 hover:text-destructive"
                  />
                }
              >
                <X size={isTouch ? 15 : 12} />
              </TooltipTrigger>
              <TooltipContent side="top">Close Preview</TooltipContent>
            </Tooltip>
          )}
        </Toolbar>
      </div>

      <div className="flex min-h-[110px] flex-1 items-center justify-center overflow-hidden bg-canvas p-2.5">
        <canvas
          ref={canvasRef}
          width={previewCanvasW}
          height={previewCanvasH}
          className="checkerboard-alpha pixelated h-full w-full max-h-full max-w-full rounded-sm border border-border object-contain shadow-sm"
        />
      </div>

      <div
        className={cn(
          "flex shrink-0 items-center gap-2 border-t border-border bg-card px-2.5",
          isTouch ? "h-12" : "h-8"
        )}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <Toggle
                pressed={useFrameDurations}
                onPressedChange={setUseFrameDurations}
                variant="tint"
                size="xs"
                aria-label="Use per-frame timeline durations"
                className="h-5 px-1.5 text-[10px]"
              />
            }
          >
            <Clock size={10} />
            <span>{useFrameDurations ? "Timing" : "FPS"}</span>
          </TooltipTrigger>
          <TooltipContent side="top">
            {useFrameDurations
              ? "Using per-frame timeline durations (click for fixed FPS override)"
              : "Using fixed FPS override (click to use timeline durations)"}
          </TooltipContent>
        </Tooltip>

        {useFrameDurations ? (
          <span className="flex-1 truncate text-right font-mono text-[10px] text-muted-foreground tabular-nums">
            {activeTag && loopActiveTag
              ? `${activeTag.name} · ${activeTag.direction}`
              : `${frames.length} frames · timeline ms`}
          </span>
        ) : (
          <>
            <CustomSlider
              min={1}
              max={60}
              value={fps}
              onValueChange={setFps}
              aria-label="Preview framerate"
              className="flex-1"
            />
            <span className="w-7 text-right font-mono text-[11px] text-foreground tabular-nums">
              {fps}
            </span>
          </>
        )}
      </div>
    </div>
  );
};
