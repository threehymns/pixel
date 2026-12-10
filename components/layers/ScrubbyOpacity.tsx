import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, ChevronDown } from '../Icons';
import { cn } from '../../lib/utils';
import { Button, IconButton } from '../ui/button';
import {
  NumberInput,
  NumberInputControl,
  NumberInputGroup,
  NumberInputScrubArea,
  NumberInputScrubAreaCursor,
} from '../ui/number-input';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { CustomSlider } from '../ui/slider';

export interface ScrubbyOpacityProps {
  value: number;
  mixed?: boolean;
  disabled?: boolean;
  compact?: boolean;
  ariaLabel?: string;
  onLiveChange: (val: number) => void;
  onCommit: (val: number) => void;
  onCancel?: () => void;
  className?: string;
}

const PRESETS = [0, 25, 50, 75, 100] as const;

const clampOpacity = (v: number): number => Math.max(0, Math.min(100, Math.round(v)));

export const ScrubbyOpacity: React.FC<ScrubbyOpacityProps> = ({
  value,
  mixed = false,
  disabled = false,
  compact = false,
  ariaLabel = 'Layer opacity',
  onLiveChange,
  onCommit,
  onCancel,
  className,
}) => {
  const [draft, setDraft] = useState<number | null>(mixed ? null : clampOpacity(value));
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);

  const preScrubValueRef = useRef<number>(clampOpacity(value));
  const cancelledScrubRef = useRef(false);
  const wheelTimerRef = useRef<number | null>(null);
  const wheelPendingRef = useRef<number | null>(null);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    if (!isScrubbing && wheelPendingRef.current === null) {
      setDraft(mixed ? null : clampOpacity(value));
    }
  }, [value, mixed, isScrubbing]);

  useEffect(() => {
    return () => {
      if (wheelTimerRef.current !== null) {
        window.clearTimeout(wheelTimerRef.current);
        wheelTimerRef.current = null;
      }
      if (wheelPendingRef.current !== null) {
        const pending = wheelPendingRef.current;
        wheelPendingRef.current = null;
        onCommitRef.current(pending);
      }
    };
  }, []);

  // Allow Escape mid-scrub to restore the pre-scrub opacity without committing an undo step.
  useEffect(() => {
    if (!isScrubbing) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      cancelledScrubRef.current = true;
      const revertVal = preScrubValueRef.current;
      setDraft(mixed ? null : revertVal);
      setIsScrubbing(false);
      onLiveChange(revertVal);
      onCancel?.();
    };
    const handlePointerUp = () => {
      setIsScrubbing(false);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('pointerup', handlePointerUp, true);
    window.addEventListener('pointercancel', handlePointerUp, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('pointerup', handlePointerUp, true);
      window.removeEventListener('pointercancel', handlePointerUp, true);
    };
  }, [isScrubbing, mixed, onCancel, onLiveChange]);

  const clearPendingWheel = () => {
    if (wheelTimerRef.current !== null) {
      window.clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = null;
    }
    wheelPendingRef.current = null;
  };

  const displayPercent = draft ?? clampOpacity(value);

  return (
    <div className={cn('relative flex items-center min-w-0', className)}>
      <NumberInput
        value={draft}
        min={0}
        max={100}
        step={1}
        largeStep={10}
        smallStep={1}
        disabled={disabled}
        wheel
        onValueChange={(next, details) => {
          if (cancelledScrubRef.current) return;
          setDraft(next);
          if (next === null || Number.isNaN(next)) return;
          const clamped = clampOpacity(next);
          onLiveChange(clamped);

          if (details.reason === 'wheel') {
            wheelPendingRef.current = clamped;
            if (wheelTimerRef.current !== null) {
              window.clearTimeout(wheelTimerRef.current);
            }
            wheelTimerRef.current = window.setTimeout(() => {
              wheelTimerRef.current = null;
              const pending = wheelPendingRef.current;
              wheelPendingRef.current = null;
              if (pending !== null) {
                onCommit(pending);
              }
            }, 300);
          }
        }}
        onValueCommit={(next, details) => {
          clearPendingWheel();
          if (cancelledScrubRef.current) {
            cancelledScrubRef.current = false;
            return;
          }
          if (details.reason === 'wheel') return;
          if (next === null || Number.isNaN(next)) {
            const fallback = clampOpacity(value);
            setDraft(mixed ? null : fallback);
            onCancel?.();
            return;
          }
          const clamped = clampOpacity(next);
          setDraft(clamped);
          onCommit(clamped);
        }}
        className="w-full min-w-0"
      >
        <NumberInputGroup
          className={cn(
            'relative bg-background/80',
            compact ? 'h-9' : 'h-7',
            isScrubbing && 'border-primary ring-1 ring-primary/40'
          )}
        >
          {!mixed && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 bg-primary/14 transition-[width] duration-75"
              style={{ width: `${displayPercent}%` }}
            />
          )}

          <NumberInputScrubArea
            pixelsPerStep={2}
            onPointerDown={() => {
              if (disabled) return;
              cancelledScrubRef.current = false;
              preScrubValueRef.current = clampOpacity(value);
              if (draft === null) {
                setDraft(preScrubValueRef.current);
              }
              setIsScrubbing(true);
            }}
            title="Drag horizontally to scrub opacity (Shift: 10% · Esc: cancel)"
            className="relative z-10 flex shrink-0 items-center pl-2 pr-1 text-[10px] font-medium text-muted-foreground select-none cursor-ew-resize hover:text-foreground"
          >
            <span>Op</span>
            <NumberInputScrubAreaCursor className="pointer-events-none fixed z-[100] -ml-2 -mt-2 flex h-4 w-4 items-center justify-center rounded-full bg-popover text-foreground shadow-md ring-1 ring-border">
              <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
            </NumberInputScrubAreaCursor>
          </NumberInputScrubArea>

          <NumberInputControl
            aria-label={ariaLabel}
            placeholder={mixed ? 'Mix' : undefined}
            className={cn(
              'relative z-10 px-1 text-right font-mono tabular-nums',
              compact ? 'text-xs' : 'text-[11px]',
              mixed && draft === null && 'italic placeholder:text-muted-foreground'
            )}
          />

          <span
            aria-hidden="true"
            className="relative z-10 flex shrink-0 items-center pr-1 text-[10px] font-mono text-muted-foreground select-none"
          >
            %
          </span>

          <Popover
            open={popoverOpen}
            onOpenChange={(nextOpen) => {
              if (!nextOpen) {
                clearPendingWheel();
              }
              setPopoverOpen(nextOpen);
            }}
          >
            <PopoverTrigger
              render={
                <IconButton
                  variant="ghost"
                  size="xs"
                  disabled={disabled}
                  aria-label="Open opacity slider"
                  title="Opacity slider & presets"
                  className={cn(
                    'relative z-10 h-full w-5 rounded-none border-l border-border/60 text-muted-foreground hover:text-foreground',
                    compact && 'w-7'
                  )}
                />
              }
            >
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="end"
              sideOffset={6}
              className="w-56 p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-foreground">Layer Opacity</span>
                <span className="text-[11px] font-mono tabular-nums text-primary font-semibold">
                  {mixed && draft === null ? 'Mixed' : `${displayPercent}%`}
                </span>
              </div>
              <CustomSlider
                value={displayPercent}
                min={0}
                max={100}
                step={1}
                disabled={disabled}
                aria-label="Layer opacity slider"
                onValueChange={(v) => {
                  const clamped = clampOpacity(v);
                  setDraft(clamped);
                  onLiveChange(clamped);
                }}
                onValueCommit={(v) => {
                  const clamped = clampOpacity(v);
                  setDraft(clamped);
                  onCommit(clamped);
                }}
              />
              <div className="grid grid-cols-5 gap-1 pt-0.5">
                {PRESETS.map((preset) => {
                  const isActive = !mixed && displayPercent === preset;
                  return (
                    <Button
                      key={preset}
                      variant={isActive ? 'primary' : 'secondary'}
                      size="xs"
                      aria-label={`Set opacity to ${preset}%`}
                      onClick={() => {
                        setDraft(preset);
                        onLiveChange(preset);
                        onCommit(preset);
                      }}
                      className="h-6 px-0 font-mono text-[10px] tabular-nums"
                    >
                      {preset}%
                    </Button>
                  );
                })}
              </div>
            </PopoverContent>
          </Popover>
        </NumberInputGroup>
      </NumberInput>
    </div>
  );
};
