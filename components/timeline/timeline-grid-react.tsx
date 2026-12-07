"use client";

import { createParts } from "@ui-sdk/react/primitive";
import { timelineGrid } from "./timeline-grid";

const {
  Root: TimelineGrid,
  Row: TimelineGridRow,
  Cell: TimelineGridCell,
} = createParts(timelineGrid, {
  root: "div",
  row: "div",
  cell: "div",
});

export { TimelineGrid, TimelineGridCell, TimelineGridRow, timelineGrid };
export type {
  TimelineCelCoord,
  TimelineGridCellProps,
  TimelineGridCellState,
  TimelineGridOptions,
  TimelineGridRowProps,
} from "./timeline-grid";
