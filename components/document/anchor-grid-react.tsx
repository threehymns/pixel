"use client";

import { createParts } from "@ui-sdk/react/primitive";
import { anchorGrid } from "./anchor-grid";

const {
  Root: AnchorGrid,
  Row: AnchorGridRow,
  Cell: AnchorGridCell,
} = createParts(anchorGrid, {
  root: "div",
  row: "div",
  cell: "div",
});

export { AnchorGrid, AnchorGridCell, AnchorGridRow, anchorGrid };
export type {
  AnchorGridCellProps,
  AnchorGridCellState,
  AnchorGridChangeReason,
  AnchorGridOptions,
  AnchorGridRowProps,
} from "./anchor-grid";
