"use client";

import { createParts } from "@ui-sdk/react/primitive";
import { paletteGrid } from "./palette-grid";

const {
  Root: PaletteGrid,
  Row: PaletteGridRow,
  Cell: PaletteGridCell,
} = createParts(paletteGrid, {
  root: "div",
  row: "div",
  cell: "div",
});

export { PaletteGrid, PaletteGridCell, PaletteGridRow, paletteGrid };
export type {
  PaletteGridCellProps,
  PaletteGridCellState,
  PaletteGridOptions,
  PaletteGridRowProps,
  SwatchActivateRole,
} from "./palette-grid";
