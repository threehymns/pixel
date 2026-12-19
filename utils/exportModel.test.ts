import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FrameTag, Layer, Slice } from '../types';
import {
  analyzeGifTiming,
  buildExportFilename,
  computeExportSavingsPercent,
  computeMaxSafeExportScale,
  computeSpriteSheetLayout,
  formatBytes,
  formatSavingsLabel,
  generateSpriteSheetJson,
  getSidecarJsonFilename,
  nextPowerOfTwo,
  resolveExportFrameIndices,
  resolveGifFrameDelayCs,
  resolveSliceBounds,
  sanitizeExportFilename,
} from './exportModel';

const makeTag = (
  id: string,
  name: string,
  from: number,
  to: number,
  direction: FrameTag['direction'] = 'forward'
): FrameTag => ({
  id,
  name,
  from,
  to,
  direction,
  color: '#38bdf8',
});

describe('export filenames and formatting', () => {
  test('sanitizes extensions and unsafe filename characters', () => {
    assert.equal(sanitizeExportFilename('Hero Walk!.png'), 'Hero_Walk');
    assert.equal(sanitizeExportFilename('   '), 'pixel_art');
    assert.equal(sanitizeExportFilename('boss_idle.aseprite'), 'boss_idle');
  });

  test('omits frame suffix on single-frame PNGs and includes tag/slice suffixes cleanly', () => {
    assert.equal(
      buildExportFilename({ baseName: 'hero', format: 'png', frameCount: 1, frameIndex: 0 }),
      'hero.png'
    );
    assert.equal(
      buildExportFilename({
        baseName: 'hero',
        format: 'png',
        frameCount: 4,
        frameIndex: 2,
        includeFrameNumber: false,
      }),
      'hero.png'
    );
    assert.equal(
      buildExportFilename({
        baseName: 'hero',
        format: 'webp',
        frameCount: 4,
        frameIndex: 2,
        includeFrameNumber: true,
      }),
      'hero_f3.webp'
    );
    assert.equal(
      buildExportFilename({
        baseName: 'hero',
        format: 'spritesheet',
        frameCount: 6,
        tagName: 'Run Cycle',
      }),
      'hero_Run_Cycle_sheet.png'
    );
    assert.equal(
      buildExportFilename({
        baseName: 'ui_icons',
        format: 'jpeg',
        frameCount: 1,
        sliceName: 'Play Button',
      }),
      'ui_icons_Play_Button.jpg'
    );
  });

  test('formats byte sizes cleanly', () => {
    assert.equal(formatBytes(512), '512 B');
    assert.equal(formatBytes(2048), '2.0 KB');
    assert.equal(formatBytes(1024 * 1024 * 1.5), '1.50 MB');
  });
});

describe('GIF frame delay resolution (fixed-fps vs timeline)', () => {
  test('fixed-fps ignores per-frame timeline durations', () => {
    assert.equal(
      resolveGifFrameDelayCs({
        frameDurationMs: 500,
        timingMode: 'fixed-fps',
        fps: 10,
      }),
      10
    );
    assert.equal(
      resolveGifFrameDelayCs({
        frameDurationMs: 500,
        timingMode: 'fixed-fps',
        fps: 25,
      }),
      4
    );
  });

  test('timeline mode honors per-frame duration and speed multiplier, clamped to 2cs minimum', () => {
    assert.equal(
      resolveGifFrameDelayCs({
        frameDurationMs: 120,
        timingMode: 'timeline',
        fps: 10,
        speedMultiplier: 1,
      }),
      12
    );
    assert.equal(
      resolveGifFrameDelayCs({
        frameDurationMs: 120,
        timingMode: 'timeline',
        fps: 10,
        speedMultiplier: 2,
      }),
      6
    );
    assert.equal(
      resolveGifFrameDelayCs({
        frameDurationMs: 10,
        timingMode: 'timeline',
        fps: 50,
        speedMultiplier: 4,
      }),
      2
    );
  });
});

describe('frame & tag scope resolution', () => {
  const tags = [
    makeTag('walk', 'Walk', 1, 3, 'ping-pong'),
    makeTag('attack', 'Attack', 4, 5, 'reverse'),
  ];

  test('resolves all, current, and selected frames', () => {
    assert.deepEqual(
      resolveExportFrameIndices({ frameCount: 4, scope: 'all', activeFrameIndex: 1 }),
      [0, 1, 2, 3]
    );
    assert.deepEqual(
      resolveExportFrameIndices({ frameCount: 4, scope: 'current', activeFrameIndex: 2 }),
      [2]
    );
    assert.deepEqual(
      resolveExportFrameIndices({
        frameCount: 6,
        scope: 'selected',
        activeFrameIndex: 0,
        selectedFrameIndices: [4, 1, 4, 99],
      }),
      [1, 4]
    );
  });

  test('applies tag playback direction for GIFs and preserves unique frames for sheets', () => {
    assert.deepEqual(
      resolveExportFrameIndices({
        frameCount: 6,
        scope: 'tag',
        activeFrameIndex: 0,
        tags,
        tagId: 'walk',
        applyTagDirection: true,
      }),
      [1, 2, 3, 2]
    );
    assert.deepEqual(
      resolveExportFrameIndices({
        frameCount: 6,
        scope: 'tag',
        activeFrameIndex: 0,
        tags,
        tagId: 'walk',
        applyTagDirection: false,
      }),
      [1, 2, 3]
    );
    assert.deepEqual(
      resolveExportFrameIndices({
        frameCount: 6,
        scope: 'tag',
        activeFrameIndex: 0,
        tags,
        tagId: 'attack',
        applyTagDirection: true,
      }),
      [5, 4]
    );
  });
});

describe('sprite sheet layout and Aseprite JSON metadata', () => {
  test('computes horizontal, vertical, columns, rows, padding, spacing, and power-of-two', () => {
    const strip = computeSpriteSheetLayout({
      frameIndices: [0, 1, 2],
      cellWidth: 16,
      cellHeight: 16,
      layout: 'horizontal',
      borderPadding: 2,
      cellSpacing: 4,
    });
    assert.equal(strip.cols, 3);
    assert.equal(strip.rows, 1);
    assert.equal(strip.sheetWidth, 2 * 2 + 3 * 16 + 2 * 4);
    assert.equal(strip.sheetHeight, 2 * 2 + 16);
    assert.deepEqual(
      strip.cells.map((c) => [c.x, c.y]),
      [
        [2, 2],
        [22, 2],
        [42, 2],
      ]
    );

    const pot = computeSpriteSheetLayout({
      frameIndices: [0, 1, 2, 3, 4],
      cellWidth: 32,
      cellHeight: 32,
      layout: 'columns',
      columns: 3,
      powerOfTwo: true,
    });
    assert.equal(pot.cols, 3);
    assert.equal(pot.rows, 2);
    assert.equal(pot.sheetWidth, nextPowerOfTwo(96));
    assert.equal(pot.sheetHeight, nextPowerOfTwo(64));

    const byRows = computeSpriteSheetLayout({
      frameIndices: [0, 1, 2, 3, 4],
      cellWidth: 16,
      cellHeight: 16,
      layout: 'rows',
      rows: 2,
    });
    assert.equal(byRows.rows, 2);
    assert.equal(byRows.cols, 3);
  });

  test('packed layout minimizes wasted area for tall sprites', () => {
    const packed = computeSpriteSheetLayout({
      frameIndices: [0, 1, 2, 3],
      cellWidth: 16,
      cellHeight: 64,
      layout: 'packed',
    });
    assert.equal(packed.cols, 4);
    assert.equal(packed.rows, 1);
    assert.equal(packed.sheetWidth, 64);
    assert.equal(packed.sheetHeight, 64);
  });

  test('generates valid Aseprite-compatible JSON in both hash and array modes', () => {
    const layout = computeSpriteSheetLayout({
      frameIndices: [1, 2],
      frameDurationsMs: [80, 120],
      cellWidth: 32,
      cellHeight: 32,
      layout: 'horizontal',
      borderPadding: 1,
      cellSpacing: 2,
    });
    const layers: Layer[] = [
      { id: 'l1', name: 'Hero', visible: true, locked: false, opacity: 100, blendMode: 'normal' },
    ];
    const tags = [makeTag('walk', 'Walk', 1, 2, 'forward')];
    const slices: Slice[] = [
      { id: 's1', name: 'Hitbox', keys: [{ frameIndex: 0, x: 4, y: 4, w: 8, h: 10 }] },
    ];

    const hashJson = JSON.parse(
      generateSpriteSheetJson({
        imageFilename: 'hero_sheet.png',
        layout,
        scale: 2,
        sourceBounds: { x: 2, y: 2, w: 16, h: 16 },
        canvasWidth: 24,
        canvasHeight: 24,
        jsonFormat: 'hash',
        tags,
        layers,
        slices,
        baseName: 'hero',
      })
    );
    assert.equal(hashJson.meta.image, 'hero_sheet.png');
    assert.equal(hashJson.meta.scale, '2');
    assert.equal(hashJson.frames['hero 1.png'].trimmed, true);
    assert.equal(hashJson.frames['hero 1.png'].duration, 80);
    assert.deepEqual(hashJson.frames['hero 2.png'].frame, { x: 35, y: 1, w: 32, h: 32 });
    assert.deepEqual(hashJson.meta.frameTags[0], {
      name: 'Walk',
      from: 0,
      to: 1,
      direction: 'forward',
      color: '#38bdf8',
    });

    const arrayJson = JSON.parse(
      generateSpriteSheetJson({
        imageFilename: 'hero_sheet.png',
        layout,
        scale: 2,
        sourceBounds: { x: 0, y: 0, w: 16, h: 16 },
        canvasWidth: 16,
        canvasHeight: 16,
        jsonFormat: 'array',
        baseName: 'hero',
      })
    );
    assert.equal(Array.isArray(arrayJson.frames), true);
    assert.equal(arrayJson.frames.length, 2);
    assert.equal(arrayJson.frames[0].trimmed, false);
  });

  test('resolves slice bounds and safe export scale with spacing', () => {
    const slice: Slice = {
      id: 's1',
      name: 'Icon',
      keys: [
        { frameIndex: 0, x: 2, y: 3, w: 10, h: 12 },
        { frameIndex: 3, x: 4, y: 5, w: 12, h: 14 },
      ],
    };
    assert.deepEqual(resolveSliceBounds(slice, 2, 32, 32), { x: 2, y: 3, w: 10, h: 12 });
    assert.deepEqual(resolveSliceBounds(slice, 4, 32, 32), { x: 4, y: 5, w: 12, h: 14 });

    const safe = computeMaxSafeExportScale(1024, 1024, 4, 4, 32, 8, 8);
    assert.equal(safe, 2);

    const safePot = computeMaxSafeExportScale(1025, 1025, 2, 1, 8, 0, 0, true);
    assert.equal(safePot, 3);

    const safeNonPot = computeMaxSafeExportScale(1025, 1025, 2, 1, 8, 0, 0, false);
    assert.equal(safeNonPot, 5);
  });

  test('computes sidecar json filename, indexed meta format, GIF timing analysis, and savings deltas', () => {
    assert.equal(getSidecarJsonFilename('hero_sheet.png'), 'hero_sheet.json');
    assert.equal(getSidecarJsonFilename('hero_sheet'), 'hero_sheet.json');

    const layout = computeSpriteSheetLayout({
      frameIndices: [0],
      cellWidth: 16,
      cellHeight: 16,
      layout: 'horizontal',
    });
    const indexedJson = JSON.parse(
      generateSpriteSheetJson({
        imageFilename: 'hero_sheet.png',
        layout,
        scale: 1,
        sourceBounds: { x: 0, y: 0, w: 16, h: 16 },
        canvasWidth: 16,
        canvasHeight: 16,
        jsonFormat: 'hash',
        colorMode: 'indexed',
        baseName: 'hero',
      })
    );
    assert.equal(indexedJson.meta.format, 'I8');

    const analysis = analyzeGifTiming({
      frameDurationsMs: [100, 33, 12],
      timingMode: 'timeline',
      fps: 12,
      speedMultiplier: 1,
    });
    assert.deepEqual(analysis.effectiveDelaysMs, [100, 30, 20]);
    assert.equal(analysis.totalMs, 150);
    assert.equal(analysis.roundedCount, 1);
    assert.equal(analysis.clampedCount, 1);

    assert.equal(computeExportSavingsPercent(1000, 250), -75);
    assert.equal(formatSavingsLabel(1000, 250), '−75%');
    assert.equal(formatSavingsLabel(1000, 1200), '+20%');
    assert.equal(formatSavingsLabel(0, 100), null);
  });
});
