"use client";

import { createParts } from "@ui-sdk/react/primitive";
import { canvasGuides } from "./canvas-guides";

const { Root: CanvasGuides, Item: CanvasGuideItem } = createParts(canvasGuides, {
  root: "div",
  item: "div",
});

export { CanvasGuides, CanvasGuideItem, canvasGuides };
export type {
  CanvasGuideItemProps,
  CanvasGuideItemState,
  CanvasGuidesOptions,
  CanvasGuidesReason,
  CanvasGuidesRootState,
  CanvasGuidesState,
} from "./canvas-guides";
