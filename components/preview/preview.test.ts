import { describe, test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { checkServer, partAttrs, partState } from "@ui-sdk/core/testing";
import { Preview } from "../Preview";
import { navigatorViewport } from "./navigator-viewport";
import {
  computeNavigatorViewportBox,
  computePreviewScale,
  formatScaleLabel,
  mainZoomToSlider,
  normalizedPointToSpriteCoords,
  resolvePreviewSequence,
  sliderToMainZoom,
  stepScaleMode,
} from "./previewUtils";
import {
  getCanvasViewport,
  publishCanvasViewport,
  requestCanvasCenterOn,
  requestCanvasFit,
  requestCanvasZoom,
  subscribeCanvasViewportCommand,
  type CanvasViewportCommand,
} from "../../hooks/useViewportStore";
import type { Frame, FrameTag, Layer } from "../../types";

(globalThis as { __UI_SDK_STRICT__?: boolean }).__UI_SDK_STRICT__ = true;

describe("previewUtils", () => {
  test("computePreviewScale guarantees crisp integer scaling in auto-int mode without mixels", () => {
    const small = computePreviewScale(32, 32, 220, 150, "auto-int", false);
    assert.equal(small.isInteger, true);
    assert.equal(small.scale, 4);
    assert.equal(small.drawWidth, 128);
    assert.equal(small.drawHeight, 128);
    assert.equal(small.exceedsContainer, false);

    const tiled = computePreviewScale(32, 32, 220, 150, "auto-int", true);
    assert.equal(tiled.isInteger, true);
    assert.equal(tiled.scale, 1);
    assert.equal(tiled.drawWidth, 96);
    assert.equal(tiled.drawHeight, 96);

    const large = computePreviewScale(512, 256, 200, 150, "auto-int", false);
    assert.equal(large.isInteger, false);
    assert.ok(large.drawWidth <= 200);
    assert.ok(large.drawHeight <= 150);

    const fixed = computePreviewScale(64, 64, 150, 150, "4x", false);
    assert.equal(fixed.scale, 4);
    assert.equal(fixed.drawWidth, 256);
    assert.equal(fixed.exceedsContainer, true);
  });

  test("resolvePreviewSequence supports active tag following, explicit tag lock, all frames, and direction overrides", () => {
    const tags: FrameTag[] = [
      { id: "idle", name: "Idle", from: 0, to: 2, color: "#60a5fa", direction: "forward" },
      { id: "run", name: "Run", from: 3, to: 5, color: "#f97316", direction: "ping-pong" },
    ];

    const followIdle = resolvePreviewSequence(6, tags, 1, "follow", "tag");
    assert.deepEqual(followIdle.sequence, [0, 1, 2]);
    assert.equal(followIdle.activeTag?.id, "idle");

    const lockedRun = resolvePreviewSequence(6, tags, 0, "run", "tag");
    assert.deepEqual(lockedRun.sequence, [3, 4, 5, 4]);
    assert.equal(lockedRun.activeTag?.id, "run");

    const allReverse = resolvePreviewSequence(4, tags, 0, "all", "reverse");
    assert.deepEqual(allReverse.sequence, [3, 2, 1, 0]);
    assert.equal(allReverse.activeTag, null);
  });

  test("computeNavigatorViewportBox and normalizedPointToSpriteCoords stay aligned under normal and mirrored flipX views", () => {
    const zoomedIn = computeNavigatorViewportBox(
      {
        projectId: "p1",
        pan: { x: -200, y: -100 },
        zoom: 10,
        containerWidth: 400,
        containerHeight: 200,
        spriteWidth: 100,
        spriteHeight: 100,
      },
      100,
      100,
      false
    );
    assert.ok(zoomedIn);
    assert.equal(zoomedIn.isClipped, true);
    assert.equal(zoomedIn.leftPct, 20);
    assert.equal(zoomedIn.topPct, 10);
    assert.equal(zoomedIn.widthPct, 40);
    assert.equal(zoomedIn.heightPct, 20);
    assert.equal(zoomedIn.centerX, 0.4);
    assert.equal(zoomedIn.centerY, 0.2);

    const flipped = computeNavigatorViewportBox(
      {
        projectId: "p1",
        pan: { x: -200, y: -100 },
        zoom: 10,
        containerWidth: 400,
        containerHeight: 200,
        spriteWidth: 100,
        spriteHeight: 100,
      },
      100,
      100,
      true
    );
    assert.ok(flipped);
    assert.equal(flipped.leftPct, 40);
    assert.equal(flipped.widthPct, 40);

    const spritePointFromFlippedClick = normalizedPointToSpriteCoords(0.6, 0.2, 100, 100, true);
    assert.ok(Math.abs(spritePointFromFlippedClick.x - 40) < 1e-6);
    assert.ok(Math.abs(spritePointFromFlippedClick.y - 20) < 1e-6);

    const fullFit = computeNavigatorViewportBox(
      {
        projectId: "p1",
        pan: { x: 100, y: 100 },
        zoom: 2,
        containerWidth: 500,
        containerHeight: 500,
        spriteWidth: 100,
        spriteHeight: 100,
      },
      100,
      100,
      false
    );
    assert.ok(fullFit);
    assert.equal(fullFit.isClipped, false);
  });

  test("logarithmic main zoom slider and scale mode helpers behave monotonically", () => {
    const s1 = mainZoomToSlider(1);
    const s4 = mainZoomToSlider(4);
    const s16 = mainZoomToSlider(16);
    assert.ok(s1 < s4 && s4 < s16);
    assert.equal(sliderToMainZoom(s4), 4);
    assert.equal(stepScaleMode("auto-int", 1), "2x");
    assert.equal(stepScaleMode("2x", 1), "3x");
    assert.equal(stepScaleMode("8x", 1), "8x");
    assert.equal(formatScaleLabel("auto-int", 4), "Auto 4×");
    assert.equal(formatScaleLabel("2x", 2), "2X");
  });
});

describe("navigatorViewport @ui-sdk/core primitive", () => {
  test("passes checkServer SSR contract with application role and navigator attrs", () => {
    const html = checkServer(
      navigatorViewport,
      { defaultValue: { x: 0.5, y: 0.5 }, boxVisible: true },
      `<root><surface aria-label="Canvas navigator viewport"><box /></surface></root>`
    );
    assert.ok(html.includes('role="application"'));
    assert.ok(html.includes('aria-roledescription="canvas navigator"'));
    assert.ok(html.includes('tabindex="0"'));
    assert.ok(html.includes("data-box-visible"));
    assert.ok(html.includes("data-visible"));
  });

  test("supports panTo, panBy, center, clamping, zoom callbacks, and disabled gating", () => {
    const changes: Array<{ x: number; y: number; reason: string }> = [];
    const commits: Array<{ x: number; y: number; reason: string }> = [];
    let zoomSteps = 0;
    let resets = 0;

    const inst = navigatorViewport({
      id: "nav-test",
      defaultValue: { x: 0.5, y: 0.5 },
      boxVisible: true,
      onValueChange: (val, details) => {
        changes.push({ x: val.x, y: val.y, reason: details.reason });
      },
      onValueCommit: (val, details) => {
        commits.push({ x: val.x, y: val.y, reason: details.reason });
      },
      onZoomIn: () => {
        zoomSteps += 1;
      },
      onZoomOut: () => {
        zoomSteps -= 1;
      },
      onResetZoom: () => {
        resets += 1;
      },
    });

    try {
      assert.equal(inst.api.panTo(0.25, 0.75), true);
      assert.deepEqual(inst.get().value, { x: 0.25, y: 0.75 });
      assert.equal(changes.at(-1)?.reason, "imperative");
      assert.equal(commits.at(-1)?.reason, "imperative");

      assert.equal(inst.api.panBy(5, -5), true);
      assert.deepEqual(inst.get().value, { x: 1, y: 0 });

      assert.equal(inst.api.center(), true);
      assert.deepEqual(inst.get().value, { x: 0.5, y: 0.5 });
      assert.equal(changes.at(-1)?.reason, "reset");

      inst.api.zoomIn();
      inst.api.zoomIn();
      inst.api.zoomOut();
      inst.api.resetZoom();
      assert.equal(zoomSteps, 1);
      assert.equal(resets, 1);

      const surfacePart = inst.part("surface", {});
      assert.equal(partAttrs(surfacePart).role, "application");
      assert.equal(partAttrs(surfacePart).tabindex, "0");
      assert.equal(partState(surfacePart).boxVisible, true);
    } finally {
      inst.destroy();
    }

    let calledWhileDisabled = false;
    const disabledInst = navigatorViewport({
      id: "nav-disabled",
      disabled: true,
      onValueChange: () => {
        calledWhileDisabled = true;
      },
      onZoomIn: () => {
        calledWhileDisabled = true;
      },
    });

    try {
      assert.equal(disabledInst.api.panTo(0.2, 0.2), false);
      disabledInst.api.zoomIn();
      assert.equal(calledWhileDisabled, false);
      const attrs = partAttrs(disabledInst.part("surface", {}));
      assert.equal(attrs["aria-disabled"], "true");
      assert.equal(attrs.tabindex, "-1");
    } finally {
      disabledInst.destroy();
    }
  });

  test("handles keyboard navigation for arrows, Shift large step, Home reset, and +/- zoom", () => {
    let zoomDelta = 0;
    const inst = navigatorViewport({
      id: "nav-keys",
      defaultValue: { x: 0.5, y: 0.5 },
      step: 0.1,
      largeStep: 0.25,
      onZoomIn: () => {
        zoomDelta += 1;
      },
      onZoomOut: () => {
        zoomDelta -= 1;
      },
    });

    const fakeEl = {} as HTMLElement;
    const makeKeyEvent = (key: string, shiftKey = false) =>
      ({
        key,
        shiftKey,
        altKey: false,
        preventDefault: () => {},
      }) as unknown as KeyboardEvent;

    try {
      inst.api.handleKeyDown(makeKeyEvent("ArrowRight"), fakeEl);
      assert.ok(Math.abs(inst.get().value.x - 0.6) < 1e-6);

      inst.api.handleKeyDown(makeKeyEvent("ArrowDown", true), fakeEl);
      assert.ok(Math.abs(inst.get().value.y - 0.75) < 1e-6);

      inst.api.handleKeyDown(makeKeyEvent("Home"), fakeEl);
      assert.deepEqual(inst.get().value, { x: 0.5, y: 0.5 });

      inst.api.handleKeyDown(makeKeyEvent("+"), fakeEl);
      inst.api.handleKeyDown(makeKeyEvent("-"), fakeEl);
      inst.api.handleKeyDown(makeKeyEvent("="), fakeEl);
      assert.equal(zoomDelta, 1);
    } finally {
      inst.destroy();
    }
  });
});

describe("useViewportStore", () => {
  test("publishes viewport snapshots and dispatches imperative canvas commands", () => {
    const received: CanvasViewportCommand[] = [];
    const unsub = subscribeCanvasViewportCommand((cmd) => received.push(cmd));
    try {
      publishCanvasViewport({
        projectId: "proj-1",
        pan: { x: -40, y: -20 },
        zoom: 8,
        containerWidth: 640,
        containerHeight: 480,
        spriteWidth: 64,
        spriteHeight: 64,
      });
      assert.equal(getCanvasViewport()?.zoom, 8);

      requestCanvasCenterOn("proj-1", 32, 16, { commit: true });
      requestCanvasZoom("proj-1", 16, { commit: true });
      requestCanvasFit("proj-1");

      assert.equal(received.length, 3);
      assert.deepEqual(received[0], {
        type: "center-on",
        projectId: "proj-1",
        spriteX: 32,
        spriteY: 16,
        commit: true,
      });
      assert.deepEqual(received[1], {
        type: "set-zoom",
        projectId: "proj-1",
        zoom: 16,
        commit: true,
      });
      assert.deepEqual(received[2], { type: "fit", projectId: "proj-1" });
    } finally {
      unsub();
      publishCanvasViewport(null);
    }
  });
});

describe("Preview SSR integration", () => {
  const layers: Layer[] = [
    { id: "l1", name: "Base", visible: true, locked: false, opacity: 100, blendMode: "normal" },
  ];
  const makeFrame = (id: string, duration = 120): Frame => ({
    id,
    duration,
    layerData: { l1: new Uint32Array(16 * 16) },
  });

  test("renders named @ui-sdk controls for proofing, tag filtering, animation transport, scrubber, and Navigator zoom", () => {
    const html = renderToStaticMarkup(
      React.createElement(Preview, {
        projectId: "proj-ssr",
        frames: [makeFrame("f1", 100), makeFrame("f2", 150), makeFrame("f3", 100)],
        layers,
        tags: [{ id: "walk", name: "Walk", from: 0, to: 2, color: "#60a5fa", direction: "forward" }],
        palette: ["#000000", "#ffffff"],
        colorMode: "rgba",
        spriteWidth: 16,
        spriteHeight: 16,
        activeFrameIndex: 0,
        zoom: 8,
        onZoom: () => {},
        onZoomFit: () => {},
        onSelectFrame: () => {},
        onClose: () => {},
      })
    );

    assert.ok(html.includes('aria-label="Canvas navigator viewport"'));
    assert.ok(html.includes('role="application"'));
    assert.ok(html.includes('aria-label="Preview proofing controls"'));
    assert.ok(html.includes('aria-label="Mirror preview horizontally"'));
    assert.ok(html.includes('aria-label="Grayscale value check"'));
    assert.ok(html.includes('aria-label="Seamless 3x3 tiled preview"'));
    assert.ok(html.includes('aria-label="Preview and navigator settings"'));
    assert.ok(html.includes('aria-label="Preview animation tag range"'));
    assert.ok(html.includes('aria-label="Preview playback controls"'));
    assert.ok(html.includes('aria-label="Previous preview frame"'));
    assert.ok(html.includes('aria-label="Play animation preview"'));
    assert.ok(html.includes('aria-label="Next preview frame"'));
    assert.ok(html.includes('aria-label="Preview frame scrubber"'));
    assert.ok(html.includes('aria-label="Use per-frame timeline durations"'));
    assert.ok(html.includes('aria-label="Preview playback speed"'));
    assert.ok(html.includes('aria-label="Zoom out main canvas"'));
    assert.ok(html.includes('aria-label="Main canvas zoom"'));
    assert.ok(html.includes('aria-label="Zoom in main canvas"'));
    assert.ok(html.includes('aria-label="Main canvas zoom presets"'));
    assert.ok(html.includes("800%"));
    assert.ok(html.includes('aria-label="Close Preview"'));
  });

  test("omits animation transport clutter for single-frame documents while keeping Navigator zoom bar", () => {
    const html = renderToStaticMarkup(
      React.createElement(Preview, {
        projectId: "proj-single",
        frames: [makeFrame("f1", 100)],
        layers,
        palette: ["#000000", "#ffffff"],
        spriteWidth: 32,
        spriteHeight: 32,
        activeFrameIndex: 0,
        zoom: 4,
        onZoom: () => {},
      })
    );

    assert.ok(!html.includes('aria-label="Preview frame scrubber"'));
    assert.ok(html.includes('aria-label="Main canvas zoom"'));
    assert.ok(html.includes("400%"));
  });
});
