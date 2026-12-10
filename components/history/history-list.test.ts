import { describe, test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { computeHistoryListMove, historyList } from "./history-list";
import { HistoryList, HistoryListItem } from "./history-list-react";
import { HistoryPanel } from "../HistoryPanel";
import type { HistoryEntry, HistorySnapshot } from "../../types";
import { INITIAL_STATE } from "../../constants";

(globalThis as { __UI_SDK_STRICT__?: boolean }).__UI_SDK_STRICT__ = true;

describe("computeHistoryListMove", () => {
  test("moves vertically with clamping and Home/End/PageUp/PageDown", () => {
    assert.equal(computeHistoryListMove("ArrowDown", 0, 5), 1);
    assert.equal(computeHistoryListMove("ArrowDown", 4, 5), 4);
    assert.equal(computeHistoryListMove("ArrowUp", 3, 5), 2);
    assert.equal(computeHistoryListMove("ArrowUp", 0, 5), 0);
    assert.equal(computeHistoryListMove("Home", 3, 5), 0);
    assert.equal(computeHistoryListMove("End", 1, 5), 4);
    assert.equal(computeHistoryListMove("PageDown", 1, 12, 4), 5);
    assert.equal(computeHistoryListMove("PageUp", 2, 12, 4), 0);
  });

  test("returns undefined for non-navigation keys or empty lists", () => {
    assert.equal(computeHistoryListMove("Enter", 0, 5), undefined);
    assert.equal(computeHistoryListMove("ArrowLeft", 0, 5), undefined);
    assert.equal(computeHistoryListMove("ArrowDown", 0, 0), undefined);
    assert.equal(computeHistoryListMove("ArrowDown", -1, 5), undefined);
  });
});

describe("historyList primitive contract", () => {
  test("initializes SSR-safe state and wires agent actions", () => {
    const calls: string[] = [];
    const instance = historyList({
      id: "history-list-contract",
      activeStepIndex: 2,
      count: 4,
      onJumpToStep: (idx) => calls.push(`jump:${idx}`),
      onCreateSnapshotFromStep: (idx) => calls.push(`snap:${idx}`),
      onPurgeAfterStep: (idx) => calls.push(`purge:${idx}`),
    });

    assert.equal(instance.name, "history-list");
    assert.deepEqual(instance.get(), { focused: null });
    assert.deepEqual(instance.api.items(), []);

    instance.api.jumpToStep(1);
    instance.api.createSnapshotFromStep(2);
    instance.api.purgeAfterStep(1);

    assert.deepEqual(calls, ["jump:1", "snap:2", "purge:1"]);
    instance.destroy();
  });

  test("renders WAI-ARIA listbox and option markup SSR-safely", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        HistoryList,
        { activeStepIndex: 1, count: 3, "aria-label": "History steps" },
        React.createElement(HistoryListItem, {
          value: "step-0",
          stepIndex: 0,
          listIndex: 0,
          action: "New Project",
          saved: true,
        }),
        React.createElement(HistoryListItem, {
          value: "step-1",
          stepIndex: 1,
          listIndex: 1,
          action: "Pencil Stroke",
          active: true,
          branchCount: 2,
        }),
        React.createElement(HistoryListItem, {
          value: "step-2",
          stepIndex: 2,
          listIndex: 2,
          action: "Fill Area",
          future: true,
        })
      )
    );

    assert.match(html, /role="listbox"/);
    assert.match(html, /aria-orientation="vertical"/);
    assert.match(html, /role="option"[^>]*aria-label="Step 1: New Project, saved"/);
    assert.match(html, /aria-current="step"/);
    assert.match(html, /aria-selected="true"/);
    assert.match(html, /data-active=""/);
    assert.match(html, /data-saved=""/);
    assert.match(html, /data-branched=""/);
    assert.match(html, /data-future=""/);
  });

  test("renders full HistoryPanel SSR-safely with scrubber, tabs, branches, saved jump, and compare banner", () => {
    const noop = () => {};
    const history: HistoryEntry[] = [
      {
        id: "s-0",
        kind: "snapshot",
        action: "New Project",
        timestamp: 1_700_000_000_000,
      },
      {
        id: "s-1",
        kind: "snapshot",
        action: "Pencil Stroke",
        tool: "pencil",
        timestamp: 1_700_000_010_000,
        branches: [
          {
            id: "b-1",
            createdAt: 1_700_000_020_000,
            entries: [
              {
                id: "s-alt",
                kind: "snapshot",
                action: "Alt Shading",
                timestamp: 1_700_000_020_000,
              },
            ],
            tipAction: "Alt Shading",
            stepCount: 1,
          },
        ],
      },
      {
        id: "s-2",
        kind: "snapshot",
        action: "Add Layer",
        timestamp: 1_700_000_030_000,
      },
    ];

    const snapshots: HistorySnapshot[] = [
      {
        id: "snap-1",
        name: "Clean Lineart",
        createdAt: 1_700_000_015_000,
        width: 32,
        height: 32,
        layerCount: 1,
        frameCount: 1,
        sourceAction: "Pencil Stroke",
        sourceStepIndex: 1,
        state: INITIAL_STATE,
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(HistoryPanel, {
        history,
        historyIndex: 1,
        lastSavedHistoryIndex: 0,
        snapshots,
        comparingSnapshotId: "snap-1",
        historyBytes: 4096,
        onJumpToHistory: noop,
      })
    );

    assert.match(html, /role="toolbar"/);
    assert.match(html, /aria-label="History controls"/);
    assert.match(html, /aria-label="Undo Pencil Stroke"/);
    assert.match(html, /aria-label="Redo Add Layer"/);
    assert.match(html, /aria-label="Take quick history snapshot"/);
    assert.match(html, /aria-label="Filter history steps"/);
    assert.match(html, /aria-label="History settings"/);
    assert.match(html, /aria-label="History timeline scrubber"/);
    assert.match(html, /aria-label="History steps"/);
    assert.match(html, /aria-label="Alternate futures at step 2 \(1\)"/);
    assert.match(html, /aria-label="Jump to last saved history step"/);
    assert.match(html, /Comparing: Clean Lineart/);
    assert.match(html, /aria-label="Exit snapshot comparison"/);
    assert.match(html, /role="tablist"/);
  });
});
