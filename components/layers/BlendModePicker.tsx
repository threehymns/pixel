import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LayerBlendMode } from '../../types';
import { cn } from '../../lib/utils';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import {
  BLEND_MODE_GROUPS,
  BLEND_MODE_LIST,
  getBlendModeLabel,
  getBlendModeShortLabel,
  getNextBlendMode,
} from './layerUtils';

export { BLEND_MODE_GROUPS, BLEND_MODE_LIST, getBlendModeLabel, getBlendModeShortLabel };

export interface BlendModePickerProps {
  value: LayerBlendMode;
  targetKey?: string;
  mixed?: boolean;
  disabled?: boolean;
  compact?: boolean;
  id?: string;
  ariaLabel?: string;
  onPreview?: (mode: LayerBlendMode | null, targetKey?: string) => void;
  onChange: (mode: LayerBlendMode, targetKey?: string) => void;
  className?: string;
}

const SELECT_ITEMS = BLEND_MODE_LIST.map((m) => ({
  value: m.value,
  label: m.label,
}));

export const BlendModePicker: React.FC<BlendModePickerProps> = ({
  value,
  targetKey,
  mixed = false,
  disabled = false,
  compact = false,
  id,
  ariaLabel = 'Layer blend mode',
  onPreview,
  onChange,
  className,
}) => {
  const [open, setOpen] = useState(false);
  const [wheelPreviewMode, setWheelPreviewMode] = useState<LayerBlendMode | null>(null);
  const committedInOpenRef = useRef(false);
  const hasHighlightedRef = useRef(false);
  const wheelTimerRef = useRef<number | null>(null);
  const wheelPendingModeRef = useRef<LayerBlendMode | null>(null);
  const wheelPendingTargetKeyRef = useRef<string | undefined>(undefined);
  const onChangeRef = useRef(onChange);
  const onPreviewRef = useRef(onPreview);

  useLayoutEffect(() => {
    onChangeRef.current = onChange;
    onPreviewRef.current = onPreview;
  });

  // Flush any pending wheel-cycled mode to its original layer target before switching selection.
  useEffect(() => {
    if (wheelPendingModeRef.current === null) return;
    if (wheelPendingTargetKeyRef.current === targetKey) return;
    if (wheelTimerRef.current !== null) {
      window.clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = null;
    }
    const pending = wheelPendingModeRef.current;
    const prevKey = wheelPendingTargetKeyRef.current;
    wheelPendingModeRef.current = null;
    wheelPendingTargetKeyRef.current = undefined;
    setWheelPreviewMode(null);
    onPreviewRef.current?.(null, prevKey);
    onChangeRef.current(pending, prevKey);
  }, [targetKey]);

  useEffect(() => {
    return () => {
      if (wheelTimerRef.current !== null) {
        window.clearTimeout(wheelTimerRef.current);
        wheelTimerRef.current = null;
      }
      if (wheelPendingModeRef.current !== null) {
        const pending = wheelPendingModeRef.current;
        const prevKey = wheelPendingTargetKeyRef.current;
        wheelPendingModeRef.current = null;
        wheelPendingTargetKeyRef.current = undefined;
        onPreviewRef.current?.(null, prevKey);
        onChangeRef.current(pending, prevKey);
      }
    };
  }, []);

  const flushPendingWheelCommit = () => {
    if (wheelTimerRef.current !== null) {
      window.clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = null;
    }
    const pending = wheelPendingModeRef.current;
    if (pending !== null) {
      const prevKey = wheelPendingTargetKeyRef.current;
      wheelPendingModeRef.current = null;
      wheelPendingTargetKeyRef.current = undefined;
      setWheelPreviewMode(null);
      onPreview?.(null, prevKey);
      onChange(pending, prevKey);
    }
  };

  const displayMode = wheelPreviewMode ?? value;
  const selectValue = mixed && wheelPreviewMode === null ? null : displayMode;

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      flushPendingWheelCommit();
      committedInOpenRef.current = false;
      hasHighlightedRef.current = false;
    } else if (!committedInOpenRef.current && hasHighlightedRef.current) {
      hasHighlightedRef.current = false;
      onPreview?.(null, targetKey);
    }
    setOpen(nextOpen);
  };

  const handleWheelOnTrigger = (e: React.WheelEvent<HTMLButtonElement>) => {
    if (disabled || open) return;
    if (Math.abs(e.deltaY) < 1) return;
    e.preventDefault();
    const sameTarget = wheelPendingTargetKeyRef.current === targetKey;
    const baseMode = sameTarget && wheelPendingModeRef.current ? wheelPendingModeRef.current : value;
    const nextMode = getNextBlendMode(baseMode, e.deltaY > 0 ? 1 : -1);
    wheelPendingModeRef.current = nextMode;
    wheelPendingTargetKeyRef.current = targetKey;
    setWheelPreviewMode(nextMode);
    onPreview?.(nextMode, targetKey);

    if (wheelTimerRef.current !== null) {
      window.clearTimeout(wheelTimerRef.current);
    }
    wheelTimerRef.current = window.setTimeout(() => {
      wheelTimerRef.current = null;
      const modeToCommit = wheelPendingModeRef.current;
      const keyToCommit = wheelPendingTargetKeyRef.current;
      wheelPendingModeRef.current = null;
      wheelPendingTargetKeyRef.current = undefined;
      setWheelPreviewMode(null);
      if (modeToCommit) {
        onPreviewRef.current?.(null, keyToCommit);
        onChangeRef.current(modeToCommit, keyToCommit);
      }
    }, 320);
  };

  const triggerLabel = mixed && !wheelPreviewMode ? 'Mixed' : getBlendModeLabel(displayMode);

  return (
    <Select<LayerBlendMode>
      value={selectValue}
      items={SELECT_ITEMS}
      open={open}
      disabled={disabled}
      onOpenChange={handleOpenChange}
      onHighlight={(highlighted) => {
        if (!open) return;
        if (highlighted) {
          hasHighlightedRef.current = true;
          onPreview?.(highlighted, targetKey);
        } else if (hasHighlightedRef.current) {
          hasHighlightedRef.current = false;
          onPreview?.(null, targetKey);
        }
      }}
      onValueChange={(next) => {
        if (next === null) return;
        committedInOpenRef.current = true;
        hasHighlightedRef.current = false;
        onPreview?.(null, targetKey);
        onChange(next, targetKey);
      }}
    >
      <Tooltip open={open ? false : undefined}>
        <TooltipTrigger
          render={
            <SelectTrigger
              id={id}
              aria-label={ariaLabel}
              onWheel={handleWheelOnTrigger}
              className={cn(
                compact ? 'h-9 text-xs' : 'h-7 text-[11px]',
                'px-2 font-medium gap-1 bg-background/80',
                wheelPreviewMode && 'border-primary/70 text-primary',
                mixed && !wheelPreviewMode && 'text-muted-foreground italic',
                className
              )}
            />
          }
        >
          <SelectValue placeholder={mixed ? 'Mixed' : 'Normal'} />
        </TooltipTrigger>
        <TooltipContent side="bottom">
          Blend Mode: {triggerLabel} (Scroll to cycle · Shift+= / Shift+-)
        </TooltipContent>
      </Tooltip>
      <SelectContent
        sideOffset={4}
        collisionPadding={8}
        onPointerLeave={() => {
          if (hasHighlightedRef.current) {
            hasHighlightedRef.current = false;
            onPreview?.(null, targetKey);
          }
        }}
        className="w-48 max-h-72 p-1"
      >
        {BLEND_MODE_GROUPS.map((group, groupIdx) => (
          <React.Fragment key={group.group}>
            {groupIdx > 0 && <SelectSeparator />}
            <SelectGroup>
              <SelectGroupLabel className="text-[10px] uppercase tracking-wider px-2 py-0.5 text-muted-foreground/75">
                {group.group}
              </SelectGroupLabel>
              {group.modes.map((m) => (
                <SelectItem
                  key={m.value}
                  value={m.value}
                  label={m.label}
                  className="py-1 text-[11px]"
                >
                  {m.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </React.Fragment>
        ))}
      </SelectContent>
    </Select>
  );
};
