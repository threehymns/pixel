import React, { useState } from 'react';
import { ProjectState } from '../../types';
import {
  ExportAreaMode,
  ExportFormat,
  ExportFrameScope,
  ExportLayerScope,
  ExportResamplingMode,
  GifTimingMode,
  PixelBounds,
  SpriteSheetJsonFormat,
  SpriteSheetLayout,
  SpriteSheetLayoutMode,
  formatBytes,
} from '../../utils/exportUtils';
import { formatDurationCompact } from '../../utils/timelineUtils';
import {
  AlertCircle,
  Check,
  Copy,
  FileCode,
  Plus,
  Sparkles,
  Trash2,
} from '../Icons';
import { Button, IconButton } from '../ui/button';
import { ColorSwatchField } from '../ui/color-picker';
import { Field, FieldDescription, FieldLabel } from '../ui/field';
import { Input, InputGroup } from '../ui/input';
import { StudioNumberInput } from '../ui/number-input';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '../ui/segmented-control';
import { StudioSelect, StudioSelectOption } from '../ui/select';
import { Separator } from '../ui/separator';
import { CustomSlider } from '../ui/slider';
import { Switch } from '../ui/switch';
import { Toggle, ToggleGroup } from '../ui/toggle';
import { ExportPreset } from './exportPresets';

const SCALE_PRESETS = [1, 2, 4, 8, 16, 32] as const;
const FPS_PRESETS = [6, 8, 12, 15, 24, 30] as const;
const SPEED_PRESETS = [0.5, 1, 1.5, 2] as const;
const QUICK_BG_COLORS = [
  { hex: '#000000', name: 'Black' },
  { hex: '#18181b', name: 'Studio Zinc' },
  { hex: '#ffffff', name: 'White' },
  { hex: '#ff00ff', name: 'Magenta Key' },
  { hex: '#00ff00', name: 'Chroma Green' },
] as const;

export interface ExportSettingsPanelProps {
  state: ProjectState;
  format: ExportFormat;
  filename: string;
  onFilenameChange: (val: string) => void;
  resolvedFilename: string;
  presets: ExportPreset[];
  activePresetId: string;
  onApplyPreset: (presetId: string) => void;
  onSaveCustomPreset: (name: string) => void;
  onDeleteCustomPreset: (presetId: string) => void;
  scale: number;
  maxSafeScale: number;
  onScaleChange: (val: number) => void;
  resampling: ExportResamplingMode;
  onResamplingChange: (val: ExportResamplingMode) => void;
  layerScope: ExportLayerScope;
  onLayerScopeChange: (val: ExportLayerScope) => void;
  areaMode: ExportAreaMode;
  onAreaModeChange: (val: ExportAreaMode) => void;
  selectedSliceId: string;
  onSelectedSliceIdChange: (val: string) => void;
  frameScope: ExportFrameScope;
  onFrameScopeChange: (val: ExportFrameScope) => void;
  selectedTagId: string;
  onSelectedTagIdChange: (val: string) => void;
  singleFrameIndex: number;
  onSingleFrameIndexChange: (val: number) => void;
  includeFrameNumber: boolean;
  onIncludeFrameNumberChange: (val: boolean) => void;
  bgMode: 'transparent' | 'solid';
  onBgModeChange: (val: 'transparent' | 'solid') => void;
  bgColor: string;
  onBgColorChange: (val: string) => void;
  quality: number;
  onQualityChange: (val: number) => void;
  gifTimingMode: GifTimingMode;
  onGifTimingModeChange: (val: GifTimingMode) => void;
  gifFps: number;
  onGifFpsChange: (val: number) => void;
  gifSpeed: number;
  onGifSpeedChange: (val: number) => void;
  gifLoopMode: 'infinite' | 'once' | 'custom';
  onGifLoopModeChange: (val: 'infinite' | 'once' | 'custom') => void;
  gifCustomLoopCount: number;
  onGifCustomLoopCountChange: (val: number) => void;
  sheetLayout: SpriteSheetLayoutMode;
  onSheetLayoutChange: (val: SpriteSheetLayoutMode) => void;
  sheetColumns: number;
  onSheetColumnsChange: (val: number) => void;
  sheetRows: number;
  onSheetRowsChange: (val: number) => void;
  sheetPadding: number;
  onSheetPaddingChange: (val: number) => void;
  sheetSpacing: number;
  onSheetSpacingChange: (val: number) => void;
  sheetPowerOfTwo: boolean;
  onSheetPowerOfTwoChange: (val: boolean) => void;
  sheetIncludeJson: boolean;
  onSheetIncludeJsonChange: (val: boolean) => void;
  sheetJsonFormat: SpriteSheetJsonFormat;
  onSheetJsonFormatChange: (val: SpriteSheetJsonFormat) => void;
  sheetJsonBytes: number;
  onCopySheetJson: () => void;
  copiedJson: boolean;
  bounds: PixelBounds;
  sheetLayoutMetrics: SpriteSheetLayout;
  targetFrames: number[];
  totalGifDurationMs: number;
}

export const ExportSettingsPanel: React.FC<ExportSettingsPanelProps> = ({
  state,
  format,
  filename,
  onFilenameChange,
  resolvedFilename,
  presets,
  activePresetId,
  onApplyPreset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  scale,
  maxSafeScale,
  onScaleChange,
  resampling,
  onResamplingChange,
  layerScope,
  onLayerScopeChange,
  areaMode,
  onAreaModeChange,
  selectedSliceId,
  onSelectedSliceIdChange,
  frameScope,
  onFrameScopeChange,
  selectedTagId,
  onSelectedTagIdChange,
  singleFrameIndex,
  onSingleFrameIndexChange,
  includeFrameNumber,
  onIncludeFrameNumberChange,
  bgMode,
  onBgModeChange,
  bgColor,
  onBgColorChange,
  quality,
  onQualityChange,
  gifTimingMode,
  onGifTimingModeChange,
  gifFps,
  onGifFpsChange,
  gifSpeed,
  onGifSpeedChange,
  gifLoopMode,
  onGifLoopModeChange,
  gifCustomLoopCount,
  onGifCustomLoopCountChange,
  sheetLayout,
  onSheetLayoutChange,
  sheetColumns,
  onSheetColumnsChange,
  sheetRows,
  onSheetRowsChange,
  sheetPadding,
  onSheetPaddingChange,
  sheetSpacing,
  onSheetSpacingChange,
  sheetPowerOfTwo,
  onSheetPowerOfTwoChange,
  sheetIncludeJson,
  onSheetIncludeJsonChange,
  sheetJsonFormat,
  onSheetJsonFormatChange,
  sheetJsonBytes,
  onCopySheetJson,
  copiedJson,
  bounds,
  sheetLayoutMetrics,
  targetFrames,
  totalGifDurationMs,
}) => {
  const [presetPopoverOpen, setPresetPopoverOpen] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');

  const hasSelection = Boolean(state.selection && !state.selection.isEmpty);
  const slices = state.slices ?? [];
  const tags = state.tags ?? [];
  const hasMultipleSelectedLayers = state.selectedLayerIds.length > 1;
  const hasMultipleSelectedFrames = state.selectedFrameIndices.length > 1;
  const activePreset = presets.find((p) => p.id === activePresetId);
  const isCustomPresetActive = Boolean(activePreset && !activePreset.builtIn);

  const presetOptions: StudioSelectOption[] = [
    { value: 'custom', label: 'Custom settings' },
    ...presets.map((p) => ({
      value: p.id,
      label: p.builtIn ? p.name : `${p.name} (Saved)`,
    })),
  ];

  const areaOptions: StudioSelectOption<ExportAreaMode>[] = [
    { value: 'canvas', label: `Full Canvas (${state.width}×${state.height})` },
    { value: 'trim', label: 'Trim Transparent Borders' },
    {
      value: 'selection',
      label: hasSelection ? 'Active Selection Bounds' : 'Active Selection (none)',
      disabled: !hasSelection,
    },
    {
      value: 'slice',
      label: slices.length > 0 ? `Slice (${slices.length} available)` : 'Slice (none defined)',
      disabled: slices.length === 0,
    },
  ];

  const frameScopeOptions: StudioSelectOption<ExportFrameScope>[] = [
    { value: 'all', label: `All Frames (${state.frames.length})` },
    { value: 'current', label: `Current Frame (#${state.activeFrameIndex + 1})` },
    {
      value: 'selected',
      label: hasMultipleSelectedFrames
        ? `Selected Frames (${state.selectedFrameIndices.length})`
        : 'Selected Frames (select 2+ in timeline)',
      disabled: !hasMultipleSelectedFrames,
    },
    {
      value: 'tag',
      label: tags.length > 0 ? `Animation Tag (${tags.length})` : 'Animation Tag (none)',
      disabled: tags.length === 0,
    },
  ];

  const sheetLayoutOptions: StudioSelectOption<SpriteSheetLayoutMode>[] = [
    { value: 'horizontal', label: 'Horizontal Strip (1 Row)' },
    { value: 'vertical', label: 'Vertical Strip (1 Column)' },
    { value: 'columns', label: 'Grid by Columns' },
    { value: 'rows', label: 'Grid by Rows' },
    { value: 'packed', label: 'Compact Packed Grid' },
  ];

  const handleSavePreset = () => {
    const trimmed = newPresetName.trim();
    if (!trimmed) return;
    onSaveCustomPreset(trimmed);
    setNewPresetName('');
    setPresetPopoverOpen(false);
  };

  return (
    <div className="flex flex-col gap-4 pr-1">
      <div className="flex items-end gap-1.5">
        <Field className="min-w-0 flex-1">
          <FieldLabel>Export Preset</FieldLabel>
          <StudioSelect
            aria-label="Export preset"
            value={activePresetId}
            options={presetOptions}
            onValueChange={onApplyPreset}
          />
        </Field>
        <Popover open={presetPopoverOpen} onOpenChange={setPresetPopoverOpen}>
          <PopoverTrigger
            render={
              <IconButton
                variant="outline"
                size="md"
                aria-label="Save current export settings as preset"
                title="Save preset"
              />
            }
          >
            <Plus className="h-3.5 w-3.5" />
          </PopoverTrigger>
          <PopoverContent align="end" className="w-64 p-3">
            <div className="flex flex-col gap-2">
              <Field>
                <FieldLabel>Preset Name</FieldLabel>
                <Input
                  aria-label="New export preset name"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSavePreset();
                    }
                  }}
                  placeholder="e.g., Godot 2x Atlas"
                />
              </Field>
              <div className="flex justify-end gap-1.5">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setPresetPopoverOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="xs"
                  disabled={!newPresetName.trim()}
                  onClick={handleSavePreset}
                >
                  Save Preset
                </Button>
              </div>
            </div>
          </PopoverContent>
        </Popover>
        {isCustomPresetActive && (
          <IconButton
            variant="outline"
            size="md"
            aria-label="Delete saved export preset"
            title="Delete saved preset"
            onClick={() => onDeleteCustomPreset(activePresetId)}
          >
            <Trash2 className="h-3.5 w-3.5 text-destructive" />
          </IconButton>
        )}
      </div>

      <Field>
        <FieldLabel>File Name</FieldLabel>
        <InputGroup className="pr-2">
          <Input
            aria-label="Export file name"
            value={filename}
            onChange={(e) => onFilenameChange(e.target.value)}
            placeholder="pixel_art"
            className="h-full border-0 bg-transparent px-0 focus-visible:ring-0"
          />
          <span className="shrink-0 truncate max-w-[140px] font-mono text-[11px] text-muted-foreground">
            {resolvedFilename.slice(Math.max(0, resolvedFilename.lastIndexOf('.')))}
          </span>
        </InputGroup>
        <FieldDescription className="font-mono text-[10px] truncate">
          Output: {resolvedFilename}
          {format === 'spritesheet' && sheetIncludeJson
            ? ` + ${resolvedFilename.replace(/\.png$/i, '.json')}`
            : ''}
        </FieldDescription>
      </Field>

      {format === 'aseprite' ? (
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-3.5">
          <div className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <div className="space-y-1">
              <div className="text-xs font-semibold text-foreground">
                Native Aseprite Binary (.aseprite)
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Losslessly preserves layers, groups, blend modes, frame durations, palette,
                animation tags, slices, and pixel aspect ratio for round-trip editing in Aseprite.
              </p>
            </div>
          </div>
          <Separator />
          <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
            <div className="flex items-center justify-between rounded bg-background/70 px-2 py-1">
              <span className="text-muted-foreground">Canvas</span>
              <span className="text-foreground">
                {state.width}×{state.height}
              </span>
            </div>
            <div className="flex items-center justify-between rounded bg-background/70 px-2 py-1">
              <span className="text-muted-foreground">Mode</span>
              <span className="text-foreground uppercase">{state.colorMode}</span>
            </div>
            <div className="flex items-center justify-between rounded bg-background/70 px-2 py-1">
              <span className="text-muted-foreground">Layers</span>
              <span className="text-foreground">{state.layers.length}</span>
            </div>
            <div className="flex items-center justify-between rounded bg-background/70 px-2 py-1">
              <span className="text-muted-foreground">Frames / Tags</span>
              <span className="text-foreground">
                {state.frames.length} / {tags.length}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <>
          <Separator />

          <div className="flex flex-col gap-3">
            <Field>
              <FieldLabel>Layer Scope</FieldLabel>
              <SegmentedControl<ExportLayerScope>
                aria-label="Export layer scope"
                value={layerScope}
                onValueChange={(next) => next && onLayerScopeChange(next)}
              >
                <SegmentedControlIndicator />
                <SegmentedControlItem value="visible">Visible</SegmentedControlItem>
                <SegmentedControlItem value="active">Active Layer</SegmentedControlItem>
                <SegmentedControlItem value="selected" disabled={!hasMultipleSelectedLayers}>
                  Selected ({state.selectedLayerIds.length})
                </SegmentedControlItem>
              </SegmentedControl>
            </Field>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Field>
                <FieldLabel>Export Area</FieldLabel>
                <StudioSelect<ExportAreaMode>
                  aria-label="Export area mode"
                  value={areaMode}
                  options={areaOptions}
                  onValueChange={onAreaModeChange}
                />
              </Field>

              {areaMode === 'slice' && slices.length > 0 && (
                <Field>
                  <FieldLabel>Slice</FieldLabel>
                  <StudioSelect
                    aria-label="Export slice"
                    value={selectedSliceId}
                    options={slices.map((s) => ({ value: s.id, label: s.name }))}
                    onValueChange={onSelectedSliceIdChange}
                  />
                </Field>
              )}

              {(format === 'gif' || format === 'spritesheet') && (
                <Field>
                  <FieldLabel>Frame Range</FieldLabel>
                  <StudioSelect<ExportFrameScope>
                    aria-label="Export frame range"
                    value={frameScope}
                    options={frameScopeOptions}
                    onValueChange={onFrameScopeChange}
                  />
                </Field>
              )}
            </div>

            {(format === 'gif' || format === 'spritesheet') &&
              frameScope === 'tag' &&
              tags.length > 0 && (
                <Field>
                  <FieldLabel>Animation Tag</FieldLabel>
                  <StudioSelect
                    aria-label="Export animation tag"
                    value={selectedTagId}
                    options={tags.map((t) => ({
                      value: t.id,
                      label: `${t.name} (F${t.from + 1}–${t.to + 1}, ${t.direction ?? 'forward'})`,
                    }))}
                    onValueChange={onSelectedTagIdChange}
                  />
                </Field>
              )}

            {(format === 'png' || format === 'webp' || format === 'jpeg') &&
              state.frames.length > 1 && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-end gap-2">
                    <Field className="flex-1">
                      <FieldLabel>
                        Frame to Export (1–{state.frames.length})
                      </FieldLabel>
                      <StudioNumberInput
                        aria-label="Frame number to export"
                        value={singleFrameIndex + 1}
                        min={1}
                        max={state.frames.length}
                        step={1}
                        showSteppers
                        onValueChange={(val) =>
                          onSingleFrameIndexChange(
                            Math.max(0, Math.min(state.frames.length - 1, Math.round(val) - 1))
                          )
                        }
                      />
                    </Field>
                    <Button
                      variant="outline"
                      size="md"
                      onClick={() => onSingleFrameIndexChange(state.activeFrameIndex)}
                      disabled={singleFrameIndex === state.activeFrameIndex}
                    >
                      Current (#{state.activeFrameIndex + 1})
                    </Button>
                  </div>
                  <div className="flex items-center justify-between rounded-md border border-border bg-muted/20 px-2.5 py-1.5">
                    <span className="text-xs text-muted-foreground">
                      Append frame number suffix (_f{singleFrameIndex + 1})
                    </span>
                    <Switch
                      aria-label="Append frame number suffix to filename"
                      checked={includeFrameNumber}
                      onCheckedChange={onIncludeFrameNumberChange}
                    />
                  </div>
                </div>
              )}
          </div>

          <Separator />

          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <FieldLabel>Scale & Resampling</FieldLabel>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {bounds.w * scale} × {bounds.h * scale} px
                {format === 'spritesheet' ? ' / cell' : ''}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <ToggleGroup
                deselectable={false}
                aria-label="Export scale presets"
                value={
                  SCALE_PRESETS.includes(scale as (typeof SCALE_PRESETS)[number])
                    ? [String(scale)]
                    : []
                }
                onValueChange={(next) => {
                  const chosen = next[0];
                  if (chosen) {
                    const num = Number(chosen);
                    if (Number.isFinite(num) && num <= maxSafeScale) {
                      onScaleChange(num);
                    }
                  }
                }}
                className="flex-1"
              >
                {SCALE_PRESETS.map((preset) => (
                  <Toggle
                    key={preset}
                    value={String(preset)}
                    variant="solid"
                    size="xs"
                    disabled={preset > maxSafeScale}
                    aria-label={`Scale ${preset}x`}
                    className="flex-1 font-mono text-[11px]"
                  >
                    {preset}×
                  </Toggle>
                ))}
              </ToggleGroup>

              <div className="w-24 shrink-0">
                <StudioNumberInput
                  aria-label="Custom export scale multiplier"
                  value={scale}
                  min={1}
                  max={maxSafeScale}
                  step={1}
                  suffix="×"
                  showSteppers
                  onValueChange={(val) =>
                    onScaleChange(Math.max(1, Math.min(maxSafeScale, Math.round(val))))
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Field>
                <FieldLabel>Target Width</FieldLabel>
                <StudioNumberInput
                  aria-label="Target cell width in pixels"
                  value={bounds.w * scale}
                  min={bounds.w}
                  max={bounds.w * maxSafeScale}
                  step={bounds.w}
                  suffix="px"
                  onValueChange={(val) => {
                    const nextScale = Math.max(
                      1,
                      Math.min(maxSafeScale, Math.round(val / Math.max(1, bounds.w)))
                    );
                    onScaleChange(nextScale);
                  }}
                />
              </Field>
              <Field>
                <FieldLabel>Target Height</FieldLabel>
                <StudioNumberInput
                  aria-label="Target cell height in pixels"
                  value={bounds.h * scale}
                  min={bounds.h}
                  max={bounds.h * maxSafeScale}
                  step={bounds.h}
                  suffix="px"
                  onValueChange={(val) => {
                    const nextScale = Math.max(
                      1,
                      Math.min(maxSafeScale, Math.round(val / Math.max(1, bounds.h)))
                    );
                    onScaleChange(nextScale);
                  }}
                />
              </Field>
            </div>

            {maxSafeScale < 32 && (
              <div className="flex items-start gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Scale capped at <strong className="font-mono">{maxSafeScale}×</strong> to stay
                  within browser canvas memory limits (16,384 px / 64 MP).
                </span>
              </div>
            )}

            <Field>
              <FieldLabel>Resampling</FieldLabel>
              <SegmentedControl<ExportResamplingMode>
                aria-label="Resampling algorithm"
                value={resampling}
                onValueChange={(next) => next && onResamplingChange(next)}
              >
                <SegmentedControlIndicator />
                <SegmentedControlItem value="nearest">Nearest (Crisp Pixels)</SegmentedControlItem>
                <SegmentedControlItem value="smooth" disabled={scale === 1}>
                  Smooth (Bilinear)
                </SegmentedControlItem>
              </SegmentedControl>
            </Field>
          </div>

          {(format === 'webp' || format === 'jpeg') && (
            <>
              <Separator />
              <Field>
                <div className="flex items-center justify-between">
                  <FieldLabel>{format === 'webp' ? 'WebP Quality' : 'JPEG Quality'}</FieldLabel>
                  <span className="font-mono text-[11px] tabular-nums text-foreground">
                    {quality}%{format === 'webp' && quality === 100 ? ' (Max)' : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <CustomSlider
                    aria-label="Compression quality percentage"
                    value={quality}
                    onValueChange={onQualityChange}
                    min={10}
                    max={100}
                    step={1}
                    className="flex-1"
                  />
                  <div className="w-20 shrink-0">
                    <StudioNumberInput
                      aria-label="Compression quality number"
                      value={quality}
                      min={10}
                      max={100}
                      step={1}
                      suffix="%"
                      onValueChange={(val) =>
                        onQualityChange(Math.max(10, Math.min(100, Math.round(val))))
                      }
                    />
                  </div>
                </div>
              </Field>
            </>
          )}

          <Separator />

          <div className="flex flex-col gap-2.5">
            <Field>
              <FieldLabel>Background Matte</FieldLabel>
              <SegmentedControl<'transparent' | 'solid'>
                aria-label="Background matte mode"
                value={format === 'jpeg' ? 'solid' : bgMode}
                onValueChange={(next) => next && onBgModeChange(next)}
              >
                <SegmentedControlIndicator />
                <SegmentedControlItem value="transparent" disabled={format === 'jpeg'}>
                  Transparent
                </SegmentedControlItem>
                <SegmentedControlItem value="solid">Solid Color</SegmentedControlItem>
              </SegmentedControl>
              {format === 'jpeg' && (
                <FieldDescription>JPEG does not support alpha transparency.</FieldDescription>
              )}
            </Field>

            {(bgMode === 'solid' || format === 'jpeg') && (
              <div className="flex flex-wrap items-center gap-2">
                <ColorSwatchField
                  label="Export background color"
                  value={bgColor}
                  onChange={onBgColorChange}
                  palette={state.palette}
                  className="w-32 shrink-0"
                />
                <ToggleGroup
                  deselectable={false}
                  aria-label="Quick background color swatches"
                  value={
                    QUICK_BG_COLORS.some((c) => c.hex === bgColor.toLowerCase())
                      ? [bgColor.toLowerCase()]
                      : []
                  }
                  onValueChange={(next) => {
                    const chosen = next[0];
                    if (chosen) onBgColorChange(chosen);
                  }}
                  className="flex-wrap"
                >
                  {QUICK_BG_COLORS.map((swatch) => (
                    <Toggle
                      key={swatch.hex}
                      value={swatch.hex}
                      variant="tint"
                      size="icon-sm"
                      aria-label={`Set background to ${swatch.name}`}
                      className="p-0.5"
                    >
                      <span
                        className="h-4 w-4 rounded-xs border border-border-strong"
                        style={{ backgroundColor: swatch.hex }}
                      />
                    </Toggle>
                  ))}
                </ToggleGroup>
              </div>
            )}
          </div>

          {format === 'gif' && (
            <>
              <Separator />
              <div className="flex flex-col gap-3">
                <Field>
                  <div className="flex items-center justify-between">
                    <FieldLabel>Frame Timing Source</FieldLabel>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {targetFrames.length}f • {formatDurationCompact(totalGifDurationMs)}
                    </span>
                  </div>
                  <SegmentedControl<GifTimingMode>
                    aria-label="GIF frame timing source"
                    value={gifTimingMode}
                    onValueChange={(next) => next && onGifTimingModeChange(next)}
                  >
                    <SegmentedControlIndicator />
                    <SegmentedControlItem value="timeline">Timeline Durations</SegmentedControlItem>
                    <SegmentedControlItem value="fixed-fps">Fixed FPS</SegmentedControlItem>
                  </SegmentedControl>
                </Field>

                {gifTimingMode === 'timeline' ? (
                  <Field>
                    <FieldLabel>Playback Speed Multiplier</FieldLabel>
                    <ToggleGroup
                      deselectable={false}
                      aria-label="GIF playback speed multiplier"
                      value={[String(gifSpeed)]}
                      onValueChange={(next) => {
                        const chosen = next[0];
                        if (chosen) onGifSpeedChange(Number(chosen));
                      }}
                      className="w-full"
                    >
                      {SPEED_PRESETS.map((spd) => (
                        <Toggle
                          key={spd}
                          value={String(spd)}
                          variant="solid"
                          size="xs"
                          aria-label={`Speed ${spd}x`}
                          className="flex-1 font-mono"
                        >
                          {spd}×
                        </Toggle>
                      ))}
                    </ToggleGroup>
                  </Field>
                ) : (
                  <Field>
                    <div className="flex items-center justify-between">
                      <FieldLabel>Fixed Frame Rate</FieldLabel>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {Math.max(20, Math.round(1000 / Math.max(1, gifFps)))} ms/frame
                      </span>
                    </div>
                    <ToggleGroup
                      deselectable={false}
                      aria-label="GIF frame rate presets"
                      value={
                        FPS_PRESETS.includes(gifFps as (typeof FPS_PRESETS)[number])
                          ? [String(gifFps)]
                          : []
                      }
                      onValueChange={(next) => {
                        const chosen = next[0];
                        if (chosen) onGifFpsChange(Number(chosen));
                      }}
                      className="w-full"
                    >
                      {FPS_PRESETS.map((f) => (
                        <Toggle
                          key={f}
                          value={String(f)}
                          variant="solid"
                          size="xs"
                          aria-label={`${f} FPS`}
                          className="flex-1 font-mono"
                        >
                          {f}
                        </Toggle>
                      ))}
                    </ToggleGroup>
                    <div className="flex items-center gap-2.5 pt-1">
                      <CustomSlider
                        aria-label="GIF frames per second"
                        value={gifFps}
                        onValueChange={onGifFpsChange}
                        min={1}
                        max={50}
                        step={1}
                        className="flex-1"
                      />
                      <div className="w-24 shrink-0">
                        <StudioNumberInput
                          aria-label="GIF frames per second value"
                          value={gifFps}
                          min={1}
                          max={50}
                          step={1}
                          suffix="fps"
                          onValueChange={(val) =>
                            onGifFpsChange(Math.max(1, Math.min(50, Math.round(val))))
                          }
                        />
                      </div>
                    </div>
                  </Field>
                )}

                <Field>
                  <FieldLabel>Loop Playback</FieldLabel>
                  <div className="flex items-center gap-2">
                    <SegmentedControl<'infinite' | 'once' | 'custom'>
                      aria-label="GIF loop behavior"
                      value={gifLoopMode}
                      onValueChange={(next) => next && onGifLoopModeChange(next)}
                      className="flex-1"
                    >
                      <SegmentedControlIndicator />
                      <SegmentedControlItem value="infinite">Infinite</SegmentedControlItem>
                      <SegmentedControlItem value="once">Once</SegmentedControlItem>
                      <SegmentedControlItem value="custom">Custom</SegmentedControlItem>
                    </SegmentedControl>
                    {gifLoopMode === 'custom' && (
                      <div className="w-24 shrink-0">
                        <StudioNumberInput
                          aria-label="Custom GIF loop count"
                          value={gifCustomLoopCount}
                          min={1}
                          max={999}
                          step={1}
                          suffix="×"
                          onValueChange={(val) =>
                            onGifCustomLoopCountChange(Math.max(1, Math.min(999, Math.round(val))))
                          }
                        />
                      </div>
                    )}
                  </div>
                </Field>
              </div>
            </>
          )}

          {format === 'spritesheet' && (
            <>
              <Separator />
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Field>
                    <FieldLabel>Sheet Layout</FieldLabel>
                    <StudioSelect<SpriteSheetLayoutMode>
                      aria-label="Sprite sheet layout mode"
                      value={sheetLayout}
                      options={sheetLayoutOptions}
                      onValueChange={onSheetLayoutChange}
                    />
                  </Field>

                  {sheetLayout === 'columns' && (
                    <Field>
                      <FieldLabel>Columns</FieldLabel>
                      <StudioNumberInput
                        aria-label="Sprite sheet columns"
                        value={sheetColumns}
                        min={1}
                        max={Math.max(1, targetFrames.length)}
                        step={1}
                        showSteppers
                        onValueChange={(val) =>
                          onSheetColumnsChange(
                            Math.max(1, Math.min(Math.max(1, targetFrames.length), Math.round(val)))
                          )
                        }
                      />
                    </Field>
                  )}

                  {sheetLayout === 'rows' && (
                    <Field>
                      <FieldLabel>Rows</FieldLabel>
                      <StudioNumberInput
                        aria-label="Sprite sheet rows"
                        value={sheetRows}
                        min={1}
                        max={Math.max(1, targetFrames.length)}
                        step={1}
                        showSteppers
                        onValueChange={(val) =>
                          onSheetRowsChange(
                            Math.max(1, Math.min(Math.max(1, targetFrames.length), Math.round(val)))
                          )
                        }
                      />
                    </Field>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <Field>
                    <FieldLabel>Border Padding</FieldLabel>
                    <StudioNumberInput
                      aria-label="Sprite sheet outer border padding"
                      value={sheetPadding}
                      min={0}
                      max={64}
                      step={1}
                      suffix="px"
                      showSteppers
                      onValueChange={(val) =>
                        onSheetPaddingChange(Math.max(0, Math.min(64, Math.round(val))))
                      }
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Cell Spacing</FieldLabel>
                    <StudioNumberInput
                      aria-label="Sprite sheet cell spacing"
                      value={sheetSpacing}
                      min={0}
                      max={64}
                      step={1}
                      suffix="px"
                      showSteppers
                      onValueChange={(val) =>
                        onSheetSpacingChange(Math.max(0, Math.min(64, Math.round(val))))
                      }
                    />
                  </Field>
                </div>

                <div className="flex items-center justify-between rounded-md border border-border bg-muted/20 px-2.5 py-2">
                  <div>
                    <div className="text-xs font-medium text-foreground">
                      Power-of-Two Dimensions (POT)
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Pads atlas to {sheetLayoutMetrics.sheetWidth}×{sheetLayoutMetrics.sheetHeight}{' '}
                      for GPU texture engines
                    </div>
                  </div>
                  <Switch
                    aria-label="Power-of-two sprite sheet dimensions"
                    checked={sheetPowerOfTwo}
                    onCheckedChange={onSheetPowerOfTwoChange}
                  />
                </div>

                <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/20 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileCode className="h-3.5 w-3.5 text-primary" />
                      <div>
                        <div className="text-xs font-medium text-foreground">
                          Export JSON Metadata (.json)
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          Aseprite-compatible atlas, tags, slices & durations ({formatBytes(sheetJsonBytes)})
                        </div>
                      </div>
                    </div>
                    <Switch
                      aria-label="Export JSON metadata sidecar"
                      checked={sheetIncludeJson}
                      onCheckedChange={onSheetIncludeJsonChange}
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <SegmentedControl<SpriteSheetJsonFormat>
                      aria-label="Sprite sheet JSON schema format"
                      value={sheetJsonFormat}
                      onValueChange={(next) => next && onSheetJsonFormatChange(next)}
                      className="flex-1"
                    >
                      <SegmentedControlIndicator />
                      <SegmentedControlItem value="hash">JSON Hash</SegmentedControlItem>
                      <SegmentedControlItem value="array">JSON Array</SegmentedControlItem>
                    </SegmentedControl>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={onCopySheetJson}
                      aria-label="Copy sprite sheet JSON metadata"
                    >
                      {copiedJson ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedJson ? 'Copied' : 'Copy JSON'}</span>
                    </Button>
                  </div>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};
