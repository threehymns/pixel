import React, { useState } from 'react';
import { ProjectState } from '../../types';
import {
  ExportAreaMode,
  ExportFormat,
  ExportFrameScope,
  ExportLayerScope,
  ExportResamplingMode,
  GifTimingAnalysis,
  GifTimingMode,
  PixelBounds,
  SpriteSheetJsonFormat,
  SpriteSheetLayout,
  SpriteSheetLayoutMode,
  formatBytes,
  getSidecarJsonFilename,
} from '../../utils/exportUtils';
import { formatDurationCompact } from '../../utils/timelineUtils';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode,
  Plus,
  Sparkles,
  Trash2,
} from '../Icons';
import { Button, IconButton } from '../ui/button';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '../ui/collapsible';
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
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { cn } from '../../lib/utils';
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
  gifTimingAnalysis: GifTimingAnalysis;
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
  sheetJsonContent: string;
  sheetJsonBytes: number;
  showJsonPreview: boolean;
  onShowJsonPreviewChange: (open: boolean) => void;
  onCopySheetJson: () => void;
  copiedJson: boolean;
  bounds: PixelBounds;
  sheetLayoutMetrics: SpriteSheetLayout;
  targetFrames: number[];
}

const SectionCard: React.FC<{ className?: string; children: React.ReactNode }> = ({
  className,
  children,
}) => (
  <div
    className={cn(
      'flex flex-col gap-3 rounded-lg border border-border bg-muted/20 p-3',
      className
    )}
  >
    {children}
  </div>
);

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
  gifTimingAnalysis,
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
  sheetJsonContent,
  sheetJsonBytes,
  showJsonPreview,
  onShowJsonPreviewChange,
  onCopySheetJson,
  copiedJson,
  bounds,
  sheetLayoutMetrics,
  targetFrames,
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
  const sidecarJsonName = getSidecarJsonFilename(resolvedFilename);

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

  const handleSavePreset = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = newPresetName.trim();
    if (!trimmed) return;
    onSaveCustomPreset(trimmed);
    setNewPresetName('');
    setPresetPopoverOpen(false);
  };

  const extDotIdx = resolvedFilename.lastIndexOf('.');
  const extensionLabel = extDotIdx >= 0 ? resolvedFilename.slice(extDotIdx) : '';
  const jsonLineCount = sheetJsonContent ? sheetJsonContent.split('\n').length : 0;

  return (
    <div className="flex flex-col gap-3 pr-1 pb-2">
      <SectionCard>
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
            <Tooltip delay={400}>
              <TooltipTrigger
                render={
                  <PopoverTrigger
                    render={
                      <IconButton
                        variant="outline"
                        size="md"
                        aria-label="Save current export settings as preset"
                      />
                    }
                  />
                }
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="top">Save custom preset</TooltipContent>
            </Tooltip>
            <PopoverContent align="end" className="w-64 p-3">
              <form onSubmit={handleSavePreset} className="flex flex-col gap-2.5">
                <Field>
                  <FieldLabel>Preset Name</FieldLabel>
                  <Input
                    aria-label="New export preset name"
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    placeholder="e.g., Godot 2x Atlas"
                    autoFocus
                  />
                </Field>
                <div className="flex justify-end gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setPresetPopoverOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="xs"
                    disabled={!newPresetName.trim()}
                  >
                    Save Preset
                  </Button>
                </div>
              </form>
            </PopoverContent>
          </Popover>
          {isCustomPresetActive && (
            <Tooltip delay={400}>
              <TooltipTrigger
                render={
                  <IconButton
                    variant="outline"
                    size="md"
                    aria-label="Delete saved export preset"
                    onClick={() => onDeleteCustomPreset(activePresetId)}
                  />
                }
              >
                <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="top">Delete saved preset</TooltipContent>
            </Tooltip>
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
              className="h-full border-0 bg-transparent px-0 focus-visible:border-transparent focus-visible:ring-0"
            />
            <span className="shrink-0 max-w-[140px] truncate font-mono text-[11px] text-muted-foreground">
              {extensionLabel}
            </span>
          </InputGroup>
          <FieldDescription className="truncate font-mono text-[10px]">
            Output: {resolvedFilename}
            {format === 'spritesheet' && sheetIncludeJson ? ` + ${sidecarJsonName}` : ''}
          </FieldDescription>
        </Field>
      </SectionCard>

      {format === 'aseprite' ? (
        <SectionCard className="bg-card/60">
          <div className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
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
          <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
            <div className="flex items-center justify-between rounded-md border border-border/60 bg-background/70 px-2.5 py-1.5">
              <span className="text-muted-foreground">Canvas</span>
              <span className="text-foreground">
                {state.width}×{state.height}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-md border border-border/60 bg-background/70 px-2.5 py-1.5">
              <span className="text-muted-foreground">Mode</span>
              <span className="uppercase text-foreground">{state.colorMode}</span>
            </div>
            <div className="flex items-center justify-between rounded-md border border-border/60 bg-background/70 px-2.5 py-1.5">
              <span className="text-muted-foreground">Layers</span>
              <span className="text-foreground">{state.layers.length}</span>
            </div>
            <div className="flex items-center justify-between rounded-md border border-border/60 bg-background/70 px-2.5 py-1.5">
              <span className="text-muted-foreground">Frames / Tags</span>
              <span className="text-foreground">
                {state.frames.length} / {tags.length}
              </span>
            </div>
          </div>
        </SectionCard>
      ) : (
        <>
          <SectionCard>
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
                      <FieldLabel>Frame to Export (1–{state.frames.length})</FieldLabel>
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
                  <Field className="flex-row items-center justify-between gap-3 rounded-md border border-border bg-background/50 px-2.5 py-2">
                    <FieldLabel className="cursor-pointer text-xs font-normal text-muted-foreground">
                      Append frame number suffix (_f{singleFrameIndex + 1})
                    </FieldLabel>
                    <Switch
                      checked={includeFrameNumber}
                      onCheckedChange={onIncludeFrameNumberChange}
                    />
                  </Field>
                </div>
              )}
          </SectionCard>

          <SectionCard>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">Scale & Resampling</span>
              <span className="font-mono text-[11px] tabular-nums text-foreground">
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
                {SCALE_PRESETS.map((preset) => {
                  const exceedsLimit = preset > maxSafeScale;
                  const toggle = (
                    <Toggle
                      key={preset}
                      value={String(preset)}
                      variant="solid"
                      size="xs"
                      disabled={exceedsLimit}
                      aria-label={`Scale ${preset}x`}
                      className="flex-1 font-mono text-[11px]"
                    >
                      {preset}×
                    </Toggle>
                  );
                  if (!exceedsLimit) return toggle;
                  return (
                    <Tooltip key={preset} delay={250}>
                      <TooltipTrigger render={toggle} />
                      <TooltipContent side="top">
                        Exceeds browser canvas limit (max {maxSafeScale}×)
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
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
                <div className="flex items-center justify-between gap-1">
                  <FieldLabel>Target Width</FieldLabel>
                  <span className="font-mono text-[10px] text-muted-foreground/75">
                    {bounds.w}×N
                  </span>
                </div>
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
                <div className="flex items-center justify-between gap-1">
                  <FieldLabel>Target Height</FieldLabel>
                  <span className="font-mono text-[10px] text-muted-foreground/75">
                    {bounds.h}×N
                  </span>
                </div>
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
              <div className="flex items-start gap-1.5 rounded-md border border-warning/35 bg-warning/10 px-2.5 py-1.5 text-[11px] text-warning">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Scale capped at <strong className="font-mono">{maxSafeScale}×</strong> to stay
                  within browser canvas limits (16,384 px / 64 MP
                  {format === 'spritesheet' && sheetPowerOfTwo ? ' incl. POT padding' : ''}).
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
          </SectionCard>

          {(format === 'webp' || format === 'jpeg') && (
            <SectionCard>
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
                <FieldDescription>
                  Preview shows live encoded {format.toUpperCase()} compression artifacts.
                </FieldDescription>
              </Field>
            </SectionCard>
          )}

          <SectionCard>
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
                  className="flex-wrap gap-1"
                >
                  {QUICK_BG_COLORS.map((swatch) => (
                    <Tooltip key={swatch.hex} delay={350}>
                      <TooltipTrigger
                        render={
                          <Toggle
                            value={swatch.hex}
                            variant="tint"
                            size="icon-sm"
                            aria-label={`Set background to ${swatch.name}`}
                            className="p-0.5 data-[pressed]:ring-2 data-[pressed]:ring-primary data-[pressed]:ring-offset-1 data-[pressed]:ring-offset-card"
                          />
                        }
                      >
                        <span
                          aria-hidden="true"
                          className="h-4 w-4 rounded-[3px] border border-border-strong shadow-[inset_0_0_0_1px_rgba(0,0,0,0.25)]"
                          style={{ backgroundColor: swatch.hex }}
                        />
                      </TooltipTrigger>
                      <TooltipContent side="top">{swatch.name}</TooltipContent>
                    </Tooltip>
                  ))}
                </ToggleGroup>
              </div>
            )}
          </SectionCard>

          {format === 'gif' && (
            <SectionCard>
              <Field>
                <div className="flex items-center justify-between">
                  <FieldLabel>Frame Timing Source</FieldLabel>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {targetFrames.length}f · {formatDurationCompact(gifTimingAnalysis.totalMs)}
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
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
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
            </SectionCard>
          )}

          {format === 'spritesheet' && (
            <>
              <SectionCard>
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

                <Field className="flex-row items-center justify-between gap-3 rounded-md border border-border bg-background/50 px-2.5 py-2">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <FieldLabel className="cursor-pointer text-foreground">
                      Power-of-Two Dimensions (POT)
                    </FieldLabel>
                    <FieldDescription className="text-[10px]">
                      Pads atlas to {sheetLayoutMetrics.sheetWidth}×{sheetLayoutMetrics.sheetHeight}{' '}
                      for GPU texture engines
                    </FieldDescription>
                  </div>
                  <Switch
                    checked={sheetPowerOfTwo}
                    onCheckedChange={onSheetPowerOfTwoChange}
                  />
                </Field>
              </SectionCard>

              <SectionCard>
                <Field className="flex-row items-center justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2">
                    <FileCode className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <FieldLabel className="cursor-pointer text-foreground">
                        Download JSON Metadata (.json)
                      </FieldLabel>
                      <FieldDescription className="text-[10px]">
                        Aseprite-compatible atlas, tags, slices & durations ({formatBytes(sheetJsonBytes)})
                      </FieldDescription>
                    </div>
                  </div>
                  <Switch
                    checked={sheetIncludeJson}
                    onCheckedChange={onSheetIncludeJsonChange}
                  />
                </Field>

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
                      <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedJson ? 'Copied' : 'Copy JSON'}</span>
                  </Button>
                </div>

                <Collapsible
                  open={showJsonPreview}
                  onOpenChange={onShowJsonPreviewChange}
                  className="rounded-md border border-border bg-background/60"
                >
                  <CollapsibleTrigger className="px-2.5 py-1.5 text-[11px] text-muted-foreground hover:text-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      {showJsonPreview ? (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Inspect {sidecarJsonName}</span>
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-muted-foreground/80">
                      {jsonLineCount} lines · {formatBytes(sheetJsonBytes)}
                    </span>
                  </CollapsibleTrigger>
                  <CollapsiblePanel className="border-t border-border">
                    <pre className="max-h-48 overflow-auto p-2.5 font-mono text-[10px] leading-relaxed text-foreground/90 select-text">
                      {sheetJsonContent}
                    </pre>
                  </CollapsiblePanel>
                </Collapsible>
              </SectionCard>
            </>
          )}
        </>
      )}
    </div>
  );
};
