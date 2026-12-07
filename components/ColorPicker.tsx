import React from "react";
import { StudioColorPicker } from "./ui/color-picker";
import { cn } from "../lib/utils";
import type { ColorMode } from "../types";

export interface ColorPickerProps {
  color: string;
  onChange: (color: string) => void;
  onCommit?: (color: string) => void;
  originalColor?: string;
  palette?: string[];
  colorMode?: ColorMode;
  onAddToPalette?: (hex: string) => void;
  onSetShadingRamp?: (colors: string[]) => void;
  className?: string;
}

export const ColorPicker: React.FC<ColorPickerProps> = ({
  color,
  onChange,
  onCommit,
  originalColor,
  palette,
  colorMode,
  onAddToPalette,
  onSetShadingRamp,
  className,
}) => {
  return (
    <StudioColorPicker
      value={color}
      onChange={onChange}
      onCommit={onCommit}
      originalColor={originalColor}
      palette={palette}
      colorMode={colorMode}
      onAddToPalette={onAddToPalette}
      onSetShadingRamp={onSetShadingRamp}
      aria-label="Brush color picker"
      className={cn("w-64", className)}
    />
  );
};
