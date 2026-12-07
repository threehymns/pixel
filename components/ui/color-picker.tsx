import * as React from "react";
import {
  ColorPicker as PrimitiveColorPicker,
  ColorPickerArea as PrimitiveColorPickerArea,
  ColorPickerAreaCanvas as PrimitiveColorPickerAreaCanvas,
  ColorPickerAreaThumb as PrimitiveColorPickerAreaThumb,
  ColorPickerChannelInput as PrimitiveColorPickerChannelInput,
  ColorPickerEyeDropper as PrimitiveColorPickerEyeDropper,
  ColorPickerInput as PrimitiveColorPickerInput,
  ColorPickerSlider as PrimitiveColorPickerSlider,
  ColorPickerSliderThumb as PrimitiveColorPickerSliderThumb,
  ColorPickerSwatch as PrimitiveColorPickerSwatch,
  ColorPickerSwatchItem as PrimitiveColorPickerSwatchItem,
  ColorPickerSwatches as PrimitiveColorPickerSwatches,
  createColorPickerController,
  type ColorChannel,
  type ColorPickerSpace,
} from "@ui-sdk/react/color-picker";
import { Check, Copy, Pipette, Plus, Sparkles } from "../Icons";
import { Button, IconButton } from "./button";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "./segmented-control";
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "./tabs";
import { cn } from "../../lib/utils";
import {
  findExactOrNearestPaletteMatch,
  generateColorHarmonies,
  generateHueShiftedRamp,
  normalizeHex,
} from "../../utils/paletteUtils";
import { recordRecentColor, useRecentColors } from "../../hooks/useRecentColors";
import type { ColorMode } from "../../types";

type ChannelDescriptor = {
  channel: ColorChannel;
  shortLabel: string;
  ariaLabel: string;
};

const SPACE_CHANNELS: Record<ColorPickerSpace, readonly ChannelDescriptor[]> = {
  hsv: [
    { channel: "hue", shortLabel: "H", ariaLabel: "Hue" },
    { channel: "saturation", shortLabel: "S", ariaLabel: "Saturation" },
    { channel: "brightness", shortLabel: "V", ariaLabel: "Brightness" },
  ],
  hsl: [
    { channel: "hue", shortLabel: "H", ariaLabel: "Hue" },
    { channel: "saturation", shortLabel: "S", ariaLabel: "Saturation" },
    { channel: "lightness", shortLabel: "L", ariaLabel: "Lightness" },
  ],
  srgb: [
    { channel: "red", shortLabel: "R", ariaLabel: "Red" },
    { channel: "green", shortLabel: "G", ariaLabel: "Green" },
    { channel: "blue", shortLabel: "B", ariaLabel: "Blue" },
  ],
  oklch: [
    { channel: "lightness", shortLabel: "L", ariaLabel: "OKLCH Lightness" },
    { channel: "chroma", shortLabel: "C", ariaLabel: "OKLCH Chroma" },
    { channel: "hue", shortLabel: "H", ariaLabel: "OKLCH Hue" },
  ],
};

function dedupeHexColors(colors: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const color of colors) {
    const normalized = normalizeHex(color);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  return out;
}

export interface StudioColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
  onCommit?: (hex: string) => void;
  originalColor?: string;
  presets?: string[];
  palette?: string[];
  colorMode?: ColorMode;
  onAddToPalette?: (hex: string) => void;
  onSetShadingRamp?: (colors: string[]) => void;
  showChannels?: boolean;
  showSpaces?: boolean;
  showHarmonies?: boolean;
  "aria-label"?: string;
  className?: string;
}

const StudioColorPicker: React.FC<StudioColorPickerProps> = ({
  value,
  onChange,
  onCommit,
  originalColor,
  presets,
  palette,
  colorMode,
  onAddToPalette,
  onSetShadingRamp,
  showChannels = true,
  showSpaces = true,
  showHarmonies = true,
  "aria-label": ariaLabel = "Color picker",
  className,
}) => {
  const [space, setSpace] = React.useState<ColorPickerSpace>("hsv");
  const [copied, setCopied] = React.useState(false);
  const initialColorRef = React.useRef<string>(
    normalizeHex(originalColor ?? value) ?? "#000000"
  );
  const recentColors = useRecentColors();

  React.useEffect(() => {
    if (originalColor) {
      initialColorRef.current = normalizeHex(originalColor) ?? initialColorRef.current;
    }
  }, [originalColor]);

  const normalizedValue = normalizeHex(value) ?? "#000000";
  const beforeColor = originalColor
    ? normalizeHex(originalColor) ?? initialColorRef.current
    : initialColorRef.current;
  const hasChanged = beforeColor !== normalizedValue;

  const indexedMatch = React.useMemo(() => {
    if (colorMode !== "indexed" || !palette || palette.length === 0) return null;
    return findExactOrNearestPaletteMatch(normalizedValue, palette);
  }, [colorMode, palette, normalizedValue]);

  const harmonies = React.useMemo(
    () => (showHarmonies ? generateColorHarmonies(normalizedValue) : null),
    [showHarmonies, normalizedValue]
  );

  const hueRamp = React.useMemo(
    () => (showHarmonies ? dedupeHexColors(generateHueShiftedRamp(normalizedValue, 7)) : []),
    [showHarmonies, normalizedValue]
  );

  const uniquePaletteSwatches = React.useMemo(
    () => dedupeHexColors(palette && palette.length > 0 ? palette : presets ?? []),
    [palette, presets]
  );

  const handleCopyHex = React.useCallback(() => {
    const hex = normalizedValue.toUpperCase();
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(hex).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  }, [normalizedValue]);

  const handleCommit = React.useCallback(
    (next: string) => {
      recordRecentColor(next);
      onCommit?.(next);
    },
    [onCommit]
  );

  const handleRevert = React.useCallback(() => {
    onChange(beforeColor);
    handleCommit(beforeColor);
  }, [beforeColor, handleCommit, onChange]);

  const channels = SPACE_CHANNELS[space];
  const needsCanvas = space === "oklch" || space === "srgb";

  return (
    <PrimitiveColorPicker
      aria-label={ariaLabel}
      space={space}
      format="hex"
      value={normalizedValue}
      onValueChange={(next) => onChange(next)}
      onValueCommit={handleCommit}
      className={cn("flex flex-col gap-2.5 select-none", className)}
    >
      {showSpaces && (
        <SegmentedControl<ColorPickerSpace>
          aria-label="Color space"
          value={space}
          onValueChange={(next) => {
            if (next) setSpace(next);
          }}
          className="h-7"
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="hsv" className="px-1.5 py-0.5 text-[10px] font-semibold">
            HSV
          </SegmentedControlItem>
          <SegmentedControlItem value="hsl" className="px-1.5 py-0.5 text-[10px] font-semibold">
            HSL
          </SegmentedControlItem>
          <SegmentedControlItem value="srgb" className="px-1.5 py-0.5 text-[10px] font-semibold">
            RGB
          </SegmentedControlItem>
          <SegmentedControlItem value="oklch" className="px-1.5 py-0.5 text-[10px] font-semibold">
            OKLCH
          </SegmentedControlItem>
        </SegmentedControl>
      )}

      <PrimitiveColorPickerArea
        className="relative h-36 w-full cursor-crosshair overflow-hidden rounded-md border border-border-strong bg-muted/40 touch-none"
        style={needsCanvas ? undefined : { background: "var(--color-area-background)" }}
      >
        {needsCanvas && (
          <PrimitiveColorPickerAreaCanvas className="pointer-events-none absolute inset-0 h-full w-full" />
        )}
        <PrimitiveColorPickerAreaThumb
          className="h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.75)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[out-of-gamut]:border-amber-300"
          style={{ background: "var(--color-picker-color)" }}
        />
      </PrimitiveColorPickerArea>

      {showChannels ? (
        <div className="flex flex-col gap-1.5">
          {channels.map(({ channel, shortLabel, ariaLabel: channelAriaLabel }) => (
            <div key={`${space}-${channel}`} className="flex items-center gap-1.5">
              <span className="w-3.5 shrink-0 text-[10px] font-semibold text-muted-foreground text-center">
                {shortLabel}
              </span>
              <PrimitiveColorPickerSlider
                channel={channel}
                className="relative h-3 flex-1 cursor-pointer rounded-full border border-border touch-none"
                style={{ background: "var(--color-slider-background)" }}
              >
                <PrimitiveColorPickerSliderThumb
                  className="top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.7)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ background: "var(--color-picker-color)" }}
                />
              </PrimitiveColorPickerSlider>
              <PrimitiveColorPickerChannelInput
                channel={channel}
                aria-label={channelAriaLabel}
                className="h-6 w-12 shrink-0 rounded-sm border border-input bg-background px-1 text-right font-mono text-[11px] tabular-nums text-foreground outline-none transition-colors hover:border-border-strong focus-visible:border-primary focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>
          ))}
        </div>
      ) : (
        <PrimitiveColorPickerSlider
          channel="hue"
          className="relative h-3 w-full cursor-pointer rounded-full border border-border touch-none"
          style={{ background: "var(--color-slider-background)" }}
        >
          <PrimitiveColorPickerSliderThumb
            className="top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.65)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={{ background: "var(--color-picker-color)" }}
          />
        </PrimitiveColorPickerSlider>
      )}

      <div className="flex items-center gap-1.5">
        <div
          className="flex h-7 w-11 shrink-0 overflow-hidden rounded-md border border-border-strong shadow-inner"
          title={hasChanged ? `Click left half to revert to ${beforeColor.toUpperCase()}` : beforeColor.toUpperCase()}
        >
          <Button
            variant="ghost"
            size="xs"
            onClick={handleRevert}
            disabled={!hasChanged}
            aria-label={`Revert to original color ${beforeColor.toUpperCase()}`}
            className="h-full w-1/2 rounded-none border-0 p-0 opacity-100 disabled:opacity-100 hover:brightness-110"
            style={{ backgroundColor: beforeColor }}
          />
          <PrimitiveColorPickerSwatch
            className="h-full w-1/2"
            style={{ background: "var(--color-picker-color)" }}
          />
        </div>
        <PrimitiveColorPickerInput
          aria-label="Color value (hex or CSS)"
          className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 font-mono text-xs uppercase tabular-nums text-foreground outline-none transition-colors hover:border-border-strong focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/40"
        />
        <IconButton
          variant="outline"
          size="sm"
          onClick={handleCopyHex}
          aria-label="Copy hex color"
          title="Copy hex color"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </IconButton>
        <PrimitiveColorPickerEyeDropper
          aria-label="Pick color from screen"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-input bg-secondary text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[unsupported]:hidden cursor-pointer"
        >
          <Pipette className="h-3.5 w-3.5" />
        </PrimitiveColorPickerEyeDropper>
      </div>

      {indexedMatch && indexedMatch.exactIndex === -1 && indexedMatch.nearestHex && (
        <div className="flex items-center justify-between gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="h-3.5 w-3.5 shrink-0 rounded-xs border border-border-strong"
              style={{ backgroundColor: indexedMatch.nearestHex }}
              title={`Nearest indexed swatch #${indexedMatch.nearestIndex}: ${indexedMatch.nearestHex.toUpperCase()}`}
            />
            <span className="truncate">
              Indexed snaps to <span className="font-mono font-semibold">#{indexedMatch.nearestIndex}</span>
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                if (!indexedMatch.nearestHex) return;
                onChange(indexedMatch.nearestHex);
                handleCommit(indexedMatch.nearestHex);
              }}
              aria-label={`Snap to nearest palette color #${indexedMatch.nearestIndex}`}
              className="h-5 px-1.5 text-[10px] text-amber-100 hover:bg-amber-500/20"
            >
              Snap
            </Button>
            {onAddToPalette && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => onAddToPalette(normalizedValue)}
                aria-label="Add current color to document palette"
                className="h-5 px-1.5 text-[10px]"
              >
                <Plus className="h-2.5 w-2.5" />
                Add
              </Button>
            )}
          </div>
        </div>
      )}

      {(showHarmonies || uniquePaletteSwatches.length > 0 || recentColors.length > 0) && (
        <Tabs
          defaultValue={showHarmonies ? "harmonies" : "palette"}
          className="pt-1 border-t border-border"
        >
          <TabsList className="h-7 gap-0">
            {showHarmonies && (
              <TabsTab value="harmonies" className="px-2 py-1 text-[10px]">
                Harmonies
              </TabsTab>
            )}
            <TabsTab value="palette" className="px-2 py-1 text-[10px]">
              Palette
            </TabsTab>
            <TabsTab value="recent" className="px-2 py-1 text-[10px]">
              Recent
            </TabsTab>
            <TabsIndicator />
          </TabsList>

          {showHarmonies && harmonies && (
            <TabsPanel value="harmonies" className="pt-2 flex flex-col gap-2">
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-medium text-muted-foreground">
                    Hue-Shifted Ramp
                  </span>
                  {onSetShadingRamp && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => onSetShadingRamp(hueRamp)}
                      aria-label="Use hue-shifted ramp as shading ink"
                      className="h-5 px-1.5 text-[10px] text-primary hover:text-primary"
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      Use Ramp
                    </Button>
                  )}
                </div>
                <PrimitiveColorPickerSwatches
                  aria-label="Hue-shifted shading ramp"
                  className="grid grid-cols-7 gap-1"
                >
                  {hueRamp.map((swatch) => (
                    <PrimitiveColorPickerSwatchItem
                      key={swatch}
                      value={swatch}
                      className="h-5 w-full rounded-xs border border-border-strong transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[selected]:ring-2 data-[selected]:ring-foreground cursor-pointer"
                      style={{ background: "var(--color-picker-color)" }}
                    />
                  ))}
                </PrimitiveColorPickerSwatches>
              </div>

              <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
                {(
                  [
                    { label: "Comp", colors: dedupeHexColors(harmonies.complementary) },
                    { label: "Analog", colors: dedupeHexColors(harmonies.analogous) },
                    { label: "Triad", colors: dedupeHexColors(harmonies.triadic) },
                    { label: "Split", colors: dedupeHexColors(harmonies.splitComplementary) },
                  ] as const
                ).map(({ label, colors }) => (
                  <div key={label} className="flex flex-col gap-0.5">
                    <span className="text-[9px] uppercase tracking-wider text-muted-foreground">
                      {label}
                    </span>
                    <PrimitiveColorPickerSwatches
                      aria-label={`${label} harmony colors`}
                      className="flex items-center gap-1"
                    >
                      {colors.map((swatch) => (
                        <PrimitiveColorPickerSwatchItem
                          key={swatch}
                          value={swatch}
                          className="h-4 flex-1 rounded-xs border border-border-strong transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[selected]:ring-2 data-[selected]:ring-foreground cursor-pointer"
                          style={{ background: "var(--color-picker-color)" }}
                        />
                      ))}
                    </PrimitiveColorPickerSwatches>
                  </div>
                ))}
              </div>
            </TabsPanel>
          )}

          <TabsPanel value="palette" className="pt-2">
            {uniquePaletteSwatches.length > 0 ? (
              <PrimitiveColorPickerSwatches
                aria-label="Document palette swatches"
                className="flex max-h-24 flex-wrap items-center gap-1 overflow-y-auto pr-0.5"
              >
                {uniquePaletteSwatches.map((swatch) => (
                  <PrimitiveColorPickerSwatchItem
                    key={swatch}
                    value={swatch}
                    className="h-5 w-5 rounded-xs border border-border-strong transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[selected]:ring-2 data-[selected]:ring-foreground data-[selected]:ring-offset-1 data-[selected]:ring-offset-popover cursor-pointer"
                    style={{ background: "var(--color-picker-color)" }}
                  />
                ))}
              </PrimitiveColorPickerSwatches>
            ) : (
              <p className="py-2 text-center text-[10px] text-muted-foreground">
                No swatches in palette.
              </p>
            )}
          </TabsPanel>

          <TabsPanel value="recent" className="pt-2">
            {recentColors.length > 0 ? (
              <PrimitiveColorPickerSwatches
                aria-label="Recent colors"
                className="flex flex-wrap items-center gap-1"
              >
                {recentColors.map((swatch) => (
                  <PrimitiveColorPickerSwatchItem
                    key={swatch}
                    value={swatch}
                    className="h-5 w-5 rounded-xs border border-border-strong transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[selected]:ring-2 data-[selected]:ring-foreground data-[selected]:ring-offset-1 data-[selected]:ring-offset-popover cursor-pointer"
                    style={{ background: "var(--color-picker-color)" }}
                  />
                ))}
              </PrimitiveColorPickerSwatches>
            ) : (
              <p className="py-2 text-center text-[10px] text-muted-foreground">
                Picked colors appear here.
              </p>
            )}
          </TabsPanel>
        </Tabs>
      )}
    </PrimitiveColorPicker>
  );
};

export interface ColorSwatchFieldProps {
  value: string;
  onChange: (hex: string) => void;
  presets?: string[];
  palette?: string[];
  label?: string;
  className?: string;
  disabled?: boolean;
}

const ColorSwatchField: React.FC<ColorSwatchFieldProps> = ({
  value,
  onChange,
  presets,
  palette,
  label = "Choose color",
  className,
  disabled = false,
}) => (
  <Popover>
    <PopoverTrigger
      render={
        <Button
          variant="outline"
          size="md"
          disabled={disabled}
          aria-label={label}
          className={cn(
            "justify-start gap-2 px-2 font-mono text-xs uppercase tabular-nums",
            className
          )}
        />
      }
    >
      <span
        className="h-4 w-4 shrink-0 rounded-sm border border-border-strong shadow-inner"
        style={{ backgroundColor: value }}
      />
      <span className="truncate">{value}</span>
    </PopoverTrigger>
    <PopoverContent className="w-64 p-3" align="start">
      <StudioColorPicker
        value={value}
        onChange={onChange}
        presets={presets}
        palette={palette}
        showHarmonies={false}
        aria-label={label}
      />
    </PopoverContent>
  </Popover>
);

export {
  ColorSwatchField,
  PrimitiveColorPicker as ColorPicker,
  StudioColorPicker,
  createColorPickerController,
};
