import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { Frame, FrameTag } from "../types";
import {
  buildPlaybackSequence,
  buildTimelineLayout,
  clampFrameDuration,
  computeCelRangeSelection,
  computeFrameBlockReorder,
  findActiveTagForFrame,
  getFrameDurationMs,
  getTotalDurationMs,
  remapTagsOnDelete,
  remapTagsOnDuplicate,
  remapTagsOnInsert,
  remapTagsOnReorder,
  resolveDropGapAtX,
  resolveFrameIndexAtX,
} from "./timelineUtils";

const makeTag = (
  id: string,
  from: number,
  to: number,
  direction: FrameTag["direction"] = "forward"
): FrameTag => ({
  id,
  name: id,
  from,
  to,
  color: "#3b82f6",
  direction,
});

describe("timeline duration helpers", () => {
  test("defaults and clamps frame durations", () => {
    assert.equal(getFrameDurationMs(undefined), 100);
    assert.equal(getFrameDurationMs({ id: "f1", layerData: {} }), 100);
    assert.equal(getFrameDurationMs({ id: "f2", layerData: {}, duration: 5 }), 10);
    assert.equal(clampFrameDuration(999999), 60000);
    assert.equal(clampFrameDuration(124.6), 125);
  });

  test("sums durations across all or selected frames", () => {
    const frames: Frame[] = [
      { id: "f1", layerData: {}, duration: 50 },
      { id: "f2", layerData: {} },
      { id: "f3", layerData: {}, duration: 250 },
    ];
    assert.equal(getTotalDurationMs(frames), 400);
    assert.equal(getTotalDurationMs(frames, [0, 2]), 300);
  });
});

describe("tag remapping on frame mutations", () => {
  test("remapTagsOnInsert shifts tags after insertion and expands tags enclosing insertion", () => {
    const tags = [makeTag("idle", 0, 2), makeTag("walk", 3, 5)];
    const insertedBeforeWalk = remapTagsOnInsert(tags, 3, 1);
    assert.deepEqual(
      insertedBeforeWalk.map((t) => [t.id, t.from, t.to]),
      [
        ["idle", 0, 2],
        ["walk", 4, 6],
      ]
    );

    const insertedInsideIdle = remapTagsOnInsert(tags, 2, 2);
    assert.deepEqual(
      insertedInsideIdle.map((t) => [t.id, t.from, t.to]),
      [
        ["idle", 0, 4],
        ["walk", 5, 7],
      ]
    );
  });

  test("remapTagsOnDuplicate expands tag when duplicating frames inside it, including its last frame", () => {
    const tags = [makeTag("idle", 0, 2), makeTag("walk", 3, 5)];
    const dupLastIdle = remapTagsOnDuplicate(tags, [2], 3);
    assert.deepEqual(
      dupLastIdle.map((t) => [t.id, t.from, t.to]),
      [
        ["idle", 0, 3],
        ["walk", 4, 6],
      ]
    );

    const dupBlock = remapTagsOnDuplicate(tags, [3, 4], 5);
    assert.deepEqual(
      dupBlock.map((t) => [t.id, t.from, t.to]),
      [
        ["idle", 0, 2],
        ["walk", 3, 7],
      ]
    );
  });

  test("remapTagsOnDelete shrinks partially deleted tags, shifts later tags, and drops emptied tags", () => {
    const tags = [
      makeTag("intro", 0, 1),
      makeTag("mid", 2, 4),
      makeTag("outro", 5, 6),
    ];
    const after = remapTagsOnDelete(tags, [0, 1, 3], 7);
    assert.deepEqual(
      after.map((t) => [t.id, t.from, t.to]),
      [
        ["mid", 0, 1],
        ["outro", 2, 3],
      ]
    );
  });

  test("computeFrameBlockReorder and remapTagsOnReorder keep tag bounds accurate across reorder cases", () => {
    const tags = [makeTag("walk", 2, 4)];

    const moveBeforeToAfter = computeFrameBlockReorder(6, [0], 6);
    assert.ok(moveBeforeToAfter);
    assert.deepEqual(moveBeforeToAfter.order, [1, 2, 3, 4, 5, 0]);
    const shifted = remapTagsOnReorder(tags, moveBeforeToAfter.oldToNew, [0]);
    assert.deepEqual(
      shifted.map((t) => [t.from, t.to]),
      [[1, 3]]
    );

    const moveWholeTag = computeFrameBlockReorder(6, [2, 3, 4], 0);
    assert.ok(moveWholeTag);
    assert.deepEqual(moveWholeTag.order, [2, 3, 4, 0, 1, 5]);
    const movedTag = remapTagsOnReorder(tags, moveWholeTag.oldToNew, [2, 3, 4]);
    assert.deepEqual(
      movedTag.map((t) => [t.from, t.to]),
      [[0, 2]]
    );

    const moveOutOfTag = computeFrameBlockReorder(6, [2], 0);
    assert.ok(moveOutOfTag);
    const shrunk = remapTagsOnReorder(tags, moveOutOfTag.oldToNew, [2]);
    assert.deepEqual(
      shrunk.map((t) => [t.from, t.to]),
      [[3, 4]]
    );
  });
});

describe("playback sequences and active tag resolution", () => {
  test("builds forward, reverse, ping-pong, and ping-pong-reverse sequences without duplicate turnaround frames", () => {
    assert.deepEqual(buildPlaybackSequence(4), [0, 1, 2, 3]);
    assert.deepEqual(
      buildPlaybackSequence(6, makeTag("rev", 1, 4, "reverse")),
      [4, 3, 2, 1]
    );
    assert.deepEqual(
      buildPlaybackSequence(6, makeTag("pp", 1, 4, "ping-pong")),
      [1, 2, 3, 4, 3, 2]
    );
    assert.deepEqual(
      buildPlaybackSequence(6, makeTag("ppr", 1, 4, "ping-pong-reverse")),
      [4, 3, 2, 1, 2, 3]
    );
    assert.deepEqual(
      buildPlaybackSequence(4, makeTag("two", 1, 2, "ping-pong")),
      [1, 2]
    );
  });

  test("findActiveTagForFrame selects narrowest overlapping tag", () => {
    const tags = [makeTag("outer", 0, 5), makeTag("inner", 2, 3)];
    assert.equal(findActiveTagForFrame(tags, 2)?.id, "inner");
    assert.equal(findActiveTagForFrame(tags, 4)?.id, "outer");
    assert.equal(findActiveTagForFrame(tags, 6), null);
  });
});

describe("timeline layout, collapsed tags, scrubbing, and cel range selection", () => {
  test("buildTimelineLayout collapses hidden frames and avoids stacked insert handles", () => {
    const tags = [makeTag("walk", 1, 3)];
    const layout = buildTimelineLayout(5, tags, new Set(["walk"]), 44, 38);

    assert.equal(layout.columns.length, 3);
    assert.deepEqual(
      layout.columns.map((c) => c.type),
      ["frame", "collapsed-tag", "frame"]
    );
    assert.deepEqual(
      layout.insertSlots.map((s) => s.insertIndex),
      [0, 1, 4, 5]
    );
    assert.equal(layout.totalWidth, 44 + 38 + 44);
    assert.equal(resolveFrameIndexAtX(layout.columns, 20, 5), 0);
    assert.equal(resolveFrameIndexAtX(layout.columns, 60, 5), 1);
    assert.equal(resolveFrameIndexAtX(layout.columns, 100, 5), 4);
    assert.equal(resolveDropGapAtX(layout.insertSlots, 80)?.insertIndex, 4);
  });

  test("computeCelRangeSelection computes 2D layer x frame rectangle", () => {
    const layers = ["l3", "l2", "l1", "l0"];
    const rect = computeCelRangeSelection(
      layers,
      { layerId: "l1", frameIndex: 3 },
      { layerId: "l3", frameIndex: 1 }
    );
    assert.deepEqual(rect.layerIds, ["l3", "l2", "l1"]);
    assert.deepEqual(rect.frameIndices, [1, 2, 3]);
  });
});
