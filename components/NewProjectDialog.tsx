import React, { useState, useEffect, useRef } from 'react';
import { ColorMode } from '../types';
import {
  DEFAULT_PALETTE,
  GAMEBOY_PALETTE,
  ENDESGA_64_PALETTE,
  MIN_CANVAS_DIM,
  MAX_CANVAS_DIM,
} from '../constants';
import {
  clampCanvasDim,
  formatAspectRatio,
  formatByteEstimate,
} from '../utils/documentSizing';
import {
  BUILT_IN_DOCUMENT_PRESETS,
  DEFAULT_NEW_PROJECT_SETTINGS,
  DocumentPreset,
  DocumentPresetGroup,
  NewDocumentBgMode,
  loadCustomDocumentPresets,
  loadLastNewProjectSettings,
  resolveNewDocumentBackgroundHex,
  saveCustomDocumentPresets,
  saveLastNewProjectSettings,
} from './document/documentPresets';
import {
  X,
  Link2,
  Unlink2,
  ArrowLeftRight,
  Bookmark,
  Trash2,
  RotateCcw,
} from './Icons';
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Button, IconButton } from './ui/button';
import { Toggle } from './ui/toggle';
import { Field, FieldLabel } from './ui/field';
import { StudioNumberInput } from './ui/number-input';
import { ColorSwatchField } from './ui/color-picker';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from './ui/segmented-control';
import { Radio, RadioGroup, RadioIndicator } from './ui/radio';
import {
  Listbox,
  ListboxGroup,
  ListboxGroupLabel,
  ListboxItem,
  ListboxSeparator,
} from './ui/listbox';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { cn } from '../lib/utils';

export interface NewProjectCreateConfig {
  width: number;
  height: number;
  colorMode: ColorMode;
  title: string;
  paletteId?: string;
  backgroundColor?: string | null;
  pixelRatio?: { width: number; height: number };
  grid?: { x: number; y: number; width: number; height: number };
}

interface NewProjectDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (config: NewProjectCreateConfig) => void;
  existingProjectCount?: number;
}

const PALETTES = [ENDESGA_64_PALETTE, DEFAULT_PALETTE, GAMEBOY_PALETTE];
const PRESET_GROUP_ORDER: readonly DocumentPresetGroup[] = [
  'Custom',
  'Sprites',
  'Tiles',
  'Retro',
  'Displays',
];
const PIXEL_RATIOS = [
  { id: '1:1', label: '1:1', width: 1, height: 1 },
  { id: '2:1', label: '2:1', width: 2, height: 1 },
  { id: '1:2', label: '1:2', width: 1, height: 2 },
] as const;
const TILE_GRID_SIZES = [0, 8, 16, 32] as const;

export const NewProjectDialog: React.FC<NewProjectDialogProps> = ({
  isOpen,
  onClose,
  onCreate,
  existingProjectCount = 0,
}) => {
  const [title, setTitle] = useState(`Untitled-${existingProjectCount + 1}`);
  const [width, setWidth] = useState(DEFAULT_NEW_PROJECT_SETTINGS.width);
  const [height, setHeight] = useState(DEFAULT_NEW_PROJECT_SETTINGS.height);
  const [aspectLocked, setAspectLocked] = useState(DEFAULT_NEW_PROJECT_SETTINGS.aspectLocked);
  const [lockedRatio, setLockedRatio] = useState(1);
  const [colorMode, setColorMode] = useState<ColorMode>(DEFAULT_NEW_PROJECT_SETTINGS.colorMode);
  const [paletteId, setPaletteId] = useState<string>(DEFAULT_NEW_PROJECT_SETTINGS.paletteId);
  const [bgMode, setBgMode] = useState<NewDocumentBgMode>(DEFAULT_NEW_PROJECT_SETTINGS.bgMode);
  const [bgCustomHex, setBgCustomHex] = useState(DEFAULT_NEW_PROJECT_SETTINGS.bgCustomHex);
  const [pixelRatioWidth, setPixelRatioWidth] = useState(
    DEFAULT_NEW_PROJECT_SETTINGS.pixelRatioWidth
  );
  const [pixelRatioHeight, setPixelRatioHeight] = useState(
    DEFAULT_NEW_PROJECT_SETTINGS.pixelRatioHeight
  );
  const [gridSize, setGridSize] = useState(DEFAULT_NEW_PROJECT_SETTINGS.gridSize);

  const [customPresets, setCustomPresets] = useState<DocumentPreset[]>([]);
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');

  const titleInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!justOpened) return;

    const last = loadLastNewProjectSettings();
    setCustomPresets(loadCustomDocumentPresets());
    setTitle(`Untitled-${existingProjectCount + 1}`);
    setWidth(last.width);
    setHeight(last.height);
    setAspectLocked(last.aspectLocked);
    setLockedRatio(last.width / Math.max(1, last.height));
    setColorMode(last.colorMode);
    setPaletteId(last.paletteId);
    setBgMode(last.bgMode);
    setBgCustomHex(last.bgCustomHex);
    setPixelRatioWidth(last.pixelRatioWidth);
    setPixelRatioHeight(last.pixelRatioHeight);
    setGridSize(last.gridSize);
    setIsSavingPreset(false);
    setNewPresetName('');

    const frameId = requestAnimationFrame(() => {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    });
    return () => cancelAnimationFrame(frameId);
  }, [isOpen, existingProjectCount]);

  const allPresets = [...customPresets, ...BUILT_IN_DOCUMENT_PRESETS];
  const activePresetId =
    allPresets.find(
      (p) =>
        p.width === width &&
        p.height === height &&
        (p.colorMode === undefined || p.colorMode === colorMode)
    )?.id ?? null;

  const aspectRatioLabel = formatAspectRatio(width, height);
  const memoryEstimate = formatByteEstimate(width, height, 1, 1, colorMode);
  const backgroundHex = resolveNewDocumentBackgroundHex(bgMode, bgCustomHex);
  const pixelRatioId = `${pixelRatioWidth}:${pixelRatioHeight}`;

  const previewRect = (() => {
    const maxW = 136;
    const maxH = 54;
    const ratio = (width * pixelRatioWidth) / Math.max(1, height * pixelRatioHeight);
    let pw = maxW;
    let ph = pw / ratio;
    if (ph > maxH) {
      ph = maxH;
      pw = ph * ratio;
    }
    return {
      width: Math.max(12, Math.round(pw)),
      height: Math.max(12, Math.round(ph)),
    };
  })();

  const handleSelectPresetById = (id: string | null) => {
    if (!id) return;
    const preset = allPresets.find((p) => p.id === id);
    if (!preset) return;
    setWidth(preset.width);
    setHeight(preset.height);
    if (preset.colorMode) setColorMode(preset.colorMode);
    if (preset.gridSize !== undefined) setGridSize(preset.gridSize);
    if (preset.pixelRatio) {
      setPixelRatioWidth(preset.pixelRatio.width);
      setPixelRatioHeight(preset.pixelRatio.height);
    }
    if (aspectLocked) {
      setLockedRatio(preset.width / Math.max(1, preset.height));
    }
  };

  const handleSaveCustomPreset = () => {
    const label = newPresetName.trim() || `${width}×${height} Custom`;
    const created: DocumentPreset = {
      id: `custom-${Date.now()}`,
      label: label.slice(0, 40),
      width: clampCanvasDim(width),
      height: clampCanvasDim(height),
      group: 'Custom',
      colorMode,
      gridSize,
      pixelRatio: { width: pixelRatioWidth, height: pixelRatioHeight },
      custom: true,
    };
    const next = [created, ...customPresets].slice(0, 12);
    setCustomPresets(next);
    saveCustomDocumentPresets(next);
    setIsSavingPreset(false);
    setNewPresetName('');
  };

  const handleDeleteCustomPreset = (id: string) => {
    const next = customPresets.filter((p) => p.id !== id);
    setCustomPresets(next);
    saveCustomDocumentPresets(next);
  };

  const handleResetDefaults = () => {
    setWidth(DEFAULT_NEW_PROJECT_SETTINGS.width);
    setHeight(DEFAULT_NEW_PROJECT_SETTINGS.height);
    setAspectLocked(false);
    setLockedRatio(1);
    setColorMode(DEFAULT_NEW_PROJECT_SETTINGS.colorMode);
    setPaletteId(DEFAULT_NEW_PROJECT_SETTINGS.paletteId);
    setBgMode(DEFAULT_NEW_PROJECT_SETTINGS.bgMode);
    setBgCustomHex(DEFAULT_NEW_PROJECT_SETTINGS.bgCustomHex);
    setPixelRatioWidth(1);
    setPixelRatioHeight(1);
    setGridSize(DEFAULT_NEW_PROJECT_SETTINGS.gridSize);
  };

  const handleToggleAspectLock = (pressed: boolean) => {
    setAspectLocked(pressed);
    if (pressed) {
      setLockedRatio(width / Math.max(1, height));
    }
  };

  const handleSwapDimensions = () => {
    const nextW = height;
    const nextH = width;
    setWidth(nextW);
    setHeight(nextH);
    if (aspectLocked) {
      setLockedRatio(nextW / Math.max(1, nextH));
    }
  };

  const handleWidthChange = (nextVal: number) => {
    const clampedW = clampCanvasDim(nextVal);
    setWidth(clampedW);
    if (aspectLocked) {
      setHeight(clampCanvasDim(clampedW / lockedRatio));
    }
  };

  const handleHeightChange = (nextVal: number) => {
    const clampedH = clampCanvasDim(nextVal);
    setHeight(clampedH);
    if (aspectLocked) {
      setWidth(clampCanvasDim(clampedH * lockedRatio));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalW = clampCanvasDim(width);
    const finalH = clampCanvasDim(height);
    saveLastNewProjectSettings({
      width: finalW,
      height: finalH,
      colorMode,
      paletteId,
      bgMode,
      bgCustomHex,
      pixelRatioWidth,
      pixelRatioHeight,
      gridSize,
      aspectLocked,
    });
    onCreate({
      width: finalW,
      height: finalH,
      colorMode,
      title: title.trim() || `Untitled-${existingProjectCount + 1}`,
      paletteId,
      backgroundColor: backgroundHex,
      pixelRatio: { width: pixelRatioWidth, height: pixelRatioHeight },
      grid: gridSize > 0 ? { x: 0, y: 0, width: gridSize, height: gridSize } : undefined,
    });
    onClose();
  };

  const groupedPresets = PRESET_GROUP_ORDER.map((group) => ({
    group,
    items: allPresets.filter((p) => p.group === group),
  })).filter((g) => g.items.length > 0);

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogBackdrop />
      <DialogContent className="max-w-[680px]">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-border bg-muted/40 px-4">
            <DialogTitle>New Project</DialogTitle>
            <div className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <IconButton
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={handleResetDefaults}
                      aria-label="Reset to default settings"
                    />
                  }
                >
                  <RotateCcw size={13} />
                </TooltipTrigger>
                <TooltipContent>Reset defaults</TooltipContent>
              </Tooltip>
              <DialogClose
                render={
                  <IconButton variant="ghost" size="xs" aria-label="Close new project dialog" />
                }
              >
                <X size={14} />
              </DialogClose>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto sm:flex-row sm:overflow-hidden">
            <aside className="flex shrink-0 flex-col gap-2 border-b border-border bg-background/60 p-3 sm:w-56 sm:overflow-y-auto sm:border-b-0 sm:border-r">
              <div className="sm:hidden">
                <Listbox
                  orientation="horizontal"
                  value={activePresetId}
                  onValueChange={handleSelectPresetById}
                  aria-label="Document presets"
                  className="overflow-x-auto pb-0.5 no-scrollbar"
                >
                  {allPresets.map((preset) => (
                    <ListboxItem
                      key={preset.id}
                      value={preset.id}
                      label={preset.label}
                      className="h-8 w-auto shrink-0 border border-border bg-card px-2.5 whitespace-nowrap data-[selected]:border-primary/60"
                    >
                      <span>{preset.label}</span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {preset.width}×{preset.height}
                      </span>
                    </ListboxItem>
                  ))}
                </Listbox>
              </div>

              <div className="hidden flex-1 flex-col gap-2 sm:flex">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Presets</span>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => setIsSavingPreset((v) => !v)}
                    aria-label="Save current dimensions as custom preset"
                  >
                    <Bookmark size={11} aria-hidden="true" />
                    <span>Save</span>
                  </Button>
                </div>

                {isSavingPreset && (
                  <div className="flex items-center gap-1 rounded-md border border-border bg-card p-1.5">
                    <Input
                      type="text"
                      value={newPresetName}
                      onChange={(e) => setNewPresetName(e.target.value)}
                      placeholder={`${width}×${height} Preset`}
                      aria-label="Custom preset name"
                      className="h-6 px-1.5 text-[11px]"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveCustomPreset();
                        }
                      }}
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant="primary"
                      onClick={handleSaveCustomPreset}
                    >
                      Add
                    </Button>
                  </div>
                )}

                <Listbox
                  value={activePresetId}
                  onValueChange={handleSelectPresetById}
                  aria-label="Document presets"
                  className="flex-1"
                >
                  {groupedPresets.map((section, sectionIdx) => (
                    <React.Fragment key={section.group}>
                      {sectionIdx > 0 && <ListboxSeparator />}
                      <ListboxGroup>
                        <ListboxGroupLabel>{section.group}</ListboxGroupLabel>
                        {section.items.map((preset) => (
                          <div key={preset.id} className="group/preset flex items-center gap-0.5">
                            <ListboxItem value={preset.id} label={preset.label} className="flex-1">
                              <span className="truncate">{preset.label}</span>
                              <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                                {preset.width}×{preset.height}
                              </span>
                            </ListboxItem>
                            {preset.custom && (
                              <IconButton
                                type="button"
                                variant="ghost"
                                size="xs"
                                onClick={() => handleDeleteCustomPreset(preset.id)}
                                aria-label={`Delete preset ${preset.label}`}
                                className="opacity-60 hover:text-destructive hover:opacity-100"
                              >
                                <Trash2 size={11} />
                              </IconButton>
                            )}
                          </div>
                        ))}
                      </ListboxGroup>
                    </React.Fragment>
                  ))}
                </Listbox>
              </div>
            </aside>

            <div className="flex flex-1 flex-col gap-3.5 p-4 sm:overflow-y-auto">
              <div
                className="relative flex h-24 items-center justify-center overflow-hidden rounded-lg border border-border bg-canvas select-none"
                aria-hidden="true"
              >
                <div className="relative flex flex-col items-start">
                  <span className="mb-1 max-w-[160px] truncate text-[11px] leading-none font-medium text-primary">
                    {title.trim() || `Untitled-${existingProjectCount + 1}`}
                  </span>
                  <div
                    className={cn(
                      'relative border border-primary transition-all duration-150 ease-out',
                      !backgroundHex && 'checkerboard-alpha'
                    )}
                    style={{
                      width: `${previewRect.width}px`,
                      height: `${previewRect.height}px`,
                      backgroundColor: backgroundHex ?? undefined,
                    }}
                  >
                    <span className="absolute -top-[3px] -left-[3px] h-[5px] w-[5px] border border-primary bg-foreground" />
                    <span className="absolute -top-[3px] -right-[3px] h-[5px] w-[5px] border border-primary bg-foreground" />
                    <span className="absolute -bottom-[3px] -left-[3px] h-[5px] w-[5px] border border-primary bg-foreground" />
                    <span className="absolute -bottom-[3px] -right-[3px] h-[5px] w-[5px] border border-primary bg-foreground" />
                  </div>
                </div>

                <div className="absolute bottom-1.5 right-2.5 flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                  <span>
                    {width} × {height} px
                  </span>
                  <span>·</span>
                  <span>{aspectRatioLabel}</span>
                  <span>·</span>
                  <span>{memoryEstimate}</span>
                </div>
              </div>

              <Field>
                <FieldLabel htmlFor="project-name-input">Name</FieldLabel>
                <Input
                  ref={titleInputRef}
                  id="project-name-input"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`Untitled-${existingProjectCount + 1}`}
                />
              </Field>

              <Field>
                <div className="flex items-center justify-between">
                  <FieldLabel>Dimensions</FieldLabel>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {MIN_CANVAS_DIM} – {MAX_CANVAS_DIM} px
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <StudioNumberInput
                    value={width}
                    onValueChange={handleWidthChange}
                    min={MIN_CANVAS_DIM}
                    max={MAX_CANVAS_DIM}
                    step={1}
                    largeStep={8}
                    prefix="W"
                    aria-label="Width in pixels"
                    className="flex-1"
                  />

                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Toggle
                          pressed={aspectLocked}
                          onPressedChange={handleToggleAspectLock}
                          variant="tint"
                          size="icon-md"
                          aria-label="Toggle aspect ratio lock"
                        />
                      }
                    >
                      {aspectLocked ? <Link2 size={14} /> : <Unlink2 size={14} />}
                    </TooltipTrigger>
                    <TooltipContent>
                      {aspectLocked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                    </TooltipContent>
                  </Tooltip>

                  <StudioNumberInput
                    value={height}
                    onValueChange={handleHeightChange}
                    min={MIN_CANVAS_DIM}
                    max={MAX_CANVAS_DIM}
                    step={1}
                    largeStep={8}
                    prefix="H"
                    aria-label="Height in pixels"
                    className="flex-1"
                  />

                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <IconButton
                          type="button"
                          variant="ghost"
                          size="md"
                          onClick={handleSwapDimensions}
                          aria-label="Swap width and height"
                        />
                      }
                    >
                      <ArrowLeftRight size={13} />
                    </TooltipTrigger>
                    <TooltipContent>Swap width & height</TooltipContent>
                  </Tooltip>
                </div>
              </Field>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Color Mode</FieldLabel>
                  <SegmentedControl<ColorMode>
                    value={colorMode}
                    onValueChange={(next) => next && setColorMode(next as ColorMode)}
                    aria-label="Color mode"
                  >
                    <SegmentedControlIndicator />
                    <SegmentedControlItem value="indexed">Indexed</SegmentedControlItem>
                    <SegmentedControlItem value="rgba">RGBA</SegmentedControlItem>
                  </SegmentedControl>
                </Field>

                <Field>
                  <FieldLabel>Background</FieldLabel>
                  <div className="flex items-center gap-1.5">
                    <SegmentedControl<NewDocumentBgMode>
                      value={bgMode}
                      onValueChange={(next) => next && setBgMode(next as NewDocumentBgMode)}
                      aria-label="Background fill"
                    >
                      <SegmentedControlIndicator />
                      <SegmentedControlItem value="transparent">Clear</SegmentedControlItem>
                      <SegmentedControlItem value="white">White</SegmentedControlItem>
                      <SegmentedControlItem value="black">Black</SegmentedControlItem>
                      <SegmentedControlItem value="custom">Color</SegmentedControlItem>
                    </SegmentedControl>
                    {bgMode === 'custom' && (
                      <ColorSwatchField
                        value={bgCustomHex}
                        onChange={setBgCustomHex}
                        label="Custom background color"
                        className="w-24 shrink-0"
                      />
                    )}
                  </div>
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Pixel Aspect Ratio</FieldLabel>
                  <SegmentedControl<string>
                    value={pixelRatioId}
                    onValueChange={(next) => {
                      const match = PIXEL_RATIOS.find((r) => r.id === next);
                      if (match) {
                        setPixelRatioWidth(match.width);
                        setPixelRatioHeight(match.height);
                      }
                    }}
                    aria-label="Pixel aspect ratio"
                  >
                    <SegmentedControlIndicator />
                    {PIXEL_RATIOS.map((r) => (
                      <SegmentedControlItem key={r.id} value={r.id}>
                        {r.label}
                      </SegmentedControlItem>
                    ))}
                  </SegmentedControl>
                </Field>

                <Field>
                  <FieldLabel>Tile Grid</FieldLabel>
                  <SegmentedControl<string>
                    value={String(gridSize)}
                    onValueChange={(next) => {
                      if (next !== null) setGridSize(Number(next));
                    }}
                    aria-label="Tile grid size"
                  >
                    <SegmentedControlIndicator />
                    {TILE_GRID_SIZES.map((size) => (
                      <SegmentedControlItem key={size} value={String(size)}>
                        {size === 0 ? 'Off' : `${size}px`}
                      </SegmentedControlItem>
                    ))}
                  </SegmentedControl>
                </Field>
              </div>

              <Field>
                <FieldLabel>Starting Palette</FieldLabel>
                <RadioGroup
                  value={paletteId}
                  onValueChange={(next) => next && setPaletteId(next)}
                  className="gap-1"
                >
                  {PALETTES.map((pal) => {
                    const step = Math.max(1, Math.floor(pal.colors.length / 7));
                    const previewColors = pal.colors
                      .filter((_, idx) => idx % step === 0)
                      .slice(0, 7);

                    return (
                      <label
                        key={pal.id}
                        className="flex h-8 cursor-pointer items-center justify-between gap-3 rounded-md border border-border bg-background/60 px-2.5 text-xs text-foreground/85 transition-colors hover:border-border-strong hover:bg-background has-[data-checked]:border-primary/60 has-[data-checked]:bg-primary/10 has-[data-checked]:font-medium has-[data-checked]:text-foreground"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Radio value={pal.id}>
                            <RadioIndicator />
                          </Radio>
                          <div className="flex shrink-0 items-center overflow-hidden rounded-xs border border-border">
                            {previewColors.map((hex, i) => (
                              <span
                                key={`${pal.id}-${hex}-${i}`}
                                className="block h-3 w-2.5"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                          <span className="truncate">{pal.name}</span>
                        </div>

                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                          {pal.colors.length}
                        </span>
                      </label>
                    );
                  })}
                </RadioGroup>
              </Field>
            </div>
          </div>

          <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-t border-border bg-muted/30 px-4">
            <span className="hidden text-[11px] text-muted-foreground sm:inline">
              Enter to create · Esc to cancel
            </span>
            <div className="ml-auto flex items-center gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm">
                Create Sprite
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
