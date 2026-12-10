"use client";

import { createParts } from "@ui-sdk/react/primitive";
import { historyList } from "./history-list";

const { Root: HistoryList, Item: HistoryListItem } = createParts(historyList, {
  root: "div",
  item: "div",
});

export { HistoryList, HistoryListItem, historyList };
export type {
  HistoryListItemProps,
  HistoryListItemState,
  HistoryListOptions,
  HistoryListState,
} from "./history-list";
