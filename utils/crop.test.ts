import { describe, test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CanvasGuide } from "../types";
import {
  applyCropDrag,
  buildCropSnapTargets,
  snapCropCoord,
  summarizeCropChange,
} from "./crop";
import { ToolOptionsBar } from "../components/tools/ToolOptionsBar";
import type { CropSessionController } from "../hooks/useCropSession";

const sampleGuides: CanvasGuide[] = [
  { id: "g1", orientation: "vertical", position: 24, color: "#22d3ee" },
  { id: "g2", orientation: "horizontal", position: 12, color: "#22d3ee" },
];

describe("crop snapping and summary helpers", () => {
  test("buildCropSnapTargets includes canvas edges, center axes, content, and guides with priority deduplication", () => {
    const targets = buildCropSnapTargets(
      64,
      32,
      { x: 24, y: 8, w: 16, h: 16 },
      { guides: sampleGuides, includeCenter: true }
    );

    const xByPos = new Map(targets.x.map((t) => [t.pos, t.kind]));
    const yByPos = new Map(targets.y.map((t) => [t.pos, t.kind]));

    assert.equal(xByPos.get(0), "canvas");
    assert.equal(xByPos.get(64), "canvas");
    assert.equal(xByPos.get(32), "center");
    // content overrides guide at identical x=24
    assert.equal(xByPos.get(24), "content");
    assert.equal(xByPos.get(40), "content");

    assert.equal(yByPos.get(0), "canvas");
    assert.equal(yByPos.get(32), "canvas");
    assert.equal(yByPos.get(16), "center");
    assert.equal(yByPos.get(12), "guide");
    assert.equal(yByPos.get(8), "content");
    assert.equal(yByPos.get(24), "content");
  });

  test("snapCropCoord selects the closest target and breaks ties by priority", () => {
    const targets = [
      { pos: 10, kind: "canvas" as const },
      { pos: 14, kind: "guide" as const },
      { pos: 12, kind: "content" as const },
    ];
    assert.deepEqual(snapCropCoord(11.6, targets, 4).snapped, { pos: 12, kind: "content" });
    // equidistant between canvas (10) and content (12) prefers content
    assert.deepEqual(snapCropCoord(11, targets, 4).snapped, { pos: 12, kind: "content" });
  });

  test("applyCropDrag snaps moving and resizing edges to user guides", () => {
    const targets = buildCropSnapTargets(64, 64, null, {
      guides: sampleGuides,
      includeCenter: true,
    });

    const moved = applyCropDrag(
      { x: 10, y: 10, w: 16, h: 16 },
      {
        handle: "move",
        dx: 13,
        dy: 3,
        aspectRatio: null,
        symmetric: false,
        constrainAxis: false,
        snapTargets: targets,
        snapThreshold: 2,
      }
    );
    assert.deepEqual(moved.rect, { x: 24, y: 12, w: 16, h: 16 });
    assert.ok(moved.guides.some((g) => g.axis === "x" && g.pos === 24 && g.kind === "guide"));
    assert.ok(moved.guides.some((g) => g.axis === "y" && g.pos === 12 && g.kind === "guide"));

    const resized = applyCropDrag(
      { x: 0, y: 0, w: 20, h: 20 },
      {
        handle: "e",
        dx: 5,
        dy: 0,
        aspectRatio: null,
        symmetric: false,
        constrainAxis: false,
        snapTargets: targets,
        snapThreshold: 2,
      }
    );
    assert.equal(resized.rect.w, 24);
    assert.ok(resized.guides.some((g) => g.axis === "x" && g.pos === 24 && g.kind === "guide"));
  });

  test("summarizeCropChange reports unchanged, crop, expand, and mixed modes", () => {
    assert.deepEqual(summarizeCropChange({ x: 0, y: 0, w: 64, h: 32 }, 64, 32), {
      mode: "unchanged",
      deltaW: 0,
      deltaH: 0,
      expandsCanvas: false,
      cropsCanvas: false,
      actionLabel: "Done",
      deltaLabel: null,
    });

    assert.deepEqual(summarizeCropChange({ x: 8, y: 4, w: 48, h: 24 }, 64, 32), {
      mode: "crop",
      deltaW: -16,
      deltaH: -8,
      expandsCanvas: false,
      cropsCanvas: true,
      actionLabel: "Crop",
      deltaLabel: "−16×−8",
    });

    assert.deepEqual(summarizeCropChange({ x: -8, y: 0, w: 80, h: 40 }, 64, 32), {
      mode: "expand",
      deltaW: 16,
      deltaH: 8,
      expandsCanvas: true,
      cropsCanvas: false,
      actionLabel: "Expand",
      deltaLabel: "+16×+8",
    });

    assert.deepEqual(summarizeCropChange({ x: -4, y: 4, w: 64, h: 32 }, 64, 32), {
      mode: "mixed",
      deltaW: 0,
      deltaH: 0,
      expandsCanvas: true,
      cropsCanvas: true,
      actionLabel: "Apply",
      deltaLabel: "Shift",
    });
  });
});

describe("ToolOptionsBar crop mode SSR", () => {
  test("renders crop toolbar groups, dynamic delta badge, expand action label, and linked Snap checkbox", () => {
    const cropRect = { x: -8, y: 0, w: 80, h: 32 };
    const cropSummary = summarizeCropChange(cropRect, 64, 32);
    const cropSession: CropSessionController = {
      isActive: true,
      cropRect,
      aspectPreset: "free",
      guideMode: "thirds",
      snapEnabled: true,
      contentBounds: { x: 4, y: 4, w: 32, h: 24 },
      hasSelection: true,
      isDirty: true,
      cropSummary,
      setCropRect: () => {},
      updateField: () => {},
      setAspectPreset: () => {},
      swapDimensions: () => {},
      setGuideMode: () => {},
      setSnapEnabled: () => {},
      fitToContent: () => {},
      fitToSelection: () => {},
      resetToFullCanvas: () => {},
      nudgeCrop: () => {},
      applyCrop: () => {},
      cancelCrop: () => {},
    };

    const html = renderToStaticMarkup(
      React.createElement(ToolOptionsBar, {
        tool: "crop",
        colorMode: "rgba",
        brushSize: 1,
        brushShape: "square",
        opacity: 100,
        blurStrength: 50,
        dodgeBurnStrength: 50,
        shadeMode: "lighten",
        shadeLockPalette: false,
        shadeSteps: 6,
        shadeRampColors: [],
        selectionMode: "replace",
        fillContiguous: true,
        wandTolerance: 0,
        wandSampleAllLayers: false,
        inkType: "simple",
        symmetryX: false,
        symmetryY: false,
        tiled: false,
        pixelPerfect: false,
        canUndo: false,
        canRedo: false,
        hasSelection: true,
        cropSession,
        onUpdateState: () => {},
        onSelectColor: () => {},
        onUndo: () => {},
        onRedo: () => {},
        onInvertSelection: () => {},
        onDeselect: () => {},
        onSelectAll: () => {},
        onOpenRotateModal: () => {},
        onFlipHorizontal: () => {},
        onFlipVertical: () => {},
      })
    );

    assert.match(html, /aria-label="Crop dimensions"/);
    assert.match(html, /aria-label="Crop options"/);
    assert.match(html, /aria-label="Crop actions"/);
    assert.match(html, /\+16×0/);
    assert.match(html, />Expand</);
    assert.match(html, /for="/);
    assert.match(html, /aria-label="Swap Crop Width and Height"/);
  });
});
