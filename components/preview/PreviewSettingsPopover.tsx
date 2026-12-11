import React from "react";
import { RotateCcw, Sliders } from "../Icons";
import { Button, IconButton } from "../ui/button";
import { ColorSwatchField } from "../ui/color-picker";
import { Field, FieldLabel } from "../ui/field";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "../ui/popover";
import { StudioSelect } from "../ui/select";
import { Separator } from "../ui/separator";
import { Switch } from "../ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import {
  BACKDROP_OPTIONS,
  DIRECTION_OPTIONS,
  SCALE_MODE_OPTIONS,
  type PreviewBackdrop,
  type PreviewDirectionOverride,
  type PreviewScaleMode,
} from "./previewUtils";

export interface PreviewSettingsPopoverProps {
  scaleMode: PreviewScaleMode;
  onChangeScaleMode: (mode: PreviewScaleMode) => void;
  backdrop: PreviewBackdrop;
  onChangeBackdrop: (backdrop: PreviewBackdrop) => void;
  customBackdropColor: string;
  onChangeCustomBackdropColor: (hex: string) => void;
  showViewportBox: boolean;
  onToggleViewportBox: (checked: boolean) => void;
  flipX: boolean;
  onToggleFlipX: (checked: boolean) => void;
  grayscale: boolean;
  onToggleGrayscale: (checked: boolean) => void;
  tiledPreview: boolean;
  onToggleTiledPreview: (checked: boolean) => void;
  syncTimelineFrame: boolean;
  onToggleSyncTimelineFrame: (checked: boolean) => void;
  directionOverride: PreviewDirectionOverride;
  onChangeDirectionOverride: (dir: PreviewDirectionOverride) => void;
  onResetDefaults: () => void;
  palette: string[];
  isTouch?: boolean;
}

export const PreviewSettingsPopover: React.FC<PreviewSettingsPopoverProps> = ({
  scaleMode,
  onChangeScaleMode,
  backdrop,
  onChangeBackdrop,
  customBackdropColor,
  onChangeCustomBackdropColor,
  showViewportBox,
  onToggleViewportBox,
  flipX,
  onToggleFlipX,
  grayscale,
  onToggleGrayscale,
  tiledPreview,
  onToggleTiledPreview,
  syncTimelineFrame,
  onToggleSyncTimelineFrame,
  directionOverride,
  onChangeDirectionOverride,
  onResetDefaults,
  palette,
  isTouch = false,
}) => {
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size={isTouch ? "touch" : "xs"}
                  aria-label="Preview and navigator settings"
                />
              }
            />
          }
        >
          <Sliders size={isTouch ? 14 : 12} aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent side="top">Preview & Navigator Settings</TooltipContent>
      </Tooltip>

      <PopoverContent align="end" side="bottom" className="w-72 p-3">
        <div className="flex items-center justify-between pb-2">
          <PopoverTitle>Preview & Navigator</PopoverTitle>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onResetDefaults}
            aria-label="Reset preview settings"
            className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <RotateCcw size={11} aria-hidden="true" />
            Reset
          </Button>
        </div>

        <div className="flex flex-col gap-2.5">
          <Field>
            <FieldLabel>Preview Scale</FieldLabel>
            <StudioSelect<PreviewScaleMode>
              aria-label="Preview scale mode"
              value={scaleMode}
              options={SCALE_MODE_OPTIONS}
              onValueChange={onChangeScaleMode}
              className="h-7 text-[11px]"
            />
          </Field>

          <Field>
            <FieldLabel>Backdrop Matte</FieldLabel>
            <StudioSelect<PreviewBackdrop>
              aria-label="Preview backdrop matte"
              value={backdrop}
              options={BACKDROP_OPTIONS}
              onValueChange={onChangeBackdrop}
              className="h-7 text-[11px]"
            />
          </Field>

          {backdrop === "custom" && (
            <Field>
              <FieldLabel>Custom Matte Color</FieldLabel>
              <ColorSwatchField
                label="Custom backdrop matte color"
                value={customBackdropColor}
                onChange={onChangeCustomBackdropColor}
                palette={palette}
                className="h-7 w-full"
              />
            </Field>
          )}

          <Field>
            <FieldLabel>Playback Direction</FieldLabel>
            <StudioSelect<PreviewDirectionOverride>
              aria-label="Preview playback direction"
              value={directionOverride}
              options={DIRECTION_OPTIONS}
              onValueChange={onChangeDirectionOverride}
              className="h-7 text-[11px]"
            />
          </Field>

          <Separator />

          <div className="flex flex-col gap-2">
            <Field className="flex-row items-center justify-between gap-2">
              <FieldLabel className="text-foreground">Canvas Viewport Box</FieldLabel>
              <Switch
                checked={showViewportBox}
                onCheckedChange={onToggleViewportBox}
                aria-label="Show canvas viewport box"
              />
            </Field>

            <Field className="flex-row items-center justify-between gap-2">
              <FieldLabel className="text-foreground">Flip Horizontal (Mirror)</FieldLabel>
              <Switch
                checked={flipX}
                onCheckedChange={onToggleFlipX}
                aria-label="Flip preview horizontally"
              />
            </Field>

            <Field className="flex-row items-center justify-between gap-2">
              <FieldLabel className="text-foreground">Grayscale Value Check</FieldLabel>
              <Switch
                checked={grayscale}
                onCheckedChange={onToggleGrayscale}
                aria-label="Toggle grayscale value check"
              />
            </Field>

            <Field className="flex-row items-center justify-between gap-2">
              <FieldLabel className="text-foreground">3×3 Seamless Tile</FieldLabel>
              <Switch
                checked={tiledPreview}
                onCheckedChange={onToggleTiledPreview}
                aria-label="Toggle 3 by 3 tiled preview"
              />
            </Field>

            <Field className="flex-row items-center justify-between gap-2">
              <FieldLabel className="text-foreground">Sync Timeline Frame</FieldLabel>
              <Switch
                checked={syncTimelineFrame}
                onCheckedChange={onToggleSyncTimelineFrame}
                aria-label="Sync preview frame with timeline"
              />
            </Field>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};
