"use client";

import { createParts } from "@ui-sdk/react/primitive";
import { shadeRamp } from "./shade-ramp";

const { Root: ShadeRamp, Item: ShadeRampItem } = createParts(shadeRamp, {
  root: "div",
  item: "div",
});

export { ShadeRamp, ShadeRampItem, shadeRamp };
export type {
  ShadeRampItemProps,
  ShadeRampItemState,
  ShadeRampOptions,
  ShadeRampRootState,
  ShadeRampState,
} from "./shade-ramp";
