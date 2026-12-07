import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { computeFlowingGridMove, paletteGrid } from "./palette-grid";

describe("computeFlowingGridMove", () => {
  test("navigates 2D grid rows and columns accurately", () => {
    // 10 items in 4 columns: rows [0,1,2,3], [4,5,6,7], [8,9]
    assert.equal(computeFlowingGridMove("ArrowRight", 0, 10, 4), 1);
    assert.equal(computeFlowingGridMove("ArrowLeft", 0, 10, 4), 0);
    assert.equal(computeFlowingGridMove("ArrowRight", 9, 10, 4), 9);
    assert.equal(computeFlowingGridMove("ArrowDown", 1, 10, 4), 5);
    assert.equal(computeFlowingGridMove("ArrowUp", 5, 10, 4), 1);
    assert.equal(computeFlowingGridMove("ArrowUp", 2, 10, 4), 2);
  });

  test("ArrowDown from overhang column lands on last item of short final row", () => {
    assert.equal(computeFlowingGridMove("ArrowDown", 6, 10, 4), 9);
    assert.equal(computeFlowingGridMove("ArrowDown", 7, 10, 4), 9);
    assert.equal(computeFlowingGridMove("ArrowDown", 8, 10, 4), 8);
    assert.equal(computeFlowingGridMove("ArrowDown", 9, 10, 4), 9);
  });

  test("Home and End move to row boundaries or grid corners with Ctrl/Meta", () => {
    assert.equal(computeFlowingGridMove("Home", 6, 10, 4), 4);
    assert.equal(computeFlowingGridMove("End", 5, 10, 4), 7);
    assert.equal(computeFlowingGridMove("End", 8, 10, 4), 9);
    assert.equal(computeFlowingGridMove("Home", 6, 10, 4, { ctrlOrMeta: true }), 0);
    assert.equal(computeFlowingGridMove("End", 1, 10, 4, { ctrlOrMeta: true }), 9);
  });

  test("swaps ArrowLeft and ArrowRight in RTL", () => {
    assert.equal(computeFlowingGridMove("ArrowLeft", 2, 10, 4, { rtl: true }), 3);
    assert.equal(computeFlowingGridMove("ArrowRight", 2, 10, 4, { rtl: true }), 1);
  });

  test("returns undefined for unhandled keys or empty grid", () => {
    assert.equal(computeFlowingGridMove("KeyA", 0, 10, 4), undefined);
    assert.equal(computeFlowingGridMove("ArrowRight", 0, 0, 4), undefined);
  });
});

describe("paletteGrid primitive contract", () => {
  test("initializes SSR-safe state and exposes grid dimensions", () => {
    const instance = paletteGrid({ id: "grid-dims", columns: 4, count: 10 });
    assert.deepEqual(instance.get(), { focused: null });
    assert.deepEqual(instance.api.gridDims(), { cols: 4, rows: 3 });
    instance.destroy();
  });

  test("invokes onActivateSwatch through agent actions", () => {
    const calls: [number, string][] = [];
    const instance = paletteGrid({
      id: "grid-activate",
      columns: 4,
      count: 4,
      onActivateSwatch: (idx, role) => calls.push([idx, role]),
    });
    instance.api.selectPrimary(2);
    instance.api.selectSecondary(1);
    assert.deepEqual(calls, [
      [2, "primary"],
      [1, "secondary"],
    ]);
    instance.destroy();
  });

  test("respects locked option for deleteFromKey and moveFromKey", () => {
    const deleted: number[] = [];
    const moved: [number, number][] = [];
    const instance = paletteGrid({
      id: "grid-locked",
      columns: 4,
      count: 4,
      locked: true,
      onDeleteSwatch: (idx) => deleted.push(idx),
      onMoveSwatch: (idx, delta) => moved.push([idx, delta]),
    });
    instance.api.deleteFromKey(1);
    instance.api.moveFromKey(1, 1);
    assert.deepEqual(deleted, []);
    assert.deepEqual(moved, []);

    instance.setOptions({
      id: "grid-locked",
      columns: 4,
      count: 4,
      locked: false,
      onDeleteSwatch: (idx) => deleted.push(idx),
      onMoveSwatch: (idx, delta) => moved.push([idx, delta]),
    });
    instance.api.deleteFromKey(1);
    instance.api.moveFromKey(1, 1);
    assert.deepEqual(deleted, [1]);
    assert.deepEqual(moved, [[1, 1]]);
    instance.destroy();
  });
});
