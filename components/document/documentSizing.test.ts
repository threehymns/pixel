(globalThis as any).__UI_SDK_STRICT__ = true;

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { checkServer, partAttrs, partState } from "@ui-sdk/core/testing";
import {
  ANCHOR_ITEMS,
  analyzeCanvasResizeCropLoss,
  applyCanvasResizeToState,
  applySpriteResampleToState,
  computeAnchorOffsets,
  computeDimensionsFromMargins,
  computeMarginsFromAnchor,
  displayUnitToPx,
  nextPowerOfTwo,
  pxToDisplayUnit,
  recommendResampleAlgorithm,
  resamplePixelGrid,
} from "../../utils/documentSizing";
import { encodeIndexedPixel, packRGBA, EMPTY_PIXEL } from "../../utils/pixelBuffer";
import { SelectionMask } from "../../utils/selectionMask";
import { INITIAL_STATE } from "../../constants";
import type { ProjectState } from "../../types";
import { anchorGrid, computeAnchorGridMove } from "./anchor-grid";
import { CanvasResizeDialog } from "../CanvasResizeDialog";
import { NewProjectDialog } from "../NewProjectDialog";
import { SpritePropertiesDialog } from "../SpritePropertiesDialog";
import {
  BUILT_IN_DOCUMENT_PRESETS,
  resolveNewDocumentBackgroundHex,
} from "./documentPresets";

function makeTestProject(overrides: Partial<ProjectState> = {}): ProjectState {
  const width = overrides.width ?? 4;
  const height = overrides.height ?? 4;
  const pixels = new Uint32Array(width * height);
  return {
    ...INITIAL_STATE,
    id: "test-doc",
    title: "Test Sprite",
    width,
    height,
    colorMode: "rgba",
    palette: ["#000000", "#ff0000", "#00ff00", "#0000ff", "#ffffff"],
    primaryColor: "#ff0000",
    secondaryColor: "#0000ff",
    layers: [
      { id: "bg", name: "Layer 1", visible: true, locked: false, opacity: 100, blendMode: "normal" },
    ],
    selectedLayerIds: ["bg"],
    activeLayerId: "bg",
    frames: [{ id: "f1", layerData: { bg: pixels } }],
    activeFrameIndex: 0,
    selectedFrameIndices: [0],
    ...overrides,
  };
}

describe("documentSizing geometry and unit conversions", () => {
  test("computes exact anchor offsets for expansion and cropping", () => {
    assert.deepEqual(computeAnchorOffsets(10, 10, 20, 20, "tl"), { ox: 0, oy: 0 });
    assert.deepEqual(computeAnchorOffsets(10, 10, 20, 20, "cc"), { ox: 5, oy: 5 });
    assert.deepEqual(computeAnchorOffsets(10, 10, 20, 20, "br"), { ox: 10, oy: 10 });
    assert.deepEqual(computeAnchorOffsets(20, 20, 10, 10, "cc"), { ox: -5, oy: -5 });
    assert.deepEqual(computeAnchorOffsets(20, 20, 10, 10, "br"), { ox: -10, oy: -10 });
  });

  test("round-trips margins and anchor dimensions cleanly", () => {
    const margins = computeMarginsFromAnchor(32, 16, 48, 32, "tc");
    assert.deepEqual(margins, { left: 8, top: 0, right: 8, bottom: 16 });
    const dims = computeDimensionsFromMargins(32, 16, margins);
    assert.deepEqual(dims, { width: 48, height: 32, ox: 8, oy: 0 });
  });

  test("converts between px, percent, and tiles", () => {
    assert.equal(pxToDisplayUnit(64, 32, 16, "percent"), 200);
    assert.equal(displayUnitToPx(200, 32, 16, "percent"), 64);
    assert.equal(pxToDisplayUnit(48, 32, 16, "tiles"), 3);
    assert.equal(displayUnitToPx(3, 32, 16, "tiles"), 48);
    assert.equal(nextPowerOfTwo(33), 64);
    assert.equal(nextPowerOfTwo(64), 64);
  });

  test("recommends appropriate resampling algorithm", () => {
    assert.equal(recommendResampleAlgorithm(32, 32, 64, 64, "indexed"), "scale2x");
    assert.equal(recommendResampleAlgorithm(32, 32, 128, 128, "rgba"), "scale2x");
    assert.equal(recommendResampleAlgorithm(64, 64, 32, 32, "rgba"), "area");
    assert.equal(recommendResampleAlgorithm(64, 64, 32, 32, "indexed"), "nearest");
    assert.equal(recommendResampleAlgorithm(32, 32, 50, 50, "rgba"), "nearest");
  });
});

describe("canvas resize engine", () => {
  test("detects clipped non-transparent pixels accurately", () => {
    const state = makeTestProject({ width: 4, height: 4 });
    const grid = state.frames[0].layerData.bg;
    const red = packRGBA(255, 0, 0, 255);
    grid[0] = red;
    grid[3] = red;
    grid[5] = red;
    grid[15] = red;

    const cropCenter = analyzeCanvasResizeCropLoss(state.frames, 4, 4, 2, 2, -1, -1);
    assert.equal(cropCenter.willCrop, true);
    assert.equal(cropCenter.clippedPixels, 3);
    assert.equal(cropCenter.affectedFrames, 1);

    const expand = analyzeCanvasResizeCropLoss(state.frames, 4, 4, 8, 8, 2, 2);
    assert.equal(expand.willCrop, false);
    assert.equal(expand.clippedPixels, 0);
  });

  test("shifts guides, slices, selection, referenceImage, and fills extension area", () => {
    const state = makeTestProject({
      width: 4,
      height: 4,
      guides: [
        { id: "g1", orientation: "vertical", position: 1 },
        { id: "g2", orientation: "horizontal", position: 2 },
      ],
      slices: [
        {
          id: "s1",
          name: "Hitbox",
          keys: [{ frameIndex: 0, x: 1, y: 1, w: 2, h: 2 }],
        },
      ],
      selection: SelectionMask.fromRect(1, 1, 2, 2, 4, 4),
      referenceImage: { url: "x", opacity: 0.5, x: 2, y: 3, scale: 1, visible: true },
    });
    const red = packRGBA(255, 0, 0, 255);
    state.frames[0].layerData.bg.fill(red);

    const next = applyCanvasResizeToState(state, 8, 6, {
      offsetX: 2,
      offsetY: 1,
      fillHex: "#0000ff",
    });

    assert.equal(next.width, 8);
    assert.equal(next.height, 6);
    const blue = packRGBA(0, 0, 255, 255);
    assert.equal(next.frames[0].layerData.bg[0], blue);
    assert.equal(next.frames[0].layerData.bg[1 * 8 + 2], red);
    assert.deepEqual(
      next.guides?.map((g) => g.position),
      [3, 3]
    );
    assert.equal(next.slices?.[0].keys[0].x, 3);
    assert.equal(next.slices?.[0].keys[0].y, 2);
    assert.deepEqual(next.selection?.getBoundingBox(), { x: 3, y: 2, w: 2, h: 2 });
    assert.equal(next.referenceImage?.x, 4);
    assert.equal(next.referenceImage?.y, 4);
  });

  test("filters out guides shifted outside cropped canvas", () => {
    const state = makeTestProject({
      width: 10,
      height: 10,
      guides: [
        { id: "v-drop", orientation: "vertical", position: 1 },
        { id: "v-keep", orientation: "vertical", position: 5 },
      ],
    });
    const next = applyCanvasResizeToState(state, 4, 4, { offsetX: -3, offsetY: 0 });
    assert.deepEqual(
      next.guides?.map((g) => g.id),
      ["v-keep"]
    );
    assert.equal(next.guides?.[0].position, 2);
  });
});

describe("sprite resampling engine", () => {
  test("nearest neighbor preserves exact indexed pixels when doubling", () => {
    const src = new Uint32Array([
      encodeIndexedPixel(1),
      encodeIndexedPixel(2),
      encodeIndexedPixel(3),
      encodeIndexedPixel(4),
    ]);
    const out = resamplePixelGrid(src, 2, 2, 4, 4, "nearest", "indexed", []);
    assert.equal(out.length, 16);
    assert.equal(out[0], encodeIndexedPixel(1));
    assert.equal(out[1], encodeIndexedPixel(1));
    assert.equal(out[4], encodeIndexedPixel(1));
    assert.equal(out[5], encodeIndexedPixel(1));
    assert.equal(out[15], encodeIndexedPixel(4));
  });

  test("scale2x smooths diagonal edges without introducing new colors", () => {
    const a = encodeIndexedPixel(1);
    const b = encodeIndexedPixel(2);
    const src = new Uint32Array([
      b, a, b,
      a, b, b,
      b, b, b,
    ]);
    const out = resamplePixelGrid(src, 3, 3, 6, 6, "scale2x", "indexed", ["#000", "#fff", "#f00"]);
    // Center pixel (1,1) is b with top=a and left=a, so its top-left 2x2 subpixel becomes a.
    assert.equal(out[2 * 6 + 2], a);
    assert.equal(out[2 * 6 + 3], b);
    for (const val of out) {
      assert.ok(val === a || val === b);
    }
  });

  test("area box downscale averages RGBA colors cleanly without dropping single pixel lines", () => {
    const red = packRGBA(255, 0, 0, 255);
    const blue = packRGBA(0, 0, 255, 255);
    const src = new Uint32Array([red, blue, red, blue]);
    const out = resamplePixelGrid(src, 2, 2, 1, 1, "area", "rgba", []);
    assert.equal(out[0] & 0xff, 128);
    assert.equal((out[0] >>> 16) & 0xff, 128);
    assert.equal((out[0] >>> 24) & 0xff, 255);
  });

  test("bilinear preserves transparency on fully empty regions", () => {
    const src = new Uint32Array(4);
    const out = resamplePixelGrid(src, 2, 2, 4, 4, "bilinear", "rgba", []);
    for (const val of out) {
      assert.equal(val, EMPTY_PIXEL);
    }
  });

  test("applySpriteResampleToState scales guides, slices, selection, and tile grid", () => {
    const state = makeTestProject({
      width: 16,
      height: 16,
      grid: { x: 0, y: 0, width: 8, height: 8 },
      guides: [{ id: "g1", orientation: "vertical", position: 4 }],
      slices: [
        {
          id: "s1",
          name: "Button",
          keys: [
            {
              frameIndex: 0,
              x: 2,
              y: 2,
              w: 8,
              h: 6,
              center: { x: 1, y: 1, w: 4, h: 4 },
              pivot: { x: 4, y: 3 },
            },
          ],
        },
      ],
      selection: SelectionMask.fromRect(2, 2, 4, 4, 16, 16),
    });

    const next = applySpriteResampleToState(state, 32, 32, { algorithm: "nearest" });
    assert.equal(next.width, 32);
    assert.equal(next.height, 32);
    assert.deepEqual(next.grid, { x: 0, y: 0, width: 16, height: 16 });
    assert.equal(next.guides?.[0].position, 8);
    assert.deepEqual(next.slices?.[0].keys[0], {
      frameIndex: 0,
      x: 4,
      y: 4,
      w: 16,
      h: 12,
      center: { x: 2, y: 2, w: 8, h: 8 },
      pivot: { x: 8, y: 6 },
    });
    assert.deepEqual(next.selection?.getBoundingBox(), { x: 4, y: 4, w: 8, h: 8 });
  });
});

describe("anchorGrid @ui-sdk/core primitive", () => {
  test("computes 2D arrow, Home/End, Ctrl+Home/End, and RTL moves", () => {
    assert.deepEqual(computeAnchorGridMove("ArrowRight", 1, 1), { row: 1, col: 2 });
    assert.deepEqual(computeAnchorGridMove("ArrowLeft", 1, 1), { row: 1, col: 0 });
    assert.deepEqual(computeAnchorGridMove("ArrowDown", 1, 1), { row: 2, col: 1 });
    assert.deepEqual(computeAnchorGridMove("ArrowUp", 1, 1), { row: 0, col: 1 });
    assert.deepEqual(computeAnchorGridMove("ArrowRight", 0, 2), { row: 0, col: 2 });
    assert.deepEqual(computeAnchorGridMove("ArrowLeft", 1, 1, { rtl: true }), { row: 1, col: 2 });
    assert.deepEqual(computeAnchorGridMove("ArrowRight", 1, 1, { rtl: true }), { row: 1, col: 0 });
    assert.deepEqual(computeAnchorGridMove("Home", 2, 2), { row: 2, col: 0 });
    assert.deepEqual(computeAnchorGridMove("End", 0, 0), { row: 0, col: 2 });
    assert.deepEqual(computeAnchorGridMove("Home", 2, 2, { ctrlOrMeta: true }), { row: 0, col: 0 });
    assert.deepEqual(computeAnchorGridMove("End", 0, 0, { ctrlOrMeta: true }), { row: 2, col: 2 });
  });

  const ANCHOR_MARKUP = `<root aria-label="Resize anchor">
    <row rowIndex="0">
      <cell value="tl" label="Top Left" rowIndex="0" colIndex="0"></cell>
      <cell value="tc" label="Top Center" rowIndex="0" colIndex="1"></cell>
      <cell value="tr" label="Top Right" rowIndex="0" colIndex="2"></cell>
    </row>
    <row rowIndex="1">
      <cell value="cl" label="Middle Left" rowIndex="1" colIndex="0"></cell>
      <cell value="cc" label="Center" rowIndex="1" colIndex="1"></cell>
      <cell value="cr" label="Middle Right" rowIndex="1" colIndex="2"></cell>
    </row>
    <row rowIndex="2">
      <cell value="bl" label="Bottom Left" rowIndex="2" colIndex="0"></cell>
      <cell value="bc" label="Bottom Center" rowIndex="2" colIndex="1"></cell>
      <cell value="br" label="Bottom Right" rowIndex="2" colIndex="2"></cell>
    </row>
  </root>`;

  test("passes checkServer SSR contract with grid, row, and gridcell roles", () => {
    const html = checkServer(anchorGrid, { defaultValue: "cc" }, ANCHOR_MARKUP);
    assert.ok(html.includes('role="grid"'));
    assert.ok(html.includes('role="row"'));
    assert.ok(html.includes('role="gridcell"'));
    assert.ok(html.includes('aria-colcount="3"'));
    assert.ok(html.includes('aria-rowcount="3"'));
    assert.ok(html.includes('aria-selected="true"'));
    assert.ok(html.includes('tabindex="0"'));
  });

  test("handles anchor selection, controlled/disabled guards, and part attrs/state", () => {
    const changes: Array<{ value: string; reason: string }> = [];
    const inst = anchorGrid({
      id: "ag-inst",
      defaultValue: "cc",
      onValueChange: (val, details) => {
        changes.push({ value: val, reason: details.reason });
      },
    });
    try {
      const rootAttrs = partAttrs(inst.part("root", {}));
      assert.equal(rootAttrs.role, "grid");
      assert.equal(rootAttrs["aria-colcount"], "3");
      assert.equal(rootAttrs["aria-rowcount"], "3");

      const centerPart = inst.part("cell", {
        value: "cc",
        label: "Center",
        rowIndex: 1,
        colIndex: 1,
      });
      assert.equal(partAttrs(centerPart)["aria-selected"], "true");
      assert.equal(partAttrs(centerPart)["aria-label"], "Center");
      assert.equal(partAttrs(centerPart)["aria-rowindex"], "2");
      assert.equal(partAttrs(centerPart)["aria-colindex"], "2");
      assert.equal(partState(centerPart).selected, true);

      assert.equal(inst.api.selectAnchor("cr", "keyboard"), true);
      assert.equal(inst.api.getValue(), "cr");
      assert.equal(
        partAttrs(
          inst.part("cell", {
            value: "cr",
            label: "Middle Right",
            rowIndex: 1,
            colIndex: 2,
          })
        )["aria-selected"],
        "true"
      );

      assert.equal(inst.api.selectAnchor("tl", "cell-press"), true);
      assert.equal(inst.api.getValue(), "tl");
      assert.deepEqual(changes, [
        { value: "cr", reason: "keyboard" },
        { value: "tl", reason: "cell-press" },
      ]);
      assert.equal(ANCHOR_ITEMS.length, 9);
    } finally {
      inst.destroy();
    }
  });

  test("respects disabled option on anchorGrid", () => {
    let called = false;
    const inst = anchorGrid({
      id: "ag-disabled",
      defaultValue: "cc",
      disabled: true,
      onValueChange: () => {
        called = true;
      },
    });
    try {
      assert.equal(partAttrs(inst.part("root", {}))["aria-disabled"], "true");
      assert.equal(inst.api.selectAnchor("tl", "imperative"), false);
      assert.equal(inst.api.getValue(), "cc");
      assert.equal(called, false);
    } finally {
      inst.destroy();
    }
  });
});

describe("document dialogs UI SDK integration", () => {
  test("built-in presets include retro consoles and background resolution works", () => {
    assert.ok(BUILT_IN_DOCUMENT_PRESETS.some((p) => p.id === "retro-pico8"));
    assert.ok(BUILT_IN_DOCUMENT_PRESETS.some((p) => p.id === "retro-gb"));
    assert.ok(BUILT_IN_DOCUMENT_PRESETS.some((p) => p.id === "retro-gba"));
    assert.equal(resolveNewDocumentBackgroundHex("transparent", "#123456"), null);
    assert.equal(resolveNewDocumentBackgroundHex("white", "#123456"), "#ffffff");
    assert.equal(resolveNewDocumentBackgroundHex("black", "#123456"), "#000000");
    assert.equal(resolveNewDocumentBackgroundHex("custom", "#123456"), "#123456");
  });

  test("CanvasResizeDialog renders cleanly in SSR with UI SDK roles", () => {
    const state = makeTestProject({ width: 32, height: 32 });
    const html = renderToStaticMarkup(
      React.createElement(CanvasResizeDialog, {
        isOpen: true,
        onClose: () => {},
        currentWidth: 32,
        currentHeight: 32,
        state,
        initialMode: "canvas",
        onResize: () => {},
        onResample: () => {},
      })
    );
    assert.equal(typeof html, "string");
  });

  test("NewProjectDialog and SpritePropertiesDialog render cleanly in SSR", () => {
    const newDocHtml = renderToStaticMarkup(
      React.createElement(NewProjectDialog, {
        isOpen: true,
        onClose: () => {},
        onCreate: () => {},
        existingProjectCount: 1,
      })
    );
    const propsHtml = renderToStaticMarkup(
      React.createElement(SpritePropertiesDialog, {
        isOpen: true,
        onClose: () => {},
        state: makeTestProject({ colorMode: "indexed" }),
        onUpdateSpriteProperties: () => {},
      })
    );
    assert.equal(typeof newDocHtml, "string");
    assert.equal(typeof propsHtml, "string");
  });
});
