import { describe, test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { computeLayerTreeMove, layerTree } from "./layer-tree";
import { LayerTree, LayerTreeItem } from "./layer-tree-react";
import { LayersPanel } from "../LayersPanel";
import type { Layer } from "../../types";

(globalThis as { __UI_SDK_STRICT__?: boolean }).__UI_SDK_STRICT__ = true;

describe("computeLayerTreeMove", () => {
  test("moves vertically with clamping and Home/End/PageUp/PageDown", () => {
    assert.equal(computeLayerTreeMove("ArrowDown", 0, 5), 1);
    assert.equal(computeLayerTreeMove("ArrowDown", 4, 5), 4);
    assert.equal(computeLayerTreeMove("ArrowUp", 3, 5), 2);
    assert.equal(computeLayerTreeMove("ArrowUp", 0, 5), 0);
    assert.equal(computeLayerTreeMove("Home", 3, 5), 0);
    assert.equal(computeLayerTreeMove("End", 1, 5), 4);
    assert.equal(computeLayerTreeMove("PageDown", 1, 12, 4), 5);
    assert.equal(computeLayerTreeMove("PageUp", 2, 12, 4), 0);
  });

  test("returns undefined for non-navigation keys or empty trees", () => {
    assert.equal(computeLayerTreeMove("Enter", 0, 5), undefined);
    assert.equal(computeLayerTreeMove("ArrowRight", 0, 5), undefined);
    assert.equal(computeLayerTreeMove("ArrowDown", 0, 0), undefined);
    assert.equal(computeLayerTreeMove("ArrowDown", -1, 5), undefined);
  });
});

describe("layerTree primitive contract", () => {
  test("initializes SSR-safe state and exposes agent metadata", () => {
    const instance = layerTree({ id: "layer-tree-ssr", count: 3, activeId: "l-2" });
    assert.deepEqual(instance.get(), { focused: null });
    assert.deepEqual(instance.api.items(), []);
    assert.equal(instance.name, "layer-tree");
    instance.destroy();
  });

  test("wires agent actions to layer selection, fold, visibility, alpha lock, rename, properties, and selectAll", () => {
    const calls: string[] = [];
    const instance = layerTree({
      id: "layer-tree-agent",
      count: 3,
      activeId: "l-1",
      onSelectLayer: (id) => calls.push(`select:${id}`),
      onToggleExpand: (id, rec) => calls.push(`expand:${id}:${rec}`),
      onToggleVisibility: (id, solo) => calls.push(`vis:${id}:${solo}`),
      onToggleAlphaLock: (id) => calls.push(`alpha:${id}`),
      onRenameLayer: (id) => calls.push(`rename:${id}`),
      onOpenProperties: (id) => calls.push(`props:${id}`),
      onSelectAll: () => calls.push("selectAll"),
      onQuickOpacity: (d) => calls.push(`opacity:${d}`),
      onDeleteSelected: () => calls.push("delete"),
    });

    instance.api.selectLayer("l-2");
    instance.api.toggleExpand("g-1", true);
    instance.api.toggleVisibility("l-2", true);
    instance.api.toggleAlphaLock("l-2");
    instance.api.renameLayer("l-2");
    instance.api.openProperties("l-2");
    instance.api.selectAll();
    instance.api.quickOpacity("5");
    instance.api.deleteSelected();

    assert.deepEqual(calls, [
      "select:l-2",
      "expand:g-1:true",
      "vis:l-2:true",
      "alpha:l-2",
      "rename:l-2",
      "props:l-2",
      "selectAll",
      "opacity:5",
      "delete",
    ]);

    instance.destroy();
  });

  test("renders WAI-ARIA tree and treeitem markup SSR-safely", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        LayerTree,
        { count: 2, activeId: "g-1", "aria-label": "Layers" },
        React.createElement(LayerTreeItem, {
          value: "g-1",
          index: 0,
          name: "Character",
          level: 1,
          posInSet: 1,
          setSize: 1,
          isGroup: true,
          expanded: true,
          active: true,
          selected: true,
          visible: true,
        }),
        React.createElement(LayerTreeItem, {
          value: "l-1",
          index: 1,
          name: "Line Art",
          level: 2,
          posInSet: 1,
          setSize: 1,
          parentId: "g-1",
          isGroup: false,
          active: false,
          selected: false,
          visible: false,
          locked: true,
        })
      )
    );

    assert.match(html, /role="tree"/);
    assert.match(html, /aria-multiselectable="true"/);
    assert.match(html, /aria-orientation="vertical"/);
    assert.match(html, /role="treeitem"[^>]*aria-label="Character"/);
    assert.match(html, /aria-expanded="true"/);
    assert.match(html, /aria-level="1"/);
    assert.match(html, /aria-current="true"/);
    assert.match(html, /aria-label="Line Art"/);
    assert.match(html, /aria-level="2"/);
    assert.match(html, /data-hidden=""/);
    assert.match(html, /data-locked=""/);
  });

  test("renders full LayersPanel SSR-safely with named UI SDK controls and Unsolo restore pill", () => {
    const noop = () => {};
    const layers: Layer[] = [
      { id: "bg", name: "Background", visible: false, locked: false, opacity: 100, blendMode: "normal" },
      { id: "ink", name: "Line Art", visible: true, locked: false, lockAlpha: true, opacity: 80, blendMode: "multiply" },
    ];

    const html = renderToStaticMarkup(
      React.createElement(LayersPanel, {
        layers,
        activeFrame: undefined,
        activeLayerId: "ink",
        selectedLayerIds: ["ink"],
        palette: ["#000000", "#ffffff"],
        width: 32,
        height: 32,
        soloTargetId: "ink",
        onSelectLayers: noop,
        onUpdateLayer: noop,
        onAddLayer: noop,
        onAddGroupLayer: noop,
        onGroupSelectedLayers: noop,
        onUngroupSelectedLayers: noop,
        onAddLayerToGroup: noop,
        onToggleCollapseAllGroups: noop,
        onToggleAlphaLock: noop,
        onSoloLayer: noop,
        onRestoreSolo: noop,
        onShowAllLayers: noop,
        onMergeDown: noop,
        onMergeSelected: noop,
        onMergeVisible: noop,
        onStampVisible: noop,
        onFlattenImage: noop,
        onClearLayer: noop,
        onMoveLayerInStack: noop,
        onDuplicateLayer: noop,
        onDeleteLayer: noop,
        onDuplicateSelectedLayers: noop,
        onDeleteSelectedLayers: noop,
        onReorderLayers: noop,
      })
    );

    assert.match(html, /aria-label="Layer blend mode"/);
    assert.match(html, /aria-label="Layer opacity"/);
    assert.match(html, /aria-label="Layer panel view options"/);
    assert.match(html, /aria-label="Lock transparent pixels"/);
    assert.match(html, /aria-label="Lock layer movement"/);
    assert.match(html, /aria-label="Lock all layer edits"/);
    assert.match(html, /aria-label="Restore visibility from solo mode"/);
    assert.match(html, /aria-label="Hide Line Art"/);
    assert.match(html, /aria-label="Show Background"/);
    assert.match(html, /role="tree"/);
    assert.match(html, /role="toolbar"/);
  });
});
