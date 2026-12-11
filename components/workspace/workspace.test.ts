import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMenuController } from '../ui/menu';
import {
  BUILT_IN_PRESETS,
  DEFAULT_LAYOUT,
  clampAllFloatingPanes,
  clampFloatingPaneRect,
  clampSlotSize,
  cloneWorkspaceLayout,
  computeNextFloatingZIndex,
  getClosedPanes,
  isPaneVisibleInWorkspace,
  normalizeFloatingPanes,
  normalizeGroupSizes,
  normalizeWorkspaceLayout,
  reorderPaneInList,
} from './workspacePresets';
import { ALL_PANE_IDS, FLOATING_SIZE_LIMITS, FloatingPane, TabMenuPayload } from './workspaceTypes';
import { DockGroup } from './DockGroup';
import { DockSlot } from './DockSlot';
import { CollapsedDockRail } from './CollapsedDockRail';
import { FloatingPanelWindow } from './FloatingPanelWindow';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { TabStrip } from '../TabStrip';
import type { WorkspaceLayoutActions } from '../../hooks/useLayout';

(globalThis as { __UI_SDK_STRICT__?: boolean }).__UI_SDK_STRICT__ = true;

const NOOP = () => {};

const stubLayoutActions = new Proxy(
  {},
  {
    get: () => NOOP,
  }
) as unknown as WorkspaceLayoutActions;

describe('workspacePresets & layout utilities', () => {
  test('every built-in preset accounts for all 6 studio panes without duplicates', () => {
    for (const preset of BUILT_IN_PRESETS) {
      const seen: string[] = [];
      for (const slotId of ['left', 'right', 'bottom'] as const) {
        for (const group of preset.slots[slotId].groups) {
          assert.ok(group.panes.length > 0, `${preset.id}.${slotId} has empty group`);
          assert.ok(
            group.panes.includes(group.activePaneId),
            `${preset.id}.${slotId}.${group.id} activePaneId must be in panes`
          );
          seen.push(...group.panes);
        }
      }
      for (const fp of preset.floatingPanes) {
        seen.push(fp.id);
      }
      assert.equal(new Set(seen).size, seen.length, `${preset.id} has duplicate panes`);
      for (const paneId of ALL_PANE_IDS) {
        assert.ok(seen.includes(paneId), `${preset.id} is missing pane ${paneId}`);
      }
    }
  });

  test('normalizeWorkspaceLayout migrates legacy format, deduplicates against floating panes, and clamps sizes', () => {
    const legacy = {
      left: { panes: ['file-tree', 'palette'], activePaneId: 'palette', visible: true, size: 999 },
      right: {
        panes: ['layers', 'history'],
        activePaneId: 'layers',
        splitActivePaneId: 'history',
        visible: true,
        size: 50,
      },
      bottom: { panes: ['timeline', 'preview'], activePaneId: 'timeline', visible: false, size: 220 },
    };

    const normalized = normalizeWorkspaceLayout(legacy, new Set(['preview']), false);
    assert.equal(normalized.left.size, 480);
    assert.equal(normalized.right.size, 180);
    assert.equal(normalized.right.groups.length, 2);
    assert.deepEqual(normalized.bottom.groups[0].panes, ['timeline']);
    assert.equal(normalized.bottom.visible, false);
  });

  test('clampSlotSize and normalizeGroupSizes enforce valid bounds', () => {
    assert.equal(clampSlotSize('left', 100), 160);
    assert.equal(clampSlotSize('left', 900), 480);
    assert.equal(clampSlotSize('bottom', undefined), 210);

    assert.deepEqual(normalizeGroupSizes([1, 3], 2), [25, 75]);
    assert.equal(normalizeGroupSizes([50], 1), undefined);
    assert.equal(normalizeGroupSizes([0, 0], 2), undefined);
  });

  test('reorderPaneInList shifts tab left/right and ignores out-of-bounds moves', () => {
    assert.deepEqual(reorderPaneInList(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
    assert.deepEqual(reorderPaneInList(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b']);
    assert.deepEqual(reorderPaneInList(['a', 'b', 'c'], 'a', -1), ['a', 'b', 'c']);
    assert.deepEqual(reorderPaneInList(['a', 'b', 'c'], 'c', 1), ['a', 'b', 'c']);
  });

  test('floating pane normalization, z-index stacking, and viewport clamping', () => {
    const raw = [
      { id: 'preview', x: 900, y: 700, width: 320, height: 340, zIndex: 42 },
      { id: 'history', x: -50, y: -20, width: 100, height: 100, shaded: true },
    ];
    const panes = normalizeFloatingPanes(raw);
    assert.equal(panes.length, 2);
    assert.equal(panes[1].width, FLOATING_SIZE_LIMITS.minWidth);
    assert.equal(panes[1].height, FLOATING_SIZE_LIMITS.minHeight);
    assert.equal(computeNextFloatingZIndex(panes), 43);

    const clamped = clampAllFloatingPanes(panes, 640, 480);
    assert.ok(clamped[0].x <= 640 - 120);
    assert.ok(clamped[0].y <= 480 - FLOATING_SIZE_LIMITS.headerHeight);
    assert.equal(clamped[1].x, 8);
    assert.equal(clamped[1].y, 8);

    const unchanged = clampFloatingPaneRect(clamped[0], 640, 480);
    assert.equal(unchanged, clamped[0]);
  });

  test('isPaneVisibleInWorkspace respects Zen / no-docks visibility modes and getClosedPanes', () => {
    const slots = cloneWorkspaceLayout(DEFAULT_LAYOUT);
    const floating: FloatingPane[] = [];

    assert.equal(isPaneVisibleInWorkspace(slots, floating, 'palette', 'full'), true);
    assert.equal(isPaneVisibleInWorkspace(slots, floating, 'file-tree', 'full'), false);
    assert.equal(isPaneVisibleInWorkspace(slots, floating, 'palette', 'no-docks'), false);
    assert.equal(isPaneVisibleInWorkspace(slots, floating, 'palette', 'canvas-only'), false);
    assert.deepEqual(getClosedPanes(slots, floating), []);

    slots.left.groups[0].panes = ['palette'];
    assert.deepEqual(getClosedPanes(slots, floating), ['file-tree']);
  });
});

describe('workspace UI SDK components SSR & accessibility contract', () => {
  test('DockGroup renders WAI-ARIA Tabs + Toolbar with unique accessible names and respects workspaceLocked', () => {
    const tabMenu = createMenuController<TabMenuPayload>();
    const unlockedHtml = renderToStaticMarkup(
      React.createElement(DockGroup, {
        slotId: 'left',
        group: { id: 'g-left-1', panes: ['file-tree', 'palette'], activePaneId: 'palette' },
        groupIndex: 0,
        groupCount: 1,
        canUnsplit: false,
        closedPanes: ['preview'],
        workspaceLocked: false,
        hasDraggedPane: false,
        hoverPosition: null,
        indicatorLeft: null,
        layoutActions: stubLayoutActions,
        tabMenu,
        onRegisterTabListRef: NOOP,
        paneContent: React.createElement('div', null, 'Palette Content'),
      })
    );

    assert.match(unlockedHtml, /role="tablist"/);
    assert.match(unlockedHtml, /aria-label="Left dock panels"/);
    assert.match(unlockedHtml, /role="tab"/);
    assert.match(unlockedHtml, /role="tabpanel"/);
    assert.match(unlockedHtml, /role="toolbar"/);
    assert.match(unlockedHtml, /aria-label="Close Palette panel"/);
    assert.match(unlockedHtml, /aria-label="Add panel to left dock"/);
    assert.match(unlockedHtml, /aria-label="Collapse left dock"/);

    const lockedHtml = renderToStaticMarkup(
      React.createElement(DockGroup, {
        slotId: 'left',
        group: { id: 'g-left-1', panes: ['file-tree', 'palette'], activePaneId: 'palette' },
        groupIndex: 0,
        groupCount: 1,
        canUnsplit: true,
        closedPanes: ['preview'],
        workspaceLocked: true,
        hasDraggedPane: false,
        hoverPosition: null,
        indicatorLeft: null,
        layoutActions: stubLayoutActions,
        tabMenu,
        onRegisterTabListRef: NOOP,
        paneContent: React.createElement('div', null, 'Palette Content'),
      })
    );

    assert.doesNotMatch(lockedHtml, /Close Palette panel/);
    assert.doesNotMatch(lockedHtml, /Add panel to left dock/);
    assert.doesNotMatch(lockedHtml, /Unsplit left dock/);
  });

  test('DockSlot renders UI SDK Resizable split with accessible separator handle and disabled state when locked', () => {
    const tabMenu = createMenuController<TabMenuPayload>();
    const splitSlot = BUILT_IN_PRESETS.find((p) => p.id === 'pixel-art')!.slots.right;

    const html = renderToStaticMarkup(
      React.createElement(DockSlot, {
        slotId: 'right',
        slot: splitSlot,
        layoutVersion: 1,
        closedPanes: [],
        workspaceLocked: true,
        hasDraggedPane: false,
        isDragOverSlot: false,
        dragOverZone: null,
        tabDropIndicator: null,
        layoutActions: stubLayoutActions,
        tabMenu,
        onRegisterTabListRef: NOOP,
        primaryPaneContent: React.createElement('div', null, 'Layers'),
        secondaryPaneContent: React.createElement('div', null, 'Preview'),
      })
    );

    assert.match(html, /data-slot="resizable"/);
    assert.match(html, /role="separator"/);
    assert.match(html, /aria-label="Resize right dock split 1"/);
    assert.match(html, /data-disabled/);
  });

  test('CollapsedDockRail renders orientation-aware toolbar with expand and per-pane restore triggers', () => {
    const leftHtml = renderToStaticMarkup(
      React.createElement(CollapsedDockRail, {
        slotId: 'left',
        slot: { ...DEFAULT_LAYOUT.left, visible: false },
        workspaceLocked: false,
        hasDraggedPane: false,
        isDragOverSlot: false,
        layoutActions: stubLayoutActions,
      })
    );

    assert.match(leftHtml, /role="toolbar"/);
    assert.match(leftHtml, /aria-orientation="vertical"/);
    assert.match(leftHtml, /aria-label="Collapsed left dock"/);
    assert.match(leftHtml, /aria-label="Expand left dock"/);
    assert.match(leftHtml, /aria-label="Open Files panel"/);
    assert.match(leftHtml, /aria-label="Open Palette panel"/);

    const bottomHtml = renderToStaticMarkup(
      React.createElement(CollapsedDockRail, {
        slotId: 'bottom',
        slot: { ...DEFAULT_LAYOUT.bottom, visible: false },
        workspaceLocked: false,
        hasDraggedPane: false,
        isDragOverSlot: false,
        layoutActions: stubLayoutActions,
      })
    );
    assert.match(bottomHtml, /aria-orientation="horizontal"/);
    assert.match(bottomHtml, /aria-label="Open Timeline panel"/);
  });

  test('FloatingPanelWindow renders accessible controls, avoids hand-rolled separators, and supports shade mode', () => {
    const pane: FloatingPane = {
      id: 'preview',
      x: 120,
      y: 80,
      width: 288,
      height: 336,
      zIndex: 45,
      shaded: false,
      lastDockSlot: 'bottom',
    };
    const stageRef = { current: null };

    const expandedHtml = renderToStaticMarkup(
      React.createElement(
        FloatingPanelWindow,
        {
          pane,
          title: 'Preview',
          icon: null,
          workspaceLocked: false,
          stageRef,
          onFocusPane: NOOP,
          onUpdateBounds: NOOP,
          onToggleShade: NOOP,
          onResetSize: NOOP,
          onDockToSlot: NOOP,
          onDragStart: NOOP,
          onDragEnd: NOOP,
          onClosePane: NOOP,
        },
        React.createElement('div', null, 'Preview Canvas Body')
      )
    );

    assert.match(expandedHtml, /aria-label="Preview floating panel"/);
    assert.match(expandedHtml, /aria-label="Shade Preview window"/);
    assert.match(expandedHtml, /aria-label="Dock Preview panel"/);
    assert.match(expandedHtml, /aria-label="Close Preview panel"/);
    assert.match(expandedHtml, /Preview Canvas Body/);
    assert.doesNotMatch(expandedHtml, /role="separator"/);

    const shadedHtml = renderToStaticMarkup(
      React.createElement(
        FloatingPanelWindow,
        {
          pane: { ...pane, shaded: true },
          title: 'Preview',
          icon: null,
          workspaceLocked: false,
          stageRef,
          onFocusPane: NOOP,
          onUpdateBounds: NOOP,
          onToggleShade: NOOP,
          onResetSize: NOOP,
          onDockToSlot: NOOP,
          onDragStart: NOOP,
          onDragEnd: NOOP,
          onClosePane: NOOP,
        },
        React.createElement('div', null, 'Preview Canvas Body')
      )
    );

    assert.match(shadedHtml, /aria-label="Expand Preview window"/);
    assert.match(shadedHtml, /data-shaded=""/);
    assert.doesNotMatch(shadedHtml, /Preview Canvas Body/);
  });

  test('WorkspaceSwitcher and TabStrip render accessible UI SDK controls', () => {
    const switcherHtml = renderToStaticMarkup(
      React.createElement(WorkspaceSwitcher, {
        activePresetId: 'animation',
        customPresets: [],
        workspaceLocked: true,
        uiVisibilityMode: 'full',
        onApplyPreset: NOOP,
        onSaveCustomPreset: () => null,
        onDeleteCustomPreset: NOOP,
        onResetWorkspace: NOOP,
        onToggleWorkspaceLocked: NOOP,
        onToggleCanvasOnlyUi: NOOP,
        onToggleDocksOnlyUi: NOOP,
      })
    );

    assert.match(switcherHtml, /aria-label="Workspace: Animation \(Locked\)"/);

    const tabStripHtml = renderToStaticMarkup(
      React.createElement(TabStrip, {
        tabs: [
          { id: 'p1', title: 'hero.ase', isDirty: true },
          { id: 'p2', title: 'tileset.png', isDirty: false },
        ],
        activeProjectId: 'p1',
        onSelectProject: NOOP,
        onCloseProject: NOOP,
        onCloseOtherProjects: NOOP,
        onCloseProjectsToRight: NOOP,
        onCloseAllProjects: NOOP,
        onReorderProjects: NOOP,
        onNewProject: NOOP,
      })
    );

    assert.match(tabStripHtml, /role="tablist"/);
    assert.match(tabStripHtml, /aria-label="Close hero\.ase"/);
    assert.match(tabStripHtml, /aria-label="Switch open project tab"/);
    assert.match(tabStripHtml, /aria-label="New Project"/);
  });
});
