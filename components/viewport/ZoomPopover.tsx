import React, { useState } from 'react';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '../ui/popover';
import { ToolbarButton } from '../ui/toolbar';
import { StudioNumberInput } from '../ui/number-input';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import { Separator } from '../ui/separator';
import { BoxSelect, ChevronDown, Maximize } from '../Icons';
import { MAX_ZOOM, MIN_ZOOM } from '../../constants';
import { ZOOM_QUICK_PRESETS, clampZoom } from './viewportUtils';
import {
  updateViewportOverlaySettings,
  useViewportOverlaySettings,
} from './viewportSettings';

export interface ZoomPopoverProps {
  zoom: number;
  hasSelection: boolean;
  onSetZoom: (zoom: number, centerSprite?: boolean) => void;
  onZoomFit: () => void;
  onZoomSelection?: () => void;
}

export const ZoomPopover: React.FC<ZoomPopoverProps> = ({
  zoom,
  hasSelection,
  onSetZoom,
  onZoomFit,
  onZoomSelection,
}) => {
  const [open, setOpen] = useState(false);
  const overlaySettings = useViewportOverlaySettings();
  const zoomPercent = Math.round(zoom * 100);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <ToolbarButton
            aria-label="Zoom level and presets"
            title="Zoom level, presets, and integer zoom snap"
            className="h-5 min-w-[3.5rem] gap-0.5 px-1.5 font-mono text-[11px] tabular-nums text-foreground"
          />
        }
      >
        <span>{zoomPercent}%</span>
        <ChevronDown size={10} className="text-muted-foreground" aria-hidden="true" />
      </PopoverTrigger>

      <PopoverContent side="top" align="end" className="w-64 p-3">
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <PopoverTitle>Zoom</PopoverTitle>
            <span className="font-mono text-[10px] text-muted-foreground">
              {zoom >= 1 ? `${Number(zoom.toFixed(2))}×` : `${zoomPercent}%`}
            </span>
          </div>

          <StudioNumberInput
            value={zoomPercent}
            onValueChange={(pct) => {
              onSetZoom(clampZoom(pct / 100));
            }}
            min={Math.round(MIN_ZOOM * 100)}
            max={Math.round(MAX_ZOOM * 100)}
            step={25}
            largeStep={100}
            suffix="%"
            showSteppers
            aria-label="Exact zoom percentage"
          />

          <div className="grid grid-cols-3 gap-1">
            {ZOOM_QUICK_PRESETS.map((preset) => {
              const isActive = Math.abs(zoom - preset) < 0.01;
              return (
                <Button
                  key={preset}
                  variant={isActive ? 'primary' : 'secondary'}
                  size="xs"
                  data-active={isActive ? '' : undefined}
                  aria-label={`Set zoom to ${preset * 100}%`}
                  className="font-mono tabular-nums"
                  onClick={() => {
                    onSetZoom(preset);
                    setOpen(false);
                  }}
                >
                  {preset * 100}%
                </Button>
              );
            })}
          </div>

          <div className="flex flex-col gap-1">
            <Button
              variant="outline"
              size="xs"
              className="justify-between"
              onClick={() => {
                onZoomFit();
                setOpen(false);
              }}
            >
              <span className="inline-flex items-center gap-1.5">
                <Maximize size={12} aria-hidden="true" />
                Fit to Screen
              </span>
              <span className="font-mono text-[10px] text-muted-foreground">Ctrl+0</span>
            </Button>

            {onZoomSelection && (
              <Button
                variant="outline"
                size="xs"
                disabled={!hasSelection}
                className="justify-between"
                onClick={() => {
                  onZoomSelection();
                  setOpen(false);
                }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <BoxSelect size={12} aria-hidden="true" />
                  Zoom to Selection
                </span>
                <span className="font-mono text-[10px] text-muted-foreground">Ctrl+Alt+0</span>
              </Button>
            )}
          </div>

          <Separator />

          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col">
              <label
                htmlFor="zoom-integer-snap-switch"
                className="text-xs font-medium text-foreground cursor-pointer"
              >
                Integer Zoom Snap
              </label>
              <span className="text-[10px] text-muted-foreground">
                Keep pixels crisp at 1×, 2×, 3×…
              </span>
            </div>
            <Switch
              id="zoom-integer-snap-switch"
              aria-label="Integer zoom snap"
              checked={overlaySettings.integerZoomSnap}
              onCheckedChange={(checked) =>
                updateViewportOverlaySettings({ integerZoomSnap: checked })
              }
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};
