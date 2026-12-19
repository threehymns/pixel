import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ColorMode, InkType, SelectionMode, ToolType } from "../../types";
import { MAX_BRUSH_SIZE, MAX_CANVAS_DIM, MIN_CANVAS_DIM, SELECTION_TOOLS } from "../../constants";
import type { ProjectStateUpdater } from "../../hooks/useProject";
import type { CropSessionController } from "../../hooks/useCropSession";
import { CROP_ASPECT_PRESETS } from "../../utils/crop";
import { cn } from "../../lib/utils";
import { ToolButton } from "../ToolButton";
import {
  ArrowRightLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Crop,
  Eye,
  FlipHorizontal,
  FlipVertical,
  Grid,
  Info,
  Link2,
  Minus,
  PlaySquare,
  Plus,
  Redo,
  RefreshCcw,
  RotateCcw,
  RotateCw,
  Scissors,
  Square,
  Undo,
  X,
} from "../Icons";
import { Button } from "../ui/button";
import { CustomCheckbox } from "../ui/checkbox";
import { Field, FieldLabel } from "../ui/field";
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { StudioNumberInput } from "../ui/number-input";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "../ui/segmented-control";
import { StudioSelect } from "../ui/select";
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarSeparator,
} from "../ui/toolbar";
import {
  Tooltip,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
} from "../ui/tooltip";
import { ShadeRampControl } from "./ShadeRampControl";
import {
  BRUSH_OPTION_TOOLS,
  OPACITY_TOOLS,
  TOOL_METADATA,
  resetActiveToolSettings,
  resetAllToolSettings,
} from "./toolConfig";
import { renderToolIcon } from "./toolIcons";
import { ToolScrubNumber } from "./ToolScrubNumber";

const BRUSH_SIZE_PRESETS = [1, 2, 4, 8, 16, 32] as const;
const OPACITY_PRESETS = [10, 25, 50, 75, 100] as const;
const STRENGTH_PRESETS = [20, 40, 60, 80, 100] as const;
const TOLERANCE_PRESETS = [0, 16, 32, 64, 128] as const;

export interface ToolOptionsBarProps {
  tool: ToolType;
  colorMode: ColorMode;
  inkType: InkType;
  shades: string[];
  primaryColor: string;
  symmetryX: boolean;
  symmetryY: boolean;
  brushSize: number;
  brushShape: "square" | "circle";
  brushOpacity: number;
  linkBrushAcrossTools?: boolean;
  pixelPerfect: boolean;
  smudgeMode?: "blend" | "push";
  smudgeStrength?: number;
  effectStrength?: number;
  colorReplaceTolerance?: number;
  fillContiguous: boolean;
  fillTolerance?: number;
  fillSampleAllLayers?: boolean;
  eyedropperSampleAllLayers?: boolean;
  selectionMode: SelectionMode;
  wandTolerance?: number;
  wandSampleAllLayers?: boolean;
  rotationAlgorithm: "nearest" | "rotsprite";
  showGrid: boolean;
  onionSkin: boolean;
  isPreviewVisible: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onFlipPixels: (axis: "h" | "v") => void;
  onRotate90: (dir: "cw" | "ccw") => void;
  onExpandSelection?: () => void;
  onContractSelection?: () => void;
  onInvertSelection?: () => void;
  onDeselect?: () => void;
  onSetColorMode?: (mode: ColorMode) => void;
  updateState: (s: ProjectStateUpdater, config?: any) => void;
  togglePaneVisibility: (pane: any) => void;
  hasSelection: boolean;
  cropSession?: CropSessionController;
}

export const ToolOptionsBar: React.FC<ToolOptionsBarProps> = React.memo(
  ({
    tool,
    colorMode,
    inkType,
    shades,
    primaryColor,
    symmetryX,
    symmetryY,
    brushSize,
    brushShape,
    brushOpacity,
    linkBrushAcrossTools = false,
    pixelPerfect,
    smudgeMode,
    smudgeStrength,
    effectStrength,
    colorReplaceTolerance,
    fillContiguous,
    fillTolerance,
    fillSampleAllLayers,
    eyedropperSampleAllLayers,
    selectionMode,
    wandTolerance,
    wandSampleAllLayers,
    rotationAlgorithm,
    showGrid,
    onionSkin,
    isPreviewVisible,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    onFlipPixels,
    onRotate90,
    onExpandSelection,
    onContractSelection,
    onInvertSelection,
    onDeselect,
    onSetColorMode,
    updateState,
    togglePaneVisibility,
    hasSelection,
    cropSession,
  }) => {
    const cropSnapId = useId();
    const scrollRef = useRef<HTMLDivElement>(null);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);

    const activeMeta = TOOL_METADATA[tool];
    const showBrushSize = BRUSH_OPTION_TOOLS.includes(tool);
    const showOpacitySlot = OPACITY_TOOLS.includes(tool);

    const syncScrollEdges = useCallback(() => {
      const el = scrollRef.current;
      if (!el) return;
      setCanScrollLeft(el.scrollLeft > 2);
      setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
    }, []);

    useEffect(() => {
      syncScrollEdges();
      const el = scrollRef.current;
      if (!el || typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(syncScrollEdges);
      observer.observe(el);
      return () => observer.disconnect();
    }, [syncScrollEdges, tool, inkType, hasSelection, colorMode]);

    const scrollOptionsBy = (delta: number) => {
      scrollRef.current?.scrollBy({ left: delta, behavior: "smooth" });
    };

    const handleWheelScroll = (e: React.WheelEvent<HTMLDivElement>) => {
      const el = scrollRef.current;
      if (!el || el.scrollWidth <= el.clientWidth) return;
      // Only convert vertical wheel to horizontal scroll when not inside a numeric input.
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, [data-slot="number-input"]')) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        el.scrollLeft += e.deltaY;
        syncScrollEdges();
      }
    };

    return (
      <Toolbar
        aria-label="Tool Options"
        className="z-20 flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-2 text-xs select-none"
      >
        <div className="flex shrink-0 items-center gap-1">
          <Menu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <ToolbarButton
                    render={<MenuTrigger />}
                    aria-label={`${activeMeta.label} tool presets and reset`}
                    className="h-7 gap-1.5 rounded-md border border-border bg-background/80 px-2 text-foreground hover:border-border-strong hover:bg-accent"
                  />
                }
              >
                <span className="text-primary">{renderToolIcon(tool, 14)}</span>
                <span className="hidden max-w-[92px] truncate font-medium sm:inline">
                  {activeMeta.shortLabel}
                </span>
                <ChevronDown size={11} className="text-muted-foreground" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <span>
                  {activeMeta.label} Tool Settings
                </span>
                {activeMeta.shortcut && <TooltipShortcut>{activeMeta.shortcut}</TooltipShortcut>}
              </TooltipContent>
            </Tooltip>
            <MenuContent side="bottom" align="start" className="w-60">
              <MenuGroup>
                <MenuGroupLabel>
                  {activeMeta.label} ({activeMeta.shortcut})
                </MenuGroupLabel>
                <MenuItem
                  value="reset-active"
                  onSelect={() => updateState((prev) => resetActiveToolSettings(prev))}
                >
                  <MenuItemIcon>
                    <RefreshCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  <span>Reset Active Tool</span>
                </MenuItem>
                <MenuItem
                  value="reset-all"
                  destructive
                  data-agent-confirm=""
                  onSelect={() => updateState((prev) => resetAllToolSettings(prev))}
                >
                  <MenuItemIcon className="text-destructive">
                    <RefreshCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  <span>Reset All Tools</span>
                </MenuItem>
              </MenuGroup>
              <MenuSeparator />
              <MenuCheckboxItem
                value="link-brush"
                checked={linkBrushAcrossTools}
                onCheckedChange={(checked) =>
                  updateState((prev) => ({
                    ...prev,
                    linkBrushAcrossTools: checked,
                  }))
                }
              >
                <MenuItemIcon>
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                </MenuItemIcon>
                <span>Link Brush Across Tools</span>
              </MenuCheckboxItem>
            </MenuContent>
          </Menu>

          <ToolbarSeparator />

          <ToolbarGroup aria-label="History Actions">
            <ToolButton
              mode="action"
              onClick={onUndo}
              disabled={!canUndo}
              icon={<Undo size={15} aria-hidden="true" />}
              label="Undo"
              shortcut="Ctrl+Z"
              tooltipSide="bottom"
            />
            <ToolButton
              mode="action"
              onClick={onRedo}
              disabled={!canRedo}
              icon={<Redo size={15} aria-hidden="true" />}
              label="Redo"
              shortcut="Ctrl+Y"
              tooltipSide="bottom"
            />
          </ToolbarGroup>
        </div>

        <div className="relative flex min-w-0 flex-1 items-center">
          {canScrollLeft && (
            <ToolbarButton
              onClick={() => scrollOptionsBy(-160)}
              aria-label="Scroll tool options left"
              className="z-10 mr-0.5 h-7 w-5 shrink-0 rounded-sm bg-card/95 p-0 text-muted-foreground shadow-xs hover:bg-accent hover:text-foreground"
            >
              <ChevronLeft size={13} aria-hidden="true" />
            </ToolbarButton>
          )}

          <div
            ref={scrollRef}
            onScroll={syncScrollEdges}
            onWheel={handleWheelScroll}
            className="no-scrollbar flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-0.5"
          >
            {tool === "crop" && cropSession ? (
              <div className="flex shrink-0 items-center gap-2">
                <ToolbarGroup aria-label="Crop dimensions" className="gap-1">
                  <StudioNumberInput
                    value={cropSession.cropRect.x}
                    min={-MAX_CANVAS_DIM}
                    max={MAX_CANVAS_DIM}
                    onValueChange={(v) => cropSession.updateField("x", v)}
                    prefix="X"
                    aria-label="Crop X offset"
                    className="w-[76px]"
                    inputClassName="px-1 text-[11px]"
                  />
                  <StudioNumberInput
                    value={cropSession.cropRect.y}
                    min={-MAX_CANVAS_DIM}
                    max={MAX_CANVAS_DIM}
                    onValueChange={(v) => cropSession.updateField("y", v)}
                    prefix="Y"
                    aria-label="Crop Y offset"
                    className="w-[76px]"
                    inputClassName="px-1 text-[11px]"
                  />
                  <StudioNumberInput
                    value={cropSession.cropRect.w}
                    min={MIN_CANVAS_DIM}
                    max={MAX_CANVAS_DIM}
                    onValueChange={(v) => cropSession.updateField("w", Math.max(MIN_CANVAS_DIM, v))}
                    prefix="W"
                    aria-label="Crop width"
                    className="w-[80px]"
                    inputClassName="px-1 text-[11px]"
                  />
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <ToolbarButton
                          onClick={cropSession.swapDimensions}
                          aria-label="Swap Crop Width and Height"
                          className="h-7 w-7 p-0 text-muted-foreground hover:bg-accent hover:text-foreground"
                        />
                      }
                    >
                      <ArrowRightLeft size={13} aria-hidden="true" />
                    </TooltipTrigger>
                    <TooltipContent side="bottom">Swap Width &amp; Height</TooltipContent>
                  </Tooltip>
                  <StudioNumberInput
                    value={cropSession.cropRect.h}
                    min={MIN_CANVAS_DIM}
                    max={MAX_CANVAS_DIM}
                    onValueChange={(v) => cropSession.updateField("h", Math.max(MIN_CANVAS_DIM, v))}
                    prefix="H"
                    aria-label="Crop height"
                    className="w-[80px]"
                    inputClassName="px-1 text-[11px]"
                  />
                  {cropSession.cropSummary.deltaLabel && (
                    <span
                      aria-live="polite"
                      className={cn(
                        "ml-0.5 shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums",
                        cropSession.cropSummary.mode === "expand"
                          ? "border-primary/35 bg-primary/12 text-primary"
                          : cropSession.cropSummary.mode === "crop"
                            ? "border-warning/35 bg-warning/12 text-warning"
                            : "border-border-strong bg-muted/70 text-foreground/85"
                      )}
                    >
                      {cropSession.cropSummary.deltaLabel}
                    </span>
                  )}
                </ToolbarGroup>

                <ToolbarSeparator />

                <ToolbarGroup aria-label="Crop options" className="gap-2">
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="text-[11px] font-medium text-muted-foreground">Ratio</span>
                    <StudioSelect
                      value={cropSession.aspectPreset}
                      onValueChange={cropSession.setAspectPreset}
                      options={CROP_ASPECT_PRESETS}
                      aria-label="Crop aspect ratio"
                      className="h-7 w-[108px] px-2 text-[11px]"
                    />
                  </div>

                  <SegmentedControl
                    value={cropSession.guideMode}
                    onValueChange={(v) => {
                      if (v === "thirds" || v === "center" || v === "none") {
                        cropSession.setGuideMode(v);
                      }
                    }}
                    aria-label="Crop composition guides"
                    className="w-auto shrink-0"
                  >
                    <SegmentedControlIndicator />
                    <SegmentedControlItem value="thirds" className="flex-none px-2 py-0.5 text-[11px]">
                      Thirds
                    </SegmentedControlItem>
                    <SegmentedControlItem value="center" className="flex-none px-2 py-0.5 text-[11px]">
                      Center
                    </SegmentedControlItem>
                    <SegmentedControlItem value="none" className="flex-none px-2 py-0.5 text-[11px]">
                      Off
                    </SegmentedControlItem>
                  </SegmentedControl>

                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Field className="flex-row items-center gap-1.5 shrink-0">
                          <CustomCheckbox
                            id={cropSnapId}
                            checked={cropSession.snapEnabled}
                            onCheckedChange={(checked) => cropSession.setSnapEnabled(checked)}
                          />
                          <FieldLabel
                            htmlFor={cropSnapId}
                            className="cursor-pointer whitespace-nowrap text-[11px] text-foreground/90"
                          >
                            Snap
                          </FieldLabel>
                        </Field>
                      }
                    />
                    <TooltipContent side="bottom">
                      <span>Snap to edges, center, content &amp; guides</span>
                      <TooltipShortcut>Ctrl</TooltipShortcut>
                      <span className="text-muted-foreground">bypass</span>
                    </TooltipContent>
                  </Tooltip>
                </ToolbarGroup>

                <ToolbarSeparator />

                <ToolbarGroup aria-label="Crop actions" className="gap-1">
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <ToolbarButton
                          render={<Button variant="outline" size="xs" />}
                          onClick={() => cropSession.fitToContent("all-frames")}
                          className="shrink-0 whitespace-nowrap"
                        />
                      }
                    >
                      <Scissors size={12} aria-hidden="true" />
                      <span>Trim</span>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      Fit to non-transparent content across all frames
                    </TooltipContent>
                  </Tooltip>

                  {cropSession.hasSelection && (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <ToolbarButton
                            render={<Button variant="outline" size="xs" />}
                            onClick={cropSession.fitToSelection}
                            className="shrink-0 whitespace-nowrap"
                          />
                        }
                      >
                        <span>Selection</span>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">
                        Fit crop rectangle to active selection bounds
                      </TooltipContent>
                    </Tooltip>
                  )}

                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <ToolbarButton
                          render={<Button variant="ghost" size="xs" />}
                          disabled={!cropSession.isDirty}
                          onClick={cropSession.resetToFullCanvas}
                          className="shrink-0 whitespace-nowrap"
                        />
                      }
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      <span>Reset</span>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      Reset crop rectangle to full canvas
                    </TooltipContent>
                  </Tooltip>

                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <ToolbarButton
                          render={<Button variant="ghost" size="xs" />}
                          onClick={cropSession.cancelCrop}
                          className="shrink-0 whitespace-nowrap text-muted-foreground hover:text-foreground"
                        />
                      }
                    >
                      <X size={13} aria-hidden="true" />
                      <span>Cancel</span>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      <span>Cancel crop</span>
                      <TooltipShortcut>Esc</TooltipShortcut>
                    </TooltipContent>
                  </Tooltip>

                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <ToolbarButton
                          render={<Button variant="primary" size="xs" />}
                          onClick={cropSession.applyCrop}
                          className="shrink-0 whitespace-nowrap"
                        />
                      }
                    >
                      <Check size={13} aria-hidden="true" />
                      <span>{cropSession.cropSummary.actionLabel}</span>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      <span>Apply crop</span>
                      <TooltipShortcut>Enter</TooltipShortcut>
                      <span className="text-muted-foreground">·</span>
                      <TooltipShortcut>Space</TooltipShortcut>
                      <span className="text-muted-foreground">move</span>
                    </TooltipContent>
                  </Tooltip>
                </ToolbarGroup>
              </div>
            ) : (
              <>
                {showBrushSize && (
                  <ToolbarGroup aria-label="Brush Settings" className="gap-2">
                    <ToolScrubNumber
                      label="Brush Size"
                      shortLabel="Size"
                      ariaLabel="Brush Size"
                      value={brushSize}
                      min={1}
                      max={MAX_BRUSH_SIZE}
                      step={1}
                      largeStep={5}
                      unit="px"
                      presets={BRUSH_SIZE_PRESETS}
                      shortcutHint="[ / ]"
                      brushPreviewShape={brushShape}
                      widthClassName="w-[122px]"
                      onChange={(v) => updateState((prev) => ({ ...prev, brushSize: v }))}
                    />

                    <SegmentedControl
                      value={brushShape}
                      onValueChange={(v) =>
                        updateState((prev) => ({
                          ...prev,
                          brushShape: v as "square" | "circle",
                        }))
                      }
                      aria-label="Brush Shape"
                      className="w-auto shrink-0"
                    >
                      <SegmentedControlIndicator />
                      <SegmentedControlItem
                        value="square"
                        aria-label="Square Brush"
                        title="Square Brush"
                        className="flex-none px-2 py-1"
                      >
                        <Square size={12} aria-hidden="true" />
                      </SegmentedControlItem>
                      <SegmentedControlItem
                        value="circle"
                        aria-label="Circle Brush"
                        title="Circle Brush"
                        className="flex-none px-2 py-1"
                      >
                        <Circle size={12} aria-hidden="true" />
                      </SegmentedControlItem>
                    </SegmentedControl>

                    {showOpacitySlot &&
                      (colorMode === "rgba" ? (
                        <ToolScrubNumber
                          label="Brush Opacity"
                          shortLabel="Op"
                          ariaLabel="Brush Opacity"
                          value={brushOpacity}
                          min={1}
                          max={100}
                          step={1}
                          largeStep={10}
                          unit="%"
                          presets={OPACITY_PRESETS}
                          widthClassName="w-[108px]"
                          onChange={(v) =>
                            updateState((prev) => ({ ...prev, brushOpacity: v }))
                          }
                        />
                      ) : (
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <ToolbarButton
                                onClick={() => onSetColorMode?.("rgba")}
                                disabled={!onSetColorMode}
                                aria-label="Opacity locked to 100% in Indexed color mode. Click to convert to RGBA."
                                className="h-7 gap-1 rounded-md border border-border/80 bg-background/60 px-2 text-[10px] font-medium text-muted-foreground hover:border-border-strong hover:text-foreground"
                              />
                            }
                          >
                            <Info size={11} aria-hidden="true" />
                            <span>Op 100% (IDX)</span>
                          </TooltipTrigger>
                          <TooltipContent side="bottom">
                            <span>
                              Indexed mode uses opaque palette indices.
                              {onSetColorMode ? " Click to switch to RGBA for brush opacity." : ""}
                            </span>
                          </TooltipContent>
                        </Tooltip>
                      ))}
                  </ToolbarGroup>
                )}

                {!showBrushSize && showOpacitySlot && (
                  <ToolbarGroup aria-label="Fill Opacity" className="gap-2">
                    {colorMode === "rgba" ? (
                      <ToolScrubNumber
                        label="Fill Opacity"
                        shortLabel="Op"
                        ariaLabel="Fill Opacity"
                        value={brushOpacity}
                        min={1}
                        max={100}
                        step={1}
                        largeStep={10}
                        unit="%"
                        presets={OPACITY_PRESETS}
                        widthClassName="w-[108px]"
                        onChange={(v) =>
                          updateState((prev) => ({ ...prev, brushOpacity: v }))
                        }
                      />
                    ) : (
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <ToolbarButton
                              onClick={() => onSetColorMode?.("rgba")}
                              disabled={!onSetColorMode}
                              aria-label="Opacity locked to 100% in Indexed color mode. Click to convert to RGBA."
                              className="h-7 gap-1 rounded-md border border-border/80 bg-background/60 px-2 text-[10px] font-medium text-muted-foreground hover:border-border-strong hover:text-foreground"
                            />
                          }
                        >
                          <Info size={11} aria-hidden="true" />
                          <span>Op 100% (IDX)</span>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">
                          <span>
                            Indexed mode uses opaque palette indices.
                            {onSetColorMode ? " Click to switch to RGBA for fill opacity." : ""}
                          </span>
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </ToolbarGroup>
                )}

                {tool === "pencil" && (
                  <>
                    <ToolbarSeparator />
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Field className="flex-row items-center gap-1.5 shrink-0">
                            <CustomCheckbox
                              checked={pixelPerfect}
                              onCheckedChange={(checked) =>
                                updateState((prev) => ({ ...prev, pixelPerfect: checked }))
                              }
                              aria-label="Pixel Perfect strokes"
                            />
                            <FieldLabel
                              className={cn(
                                "cursor-pointer whitespace-nowrap text-[11px]",
                                brushSize > 1
                                  ? "text-muted-foreground"
                                  : "text-foreground/90"
                              )}
                            >
                              Pixel Perfect{brushSize > 1 ? " (1px)" : ""}
                            </FieldLabel>
                          </Field>
                        }
                      />
                      <TooltipContent side="bottom">
                        {brushSize > 1
                          ? "Pixel Perfect eliminates L-shaped corners and applies when Brush Size is 1px."
                          : "Automatically removes L-shaped pixel doubles on 1px strokes."}
                      </TooltipContent>
                    </Tooltip>
                  </>
                )}

                {showBrushSize && (
                  <>
                    <ToolbarSeparator />
                    <SegmentedControl
                      value={inkType}
                      onValueChange={(v) =>
                        updateState((prev) => ({ ...prev, inkType: v as InkType }))
                      }
                      aria-label="Ink Type"
                      className="w-auto shrink-0"
                    >
                      <SegmentedControlIndicator />
                      <SegmentedControlItem
                        value="simple"
                        className="flex-none px-2 py-0.5 text-[11px]"
                      >
                        Simple
                      </SegmentedControlItem>
                      <SegmentedControlItem
                        value="shading"
                        className="flex-none px-2 py-0.5 text-[11px]"
                      >
                        Shading
                      </SegmentedControlItem>
                    </SegmentedControl>

                    {inkType === "shading" && (
                      <ShadeRampControl
                        shades={shades}
                        primaryColor={primaryColor}
                        onChangeShades={(nextShades) =>
                          updateState((prev) => ({ ...prev, shades: nextShades }))
                        }
                        onSelectPrimaryColor={(color) =>
                          updateState((prev) => ({ ...prev, primaryColor: color }))
                        }
                        onSelectSecondaryColor={(color) =>
                          updateState((prev) => ({ ...prev, secondaryColor: color }))
                        }
                      />
                    )}

                    <ToolbarSeparator />

                    <ToolbarGroup aria-label="Symmetry Axes">
                      <ToolButton
                        active={symmetryX}
                        onClick={() =>
                          updateState((prev) => ({
                            ...prev,
                            symmetry: { ...prev.symmetry, x: !prev.symmetry.x },
                          }))
                        }
                        icon={<FlipHorizontal size={14} aria-hidden="true" />}
                        label="Horizontal Symmetry (Vertical Axis)"
                        tooltipSide="bottom"
                      />
                      <ToolButton
                        active={symmetryY}
                        onClick={() =>
                          updateState((prev) => ({
                            ...prev,
                            symmetry: { ...prev.symmetry, y: !prev.symmetry.y },
                          }))
                        }
                        icon={<FlipVertical size={14} aria-hidden="true" />}
                        label="Vertical Symmetry (Horizontal Axis)"
                        tooltipSide="bottom"
                      />
                    </ToolbarGroup>
                  </>
                )}

                {tool === "smudge" && (
                  <>
                    <ToolbarSeparator />
                    <SegmentedControl
                      value={smudgeMode || "blend"}
                      onValueChange={(v) =>
                        updateState((prev) => ({
                          ...prev,
                          smudgeMode: v as "blend" | "push",
                        }))
                      }
                      aria-label="Smudge Mode"
                      className="w-auto shrink-0"
                    >
                      <SegmentedControlIndicator />
                      <SegmentedControlItem
                        value="blend"
                        className="flex-none px-2 py-0.5 text-[11px]"
                      >
                        Blend
                      </SegmentedControlItem>
                      <SegmentedControlItem
                        value="push"
                        className="flex-none px-2 py-0.5 text-[11px]"
                      >
                        Push
                      </SegmentedControlItem>
                    </SegmentedControl>

                    <ToolScrubNumber
                      label="Smudge Strength"
                      shortLabel="Str"
                      ariaLabel="Smudge Strength"
                      value={Math.round((smudgeStrength ?? 0.7) * 100)}
                      min={10}
                      max={100}
                      step={5}
                      largeStep={10}
                      unit="%"
                      presets={STRENGTH_PRESETS}
                      widthClassName="w-[108px]"
                      onChange={(v) =>
                        updateState((prev) => ({ ...prev, smudgeStrength: v / 100 }))
                      }
                    />
                  </>
                )}

                {(tool === "blur" || tool === "sharpen") && (
                  <>
                    <ToolbarSeparator />
                    <ToolScrubNumber
                      label={tool === "blur" ? "Blur Strength" : "Sharpen Strength"}
                      shortLabel="Str"
                      ariaLabel={tool === "blur" ? "Blur Strength" : "Sharpen Strength"}
                      value={Math.round((effectStrength ?? 0.5) * 100)}
                      min={10}
                      max={100}
                      step={5}
                      largeStep={10}
                      unit="%"
                      presets={STRENGTH_PRESETS}
                      widthClassName="w-[108px]"
                      onChange={(v) =>
                        updateState((prev) => ({ ...prev, effectStrength: v / 100 }))
                      }
                    />
                  </>
                )}

                {tool === "color-replace" && (
                  <>
                    <ToolbarSeparator />
                    <ToolScrubNumber
                      label="Color Replace Tolerance"
                      shortLabel="Tol"
                      ariaLabel="Color Replace Tolerance"
                      value={colorReplaceTolerance ?? 0}
                      min={0}
                      max={255}
                      step={1}
                      largeStep={16}
                      presets={TOLERANCE_PRESETS}
                      widthClassName="w-[106px]"
                      onChange={(v) =>
                        updateState((prev) => ({ ...prev, colorReplaceTolerance: v }))
                      }
                    />
                  </>
                )}

                {tool === "bucket" && (
                  <ToolbarGroup aria-label="Paint Bucket Settings" className="gap-2">
                    <ToolScrubNumber
                      label="Fill Tolerance"
                      shortLabel="Tol"
                      ariaLabel="Fill Tolerance"
                      value={fillTolerance ?? 0}
                      min={0}
                      max={255}
                      step={1}
                      largeStep={16}
                      presets={TOLERANCE_PRESETS}
                      widthClassName="w-[106px]"
                      onChange={(v) =>
                        updateState((prev) => ({ ...prev, fillTolerance: v }))
                      }
                    />
                    <Field className="flex-row items-center gap-1.5 shrink-0">
                      <CustomCheckbox
                        checked={fillContiguous}
                        onCheckedChange={(checked) =>
                          updateState((prev) => ({ ...prev, fillContiguous: checked }))
                        }
                        aria-label="Contiguous fill"
                      />
                      <FieldLabel className="cursor-pointer whitespace-nowrap text-[11px] text-foreground/90">
                        Contiguous
                      </FieldLabel>
                    </Field>
                    <Field className="flex-row items-center gap-1.5 shrink-0">
                      <CustomCheckbox
                        checked={Boolean(fillSampleAllLayers)}
                        onCheckedChange={(checked) =>
                          updateState((prev) => ({
                            ...prev,
                            fillSampleAllLayers: checked,
                          }))
                        }
                        aria-label="Sample all visible layers for fill"
                      />
                      <FieldLabel className="cursor-pointer whitespace-nowrap text-[11px] text-foreground/90">
                        All Layers
                      </FieldLabel>
                    </Field>
                  </ToolbarGroup>
                )}

                {tool === "eyedropper" && (
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[11px] font-medium text-muted-foreground">Sample</span>
                    <SegmentedControl
                      value={eyedropperSampleAllLayers !== false ? "all" : "current"}
                      onValueChange={(v) =>
                        updateState((prev) => ({
                          ...prev,
                          eyedropperSampleAllLayers: v === "all",
                        }))
                      }
                      aria-label="Eyedropper Sample Source"
                      className="w-auto shrink-0"
                    >
                      <SegmentedControlIndicator />
                      <SegmentedControlItem
                        value="current"
                        className="flex-none px-2 py-0.5 text-[11px]"
                      >
                        Current Layer
                      </SegmentedControlItem>
                      <SegmentedControlItem
                        value="all"
                        className="flex-none px-2 py-0.5 text-[11px]"
                      >
                        All Layers
                      </SegmentedControlItem>
                    </SegmentedControl>
                  </div>
                )}

                {tool === "move" && (
                  <ToolbarGroup aria-label="Move and Transform Settings" className="gap-2">
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Rotation
                      </span>
                      <SegmentedControl
                        value={rotationAlgorithm}
                        onValueChange={(v) =>
                          updateState((prev) => ({
                            ...prev,
                            rotationAlgorithm: v as "nearest" | "rotsprite",
                          }))
                        }
                        aria-label="Rotation Algorithm"
                        className="w-auto shrink-0"
                      >
                        <SegmentedControlIndicator />
                        <SegmentedControlItem
                          value="nearest"
                          className="flex-none px-2 py-0.5 text-[11px]"
                        >
                          Nearest
                        </SegmentedControlItem>
                        <SegmentedControlItem
                          value="rotsprite"
                          className="flex-none px-2 py-0.5 text-[11px]"
                        >
                          RotSprite
                        </SegmentedControlItem>
                      </SegmentedControl>
                    </div>

                    <ToolbarSeparator />

                    <ToolbarGroup aria-label="Quick Transform Actions">
                      <ToolButton
                        mode="action"
                        onClick={() => onFlipPixels("h")}
                        icon={<FlipHorizontal size={14} aria-hidden="true" />}
                        label="Flip Horizontal"
                        shortcut="Shift+H"
                        tooltipSide="bottom"
                      />
                      <ToolButton
                        mode="action"
                        onClick={() => onFlipPixels("v")}
                        icon={<FlipVertical size={14} aria-hidden="true" />}
                        label="Flip Vertical"
                        shortcut="Shift+V"
                        tooltipSide="bottom"
                      />
                      <ToolButton
                        mode="action"
                        onClick={() => onRotate90("ccw")}
                        icon={<RotateCcw size={14} aria-hidden="true" />}
                        label="Rotate 90° CCW"
                        tooltipSide="bottom"
                      />
                      <ToolButton
                        mode="action"
                        onClick={() => onRotate90("cw")}
                        icon={<RotateCw size={14} aria-hidden="true" />}
                        label="Rotate 90° CW"
                        tooltipSide="bottom"
                      />
                    </ToolbarGroup>
                  </ToolbarGroup>
                )}

                {SELECTION_TOOLS.includes(tool) && (
                  <ToolbarGroup aria-label="Selection Settings" className="gap-2">
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground">Mode</span>
                      <SegmentedControl
                        value={selectionMode}
                        onValueChange={(v) =>
                          updateState((prev) => ({
                            ...prev,
                            selectionMode: v as SelectionMode,
                          }))
                        }
                        aria-label="Selection Boolean Mode"
                        className="w-auto shrink-0"
                      >
                        <SegmentedControlIndicator />
                        <SegmentedControlItem
                          value="replace"
                          className="flex-none px-2 py-0.5 text-[11px]"
                        >
                          Replace
                        </SegmentedControlItem>
                        <SegmentedControlItem
                          value="add"
                          className="flex-none px-2 py-0.5 text-[11px]"
                        >
                          Add
                        </SegmentedControlItem>
                        <SegmentedControlItem
                          value="subtract"
                          className="flex-none px-2 py-0.5 text-[11px]"
                        >
                          Sub
                        </SegmentedControlItem>
                        <SegmentedControlItem
                          value="intersect"
                          className="flex-none px-2 py-0.5 text-[11px]"
                        >
                          Intersect
                        </SegmentedControlItem>
                      </SegmentedControl>
                    </div>

                    {tool === "magic-wand" && (
                      <>
                        <ToolScrubNumber
                          label="Magic Wand Tolerance"
                          shortLabel="Tol"
                          ariaLabel="Magic Wand Tolerance"
                          value={wandTolerance ?? 0}
                          min={0}
                          max={255}
                          step={1}
                          largeStep={16}
                          presets={TOLERANCE_PRESETS}
                          widthClassName="w-[106px]"
                          onChange={(v) =>
                            updateState((prev) => ({ ...prev, wandTolerance: v }))
                          }
                        />
                        <Field className="flex-row items-center gap-1.5 shrink-0">
                          <CustomCheckbox
                            checked={fillContiguous}
                            onCheckedChange={(checked) =>
                              updateState((prev) => ({ ...prev, fillContiguous: checked }))
                            }
                            aria-label="Contiguous Magic Wand selection"
                          />
                          <FieldLabel className="cursor-pointer whitespace-nowrap text-[11px] text-foreground/90">
                            Contiguous
                          </FieldLabel>
                        </Field>
                        <Field className="flex-row items-center gap-1.5 shrink-0">
                          <CustomCheckbox
                            checked={Boolean(wandSampleAllLayers)}
                            onCheckedChange={(checked) =>
                              updateState((prev) => ({
                                ...prev,
                                wandSampleAllLayers: checked,
                              }))
                            }
                            aria-label="Sample all visible layers for Magic Wand"
                          />
                          <FieldLabel className="cursor-pointer whitespace-nowrap text-[11px] text-foreground/90">
                            All Layers
                          </FieldLabel>
                        </Field>
                      </>
                    )}
                  </ToolbarGroup>
                )}

                {hasSelection && (
                  <>
                    <ToolbarSeparator />
                    <ToolbarGroup aria-label="Selection Actions" className="gap-1">
                      {onInvertSelection && (
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <ToolbarButton
                                render={<Button variant="outline" size="xs" />}
                                onClick={onInvertSelection}
                                className="shrink-0 whitespace-nowrap"
                              />
                            }
                          >
                            <span>Invert</span>
                          </TooltipTrigger>
                          <TooltipContent side="bottom">
                            <span>Invert Selection</span>
                            <TooltipShortcut>Ctrl+Shift+I</TooltipShortcut>
                          </TooltipContent>
                        </Tooltip>
                      )}
                      {onExpandSelection && (
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <ToolbarButton
                                render={<Button variant="outline" size="xs" />}
                                onClick={onExpandSelection}
                                aria-label="Expand Selection by 1px"
                                className="shrink-0 whitespace-nowrap"
                              />
                            }
                          >
                            <Plus size={11} aria-hidden="true" />
                            <span>1px</span>
                          </TooltipTrigger>
                          <TooltipContent side="bottom">Expand Selection (+1px)</TooltipContent>
                        </Tooltip>
                      )}
                      {onContractSelection && (
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <ToolbarButton
                                render={<Button variant="outline" size="xs" />}
                                onClick={onContractSelection}
                                aria-label="Contract Selection by 1px"
                                className="shrink-0 whitespace-nowrap"
                              />
                            }
                          >
                            <Minus size={11} aria-hidden="true" />
                            <span>1px</span>
                          </TooltipTrigger>
                          <TooltipContent side="bottom">Contract Selection (-1px)</TooltipContent>
                        </Tooltip>
                      )}
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <ToolbarButton
                              render={<Button variant="outline" size="xs" />}
                              onClick={() =>
                                updateState((prev) => ({ ...prev, tool: "crop" }))
                              }
                              className="shrink-0 whitespace-nowrap"
                            />
                          }
                        >
                          <Crop size={12} aria-hidden="true" />
                          <span>Crop</span>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">
                          <span>Crop to Selection</span>
                          <TooltipShortcut>C</TooltipShortcut>
                        </TooltipContent>
                      </Tooltip>
                      {onDeselect && (
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <ToolbarButton
                                render={<Button variant="ghost" size="xs" />}
                                onClick={onDeselect}
                                aria-label="Deselect"
                                className="shrink-0 whitespace-nowrap text-muted-foreground hover:text-foreground"
                              />
                            }
                          >
                            <X size={12} aria-hidden="true" />
                          </TooltipTrigger>
                          <TooltipContent side="bottom">
                            <span>Deselect</span>
                            <TooltipShortcut>Ctrl+D</TooltipShortcut>
                          </TooltipContent>
                        </Tooltip>
                      )}
                    </ToolbarGroup>
                  </>
                )}
              </>
            )}
          </div>

          {canScrollRight && (
            <ToolbarButton
              onClick={() => scrollOptionsBy(160)}
              aria-label="Scroll tool options right"
              className="z-10 ml-0.5 h-7 w-5 shrink-0 rounded-sm bg-card/95 p-0 text-muted-foreground shadow-xs hover:bg-accent hover:text-foreground"
            >
              <ChevronRight size={13} aria-hidden="true" />
            </ToolbarButton>
          )}
        </div>

        <ToolbarGroup
          aria-label="Canvas View Toggles"
          className="shrink-0 border-l border-border pl-2"
        >
          <ToolButton
            active={isPreviewVisible}
            onClick={() => togglePaneVisibility("preview")}
            icon={<PlaySquare size={15} aria-hidden="true" />}
            label="Toggle Preview"
            tooltipSide="bottom"
          />
          <ToolButton
            active={showGrid}
            onClick={() =>
              updateState((prev) => ({ ...prev, showGrid: !prev.showGrid }))
            }
            icon={<Grid size={15} aria-hidden="true" />}
            label="Toggle Grid"
            shortcut="Shift+G"
            tooltipSide="bottom"
          />
          <ToolButton
            active={onionSkin}
            onClick={() =>
              updateState((prev) => ({ ...prev, onionSkin: !prev.onionSkin }))
            }
            icon={<Eye size={15} aria-hidden="true" />}
            label="Onion Skin"
            shortcut="Alt+O"
            tooltipSide="bottom"
          />
        </ToolbarGroup>
      </Toolbar>
    );
  }
);
ToolOptionsBar.displayName = "ToolOptionsBar";
