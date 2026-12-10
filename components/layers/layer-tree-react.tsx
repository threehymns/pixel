"use client";

import { createParts } from "@ui-sdk/react/primitive";
import { layerTree } from "./layer-tree";

const {
  Root: LayerTree,
  Item: LayerTreeItem,
} = createParts(layerTree, {
  root: "div",
  item: "div",
});

export { LayerTree, LayerTreeItem, layerTree };
export type {
  LayerTreeItemProps,
  LayerTreeItemState,
  LayerTreeOptions,
  LayerTreeState,
} from "./layer-tree";
