import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  mixed?: boolean;
  disabled?: boolean;
  compact?: boolean;
  id?: string;
  ariaLabel?: string;
  onPreview?: (mode: LayerBlendMode | null) => void;
  onChange: (mode: LayerBlendMode) => void;
  className?: string;
}

const SELECT_ITEMS = BLEND_MODE_LIST.map((m) => ({
  value: m.value,
  label: m.label,
}));

export const BlendModePicker: React.FC<BlendModePickerProps> = ({
  value,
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
  const wheelTimerRef = useRef<number | null>(null);
  const wheelPendingModeRef = useRef<LayerBlendMode | null>(null);
  const onChangeRef = useRef(onChange);
  const onPreviewRef = useRef(onPreview);
  onChangeRef.current = onChange;
  onPreviewRef.current = onPreview;

  useEffect(() => {
    return () => {
      if (wheelTimerRef.current !== null) {
        window.clearTimeout(wheelTimerRef.current);
        wheelTimerRef.current = null;
      }
      if (wheelPendingModeRef.current !== null) {
        const pending = wheelPendingModeRef.current;
        wheelPendingModeRef.current = null;
        onPreviewRef.current?.(null);
        onChangeRef.current(pending);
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
      wheelPendingModeRef.current = null;
      setWheelPreviewMode(null);
      onPreview?.(null);
      onChange(pending);
    }
  };

  const displayMode = wheelPreviewMode ?? value;
  const selectValue = mixed && wheelPreviewMode === null ? null : displayMode;

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      flushPendingWheelCommit();
      committedInOpenRef.current = false;
    } else if (!committedInOpenRef.current) {
      onPreview?.(null);
    }
    setOpen(nextOpen);
  };

  const handleWheelOnTrigger = (e: React.WheelEvent<HTMLButtonElement>) => {
    if (disabled || open) return;
    if (Math.abs(e.deltaY) < 1) return;
    e.preventDefault();
    const baseMode = wheelPendingModeRef.current ?? value;
    const nextMode = getNextBlendMode(baseMode, e.deltaY > 0 ? 1 : -1);
    wheelPendingModeRef.current = nextMode;
    setWheelPreviewMode(nextMode);
    onPreview?.(nextMode);

    if (wheelTimerRef.current !== null) {
      window.clearTimeout(wheelTimerRef.current);
    }
    wheelTimerRef.current = window.setTimeout(() => {
      wheelTimerRef.current = null;
      const modeToCommit = wheelPendingModeRef.current;
      wheelPendingModeRef.current = null;
      setWheelPreviewMode(null);
      if (modeToCommit) {
        onPreview?.(null);
        onChange(modeToCommit);
      }
    }, 320);
  };

  const triggerTooltip = useMemo(() => {
    const label = mixed && !wheelPreviewMode ? 'Mixed' : getBlendModeLabel(displayMode);
    return `Blend Mode: ${label} (Scroll to cycle · Shift+= / Shift+-)`;
  }, [displayMode, mixed, wheelPreviewMode]);

  return (
    <Select<LayerBlendMode>
      value={selectValue}
      items={SELECT_ITEMS}
      open={open}
      disabled={disabled}
      onOpenChange={handleOpenChange}
      onHighlight={(highlighted) => {
        if (!open) return;
        onPreview?.(highlighted ?? null);
      }}
      onValueChange={(next) => {
        if (next === null) return;
        committedInOpenRef.current = true;
        onPreview?.(null);
        onChange(next);
      }}
    >
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        title={triggerTooltip}
        onWheel={handleWheelOnTrigger}
        className={cn(
          compact ? 'h-9 text-xs' : 'h-7 text-[11px]',
          'px-2 font-medium gap-1 bg-background/80',
          wheelPreviewMode && 'border-primary/70 text-primary',
          mixed && !wheelPreviewMode && 'text-muted-foreground italic',
          className
        )}
      >
        <SelectValue placeholder={mixed ? 'Mixed' : 'Normal'} />
      </SelectTrigger>
      <SelectContent
        sideOffset={4}
        collisionPadding={8}
        onPointerLeave={() => onPreview?.(null)}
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
