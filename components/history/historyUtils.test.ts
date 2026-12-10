import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { HistoryEntry } from "../../types";
import {
  archiveFutureAsBranch,
  classifyHistoryEntry,
  countTotalBranches,
  deleteHistoryBranchEntry,
  describeHistoryPatch,
  filterHistoryIndices,
  findSavedStateInBranches,
  formatHistoryBytes,
  normalizeHistorySettings,
  purgeFutureEntries,
  switchHistoryBranchEntries,
} from "./historyUtils";

function makeEntry(
  action: string,
  opts: Partial<HistoryEntry> = {}
): HistoryEntry {
  return {
    id: opts.id ?? `step-${action.toLowerCase().replace(/\s+/g, "-")}`,
    kind: opts.kind ?? "snapshot",
    action,
    tool: opts.tool,
    timestamp: opts.timestamp ?? 1_700_000_000_000,
    patch: opts.patch,
    branches: opts.branches,
  };
}

describe("non-linear branching history utilities", () => {
  test("archives abandoned future steps as a branch and preserves saved offset", () => {
    const history: HistoryEntry[] = [
      makeEntry("New Project"),
      makeEntry("Pencil Stroke", { tool: "pencil" }),
      makeEntry("Fill Area", { tool: "bucket" }),
      makeEntry("Outline"),
    ];

    // User undid back to step 1 ("Pencil Stroke"), while step 3 ("Outline") was last saved
    const archived = archiveFutureAsBranch(history, 1, 3);
    assert.equal(archived.history.length, 2);
    assert.equal(archived.lastSavedHistoryIndex, -1);

    const fork = archived.history[1];
    assert.equal(fork.branches?.length, 1);
    assert.equal(fork.branches?.[0].stepCount, 2);
    assert.equal(fork.branches?.[0].tipAction, "Outline");
    assert.equal(fork.branches?.[0].lastSavedOffset, 1);
    assert.equal(countTotalBranches(archived.history), 1);

    const savedBranch = findSavedStateInBranches(archived.history);
    assert.ok(savedBranch);
    assert.equal(savedBranch.forkIndex, 1);
    assert.equal(savedBranch.savedOffset, 1);
  });

  test("switches branches losslessly, archives current future, and restores saved index", () => {
    const base: HistoryEntry[] = [
      makeEntry("New Project"),
      makeEntry("Base Sketch", { tool: "pencil" }),
      makeEntry("Warm Shading"),
      makeEntry("Warm Highlights"),
    ];

    const archived = archiveFutureAsBranch(base, 1, 3);
    const branchId = archived.history[1].branches![0].id;

    const divergedHistory: HistoryEntry[] = [
      ...archived.history,
      makeEntry("Cool Shading"),
    ];

    const switched = switchHistoryBranchEntries(
      divergedHistory,
      1,
      branchId,
      archived.lastSavedHistoryIndex
    );

    assert.ok(switched);
    assert.equal(switched.history.length, 4);
    assert.equal(switched.history[2].action, "Warm Shading");
    assert.equal(switched.history[3].action, "Warm Highlights");
    assert.equal(switched.targetIndex, 3);
    assert.equal(switched.lastSavedHistoryIndex, 3);

    // Previous active future ("Cool Shading") was archived onto the fork
    const remainingBranches = switched.history[1].branches ?? [];
    assert.equal(remainingBranches.length, 1);
    assert.equal(remainingBranches[0].tipAction, "Cool Shading");
    assert.equal(remainingBranches[0].stepCount, 1);

    // Deleting the archived branch cleans up the fork
    const cleaned = deleteHistoryBranchEntry(
      switched.history,
      1,
      remainingBranches[0].id
    );
    assert.equal(cleaned[1].branches, undefined);
    assert.equal(countTotalBranches(cleaned), 0);
  });

  test("purges future entries and clears saved marker if saved state was in future", () => {
    const history = [
      makeEntry("New Project"),
      makeEntry("Draw"),
      makeEntry("Add Layer"),
      makeEntry("Merge Down"),
    ];

    const purged = purgeFutureEntries(history, 1, 3);
    assert.equal(purged.history.length, 2);
    assert.equal(purged.lastSavedHistoryIndex, -1);

    const purgedKeepingSaved = purgeFutureEntries(history, 2, 1);
    assert.equal(purgedKeepingSaved.history.length, 3);
    assert.equal(purgedKeepingSaved.lastSavedHistoryIndex, 1);
  });
});

describe("history classification, filtering, and formatting", () => {
  test("classifies entries into draw, layers, frames, and canvas categories", () => {
    assert.equal(classifyHistoryEntry(makeEntry("Stroke", { tool: "pencil" })), "draw");
    assert.equal(classifyHistoryEntry(makeEntry("Add Layer")), "layers");
    assert.equal(classifyHistoryEntry(makeEntry("Duplicate Frame")), "frames");
    assert.equal(classifyHistoryEntry(makeEntry("Resize Canvas")), "canvas");
  });

  test("filters by search query, step number, and category", () => {
    const history = [
      makeEntry("New Project"),
      makeEntry("Pencil Stroke", { tool: "pencil" }),
      makeEntry("Add Layer"),
      makeEntry("Insert Frame"),
    ];

    assert.deepEqual(filterHistoryIndices(history, "", "all"), [0, 1, 2, 3]);
    assert.deepEqual(filterHistoryIndices(history, "", "layers"), [2]);
    assert.deepEqual(filterHistoryIndices(history, "frame", "all"), [3]);
    assert.deepEqual(filterHistoryIndices(history, "#2", "all"), [1]);
  });

  test("formats byte sizes, patch summaries, and normalizes settings", () => {
    assert.equal(formatHistoryBytes(0), "0 B");
    assert.equal(formatHistoryBytes(512), "512 B");
    assert.equal(formatHistoryBytes(2048), "2.0 KB");
    assert.equal(formatHistoryBytes(12 * 1024 * 1024), "12.0 MB");

    const patchEntry = makeEntry("Pencil", {
      kind: "pixel-patch",
      patch: {
        frameIndex: 2,
        layers: [
          {
            layerId: "layer-1",
            x: 0,
            y: 0,
            w: 16,
            h: 24,
            before: new Uint32Array(1),
            after: new Uint32Array(1),
          },
        ],
      },
    });
    assert.equal(describeHistoryPatch(patchEntry), "F3 · 16×24px");

    assert.deepEqual(normalizeHistorySettings({ maxEntries: 9999, branchingEnabled: false }), {
      maxEntries: 250,
      branchingEnabled: false,
    });
    assert.deepEqual(normalizeHistorySettings({ maxEntries: 500, branchingEnabled: true }), {
      maxEntries: 500,
      branchingEnabled: true,
    });
  });
});
