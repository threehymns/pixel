import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  deduplicatePalette,
  deletePaletteIndices,
  extractPaletteFromSprite,
  findExactOrNearestPaletteMatch,
  formatColorReadout,
  generateColorHarmonies,
  generateHueShiftedRamp,
  getContrastingIndicatorColor,
  getUsedPaletteIndices,
  interpolateColorRamp,
  normalizeHex,
  parseGPLWithNames,
  parseHexPalette,
  remapIndexedFrames,
  reorderPaletteIndices,
  serializeGPL,
  serializeHexPalette,
  sortPaletteColors,
} from "./paletteUtils";
import {
  EMPTY_PIXEL,
  createPixelGrid,
  encodeIndexedPixel,
  packRGBA,
} from "./pixelBuffer";
import type { Frame } from "../types";

function makeFrame(id: string, grid: Uint32Array): Frame {
  return {
    id,
    duration: 100,
    layerData: { layer1: grid },
  };
}

describe("paletteUtils color formatting and perceptual helpers", () => {
  test("normalizeHex parses hex, rgb, and oklch strings", () => {
    assert.equal(normalizeHex("#ABC"), "#aabbcc");
    assert.equal(normalizeHex("rgb(255, 0, 128)"), "#ff0080");
    assert.match(normalizeHex("oklch(0.6 0.15 240)"), /^#[0-9a-f]{6}$/);
    assert.equal(normalizeHex("not-a-color"), "#000000");
  });

  test("formatColorReadout formats hex, rgb, hsl, and oklch", () => {
    const readout = formatColorReadout("#ff8000");
    assert.equal(readout.hex, "#FF8000");
    assert.equal(readout.rgb, "255, 128, 0");
    assert.match(readout.hsl, /30°/);
    assert.match(readout.oklch, /% /);
  });

  test("getContrastingIndicatorColor picks light on dark and dark on light", () => {
    assert.equal(getContrastingIndicatorColor("#000000"), "#ffffff");
    assert.equal(getContrastingIndicatorColor("#ffffff"), "#000000");
  });

  test("findExactOrNearestPaletteMatch finds exact and nearest matches", () => {
    const pal = ["#000000", "#ffffff", "#ff0000", "#0000ff"];
    assert.deepEqual(findExactOrNearestPaletteMatch("#FF0000", pal), {
      exactIndex: 2,
      nearestIndex: 2,
      nearestHex: "#ff0000",
      distance: 0,
    });
    const nearRed = findExactOrNearestPaletteMatch("#f01010", pal);
    assert.equal(nearRed.exactIndex, -1);
    assert.equal(nearRed.nearestIndex, 2);
    assert.equal(nearRed.nearestHex, "#ff0000");
  });

  test("interpolateColorRamp produces requested steps in oklch, oklab, and srgb", () => {
    for (const space of ["oklch", "oklab", "srgb"] as const) {
      const ramp = interpolateColorRamp("#112233", "#ffcc44", 5, space);
      assert.equal(ramp.length, 5);
      assert.equal(ramp[0], "#112233");
      assert.equal(ramp[4], "#ffcc44");
    }
  });

  test("generateHueShiftedRamp and generateColorHarmonies return valid hexes", () => {
    const ramp = generateHueShiftedRamp("#3b82f6", 7);
    assert.equal(ramp.length, 7);
    assert.equal(ramp[3], "#3b82f6");
    for (const c of ramp) assert.match(c, /^#[0-9a-f]{6}$/);

    const harmonies = generateColorHarmonies("#3b82f6");
    assert.equal(harmonies.complementary.length, 2);
    assert.equal(harmonies.analogous.length, 3);
    assert.equal(harmonies.triadic.length, 3);
    assert.equal(harmonies.splitComplementary.length, 3);
  });

  test("generateHueShiftedRamp keeps black and white ramps monotonically non-decreasing", () => {
    const luminance = (hex: string) => {
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };

    const blackRamp = generateHueShiftedRamp("#000000", 7);
    assert.equal(blackRamp.length, 7);
    assert.equal(blackRamp[3], "#000000");
    for (let i = 1; i < blackRamp.length; i++) {
      assert.ok(
        luminance(blackRamp[i]) >= luminance(blackRamp[i - 1]) - 0.5,
        `blackRamp[${i}] (${blackRamp[i]}) should not be darker than blackRamp[${i - 1}] (${blackRamp[i - 1]})`
      );
    }

    const whiteRamp = generateHueShiftedRamp("#ffffff", 7);
    assert.equal(whiteRamp.length, 7);
    assert.equal(whiteRamp[3], "#ffffff");
    for (let i = 1; i < whiteRamp.length; i++) {
      assert.ok(
        luminance(whiteRamp[i]) >= luminance(whiteRamp[i - 1]) - 0.5,
        `whiteRamp[${i}] (${whiteRamp[i]}) should not be darker than whiteRamp[${i - 1}] (${whiteRamp[i - 1]})`
      );
    }
  });
});

describe("paletteUtils indexed-safe mutations", () => {
  test("sortPaletteColors preserves indexed pixel colors after remapping", () => {
    const palette = ["#ffffff", "#0000ff", "#ff0000", "#000000"];
    const names = { 0: "White", 2: "Red" };
    const grid = createPixelGrid(4);
    grid[0] = encodeIndexedPixel(0);
    grid[1] = encodeIndexedPixel(1);
    grid[2] = encodeIndexedPixel(2);
    grid[3] = encodeIndexedPixel(3);
    const frames = [makeFrame("f1", grid)];

    const sorted = sortPaletteColors(palette, names, "lightness");
    assert.equal(sorted.palette[0], "#000000");
    assert.equal(sorted.palette[3], "#ffffff");
    assert.equal(sorted.paletteNames[sorted.indexMap[0]], "White");
    assert.equal(sorted.paletteNames[sorted.indexMap[2]], "Red");

    const remapped = remapIndexedFrames(frames, sorted.indexMap);
    const outGrid = remapped[0].layerData.layer1;
    for (let i = 0; i < 4; i++) {
      const newIdx = outGrid[i] - 1;
      assert.equal(sorted.palette[newIdx], palette[i]);
    }
  });

  test("reorderPaletteIndices moves swatch and remaps indexed pixels cleanly", () => {
    const palette = ["#111111", "#222222", "#333333", "#444444"];
    const grid = createPixelGrid(4);
    for (let i = 0; i < 4; i++) grid[i] = encodeIndexedPixel(i);
    const frames = [makeFrame("f1", grid)];

    const result = reorderPaletteIndices(palette, [3], 1);
    assert.deepEqual(result.palette, ["#111111", "#444444", "#222222", "#333333"]);

    const remapped = remapIndexedFrames(frames, result.indexMap);
    const outGrid = remapped[0].layerData.layer1;
    for (let i = 0; i < 4; i++) {
      assert.equal(result.palette[outGrid[i] - 1], palette[i]);
    }
  });

  test("deletePaletteIndices remaps deleted indexed pixels to nearest surviving color", () => {
    const palette = ["#000000", "#ff0000", "#ee1111", "#ffffff"];
    const grid = createPixelGrid(4);
    grid[0] = encodeIndexedPixel(0);
    grid[1] = encodeIndexedPixel(1);
    grid[2] = encodeIndexedPixel(2);
    grid[3] = EMPTY_PIXEL;
    const frames = [makeFrame("f1", grid)];

    const result = deletePaletteIndices(palette, [2]);
    assert.deepEqual(result.palette, ["#000000", "#ff0000", "#ffffff"]);
    // Deleted index 2 (#ee1111) should map to surviving index 1 (#ff0000).
    assert.equal(result.indexMap[2], 1);

    const remapped = remapIndexedFrames(frames, result.indexMap);
    const out = remapped[0].layerData.layer1;
    assert.equal(out[2], encodeIndexedPixel(1));
    assert.equal(out[3], EMPTY_PIXEL);
  });

  test("deduplicatePalette removes duplicates and remaps references", () => {
    const palette = ["#ff0000", "#00ff00", "#FF0000", "#0000ff", "#00ff00"];
    const result = deduplicatePalette(palette);
    assert.equal(result.removedCount, 2);
    assert.deepEqual(result.palette, ["#ff0000", "#00ff00", "#0000ff"]);
    assert.deepEqual(result.indexMap, [0, 1, 0, 2, 1]);
  });

  test("getUsedPaletteIndices and extractPaletteFromSprite handle indexed and RGBA pixels", () => {
    const palette = ["#101010", "#202020", "#303030"];
    const grid = createPixelGrid(4);
    grid[0] = encodeIndexedPixel(2);
    grid[1] = packRGBA(255, 0, 128, 255);
    grid[2] = EMPTY_PIXEL;
    grid[3] = encodeIndexedPixel(0);
    const frames = [makeFrame("f1", grid)];

    const { usedIndices } = getUsedPaletteIndices(frames, palette, "indexed");
    assert.equal(usedIndices.has(0), true);
    assert.equal(usedIndices.has(1), false);
    assert.equal(usedIndices.has(2), true);

    const sparseUsed = getUsedPaletteIndices(
      frames,
      new Array<string>(palette.length),
      "indexed"
    ).usedIndices;
    assert.deepEqual([...sparseUsed].sort((a, b) => a - b), [0, 2]);

    const extracted = extractPaletteFromSprite(frames, palette);
    assert.equal(extracted.palette.length, 3);
    assert.ok(extracted.palette.includes("#101010"));
    assert.ok(extracted.palette.includes("#303030"));
    assert.ok(extracted.palette.includes("#ff0080"));
    assert.equal(extracted.palette[extracted.indexMap[0]], "#101010");
    assert.equal(extracted.palette[extracted.indexMap[2]], "#303030");
  });
});

describe("paletteUtils import and export formats", () => {
  test("serializeGPL and parseGPLWithNames round-trip name and swatch labels", () => {
    const gpl = serializeGPL(
      "Studio Test",
      ["#1a1c2c", "#5d275d", "#b13e53"],
      { 0: "Void", 2: "Crimson Red" }
    );
    const parsed = parseGPLWithNames(gpl);
    assert.equal(parsed.name, "Studio Test");
    assert.deepEqual(parsed.colors, ["#1a1c2c", "#5d275d", "#b13e53"]);
    assert.equal(parsed.names[0], "Void");
    assert.equal(parsed.names[2], "Crimson Red");
  });

  test("serializeHexPalette and parseHexPalette round-trip Lospec .hex", () => {
    const hexFile = serializeHexPalette(["#0f380f", "#306230", "#8bac0f"]);
    assert.equal(hexFile, "0f380f\n306230\n8bac0f\n");
    assert.deepEqual(parseHexPalette(hexFile), ["#0f380f", "#306230", "#8bac0f"]);
    assert.deepEqual(parseHexPalette("#ff00aa\n; comment\n123456"), [
      "#ff00aa",
      "#123456",
    ]);
  });
});
