import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Copy,
  Download,
  Edit2,
  Eye,
  Lock,
  Menu as MenuIcon,
  Palette as PaletteIcon,
  Plus,
  RefreshCcw,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  Wand2,
  X,
} from "./Icons";
import type { ColorMode, Frame, SavedPalette } from "../types";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
} from "./ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";
import { Button, IconButton } from "./ui/button";
import { Toggle } from "./ui/toggle";
import { Toolbar } from "./ui/toolbar";
import { ScrollArea } from "./ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "./ui/menu";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "./ui/segmented-control";
import { StudioColorPicker } from "./ui/color-picker";
import { Field, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";
import { studioConfirm } from "./ui/alert-dialog";
import { toast } from "./ui/toast";
import {
  PaletteGrid,
  PaletteGridCell,
  PaletteGridRow,
} from "./palette/palette-grid-react";
import {
  GradientRampDialog,
  PaletteNameDialog,
  type GradientApplyMode,
} from "./palette/PaletteDialogs";
import {
  formatColorReadout,
  getContrastingIndicatorColor,
  getUsedPaletteIndices,
  normalizeHex,
  renderPaletteToPngBlob,
  serializeGPL,
  serializeHexPalette,
  type ColorReadoutMode,
  type PaletteSortMode,
  type RampInterpolationSpace,
} from "../utils/paletteUtils";
import { cn } from "../lib/utils";

type SwatchSize = "compact" | "medium" | "large";

const SWATCH_MIN_PX: Record<SwatchSize, number> = {
  compact: 18,
  medium: 24,
  large: 32,
};

const SWATCH_SIZE_ORDER: readonly SwatchSize[] = ["compact", "medium", "large"];
const READOUT_MODES: readonly ColorReadoutMode[] = ["hex", "rgb", "hsl", "oklch"];

const READOUT_PREFIX: Record<ColorReadoutMode, string> = {
  hex: "",
  rgb: "RGB ",
  hsl: "HSL ",
  oklch: "OKLCH ",
};

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

interface EditingSwatchState {
  index: number;
  originalHex: string;
  draftHex: string;
  draftName: string;
  snapshotPalette: string[];
  snapshotNames?: Record<number, string>;
}

interface ContextMenuState {
  index: number;
  x: number;
  y: number;
}

export interface PaletteProps {
  width?: number;
  colors: string[];
  palettes: SavedPalette[];
  activePaletteId: string;
  primaryColor: string;
  secondaryColor: string;
  frames?: Frame[];
  colorMode?: ColorMode;
  paletteNames?: Record<number, string>;
  onColorSelect: (color: string, isPrimary: boolean) => void;
  onAddColor: (color: string) => void;
  onSelectPalette: (id: string) => void;
  onImportPalette: (file: File) => void;
  onResizeStart?: (e: React.MouseEvent) => void;
  onColorsSelected?: (colors: string[]) => void;
  shadingRamp?: string[];
  density?: "compact" | "touch";
  onPreviewPaletteColor?: (index: number, hex: string) => void;
  onRevertPalettePreview?: (
    snapshotPalette: string[],
    snapshotNames?: Record<number, string>
  ) => void;
  onEditPaletteColor?: (index: number, hex: string, name?: string) => void;
  onDeletePaletteColors?: (indices: number[]) => void;
  onInsertPaletteColorAt?: (index: number, hex: string) => void;
  onReorderPaletteColors?: (fromIndices: number[], targetIndex: number) => void;
  onSortPalette?: (mode: PaletteSortMode) => void;
  onDeduplicatePalette?: () => void;
  onRemoveUnusedColors?: () => void;
  onExtractPaletteFromSprite?: () => void;
  onApplyPaletteGradient?: (
    fromIndex: number,
    toIndex: number,
    space: RampInterpolationSpace
  ) => void;
  onAppendPaletteColors?: (colors: string[], actionLabel?: string) => void;
  onCreatePalette?: (name: string, colors?: string[]) => void;
  onDuplicatePalette?: () => void;
  onRenamePalette?: (name: string) => void;
  onDeletePalette?: (id: string) => void;
}

export const Palette: React.FC<PaletteProps> = ({
  colors,
  palettes,
  activePaletteId,
  primaryColor,
  secondaryColor,
  frames,
  colorMode = "rgba" as ColorMode,
  paletteNames,
  onColorSelect,
  onAddColor,
  onSelectPalette,
  onImportPalette,
  onColorsSelected,
  shadingRamp,
  density = "compact",
  onPreviewPaletteColor,
  onRevertPalettePreview,
  onEditPaletteColor,
  onDeletePaletteColors,
  onInsertPaletteColorAt,
  onReorderPaletteColors,
  onSortPalette,
  onDeduplicatePalette,
  onRemoveUnusedColors,
  onExtractPaletteFromSprite,
  onApplyPaletteGradient,
  onAppendPaletteColors,
  onCreatePalette,
  onDuplicatePalette,
  onRenamePalette,
  onDeletePalette,
}) => {
  const isTouch = density === "touch";
  const panelRef = useRef<HTMLDivElement | null>(null);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [target, setTarget] = useState<"primary" | "secondary">("primary");
  const [locked, setLocked] = useState(true);
  const [rampMode, setRampMode] = useState(false);
  const [localRamp, setLocalRamp] = useState<string[]>(shadingRamp || []);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [swatchSize, setSwatchSize] = useState<SwatchSize>("medium");
  const [highlightUsed, setHighlightUsed] = useState(false);
  const [readoutMode, setReadoutMode] = useState<ColorReadoutMode>("hex");
  const [gridWidth, setGridWidth] = useState(220);

  const [selectionStart, setSelectionStart] = useState<number | null>(null);
  const [selectionEnd, setSelectionEnd] = useState<number | null>(null);
  const [isDraggingRange, setIsDraggingRange] = useState(false);

  const [dragReorderIndices, setDragReorderIndices] = useState<number[] | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);

  const [editingSwatch, setEditingSwatch] = useState<EditingSwatchState | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [nameDialogMode, setNameDialogMode] = useState<"create" | "rename" | null>(null);
  const [gradientDialogOpen, setGradientDialogOpen] = useState(false);

  useEffect(() => {
    if (shadingRamp) setLocalRamp(shadingRamp);
  }, [shadingRamp]);

  useEffect(() => {
    const node = gridContainerRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const updateWidth = () => {
      const next = Math.max(80, node.clientWidth - (isTouch ? 20 : 12));
      setGridWidth(next);
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(node);
    return () => observer.disconnect();
  }, [isTouch]);

  const gapPx = isTouch ? 6 : 2;
  const minCellPx = isTouch ? 40 : SWATCH_MIN_PX[swatchSize];
  const columns = Math.max(1, Math.floor((gridWidth + gapPx) / (minCellPx + gapPx)));

  const usedIndices = useMemo(() => {
    if (!frames || frames.length === 0) return new Set<number>();
    return getUsedPaletteIndices(frames, colors, colorMode).usedIndices;
  }, [frames, colors, colorMode]);

  const activePalette = useMemo(
    () => palettes.find((p) => p.id === activePaletteId),
    [palettes, activePaletteId]
  );

  const paletteItems = useMemo(
    () => palettes.map((p) => ({ value: p.id, label: p.name })),
    [palettes]
  );

  const latestRef = useRef({
    isDraggingRange,
    dragReorderIndices,
    dropTargetIndex,
    selectionStart,
    selectionEnd,
    colors,
    target,
    locked,
    rampMode,
    localRamp,
    onColorSelect,
    onColorsSelected,
    onReorderPaletteColors,
  });

  useLayoutEffect(() => {
    latestRef.current = {
      isDraggingRange,
      dragReorderIndices,
      dropTargetIndex,
      selectionStart,
      selectionEnd,
      colors,
      target,
      locked,
      rampMode,
      localRamp,
      onColorSelect,
      onColorsSelected,
      onReorderPaletteColors,
    };
  });

  useEffect(() => {
    if (!isDraggingRange && !dragReorderIndices) return;
    const handleGlobalPointerUp = () => {
      const cur = latestRef.current;
      if (cur.dragReorderIndices && cur.dropTargetIndex !== null) {
        cur.onReorderPaletteColors?.(cur.dragReorderIndices, cur.dropTargetIndex);
        setSelectionStart(cur.dropTargetIndex);
        setSelectionEnd(cur.dropTargetIndex);
      }
      setDragReorderIndices(null);
      setDropTargetIndex(null);

      if (cur.isDraggingRange) {
        latestRef.current.isDraggingRange = false;
        setIsDraggingRange(false);
        if (
          cur.selectionStart !== null &&
          cur.selectionEnd !== null &&
          cur.selectionStart !== cur.selectionEnd
        ) {
          const start = Math.min(cur.selectionStart, cur.selectionEnd);
          const end = Math.max(cur.selectionStart, cur.selectionEnd);
          const ramp = cur.colors.slice(start, end + 1);
          setLocalRamp(ramp);
          cur.onColorsSelected?.(ramp);
        }
      }
    };
    window.addEventListener("pointerup", handleGlobalPointerUp);
    return () => window.removeEventListener("pointerup", handleGlobalPointerUp);
  }, [isDraggingRange, dragReorderIndices]);

  const openSwatchEditor = useCallback(
    (index: number) => {
      const hex = colors[index];
      if (!hex) return;
      const normalized = normalizeHex(hex) ?? hex;
      setEditingSwatch({
        index,
        originalHex: normalized,
        draftHex: normalized,
        draftName: paletteNames?.[index] ?? "",
        snapshotPalette: [...colors],
        snapshotNames: paletteNames ? { ...paletteNames } : undefined,
      });
    },
    [colors, paletteNames]
  );

  const cancelSwatchEditor = useCallback(() => {
    if (!editingSwatch) return;
    onRevertPalettePreview?.(
      editingSwatch.snapshotPalette,
      editingSwatch.snapshotNames
    );
    setEditingSwatch(null);
  }, [editingSwatch, onRevertPalettePreview]);

  const commitSwatchEditor = useCallback(() => {
    if (!editingSwatch) return;
    const trimmedName = editingSwatch.draftName.trim();
    onEditPaletteColor?.(
      editingSwatch.index,
      editingSwatch.draftHex,
      trimmedName || undefined
    );
    setEditingSwatch(null);
  }, [editingSwatch, onEditPaletteColor]);

  const handleDraftHexChange = useCallback(
    (nextHex: string) => {
      setEditingSwatch((prev) => {
        if (!prev) return prev;
        onPreviewPaletteColor?.(prev.index, nextHex);
        return { ...prev, draftHex: nextHex };
      });
    },
    [onPreviewPaletteColor]
  );

  const selMin =
    selectionStart !== null && selectionEnd !== null
      ? Math.min(selectionStart, selectionEnd)
      : -1;
  const selMax =
    selectionStart !== null && selectionEnd !== null
      ? Math.max(selectionStart, selectionEnd)
      : -1;
  const hasMultiSelection = selMin !== -1 && selMax > selMin;

  const selectedIndices = useMemo(() => {
    if (selMin === -1) return [] as number[];
    const out: number[] = [];
    for (let i = selMin; i <= selMax; i++) {
      if (i >= 0 && i < colors.length) out.push(i);
    }
    return out;
  }, [selMin, selMax, colors.length]);

  const handleSwatchPointerDown = (
    idx: number,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    const cur = latestRef.current;
    const picked = cur.colors[idx];
    if (!picked) return;

    if (e.button === 2) {
      if (!cur.locked || e.shiftKey) {
        setContextMenu({ index: idx, x: e.clientX, y: e.clientY });
      } else {
        cur.onColorSelect(picked, false);
        setTarget("secondary");
      }
      return;
    }

    if (e.button !== 0) return;

    if (cur.rampMode) {
      const nextRamp = cur.localRamp.includes(picked)
        ? cur.localRamp.filter((c) => c !== picked)
        : [...cur.localRamp, picked];
      setLocalRamp(nextRamp);
      cur.onColorsSelected?.(nextRamp);
      return;
    }

    if (e.shiftKey && cur.selectionStart !== null) {
      latestRef.current.selectionEnd = idx;
      setSelectionEnd(idx);
      const start = Math.min(cur.selectionStart, idx);
      const end = Math.max(cur.selectionStart, idx);
      if (cur.onColorsSelected && end > start) {
        const ramp = cur.colors.slice(start, end + 1);
        setLocalRamp(ramp);
        cur.onColorsSelected(ramp);
      }
      return;
    }

    if (!cur.locked && !isTouch && cur.onReorderPaletteColors) {
      const moving =
        selMin !== -1 && idx >= selMin && idx <= selMax ? selectedIndices : [idx];
      setDragReorderIndices(moving);
      setDropTargetIndex(idx);
    } else if (!isTouch) {
      latestRef.current.isDraggingRange = true;
      setIsDraggingRange(true);
    }

    latestRef.current.selectionStart = idx;
    latestRef.current.selectionEnd = idx;
    setSelectionStart(idx);
    setSelectionEnd(idx);
    cur.onColorSelect(picked, isTouch ? cur.target === "primary" : true);
    if (!isTouch) setTarget("primary");
  };

  const handleSwatchPointerEnter = (idx: number) => {
    setHoveredIdx(idx);
    if (latestRef.current.dragReorderIndices) {
      setDropTargetIndex(idx);
      return;
    }
    if (
      latestRef.current.isDraggingRange &&
      latestRef.current.selectionStart !== null
    ) {
      latestRef.current.selectionEnd = idx;
      setSelectionEnd(idx);
    }
  };

  const handleGridWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const curIdx = SWATCH_SIZE_ORDER.indexOf(swatchSize);
    const nextIdx =
      e.deltaY < 0
        ? Math.min(SWATCH_SIZE_ORDER.length - 1, curIdx + 1)
        : Math.max(0, curIdx - 1);
    setSwatchSize(SWATCH_SIZE_ORDER[nextIdx]);
  };

  const handleDeletePaletteClick = async () => {
    if (!activePalette || !onDeletePalette || palettes.length <= 1) return;
    const ok = await studioConfirm({
      title: `Delete "${activePalette.name}"?`,
      description:
        "This removes the palette from your project library. You can undo this change with Ctrl+Z.",
      confirmLabel: "Delete Palette",
      destructive: true,
      agentConfirm: `Delete palette ${activePalette.name}`,
    });
    if (ok) {
      onDeletePalette(activePalette.id);
    }
  };

  const handleExportGPL = () => {
    const name = activePalette?.name || "PixelForge Palette";
    const text = serializeGPL(name, colors, paletteNames);
    const safeName = name.replace(/[^a-z0-9-_]+/gi, "_").toLowerCase();
    triggerBlobDownload(new Blob([text], { type: "text/plain;charset=utf-8" }), `${safeName}.gpl`);
    toast.success(`Exported ${safeName}.gpl`);
  };

  const handleExportHex = () => {
    const name = activePalette?.name || "PixelForge Palette";
    const text = serializeHexPalette(colors);
    const safeName = name.replace(/[^a-z0-9-_]+/gi, "_").toLowerCase();
    triggerBlobDownload(new Blob([text], { type: "text/plain;charset=utf-8" }), `${safeName}.hex`);
    toast.success(`Exported ${safeName}.hex`);
  };

  const handleExportPng = async () => {
    const name = activePalette?.name || "PixelForge Palette";
    const safeName = name.replace(/[^a-z0-9-_]+/gi, "_").toLowerCase();
    const blob = await renderPaletteToPngBlob(colors);
    if (!blob) {
      toast.error("Failed to render palette PNG");
      return;
    }
    triggerBlobDownload(blob, `${safeName}-palette.png`);
    toast.success(`Exported ${safeName}-palette.png`);
  };

  const handleCopyHex = (hex: string) => {
    const upper = hex.toUpperCase();
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(upper).catch(() => {});
    }
    toast.info(`Copied ${upper}`);
  };

  const handleGradientDialogApply = (
    generatedColors: string[],
    mode: GradientApplyMode
  ) => {
    if (mode === "append") {
      onAppendPaletteColors?.(generatedColors, "Add Gradient Ramp");
    } else if (onColorsSelected) {
      setLocalRamp(generatedColors);
      onColorsSelected(generatedColors);
    }
  };

  const primaryNorm = normalizeHex(primaryColor) ?? primaryColor.toLowerCase();
  const secondaryNorm = normalizeHex(secondaryColor) ?? secondaryColor.toLowerCase();

  const rows = useMemo(() => {
    const out: { rowIndex: number; items: { color: string; index: number; colIndex: number }[] }[] =
      [];
    for (let i = 0; i < colors.length; i += columns) {
      const rowIndex = Math.floor(i / columns);
      const slice = colors.slice(i, i + columns).map((color, offset) => ({
        color,
        index: i + offset,
        colIndex: offset,
      }));
      out.push({ rowIndex, items: slice });
    }
    return out;
  }, [colors, columns]);

  const footerIndex =
    hoveredIdx !== null && hoveredIdx < colors.length
      ? hoveredIdx
      : colors.findIndex((c) => (normalizeHex(c) ?? c.toLowerCase()) === primaryNorm);
  const footerColor =
    footerIndex >= 0 && colors[footerIndex] ? colors[footerIndex] : primaryColor;
  const footerName = footerIndex >= 0 ? paletteNames?.[footerIndex] : undefined;

  const contextColor =
    contextMenu !== null ? colors[contextMenu.index] : undefined;

  return (
    <div
      ref={panelRef}
      className="flex h-full w-full flex-col overflow-hidden bg-card font-sans select-none"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".gpl,.ase,.hex,.txt,.png"
        aria-label="Import palette file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onImportPalette(file);
          e.target.value = "";
        }}
      />

      <div
        className={cn(
          "flex shrink-0 items-center gap-1 border-b border-border bg-background/50 px-2",
          isTouch ? "h-12 gap-1.5" : "h-8"
        )}
      >
        <Select<string>
          value={activePaletteId}
          items={paletteItems}
          onValueChange={(nextId) => {
            if (nextId) onSelectPalette(nextId);
          }}
        >
          <SelectTrigger
            aria-label="Active palette"
            className={cn(
              "min-w-0 flex-1 border-input px-2 font-medium",
              isTouch ? "h-9 text-xs" : "h-6 text-[11px]"
            )}
          >
            <SelectValue placeholder="Select palette" />
          </SelectTrigger>
          <SelectContent className="w-60 p-1">
            {palettes.map((p) => (
              <SelectItem
                key={p.id}
                value={p.id}
                label={p.name}
                className="flex-col items-stretch py-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{p.name}</span>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                    {p.colors.length}
                  </span>
                </div>
                <div className="mt-1 flex h-1.5 w-full overflow-hidden rounded-xs bg-background">
                  {p.colors.slice(0, 14).map((c, ci) => (
                    <div
                      key={`${p.id}-${ci}`}
                      style={{ backgroundColor: c }}
                      className="h-full flex-1"
                    />
                  ))}
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Toolbar aria-label="Palette actions" className="gap-0.5">
          <Tooltip>
            <TooltipTrigger
              render={
                <Toggle
                  pressed={!locked}
                  onPressedChange={(unlocked) => setLocked(!unlocked)}
                  variant="tint"
                  size={isTouch ? "touch" : "icon-sm"}
                  aria-label={
                    locked
                      ? "Unlock palette to reorder and edit swatches"
                      : "Lock palette for paint mode"
                  }
                  className={cn(!isTouch && "h-6 w-6")}
                />
              }
            >
              {locked ? (
                <Lock size={isTouch ? 15 : 12} />
              ) : (
                <Unlock size={isTouch ? 15 : 12} />
              )}
            </TooltipTrigger>
            <TooltipContent side="top">
              {locked
                ? "Locked (Paint Mode) — Click to Unlock Reorder & Delete"
                : "Unlocked (Organize Mode) — Drag to Reorder, Right-Click for Menu"}
            </TooltipContent>
          </Tooltip>

          {onColorsSelected && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Toggle
                    pressed={rampMode}
                    onPressedChange={setRampMode}
                    variant="tint"
                    size={isTouch ? "touch" : "icon-sm"}
                    aria-label="Edit Shading Ink Ramp"
                    className={cn(!isTouch && "h-6 w-6")}
                  />
                }
              >
                <Sparkles size={isTouch ? 15 : 12} />
              </TooltipTrigger>
              <TooltipContent side="top">Tap Swatches to Build Shading Ramp</TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  variant="ghost"
                  size={isTouch ? "touch" : "xs"}
                  aria-label="Add Primary Color to Palette"
                  onClick={() => onAddColor(primaryColor)}
                />
              }
            >
              <Plus size={isTouch ? 15 : 12} />
            </TooltipTrigger>
            <TooltipContent side="top">Add Primary Color to Palette</TooltipContent>
          </Tooltip>

          <Menu>
            <MenuTrigger
              render={
                <IconButton
                  variant="ghost"
                  size={isTouch ? "touch" : "xs"}
                  aria-label="Palette options menu"
                />
              }
            >
              <MenuIcon size={isTouch ? 15 : 12} />
            </MenuTrigger>
            <MenuContent align="end" className="w-56">
              <MenuGroup>
                <MenuGroupLabel>Palette</MenuGroupLabel>
                {onCreatePalette && (
                  <MenuItem onSelect={() => setNameDialogMode("create")}>
                    <MenuItemIcon>
                      <Plus className="h-3.5 w-3.5" />
                    </MenuItemIcon>
                    New Palette…
                  </MenuItem>
                )}
                {onDuplicatePalette && (
                  <MenuItem onSelect={onDuplicatePalette}>
                    <MenuItemIcon>
                      <Copy className="h-3.5 w-3.5" />
                    </MenuItemIcon>
                    Duplicate Palette
                  </MenuItem>
                )}
                {onRenamePalette && (
                  <MenuItem onSelect={() => setNameDialogMode("rename")}>
                    <MenuItemIcon>
                      <Edit2 className="h-3.5 w-3.5" />
                    </MenuItemIcon>
                    Rename Palette…
                  </MenuItem>
                )}
                {onDeletePalette && (
                  <MenuItem
                    destructive
                    disabled={palettes.length <= 1}
                    onSelect={handleDeletePaletteClick}
                  >
                    <MenuItemIcon>
                      <Trash2 className="h-3.5 w-3.5" />
                    </MenuItemIcon>
                    Delete Palette
                  </MenuItem>
                )}
              </MenuGroup>

              <MenuSeparator />

              <MenuGroup>
                <MenuGroupLabel>Generate &amp; Organize</MenuGroupLabel>
                {onExtractPaletteFromSprite && (
                  <MenuItem onSelect={onExtractPaletteFromSprite}>
                    <MenuItemIcon>
                      <Wand2 className="h-3.5 w-3.5" />
                    </MenuItemIcon>
                    Create Palette from Sprite
                  </MenuItem>
                )}
                <MenuItem onSelect={() => setGradientDialogOpen(true)}>
                  <MenuItemIcon>
                    <Sparkles className="h-3.5 w-3.5" />
                  </MenuItemIcon>
                  Generate Gradient Ramp…
                </MenuItem>

                {onSortPalette && (
                  <MenuSub>
                    <MenuSubTrigger>
                      <MenuItemIcon>
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                      </MenuItemIcon>
                      Sort Colors
                    </MenuSubTrigger>
                    <MenuSubContent className="w-48">
                      <MenuItem onSelect={() => onSortPalette("hue")}>
                        By Hue (OKLCH)
                      </MenuItem>
                      <MenuItem onSelect={() => onSortPalette("lightness")}>
                        By Lightness (OKLCH)
                      </MenuItem>
                      <MenuItem onSelect={() => onSortPalette("chroma")}>
                        By Chroma (OKLCH)
                      </MenuItem>
                      <MenuItem onSelect={() => onSortPalette("luminance")}>
                        By Luminance
                      </MenuItem>
                      <MenuSeparator />
                      <MenuItem onSelect={() => onSortPalette("reverse")}>
                        Reverse Order
                      </MenuItem>
                    </MenuSubContent>
                  </MenuSub>
                )}

                {(onDeduplicatePalette || onRemoveUnusedColors) && (
                  <MenuSub>
                    <MenuSubTrigger>
                      <MenuItemIcon>
                        <RefreshCcw className="h-3.5 w-3.5" />
                      </MenuItemIcon>
                      Cleanup
                    </MenuSubTrigger>
                    <MenuSubContent className="w-48">
                      {onDeduplicatePalette && (
                        <MenuItem onSelect={onDeduplicatePalette}>
                          Deduplicate Colors
                        </MenuItem>
                      )}
                      {onRemoveUnusedColors && (
                        <MenuItem onSelect={onRemoveUnusedColors}>
                          Remove Unused Colors
                        </MenuItem>
                      )}
                    </MenuSubContent>
                  </MenuSub>
                )}
              </MenuGroup>

              <MenuSeparator />

              <MenuSub>
                <MenuSubTrigger>
                  <MenuItemIcon>
                    <Eye className="h-3.5 w-3.5" />
                  </MenuItemIcon>
                  Swatch Size
                </MenuSubTrigger>
                <MenuSubContent className="w-40">
                  <MenuRadioGroup
                    value={swatchSize}
                    onValueChange={(next) => {
                      if (
                        next === "compact" ||
                        next === "medium" ||
                        next === "large"
                      ) {
                        setSwatchSize(next);
                      }
                    }}
                  >
                    <MenuRadioItem value="compact">Compact</MenuRadioItem>
                    <MenuRadioItem value="medium">Medium</MenuRadioItem>
                    <MenuRadioItem value="large">Large</MenuRadioItem>
                  </MenuRadioGroup>
                </MenuSubContent>
              </MenuSub>

              <MenuCheckboxItem
                value="highlight-used"
                checked={highlightUsed}
                onCheckedChange={setHighlightUsed}
              >
                Mark Used Colors
              </MenuCheckboxItem>

              <MenuSeparator />

              <MenuItem onSelect={() => fileInputRef.current?.click()}>
                <MenuItemIcon>
                  <Upload className="h-3.5 w-3.5" />
                </MenuItemIcon>
                Import Palette…
                <MenuShortcut>.gpl/.hex/.ase</MenuShortcut>
              </MenuItem>

              <MenuSub>
                <MenuSubTrigger>
                  <MenuItemIcon>
                    <Download className="h-3.5 w-3.5" />
                  </MenuItemIcon>
                  Export Palette
                </MenuSubTrigger>
                <MenuSubContent className="w-48">
                  <MenuItem onSelect={handleExportGPL}>
                    GIMP / Aseprite (.gpl)
                  </MenuItem>
                  <MenuItem onSelect={handleExportHex}>
                    Lospec Hex List (.hex)
                  </MenuItem>
                  <MenuItem onSelect={handleExportPng}>
                    PNG Swatch Strip (.png)
                  </MenuItem>
                </MenuSubContent>
              </MenuSub>
            </MenuContent>
          </Menu>
        </Toolbar>
      </div>

      {isTouch && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-background/30 px-2.5 py-2">
          <SegmentedControl<"primary" | "secondary">
            aria-label="Active color slot"
            value={target}
            onValueChange={(next) => {
              if (next) setTarget(next);
            }}
            className="w-auto flex-1 max-w-[240px]"
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value="primary" className="h-8">
              <span
                className="h-3.5 w-3.5 rounded-xs border border-border-strong"
                style={{ backgroundColor: primaryColor }}
              />
              Primary
            </SegmentedControlItem>
            <SegmentedControlItem value="secondary" className="h-8">
              <span
                className="h-3.5 w-3.5 rounded-xs border border-border-strong"
                style={{ backgroundColor: secondaryColor }}
              />
              Secondary
            </SegmentedControlItem>
          </SegmentedControl>
          <span className="font-mono text-[11px] uppercase text-muted-foreground tabular-nums">
            {target === "primary" ? primaryColor : secondaryColor}
          </span>
        </div>
      )}

      {hasMultiSelection && !rampMode && (
        <div className="flex shrink-0 items-center justify-between gap-1 border-b border-border bg-primary/10 px-2 py-1">
          <span className="font-mono text-[10px] font-medium text-primary tabular-nums">
            {selectedIndices.length} sel (#{selMin}–#{selMax})
          </span>
          <div className="flex items-center gap-1">
            {onApplyPaletteGradient && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => onApplyPaletteGradient(selMin, selMax, "oklch")}
                aria-label="Interpolate OKLCH gradient across selected swatches"
                className="h-5 px-1.5 text-[10px]"
              >
                Gradient
              </Button>
            )}
            {onDeletePaletteColors && selectedIndices.length < colors.length && (
              <IconButton
                variant="ghost"
                size="xs"
                onClick={() => {
                  onDeletePaletteColors(selectedIndices);
                  setSelectionStart(null);
                  setSelectionEnd(null);
                }}
                aria-label="Delete selected swatches"
                className="h-5 w-5 text-destructive hover:bg-destructive/15 hover:text-destructive"
              >
                <Trash2 className="h-3 w-3" />
              </IconButton>
            )}
            <IconButton
              variant="ghost"
              size="xs"
              onClick={() => {
                setSelectionStart(null);
                setSelectionEnd(null);
              }}
              aria-label="Clear swatch selection"
              className="h-5 w-5"
            >
              <X className="h-3 w-3" />
            </IconButton>
          </div>
        </div>
      )}

      {(rampMode || localRamp.length > 1) && onColorsSelected && (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-border bg-background/40 px-2 py-1.5">
          <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
            Ramp
          </span>
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto no-scrollbar">
            {localRamp.length === 0 ? (
              <span className="text-[11px] text-muted-foreground/75">
                Tap swatches to add shading stops
              </span>
            ) : (
              localRamp.map((c, idx) => (
                <Button
                  key={`${c}-${idx}`}
                  variant="ghost"
                  size="xs"
                  aria-label={`Remove ${c} from shading ramp`}
                  onClick={() => {
                    const next = localRamp.filter((_, i) => i !== idx);
                    setLocalRamp(next);
                    onColorsSelected(next);
                  }}
                  className={cn(
                    "shrink-0 rounded-xs border border-white/25 p-0 transition-transform hover:scale-110",
                    isTouch ? "h-6 w-6" : "h-4 w-4"
                  )}
                  style={{ backgroundColor: c }}
                />
              ))
            )}
          </div>
          {localRamp.length > 0 && (
            <IconButton
              variant="ghost"
              size="xs"
              onClick={() => {
                setLocalRamp([]);
                onColorsSelected([]);
              }}
              aria-label="Clear shading ramp"
            >
              <X size={11} />
            </IconButton>
          )}
        </div>
      )}

      <ScrollArea className="min-h-0 flex-1 bg-canvas/40">
        <div
          ref={gridContainerRef}
          className={cn(isTouch ? "p-2.5" : "p-1.5")}
          onPointerLeave={() => setHoveredIdx(null)}
          onWheel={handleGridWheel}
        >
          <PaletteGrid
            aria-label="Document color palette"
            columns={columns}
            count={colors.length}
            locked={locked}
            onActivateSwatch={(idx, role) => {
              const picked = colors[idx];
              if (!picked) return;
              setSelectionStart(idx);
              setSelectionEnd(idx);
              onColorSelect(picked, role === "primary");
              setTarget(role);
            }}
            onExtendSelection={(fromIdx, toIdx) => {
              const anchor = selectionStart ?? fromIdx;
              setSelectionStart(anchor);
              setSelectionEnd(toIdx);
              const start = Math.min(anchor, toIdx);
              const end = Math.max(anchor, toIdx);
              if (onColorsSelected && end > start) {
                const ramp = colors.slice(start, end + 1);
                setLocalRamp(ramp);
                onColorsSelected(ramp);
              }
            }}
            onEditSwatch={(idx) => openSwatchEditor(idx)}
            onDeleteSwatch={(idx) => {
              if (!onDeletePaletteColors || colors.length <= 1) return;
              onDeletePaletteColors([idx]);
            }}
            onMoveSwatch={(idx, delta) => {
              if (!onReorderPaletteColors) return;
              onReorderPaletteColors([idx], idx + delta);
            }}
            className="flex flex-col"
            style={{ gap: `${gapPx}px` }}
          >
            {rows.map((row) => (
              <PaletteGridRow
                key={row.rowIndex}
                rowIndex={row.rowIndex}
                className="grid"
                style={{
                  gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                  gap: `${gapPx}px`,
                }}
              >
                {row.items.map(({ color, index, colIndex }) => {
                  const colorNorm = normalizeHex(color) ?? color.toLowerCase();
                  const isPrimary = primaryNorm === colorNorm;
                  const isSecondary = secondaryNorm === colorNorm;
                  const isUsed = usedIndices.has(index);
                  const inSelection =
                    (selMin !== -1 && index >= selMin && index <= selMax) ||
                    (rampMode &&
                      localRamp.some(
                        (c) => (normalizeHex(c) ?? c.toLowerCase()) === colorNorm
                      ));
                  const isTargetActive =
                    (target === "primary" && isPrimary) ||
                    (target === "secondary" && isSecondary);
                  const isDropTarget =
                    dragReorderIndices !== null && dropTargetIndex === index;
                  const swatchName = paletteNames?.[index];
                  const swatchLabel = swatchName
                    ? `Swatch #${index}: ${swatchName} (${color.toUpperCase()})`
                    : `Swatch #${index}: ${color.toUpperCase()}`;
                  const indicatorColor = getContrastingIndicatorColor(color);

                  const cell = (
                    <PaletteGridCell
                      key={`swatch-${index}`}
                      value={`swatch-${index}`}
                      index={index}
                      color={color}
                      label={swatchLabel}
                      selected={inSelection}
                      primary={isPrimary}
                      secondary={isSecondary}
                      used={isUsed}
                      colIndex={colIndex}
                      rowIndex={row.rowIndex}
                      aria-label={swatchLabel}
                      className={cn(
                        "group relative aspect-square overflow-hidden rounded-[3px] border border-white/10 transition-transform active:scale-95 cursor-pointer outline-none focus-visible:z-30 focus-visible:ring-2 focus-visible:ring-ring",
                        isTouch && "min-h-10 rounded-md",
                        !locked && "cursor-grab active:cursor-grabbing",
                        isDropTarget && "z-30 ring-2 ring-amber-400",
                        inSelection
                          ? "z-20 scale-[1.03] ring-2 ring-primary shadow-md"
                          : isPrimary || isSecondary
                            ? "z-10 ring-1 ring-white/85 ring-inset"
                            : "hover:z-10 hover:ring-1 hover:ring-white/60"
                      )}
                      style={{ backgroundColor: color }}
                      onPointerDown={(e) => {
                        if (!isTouch && e.button === 0) {
                          e.currentTarget.focus({ preventScroll: true });
                        }
                        handleSwatchPointerDown(index, e);
                      }}
                      onPointerEnter={() => handleSwatchPointerEnter(index)}
                      onDoubleClick={(e) => {
                        e.preventDefault();
                        openSwatchEditor(index);
                      }}
                      onContextMenu={(e) => e.preventDefault()}
                    >
                      {isPrimary && (
                        <div className="pointer-events-none absolute top-0 left-0 h-0 w-0 border-t-[7px] border-r-[7px] border-t-primary border-r-transparent" />
                      )}
                      {isSecondary && (
                        <div className="pointer-events-none absolute right-0 bottom-0 h-0 w-0 border-b-[7px] border-l-[7px] border-b-white border-l-transparent" />
                      )}
                      {isTargetActive && (
                        <div
                          className="pointer-events-none absolute inset-0 m-auto h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: indicatorColor }}
                        />
                      )}
                      {highlightUsed && isUsed && !isTargetActive && (
                        <div
                          className="pointer-events-none absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full opacity-90"
                          style={{ backgroundColor: indicatorColor }}
                        />
                      )}
                    </PaletteGridCell>
                  );

                  if (isTouch) return cell;

                  return (
                    <Tooltip key={`tip-${index}`} delay={500}>
                      <TooltipTrigger render={cell} />
                      <TooltipContent side="top" className="flex-col items-center gap-0.5">
                        <span className="font-mono text-[11px] font-semibold uppercase tabular-nums">
                          #{index} {color}
                          {swatchName ? ` · ${swatchName}` : ""}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {locked
                            ? "L: Primary · R: Secondary · Dbl-Click: Edit"
                            : "Drag: Reorder · R: Menu · Dbl-Click: Edit"}
                        </span>
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </PaletteGridRow>
            ))}
          </PaletteGrid>
        </div>
      </ScrollArea>

      {!isTouch && (
        <div className="flex h-6 shrink-0 items-center justify-between gap-1.5 border-t border-border bg-card px-2 font-mono text-[10px] text-muted-foreground tabular-nums">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-[2px] border border-border-strong"
              style={{ backgroundColor: footerColor }}
            />
            {footerIndex >= 0 && (
              <span className="shrink-0 text-foreground/80">#{footerIndex}</span>
            )}
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                const nextIdx =
                  (READOUT_MODES.indexOf(readoutMode) + 1) % READOUT_MODES.length;
                setReadoutMode(READOUT_MODES[nextIdx]);
              }}
              aria-label={`Color readout format: ${readoutMode}. Click to cycle HEX, RGB, HSL, OKLCH.`}
              className="h-5 min-w-0 truncate px-1 font-mono text-[10px] text-muted-foreground hover:text-foreground"
            >
              {READOUT_PREFIX[readoutMode]}
              {formatColorReadout(footerColor)[readoutMode]}
            </Button>
            {footerName && (
              <span className="truncate font-sans text-[10px] text-muted-foreground/80">
                {footerName}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span
              className={cn(
                "rounded-xs px-1 text-[9px] font-semibold tracking-wider uppercase",
                colorMode === "indexed"
                  ? "bg-primary/20 text-primary"
                  : "bg-muted text-muted-foreground"
              )}
              title={
                colorMode === "indexed"
                  ? "Indexed Mode: editing a swatch recolors matching sprite pixels live"
                  : "RGBA Mode: colors are stored directly per pixel"
              }
            >
              {colorMode === "indexed" ? "IDX" : "RGBA"}
            </span>
            <span title={`${usedIndices.size} of ${colors.length} swatches used in sprite`}>
              {frames ? `${usedIndices.size}/${colors.length}` : `${colors.length}`}
            </span>
          </div>
        </div>
      )}

      <Popover
        open={editingSwatch !== null}
        modal={false}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) cancelSwatchEditor();
        }}
      >
        <PopoverContent
          anchor={panelRef.current}
          side="left"
          align="start"
          sideOffset={8}
          className="w-72 p-3"
        >
          {editingSwatch && (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <PopoverTitle className="flex items-center gap-1.5">
                    <PaletteIcon className="h-3.5 w-3.5 text-primary" />
                    Edit Swatch #{editingSwatch.index}
                  </PopoverTitle>
                  <PopoverDescription>
                    {colorMode === "indexed"
                      ? "Live-updates every indexed pixel using this swatch."
                      : "Updates this palette entry."}
                  </PopoverDescription>
                </div>
                <IconButton
                  variant="ghost"
                  size="xs"
                  aria-label="Cancel swatch edit"
                  onClick={cancelSwatchEditor}
                >
                  <X className="h-3.5 w-3.5" />
                </IconButton>
              </div>

              <StudioColorPicker
                value={editingSwatch.draftHex}
                originalColor={editingSwatch.originalHex}
                onChange={handleDraftHexChange}
                palette={colors}
                showHarmonies={false}
                aria-label={`Edit swatch #${editingSwatch.index} color`}
              />

              <Field>
                <FieldLabel className="text-[11px]">Swatch Name (optional)</FieldLabel>
                <Input
                  value={editingSwatch.draftName}
                  onValueChange={(next) =>
                    setEditingSwatch((prev) =>
                      prev ? { ...prev, draftName: next } : prev
                    )
                  }
                  placeholder="e.g. Skin Shadow"
                  className="h-7 text-xs"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitSwatchEditor();
                    }
                  }}
                />
              </Field>

              <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-border">
                <Button variant="secondary" size="xs" onClick={cancelSwatchEditor}>
                  Cancel
                </Button>
                <Button variant="primary" size="xs" onClick={commitSwatchEditor}>
                  Apply
                </Button>
              </div>
            </div>
          )}
        </PopoverContent>
      </Popover>

      <Menu
        open={contextMenu !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setContextMenu(null);
        }}
      >
        <MenuContent
          anchor={
            contextMenu ? { x: contextMenu.x, y: contextMenu.y } : null
          }
          side="bottom"
          align="start"
          className="w-52"
        >
          {contextMenu !== null && contextColor && (
            <>
              <MenuGroup>
                <MenuGroupLabel className="flex items-center gap-1.5 font-mono">
                  <span
                    className="h-2.5 w-2.5 rounded-xs border border-border-strong"
                    style={{ backgroundColor: contextColor }}
                  />
                  #{contextMenu.index} {contextColor.toUpperCase()}
                </MenuGroupLabel>
                <MenuItem
                  onSelect={() => {
                    const idx = contextMenu.index;
                    setContextMenu(null);
                    openSwatchEditor(idx);
                  }}
                >
                  <MenuItemIcon>
                    <Edit2 className="h-3.5 w-3.5" />
                  </MenuItemIcon>
                  Edit Color &amp; Name…
                  <MenuShortcut>E</MenuShortcut>
                </MenuItem>
              </MenuGroup>
              <MenuSeparator />
              <MenuItem
                onSelect={() => {
                  onColorSelect(contextColor, true);
                  setTarget("primary");
                }}
              >
                Set as Primary
              </MenuItem>
              <MenuItem
                onSelect={() => {
                  onColorSelect(contextColor, false);
                  setTarget("secondary");
                }}
              >
                Set as Secondary
              </MenuItem>
              {onEditPaletteColor && (
                <MenuItem
                  onSelect={() =>
                    onEditPaletteColor(
                      contextMenu.index,
                      primaryColor,
                      paletteNames?.[contextMenu.index]
                    )
                  }
                >
                  Replace with Primary
                </MenuItem>
              )}
              {onInsertPaletteColorAt && (
                <MenuItem
                  onSelect={() =>
                    onInsertPaletteColorAt(contextMenu.index, primaryColor)
                  }
                >
                  Insert Primary Before
                </MenuItem>
              )}
              {onInsertPaletteColorAt && (
                <MenuItem
                  onSelect={() =>
                    onInsertPaletteColorAt(contextMenu.index + 1, contextColor)
                  }
                >
                  Duplicate Swatch
                </MenuItem>
              )}
              <MenuItem onSelect={() => handleCopyHex(contextColor)}>
                <MenuItemIcon>
                  <Copy className="h-3.5 w-3.5" />
                </MenuItemIcon>
                Copy Hex
              </MenuItem>
              {onDeletePaletteColors && (
                <>
                  <MenuSeparator />
                  <MenuItem
                    destructive
                    disabled={colors.length <= 1}
                    onSelect={() => onDeletePaletteColors([contextMenu.index])}
                  >
                    <MenuItemIcon>
                      <Trash2 className="h-3.5 w-3.5" />
                    </MenuItemIcon>
                    Delete Swatch
                    <MenuShortcut>Del</MenuShortcut>
                  </MenuItem>
                </>
              )}
            </>
          )}
        </MenuContent>
      </Menu>

      <PaletteNameDialog
        open={nameDialogMode !== null}
        mode={nameDialogMode ?? "create"}
        initialName={
          nameDialogMode === "rename"
            ? activePalette?.name ?? ""
            : `Palette ${palettes.length + 1}`
        }
        onClose={() => setNameDialogMode(null)}
        onSubmit={(submittedName) => {
          if (nameDialogMode === "create") {
            onCreatePalette?.(submittedName, [primaryColor, secondaryColor]);
          } else if (nameDialogMode === "rename") {
            onRenamePalette?.(submittedName);
          }
        }}
      />

      <GradientRampDialog
        open={gradientDialogOpen}
        defaultFrom={primaryColor}
        defaultTo={secondaryColor}
        palette={colors}
        onClose={() => setGradientDialogOpen(false)}
        onApply={handleGradientDialogApply}
      />
    </div>
  );
};