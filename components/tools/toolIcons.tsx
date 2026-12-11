import React from "react";
import type { ToolType } from "../../types";
import {
  BoxSelect,
  Circle,
  Crop,
  Droplets,
  Eraser,
  Hand,
  Lasso,
  MousePointer2,
  Move,
  PaintBucket,
  Pencil,
  Pipette,
  Replace,
  Square,
  Wand2,
  Zap,
} from "../Icons";

export function renderToolIcon(tool: ToolType, size = 16): React.ReactNode {
  switch (tool) {
    case "pencil":
      return <Pencil size={size} aria-hidden="true" />;
    case "eraser":
      return <Eraser size={size} aria-hidden="true" />;
    case "line":
      return (
        <div
          aria-hidden="true"
          className="h-0.5 w-3.5 -rotate-45 rounded-full bg-current"
        />
      );
    case "rect":
      return <Square size={size} aria-hidden="true" />;
    case "filled-rect":
      return <Square size={size} fill="currentColor" aria-hidden="true" />;
    case "ellipse":
      return <Circle size={size} aria-hidden="true" />;
    case "filled-ellipse":
      return <Circle size={size} fill="currentColor" aria-hidden="true" />;
    case "bucket":
      return <PaintBucket size={size} aria-hidden="true" />;
    case "eyedropper":
      return <Pipette size={size} aria-hidden="true" />;
    case "smudge":
      return <Hand size={size} aria-hidden="true" />;
    case "blur":
      return <Droplets size={size} aria-hidden="true" />;
    case "sharpen":
      return <Zap size={size} aria-hidden="true" />;
    case "color-replace":
      return <Replace size={size} aria-hidden="true" />;
    case "move":
      return <Move size={size} aria-hidden="true" />;
    case "crop":
      return <Crop size={size} aria-hidden="true" />;
    case "rect-select":
      return <BoxSelect size={size} aria-hidden="true" />;
    case "ellipse-select":
      return <Circle size={size} className="stroke-dashed" aria-hidden="true" />;
    case "lasso-select":
      return <Lasso size={size} aria-hidden="true" />;
    case "poly-lasso-select":
      return <MousePointer2 size={size} aria-hidden="true" />;
    case "magic-wand":
      return <Wand2 size={size} aria-hidden="true" />;
  }
}
