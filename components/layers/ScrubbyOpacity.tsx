import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown } from '../Icons';
import { CustomSlider } from '../ui/slider';
import { Popover, PopoverTrigger, PopoverContent } from '../ui/popover';
import { cn } from '../../lib/utils';

interface ScrubbyOpacityProps {
  /** Current opacity (0-100), or null when multi-selected layers have mixed opacities */
  value: number | null;
  /** Fallback numeric value for scrub/slider start when mixed */
  fallbackValue: number;
  disabled?: boolean;
  isTouch?: boolean;
  onLivePreview: (opacity: number) => void;
  onClearPreview: () => void;
  onCommit: (opacity: number) => void;
  className?: string;
}

const clampOpacity = (val: number) => Math.max(0, Math.min(100, Math.round(val)));

/**
 * Photoshop / Affinity-style scrubby opacity control:
 * - Drag horizontally anywhere on the pill to scrub 0-100% live at 60fps (Shift = snap 10%, Alt = fine 0.5x)
 * - Click numeric value to type an exact percentage
 * - Mouse wheel nudges +/-5% (Shift = +/-1%)
 * - Mini chevron opens a precision slider popover
 */
export const ScrubbyOpacity: React.FC<ScrubbyOpacityProps> = ({
  value,
  fallbackValue,
  disabled = false,
  isTouch = false,
  onLivePreview,
  onClearPreview,
  onCommit,
  className,
}) => {
  const [draft, setDraft] = useState<number | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [inputText, setInputText] = useState('');
  const [sliderOpen, setSliderOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrubRef = useRef<{
    pointerId: number;
    startX: number;
    startValue: number;
    lastValue: number;
    moved: boolean;
  } | null>(null);

  const effectiveNumeric = draft !== null ? draft : value !== null ? value : fallbackValue;
  const displayPercent = draft !== null ? draft : value;

  useEffect(() => {
    if (isEditing) {
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 0);
    }
  }, [isEditing]);

  useEffect(() => {
    return () => {
      scrubRef.current = null;
    };
  }, []);

  const commitTypedValue = () => {
    const parsed = Number(inputText.replace('%', '').trim());
    setIsEditing(false);
    if (!Number.isNaN(parsed)) {
      const clamped = clampOpacity(parsed);
      if (clamped !== value) {
        onCommit(clamped);
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || isEditing || e.button !== 0) return;
    e.preventDefault();
    const startVal = value !== null ? value : fallbackValue;
    scrubRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startValue: startVal,
      lastValue: startVal,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const scrub = scrubRef.current;
    if (!scrub || scrub.pointerId !== e.pointerId) return;
    const dx = e.clientX - scrub.startX;
    if (!scrub.moved && Math.abs(dx) < 3) return;
    scrub.moved = true;

    const sensitivity = e.altKey ? 0.25 : 0.65;
    let next = clampOpacity(scrub.startValue + dx * sensitivity);
    if (e.shiftKey) {
      next = clampOpacity(Math.round(next / 10) * 10);
    }
    if (next !== scrub.lastValue) {
      scrub.lastValue = next;
      setDraft(next);
      onLivePreview(next);
    }
  };

  const finishScrub = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const scrub = scrubRef.current;
    if (!scrub || scrub.pointerId !== e.pointerId) return;
    scrubRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore if already released
    }

    if (cancelled) {
      setDraft(null);
      onClearPreview();
      return;
    }

    if (!scrub.moved) {
      // Treat click without drag as direct numeric edit
      setInputText(value !== null ? String(value) : '');
      setIsEditing(true);
      return;
    }

    const finalVal = scrub.lastValue;
    setDraft(null);
    onClearPreview();
    if (finalVal !== value) {
      onCommit(finalVal);
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (disabled || isEditing) return;
    e.preventDefault();
    const step = e.shiftKey ? 1 : 5;
    const base = value !== null ? value : fallbackValue;
    const next = clampOpacity(base + (e.deltaY < 0 ? step : -step));
    if (next !== value) {
      onCommit(next);
    }
  };

  return (
    <div
      className={cn(
        'relative flex shrink-0 items-center overflow-hidden rounded-sm border border-border bg-secondary/60 transition-colors hover:border-border-strong',
        isTouch ? 'h-8' : 'h-6',
        disabled && 'pointer-events-none opacity-40',
        className
      )}
    >
      {/* Subtle integrated fill gauge */}
      {displayPercent !== null && (
        <div
          className="pointer-events-none absolute inset-y-0 left-0 bg-primary/18 transition-[width] duration-75"
          style={{ width: `${Math.max(0, Math.min(100, displayPercent))}%` }}
        />
      )}

      {isEditing ? (
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onBlur={commitTypedValue}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitTypedValue();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setIsEditing(false);
            }
          }}
          aria-label="Layer opacity percentage"
          className={cn(
            'relative z-10 w-[62px] bg-background/90 px-1.5 text-right font-mono text-foreground outline-none tabular-nums',
            isTouch ? 'h-full text-xs' : 'h-full text-[11px]'
          )}
        />
      ) : (
        <div
          role="slider"
          aria-label="Layer opacity"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={effectiveNumeric}
          tabIndex={disabled ? -1 : 0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishScrub(e, false)}
          onPointerCancel={(e) => finishScrub(e, true)}
          onWheel={handleWheel}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
              e.preventDefault();
              const step = e.shiftKey ? 10 : 1;
              onCommit(clampOpacity(effectiveNumeric + step));
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
              e.preventDefault();
              const step = e.shiftKey ? 10 : 1;
              onCommit(clampOpacity(effectiveNumeric - step));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              setInputText(value !== null ? String(value) : '');
              setIsEditing(true);
            }
          }}
          title="Opacity: Drag horizontally to scrub (Shift: 10% snap, Alt: fine), click to type, or scroll wheel"
          className={cn(
            'relative z-10 flex cursor-ew-resize select-none items-center justify-between gap-1 px-1.5 outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring',
            isTouch ? 'h-full min-w-[68px] text-xs' : 'h-full min-w-[62px] text-[11px]'
          )}
        >
          <span className="text-[10px] font-medium text-muted-foreground">Op</span>
          <span
            className={cn(
              'font-mono font-medium tabular-nums',
              displayPercent === null ? 'italic text-muted-foreground' : 'text-foreground'
            )}
          >
            {displayPercent === null ? 'Mix' : `${displayPercent}%`}
          </span>
        </div>
      )}

      <Popover
        open={sliderOpen}
        onOpenChange={(next) => {
          setSliderOpen(next);
          if (!next) {
            setDraft(null);
            onClearPreview();
          }
        }}
      >
        <PopoverTrigger
          render={
            <button
              type="button"
              disabled={disabled}
              aria-label="Open opacity slider"
              title="Opacity Slider"
              className="relative z-10 flex h-full w-4 items-center justify-center border-l border-border/60 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            />
          }
        >
          <ChevronDown size={10} />
        </PopoverTrigger>
        <PopoverContent
          align="end"
          side="bottom"
          sideOffset={4}
          collisionPadding={8}
          className="w-48 p-2.5"
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-muted-foreground">Opacity</span>
              <span className="font-mono font-medium text-foreground tabular-nums">
                {effectiveNumeric}%
              </span>
            </div>
            <CustomSlider
              value={effectiveNumeric}
              min={0}
              max={100}
              aria-label="Layer opacity slider"
              onValueChange={(val) => {
                setDraft(val);
                onLivePreview(val);
              }}
              onValueCommit={(val) => {
                setDraft(null);
                onClearPreview();
                if (val !== value) {
                  onCommit(val);
                }
              }}
              className="h-4"
            />
            <div className="flex items-center justify-between gap-1 pt-0.5">
              {[0, 25, 50, 75, 100].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    onCommit(preset);
                    setSliderOpen(false);
                  }}
                  className={cn(
                    'flex-1 rounded-sm py-0.5 font-mono text-[10px] transition-colors',
                    value === preset
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary/70 text-muted-foreground hover:bg-accent hover:text-foreground'
                  )}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
};
