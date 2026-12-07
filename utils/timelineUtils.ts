import { Frame, FrameTag } from "../types";

export const DEFAULT_FRAME_DURATION_MS = 100;
export const MIN_FRAME_DURATION_MS = 10;
export const MAX_FRAME_DURATION_MS = 60000;

export const PLAYBACK_SPEED_OPTIONS = [
  { value: "0.25", label: "0.25x" },
  { value: "0.5", label: "0.5x" },
  { value: "1", label: "1x" },
  { value: "1.5", label: "1.5x" },
  { value: "2", label: "2x" },
  { value: "4", label: "4x" },
] as const;

export const DURATION_PRESETS_MS = [33, 50, 83, 100, 125, 167, 250, 500] as const;

export function clampFrameDuration(ms: number): number {
  if (!Number.isFinite(ms)) return DEFAULT_FRAME_DURATION_MS;
  return Math.max(MIN_FRAME_DURATION_MS, Math.min(MAX_FRAME_DURATION_MS, Math.round(ms)));
}

export function getFrameDurationMs(frame: Frame | undefined): number {
  if (!frame || frame.duration === undefined) return DEFAULT_FRAME_DURATION_MS;
  return clampFrameDuration(frame.duration);
}

export function getTotalDurationMs(frames: Frame[], indices?: number[]): number {
  if (!indices) {
    return frames.reduce((sum, f) => sum + getFrameDurationMs(f), 0);
  }
  let total = 0;
  for (const idx of indices) {
    if (idx >= 0 && idx < frames.length) {
      total += getFrameDurationMs(frames[idx]);
    }
  }
  return total;
}

export function formatDurationCompact(ms: number): string {
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(2)}s`;
  }
  return `${Math.round(ms)}ms`;
}

export function remapTagsOnInsert(
  tags: FrameTag[] | undefined,
  insertAt: number,
  count = 1
): FrameTag[] {
  if (!tags || tags.length === 0 || count <= 0) return tags ? [...tags] : [];
  return tags.map((tag) => {
    if (insertAt <= tag.from) {
      return { ...tag, from: tag.from + count, to: tag.to + count };
    }
    if (insertAt > tag.from && insertAt <= tag.to) {
      return { ...tag, to: tag.to + count };
    }
    return tag;
  });
}

export function remapTagsOnDuplicate(
  tags: FrameTag[] | undefined,
  sourceIndices: number[],
  insertAt: number
): FrameTag[] {
  if (!tags || tags.length === 0 || sourceIndices.length === 0) {
    return tags ? [...tags] : [];
  }
  const count = sourceIndices.length;
  return tags.map((tag) => {
    const allSourcesInside = sourceIndices.every((idx) => idx >= tag.from && idx <= tag.to);
    if (allSourcesInside && insertAt >= tag.from && insertAt <= tag.to + 1) {
      return { ...tag, to: tag.to + count };
    }
    if (insertAt <= tag.from) {
      return { ...tag, from: tag.from + count, to: tag.to + count };
    }
    if (insertAt > tag.from && insertAt <= tag.to) {
      return { ...tag, to: tag.to + count };
    }
    return tag;
  });
}

export function remapTagsOnDelete(
  tags: FrameTag[] | undefined,
  deletedIndices: number[],
  frameCountBefore: number
): FrameTag[] {
  if (!tags || tags.length === 0) return [];
  const deletedSet = new Set(deletedIndices);
  const oldToNew = new Map<number, number>();
  let nextIdx = 0;
  for (let i = 0; i < frameCountBefore; i++) {
    if (!deletedSet.has(i)) {
      oldToNew.set(i, nextIdx);
      nextIdx++;
    }
  }

  const nextTags: FrameTag[] = [];
  for (const tag of tags) {
    let firstNew = -1;
    let lastNew = -1;
    for (let oldIdx = tag.from; oldIdx <= tag.to; oldIdx++) {
      const mapped = oldToNew.get(oldIdx);
      if (mapped !== undefined) {
        if (firstNew === -1) firstNew = mapped;
        lastNew = mapped;
      }
    }
    if (firstNew !== -1 && lastNew !== -1) {
      nextTags.push({ ...tag, from: firstNew, to: lastNew });
    }
  }
  return nextTags;
}

export interface FrameReorderResult {
  order: number[];
  oldToNew: number[];
  movedNewIndices: number[];
}

export function computeFrameBlockReorder(
  frameCount: number,
  indicesToMove: number[],
  targetGapIndex: number
): FrameReorderResult | null {
  if (frameCount <= 1) return null;
  const uniqueMoved = Array.from(
    new Set(indicesToMove.filter((i) => i >= 0 && i < frameCount))
  ).sort((a, b) => a - b);
  if (uniqueMoved.length === 0 || uniqueMoved.length >= frameCount) return null;

  const clampedGap = Math.max(0, Math.min(frameCount, targetGapIndex));
  const movedSet = new Set(uniqueMoved);
  const remaining: number[] = [];
  let insertPos = 0;
  for (let i = 0; i < frameCount; i++) {
    if (!movedSet.has(i)) {
      if (i < clampedGap) insertPos++;
      remaining.push(i);
    }
  }

  const order = [
    ...remaining.slice(0, insertPos),
    ...uniqueMoved,
    ...remaining.slice(insertPos),
  ];

  let changed = false;
  for (let i = 0; i < frameCount; i++) {
    if (order[i] !== i) {
      changed = true;
      break;
    }
  }
  if (!changed) return null;

  const oldToNew = new Array<number>(frameCount);
  for (let newIdx = 0; newIdx < frameCount; newIdx++) {
    oldToNew[order[newIdx]] = newIdx;
  }
  const movedNewIndices = uniqueMoved.map((oldIdx) => oldToNew[oldIdx]).sort((a, b) => a - b);
  return { order, oldToNew, movedNewIndices };
}

export function remapTagsOnReorder(
  tags: FrameTag[] | undefined,
  oldToNew: number[],
  movedIndices: number[]
): FrameTag[] {
  if (!tags || tags.length === 0) return [];
  const movedSet = new Set(movedIndices);
  const frameCount = oldToNew.length;

  return tags
    .map((tag) => {
      const from = Math.max(0, Math.min(frameCount - 1, tag.from));
      const to = Math.max(from, Math.min(frameCount - 1, tag.to));
      const allNew: number[] = [];
      const unmovedNew: number[] = [];

      for (let i = from; i <= to; i++) {
        const mapped = oldToNew[i];
        allNew.push(mapped);
        if (!movedSet.has(i)) {
          unmovedNew.push(mapped);
        }
      }

      const minAll = Math.min(...allNew);
      const maxAll = Math.max(...allNew);
      const isContiguous = maxAll - minAll + 1 === allNew.length;

      if (isContiguous || unmovedNew.length === 0) {
        return { ...tag, from: minAll, to: maxAll };
      }
      return {
        ...tag,
        from: Math.min(...unmovedNew),
        to: Math.max(...unmovedNew),
      };
    })
    .filter((tag) => tag.from <= tag.to);
}

export function findActiveTagForFrame(
  tags: FrameTag[] | undefined,
  frameIndex: number
): FrameTag | null {
  if (!tags || tags.length === 0) return null;
  let best: FrameTag | null = null;
  for (const tag of tags) {
    if (frameIndex >= tag.from && frameIndex <= tag.to) {
      if (!best || tag.to - tag.from < best.to - best.from) {
        best = tag;
      }
    }
  }
  return best;
}

export function buildPlaybackSequence(
  frameCount: number,
  activeTag?: FrameTag | null
): number[] {
  if (frameCount <= 0) return [];
  const from = activeTag
    ? Math.max(0, Math.min(frameCount - 1, activeTag.from))
    : 0;
  const to = activeTag
    ? Math.max(from, Math.min(frameCount - 1, activeTag.to))
    : frameCount - 1;

  const forward: number[] = [];
  for (let i = from; i <= to; i++) {
    forward.push(i);
  }
  if (forward.length <= 1) return forward;

  const direction = activeTag?.direction ?? "forward";
  switch (direction) {
    case "reverse":
      return [...forward].reverse();
    case "ping-pong":
      if (forward.length === 2) return forward;
      return [...forward, ...forward.slice(1, -1).reverse()];
    case "ping-pong-reverse": {
      const rev = [...forward].reverse();
      if (rev.length === 2) return rev;
      return [...rev, ...rev.slice(1, -1).reverse()];
    }
    case "forward":
    default:
      return forward;
  }
}

export type TimelineColumn =
  | { type: "frame"; frameIndex: number; x: number; width: number }
  | { type: "collapsed-tag"; tag: FrameTag; x: number; width: number };

export interface TimelineInsertSlot {
  insertIndex: number;
  x: number;
}

export interface TimelineLayoutMetrics {
  columns: TimelineColumn[];
  frameXMap: Record<number, { x: number; width: number }>;
  insertSlots: TimelineInsertSlot[];
  totalWidth: number;
}

export function buildTimelineLayout(
  frameCount: number,
  tags: FrameTag[],
  collapsedTagIds: Set<string>,
  frameWidth: number,
  collapsedWidth: number
): TimelineLayoutMetrics {
  const columns: TimelineColumn[] = [];
  const frameXMap: Record<number, { x: number; width: number }> = {};
  const insertSlots: TimelineInsertSlot[] = [];

  let cursorX = 0;
  let i = 0;
  while (i < frameCount) {
    const collapsedTag = tags.find(
      (t) => collapsedTagIds.has(t.id) && i >= t.from && i <= t.to
    );
    if (collapsedTag) {
      const startFrame = Math.max(0, collapsedTag.from);
      const endFrame = Math.min(frameCount - 1, collapsedTag.to);
      insertSlots.push({ insertIndex: startFrame, x: cursorX });
      columns.push({
        type: "collapsed-tag",
        tag: collapsedTag,
        x: cursorX,
        width: collapsedWidth,
      });
      for (let f = startFrame; f <= endFrame; f++) {
        frameXMap[f] = { x: cursorX, width: collapsedWidth };
      }
      cursorX += collapsedWidth;
      i = endFrame + 1;
    } else {
      insertSlots.push({ insertIndex: i, x: cursorX });
      columns.push({
        type: "frame",
        frameIndex: i,
        x: cursorX,
        width: frameWidth,
      });
      frameXMap[i] = { x: cursorX, width: frameWidth };
      cursorX += frameWidth;
      i++;
    }
  }

  insertSlots.push({ insertIndex: frameCount, x: cursorX });

  return {
    columns,
    frameXMap,
    insertSlots,
    totalWidth: cursorX,
  };
}

export function resolveFrameIndexAtX(
  columns: TimelineColumn[],
  x: number,
  frameCount: number
): number {
  if (frameCount <= 0 || columns.length === 0) return 0;
  if (x <= 0) {
    const first = columns[0];
    return first.type === "frame" ? first.frameIndex : first.tag.from;
  }
  for (const col of columns) {
    if (x >= col.x && x < col.x + col.width) {
      return col.type === "frame" ? col.frameIndex : col.tag.from;
    }
  }
  const last = columns[columns.length - 1];
  return last.type === "frame" ? last.frameIndex : Math.min(frameCount - 1, last.tag.to);
}

export function resolveDropGapAtX(
  insertSlots: TimelineInsertSlot[],
  x: number
): { insertIndex: number; x: number } | null {
  if (insertSlots.length === 0) return null;
  let nearest = insertSlots[0];
  let bestDist = Math.abs(x - nearest.x);
  for (let i = 1; i < insertSlots.length; i++) {
    const dist = Math.abs(x - insertSlots[i].x);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = insertSlots[i];
    }
  }
  return nearest;
}

export function computeCelRangeSelection(
  visibleLayerIds: string[],
  anchor: { layerId: string; frameIndex: number },
  target: { layerId: string; frameIndex: number }
): { layerIds: string[]; frameIndices: number[] } {
  const anchorRow = visibleLayerIds.indexOf(anchor.layerId);
  const targetRow = visibleLayerIds.indexOf(target.layerId);
  let layerIds: string[];
  if (anchorRow === -1 || targetRow === -1) {
    layerIds = [target.layerId];
  } else {
    const minRow = Math.min(anchorRow, targetRow);
    const maxRow = Math.max(anchorRow, targetRow);
    layerIds = visibleLayerIds.slice(minRow, maxRow + 1);
  }

  const minFrame = Math.min(anchor.frameIndex, target.frameIndex);
  const maxFrame = Math.max(anchor.frameIndex, target.frameIndex);
  const frameIndices: number[] = [];
  for (let f = minFrame; f <= maxFrame; f++) {
    frameIndices.push(f);
  }
  return { layerIds, frameIndices };
}

export function celKey(layerId: string, frameIndex: number): string {
  return `${layerId}::${frameIndex}`;
}
