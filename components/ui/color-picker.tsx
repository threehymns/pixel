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
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import { toast } from "./toast";
import { cn } from "../../lib/utils";
import {
  findExactOrNearestPaletteMatch,
  generateColorHarmonies,
  normalizeHex,
} from "../../utils/paletteUtils";
import { recordRecentColor, useRecentColors } from "../../hooks/useRecentColors";
import type { ColorMode } from "../../types";

type ChannelDescriptor = {
  channel: ColorChannel;
  shortLabel: string;
  ariaLabel: string;
  unit?: string;
};

const SPACE_CHANNELS: Record<ColorPickerSpace, readonly ChannelDescriptor[]> = {
  hsv: [
    { channel: "hue", shortLabel: "H", ariaLabel: "Hue (degrees)", unit: "°" },
    { channel: "saturation", shortLabel: "S", ariaLabel: "Saturation (percent)", unit: "%" },
    { channel: "brightness", shortLabel: "V", ariaLabel: "Brightness (percent)", unit: "%" },
  ],
  hsl: [
    { channel: "hue", shortLabel: "H", ariaLabel: "Hue (degrees)", unit: "°" },
    { channel: "saturation", shortLabel: "S", ariaLabel: "Saturation (percent)", unit: "%" },
    { channel: "lightness", shortLabel: "L", ariaLabel: "Lightness (percent)", unit: "%" },
  ],
  srgb: [
    { channel: "red", shortLabel: "R", ariaLabel: "Red (0 to 255)" },
    { channel: "green", shortLabel: "G", ariaLabel: "Green (0 to 255)" },
    { channel: "blue", shortLabel: "B", ariaLabel: "Blue (0 to 255)" },
  ],
  oklch: [
    { channel: "lightness", shortLabel: "L", ariaLabel: "OKLCH Lightness (percent)", unit: "%" },
    { channel: "chroma", shortLabel: "C", ariaLabel: "OKLCH Chroma" },
    { channel: "hue", shortLabel: "H", ariaLabel: "OKLCH Hue (degrees)", unit: "°" },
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
  const copyTimerRef = React.useRef<number | null>(null);

  const normalizedValue = normalizeHex(value) ?? "#000000";
  const normalizedOriginal = originalColor ? normalizeHex(originalColor) : null;

  // Snapshot initial color in state (never read a ref during render so React Compiler optimizes cleanly).
  const [initialFallback, setInitialFallback] = React.useState(
    () => normalizedOriginal ?? normalizedValue
  );
  const [trackedOriginal, setTrackedOriginal] = React.useState(normalizedOriginal);
  if (normalizedOriginal !== trackedOriginal) {
    setTrackedOriginal(normalizedOriginal);
    if (normalizedOriginal) {
      setInitialFallback(normalizedOriginal);
    }
  }

  const recentColors = useRecentColors();

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const beforeColor = normalizedOriginal ?? initialFallback;
  const hasChanged = beforeColor !== normalizedValue;

  const indexedMatch =
    colorMode === "indexed" && palette && palette.length > 0
      ? findExactOrNearestPaletteMatch(normalizedValue, palette)
      : null;

  const harmonies = showHarmonies ? generateColorHarmonies(normalizedValue) : null;
  const hueRamp = harmonies ? dedupeHexColors(harmonies.shades) : [];

  const uniquePaletteSwatches = dedupeHexColors(
    palette && palette.length > 0 ? palette : presets ?? []
  );

  const isAlreadyInPalette =
    uniquePaletteSwatches.includes(normalizedValue);

  const handleCopyHex = () => {
    const hex = normalizedValue.toUpperCase();
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(hex).catch(() => {});
    }
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopied(false);
    }, 1200);
  };

  const handleCommit = (next: string) => {
    recordRecentColor(next);
    onCommit?.(next);
  };

  const handleRevert = () => {
    onChange(beforeColor);
    handleCommit(beforeColor);
  };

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
      className={cn("group flex flex-col gap-2.5 select-none", className)}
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
          <SegmentedControlItem value="hsv" className="h-full px-1.5 py-0 text-[11px] font-semibold">
            HSV
          </SegmentedControlItem>
          <SegmentedControlItem value="hsl" className="h-full px-1.5 py-0 text-[11px] font-semibold">
            HSL
          </SegmentedControlItem>
          <SegmentedControlItem value="srgb" className="h-full px-1.5 py-0 text-[11px] font-semibold">
            RGB
          </SegmentedControlItem>
          <SegmentedControlItem value="oklch" className="h-full px-1.5 py-0 text-[11px] font-semibold">
            OKLCH
          </SegmentedControlItem>
        </SegmentedControl>
      )}

      <div className="relative">
        <PrimitiveColorPickerArea
          className={cn(
            "relative h-36 w-full cursor-crosshair overflow-hidden rounded-md border border-border-strong touch-none",
            needsCanvas ? "checkerboard-alpha" : "bg-muted/40"
          )}
          style={needsCanvas ? undefined : { background: "var(--color-area-background)" }}
        >
          {needsCanvas && (
            <PrimitiveColorPickerAreaCanvas className="pointer-events-none absolute inset-0 h-full w-full" />
          )}
          <PrimitiveColorPickerAreaThumb
            className="h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.75),0_1px_3px_rgba(0,0,0,0.5)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[out-of-gamut]:border-warning"
            style={{ background: "var(--color-picker-color)" }}
          />
        </PrimitiveColorPickerArea>

        <span
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute top-1.5 right-1.5 hidden items-center rounded bg-background/90 px-1.5 py-0.5 text-[10px] font-medium text-warning shadow-sm ring-1 ring-warning/40 group-data-[out-of-gamut]:inline-flex"
        >
          Clipped to sRGB
        </span>
      </div>

      {showChannels ? (
        <div className="flex flex-col gap-1.5">
          {channels.map(({ channel, shortLabel, ariaLabel: channelAriaLabel, unit }) => (
            <div key={`${space}-${channel}`} className="flex items-center gap-1.5">
              <span className="w-3.5 shrink-0 text-center text-[11px] font-semibold text-muted-foreground">
                {shortLabel}
              </span>
              <PrimitiveColorPickerSlider
                channel={channel}
                className="relative h-3.5 flex-1 cursor-pointer rounded-full border border-border-strong shadow-[inset_0_0_0_1px_rgba(0,0,0,0.22)] touch-none"
                style={{ background: "var(--color-slider-background)" }}
              >
                <PrimitiveColorPickerSliderThumb
                  className="top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.7),0_1px_2px_rgba(0,0,0,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ background: "var(--color-picker-color)" }}
                />
              </PrimitiveColorPickerSlider>
              <div className="relative flex w-14 shrink-0 items-center">
                <PrimitiveColorPickerChannelInput
                  channel={channel}
                  aria-label={channelAriaLabel}
                  className={cn(
                    "h-6 w-full rounded-sm border border-input bg-background px-1.5 text-right font-mono text-[11px] tabular-nums text-foreground outline-none transition-colors hover:border-border-strong focus-visible:border-primary focus-visible:ring-1 focus-visible:ring-ring",
                    unit && "pr-4"
                  )}
                />
                {unit && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-1.5 font-mono text-[10px] text-muted-foreground"
                  >
                    {unit}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <PrimitiveColorPickerSlider
          channel="hue"
          className="relative h-3.5 w-full cursor-pointer rounded-full border border-border-strong shadow-[inset_0_0_0_1px_rgba(0,0,0,0.22)] touch-none"
          style={{ background: "var(--color-slider-background)" }}
        >
          <PrimitiveColorPickerSliderThumb
            className="top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.65),0_1px_2px_rgba(0,0,0,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={{ background: "var(--color-picker-color)" }}
          />
        </PrimitiveColorPickerSlider>
      )}

      <div className="flex items-center gap-1.5">
        <Tooltip delay={400}>
          <TooltipTrigger
            render={
              <div className="flex h-7 w-12 shrink-0 overflow-hidden rounded-md border border-border-strong shadow-[inset_0_0_0_1px_rgba(0,0,0,0.3)]" />
            }
          >
            <Button
              variant="ghost"
              size="xs"
              onClick={handleRevert}
              disabled={!hasChanged}
              aria-label={`Revert to original color ${beforeColor.toUpperCase()}`}
              className="h-full w-1/2 min-w-0 rounded-none border-0 border-r border-black/25 p-0 opacity-100 disabled:opacity-100 hover:brightness-110"
              style={{ backgroundColor: beforeColor }}
            />
            <PrimitiveColorPickerSwatch
              className="h-full w-1/2"
              style={{ background: "var(--color-picker-color)" }}
            />
          </TooltipTrigger>
          <TooltipContent side="top">
            {hasChanged
              ? `Before ${beforeColor.toUpperCase()} (click left to revert) · New ${normalizedValue.toUpperCase()}`
              : `Current ${normalizedValue.toUpperCase()}`}
          </TooltipContent>
        </Tooltip>

        <PrimitiveColorPickerInput
          aria-label="Color value (hex or CSS)"
          className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 font-mono text-xs uppercase tabular-nums text-foreground outline-none transition-colors hover:border-border-strong focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/40"
        />

        <Tooltip delay={400}>
          <TooltipTrigger
            render={
              <IconButton
                variant="outline"
                size="sm"
                onClick={handleCopyHex}
                aria-label={copied ? "Copied hex color" : "Copy hex color"}
              />
            }
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </TooltipTrigger>
          <TooltipContent side="top">{copied ? "Copied!" : "Copy Hex"}</TooltipContent>
        </Tooltip>

        {onAddToPalette && colorMode !== "indexed" && (
          <Tooltip delay={400}>
            <TooltipTrigger
              render={
                <IconButton
                  variant="outline"
                  size="sm"
                  disabled={isAlreadyInPalette}
                  onClick={() => {
                    onAddToPalette(normalizedValue);
                    toast.success(`Added ${normalizedValue.toUpperCase()} to palette`);
                  }}
                  aria-label={
                    isAlreadyInPalette
                      ? "Color already in palette"
                      : "Add current color to palette"
                  }
                />
              }
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="top">
              {isAlreadyInPalette ? "Already in Palette" : "Add to Palette"}
            </TooltipContent>
          </Tooltip>
        )}

        <Tooltip delay={400}>
          <TooltipTrigger
            render={
              <PrimitiveColorPickerEyeDropper
                aria-label="Pick color from screen"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-input bg-secondary text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[unsupported]:hidden cursor-pointer"
              />
            }
          >
            <Pipette className="h-3.5 w-3.5" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent side="top">Pick from Screen</TooltipContent>
        </Tooltip>
      </div>

      {indexedMatch && indexedMatch.exactIndex === -1 && indexedMatch.nearestHex && (
        <div className="flex items-center justify-between gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2 py-1.5 text-[11px] text-warning">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className="h-3.5 w-3.5 shrink-0 rounded-xs border border-border-strong shadow-[inset_0_0_0_1px_rgba(0,0,0,0.25)]"
              style={{ backgroundColor: indexedMatch.nearestHex }}
              title={`Nearest indexed swatch #${indexedMatch.nearestIndex}: ${indexedMatch.nearestHex.toUpperCase()}`}
            />
            <span className="truncate">
              Snaps to <span className="font-mono font-semibold">#{indexedMatch.nearestIndex}</span>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                if (!indexedMatch.nearestHex) return;
                onChange(indexedMatch.nearestHex);
                handleCommit(indexedMatch.nearestHex);
              }}
              aria-label={`Snap to nearest palette color #${indexedMatch.nearestIndex}`}
              className="h-5 px-1.5 text-[11px] text-warning hover:bg-warning/20 hover:text-warning"
            >
              Snap
            </Button>
            {onAddToPalette && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => onAddToPalette(normalizedValue)}
                aria-label="Add current color to document palette"
                className="h-5 px-1.5 text-[11px]"
              >
                <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                Add
              </Button>
            )}
          </div>
        </div>
      )}

      {(showHarmonies || uniquePaletteSwatches.length > 0 || recentColors.length > 0) && (
        <Tabs
          defaultValue={showHarmonies ? "harmonies" : "palette"}
          className="border-t border-border pt-1"
        >
          <TabsList className="h-7 gap-0">
            {showHarmonies && (
              <TabsTab value="harmonies" className="px-2 py-1 text-[11px]">
                Harmonies
              </TabsTab>
            )}
            <TabsTab value="palette" className="px-2 py-1 text-[11px]">
              Palette
            </TabsTab>
            <TabsTab value="recent" className="px-2 py-1 text-[11px]">
              Recent
            </TabsTab>
            <TabsIndicator />
          </TabsList>

          {showHarmonies && harmonies && (
            <TabsPanel value="harmonies" className="flex flex-col gap-2 pt-2">
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Hue-Shifted Ramp
                  </span>
                  {onSetShadingRamp && hueRamp.length > 1 && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        onSetShadingRamp(hueRamp);
                        toast.success(`Loaded ${hueRamp.length}-stop shading ramp`);
                      }}
                      aria-label="Use hue-shifted ramp as shading ink"
                      className="h-5 px-1.5 text-[11px] text-primary hover:text-primary"
                    >
                      <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                      Use Ramp
                    </Button>
                  )}
                </div>
                <PrimitiveColorPickerSwatches
                  aria-label="Hue-shifted shading ramp"
                  className="flex items-center gap-1"
                >
                  {hueRamp.map((swatch) => (
                    <PrimitiveColorPickerSwatchItem
                      key={swatch}
                      value={swatch}
                      className="h-5 flex-1 rounded-xs border border-white/15 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.22)] transition-transform hover:scale-105 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[selected]:z-10 data-[selected]:ring-2 data-[selected]:ring-foreground cursor-pointer"
                      style={{ background: "var(--color-picker-color)" }}
                    />
                  ))}
                </PrimitiveColorPickerSwatches>
              </div>

              <div className="grid grid-cols-2 gap-x-2.5 gap-y-2">
                {(
                  [
                    { label: "Complementary", colors: dedupeHexColors(harmonies.complementary) },
                    { label: "Analogous", colors: dedupeHexColors(harmonies.analogous) },
                    { label: "Triadic", colors: dedupeHexColors(harmonies.triadic) },
                    { label: "Split Comp", colors: dedupeHexColors(harmonies.splitComplementary) },
                  ] as const
                ).map(({ label, colors }) => (
                  <div key={label} className="flex flex-col gap-1">
                    <span className="text-[10px] font-medium text-muted-foreground">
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
                          className="h-4 flex-1 rounded-xs border border-white/15 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.22)] transition-transform hover:scale-105 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[selected]:z-10 data-[selected]:ring-2 data-[selected]:ring-foreground cursor-pointer"
                          style={{ background: "var(--color-picker-color)" }}
                        />
                      ))}
                    </PrimitiveColorPickerSwatches>
                  </div>
                ))}
              </div>
            </TabsPanel>
          )}

          <TabsPanel value="palette" className="pt-1.5">
            {uniquePaletteSwatches.length > 0 ? (
              <PrimitiveColorPickerSwatches
                aria-label="Document palette swatches"
                className="flex max-h-24 flex-wrap items-center gap-1 overflow-y-auto p-1"
              >
                {uniquePaletteSwatches.map((swatch) => (
                  <PrimitiveColorPickerSwatchItem
                    key={swatch}
                    value={swatch}
                    className="h-5 w-5 rounded-xs border border-white/15 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.22)] transition-transform hover:z-10 hover:scale-110 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[selected]:z-10 data-[selected]:ring-2 data-[selected]:ring-foreground data-[selected]:ring-offset-1 data-[selected]:ring-offset-popover cursor-pointer"
                    style={{ background: "var(--color-picker-color)" }}
                  />
                ))}
              </PrimitiveColorPickerSwatches>
            ) : (
              <p className="py-2 text-center text-[11px] text-muted-foreground">
                No swatches in palette.
              </p>
            )}
          </TabsPanel>

          <TabsPanel value="recent" className="pt-1.5">
            {recentColors.length > 0 ? (
              <PrimitiveColorPickerSwatches
                aria-label="Recent colors"
                className="flex flex-wrap items-center gap-1 p-1"
              >
                {recentColors.map((swatch) => (
                  <PrimitiveColorPickerSwatchItem
                    key={swatch}
                    value={swatch}
                    className="h-5 w-5 rounded-xs border border-white/15 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.22)] transition-transform hover:z-10 hover:scale-110 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[selected]:z-10 data-[selected]:ring-2 data-[selected]:ring-foreground data-[selected]:ring-offset-1 data-[selected]:ring-offset-popover cursor-pointer"
                    style={{ background: "var(--color-picker-color)" }}
                  />
                ))}
              </PrimitiveColorPickerSwatches>
            ) : (
              <p className="py-2 text-center text-[11px] text-muted-foreground">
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
        className="h-4 w-4 shrink-0 rounded-sm border border-border-strong shadow-[inset_0_0_0_1px_rgba(0,0,0,0.25)]"
        style={{ backgroundColor: value }}
      />
      <span className="truncate">{value}</span>
    </PopoverTrigger>
    <PopoverContent className="w-[280px] p-3" align="start">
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
