import React from "react";
import { FrameTag } from "../../types";
import {
  Clock,
  ContrastIcon,
  FlipHorizontal,
  Grid,
  Maximize,
  Minus,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  X,
} from "./previewIcons";
import { Button, IconButton } from "../ui/button";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { StudioSelect, type StudioSelectOption } from "../ui/select";
import { CustomSlider } from "../ui/slider";
import { Toggle } from "../ui/toggle";
import { Toolbar, ToolbarSeparator } from "../ui/toolbar";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { PreviewSettingsPopover, type PreviewSettingsPopoverProps } from "./PreviewSettingsPopover";
import {
  MAIN_ZOOM_PRESETS,
  PREVIEW_SPEED_OPTIONS,
  mainZoomToSlider,
  sliderToMainZoom,
  type PreviewSpeedMultiplier,
  type PreviewTagFilter,
} from "./previewUtils";
import { cn } from "../../lib/utils";

export interface PreviewHeaderBarProps {
  currentFrameNumber: number;
  frameCount: number;
  shownDurationMs: number;
  isDetachedFrame: boolean;
  onJumpToPreviewFrame?: () => void;
  onResyncToActiveFrame: () => void;
  tags?: FrameTag[];
  tagFilter: PreviewTagFilter;
  onChangeTagFilter: (next: PreviewTagFilter) => void;
  rangeLabel: string;
  flipX: boolean;
  onToggleFlipX: (checked: boolean) => void;
  grayscale: boolean;
  onToggleGrayscale: (checked: boolean) => void;
  tiledPreview: boolean;
  onToggleTiledPreview: (checked: boolean) => void;
  settingsProps: Omit<PreviewSettingsPopoverProps, "isTouch">;
  onClose?: () => void;
  isTouch?: boolean;
}

export const PreviewHeaderBar: React.FC<PreviewHeaderBarProps> = ({
  currentFrameNumber,
  frameCount,
  shownDurationMs,
  isDetachedFrame,
  onJumpToPreviewFrame,
  onResyncToActiveFrame,
  tags,
  tagFilter,
  onChangeTagFilter,
  rangeLabel,
  flipX,
  onToggleFlipX,
  grayscale,
  onToggleGrayscale,
  tiledPreview,
  onToggleTiledPreview,
  settingsProps,
  onClose,
  isTouch = false,
}) => {
  const tagOptions = React.useMemo<StudioSelectOption<PreviewTagFilter>[]>(() => {
    const opts: StudioSelectOption<PreviewTagFilter>[] = [
      { value: "follow", label: "Active Tag" },
      { value: "all", label: "All Frames" },
    ];
    if (tags && tags.length > 0) {
      for (const tag of tags) {
        opts.push({
          value: tag.id,
          label: `${tag.name} (${tag.from + 1}-${tag.to + 1})`,
        });
      }
    }
    return opts;
  }, [tags]);

  return (
    <div className="flex shrink-0 flex-col border-b border-border bg-background/50">
      <div
        className={cn(
          "flex items-center justify-between gap-1.5 px-2",
          isTouch ? "h-12" : "h-8"
        )}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
            F{currentFrameNumber}/{frameCount}
            <span className="ml-1 text-muted-foreground/75">{shownDurationMs}ms</span>
          </span>

          {isDetachedFrame && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={(e) => {
                      if (e.shiftKey || !onJumpToPreviewFrame) {
                        onResyncToActiveFrame();
                      } else {
                        onJumpToPreviewFrame();
                      }
                    }}
                    aria-label={`Jump canvas to frame ${currentFrameNumber}`}
                    className="h-5 px-1.5 text-[10px] text-primary"
                  />
                }
              >
                Go F{currentFrameNumber}
              </TooltipTrigger>
              <TooltipContent side="bottom">
                Jump canvas to F{currentFrameNumber} (Shift+Click to resync preview)
              </TooltipContent>
            </Tooltip>
          )}
        </div>

        <Toolbar aria-label="Preview proofing controls" className="shrink-0 gap-0.5">
          <Tooltip>
            <TooltipTrigger
              render={
                <Toggle
                  pressed={flipX}
                  onPressedChange={onToggleFlipX}
                  variant="tint"
                  size={isTouch ? "touch" : "icon-sm"}
                  aria-label="Mirror preview horizontally"
                  className={cn(!isTouch && "h-6 w-6")}
                />
              }
            >
              <FlipHorizontal size={isTouch ? 14 : 12} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="top">Flip Horizontal (Mirror Check)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Toggle
                  pressed={grayscale}
                  onPressedChange={onToggleGrayscale}
                  variant="tint"
                  size={isTouch ? "touch" : "icon-sm"}
                  aria-label="Grayscale value check"
                  className={cn(!isTouch && "h-6 w-6")}
                />
              }
            >
              <ContrastIcon size={isTouch ? 14 : 12} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="top">Grayscale Value Check</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Toggle
                  pressed={tiledPreview}
                  onPressedChange={onToggleTiledPreview}
                  variant="tint"
                  size={isTouch ? "touch" : "icon-sm"}
                  aria-label="Seamless 3x3 tiled preview"
                  className={cn(!isTouch && "h-6 w-6")}
                />
              }
            >
              <Grid size={isTouch ? 14 : 12} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="top">3×3 Seamless Tiled Preview</TooltipContent>
          </Tooltip>

          <PreviewSettingsPopover {...settingsProps} isTouch={isTouch} />

          {onClose && (
            <>
              <ToolbarSeparator className="mx-0.5 h-3.5" />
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
                  <X size={isTouch ? 15 : 12} aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent side="top">Close Preview</TooltipContent>
              </Tooltip>
            </>
          )}
        </Toolbar>
      </div>

      {tags && tags.length > 0 && (
        <div className="flex h-7 items-center justify-between gap-2 border-t border-border/60 px-2">
          <StudioSelect<PreviewTagFilter>
            aria-label="Preview animation tag range"
            value={tagFilter}
            options={tagOptions}
            onValueChange={onChangeTagFilter}
            className="h-5 w-auto max-w-[140px] border-border/70 px-1.5 text-[10px]"
          />
          <span className="truncate font-mono text-[10px] text-muted-foreground tabular-nums">
            {rangeLabel}
          </span>
        </div>
      )}
    </div>
  );
};

export interface PreviewFooterBarProps {
  frameCount: number;
  shownFrameIndex: number;
  isPlaying: boolean;
  canAnimate: boolean;
  onTogglePlay: (playing: boolean) => void;
  onStepFrame: (delta: -1 | 1) => void;
  onScrubFrame: (frameIndex: number) => void;
  useFrameDurations: boolean;
  onToggleUseFrameDurations: (checked: boolean) => void;
  speedMultiplier: PreviewSpeedMultiplier;
  onChangeSpeedMultiplier: (speed: PreviewSpeedMultiplier) => void;
  fps: number;
  onChangeFps: (fps: number) => void;
  rangeLabel: string;
  mainZoom?: number;
  onChangeMainZoom?: (zoom: number, commit: boolean) => void;
  onFitMainCanvas?: () => void;
  isTouch?: boolean;
}

export const PreviewFooterBar: React.FC<PreviewFooterBarProps> = ({
  frameCount,
  shownFrameIndex,
  isPlaying,
  canAnimate,
  onTogglePlay,
  onStepFrame,
  onScrubFrame,
  useFrameDurations,
  onToggleUseFrameDurations,
  speedMultiplier,
  onChangeSpeedMultiplier,
  fps,
  onChangeFps,
  rangeLabel,
  mainZoom,
  onChangeMainZoom,
  onFitMainCanvas,
  isTouch = false,
}) => {
  const showZoomRow = mainZoom !== undefined && onChangeMainZoom !== undefined;
  const zoomPercent = mainZoom !== undefined ? Math.round(mainZoom * 100) : 100;
  const zoomSliderValue = mainZoom !== undefined ? mainZoomToSlider(mainZoom) : 50;

  return (
    <div className="flex shrink-0 flex-col border-t border-border bg-card">
      {frameCount > 1 && (
        <>
          <div className="flex items-center gap-1.5 border-b border-border/60 px-2 py-1">
            <Toolbar aria-label="Preview playback controls" className="shrink-0 gap-0.5">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <IconButton
                      type="button"
                      variant="ghost"
                      size={isTouch ? "touch" : "xs"}
                      onClick={() => onStepFrame(-1)}
                      aria-label="Previous preview frame"
                    />
                  }
                >
                  <SkipBack size={isTouch ? 14 : 11} aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent side="top">Previous Frame</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Toggle
                      pressed={isPlaying}
                      onPressedChange={onTogglePlay}
                      disabled={!canAnimate}
                      variant="tint"
                      size={isTouch ? "touch" : "icon-sm"}
                      aria-label={isPlaying ? "Pause animation preview" : "Play animation preview"}
                      className={cn(!isTouch && "h-6 w-6")}
                    />
                  }
                >
                  {isPlaying ? (
                    <Pause size={isTouch ? 14 : 11} aria-hidden="true" />
                  ) : (
                    <Play size={isTouch ? 14 : 11} aria-hidden="true" />
                  )}
                </TooltipTrigger>
                <TooltipContent side="top">
                  {isPlaying ? "Pause Preview" : "Play Preview"}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <IconButton
                      type="button"
                      variant="ghost"
                      size={isTouch ? "touch" : "xs"}
                      onClick={() => onStepFrame(1)}
                      aria-label="Next preview frame"
                    />
                  }
                >
                  <SkipForward size={isTouch ? 14 : 11} aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent side="top">Next Frame</TooltipContent>
              </Tooltip>
            </Toolbar>

            <CustomSlider
              min={0}
              max={Math.max(0, frameCount - 1)}
              step={1}
              value={Math.min(Math.max(0, shownFrameIndex), frameCount - 1)}
              onValueChange={onScrubFrame}
              aria-label="Preview frame scrubber"
              className="min-w-[44px] flex-1"
            />

            <Tooltip>
              <TooltipTrigger
                render={
                  <Toggle
                    pressed={useFrameDurations}
                    onPressedChange={onToggleUseFrameDurations}
                    variant="tint"
                    size="xs"
                    aria-label="Use per-frame timeline durations"
                    className="h-5 shrink-0 px-1.5 text-[10px]"
                  />
                }
              >
                <Clock size={10} aria-hidden="true" />
                <span>{useFrameDurations ? "ms" : "FPS"}</span>
              </TooltipTrigger>
              <TooltipContent side="top">
                {useFrameDurations
                  ? "Using per-frame timeline ms (click for fixed FPS)"
                  : "Using fixed FPS override (click for timeline ms)"}
              </TooltipContent>
            </Tooltip>

            {useFrameDurations && (
              <Menu>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <MenuTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            aria-label="Preview playback speed"
                            className="h-5 shrink-0 px-1.5 font-mono text-[10px] tabular-nums text-foreground"
                          />
                        }
                      />
                    }
                  >
                    {speedMultiplier}×
                  </TooltipTrigger>
                  <TooltipContent side="top">Playback Speed ({rangeLabel})</TooltipContent>
                </Tooltip>
                <MenuContent align="end" side="top" className="min-w-[8rem]">
                  <MenuRadioGroup
                    value={String(speedMultiplier)}
                    onValueChange={(next) => {
                      const parsed = Number(next) as PreviewSpeedMultiplier;
                      if (PREVIEW_SPEED_OPTIONS.includes(parsed)) {
                        onChangeSpeedMultiplier(parsed);
                      }
                    }}
                  >
                    {PREVIEW_SPEED_OPTIONS.map((spd) => (
                      <MenuRadioItem key={spd} value={String(spd)}>
                        {spd}× speed
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuContent>
              </Menu>
            )}
          </div>

          {!useFrameDurations && (
            <div className="flex h-7 items-center gap-2 border-b border-border/60 px-2.5">
              <span className="shrink-0 font-mono text-[10px] text-muted-foreground">FPS</span>
              <CustomSlider
                min={1}
                max={60}
                step={1}
                value={fps}
                onValueChange={onChangeFps}
                aria-label="Preview framerate"
                className="flex-1"
              />
              <span className="w-6 shrink-0 text-right font-mono text-[10px] text-foreground tabular-nums">
                {fps}
              </span>
            </div>
          )}
        </>
      )}

      {showZoomRow && (
        <div
          className={cn(
            "flex items-center gap-1.5 px-2",
            isTouch ? "h-11" : "h-7"
          )}
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size={isTouch ? "touch" : "xs"}
                  aria-label="Zoom out main canvas"
                  onClick={() => onChangeMainZoom(Math.max(0.25, mainZoom / 1.5), true)}
                  className={cn(!isTouch && "h-5 w-5")}
                />
              }
            >
              <Minus size={11} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="top">Zoom Out Canvas</TooltipContent>
          </Tooltip>

          <CustomSlider
            min={0}
            max={100}
            step={1}
            value={zoomSliderValue}
            onValueChange={(val) => onChangeMainZoom(sliderToMainZoom(val), false)}
            onValueCommit={(val) => onChangeMainZoom(sliderToMainZoom(val), true)}
            aria-label="Main canvas zoom"
            className="flex-1"
          />

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size={isTouch ? "touch" : "xs"}
                  aria-label="Zoom in main canvas"
                  onClick={() => onChangeMainZoom(Math.min(64, mainZoom * 1.5), true)}
                  className={cn(!isTouch && "h-5 w-5")}
                />
              }
            >
              <Plus size={11} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="top">Zoom In Canvas</TooltipContent>
          </Tooltip>

          <Menu>
            <MenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  aria-label="Main canvas zoom presets"
                  className="h-5 min-w-[46px] shrink-0 px-1 font-mono text-[10px] text-foreground tabular-nums"
                />
              }
            >
              {zoomPercent}%
            </MenuTrigger>
            <MenuContent align="end" side="top" className="min-w-[9rem]">
              <MenuRadioGroup
                value={String(mainZoom)}
                onValueChange={(next) => {
                  const parsed = Number(next);
                  if (Number.isFinite(parsed) && parsed > 0) {
                    onChangeMainZoom(parsed, true);
                  }
                }}
              >
                {MAIN_ZOOM_PRESETS.map((preset) => (
                  <MenuRadioItem key={preset} value={String(preset)}>
                    {Math.round(preset * 100)}%
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
              {onFitMainCanvas && (
                <>
                  <MenuSeparator />
                  <MenuItem value="fit-canvas" onSelect={onFitMainCanvas}>
                    <Maximize size={12} aria-hidden="true" />
                    <span>Fit to Screen</span>
                  </MenuItem>
                </>
              )}
            </MenuContent>
          </Menu>
        </div>
      )}
    </div>
  );
};
