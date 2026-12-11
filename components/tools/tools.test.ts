import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { INITIAL_STATE, SELECTION_TOOLS } from "../../constants";
import type { ProjectState, ToolType } from "../../types";
import {
  EFFECT_TOOLS,
  OPACITY_TOOLS,
  SELECTION_TOOL_ORDER,
  SHAPE_TOOLS,
  TOOL_METADATA,
  reconcileToolSettingsTransition,
  resetActiveToolSettings,
  resetAllToolSettings,
} from "./toolConfig";
import { checkServer, partAttrs, partState } from "@ui-sdk/core/testing";
import { Toolbar } from "../ui/toolbar";
import { shadeRamp } from "./shade-ramp";
import { ShadeRampControl } from "./ShadeRampControl";
import { ToolRail } from "./ToolRail";
import { ToolOptionsBar } from "./ToolOptionsBar";

(globalThis as Record<string, unknown>).__UI_SDK_STRICT__ = true;

function makeState(overrides: Partial<ProjectState> = {}): ProjectState {
  return {
    ...INITIAL_STATE,
    ...overrides,
  };
}

test("TOOL_METADATA covers every tool with clean labels and shortcuts", () => {
  const allTools: ToolType[] = [
    "pencil",
    "eraser",
    "smudge",
    "line",
    "rect",
    "filled-rect",
    "ellipse",
    "filled-ellipse",
    "bucket",
    "eyedropper",
    "move",
    "crop",
    "rect-select",
    "ellipse-select",
    "lasso-select",
    "poly-lasso-select",
    "magic-wand",
    "blur",
    "sharpen",
    "color-replace",
  ];

  for (const t of allTools) {
    const meta = TOOL_METADATA[t];
    assert.ok(meta, `missing metadata for ${t}`);
    assert.equal(meta.id, t);
    assert.ok(meta.label.length > 0);
    assert.ok(meta.shortLabel.length > 0);
    assert.ok(meta.shortcut.length > 0);
    assert.ok(!meta.label.toLowerCase().includes("magic wand select"));
  }

  assert.deepEqual([...SELECTION_TOOL_ORDER].sort(), [...SELECTION_TOOLS].sort());
  assert.equal(SHAPE_TOOLS.length, 4);
  assert.equal(EFFECT_TOOLS.length, 2);
  assert.ok(OPACITY_TOOLS.includes("bucket"));
  assert.ok(OPACITY_TOOLS.includes("color-replace"));
});

test("reconcileToolSettingsTransition remembers per-tool size, shape, and opacity", () => {
  let state = makeState({
    tool: "pencil",
    brushSize: 1,
    brushShape: "square",
    brushOpacity: 100,
  });

  // Update pencil to 2px circle at 80% opacity
  state = reconcileToolSettingsTransition(state, {
    ...state,
    brushSize: 2,
    brushShape: "circle",
    brushOpacity: 80,
  });
  assert.deepEqual(state.toolSettings?.pencil, {
    brushSize: 2,
    brushShape: "circle",
    brushOpacity: 80,
  });

  // Switch to eraser for the first time -> gets eraser defaults (3px square, 100%)
  state = reconcileToolSettingsTransition(state, { ...state, tool: "eraser" });
  assert.equal(state.tool, "eraser");
  assert.equal(state.brushSize, 3);
  assert.equal(state.brushShape, "square");
  assert.equal(state.brushOpacity, 100);

  // Resize eraser to 16px square at 60% opacity
  state = reconcileToolSettingsTransition(state, {
    ...state,
    brushSize: 16,
    brushOpacity: 60,
  });

  // Switch back to pencil -> restores 2px circle 80%
  state = reconcileToolSettingsTransition(state, { ...state, tool: "pencil" });
  assert.equal(state.brushSize, 2);
  assert.equal(state.brushShape, "circle");
  assert.equal(state.brushOpacity, 80);

  // Switch back to eraser -> restores 16px square 60%
  state = reconcileToolSettingsTransition(state, { ...state, tool: "eraser" });
  assert.equal(state.brushSize, 16);
  assert.equal(state.brushShape, "square");
  assert.equal(state.brushOpacity, 60);

  // Switch to bucket -> gets bucket default opacity (100%), remembers its own opacity
  state = reconcileToolSettingsTransition(state, { ...state, tool: "bucket" });
  assert.equal(state.brushOpacity, 100);
  state = reconcileToolSettingsTransition(state, { ...state, brushOpacity: 45 });
  state = reconcileToolSettingsTransition(state, { ...state, tool: "pencil" });
  assert.equal(state.brushOpacity, 80);
  state = reconcileToolSettingsTransition(state, { ...state, tool: "bucket" });
  assert.equal(state.brushOpacity, 45);
});

test("reconcileToolSettingsTransition shares brush when linkBrushAcrossTools is enabled", () => {
  let state = makeState({
    tool: "pencil",
    brushSize: 9,
    brushShape: "circle",
    brushOpacity: 75,
    linkBrushAcrossTools: true,
  });

  state = reconcileToolSettingsTransition(state, { ...state, tool: "eraser" });
  assert.equal(state.brushSize, 9);
  assert.equal(state.brushShape, "circle");
  assert.equal(state.brushOpacity, 75);
});

test("resetActiveToolSettings resets only the active tool while resetAllToolSettings clears all", () => {
  let state = makeState({
    tool: "pencil",
    brushSize: 5,
    brushShape: "circle",
    brushOpacity: 70,
    pixelPerfect: true,
    symmetry: { x: true, y: false },
  });
  state = reconcileToolSettingsTransition(state, { ...state, tool: "eraser" });
  state = reconcileToolSettingsTransition(state, { ...state, brushSize: 18, brushShape: "circle" });

  // Reset only eraser
  const afterActiveReset = resetActiveToolSettings(state);
  assert.equal(afterActiveReset.brushSize, 3);
  assert.equal(afterActiveReset.brushShape, "square");
  assert.deepEqual(afterActiveReset.toolSettings?.pencil, {
    brushSize: 5,
    brushShape: "circle",
    brushOpacity: 70,
  });

  // Reset all tools
  const afterAllReset = resetAllToolSettings({
    ...afterActiveReset,
    linkBrushAcrossTools: true,
    wandTolerance: 42,
    fillContiguous: false,
  });
  assert.deepEqual(afterAllReset.toolSettings, {});
  assert.equal(afterAllReset.linkBrushAcrossTools, false);
  assert.equal(afterAllReset.pixelPerfect, false);
  assert.deepEqual(afterAllReset.symmetry, { x: false, y: false });
  assert.equal(afterAllReset.wandTolerance, 0);
  assert.equal(afterAllReset.fillContiguous, true);
});

test("shadeRamp primitive supports reordering, grab/move/drop/cancel, selection, and agent contract", () => {
  const changes: Array<{ value: string[]; reason: string }> = [];
  const selectedPrimary: string[] = [];
  const selectedSecondary: string[] = [];
  const removed: string[] = [];

  const inst = shadeRamp({
    id: "test-shade-ramp",
    defaultValue: ["#111111", "#666666", "#eeeeee"],
    activeColor: "#666666",
    onValueChange: (value, details) => {
      changes.push({ value: [...value], reason: details.reason });
    },
    onSelectColor: (c) => selectedPrimary.push(c),
    onSelectSecondaryColor: (c) => selectedSecondary.push(c),
    onRemoveColor: (c) => removed.push(c),
  });

  try {
    const rootPart = inst.part("root", {});
    const rootAttrs = partAttrs(rootPart);
    assert.equal(rootAttrs.role, "listbox");
    assert.equal(rootAttrs["aria-orientation"], "horizontal");
    assert.equal(rootAttrs["aria-roledescription"], "shading ramp");
    assert.deepEqual(partState(rootPart).order, ["#111111", "#666666", "#eeeeee"]);

    const itemPart = inst.part("item", {
      value: "#666666",
      index: 1,
      setSize: 3,
      active: true,
    });
    const itemAttrs = partAttrs(itemPart);
    assert.equal(itemAttrs.role, "option");
    assert.equal(itemAttrs["aria-selected"], "true");
    assert.equal(itemAttrs["aria-posinset"], "2");
    assert.equal(itemAttrs["aria-setsize"], "3");

    // Imperative move
    const moved = inst.api.move("#eeeeee", 0);
    assert.equal(moved, true);
    assert.deepEqual(inst.get().value, ["#eeeeee", "#111111", "#666666"]);
    assert.equal(changes.length, 1);
    assert.equal(changes[0].reason, "imperative");

    // Grab -> moveTo -> cancel should NOT commit
    assert.equal(inst.api.grab("#eeeeee"), true);
    inst.api.reorder.moveTo(2);
    assert.deepEqual(inst.api.reorder.order(inst.get()), [
      "#111111",
      "#666666",
      "#eeeeee",
    ]);
    inst.api.cancel();
    assert.equal(inst.get().draft, null);
    assert.deepEqual(inst.get().value, ["#eeeeee", "#111111", "#666666"]);
    assert.equal(changes.length, 1);

    // Grab -> moveTo -> drop commits
    assert.equal(inst.api.grab("#eeeeee"), true);
    inst.api.reorder.moveTo(2);
    inst.api.drop();
    assert.deepEqual(inst.get().value, ["#111111", "#666666", "#eeeeee"]);
    assert.equal(changes.length, 2);

    // Selection & removal callbacks
    inst.api.select("#111111");
    inst.api.selectSecondary("#eeeeee");
    inst.api.remove("#666666");
    assert.deepEqual(selectedPrimary, ["#111111"]);
    assert.deepEqual(selectedSecondary, ["#eeeeee"]);
    assert.deepEqual(removed, ["#666666"]);

    // Agent items snapshot
    assert.deepEqual(inst.api.items(), [
      { value: "#111111", index: 0, active: false, grabbed: false },
      { value: "#666666", index: 1, active: true, grabbed: false },
      { value: "#eeeeee", index: 2, active: false, grabbed: false },
    ]);
  } finally {
    inst.destroy();
  }
});

test("shadeRamp respects disabled option", () => {
  let called = false;
  const inst = shadeRamp({
    id: "test-shade-ramp-disabled",
    defaultValue: ["#111111", "#eeeeee"],
    disabled: true,
    onValueChange: () => {
      called = true;
    },
    onSelectColor: () => {
      called = true;
    },
    onRemoveColor: () => {
      called = true;
    },
  });

  try {
    assert.equal(inst.api.move("#eeeeee", 0), false);
    assert.equal(inst.api.grab("#eeeeee"), false);
    inst.api.select("#111111");
    inst.api.remove("#111111");
    assert.equal(called, false);
    assert.equal(partAttrs(inst.part("root", {}))["aria-disabled"], "true");
  } finally {
    inst.destroy();
  }
});

test("shadeRamp passes @ui-sdk/core checkServer contract", () => {
  const html = checkServer(
    shadeRamp,
    {
      defaultValue: ["#111111", "#666666", "#eeeeee"],
      activeColor: "#666666",
    },
    `<root>
      <item value="#111111" index="0" setSize="3"></item>
      <item value="#666666" index="1" setSize="3" active="true"></item>
      <item value="#eeeeee" index="2" setSize="3"></item>
    </root>`
  );
  assert.ok(html.includes('role="listbox"'));
  assert.ok(html.includes('role="option"'));
  assert.ok(html.includes('aria-selected="true"'));
});

test("ShadeRampControl SSR markup renders listbox, options, and controls cleanly", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      Toolbar,
      { "aria-label": "Test toolbar" },
      React.createElement(ShadeRampControl, {
        shades: ["#1a1c2c", "#5d275d", "#b13e53"],
        primaryColor: "#5d275d",
        onChangeShades: () => {},
        onSelectPrimaryColor: () => {},
        onSelectSecondaryColor: () => {},
      })
    )
  );

  assert.ok(html.includes('role="listbox"'));
  assert.ok(html.includes('aria-orientation="horizontal"'));
  assert.ok(html.includes('role="option"'));
  assert.ok(html.includes('aria-label="Shading ink color ramp"'));
  assert.ok(html.includes('aria-label="Add primary color to shading ramp"'));
  assert.ok(html.includes('aria-label="Shading ramp options"'));
  assert.ok(html.includes('aria-selected="true"'));
});

test("ToolRail SSR renders @ui-sdk vertical toolbar, flyouts, and indexed out-of-palette cue", () => {
  const html = renderToStaticMarkup(
    React.createElement(ToolRail, {
      tool: "magic-wand",
      primaryColor: "#ff00ff",
      secondaryColor: "#ffffff",
      palette: ["#000000", "#ffffff"],
      colorMode: "indexed",
      onSelectTool: () => {},
      onSetPrimaryColor: () => {},
      onSetSecondaryColor: () => {},
      onSwapColors: () => {},
      onResetColors: () => {},
      onAddToPalette: () => {},
    })
  );

  assert.ok(html.includes('role="toolbar"'));
  assert.ok(html.includes('aria-orientation="vertical"'));
  assert.ok(html.includes('aria-label="Drawing Tools"'));
  assert.ok(html.includes('aria-label="Switch to two-column tool rail"'));
  assert.ok(html.includes("Magic Wand (Selection Tools — hold or right-click for more)"));
  assert.ok(html.includes("not in indexed palette"));
  assert.ok(html.includes(">IDX<"));
  assert.ok(html.includes('data-slot="toggle"'));
  assert.ok(html.includes('data-slot="toolbar-button"'));
});

test("ToolOptionsBar SSR renders contextual @ui-sdk controls across tools and modes", () => {
  const baseProps = {
    colorMode: "rgba" as const,
    inkType: "simple" as const,
    shades: ["#1a1c2c", "#5d275d", "#b13e53"],
    primaryColor: "#5d275d",
    symmetryX: false,
    symmetryY: false,
    brushSize: 4,
    brushShape: "circle" as const,
    brushOpacity: 85,
    linkBrushAcrossTools: false,
    pixelPerfect: true,
    smudgeMode: "blend" as const,
    smudgeStrength: 0.7,
    effectStrength: 0.5,
    colorReplaceTolerance: 12,
    fillContiguous: true,
    fillTolerance: 16,
    fillSampleAllLayers: false,
    eyedropperSampleAllLayers: true,
    selectionMode: "replace" as const,
    wandTolerance: 24,
    wandSampleAllLayers: false,
    rotationAlgorithm: "nearest" as const,
    showGrid: true,
    onionSkin: false,
    isPreviewVisible: true,
    canUndo: true,
    canRedo: false,
    onUndo: () => {},
    onRedo: () => {},
    onFlipPixels: () => {},
    onRotate90: () => {},
    onSetColorMode: () => {},
    updateState: () => {},
    togglePaneVisibility: () => {},
    hasSelection: true,
    onInvertSelection: () => {},
    onExpandSelection: () => {},
    onContractSelection: () => {},
    onDeselect: () => {},
  };

  // Pencil with Shading + brushSize > 1
  const pencilShadingHtml = renderToStaticMarkup(
    React.createElement(ToolOptionsBar, {
      ...baseProps,
      tool: "pencil",
      inkType: "shading",
      brushSize: 4,
    })
  );
  assert.ok(pencilShadingHtml.includes('role="toolbar"'));
  assert.ok(pencilShadingHtml.includes('aria-label="Pencil tool presets and reset"'));
  assert.ok(pencilShadingHtml.includes('aria-label="Brush Size"'));
  assert.ok(pencilShadingHtml.includes('aria-label="Brush Opacity"'));
  assert.ok(pencilShadingHtml.includes('data-slot="number-input-scrub-area"'));
  assert.ok(pencilShadingHtml.includes('aria-label="Shading ink color ramp"'));
  assert.ok(pencilShadingHtml.includes("Pixel Perfect (1px)"));
  // Undo is a ToolbarButton (action), not a Toggle with aria-pressed
  assert.ok(pencilShadingHtml.includes('aria-label="Undo"'));
  assert.ok(!pencilShadingHtml.includes('aria-label="Undo" aria-pressed'));

  // Indexed mode displays explicit opacity notice instead of hiding it silently
  const indexedHtml = renderToStaticMarkup(
    React.createElement(ToolOptionsBar, {
      ...baseProps,
      tool: "pencil",
      colorMode: "indexed",
    })
  );
  assert.ok(indexedHtml.includes("Op 100% (IDX)"));

  // Magic Wand shows tolerance, contiguous, and all layers
  const wandHtml = renderToStaticMarkup(
    React.createElement(ToolOptionsBar, {
      ...baseProps,
      tool: "magic-wand",
    })
  );
  assert.ok(wandHtml.includes('aria-label="Magic Wand Tolerance"'));
  assert.ok(wandHtml.includes('aria-label="Contiguous Magic Wand selection"'));
  assert.ok(wandHtml.includes('aria-label="Sample all visible layers for Magic Wand"'));

  // Bucket in RGBA shows Fill Opacity + Fill Tolerance
  const bucketHtml = renderToStaticMarkup(
    React.createElement(ToolOptionsBar, {
      ...baseProps,
      tool: "bucket",
    })
  );
  assert.ok(bucketHtml.includes('aria-label="Fill Tolerance"'));
  assert.ok(bucketHtml.includes('aria-label="Fill Opacity"'));
});
