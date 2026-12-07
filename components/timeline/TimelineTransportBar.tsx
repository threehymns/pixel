import React from "react";
import { Frame, FrameTag } from "../../types";
import {
  PLAYBACK_SPEED_OPTIONS,
  formatDurationCompact,
  getTotalDurationMs,
} from "../../utils/timelineUtils";
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Layers,
  Pause,
  Play,
  Plus,
  RefreshCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Tag,
  Trash2,
} from "../Icons";
import { Button, IconButton } from "../ui/button";
import { StudioSelect } from "../ui/select";
import { Toggle } from "../ui/toggle";
import {
  Toolbar,
  ToolbarGroup,
  ToolbarSeparator,
} from "../ui/toolbar";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { FrameDurationPopover } from "./FrameDurationPopover";
import { cn } from "../../lib/utils";

export interface TimelineTransportBarProps {
  frames: Frame[];
  activeFrameIndex: number;
  selectedFrameIndices: number[];
  activeTag: FrameTag | null;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onGoFirst: () => void;
  onGoPrev: () => void;
  onGoNext: () => void;
  onGoLast: () => void;
  playbackSpeed: number;
  onPlaybackSpeedChange: (speed: number) => void;
  loopActiveTag: boolean;
  onLoopActiveTagChange: (loop: boolean) => void;
  onionSkin?: boolean;
  onToggleOnionSkin?: () => void;
  durationPopoverOpen: boolean;
  durationTargetFrame: number;
  onDurationPopoverOpenChange: (open: boolean) => void;
  onSetFrameDuration: (frameIndex: number, duration: number) => void;
  onSetFramesDuration?: (frameIndices: number[], duration: number) => void;
  onAddFrame: () => void;
  onDuplicateFrame: () => void;
  onDeleteFrames: () => void;
  onReverseFrames?: () => void;
  onTweenFrames?: () => void;
  onCreateTag: (e?: React.MouseEvent<HTMLElement>) => void;
  tagButtonRef: React.RefObject<HTMLButtonElement | null>;
  isTouch: boolean;
}

export const TimelineTransportBar: React.FC<TimelineTransportBarProps> = ({
  frames,
  activeFrameIndex,
  selectedFrameIndices,
  activeTag,
  isPlaying,
  onTogglePlay,
  onGoFirst,
  onGoPrev,
  onGoNext,
  onGoLast,
  playbackSpeed,
  onPlaybackSpeedChange,
  loopActiveTag,
  onLoopActiveTagChange,
  onionSkin,
  onToggleOnionSkin,
  durationPopoverOpen,
  durationTargetFrame,
  onDurationPopoverOpenChange,
  onSetFrameDuration,
  onSetFramesDuration,
  onAddFrame,
  onDuplicateFrame,
  onDeleteFrames,
  onReverseFrames,
  onTweenFrames,
  onCreateTag,
  tagButtonRef,
  isTouch,
}) => {
  const canAnimate = frames.length > 1;
  const canDeleteSelected =
    frames.length > 1 && selectedFrameIndices.length < frames.length;
  const canTween = selectedFrameIndices.length >= 3;
  const totalDurationMs = getTotalDurationMs(frames);
  const iconSize = isTouch ? 15 : 13;
  const btnSize = isTouch ? "touch" : "xs";

  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-border bg-card px-2 no-scrollbar",
        isTouch ? "h-12" : "h-9"
      )}
    >
      <Toolbar aria-label="Animation playback controls" className="shrink-0 gap-1">
        <ToolbarGroup aria-label="Frame transport">
          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size={btnSize}
                  disabled={!canAnimate || activeFrameIndex === 0}
                  onClick={onGoFirst}
                  aria-label="First frame"
                />
              }
            >
              <SkipBack size={iconSize} />
            </TooltipTrigger>
            <TooltipContent side="top">First Frame (Home)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size={btnSize}
                  disabled={!canAnimate}
                  onClick={onGoPrev}
                  aria-label="Previous frame"
                />
              }
            >
              <ChevronLeft size={iconSize} />
            </TooltipTrigger>
            <TooltipContent side="top">Previous Frame (,)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Toggle
                  pressed={isPlaying}
                  onPressedChange={onTogglePlay}
                  disabled={!canAnimate}
                  variant="solid"
                  size={isTouch ? "touch" : "xs"}
                  aria-label={isPlaying ? "Pause animation" : "Play animation"}
                  className={cn(!isTouch && "h-6 w-7 px-0")}
                />
              }
            >
              {isPlaying ? <Pause size={iconSize} /> : <Play size={iconSize} />}
            </TooltipTrigger>
            <TooltipContent side="top">
              {!canAnimate
                ? "Add another frame to play"
                : isPlaying
                  ? "Pause Playback (Enter)"
                  : "Play Animation (Enter)"}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size={btnSize}
                  disabled={!canAnimate}
                  onClick={onGoNext}
                  aria-label="Next frame"
                />
              }
            >
              <ChevronRight size={iconSize} />
            </TooltipTrigger>
            <TooltipContent side="top">Next Frame (.)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size={btnSize}
                  disabled={!canAnimate || activeFrameIndex === frames.length - 1}
                  onClick={onGoLast}
                  aria-label="Last frame"
                />
              }
            >
              <SkipForward size={iconSize} />
            </TooltipTrigger>
            <TooltipContent side="top">Last Frame (End)</TooltipContent>
          </Tooltip>
        </ToolbarGroup>

        <ToolbarSeparator />

        <StudioSelect
          value={String(playbackSpeed)}
          options={PLAYBACK_SPEED_OPTIONS}
          onValueChange={(v) => onPlaybackSpeedChange(Number(v) || 1)}
          aria-label="Playback speed"
          className={cn(
            "w-[62px] px-1.5 font-mono text-[11px] tabular-nums",
            isTouch ? "h-9" : "h-6"
          )}
        />

        <Tooltip>
          <TooltipTrigger
            render={
              <Toggle
                pressed={loopActiveTag}
                onPressedChange={onLoopActiveTagChange}
                variant="tint"
                size={isTouch ? "touch" : "xs"}
                aria-label="Loop active tag"
                className={cn(!isTouch && "h-6 px-1.5 text-[11px]")}
              />
            }
          >
            <RefreshCcw size={11} className="shrink-0" />
            {activeTag ? (
              <span className="flex max-w-[84px] items-center gap-1 truncate">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: activeTag.color }}
                />
                <span className="truncate">{activeTag.name}</span>
              </span>
            ) : (
              <span className="hidden md:inline">Tag Loop</span>
            )}
          </TooltipTrigger>
          <TooltipContent side="top">
            {activeTag
              ? `Loop tag "${activeTag.name}" (${activeTag.direction})`
              : "Loop active tag when playhead is inside one"}
          </TooltipContent>
        </Tooltip>

        {onToggleOnionSkin && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Toggle
                  pressed={Boolean(onionSkin)}
                  onPressedChange={() => onToggleOnionSkin()}
                  variant="tint"
                  size={isTouch ? "touch" : "xs"}
                  aria-label="Toggle onion skin"
                  className={cn(!isTouch && "h-6 px-1.5 text-[11px]")}
                />
              }
            >
              <Layers size={11} className="shrink-0" />
              <span className="hidden lg:inline">Onion</span>
            </TooltipTrigger>
            <TooltipContent side="top">Toggle Onion Skinning</TooltipContent>
          </Tooltip>
        )}

        <ToolbarSeparator />

        <div className="flex items-center gap-1 rounded-sm bg-background/60 px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-muted-foreground">
          <span className="text-foreground font-semibold">
            {activeFrameIndex + 1}
          </span>
          <span>/{frames.length}</span>
          <span className="mx-0.5 text-border">·</span>
          <FrameDurationPopover
            frames={frames}
            targetFrameIndex={durationTargetFrame}
            selectedFrameIndices={selectedFrameIndices}
            open={durationPopoverOpen}
            onOpenChange={onDurationPopoverOpenChange}
            onSetFrameDuration={onSetFrameDuration}
            onSetFramesDuration={onSetFramesDuration}
            compact={!isTouch}
          />
          <span className="hidden text-muted-foreground/80 sm:inline">
            ({formatDurationCompact(totalDurationMs)})
          </span>
        </div>
      </Toolbar>

      <Toolbar aria-label="Frame editing actions" className="shrink-0 gap-0.5">
        <Tooltip>
          <TooltipTrigger
            render={
              <IconButton
                type="button"
                variant="ghost"
                size={btnSize}
                onClick={onAddFrame}
                aria-label="New empty frame"
              />
            }
          >
            <Plus size={iconSize} />
          </TooltipTrigger>
          <TooltipContent side="top">New Empty Frame (Alt+N)</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <IconButton
                type="button"
                variant="ghost"
                size={btnSize}
                onClick={onDuplicateFrame}
                aria-label={
                  selectedFrameIndices.length > 1
                    ? `Duplicate ${selectedFrameIndices.length} selected frames`
                    : "Duplicate active frame"
                }
              />
            }
          >
            <Copy size={iconSize} />
          </TooltipTrigger>
          <TooltipContent side="top">
            {selectedFrameIndices.length > 1
              ? `Duplicate ${selectedFrameIndices.length} Frames (Alt+D)`
              : "Duplicate Frame (Alt+D)"}
          </TooltipContent>
        </Tooltip>

        {onReverseFrames && (
          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size={btnSize}
                  disabled={!canAnimate}
                  onClick={onReverseFrames}
                  aria-label={
                    selectedFrameIndices.length > 1
                      ? `Reverse ${selectedFrameIndices.length} selected frames`
                      : "Reverse all frames"
                  }
                />
              }
            >
              <ArrowLeftRight size={iconSize} />
            </TooltipTrigger>
            <TooltipContent side="top">
              {selectedFrameIndices.length > 1
                ? `Reverse ${selectedFrameIndices.length} Selected Frames`
                : "Reverse All Frames"}
            </TooltipContent>
          </Tooltip>
        )}

        {onTweenFrames && (
          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size={btnSize}
                  disabled={!canTween}
                  onClick={onTweenFrames}
                  aria-label="Interpolate selected frames"
                />
              }
            >
              <Sparkles size={iconSize} />
            </TooltipTrigger>
            <TooltipContent side="top">
              {canTween
                ? `Interpolate ${selectedFrameIndices.length} Frames (Alt+I)`
                : "Select 3+ frames to interpolate"}
            </TooltipContent>
          </Tooltip>
        )}

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                ref={tagButtonRef}
                type="button"
                variant="ghost"
                size={btnSize}
                aria-label="Create animation tag"
                onClick={onCreateTag}
                className="px-1.5"
              />
            }
          >
            <Tag size={12} className="text-primary" />
            <span className="hidden sm:inline">Tag</span>
          </TooltipTrigger>
          <TooltipContent side="top">Create Animation Tag (Alt+M)</TooltipContent>
        </Tooltip>

        <ToolbarSeparator />

        <Tooltip>
          <TooltipTrigger
            render={
              <IconButton
                type="button"
                variant="ghost"
                size={btnSize}
                disabled={!canDeleteSelected}
                data-agent-confirm=""
                onClick={onDeleteFrames}
                aria-label={
                  selectedFrameIndices.length > 1
                    ? `Delete ${selectedFrameIndices.length} selected frames`
                    : "Delete active frame"
                }
                className="hover:bg-destructive/15 hover:text-destructive"
              />
            }
          >
            <Trash2 size={iconSize} />
          </TooltipTrigger>
          <TooltipContent side="top">
            {!canDeleteSelected
              ? "Cannot delete all frames"
              : selectedFrameIndices.length > 1
                ? `Delete ${selectedFrameIndices.length} Selected Frames`
                : "Delete Frame"}
          </TooltipContent>
        </Tooltip>
      </Toolbar>
    </div>
  );
};
