import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  computeRevealScrollLeft,
  filterTabsByQuery,
  findMovedTab,
  formatTabSubtitle,
  getDuplicateTitle,
  getNextUntitledTitle,
  getPinBounds,
  getPinnedTabCount,
  getTabDisplayMeta,
  partitionPinnedTabs,
  reorderOrderWithPins,
  reorderTabsWithPins,
  splitTabFilename,
} from './tabStripUtils';
import { TabStrip } from '../TabStrip';

const NOOP = () => {};

describe('tabStripUtils', () => {
  test('splitTabFilename keeps extensions intact and handles edge cases', () => {
    assert.deepEqual(splitTabFilename('hero_walk_cycle.aseprite'), {
      base: 'hero_walk_cycle',
      ext: '.aseprite',
    });
    assert.deepEqual(splitTabFilename('tileset.png'), {
      base: 'tileset',
      ext: '.png',
    });
    assert.deepEqual(splitTabFilename('Untitled-1'), {
      base: 'Untitled-1',
      ext: '',
    });
    assert.deepEqual(splitTabFilename('.gitignore'), {
      base: '.gitignore',
      ext: '',
    });
    assert.deepEqual(splitTabFilename('trailing.'), {
      base: 'trailing.',
      ext: '',
    });
    assert.deepEqual(splitTabFilename('notes.not an ext'), {
      base: 'notes.not an ext',
      ext: '',
    });
  });

  test('getNextUntitledTitle picks lowest unused index', () => {
    assert.equal(getNextUntitledTitle([]), 'Untitled-1');
    assert.equal(getNextUntitledTitle(['Untitled-1', 'Untitled-3']), 'Untitled-2');
    assert.equal(getNextUntitledTitle(['untitled-1', 'Untitled-2']), 'Untitled-3');
    assert.equal(getNextUntitledTitle(['hero.ase', 'tiles.png']), 'Untitled-1');
  });

  test('getDuplicateTitle increments copy suffixes preserving extension', () => {
    assert.equal(getDuplicateTitle('hero.ase', ['hero.ase']), 'hero copy.ase');
    assert.equal(
      getDuplicateTitle('hero.ase', ['hero.ase', 'hero copy.ase']),
      'hero copy 2.ase'
    );
    assert.equal(
      getDuplicateTitle('Sprite', ['Sprite', 'sprite copy']),
      'Sprite copy 2'
    );
  });

  test('getTabDisplayMeta hides RGBA noise and exposes IDX/GRAY labels', () => {
    assert.deepEqual(
      getTabDisplayMeta({ id: '1', title: 'a.ase', isDirty: false, width: 32, height: 32, colorMode: 'rgba' }),
      { shortMode: null, dimsLabel: '32×32', fullModeLabel: 'RGBA' }
    );
    assert.deepEqual(
      getTabDisplayMeta({ id: '2', title: 'b.ase', isDirty: false, width: 16, height: 24, colorMode: 'indexed' }),
      { shortMode: 'IDX', dimsLabel: '16×24', fullModeLabel: 'Indexed' }
    );
    assert.deepEqual(
      getTabDisplayMeta({ id: '3', title: 'c.png', isDirty: false }),
      { shortMode: null, dimsLabel: null, fullModeLabel: null }
    );
  });

  test('pin partitioning and bounds enforce strict separation', () => {
    const list = [
      { id: 'a', isPinned: false },
      { id: 'b', isPinned: true },
      { id: 'c', isPinned: false },
      { id: 'd', isPinned: true },
    ];
    assert.equal(getPinnedTabCount(list), 2);
    const partitioned = partitionPinnedTabs(list);
    assert.deepEqual(
      partitioned.map((t) => t.id),
      ['b', 'd', 'a', 'c']
    );
    assert.deepEqual(getPinBounds(partitioned, 'b'), { min: 0, max: 1 });
    assert.deepEqual(getPinBounds(partitioned, 'a'), { min: 2, max: 3 });

    const sanitized = reorderOrderWithPins(partitioned, ['a', 'b', 'c', 'd']);
    assert.deepEqual(sanitized, ['b', 'd', 'a', 'c']);

    const clampedPinned = reorderTabsWithPins(partitioned, 'b', 3);
    assert.deepEqual(
      clampedPinned.map((t) => t.id),
      ['d', 'b', 'a', 'c']
    );

    const clampedUnpinned = reorderTabsWithPins(partitioned, 'c', 0);
    assert.deepEqual(
      clampedUnpinned.map((t) => t.id),
      ['b', 'd', 'c', 'a']
    );
  });

  test('findMovedTab identifies exact drag moves across reorder lists', () => {
    assert.equal(findMovedTab(['a', 'b', 'c'], ['a', 'b', 'c']), null);
    assert.deepEqual(findMovedTab(['a', 'b', 'c', 'd'], ['a', 'c', 'd', 'b']), {
      fromId: 'b',
      targetIndex: 3,
    });
    assert.deepEqual(findMovedTab(['a', 'b', 'c', 'd'], ['d', 'a', 'b', 'c']), {
      fromId: 'd',
      targetIndex: 0,
    });
  });

  test('filterTabsByQuery supports multi-term matching across metadata', () => {
    const sample = [
      { id: '1', title: 'hero.ase', isDirty: true, isPinned: true, width: 32, height: 32, colorMode: 'indexed' as const },
      { id: '2', title: 'ui_icons.png', isDirty: false, width: 128, height: 64, colorMode: 'rgba' as const },
      { id: '3', title: 'fog.png', isDirty: true, width: 64, height: 64, colorMode: 'rgba' as const },
    ];
    assert.deepEqual(filterTabsByQuery(sample, '').map((t) => t.id), ['1', '2', '3']);
    assert.deepEqual(filterTabsByQuery(sample, 'idx dirty').map((t) => t.id), ['1']);
    assert.deepEqual(filterTabsByQuery(sample, '128×64 saved').map((t) => t.id), ['2']);
    assert.deepEqual(filterTabsByQuery(sample, 'rgba dirty').map((t) => t.id), ['3']);
    assert.deepEqual(filterTabsByQuery(sample, 'pinned').map((t) => t.id), ['1']);
  });

  test('computeRevealScrollLeft scrolls minimally without overshooting', () => {
    assert.equal(computeRevealScrollLeft(300, 0, 40, 120, 20), null);
    assert.equal(computeRevealScrollLeft(300, 100, 50, 100, 20), 30);
    assert.equal(computeRevealScrollLeft(300, 0, 240, 120, 20), 80);
    assert.equal(computeRevealScrollLeft(0, 0, 100, 100, 20), null);
  });

  test('formatTabSubtitle builds concise unboxed metadata strings', () => {
    assert.equal(
      formatTabSubtitle({
        id: '1',
        title: 'hero.ase',
        isDirty: true,
        isPinned: true,
        width: 32,
        height: 48,
        colorMode: 'indexed',
        frameCount: 6,
      }),
      '32×48 px · Indexed · 6 frames · Pinned · Unsaved'
    );
  });
});

describe('TabStrip SSR strict contract', () => {
  test('renders pinned, dirty, indexed, and unpinned tabs cleanly under strict mode', () => {
    const prevStrict = (globalThis as any).__UI_SDK_STRICT__;
    (globalThis as any).__UI_SDK_STRICT__ = true;
    try {
      const html = renderToStaticMarkup(
        React.createElement(TabStrip, {
          tabs: [
            {
              id: 'pin1',
              title: 'sheet.aseprite',
              isDirty: false,
              isPinned: true,
              width: 128,
              height: 64,
              colorMode: 'indexed',
              frameCount: 4,
            },
            {
              id: 'p1',
              title: 'hero.ase',
              isDirty: true,
              width: 32,
              height: 32,
              colorMode: 'indexed',
              frameCount: 2,
            },
            {
              id: 'p2',
              title: 'background_layer.png',
              isDirty: false,
              width: 320,
              height: 180,
              colorMode: 'rgba',
            },
          ],
          activeProjectId: 'p1',
          onSelectProject: NOOP,
          onCloseProject: NOOP,
          onCloseOtherProjects: NOOP,
          onCloseProjectsToRight: NOOP,
          onCloseSavedProjects: NOOP,
          onCloseAllProjects: NOOP,
          onDuplicateProject: NOOP,
          onRenameProject: NOOP,
          onTogglePinProject: NOOP,
          onReorderProjects: NOOP,
          onSaveProject: NOOP,
          onOpenSpriteProperties: NOOP,
          onNewProject: NOOP,
          newProjectShortcut: 'Alt+T',
          closeTabShortcut: 'Alt+W',
        })
      );

      assert.match(html, /role="tablist"/);
      assert.match(html, /aria-label="Home"/);
      assert.match(html, /aria-label="Unpin sheet\.aseprite"/);
      assert.match(html, /aria-label="Close hero\.ase"/);
      assert.match(html, /aria-label="Close background_layer\.png"/);
      assert.match(html, /aria-label="Switch open project tab"/);
      assert.match(html, /aria-label="New Project"/);
      assert.match(html, /IDX/);
      assert.match(html, /\.aseprite/);
      const tabButtons = [...html.matchAll(/<button[^>]*role="tab"[^>]*>([\s\S]*?)<\/button>/g)].map(
        (m) => m[1]
      );
      const rgbaTabBtn = tabButtons.find((content) => content.includes('background_layer'));
      assert.ok(rgbaTabBtn, 'expected background_layer tab button');
      assert.doesNotMatch(rgbaTabBtn, /RGBA/);
      assert.match(html, /320×180 px · RGBA/);
    } finally {
      (globalThis as any).__UI_SDK_STRICT__ = prevStrict;
    }
  });
});
