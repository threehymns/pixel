import React, { useState, useRef, useEffect } from 'react';
import { LayerBlendMode } from '../../types';
import { Check, ChevronDown } from '../Icons';
import { Popover, PopoverTrigger, PopoverContent } from '../ui/popover';
import { cn } from '../../lib/utils';

export interface BlendModeGroup {
  label: string;
  modes: { value: LayerBlendMode; label: string; short: string }[];
}

export const BLEND_MODE_GROUPS: BlendModeGroup[] = [
  {
    label: 'Normal',
    modes: [{ value: 'normal', label: 'Normal', short: 'Norm' }],
  },
  {
    label: 'Darken',
    modes: [
      { value: 'darken', label: 'Darken', short: 'Drk' },
      { value: 'multiply', label: 'Multiply', short: 'Mul' },
      { value: 'color-burn', label: 'Color Burn', short: 'Burn' },
    ],
  },
  {
    label: 'Lighten',
    modes: [
      { value: 'lighten', label: 'Lighten', short: 'Lgt' },
      { value: 'screen', label: 'Screen', short: 'Scr' },
      { value: 'color-dodge', label: 'Color Dodge', short: 'Ddg' },
      { value: 'addition', label: 'Addition', short: 'Add' },
    ],
  },
  {
    label: 'Contrast',
    modes: [
      { value: 'overlay', label: 'Overlay', short: 'Ovl' },
      { value: 'soft-light', label: 'Soft Light', short: 'SLgt' },
      { value: 'hard-light', label: 'Hard Light', short: 'HLgt' },
    ],
  },
  {
    label: 'Inversion & Math',
    modes: [
      { value: 'difference', label: 'Difference', short: 'Diff' },
      { value: 'exclusion', label: 'Exclusion', short: 'Excl' },
      { value: 'subtract', label: 'Subtract', short: 'Sub' },
      { value: 'divide', label: 'Divide', short: 'Div' },
    ],
  },
  {
    label: 'Component',
    modes: [
      { value: 'hue', label: 'Hue', short: 'Hue' },
      { value: 'saturation', label: 'Saturation', short: 'Sat' },
      { value: 'color', label: 'Color', short: 'Clr' },
      { value: 'luminosity', label: 'Luminosity', short: 'Lum' },
    ],
  },
];

export const FLAT_BLEND_MODES = BLEND_MODE_GROUPS.flatMap((g) => g.modes);

export const BLEND_MODE_LABEL_MAP: Record<LayerBlendMode, string> = FLAT_BLEND_MODES.reduce(
  (acc, item) => {
    acc[item.value] = item.label;
    return acc;
  },
  {} as Record<LayerBlendMode, string>
);

export const BLEND_MODE_SHORT_MAP: Record<LayerBlendMode, string> = FLAT_BLEND_MODES.reduce(
  (acc, item) => {
    acc[item.value] = item.short;
    return acc;
  },
  {} as Record<LayerBlendMode, string>
);

interface BlendModePickerProps {
  value: LayerBlendMode | null; // null indicates "Mixed" across multi-selection
  disabled?: boolean;
  isTouch?: boolean;
  onCommit: (mode: LayerBlendMode) => void;
  onPreview: (mode: LayerBlendMode) => void;
  onClearPreview: () => void;
  className?: string;
}

export const BlendModePicker: React.FC<BlendModePickerProps> = ({
  value,
  disabled = false,
  isTouch = false,
  onCommit,
  onPreview,
  onClearPreview,
  className,
}) => {
  const [open, setOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState<number>(-1);
  const committedRef = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      setHighlightedIdx(-1);
      if (!committedRef.current) {
        onClearPreview();
      }
      committedRef.current = false;
      return;
    }
    const idx = value ? FLAT_BLEND_MODES.findIndex((m) => m.value === value) : 0;
    setHighlightedIdx(idx >= 0 ? idx : 0);
  }, [open]);

  const handleOpenChange = (next: boolean) => {
    if (!next && !committedRef.current) {
      onClearPreview();
    }
    setOpen(next);
  };

  const handleSelect = (mode: LayerBlendMode) => {
    committedRef.current = true;
    onClearPreview();
    onCommit(mode);
    setOpen(false);
  };

  const handleTriggerWheel = (e: React.WheelEvent) => {
    if (disabled || open) return;
    e.preventDefault();
    const curIdx = value ? FLAT_BLEND_MODES.findIndex((m) => m.value === value) : 0;
    const step = e.deltaY > 0 ? 1 : -1;
    const nextIdx = Math.max(0, Math.min(FLAT_BLEND_MODES.length - 1, curIdx + step));
    if (nextIdx !== curIdx) {
      onCommit(FLAT_BLEND_MODES[nextIdx].value);
    }
  };

  const handleListKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const nextIdx =
        highlightedIdx < 0
          ? 0
          : (highlightedIdx + delta + FLAT_BLEND_MODES.length) % FLAT_BLEND_MODES.length;
      setHighlightedIdx(nextIdx);
      onPreview(FLAT_BLEND_MODES[nextIdx].value);
      const itemEl = listRef.current?.querySelector<HTMLElement>(
        `[data-blend-idx="${nextIdx}"]`
      );
      itemEl?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && highlightedIdx >= 0) {
      e.preventDefault();
      handleSelect(FLAT_BLEND_MODES[highlightedIdx].value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClearPreview();
      setOpen(false);
    }
  };

  const displayLabel = value ? BLEND_MODE_LABEL_MAP[value] || value : 'Mixed';

  let runningIdx = 0;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <button
            type="button"
            disabled={disabled}
            onWheel={handleTriggerWheel}
            title="Blend Mode (scroll wheel to cycle, hover menu items for live preview)"
            aria-label="Layer blend mode"
            className={cn(
              'flex min-w-0 items-center justify-between gap-1 rounded-sm border border-border bg-secondary/60 px-2 text-left transition-colors hover:border-border-strong hover:bg-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40',
              isTouch ? 'h-8 text-xs' : 'h-6 text-[11px]',
              value && value !== 'normal' ? 'font-medium text-foreground' : 'text-foreground/90',
              className
            )}
          />
        }
      >
        <span className={cn('truncate', !value && 'italic text-muted-foreground')}>
          {displayLabel}
        </span>
        <ChevronDown size={11} className="shrink-0 text-muted-foreground" />
      </PopoverTrigger>

      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={4}
        collisionPadding={8}
        className="w-44 p-1"
      >
        <div
          ref={listRef}
          role="listbox"
          aria-label="Blend modes"
          tabIndex={0}
          onKeyDown={handleListKeyDown}
          onPointerLeave={() => onClearPreview()}
          className="max-h-72 overflow-y-auto outline-none"
        >
          {BLEND_MODE_GROUPS.map((group, groupIdx) => (
            <div key={group.label}>
              {groupIdx > 0 && <div className="my-1 h-px bg-border" />}
              {group.modes.map((mode) => {
                const idx = runningIdx++;
                const isCurrent = value === mode.value;
                const isHighlighted = highlightedIdx === idx;
                return (
                  <button
                    key={mode.value}
                    type="button"
                    role="option"
                    aria-selected={isCurrent}
                    data-blend-idx={idx}
                    onPointerEnter={() => {
                      setHighlightedIdx(idx);
                      onPreview(mode.value);
                    }}
                    onClick={() => handleSelect(mode.value)}
                    className={cn(
                      'flex w-full items-center gap-1.5 rounded-sm px-2 py-1 text-left text-[11px] transition-colors',
                      isHighlighted
                        ? 'bg-accent text-accent-foreground'
                        : 'text-foreground hover:bg-accent/70',
                      isCurrent && 'font-semibold'
                    )}
                  >
                    <span className="flex h-3 w-3 shrink-0 items-center justify-center text-primary">
                      {isCurrent && <Check size={11} strokeWidth={2.5} />}
                    </span>
                    <span className="truncate">{mode.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
};
