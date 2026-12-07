import React, { useEffect, useState } from "react";
import { Frame } from "../../types";
import {
  DURATION_PRESETS_MS,
  MAX_FRAME_DURATION_MS,
  MIN_FRAME_DURATION_MS,
  clampFrameDuration,
  getFrameDurationMs,
} from "../../utils/timelineUtils";
import { Clock } from "../Icons";
import { Button } from "../ui/button";
import { Field, FieldLabel } from "../ui/field";
import { StudioNumberInput } from "../ui/number-input";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "../ui/popover";
import { cn } from "../../lib/utils";

export interface FrameDurationPopoverProps {
  frames: Frame[];
  targetFrameIndex: number;
  selectedFrameIndices: number[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSetFrameDuration: (frameIndex: number, duration: number) => void;
  onSetFramesDuration?: (frameIndices: number[], duration: number) => void;
  compact?: boolean;
}

export const FrameDurationPopover: React.FC<FrameDurationPopoverProps> = ({
  frames,
  targetFrameIndex,
  selectedFrameIndices,
  open,
  onOpenChange,
  onSetFrameDuration,
  onSetFramesDuration,
  compact = false,
}) => {
  const safeIndex = Math.max(0, Math.min(frames.length - 1, targetFrameIndex));
  const currentDuration = getFrameDurationMs(frames[safeIndex]);
  const [draftMs, setDraftMs] = useState(currentDuration);

  useEffect(() => {
    setDraftMs(currentDuration);
  }, [currentDuration, safeIndex, open]);

  const effectiveFps = draftMs > 0 ? Math.round((1000 / draftMs) * 10) / 10 : 0;
  const hasMultiSelection = selectedFrameIndices.length > 1;

  const applyToSingle = (ms: number) => {
    const clamped = clampFrameDuration(ms);
    setDraftMs(clamped);
    onSetFrameDuration(safeIndex, clamped);
  };

  const applyToSelected = () => {
    const clamped = clampFrameDuration(draftMs);
    if (onSetFramesDuration) {
      onSetFramesDuration(selectedFrameIndices, clamped);
    } else {
      selectedFrameIndices.forEach((idx) => onSetFrameDuration(idx, clamped));
    }
    onOpenChange(false);
  };

  const applyToAll = () => {
    const clamped = clampFrameDuration(draftMs);
    const allIndices = frames.map((_, i) => i);
    if (onSetFramesDuration) {
      onSetFramesDuration(allIndices, clamped);
    } else {
      allIndices.forEach((idx) => onSetFrameDuration(idx, clamped));
    }
    onOpenChange(false);
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={`Edit frame ${safeIndex + 1} duration (${currentDuration}ms)`}
            className={cn(
              "font-mono tabular-nums text-muted-foreground hover:text-foreground",
              compact ? "h-6 px-1.5 text-[10px]" : "h-6 px-2 text-[11px]"
            )}
          />
        }
      >
        <Clock size={11} className="shrink-0 text-primary" />
        <span>{currentDuration}ms</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-72 p-3">
        <div className="mb-2.5 flex items-start justify-between gap-2">
          <div>
            <PopoverTitle>
              Frame {safeIndex + 1} Duration
            </PopoverTitle>
            <PopoverDescription>
              {effectiveFps} fps equivalent
              {hasMultiSelection ? ` · ${selectedFrameIndices.length} selected` : ""}
            </PopoverDescription>
          </div>
        </div>

        <Field className="mb-3">
          <FieldLabel htmlFor="timeline-frame-duration-input">
            Duration (milliseconds)
          </FieldLabel>
          <StudioNumberInput
            value={draftMs}
            min={MIN_FRAME_DURATION_MS}
            max={MAX_FRAME_DURATION_MS}
            step={10}
            largeStep={50}
            suffix="ms"
            showSteppers
            aria-label="Frame duration in milliseconds"
            onValueChange={applyToSingle}
          />
        </Field>

        <div className="mb-3">
          <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            Quick Presets
          </div>
          <div className="grid grid-cols-4 gap-1">
            {DURATION_PRESETS_MS.map((preset) => {
              const isCurrent = draftMs === preset;
              return (
                <Button
                  key={preset}
                  type="button"
                  size="xs"
                  variant={isCurrent ? "primary" : "secondary"}
                  onClick={() => applyToSingle(preset)}
                  className="font-mono text-[10px] tabular-nums"
                >
                  {preset}ms
                </Button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border pt-2.5">
          {hasMultiSelection && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={applyToSelected}
            >
              Apply to {selectedFrameIndices.length} Selected
            </Button>
          )}
          {frames.length > 1 && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={applyToAll}
            >
              Apply to All ({frames.length})
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};
