import React, { useState } from 'react';
import { ENTITY_COLOR_TAGS } from '../../constants';
import { cn } from '../../lib/utils';
import {
  Droplets,
  EyeOff,
  Folder,
  Grid,
  Layers as LayersIcon,
  Lock,
  Search,
  Sliders,
  X,
} from '../Icons';
import { Button } from '../ui/button';
import { Input, InputClear, InputGroup } from '../ui/input';
import { Toggle } from '../ui/toggle';
import { Toolbar, ToolbarGroup } from '../ui/toolbar';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import {
  DEFAULT_LAYER_FILTER,
  isLayerFilterActive,
  LayerAttributeFilter,
  LayerFilterState,
  LayerKindFilter,
} from './layerUtils';

export interface LayerFilterBarProps {
  filter: LayerFilterState;
  onChange: (next: LayerFilterState) => void;
  totalCount: number;
  matchCount: number;
  isTouch?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onClose?: () => void;
}

const ATTRIBUTE_CHIPS: {
  id: LayerAttributeFilter;
  label: string;
  shortLabel: string;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'hidden', label: 'Hidden layers', shortLabel: 'Hidden', Icon: EyeOff },
  { id: 'locked', label: 'Locked layers', shortLabel: 'Locked', Icon: Lock },
  { id: 'alphaLock', label: 'Alpha-locked layers', shortLabel: 'Alpha', Icon: Grid },
  { id: 'nonNormalBlend', label: 'Non-Normal blend mode', shortLabel: 'Blend', Icon: Droplets },
];

export const LayerFilterBar: React.FC<LayerFilterBarProps> = ({
  filter,
  onChange,
  totalCount,
  matchCount,
  isTouch = false,
  inputRef,
  onClose,
}) => {
  const [chipsOpen, setChipsOpen] = useState(false);

  const chipCount =
    (filter.kind !== 'all' ? 1 : 0) +
    filter.attributes.length +
    (filter.colorTag !== null ? 1 : 0);
  const filterActive = isLayerFilterActive(filter);
  const showChips = chipsOpen || chipCount > 0;

  const toggleKind = (kind: Exclude<LayerKindFilter, 'all'>) => {
    onChange({
      ...filter,
      kind: filter.kind === kind ? 'all' : kind,
    });
  };

  const toggleAttribute = (attr: LayerAttributeFilter) => {
    const exists = filter.attributes.includes(attr);
    onChange({
      ...filter,
      attributes: exists
        ? filter.attributes.filter((a) => a !== attr)
        : [...filter.attributes, attr],
    });
  };

  const toggleColorTag = (tagHex: string) => {
    onChange({
      ...filter,
      colorTag: filter.colorTag === tagHex ? null : tagHex,
    });
  };

  return (
    <div className="px-2 py-1.5 border-b border-border/70 bg-panel-header/40 shrink-0 space-y-1.5">
      <div className="flex items-center gap-1">
        <InputGroup className={cn('flex-1 bg-background/80 px-2', isTouch ? 'h-8' : 'h-6')}>
          <Search className="w-3 h-3 text-muted-foreground/70 shrink-0" aria-hidden="true" />
          <Input
            ref={inputRef}
            value={filter.query}
            onValueChange={(val) => onChange({ ...filter, query: val })}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.stopPropagation();
              if (filter.query) {
                e.preventDefault();
                onChange({ ...filter, query: '' });
              } else {
                e.preventDefault();
                e.currentTarget.blur();
                onClose?.();
              }
            }}
            placeholder="Filter layers…"
            aria-label="Filter layers by name, blend mode, or tag"
            className="h-full border-0 bg-transparent px-0 text-[11px] focus-visible:ring-0 focus-visible:border-transparent"
          />
          {filter.query && <InputClear aria-label="Clear layer search" />}
        </InputGroup>

        <Tooltip>
          <TooltipTrigger
            render={
              <Toggle
                pressed={showChips}
                onPressedChange={(pressed) => {
                  if (!pressed && chipCount > 0) {
                    onChange({ ...filter, kind: 'all', attributes: [], colorTag: null });
                  }
                  setChipsOpen(pressed);
                }}
                variant="tint"
                size={isTouch ? 'sm' : 'xs'}
                aria-label="Toggle layer attribute filters"
                className={cn('px-1.5 gap-1', isTouch ? 'h-8' : 'h-6')}
              />
            }
          >
            <Sliders className="w-3 h-3" aria-hidden="true" />
            {chipCount > 0 && (
              <span className="text-[10px] font-mono tabular-nums font-semibold">{chipCount}</span>
            )}
          </TooltipTrigger>
          <TooltipContent side="bottom">Filter by kind, state, or color tag</TooltipContent>
        </Tooltip>

        {filterActive && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label="Reset all layer filters"
                  onClick={() => onChange(DEFAULT_LAYER_FILTER)}
                  className={cn(
                    'px-1.5 text-[10px] text-muted-foreground hover:text-foreground',
                    isTouch ? 'h-8' : 'h-6'
                  )}
                />
              }
            >
              <X className="w-3 h-3" aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="bottom">Clear all active layer filters</TooltipContent>
          </Tooltip>
        )}
      </div>

      {showChips && (
        <div className="space-y-1.5 pt-0.5">
          <Toolbar aria-label="Layer kind and attribute filters" className="flex-wrap gap-1">
            <ToolbarGroup className="gap-1">
              <Toggle
                pressed={filter.kind === 'pixel'}
                onPressedChange={() => toggleKind('pixel')}
                variant="tint"
                size="xs"
                aria-label="Filter pixel layers"
                className="h-5 px-1.5 text-[10px] gap-1"
              >
                <LayersIcon className="w-2.5 h-2.5" aria-hidden="true" />
                <span>Pixel</span>
              </Toggle>
              <Toggle
                pressed={filter.kind === 'group'}
                onPressedChange={() => toggleKind('group')}
                variant="tint"
                size="xs"
                aria-label="Filter group layers"
                className="h-5 px-1.5 text-[10px] gap-1"
              >
                <Folder className="w-2.5 h-2.5" aria-hidden="true" />
                <span>Group</span>
              </Toggle>
            </ToolbarGroup>

            <ToolbarGroup className="flex-wrap gap-1">
              {ATTRIBUTE_CHIPS.map(({ id, label, shortLabel, Icon }) => (
                <Tooltip key={id}>
                  <TooltipTrigger
                    render={
                      <Toggle
                        pressed={filter.attributes.includes(id)}
                        onPressedChange={() => toggleAttribute(id)}
                        variant="tint"
                        size="xs"
                        aria-label={`Filter ${label}`}
                        className="h-5 px-1.5 text-[10px] gap-1"
                      />
                    }
                  >
                    <Icon className="w-2.5 h-2.5" aria-hidden="true" />
                    <span>{shortLabel}</span>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{label}</TooltipContent>
                </Tooltip>
              ))}
            </ToolbarGroup>
          </Toolbar>

          <div className="flex items-center justify-between gap-2">
            <Toolbar aria-label="Layer color tag filters" className="gap-1">
              {ENTITY_COLOR_TAGS.map((tag) => {
                const pressed = filter.colorTag === tag.hex;
                return (
                  <Tooltip key={tag.id}>
                    <TooltipTrigger
                      render={
                        <Toggle
                          pressed={pressed}
                          onPressedChange={() => toggleColorTag(tag.hex)}
                          variant="tint"
                          size="xs"
                          aria-label={`Filter by ${tag.label} color tag`}
                          className={cn(
                            'h-5 w-5 p-0 rounded-full',
                            pressed && 'ring-1 ring-primary bg-primary/15'
                          )}
                        />
                      }
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: tag.hex }}
                        aria-hidden="true"
                      />
                    </TooltipTrigger>
                    <TooltipContent side="bottom">{tag.label} tag</TooltipContent>
                  </Tooltip>
                );
              })}
            </Toolbar>

            {filterActive && (
              <span className="text-[10px] font-mono tabular-nums text-muted-foreground shrink-0">
                {matchCount}/{totalCount}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
