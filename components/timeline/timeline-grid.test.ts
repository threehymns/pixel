import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { computeDopeSheetMove, timelineGrid } from "./timeline-grid";

describe("computeDopeSheetMove", () => {
  test("moves across 2D layer rows and frame columns with bounds clamping", () => {
    assert.deepEqual(computeDopeSheetMove("ArrowRight", 1, 2, 3, 5), { row: 1, col: 3 });
    assert.deepEqual(computeDopeSheetMove("ArrowLeft", 1, 0, 3, 5), { row: 1, col: 0 });
    assert.deepEqual(computeDopeSheetMove("ArrowRight", 1, 4, 3, 5), { row: 1, col: 4 });
    assert.deepEqual(computeDopeSheetMove("ArrowDown", 0, 2, 3, 5), { row: 1, col: 2 });
    assert.deepEqual(computeDopeSheetMove("ArrowUp", 0, 2, 3, 5), { row: 0, col: 2 });
    assert.deepEqual(computeDopeSheetMove("ArrowDown", 2, 2, 3, 5), { row: 2, col: 2 });
  });

  test("handles Home, End, Ctrl/Meta corners, and PageUp/PageDown", () => {
    assert.deepEqual(computeDopeSheetMove("Home", 2, 3, 6, 5), { row: 2, col: 0 });
    assert.deepEqual(computeDopeSheetMove("End", 2, 1, 6, 5), { row: 2, col: 4 });
    assert.deepEqual(
      computeDopeSheetMove("Home", 2, 3, 6, 5, { ctrlOrMeta: true }),
      { row: 0, col: 0 }
    );
    assert.deepEqual(
      computeDopeSheetMove("End", 2, 1, 6, 5, { ctrlOrMeta: true }),
      { row: 5, col: 4 }
    );
    assert.deepEqual(computeDopeSheetMove("PageDown", 0, 2, 6, 5), { row: 4, col: 2 });
    assert.deepEqual(computeDopeSheetMove("PageUp", 2, 2, 6, 5), { row: 0, col: 2 });
  });

  test("swaps horizontal arrows in RTL", () => {
    assert.deepEqual(
      computeDopeSheetMove("ArrowLeft", 1, 2, 3, 5, { rtl: true }),
      { row: 1, col: 3 }
    );
    assert.deepEqual(
      computeDopeSheetMove("ArrowRight", 1, 2, 3, 5, { rtl: true }),
      { row: 1, col: 1 }
    );
  });

  test("returns undefined for non-navigation keys or empty grids", () => {
    assert.equal(computeDopeSheetMove("KeyB", 0, 0, 3, 5), undefined);
    assert.equal(computeDopeSheetMove("ArrowRight", 0, 0, 0, 5), undefined);
    assert.equal(computeDopeSheetMove("ArrowDown", 0, 0, 3, 0), undefined);
  });
});

describe("timelineGrid primitive contract", () => {
  test("initializes SSR-safe state and exposes row/col dimensions", () => {
    const instance = timelineGrid({
      id: "tl-dims",
      rowCount: 4,
      colCount: 8,
    });
    assert.deepEqual(instance.get(), { focused: null });
    assert.deepEqual(instance.api.gridDims(), { rows: 4, cols: 8 });
    instance.destroy();
  });

  test("exposes activateCel, clearCel, reorderFrame, and editFrameDuration callbacks", () => {
    const activated: Array<[string, number, boolean]> = [];
    const cleared: Array<[string, number]> = [];
    const reordered: Array<[number, number]> = [];
    const editedDuration: number[] = [];

    const instance = timelineGrid({
      id: "tl-actions",
      rowCount: 2,
      colCount: 4,
      onActivateCel: (lid, fIdx, shift) => activated.push([lid, fIdx, shift]),
      onClearCel: (lid, fIdx) => cleared.push([lid, fIdx]),
      onReorderFrame: (fIdx, delta) => reordered.push([fIdx, delta]),
      onEditFrameDuration: (fIdx) => editedDuration.push(fIdx),
    });

    instance.api.activateCel("layer-1", 2, true);
    instance.api.clearCel("layer-1", 2);
    instance.api.reorderFrame(2, -1);
    instance.api.editFrameDuration(2);

    assert.deepEqual(activated, [["layer-1", 2, true]]);
    assert.deepEqual(cleared, [["layer-1", 2]]);
    assert.deepEqual(reordered, [[2, -1]]);
    assert.deepEqual(editedDuration, [2]);
    instance.destroy();
  });
});
