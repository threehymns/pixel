import { describe, test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { checkServer, partAttrs, partState } from "@ui-sdk/core/testing";
import { canvasGuides } from "./canvas-guides";
import { CanvasGuides, CanvasGuideItem } from "./canvas-guides-react";
import { CanvasRulers } from "./CanvasRulers";
import { GuideLayoutDialog } from "./GuideLayoutDialog";
import { ViewOverlaysPopover } from "./ViewOverlaysPopover";
import { ZoomPopover } from "./ZoomPopover";
import { Toolbar } from "../ui/toolbar";
import { StatusBar } from "../StatusBar";
import { MIN_ZOOM } from "../../constants";
import {
  DEFAULT_VIEWPORT_SETTINGS,
  getViewportOverlaySettings,
  resetViewportOverlaySettings,
  subscribeViewportOverlaySettings,
  updateViewportOverlaySettings,
} from "./viewportSettings";
import {
  GUIDE_LAYOUT_PRESETS,
  RULER_THICKNESS,
  computeFitRectViewport,
  computeRulerStep,
  dedupeGuides,
  formatPackedPixelSample,
  generateGuideLayout,
  getBackdropStyleCss,
  getNextZoomStop,
  hitTestGuide,
  snapGuidePosition,
  snapZoomValue,
} from "./viewportUtils";
import {
  requestCanvasFitRect,
  requestCanvasZoom,
  subscribeCanvasViewportCommand,
  type CanvasViewportCommand,
} from "../../hooks/useViewportStore";
import {
  getCursorPixelSample,
  setCursorPixelSample,
  subscribeCursorPixelSample,
} from "../../hooks/useCursorStore";
import type { CanvasGuide } from "../../types";

(globalThis as { __UI_SDK_STRICT__?: boolean }).__UI_SDK_STRICT__ = true;

describe("viewportUtils", () => {
  test("getNextZoomStop steps cleanly across discrete and integer-snapped zoom stops", () => {
    assert.equal(getNextZoomStop(1, "in", false), 1.5);
    assert.equal(getNextZoomStop(1, "in", true), 2);
    assert.equal(getNextZoomStop(2, "out", false), 1.5);
    assert.equal(getNextZoomStop(2, "out", true), 1);
    assert.equal(getNextZoomStop(64, "in", false), 64);
    assert.equal(getNextZoomStop(0.25, "out", false), MIN_ZOOM);
    assert.equal(getNextZoomStop(MIN_ZOOM, "out", false), MIN_ZOOM);
  });

  test("snapZoomValue rounds integer zoom >= 1x and snaps sub-1x stops", () => {
    assert.equal(snapZoomValue(3.4, false), 3.4);
    assert.equal(snapZoomValue(3.4, true), 3);
    assert.equal(snapZoomValue(3.6, true), 4);
    assert.equal(snapZoomValue(0.46, true), 0.5);
    assert.equal(snapZoomValue(0.2, true), 0.25);
  });

  test("computeFitRectViewport accounts for ruler insets, padding, and integer zoom snap", () => {
    const fitted = computeFitRectViewport(
      { x: 0, y: 0, w: 32, h: 32 },
      400,
      400,
      { insetLeft: RULER_THICKNESS, insetTop: RULER_THICKNESS, padding: 48, integerSnap: true }
    );
    assert.equal(fitted.zoom, 10);
    const expectedCenterX = RULER_THICKNESS + (400 - RULER_THICKNESS) / 2;
    const expectedCenterY = RULER_THICKNESS + (400 - RULER_THICKNESS) / 2;
    assert.equal(fitted.pan.x, expectedCenterX - 16 * fitted.zoom);
    assert.equal(fitted.pan.y, expectedCenterY - 16 * fitted.zoom);

    const subSelection = computeFitRectViewport(
      { x: 16, y: 8, w: 16, h: 16 },
      400,
      400,
      { insetLeft: 0, insetTop: 0, padding: 80, integerSnap: true }
    );
    assert.equal(subSelection.zoom, 20);
    assert.equal(subSelection.pan.x, 200 - 24 * 20);
    assert.equal(subSelection.pan.y, 200 - 16 * 20);
  });

  test("computeRulerStep adapts tick spacing to zoom level", () => {
    const zoomedOut = computeRulerStep(0.5);
    assert.ok(zoomedOut.majorStep * 0.5 >= 56);

    const zoomedIn = computeRulerStep(16);
    assert.equal(zoomedIn.majorStep, 4);
    assert.equal(zoomedIn.subdivisions, 4);
    assert.equal(zoomedIn.minorStep, 1);

    const extreme = computeRulerStep(64);
    assert.equal(extreme.majorStep, 1);
    assert.equal(extreme.subdivisions, 1);
  });

  test("snapGuidePosition rounds freely without Shift and snaps to center, quarters, edges, and tile grid with Shift", () => {
    const free = snapGuidePosition(31.4, "vertical", 64, 64, { shiftHeld: false });
    assert.deepEqual(free, { position: 31, snappedTo: null });

    const center = snapGuidePosition(31.2, "vertical", 64, 64, { shiftHeld: true, zoom: 4 });
    assert.deepEqual(center, { position: 32, snappedTo: "Center" });

    const quarter = snapGuidePosition(15.3, "horizontal", 64, 64, { shiftHeld: true, zoom: 4 });
    assert.deepEqual(quarter, { position: 16, snappedTo: "25%" });

    const tile = snapGuidePosition(23.5, "vertical", 64, 64, {
      shiftHeld: true,
      zoom: 8,
      grid: { x: 0, y: 0, width: 12, height: 12 },
    });
    assert.deepEqual(tile, { position: 24, snappedTo: "Grid 24" });
  });

  test("hitTestGuide selects the nearest guide within hit slop", () => {
    const guides: CanvasGuide[] = [
      { id: "v1", orientation: "vertical", position: 16 },
      { id: "h1", orientation: "horizontal", position: 24 },
    ];
    const hitV = hitTestGuide(100 + 16 * 4 + 3, 50, guides, { x: 100, y: 20 }, 4, 6);
    assert.equal(hitV?.id, "v1");

    const hitH = hitTestGuide(20, 20 + 24 * 4 - 2, guides, { x: 100, y: 20 }, 4, 6);
    assert.equal(hitH?.id, "h1");

    const miss = hitTestGuide(10, 10, guides, { x: 100, y: 20 }, 4, 6);
    assert.equal(miss, null);
  });

  test("generateGuideLayout builds margins, columns, rows, gutters, and presets without duplicates", () => {
    const thirdsPreset = GUIDE_LAYOUT_PRESETS.find((p) => p.id === "rule-of-thirds")!;
    const thirds = generateGuideLayout(thirdsPreset.build(96, 96), 96, 96, "test");
    assert.deepEqual(
      thirds.filter((g) => g.orientation === "vertical").map((g) => g.position),
      [32, 64]
    );
    assert.deepEqual(
      thirds.filter((g) => g.orientation === "horizontal").map((g) => g.position),
      [32, 64]
    );

    const guttered = generateGuideLayout(
      {
        columns: 2,
        rows: 1,
        columnGutter: 4,
        rowGutter: 0,
        marginTop: 2,
        marginRight: 2,
        marginBottom: 2,
        marginLeft: 2,
      },
      64,
      32,
      "g"
    );
    assert.deepEqual(
      guttered.filter((g) => g.orientation === "vertical").map((g) => g.position),
      [2, 30, 34, 62]
    );
    assert.deepEqual(
      guttered.filter((g) => g.orientation === "horizontal").map((g) => g.position),
      [2, 30]
    );

    const deduped = dedupeGuides([
      { id: "a", orientation: "vertical", position: 16.2 },
      { id: "b", orientation: "vertical", position: 16.4 },
      { id: "c", orientation: "horizontal", position: 16 },
    ]);
    assert.equal(deduped.length, 2);
  });

  test("getBackdropStyleCss emits checkerboard gradients and solid backgrounds", () => {
    const checker = getBackdropStyleCss("medium", 16);
    assert.ok(checker.backgroundImage.includes("conic-gradient"));
    assert.equal(checker.backgroundSize, "32px 32px");

    const solid = getBackdropStyleCss("white", 8);
    assert.equal(solid.backgroundImage, "none");
    assert.equal(solid.backgroundColor, "#ffffff");
  });

  test("formatPackedPixelSample decodes transparent, RGBA, semi-transparent, and indexed pixels", () => {
    const palette = ["#000000", "#ff3366", "#22d3ee"];

    const transparent = formatPackedPixelSample(0, "rgba", palette);
    assert.equal(transparent.isTransparent, true);
    assert.equal(transparent.hex, null);

    // Packed ABGR: A=0x80 (128), B=0xee, G=0xd3, R=0x22
    const semiPacked = ((0x80 << 24) | (0xee << 16) | (0xd3 << 8) | 0x22) >>> 0;
    const semi = formatPackedPixelSample(semiPacked, "rgba", palette);
    assert.equal(semi.isTransparent, false);
    assert.equal(semi.hex, "#22D3EE");
    assert.equal(semi.alphaPercent, 50);
    assert.equal(semi.paletteIndex, null);

    const indexedAbgr = formatPackedPixelSample(semiPacked, "indexed", palette);
    assert.equal(indexedAbgr.paletteIndex, 2);

    const indexedSlot = formatPackedPixelSample(2, "indexed", palette);
    assert.equal(indexedSlot.hex, "#FF3366");
    assert.equal(indexedSlot.paletteIndex, 1);
    assert.equal(indexedSlot.alphaPercent, 100);
  });
});

describe("viewportSettings & viewport/cursor stores", () => {
  test("updates, notifies, ignores no-op patches, and resets cleanly", () => {
    resetViewportOverlaySettings();
    let notifications = 0;
    const unsub = subscribeViewportOverlaySettings(() => {
      notifications += 1;
    });
    try {
      assert.deepEqual(getViewportOverlaySettings(), DEFAULT_VIEWPORT_SETTINGS);
      updateViewportOverlaySettings({ showRulers: false, backdrop: "light", checkerSize: 32 });
      assert.equal(notifications, 1);
      assert.equal(getViewportOverlaySettings().showRulers, false);
      assert.equal(getViewportOverlaySettings().backdrop, "light");
      assert.equal(getViewportOverlaySettings().checkerSize, 32);

      updateViewportOverlaySettings({ showRulers: false });
      assert.equal(notifications, 1);

      resetViewportOverlaySettings();
      assert.equal(notifications, 2);
      assert.equal(getViewportOverlaySettings().showRulers, true);
    } finally {
      unsub();
      resetViewportOverlaySettings();
    }
  });

  test("dispatches fit-rect and viewport-centered zoom commands and publishes pixel samples", () => {
    const commands: CanvasViewportCommand[] = [];
    const unsubCmd = subscribeCanvasViewportCommand((cmd) => commands.push(cmd));
    const samples: Array<string | null> = [];
    const unsubSample = subscribeCursorPixelSample(() => {
      samples.push(getCursorPixelSample()?.hex ?? null);
    });
    try {
      requestCanvasZoom("p1", 8, { commit: true, centerSprite: true });
      requestCanvasFitRect("p1", { x: 4, y: 8, w: 16, h: 16 });
      assert.deepEqual(commands[0], {
        type: "set-zoom",
        projectId: "p1",
        zoom: 8,
        commit: true,
        centerSprite: true,
      });
      assert.deepEqual(commands[1], {
        type: "fit-rect",
        projectId: "p1",
        rect: { x: 4, y: 8, w: 16, h: 16 },
      });

      setCursorPixelSample({
        hex: "#FF00AA",
        r: 255,
        g: 0,
        b: 170,
        a: 255,
        alphaPercent: 100,
        paletteIndex: null,
        isTransparent: false,
      });
      assert.equal(getCursorPixelSample()?.hex, "#FF00AA");
      assert.deepEqual(samples, ["#FF00AA"]);

      setCursorPixelSample(null);
      assert.equal(getCursorPixelSample(), null);
    } finally {
      unsubCmd();
      unsubSample();
    }
  });
});

describe("canvasGuides @ui-sdk/core primitive", () => {
  const initialGuides: CanvasGuide[] = [
    { id: "g1", orientation: "vertical", position: 16, color: "#22d3ee" },
    { id: "g2", orientation: "horizontal", position: 32, color: "#f472b6" },
  ];

  test("passes checkServer SSR contract with listbox/option roles, aria-posinset, and state attrs", () => {
    const html = checkServer(
      canvasGuides,
      { defaultGuides: initialGuides, defaultSelectedId: "g1" },
      `<root aria-label="Canvas guides">
        <item value="g1" index="0" setSize="2" orientation="vertical" position="16">X 16px</item>
        <item value="g2" index="1" setSize="2" orientation="horizontal" position="32">Y 32px</item>
      </root>`
    );

    assert.ok(html.includes('role="listbox"'));
    assert.ok(html.includes('aria-orientation="vertical"'));
    assert.ok(html.includes('role="option"'));
    assert.ok(html.includes('aria-selected="true"'));
    assert.ok(html.includes('aria-selected="false"'));
    assert.ok(html.includes('aria-posinset="1"'));
    assert.ok(html.includes('aria-setsize="2"'));
    assert.ok(html.includes('data-orientation="vertical"'));
    assert.ok(!html.includes('aria-disabled="true"'));
  });

  test("supports add, move, nudge, flip, remove, clear, agent items, and locked gating", () => {
    const reasons: string[] = [];
    const inst = canvasGuides({
      id: "guides-api",
      defaultGuides: initialGuides,
      defaultSelectedId: "g1",
      spriteWidth: 64,
      spriteHeight: 64,
      onGuidesChange: (_guides, details) => {
        reasons.push(details.reason);
      },
    });

    try {
      assert.equal(inst.api.items().length, 2);
      assert.equal(inst.api.items()[0].selected, true);

      assert.equal(inst.api.moveGuide("g1", 24), true);
      assert.equal(inst.get().guides[0].position, 24);
      assert.equal(reasons.at(-1), "move");

      assert.equal(inst.api.nudgeGuide("g1", 8), true);
      assert.equal(inst.get().guides[0].position, 32);
      assert.equal(reasons.at(-1), "nudge");

      assert.equal(inst.api.flipGuide("g1"), true);
      assert.equal(inst.get().guides[0].orientation, "horizontal");
      assert.equal(reasons.at(-1), "flip");

      const created = inst.api.addGuide("vertical", 48);
      assert.ok(created);
      assert.equal(inst.get().guides.length, 3);
      assert.equal(inst.get().selectedId, created.id);

      assert.equal(inst.api.removeGuide("g2"), true);
      assert.equal(inst.get().guides.length, 2);

      const selectedPart = inst.part("item", {
        value: created.id,
        index: 1,
        setSize: 2,
        orientation: "vertical",
        position: 48,
      });
      assert.equal(partAttrs(selectedPart)["aria-selected"], "true");
      assert.equal(partAttrs(selectedPart)["aria-disabled"], undefined);
      assert.equal(partState(selectedPart).selected, true);

      assert.equal(inst.api.clearGuides(), true);
      assert.equal(inst.get().guides.length, 0);
      assert.equal(inst.get().selectedId, null);
    } finally {
      inst.destroy();
    }

    const lockedInst = canvasGuides({
      id: "guides-locked",
      defaultGuides: initialGuides,
      defaultSelectedId: "g1",
      locked: true,
    });
    try {
      assert.equal(lockedInst.api.addGuide("vertical", 10), null);
      assert.equal(lockedInst.api.moveGuide("g1", 20), false);
      assert.equal(lockedInst.api.nudgeGuide("g1", 1), false);
      assert.equal(lockedInst.api.flipGuide("g1"), false);
      assert.equal(lockedInst.api.removeGuide("g1"), false);
      assert.equal(lockedInst.api.clearGuides(), false);
      assert.equal(lockedInst.get().guides.length, 2);
      assert.equal(lockedInst.get().guides[0].position, 16);

      const lockedPart = lockedInst.part("item", {
        value: "g1",
        index: 0,
        setSize: 2,
        orientation: "vertical",
        position: 16,
      });
      assert.equal(partAttrs(lockedPart)["aria-disabled"], "true");
      assert.equal(partState(lockedPart).locked, true);
    } finally {
      lockedInst.destroy();
    }
  });

  test("handles keyboard nudge (+/-1px, Shift +/-8px, RTL reversal), F flip, Enter edit, Escape deselect, and Delete", () => {
    const edited: string[] = [];
    const inst = canvasGuides({
      id: "guides-keys",
      defaultGuides: initialGuides,
      defaultSelectedId: "g1",
      spriteWidth: 64,
      spriteHeight: 64,
      onEditGuide: (id) => edited.push(id),
    });

    const ltrEl = {
      dir: "ltr",
      closest: () => null,
    } as unknown as HTMLElement;

    const rtlEl = {
      dir: "rtl",
      closest: (selector: string) => (selector === "[dir]" ? { getAttribute: () => "rtl" } : null),
    } as unknown as HTMLElement;

    const makeKey = (key: string, opts: { shiftKey?: boolean; ctrlKey?: boolean } = {}) => {
      let prevented = false;
      const ev = {
        key,
        shiftKey: Boolean(opts.shiftKey),
        ctrlKey: Boolean(opts.ctrlKey),
        metaKey: false,
        altKey: false,
        preventDefault: () => {
          prevented = true;
        },
      } as unknown as KeyboardEvent;
      return { ev, wasPrevented: () => prevented };
    };

    try {
      const right = makeKey("ArrowRight");
      inst.api.handleItemKeyDown(right.ev, ltrEl, "g1");
      assert.equal(right.wasPrevented(), true);
      assert.equal(inst.get().guides[0].position, 17);

      const shiftRight = makeKey("ArrowRight", { shiftKey: true });
      inst.api.handleItemKeyDown(shiftRight.ev, ltrEl, "g1");
      assert.equal(inst.get().guides[0].position, 25);

      const rtlRight = makeKey("ArrowRight");
      inst.api.handleItemKeyDown(rtlRight.ev, rtlEl, "g1");
      assert.equal(inst.get().guides[0].position, 24);

      const ctrlLeft = makeKey("ArrowLeft", { ctrlKey: true });
      inst.api.handleItemKeyDown(ctrlLeft.ev, ltrEl, "g1");
      assert.equal(ctrlLeft.wasPrevented(), false);
      assert.equal(inst.get().guides[0].position, 24);

      const flip = makeKey("f");
      inst.api.handleItemKeyDown(flip.ev, ltrEl, "g1");
      assert.equal(inst.get().guides[0].orientation, "horizontal");

      const enter = makeKey("Enter");
      inst.api.handleItemKeyDown(enter.ev, ltrEl, "g2");
      assert.equal(inst.get().selectedId, "g2");
      assert.deepEqual(edited, ["g2"]);

      const esc = makeKey("Escape");
      inst.api.handleItemKeyDown(esc.ev, ltrEl, "g2");
      assert.equal(inst.get().selectedId, null);

      const space = makeKey(" ");
      inst.api.handleItemKeyDown(space.ev, ltrEl, "g2");
      assert.equal(inst.get().selectedId, "g2");

      const del = makeKey("Delete");
      inst.api.handleItemKeyDown(del.ev, ltrEl, "g2");
      assert.equal(inst.get().guides.length, 1);
      assert.equal(inst.get().guides[0].id, "g1");
    } finally {
      inst.destroy();
    }
  });
});

describe("Viewport UI SSR markup & accessibility wiring", () => {
  const sampleGuides: CanvasGuide[] = [
    { id: "g1", orientation: "vertical", position: 16, color: "#22d3ee" },
    { id: "g2", orientation: "horizontal", position: 32, color: "#f472b6" },
  ];

  test("renders CanvasGuides React wrapper with listbox, options, and accessible labels", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        CanvasGuides,
        {
          "aria-label": "Canvas guides",
          guides: sampleGuides,
          selectedId: "g1",
          spriteWidth: 64,
          spriteHeight: 64,
        },
        sampleGuides.map((g, idx) =>
          React.createElement(
            CanvasGuideItem,
            {
              key: g.id,
              value: g.id,
              index: idx,
              setSize: sampleGuides.length,
              orientation: g.orientation,
              position: g.position,
              color: g.color,
            },
            `${g.position}px`
          )
        )
      )
    );
    assert.match(html, /role="listbox"/);
    assert.match(html, /aria-label="Canvas guides"/);
    assert.match(html, /role="option"/);
    assert.match(html, /aria-label="Vertical X 16px"/);
    assert.match(html, /aria-label="Horizontal Y 32px"/);
  });

  test("renders CanvasRulers, ZoomPopover, ViewOverlaysPopover, GuideLayoutDialog, and upgraded StatusBar", () => {
    const rulersHtml = renderToStaticMarkup(
      React.createElement(CanvasRulers, {
        projectId: "p1",
        spriteWidth: 64,
        spriteHeight: 64,
        initialPan: { x: 80, y: 60 },
        initialZoom: 8,
        guides: sampleGuides,
        showGuides: true,
        lockGuides: false,
        selectionBox: null,
        cropRect: { x: 8, y: 8, w: 32, h: 24 },
        onStartGuideDragFromRuler: () => {},
        onQuickAddGuide: () => {},
        onOpenGuideDialog: () => {},
        onClearGuides: () => {},
        onZoomFit: () => {},
      })
    );
    assert.match(rulersHtml, /aria-label="Ruler and guide options"/);
    assert.match(rulersHtml, /aria-label="Horizontal pixel ruler/);
    assert.match(rulersHtml, /aria-label="Vertical pixel ruler/);

    const zoomHtml = renderToStaticMarkup(
      React.createElement(
        Toolbar,
        { "aria-label": "Zoom toolbar" },
        React.createElement(ZoomPopover, {
          zoom: 4,
          hasSelection: true,
          onSetZoom: () => {},
          onZoomFit: () => {},
          onZoomSelection: () => {},
        })
      )
    );
    assert.match(zoomHtml, /400%/);
    assert.match(zoomHtml, /aria-label="Zoom level and presets"/);
    assert.match(zoomHtml, /aria-haspopup="dialog"/);

    const overlaysHtml = renderToStaticMarkup(
      React.createElement(
        Toolbar,
        { "aria-label": "Overlays toolbar" },
        React.createElement(ViewOverlaysPopover, {
          spriteWidth: 64,
          spriteHeight: 64,
          guides: sampleGuides,
          showPixelGrid: true,
          tiledMode: false,
          onionSkin: false,
          sliceCount: 2,
          onTogglePixelGrid: () => {},
          onToggleTiledMode: () => {},
          onToggleOnionSkin: () => {},
          onUpdateGuides: () => {},
          onOpenGuideDialog: () => {},
        })
      )
    );
    assert.match(overlaysHtml, /aria-label="Canvas overlays, guides, and backdrop"/);
    assert.match(overlaysHtml, /aria-haspopup="dialog"/);

    const dialogHtml = renderToStaticMarkup(
      React.createElement(GuideLayoutDialog, {
        open: true,
        initialMode: "layout",
        spriteWidth: 64,
        spriteHeight: 64,
        guides: sampleGuides,
        onClose: () => {},
        onApplyGuides: () => {},
      })
    );
    assert.equal(typeof dialogHtml, "string");

    setCursorPixelSample({
      hex: "#22D3EE",
      r: 34,
      g: 211,
      b: 238,
      a: 255,
      alphaPercent: 100,
      paletteIndex: 2,
      isTransparent: false,
    });
    const statusHtml = renderToStaticMarkup(
      React.createElement(StatusBar, {
        tool: "pencil",
        inkType: "simple",
        width: 64,
        height: 48,
        activeFrameIndex: 0,
        frameCount: 4,
        zoom: 8,
        activeLayerName: "Outline",
        isHome: false,
        mousePos: { x: 12, y: 8 },
        selectionSize: { w: 16, h: 16 },
        colorMode: "indexed",
        pixelRatio: { width: 2, height: 1 },
        guides: sampleGuides,
        onZoomIn: () => {},
        onZoomOut: () => {},
        onZoomFit: () => {},
        onSetZoom: () => {},
        onOpenCanvasSize: () => {},
        onOpenSpriteProperties: () => {},
        onUpdateGuides: () => {},
        onOpenGuideDialog: () => {},
      })
    );
    setCursorPixelSample(null);

    assert.match(statusHtml, /role="toolbar"/);
    assert.match(statusHtml, /#22D3EE/);
    assert.match(statusHtml, /#2/);
    assert.match(statusHtml, /64×48/);
    assert.match(statusHtml, /IDX · 2:1/);
    assert.match(statusHtml, /800%/);
    assert.match(statusHtml, /aria-label="Zoom out"/);
    assert.match(statusHtml, /aria-label="Zoom in"/);
  });
});
