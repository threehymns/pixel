import React, { useEffect, useRef, useState } from "react";
import { ArrowLeftRight, ChevronDown } from "../Icons";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import {
  NumberInput,
  NumberInputControl,
  NumberInputGroup,
  NumberInputScrubArea,
  NumberInputScrubAreaCursor,
} from "../ui/number-input";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { CustomSlider } from "../ui/slider";
import { ToolbarButton, ToolbarInput } from "../ui/toolbar";

export interface ToolScrubNumberProps {
  label: string;
  shortLabel?: string;
  ariaLabel: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  largeStep?: number;
  unit?: string;
  presets?: readonly number[];
  shortcutHint?: string;
  disabled?: boolean;
  brushPreviewShape?: "square" | "circle";
  onChange: (value: number) => void;
  className?: string;
  widthClassName?: string;
}

function clampValue(val: number, min: number, max: number, step: number): number {
  const clamped = Math.max(min, Math.min(max, val));
  if (step >= 1) return Math.round(clamped / step) * step;
  const inv = Math.round(1 / step);
  return Math.round(clamped * inv) / inv;
}

export const ToolScrubNumber: React.FC<ToolScrubNumberProps> = ({
  label,
  shortLabel,
  ariaLabel,
  value,
  min,
  max,
  step = 1,
  largeStep,
  unit = "",
  presets,
  shortcutHint,
  disabled = false,
  brushPreviewShape,
  onChange,
  className,
  widthClassName = "w-[116px]",
}) => {
  const safeValue = clampValue(value, min, max, step);
  const [draft, setDraft] = useState<number | null>(safeValue);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);

  const preScrubValueRef = useRef<number>(safeValue);
  const cancelledScrubRef = useRef(false);

  useEffect(() => {
    if (!isScrubbing) {
      setDraft(safeValue);
    }
  }, [safeValue, isScrubbing]);

  // Capture Escape during pointer scrub so users can revert to the pre-scrub value.
  useEffect(() => {
    if (!isScrubbing) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      cancelledScrubRef.current = true;
      const revertVal = preScrubValueRef.current;
      setDraft(revertVal);
      setIsScrubbing(false);
      onChange(revertVal);
    };
    const handlePointerUp = () => {
      setIsScrubbing(false);
    };
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("pointerup", handlePointerUp, true);
    window.addEventListener("pointercancel", handlePointerUp, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("pointerup", handlePointerUp, true);
      window.removeEventListener("pointercancel", handlePointerUp, true);
    };
  }, [isScrubbing, onChange]);

  const displayVal = draft ?? safeValue;
  const ratio = max > min ? Math.max(0, Math.min(1, (displayVal - min) / (max - min))) : 0;
  const effectiveLargeStep = largeStep ?? Math.max(step * 5, Math.round((max - min) / 10));
  const previewPx = brushPreviewShape
    ? Math.max(3, Math.min(12, Math.round(3 + ratio * 9)))
    : 0;

  return (
    <div className={cn("relative flex shrink-0 items-center", widthClassName, className)}>
      <NumberInput
        value={draft}
        min={min}
        max={max}
        step={step}
        largeStep={effectiveLargeStep}
        smallStep={step}
        disabled={disabled}
        wheel
        onValueChange={(next) => {
          if (cancelledScrubRef.current) return;
          setDraft(next);
          if (next === null || Number.isNaN(next)) return;
          onChange(clampValue(next, min, max, step));
        }}
        onValueCommit={(next) => {
          if (cancelledScrubRef.current) {
            cancelledScrubRef.current = false;
            return;
          }
          if (next === null || Number.isNaN(next)) {
            setDraft(safeValue);
            return;
          }
          const clamped = clampValue(next, min, max, step);
          setDraft(clamped);
          onChange(clamped);
        }}
        className="w-full min-w-0"
      >
        <NumberInputGroup
          className={cn(
            "relative h-7 bg-background/85",
            isScrubbing && "border-primary ring-1 ring-primary/40"
          )}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 bg-primary/14 transition-[width] duration-75"
            style={{ width: `${Math.round(ratio * 100)}%` }}
          />

          <NumberInputScrubArea
            pixelsPerStep={max - min <= 32 ? 6 : 2}
            onPointerDown={() => {
              if (disabled) return;
              cancelledScrubRef.current = false;
              preScrubValueRef.current = safeValue;
              setIsScrubbing(true);
            }}
            title={`Drag horizontally to scrub ${label.toLowerCase()} (Shift: faster · Esc: cancel)`}
            className="relative z-10 flex shrink-0 items-center gap-1 pl-2 pr-1 text-[10px] font-medium text-muted-foreground select-none cursor-ew-resize hover:text-foreground"
          >
            {brushPreviewShape && (
              <span
                aria-hidden="true"
                className="flex h-3.5 w-3.5 shrink-0 items-center justify-center"
              >
                <span
                  className={cn(
                    "bg-foreground/85",
                    brushPreviewShape === "circle" ? "rounded-full" : "rounded-[1px]"
                  )}
                  style={{ width: `${previewPx}px`, height: `${previewPx}px` }}
                />
              </span>
            )}
            <span>{shortLabel ?? label}</span>
            <NumberInputScrubAreaCursor className="pointer-events-none fixed z-[100] -ml-2 -mt-2 flex h-4 w-4 items-center justify-center rounded-full bg-popover text-foreground shadow-md ring-1 ring-border">
              <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
            </NumberInputScrubAreaCursor>
          </NumberInputScrubArea>

          <ToolbarInput
            render={
              <NumberInputControl
                aria-label={ariaLabel}
                className="relative z-10 px-1 text-right font-mono text-[11px] tabular-nums"
              />
            }
          />

          {unit && (
            <span
              aria-hidden="true"
              className="relative z-10 flex shrink-0 items-center pr-1 font-mono text-[10px] text-muted-foreground select-none"
            >
              {unit}
            </span>
          )}

          <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
            <ToolbarButton
              render={<PopoverTrigger />}
              disabled={disabled}
              aria-label={`Open ${label.toLowerCase()} slider`}
              title={`${label} slider & presets`}
              className="relative z-10 h-full w-5 rounded-none border-l border-border/60 p-0 text-muted-foreground hover:text-foreground"
            >
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            </ToolbarButton>
            <PopoverContent
              side="bottom"
              align="end"
              sideOffset={6}
              className="w-60 space-y-2.5 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-foreground">{label}</span>
                <span className="font-mono text-[11px] font-semibold tabular-nums text-primary">
                  {displayVal}
                  {unit}
                </span>
              </div>

              <CustomSlider
                value={displayVal}
                min={min}
                max={max}
                step={step}
                disabled={disabled}
                aria-label={`${label} slider`}
                onValueChange={(v) => {
                  const clamped = clampValue(v, min, max, step);
                  setDraft(clamped);
                  onChange(clamped);
                }}
              />

              {presets && presets.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {presets.map((preset) => {
                    const isActive = displayVal === preset;
                    return (
                      <Button
                        key={preset}
                        variant={isActive ? "primary" : "secondary"}
                        size="xs"
                        aria-label={`Set ${label.toLowerCase()} to ${preset}${unit}`}
                        onClick={() => {
                          setDraft(preset);
                          onChange(preset);
                        }}
                        className="h-6 min-w-8 flex-1 px-1.5 font-mono text-[10px] tabular-nums"
                      >
                        {preset}
                        {unit}
                      </Button>
                    );
                  })}
                </div>
              )}

              {shortcutHint && (
                <div className="flex items-center justify-between border-t border-border pt-1.5 text-[10px] text-muted-foreground">
                  <span>Shortcut</span>
                  <kbd className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                    {shortcutHint}
                  </kbd>
                </div>
              )}
            </PopoverContent>
          </Popover>
        </NumberInputGroup>
      </NumberInput>
    </div>
  );
};
