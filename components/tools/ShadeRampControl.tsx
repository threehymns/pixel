import React from "react";
import {
  ArrowRightLeft,
  ChevronDown,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "../Icons";
import { cn } from "../../lib/utils";
import {
  generateHueShiftedRamp,
  normalizeHex,
  sortPaletteColors,
} from "../../utils/paletteUtils";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { ToolbarButton } from "../ui/toolbar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "../ui/tooltip";
import { ShadeRamp, ShadeRampItem } from "./shade-ramp-react";

export interface ShadeRampControlProps {
  shades: string[];
  primaryColor: string;
  onChangeShades: (nextShades: string[]) => void;
  onSelectPrimaryColor: (color: string) => void;
  onSelectSecondaryColor: (color: string) => void;
}

export const ShadeRampControl: React.FC<ShadeRampControlProps> = ({
  shades,
  primaryColor,
  onChangeShades,
  onSelectPrimaryColor,
  onSelectSecondaryColor,
}) => {
  const normalizedPrimary = primaryColor ? normalizeHex(primaryColor) : "";
  const uniqueShades = React.useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of shades) {
      const hex = normalizeHex(raw);
      if (!seen.has(hex)) {
        seen.add(hex);
        out.push(hex);
      }
    }
    return out;
  }, [shades]);

  const handleAddPrimary = () => {
    if (!normalizedPrimary) return;
    if (uniqueShades.includes(normalizedPrimary)) return;
    onChangeShades([...uniqueShades, normalizedPrimary]);
  };

  const handleRemoveColor = (color: string) => {
    onChangeShades(uniqueShades.filter((c) => c !== color));
  };

  const handleAutoGenerateRamp = () => {
    const base = normalizedPrimary || uniqueShades[Math.floor(uniqueShades.length / 2)] || "#3b82f6";
    const generated = generateHueShiftedRamp(base, 7);
    onChangeShades(generated);
  };

  const handleSortLightness = () => {
    if (uniqueShades.length < 2) return;
    const sorted = sortPaletteColors(uniqueShades, undefined, "lightness").palette;
    onChangeShades(sorted);
  };

  const handleReverse = () => {
    if (uniqueShades.length < 2) return;
    onChangeShades([...uniqueShades].reverse());
  };

  return (
    <div className="flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-background/85 px-1.5 py-0.5">
      <ShadeRamp
        value={uniqueShades}
        activeColor={normalizedPrimary}
        aria-label="Shading ink color ramp"
        onValueChange={(nextOrder) => onChangeShades(nextOrder)}
        onSelectColor={onSelectPrimaryColor}
        onSelectSecondaryColor={onSelectSecondaryColor}
        onRemoveColor={handleRemoveColor}
        className="flex items-center gap-0.5"
      >
        {({ order }) =>
          order.length > 0 ? (
            order.map((color, idx) => {
              const isActive = color === normalizedPrimary;
              return (
                <ShadeRampItem
                  key={color}
                  value={color}
                  index={idx}
                  setSize={order.length}
                  active={isActive}
                  label={`Shade ${idx + 1} of ${order.length}: ${color.toUpperCase()}`}
                  style={{ backgroundColor: color }}
                  title={`${color.toUpperCase()} · Click: Primary · Right-click: Secondary · Drag or Space+Arrows: Reorder · Del: Remove`}
                  className={cn(
                    "group relative h-5 w-5 shrink-0 cursor-grab rounded-[3px] border border-white/15 shadow-xs outline-none transition-transform active:cursor-grabbing focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring",
                    "data-[active]:ring-1 data-[active]:ring-white data-[active]:border-primary",
                    "data-[grabbed]:z-20 data-[grabbed]:scale-110 data-[grabbed]:ring-2 data-[grabbed]:ring-primary data-[grabbed]:shadow-lg"
                  )}
                />
              );
            })
          ) : (
            <span className="px-1 text-[10px] italic text-muted-foreground">
              Empty ramp
            </span>
          )
        }
      </ShadeRamp>

      <div className="flex items-center gap-0.5 border-l border-border pl-1">
        <Tooltip>
          <TooltipTrigger
            render={
              <ToolbarButton
                onClick={handleAddPrimary}
                disabled={!normalizedPrimary || uniqueShades.includes(normalizedPrimary)}
                aria-label="Add primary color to shading ramp"
                className="h-5 w-5 rounded-sm p-0 text-muted-foreground hover:bg-accent hover:text-foreground"
              />
            }
          >
            <Plus size={12} aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent side="bottom">Add Primary Color to Ramp</TooltipContent>
        </Tooltip>

        {uniqueShades.includes(normalizedPrimary) && (
          <Tooltip>
            <TooltipTrigger
              render={
                <ToolbarButton
                  onClick={() => handleRemoveColor(normalizedPrimary)}
                  aria-label="Remove active color from shading ramp"
                  className="h-5 w-5 rounded-sm p-0 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                />
              }
            >
              <X size={11} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="bottom">Remove Primary Color from Ramp</TooltipContent>
          </Tooltip>
        )}

        <Menu>
          <Tooltip>
            <TooltipTrigger
              render={
                <ToolbarButton
                  render={<MenuTrigger />}
                  aria-label="Shading ramp options"
                  className="h-5 w-5 rounded-sm p-0 text-muted-foreground hover:bg-accent hover:text-foreground"
                />
              }
            >
              <ChevronDown size={11} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="bottom">Shading Ramp Options</TooltipContent>
          </Tooltip>
          <MenuContent side="bottom" align="end" className="w-52">
            <MenuItem value="auto-generate" onSelect={handleAutoGenerateRamp}>
              <MenuItemIcon>
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              </MenuItemIcon>
              <span>Generate 7-Step Hue Ramp</span>
            </MenuItem>
            <MenuItem
              value="sort-lightness"
              disabled={uniqueShades.length < 2}
              onSelect={handleSortLightness}
            >
              <MenuItemIcon>
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </MenuItemIcon>
              <span>Sort Dark to Light (OKLCH)</span>
            </MenuItem>
            <MenuItem
              value="reverse"
              disabled={uniqueShades.length < 2}
              onSelect={handleReverse}
            >
              <MenuItemIcon>
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </MenuItemIcon>
              <span>Reverse Ramp</span>
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              value="clear"
              destructive
              disabled={uniqueShades.length === 0}
              data-agent-confirm=""
              onSelect={() => onChangeShades([])}
            >
              <MenuItemIcon className="text-destructive">
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </MenuItemIcon>
              <span>Clear Ramp</span>
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </div>
  );
};
