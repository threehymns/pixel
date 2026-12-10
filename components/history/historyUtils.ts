import type {
  HistoryBranch,
  HistoryEntry,
  HistorySettings,
  HistorySnapshot,
  ProjectState,
} from "../../types";
import { renderFrameToDownsampledCanvas } from "../../utils";

export const MAX_HISTORY_BYTES = 512 * 1024 * 1024;
export const HISTORY_LIMIT_OPTIONS = [50, 100, 250, 500] as const;
export const MAX_BRANCHES_PER_FORK = 8;
export const HISTORY_SETTINGS_STORAGE_KEY = "pixelforge:history-settings";

export const DEFAULT_HISTORY_SETTINGS: HistorySettings = {
  maxEntries: 250,
  branchingEnabled: true,
};

export type HistoryCategory = "all" | "draw" | "layers" | "frames" | "canvas";

let historyIdCounter = 0;

export function createHistoryId(prefix: string): string {
  historyIdCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${historyIdCounter.toString(36)}`;
}

export function normalizeHistorySettings(
  input?: Partial<HistorySettings> | null
): HistorySettings {
  const maxEntries =
    typeof input?.maxEntries === "number" &&
    Number.isFinite(input.maxEntries) &&
    input.maxEntries >= 20 &&
    input.maxEntries <= 1000
      ? Math.round(input.maxEntries)
      : DEFAULT_HISTORY_SETTINGS.maxEntries;
  const branchingEnabled =
    typeof input?.branchingEnabled === "boolean"
      ? input.branchingEnabled
      : DEFAULT_HISTORY_SETTINGS.branchingEnabled;
  return { maxEntries, branchingEnabled };
}

export function loadHistorySettings(): HistorySettings {
  if (typeof window === "undefined") return DEFAULT_HISTORY_SETTINGS;
  try {
    const raw = window.localStorage.getItem(HISTORY_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_HISTORY_SETTINGS;
    return normalizeHistorySettings(JSON.parse(raw));
  } catch {
    return DEFAULT_HISTORY_SETTINGS;
  }
}

export function saveHistorySettings(settings: HistorySettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      HISTORY_SETTINGS_STORAGE_KEY,
      JSON.stringify(normalizeHistorySettings(settings))
    );
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function archiveFutureAsBranch(
  history: HistoryEntry[],
  forkIndex: number,
  lastSavedHistoryIndex: number
): { history: HistoryEntry[]; lastSavedHistoryIndex: number } {
  if (forkIndex < 0 || forkIndex >= history.length) {
    return { history: history.slice(), lastSavedHistoryIndex };
  }
  const abandoned = history.slice(forkIndex + 1);
  if (abandoned.length === 0) {
    return { history: history.slice(0, forkIndex + 1), lastSavedHistoryIndex };
  }

  const savedOffset =
    lastSavedHistoryIndex > forkIndex
      ? lastSavedHistoryIndex - (forkIndex + 1)
      : null;

  const archivedBranch: HistoryBranch = {
    id: createHistoryId("branch"),
    createdAt: Date.now(),
    entries: abandoned,
    lastSavedOffset: savedOffset,
    tipAction: abandoned[abandoned.length - 1].action,
    stepCount: abandoned.length,
  };

  const forkEntry = history[forkIndex];
  const existingBranches = forkEntry.branches ?? [];
  const nextBranches = [...existingBranches, archivedBranch].slice(
    -MAX_BRANCHES_PER_FORK
  );

  const nextHistory = history.slice(0, forkIndex);
  nextHistory.push({
    ...forkEntry,
    branches: nextBranches,
  });

  return {
    history: nextHistory,
    lastSavedHistoryIndex: savedOffset !== null ? -1 : lastSavedHistoryIndex,
  };
}

export function switchHistoryBranchEntries(
  history: HistoryEntry[],
  forkIndex: number,
  branchId: string,
  lastSavedHistoryIndex: number
): {
  history: HistoryEntry[];
  targetIndex: number;
  lastSavedHistoryIndex: number;
} | null {
  if (forkIndex < 0 || forkIndex >= history.length) return null;
  const forkEntry = history[forkIndex];
  const branches = forkEntry.branches;
  if (!branches || branches.length === 0) return null;

  const targetIdx = branches.findIndex((b) => b.id === branchId);
  if (targetIdx === -1) return null;

  const chosenBranch = branches[targetIdx];
  const remainingBranches = branches.filter((b) => b.id !== branchId);

  const currentTail = history.slice(forkIndex + 1);
  let nextLastSaved = lastSavedHistoryIndex;

  if (currentTail.length > 0) {
    const currentSavedOffset =
      lastSavedHistoryIndex > forkIndex
        ? lastSavedHistoryIndex - (forkIndex + 1)
        : null;
    remainingBranches.push({
      id: createHistoryId("branch"),
      createdAt: Date.now(),
      entries: currentTail,
      lastSavedOffset: currentSavedOffset,
      tipAction: currentTail[currentTail.length - 1].action,
      stepCount: currentTail.length,
    });
    if (currentSavedOffset !== null) {
      nextLastSaved = -1;
    }
  }

  if (
    typeof chosenBranch.lastSavedOffset === "number" &&
    chosenBranch.lastSavedOffset >= 0 &&
    chosenBranch.lastSavedOffset < chosenBranch.entries.length
  ) {
    nextLastSaved = forkIndex + 1 + chosenBranch.lastSavedOffset;
  }

  const nextForkEntry: HistoryEntry = {
    ...forkEntry,
    branches: remainingBranches.length > 0 ? remainingBranches.slice(-MAX_BRANCHES_PER_FORK) : undefined,
  };

  const nextHistory = [
    ...history.slice(0, forkIndex),
    nextForkEntry,
    ...chosenBranch.entries,
  ];

  return {
    history: nextHistory,
    targetIndex: forkIndex + chosenBranch.entries.length,
    lastSavedHistoryIndex: nextLastSaved,
  };
}

export function deleteHistoryBranchEntry(
  history: HistoryEntry[],
  forkIndex: number,
  branchId: string
): HistoryEntry[] {
  if (forkIndex < 0 || forkIndex >= history.length) return history;
  const forkEntry = history[forkIndex];
  if (!forkEntry.branches || forkEntry.branches.length === 0) return history;
  const filtered = forkEntry.branches.filter((b) => b.id !== branchId);
  if (filtered.length === forkEntry.branches.length) return history;
  return history.map((entry, idx) =>
    idx === forkIndex
      ? { ...entry, branches: filtered.length > 0 ? filtered : undefined }
      : entry
  );
}

export function purgeFutureEntries(
  history: HistoryEntry[],
  afterIndex: number,
  lastSavedHistoryIndex: number
): { history: HistoryEntry[]; lastSavedHistoryIndex: number } {
  const clamped = Math.max(0, Math.min(afterIndex, history.length - 1));
  const trimmed = history.slice(0, clamped + 1);
  return {
    history: trimmed,
    lastSavedHistoryIndex:
      lastSavedHistoryIndex > clamped ? -1 : lastSavedHistoryIndex,
  };
}

export function countTotalBranches(history: HistoryEntry[]): number {
  let total = 0;
  for (let i = 0; i < history.length; i++) {
    const branches = history[i].branches;
    if (branches && branches.length > 0) {
      total += branches.length;
    }
  }
  return total;
}

export function findSavedStateInBranches(
  history: HistoryEntry[]
): { forkIndex: number; branchId: string; savedOffset: number } | null {
  for (let i = 0; i < history.length; i++) {
    const branches = history[i].branches;
    if (!branches) continue;
    for (let j = 0; j < branches.length; j++) {
      const b = branches[j];
      if (
        typeof b.lastSavedOffset === "number" &&
        b.lastSavedOffset >= 0 &&
        b.lastSavedOffset < b.entries.length
      ) {
        return { forkIndex: i, branchId: b.id, savedOffset: b.lastSavedOffset };
      }
    }
  }
  return null;
}

export function classifyHistoryEntry(
  entry: HistoryEntry
): Exclude<HistoryCategory, "all"> {
  if (entry.kind === "pixel-patch") return "draw";
  if (
    entry.tool &&
    [
      "pencil",
      "eraser",
      "smudge",
      "line",
      "rect",
      "filled-rect",
      "ellipse",
      "filled-ellipse",
      "bucket",
      "blur",
      "sharpen",
      "color-replace",
    ].includes(entry.tool)
  ) {
    return "draw";
  }

  const lower = entry.action.toLowerCase();
  if (
    lower.includes("layer") ||
    lower.includes("group") ||
    lower.includes("merge") ||
    lower.includes("flatten") ||
    lower.includes("alpha lock") ||
    lower.includes("opacity") ||
    lower.includes("blend") ||
    lower.includes("solo")
  ) {
    return "layers";
  }
  if (
    lower.includes("frame") ||
    lower.includes("cel") ||
    lower.includes("tag") ||
    lower.includes("tween")
  ) {
    return "frames";
  }
  if (
    lower.includes("draw") ||
    lower.includes("paint") ||
    lower.includes("erase") ||
    lower.includes("fill") ||
    lower.includes("stroke") ||
    lower.includes("outline") ||
    lower.includes("pixel") ||
    lower.includes("brush") ||
    lower.includes("line") ||
    lower.includes("rect") ||
    lower.includes("ellipse") ||
    lower.includes("smudge") ||
    lower.includes("blur") ||
    lower.includes("sharpen")
  ) {
    return "draw";
  }
  return "canvas";
}

export function filterHistoryIndices(
  history: HistoryEntry[],
  query: string,
  category: HistoryCategory
): number[] {
  const normalized = query.trim().toLowerCase();
  const result: number[] = [];
  for (let i = 0; i < history.length; i++) {
    const entry = history[i];
    if (category !== "all" && classifyHistoryEntry(entry) !== category) {
      continue;
    }
    if (normalized) {
      const stepToken = `#${i + 1}`;
      const actionMatch = entry.action.toLowerCase().includes(normalized);
      const toolMatch = entry.tool
        ? entry.tool.toLowerCase().includes(normalized)
        : false;
      const stepMatch = stepToken.includes(normalized) || String(i + 1) === normalized;
      if (!actionMatch && !toolMatch && !stepMatch) {
        continue;
      }
    }
    result.push(i);
  }
  return result;
}

export function formatHistoryBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 10) return "now";
  if (diffSec < 60) return `${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const d = new Date(timestamp);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function describeHistoryPatch(entry: HistoryEntry): string | null {
  if (entry.kind === "pixel-patch" && entry.patch) {
    const { frameIndex, layers } = entry.patch;
    const frameLabel = `F${frameIndex + 1}`;
    if (layers.length === 1) {
      const lp = layers[0];
      return `${frameLabel} · ${lp.w}×${lp.h}px`;
    }
    return `${frameLabel} · ${layers.length} layers`;
  }
  return null;
}

export function captureSnapshotThumbnail(
  state: ProjectState,
  maxDim = 96
): string | undefined {
  if (typeof document === "undefined") return undefined;
  try {
    const canvas = renderFrameToDownsampledCanvas(
      state,
      Math.max(0, Math.min(state.activeFrameIndex, state.frames.length - 1)),
      maxDim
    );
    return canvas.toDataURL("image/png");
  } catch {
    return undefined;
  }
}

export function nextDefaultSnapshotName(
  snapshots: HistorySnapshot[],
  sourceAction?: string
): string {
  const baseIndex = snapshots.length + 1;
  if (sourceAction && sourceAction.length <= 22) {
    return `Snapshot ${baseIndex} (${sourceAction})`;
  }
  return `Snapshot ${baseIndex}`;
}
