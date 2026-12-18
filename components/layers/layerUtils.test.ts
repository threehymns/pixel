import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Layer } from "../../types";
import {
  computeAdjacentLayerSelection,
  computeLayerContentBounds,
  computeLayerDropPosition,
  computeQuickOpacity,
  computeStackMoveTarget,
  computeTreeHierarchyMeta,
  DEFAULT_LAYER_FILTER,
  getGroupSubtreeGroupIds,
  getNextBlendMode,
  getVisibleUiLayers,
} from "./layerUtils";

function makeLayer(overrides: Partial<Layer> & { id: string; name: string }): Layer {
  return {
    visible: true,
    locked: false,
    opacity: 100,
    blendMode: "normal",
    ...overrides,
  };
}

describe("getVisibleUiLayers & filtering", () => {
  const layers: Layer[] = [
    makeLayer({ id: "bg", name: "Background", colorTag: "blue" }),
    makeLayer({ id: "shadow", name: "Shadow", parentId: "char", childLevel: 1, blendMode: "multiply", opacity: 60 }),
    makeLayer({ id: "outline", name: "Line Art", parentId: "char", childLevel: 1, lockAlpha: true, colorTag: "red" }),
    makeLayer({ id: "char", name: "Character", type: "group", collapsed: true }),
    makeLayer({ id: "fx", name: "Sparkles", visible: false, locked: true }),
  ];

  it("hides children of collapsed groups when unfiltered and reverses to top-down UI order", () => {
    const res = getVisibleUiLayers(layers, DEFAULT_LAYER_FILTER);
    assert.deepEqual(
      res.uiLayers.map((l) => l.id),
      ["fx", "char", "bg"]
    );
    assert.equal(res.ancestorContextIds.size, 0);
  });

  it("reveals matched children inside collapsed groups with ancestor context", () => {
    const res = getVisibleUiLayers(layers, {
      ...DEFAULT_LAYER_FILTER,
      attributes: ["alphaLock"],
    });
    assert.deepEqual(
      res.uiLayers.map((l) => l.id),
      ["char", "outline"]
    );
    assert.equal(res.directMatchCount, 1);
    assert.equal(res.matchedIds.has("outline"), true);
    assert.equal(res.ancestorContextIds.has("char"), true);
  });

  it("filters by kind, attributes, color tag (id or hex), and query together", () => {
    const byColor = getVisibleUiLayers(layers, {
      ...DEFAULT_LAYER_FILTER,
      colorTag: "#ef4444",
    });
    assert.deepEqual(
      byColor.uiLayers.map((l) => l.id),
      ["char", "outline"]
    );

    const byBlend = getVisibleUiLayers(layers, {
      ...DEFAULT_LAYER_FILTER,
      attributes: ["nonNormalBlend"],
    });
    assert.deepEqual(
      byBlend.uiLayers.map((l) => l.id),
      ["char", "shadow"]
    );

    const byGroupKind = getVisibleUiLayers(layers, {
      ...DEFAULT_LAYER_FILTER,
      kind: "group",
    });
    assert.deepEqual(
      byGroupKind.uiLayers.map((l) => l.id),
      ["char"]
    );

    const byHiddenLocked = getVisibleUiLayers(layers, {
      ...DEFAULT_LAYER_FILTER,
      attributes: ["hidden", "locked"],
    });
    assert.deepEqual(
      byHiddenLocked.uiLayers.map((l) => l.id),
      ["fx"]
    );
  });
});

describe("computeLayerContentBounds", () => {
  it("returns null for empty or missing pixel grids", () => {
    assert.equal(computeLayerContentBounds(undefined, 16, 16), null);
    assert.equal(computeLayerContentBounds(new Uint32Array(16 * 16), 16, 16), null);
  });

  it("computes tight bounding box of non-transparent pixels", () => {
    const grid = new Uint32Array(16 * 16);
    grid[3 * 16 + 5] = 0xffffffff;
    grid[10 * 16 + 12] = 0xff0000ff;
    const bounds = computeLayerContentBounds(grid, 16, 16);
    assert.deepEqual(bounds, {
      minX: 5,
      minY: 3,
      maxX: 12,
      maxY: 10,
      w: 8,
      h: 8,
    });
  });
});

describe("computeAdjacentLayerSelection", () => {
  const uiIds = ["top", "mid-1", "mid-2", "bottom"];

  it("extends range downward and contracts cleanly when reversing upward toward anchor", () => {
    const step1 = computeAdjacentLayerSelection(uiIds, "mid-1", ["mid-1"], "mid-1", "down", true);
    assert.deepEqual(step1, {
      activeLayerId: "mid-2",
      selectedLayerIds: ["mid-1", "mid-2"],
      anchorLayerId: "mid-1",
    });

    const step2 = computeAdjacentLayerSelection(
      uiIds,
      step1!.activeLayerId,
      step1!.selectedLayerIds,
      step1!.anchorLayerId,
      "down",
      true
    );
    assert.deepEqual(step2, {
      activeLayerId: "bottom",
      selectedLayerIds: ["mid-1", "mid-2", "bottom"],
      anchorLayerId: "mid-1",
    });

    const contract = computeAdjacentLayerSelection(
      uiIds,
      step2!.activeLayerId,
      step2!.selectedLayerIds,
      step2!.anchorLayerId,
      "up",
      true
    );
    assert.deepEqual(contract, {
      activeLayerId: "mid-2",
      selectedLayerIds: ["mid-1", "mid-2"],
      anchorLayerId: "mid-1",
    });
  });

  it("resets anchor when navigating without extend", () => {
    const moved = computeAdjacentLayerSelection(uiIds, "mid-2", ["mid-1", "mid-2"], "mid-1", "up", false);
    assert.deepEqual(moved, {
      activeLayerId: "mid-1",
      selectedLayerIds: ["mid-1"],
      anchorLayerId: "mid-1",
    });
  });
});

describe("computeStackMoveTarget", () => {
  it("steps down into an expanded group, out below its last child, and skips collapsed groups", () => {
    const expandedLayers: Layer[] = [
      makeLayer({ id: "bg", name: "BG" }),
      makeLayer({ id: "c1", name: "Child 1", parentId: "g1", childLevel: 1 }),
      makeLayer({ id: "g1", name: "Group 1", type: "group", collapsed: false }),
      makeLayer({ id: "top", name: "Top" }),
    ];

    // Moving 'top' down onto expanded 'g1' steps inside g1
    assert.deepEqual(computeStackMoveTarget(expandedLayers, ["top"], "down"), {
      targetId: "g1",
      position: "inside",
    });

    // Moving last child 'c1' down steps outside g1
    assert.deepEqual(computeStackMoveTarget(expandedLayers, ["c1"], "down"), {
      targetId: "c1",
      position: "outside",
    });

    // Moving first child 'c1' up steps before parent group 'g1'
    assert.deepEqual(computeStackMoveTarget(expandedLayers, ["c1"], "up"), {
      targetId: "g1",
      position: "before",
    });

    // Moving 'bg' up below expanded group's bottom child 'c1' enters below 'c1' inside group
    assert.deepEqual(computeStackMoveTarget(expandedLayers, ["bg"], "up"), {
      targetId: "c1",
      position: "after",
    });

    const collapsedLayers = expandedLayers.map((l) =>
      l.id === "g1" ? { ...l, collapsed: true } : l
    );

    // Moving 'top' down over collapsed 'g1' jumps past the group
    assert.deepEqual(computeStackMoveTarget(collapsedLayers, ["top"], "down"), {
      targetId: "g1",
      position: "after",
    });

    // Moving 'bg' up below collapsed 'g1' jumps above 'g1'
    assert.deepEqual(computeStackMoveTarget(collapsedLayers, ["bg"], "up"), {
      targetId: "g1",
      position: "before",
    });
  });
});

describe("quick opacity, blend cycling, group subtree & hierarchy meta", () => {
  it("supports single-digit and two-digit rapid Photoshop opacity entry", () => {
    const first = computeQuickOpacity("4", null, 1000);
    assert.equal(first?.opacity, 40);

    const second = computeQuickOpacity("5", first!.nextBuffer, 1200);
    assert.equal(second?.opacity, 45);
    assert.equal(second?.nextBuffer, null);

    const zeroSingle = computeQuickOpacity("0", null, 2000);
    assert.equal(zeroSingle?.opacity, 100);

    const zeroDouble = computeQuickOpacity("0", zeroSingle!.nextBuffer, 2300);
    assert.equal(zeroDouble?.opacity, 0);

    const expired = computeQuickOpacity("3", first!.nextBuffer, 2000);
    assert.equal(expired?.opacity, 30);
  });

  it("cycles blend modes forward and backward wrapping around", () => {
    const next = getNextBlendMode("normal", 1);
    assert.equal(next, "darken");
    assert.equal(getNextBlendMode(next, -1), "normal");
    const wrapped = getNextBlendMode("normal", -1);
    assert.equal(wrapped, "luminosity");
    assert.equal(getNextBlendMode(wrapped, 1), "normal");
  });

  it("collects nested group IDs for recursive Alt+Click fold and computes WAI-ARIA tree levels", () => {
    const nested: Layer[] = [
      makeLayer({ id: "leaf", name: "Leaf", parentId: "sub", childLevel: 2 }),
      makeLayer({ id: "sub", name: "SubGroup", type: "group", parentId: "root", childLevel: 1 }),
      makeLayer({ id: "root", name: "RootGroup", type: "group", childLevel: 0 }),
    ];

    assert.deepEqual(getGroupSubtreeGroupIds(nested, "root"), ["root", "sub"]);

    const { uiLayers, parentMap } = getVisibleUiLayers(nested, DEFAULT_LAYER_FILTER);
    const meta = computeTreeHierarchyMeta(uiLayers, parentMap);
    assert.deepEqual(meta.get("root"), { level: 1, posInSet: 1, setSize: 1, parentId: undefined });
    assert.deepEqual(meta.get("sub"), { level: 2, posInSet: 1, setSize: 1, parentId: "root" });
    assert.deepEqual(meta.get("leaf"), { level: 3, posInSet: 1, setSize: 1, parentId: "sub" });
  });
});

describe("computeLayerDropPosition", () => {
  const pixelLayer = makeLayer({ id: "p1", name: "Pixel" });
  const groupLayer = makeLayer({ id: "g1", name: "Group", type: "group" });

  it("maps top/bottom halves of root pixel rows to before/after", () => {
    assert.equal(computeLayerDropPosition(pixelLayer, 0.2, 4, 1), "before");
    assert.equal(computeLayerDropPosition(pixelLayer, 0.8, 4, 1), "after");
  });

  it("maps group row vertical zones to before/inside/after", () => {
    assert.equal(computeLayerDropPosition(groupLayer, 0.15, 60, 1), "before");
    assert.equal(computeLayerDropPosition(groupLayer, 0.5, 60, 1), "inside");
    assert.equal(computeLayerDropPosition(groupLayer, 0.9, 60, 1), "after");
  });

  it("returns outside when dragging left into the indent zone on the bottom of a nested layer or group", () => {
    // level 2 => depth 1 => indentEdgePx = 8 + 14 = 22
    assert.equal(computeLayerDropPosition(pixelLayer, 0.8, 12, 2), "outside");
    assert.equal(computeLayerDropPosition(pixelLayer, 0.8, 30, 2), "after");
    assert.equal(computeLayerDropPosition(pixelLayer, 0.2, 12, 2), "before");

    // nested group at level 3 => depth 2 => indentEdgePx = 8 + 28 = 36
    assert.equal(computeLayerDropPosition(groupLayer, 0.85, 20, 3), "outside");
    assert.equal(computeLayerDropPosition(groupLayer, 0.85, 50, 3), "after");
    assert.equal(computeLayerDropPosition(groupLayer, 0.5, 20, 3), "inside");
  });
});
