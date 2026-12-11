"use client";

import { createParts } from "@ui-sdk/react/primitive";
import { navigatorViewport } from "./navigator-viewport";

const {
  Root: NavigatorViewport,
  Surface: NavigatorViewportSurface,
  Box: NavigatorViewportBox,
} = createParts(navigatorViewport, {
  root: "div",
  surface: "div",
  box: "div",
});

export {
  NavigatorViewport,
  NavigatorViewportSurface,
  NavigatorViewportBox,
  navigatorViewport,
};
export type {
  NavigatorChangeReason,
  NavigatorPoint,
  NavigatorViewportBoxState,
  NavigatorViewportOptions,
  NavigatorViewportState,
  NavigatorViewportSurfaceState,
} from "./navigator-viewport";
