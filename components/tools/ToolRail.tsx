import React, { useEffect, useMemo, useRef, useState } from "react";
import type { ColorMode, ToolType } from "../../types";
import { SELECTION_TOOLS } from "../../constants";
import { cn } from "../../lib/utils";
import {
  findExactOrNearestPaletteMatch,
  normalizeHex,
} from "../../utils/paletteUtils";
import { ColorPicker } from "../ColorPicker";
import { ToolButton } from "../ToolButton";
import {
  ArrowRightLeft,
  ChevronsLeftRight,
  ChevronsRightLeft,
  Copy,
  Palette,
  Plus,
  RefreshCcw,
  Sparkles,
} from "../Icons";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuIcon,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "../ui/context-menu";
import {
  Menu,
  MenuContent,
  MenuGroupLabel,
  MenuItemIcon,
  MenuRadioGroup,
  MenuRadioItem,
  MenuShortcut,
  MenuTrigger,
} from "../ui/menu";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Toggle } from "../ui/toggle";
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
import {
  EFFECT_TOOLS,
  SELECTION_TOOL_ORDER,
  SHAPE_TOOLS,
  TOOL_METADATA,
} from "./toolConfig";
import { renderToolIcon } from "./toolIcons";

const RAIL_COLUMNS_STORAGE_KEY = "pixelforge_tool_rail_cols";

interface ToolFlyoutButtonProps {
  groupLabel: string;
  tools: readonly ToolType[];
  activeTool: ToolType;
  rememberedTool: ToolType;
  onSelectTool: (tool: ToolType) => void;
}

const ToolFlyoutButton: React.FC<ToolFlyoutButtonProps> = ({
  groupLabel,
  tools,
  activeTool,
  rememberedTool,
  onSelectTool,
}) => {
  const [open, setOpen] = useState(false);
  const holdTimerRef = useRef<number | null>(null);
  const openedByHoldRef = useRef(false);

  const isGroupActive = tools.includes(activeTool);
  const displayTool = isGroupActive ? activeTool : rememberedTool;
  const meta = TOOL_METADATA[displayTool];

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => () => clearHoldTimer(), []);

  // Support press-hold-drag-release selection onto flyout menu items.
  useEffect(() => {
    if (!open || !openedByHoldRef.current) return;
    const handlePointerUp = (e: PointerEvent) => {
      openedByHoldRef.current = false;
      const target = document.elementFromPoint(e.clientX, e.clientY);
      const item = target?.closest<HTMLElement>('[data-tool-flyout-value]');
      const val = item?.dataset.toolFlyoutValue as ToolType | undefined;
      if (val && tools.includes(val)) {
        onSelectTool(val);
        setOpen(false);
      }
    };
    window.addEventListener("pointerup", handlePointerUp, { once: true });
    return () => window.removeEventListener("pointerup", handlePointerUp);
  }, [open, onSelectTool, tools]);

  return (
    <Menu
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) openedByHoldRef.current = false;
      }}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <ToolbarButton
              render={<MenuTrigger />}
              aria-label={`${meta.label} (${groupLabel} — hold or right-click for more)`}
              data-active={isGroupActive ? "" : undefined}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                clearHoldTimer();
                holdTimerRef.current = window.setTimeout(() => {
                  holdTimerRef.current = null;
                  openedByHoldRef.current = true;
                  setOpen(true);
                }, 260);
              }}
              onPointerUp={() => clearHoldTimer()}
              onPointerLeave={() => clearHoldTimer()}
              onClick={(e) => {
                clearHoldTimer();
                if (openedByHoldRef.current) {
                  e.preventDefault();
                  return;
                }
                if (!isGroupActive) {
                  e.preventDefault();
                  onSelectTool(displayTool);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                clearHoldTimer();
                setOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  setOpen(true);
                }
              }}
              className={cn(
                "relative h-7 w-7 p-0 transition-colors",
                isGroupActive
                  ? "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90 hover:text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              )}
            />
          }
        >
          {renderToolIcon(displayTool, 16)}
          <span
            aria-hidden="true"
            className={cn(
              "clip-path-triangle absolute bottom-0.5 right-0.5 h-1.5 w-1.5",
              isGroupActive
                ? "bg-primary-foreground/85"
                : "bg-muted-foreground/60"
            )}
          />
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={8}>
          <span>{meta.label}</span>
          {meta.shortcut && <TooltipShortcut>{meta.shortcut}</TooltipShortcut>}
          <span className="ml-1 text-[10px] text-muted-foreground">(Hold / Right-click)</span>
        </TooltipContent>
      </Tooltip>

      <MenuContent side="right" align="start" sideOffset={8} className="w-52">
        <MenuRadioGroup
          value={isGroupActive ? activeTool : ""}
          onValueChange={(next) => {
            if (next) {
              onSelectTool(next as ToolType);
              setOpen(false);
            }
          }}
        >
          <MenuGroupLabel>{groupLabel}</MenuGroupLabel>
          {tools.map((t) => {
            const itemMeta = TOOL_METADATA[t];
            return (
              <MenuRadioItem
                key={t}
                value={t}
                data-tool-flyout-value={t}
                onSelect={() => {
                  onSelectTool(t);
                  setOpen(false);
                }}
              >
                <MenuItemIcon>{renderToolIcon(t, 14)}</MenuItemIcon>
                <span className="flex-1">{itemMeta.label}</span>
                {itemMeta.shortcut && <MenuShortcut>{itemMeta.shortcut}</MenuShortcut>}
              </MenuRadioItem>
            );
          })}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
};

interface ColorSwatchControlProps {
  roleLabel: "Primary" | "Secondary";
  color: string;
  palette: string[];
  colorMode: ColorMode;
  onChangeColor: (color: string) => void;
  onSwapColors: () => void;
  onResetColors: () => void;
  onAddToPalette: (color: string) => void;
  onSetShadingRamp?: (colors: string[]) => void;
  className?: string;
}

const ColorSwatchControl: React.FC<ColorSwatchControlProps> = ({
  roleLabel,
  color,
  palette,
  colorMode,
  onChangeColor,
  onSwapColors,
  onResetColors,
  onAddToPalette,
  onSetShadingRamp,
  className,
}) => {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [originalColor, setOriginalColor] = useState(color);

  const normalized = normalizeHex(color);
  const match = useMemo(
    () => findExactOrNearestPaletteMatch(normalized, palette),
    [normalized, palette]
  );
  const isOutOfPalette = colorMode === "indexed" && palette.length > 0 && match.exactIndex === -1;

  const handleCopyHex = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(normalized.toUpperCase()).catch(() => {});
    }
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <div className={cn("relative", className)} />
        }
      >
        <Popover
          open={popoverOpen}
          onOpenChange={(nextOpen) => {
            if (nextOpen) {
              setOriginalColor(color);
            }
            setPopoverOpen(nextOpen);
          }}
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <ToolbarButton
                  render={<PopoverTrigger />}
                  aria-label={`${roleLabel} Color ${normalized.toUpperCase()}${isOutOfPalette ? " (not in indexed palette)" : ""}`}
                  style={{ backgroundColor: color }}
                  className={cn(
                    "relative h-full w-full rounded-[4px] p-0 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.45)] transition-transform hover:scale-105",
                    roleLabel === "Primary"
                      ? "border-2 border-foreground/90 ring-1 ring-black/35"
                      : "border border-white/25 ring-1 ring-black/30"
                  )}
                />
              }
            >
              {isOutOfPalette && (
                <span
                  aria-hidden="true"
                  className="absolute -right-1 -top-1 h-2 w-2 rounded-full border border-background bg-warning shadow-xs"
                />
              )}
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={8}>
              <span>
                {roleLabel} Color ({normalized.toUpperCase()})
              </span>
              {isOutOfPalette && match.nearestHex && (
                <span className="ml-1 text-[10px] text-warning">
                  · Maps to {match.nearestHex.toUpperCase()}
                </span>
              )}
            </TooltipContent>
          </Tooltip>
          <PopoverContent side="right" align="end" sideOffset={10} className="w-auto p-3">
            <ColorPicker
              color={color}
              originalColor={originalColor}
              onChange={onChangeColor}
              palette={palette}
              colorMode={colorMode}
              onAddToPalette={onAddToPalette}
              onSetShadingRamp={onSetShadingRamp}
            />
          </PopoverContent>
        </Popover>
      </ContextMenuTrigger>

      <ContextMenuContent side="right" align="start" className="w-56">
        <ContextMenuItem value="copy-hex" onSelect={handleCopyHex}>
          <ContextMenuIcon>
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          </ContextMenuIcon>
          <span>Copy {normalized.toUpperCase()}</span>
        </ContextMenuItem>
        <ContextMenuItem value="add-palette" onSelect={() => onAddToPalette(normalized)}>
          <ContextMenuIcon>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </ContextMenuIcon>
          <span>Add to Active Palette</span>
        </ContextMenuItem>
        {isOutOfPalette && match.nearestHex && (
          <ContextMenuItem
            value="snap-palette"
            onSelect={() => {
              if (match.nearestHex) onChangeColor(match.nearestHex);
            }}
          >
            <ContextMenuIcon>
              <Sparkles className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
            </ContextMenuIcon>
            <span>Snap to Nearest ({match.nearestHex.toUpperCase()})</span>
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem value="swap" onSelect={onSwapColors}>
          <ContextMenuIcon>
            <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </ContextMenuIcon>
          <span>Swap Primary & Secondary</span>
          <ContextMenuShortcut>X</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem value="reset" onSelect={onResetColors}>
          <ContextMenuIcon>
            <RefreshCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </ContextMenuIcon>
          <span>Reset Default (Black / White)</span>
          <ContextMenuShortcut>D</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
};

export interface ToolRailProps {
  tool: ToolType;
  primaryColor: string;
  secondaryColor: string;
  palette: string[];
  colorMode: ColorMode;
  onSelectTool: (tool: ToolType) => void;
  onSetPrimaryColor: (color: string) => void;
  onSetSecondaryColor: (color: string) => void;
  onSwapColors: () => void;
  onResetColors: () => void;
  onAddToPalette: (color: string) => void;
  onSetShadingRamp?: (colors: string[]) => void;
}

export const ToolRail: React.FC<ToolRailProps> = React.memo(
  ({
    tool,
    primaryColor,
    secondaryColor,
    palette,
    colorMode,
    onSelectTool,
    onSetPrimaryColor,
    onSetSecondaryColor,
    onSwapColors,
    onResetColors,
    onAddToPalette,
    onSetShadingRamp,
  }) => {
    const [lastShapeTool, setLastShapeTool] = useState<ToolType>("rect");
    const [lastEffectTool, setLastEffectTool] = useState<ToolType>("blur");
    const [lastSelectTool, setLastSelectTool] = useState<ToolType>("rect-select");
    const [twoColumn, setTwoColumn] = useState<boolean>(() => {
      if (typeof window === "undefined") return false;
      try {
        return window.localStorage.getItem(RAIL_COLUMNS_STORAGE_KEY) === "2";
      } catch {
        return false;
      }
    });

    useEffect(() => {
      if (SHAPE_TOOLS.includes(tool)) setLastShapeTool(tool);
      if (EFFECT_TOOLS.includes(tool)) setLastEffectTool(tool);
      if (SELECTION_TOOLS.includes(tool)) setLastSelectTool(tool);
    }, [tool]);

    const handleToggleColumns = (pressed: boolean) => {
      setTwoColumn(pressed);
      const nextCols = pressed ? "2" : "1";
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(RAIL_COLUMNS_STORAGE_KEY, nextCols);
        } catch {
          // Ignore storage quota / privacy mode errors.
        }
      }
    };

    const groupLayoutClass = twoColumn
      ? "grid grid-cols-2 gap-1"
      : "flex flex-col items-center gap-1";

    return (
      <Toolbar
        orientation="vertical"
        aria-label="Drawing Tools"
        data-columns={twoColumn ? "2" : "1"}
        className={cn(
          "z-20 flex shrink-0 flex-col items-center border-r border-border bg-card py-1.5 transition-[width] duration-150",
          twoColumn ? "w-[68px]" : "w-11"
        )}
      >
        <div className="mb-1 flex w-full items-center justify-center px-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Toggle
                  pressed={twoColumn}
                  onPressedChange={handleToggleColumns}
                  variant="tint"
                  size="xs"
                  aria-label={twoColumn ? "Switch to single-column tool rail" : "Switch to two-column tool rail"}
                  className="h-4 w-full rounded-sm px-1 text-muted-foreground/80 hover:text-foreground"
                />
              }
            >
              {twoColumn ? (
                <ChevronsRightLeft size={11} aria-hidden="true" />
              ) : (
                <ChevronsLeftRight size={11} aria-hidden="true" />
              )}
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={8}>
              <span>{twoColumn ? "Compact 1-Column Rail" : "Expand to 2-Column Rail"}</span>
            </TooltipContent>
          </Tooltip>
        </div>

        <div className="no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto px-1">
          <ToolbarGroup aria-label="Draw Tools" className={groupLayoutClass}>
            <ToolButton
              active={tool === "pencil"}
              onClick={() => onSelectTool("pencil")}
              icon={renderToolIcon("pencil", 16)}
              label={TOOL_METADATA.pencil.label}
              shortcut={TOOL_METADATA.pencil.shortcut}
            />
            <ToolButton
              active={tool === "eraser"}
              onClick={() => onSelectTool("eraser")}
              icon={renderToolIcon("eraser", 16)}
              label={TOOL_METADATA.eraser.label}
              shortcut={TOOL_METADATA.eraser.shortcut}
            />
            <ToolButton
              active={tool === "line"}
              onClick={() => onSelectTool("line")}
              icon={renderToolIcon("line", 16)}
              label={TOOL_METADATA.line.label}
              shortcut={TOOL_METADATA.line.shortcut}
            />
            <ToolFlyoutButton
              groupLabel="Shape Tools"
              tools={SHAPE_TOOLS}
              activeTool={tool}
              rememberedTool={lastShapeTool}
              onSelectTool={onSelectTool}
            />
          </ToolbarGroup>

          <ToolbarSeparator className="mx-0 my-0.5 h-px w-6" />

          <ToolbarGroup aria-label="Fill and Color Tools" className={groupLayoutClass}>
            <ToolButton
              active={tool === "bucket"}
              onClick={() => onSelectTool("bucket")}
              icon={renderToolIcon("bucket", 16)}
              label={TOOL_METADATA.bucket.label}
              shortcut={TOOL_METADATA.bucket.shortcut}
            />
            <ToolButton
              active={tool === "eyedropper"}
              onClick={() => onSelectTool("eyedropper")}
              icon={renderToolIcon("eyedropper", 16)}
              label={TOOL_METADATA.eyedropper.label}
              shortcut={TOOL_METADATA.eyedropper.shortcut}
            />
            <ToolButton
              active={tool === "smudge"}
              onClick={() => onSelectTool("smudge")}
              icon={renderToolIcon("smudge", 16)}
              label={TOOL_METADATA.smudge.label}
              shortcut={TOOL_METADATA.smudge.shortcut}
            />
            <ToolButton
              active={tool === "color-replace"}
              onClick={() => onSelectTool("color-replace")}
              icon={renderToolIcon("color-replace", 16)}
              label={TOOL_METADATA["color-replace"].label}
              shortcut={TOOL_METADATA["color-replace"].shortcut}
            />
            <ToolFlyoutButton
              groupLabel="Effect Tools"
              tools={EFFECT_TOOLS}
              activeTool={tool}
              rememberedTool={lastEffectTool}
              onSelectTool={onSelectTool}
            />
          </ToolbarGroup>

          <ToolbarSeparator className="mx-0 my-0.5 h-px w-6" />

          <ToolbarGroup aria-label="Transform and Selection Tools" className={groupLayoutClass}>
            <ToolButton
              active={tool === "move"}
              onClick={() => onSelectTool("move")}
              icon={renderToolIcon("move", 16)}
              label={TOOL_METADATA.move.label}
              shortcut={TOOL_METADATA.move.shortcut}
            />
            <ToolButton
              active={tool === "crop"}
              onClick={() => onSelectTool("crop")}
              icon={renderToolIcon("crop", 16)}
              label={TOOL_METADATA.crop.label}
              shortcut={TOOL_METADATA.crop.shortcut}
            />
            <ToolFlyoutButton
              groupLabel="Selection Tools"
              tools={SELECTION_TOOL_ORDER}
              activeTool={tool}
              rememberedTool={lastSelectTool}
              onSelectTool={onSelectTool}
            />
          </ToolbarGroup>
        </div>

        <ToolbarSeparator className="mx-0 my-1.5 h-px w-6" />

        <ToolbarGroup
          aria-label="Foreground and Background Colors"
          className="flex shrink-0 flex-col items-center gap-1.5 pb-1"
        >
          <div className="relative h-9 w-9">
            <ColorSwatchControl
              roleLabel="Secondary"
              color={secondaryColor}
              palette={palette}
              colorMode={colorMode}
              onChangeColor={onSetSecondaryColor}
              onSwapColors={onSwapColors}
              onResetColors={onResetColors}
              onAddToPalette={onAddToPalette}
              onSetShadingRamp={onSetShadingRamp}
              className="absolute bottom-0 right-0 z-0 h-5 w-5"
            />
            <ColorSwatchControl
              roleLabel="Primary"
              color={primaryColor}
              palette={palette}
              colorMode={colorMode}
              onChangeColor={onSetPrimaryColor}
              onSwapColors={onSwapColors}
              onResetColors={onResetColors}
              onAddToPalette={onAddToPalette}
              onSetShadingRamp={onSetShadingRamp}
              className="absolute left-0 top-0 z-10 h-6 w-6"
            />
          </div>

          <div className="flex items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger
                render={
                  <ToolbarButton
                    onClick={onSwapColors}
                    aria-label="Swap Primary and Secondary Colors"
                    className="h-6 w-6 rounded-sm p-0 text-muted-foreground hover:bg-accent hover:text-foreground"
                  />
                }
              >
                <ArrowRightLeft size={12} aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={8}>
                <span>Swap Colors</span>
                <TooltipShortcut>X</TooltipShortcut>
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <ToolbarButton
                    onClick={onResetColors}
                    aria-label="Reset Default Colors"
                    className="h-6 w-6 rounded-sm p-0 text-muted-foreground hover:bg-accent hover:text-foreground"
                  />
                }
              >
                <span className="relative block h-3 w-3" aria-hidden="true">
                  <span className="absolute bottom-0 right-0 h-2 w-2 rounded-[1px] border border-black/45 bg-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.6)]" />
                  <span className="absolute left-0 top-0 h-2 w-2 rounded-[1px] border border-white/45 bg-black shadow-[inset_0_0_0_1px_rgba(0,0,0,0.45)]" />
                </span>
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={8}>
                <span>Reset Default Colors</span>
                <TooltipShortcut>D</TooltipShortcut>
              </TooltipContent>
            </Tooltip>
          </div>
          {colorMode === "indexed" && (
            <span
              className="inline-flex items-center gap-0.5 rounded-sm bg-secondary px-1 py-0.5 font-mono text-[10px] font-medium uppercase leading-none tracking-tight text-muted-foreground"
              title="Indexed palette color mode"
            >
              <Palette size={9} aria-hidden="true" />
              IDX
            </span>
          )}
        </ToolbarGroup>
      </Toolbar>
    );
  }
);
ToolRail.displayName = "ToolRail";
