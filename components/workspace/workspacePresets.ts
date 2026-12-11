import {
  ALL_PANE_IDS,
  DOCK_SLOTS,
  DockSlotId,
  FLOATING_SIZE_LIMITS,
  FloatingPane,
  PaneGroup,
  SLOT_SIZE_LIMITS,
  SlotState,
  UiVisibilityMode,
  WorkspaceLayout,
  WorkspacePreset,
} from './workspaceTypes';

export const DEFAULT_PRESET_ID = 'studio-default';

export const BUILT_IN_PRESETS: readonly WorkspacePreset[] = [
  {
    id: 'studio-default',
    name: 'Studio Default',
    description: 'Balanced layout with Palette, Layers, and Timeline docked.',
    builtIn: true,
    slots: {
      left: {
        groups: [{ id: 'g-left-1', panes: ['file-tree', 'palette'], activePaneId: 'palette' }],
        splitDirection: 'vertical',
        visible: true,
        size: 224,
      },
      right: {
        groups: [{ id: 'g-right-1', panes: ['layers', 'history'], activePaneId: 'layers' }],
        splitDirection: 'vertical',
        visible: true,
        size: 264,
      },
      bottom: {
        groups: [{ id: 'g-bottom-1', panes: ['timeline', 'preview'], activePaneId: 'timeline' }],
        splitDirection: 'horizontal',
        visible: true,
        size: 210,
      },
    },
    floatingPanes: [],
  },
  {
    id: 'pixel-art',
    name: 'Pixel Art',
    description: 'Maximizes canvas height with Palette left and split Layers + Preview right.',
    builtIn: true,
    slots: {
      left: {
        groups: [{ id: 'g-left-1', panes: ['palette', 'file-tree'], activePaneId: 'palette' }],
        splitDirection: 'vertical',
        visible: true,
        size: 220,
      },
      right: {
        groups: [
          { id: 'g-right-1', panes: ['layers'], activePaneId: 'layers' },
          { id: 'g-right-2', panes: ['preview', 'history'], activePaneId: 'preview' },
        ],
        splitDirection: 'vertical',
        groupSizes: [60, 40],
        visible: true,
        size: 272,
      },
      bottom: {
        groups: [{ id: 'g-bottom-1', panes: ['timeline'], activePaneId: 'timeline' }],
        splitDirection: 'horizontal',
        visible: false,
        size: 196,
      },
    },
    floatingPanes: [],
  },
  {
    id: 'animation',
    name: 'Animation',
    description: 'Wide Timeline paired side-by-side with live Preview in the bottom dock.',
    builtIn: true,
    slots: {
      left: {
        groups: [{ id: 'g-left-1', panes: ['palette', 'file-tree'], activePaneId: 'palette' }],
        splitDirection: 'vertical',
        visible: true,
        size: 208,
      },
      right: {
        groups: [{ id: 'g-right-1', panes: ['layers', 'history'], activePaneId: 'layers' }],
        splitDirection: 'vertical',
        visible: true,
        size: 256,
      },
      bottom: {
        groups: [
          { id: 'g-bottom-1', panes: ['timeline'], activePaneId: 'timeline' },
          { id: 'g-bottom-2', panes: ['preview'], activePaneId: 'preview' },
        ],
        splitDirection: 'horizontal',
        groupSizes: [72, 28],
        visible: true,
        size: 248,
      },
    },
    floatingPanes: [],
  },
  {
    id: 'compact-focus',
    name: 'Focus Canvas',
    description: 'Collapsed side and bottom rails with Layers docked for distraction-free drawing.',
    builtIn: true,
    slots: {
      left: {
        groups: [{ id: 'g-left-1', panes: ['palette', 'file-tree'], activePaneId: 'palette' }],
        splitDirection: 'vertical',
        visible: false,
        size: 216,
      },
      right: {
        groups: [
          { id: 'g-right-1', panes: ['layers', 'history', 'preview'], activePaneId: 'layers' },
        ],
        splitDirection: 'vertical',
        visible: true,
        size: 244,
      },
      bottom: {
        groups: [{ id: 'g-bottom-1', panes: ['timeline'], activePaneId: 'timeline' }],
        splitDirection: 'horizontal',
        visible: false,
        size: 196,
      },
    },
    floatingPanes: [],
  },
];

export const DEFAULT_LAYOUT: WorkspaceLayout = BUILT_IN_PRESETS[0].slots;

export function getDefaultSlotForPane(paneId: string): DockSlotId {
  if (paneId === 'file-tree' || paneId === 'palette') return 'left';
  if (paneId === 'layers' || paneId === 'history') return 'right';
  return 'bottom';
}

export function clampSlotSize(slotId: DockSlotId, size: number | undefined): number {
  const bounds = SLOT_SIZE_LIMITS[slotId];
  if (typeof size !== 'number' || !Number.isFinite(size)) return bounds.defaultSize;
  return Math.round(Math.max(bounds.min, Math.min(bounds.max, size)));
}

export function cloneSlotState(slot: SlotState): SlotState {
  return {
    groups: slot.groups.map((g) => ({
      id: g.id,
      panes: [...g.panes],
      activePaneId: g.activePaneId,
    })),
    splitDirection: slot.splitDirection,
    ...(slot.groupSizes ? { groupSizes: [...slot.groupSizes] } : {}),
    visible: slot.visible,
    size: slot.size,
  };
}

export function cloneWorkspaceLayout(layout: WorkspaceLayout): WorkspaceLayout {
  return {
    left: cloneSlotState(layout.left),
    right: cloneSlotState(layout.right),
    bottom: cloneSlotState(layout.bottom),
  };
}

export function cloneFloatingPanes(panes: FloatingPane[]): FloatingPane[] {
  return panes.map((p) => ({ ...p }));
}

export function normalizeGroupSizes(
  groupSizes: unknown,
  groupCount: number
): number[] | undefined {
  if (groupCount <= 1) return undefined;
  if (!Array.isArray(groupSizes) || groupSizes.length !== groupCount) return undefined;
  const nums = groupSizes.map((n) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0));
  const sum = nums.reduce((a, b) => a + b, 0);
  if (sum <= 0) return undefined;
  return nums.map((n) => Math.round((n / sum) * 1000) / 10);
}

export function normalizeSlot(slotData: unknown, slotId: DockSlotId): SlotState {
  const fallback = cloneSlotState(DEFAULT_LAYOUT[slotId]);
  if (!slotData || typeof slotData !== 'object') return fallback;
  const data = slotData as Record<string, unknown>;

  if (Array.isArray(data.groups)) {
    const validGroups: PaneGroup[] = data.groups
      .map((raw, i) => {
        const g = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        const panes = Array.isArray(g.panes)
          ? Array.from(new Set(g.panes.filter((p): p is string => typeof p === 'string')))
          : [];
        const active =
          typeof g.activePaneId === 'string' && panes.includes(g.activePaneId)
            ? g.activePaneId
            : panes[0] || '';
        return {
          id: typeof g.id === 'string' && g.id ? g.id : `g-${slotId}-${i + 1}`,
          panes,
          activePaneId: active,
        };
      })
      .filter((g) => g.panes.length > 0);

    const groupSizes = normalizeGroupSizes(data.groupSizes, validGroups.length);

    return {
      groups: validGroups,
      splitDirection: data.splitDirection === 'horizontal' ? 'horizontal' : 'vertical',
      ...(groupSizes ? { groupSizes } : {}),
      visible: validGroups.length > 0 ? Boolean(data.visible ?? true) : false,
      size: clampSlotSize(slotId, typeof data.size === 'number' ? data.size : undefined),
    };
  }

  // Legacy layout format fallback (panes + activePaneId)
  const legacyPanes = Array.isArray(data.panes)
    ? data.panes.filter((p): p is string => typeof p === 'string')
    : [];
  const activePaneId =
    typeof data.activePaneId === 'string' && legacyPanes.includes(data.activePaneId)
      ? data.activePaneId
      : legacyPanes[0] || '';
  const splitActivePaneId =
    typeof data.splitActivePaneId === 'string' ? data.splitActivePaneId : undefined;

  if (
    splitActivePaneId &&
    legacyPanes.includes(splitActivePaneId) &&
    splitActivePaneId !== activePaneId
  ) {
    const mainPanes = legacyPanes.filter((p) => p !== splitActivePaneId);
    return {
      groups: [
        {
          id: `g-${slotId}-1`,
          panes: mainPanes.length > 0 ? mainPanes : [activePaneId],
          activePaneId,
        },
        {
          id: `g-${slotId}-2`,
          panes: [splitActivePaneId],
          activePaneId: splitActivePaneId,
        },
      ],
      splitDirection: 'vertical',
      visible: Boolean(data.visible ?? true),
      size: clampSlotSize(slotId, typeof data.size === 'number' ? data.size : undefined),
    };
  }

  const panes = legacyPanes.length > 0 ? legacyPanes : fallback.groups[0].panes;
  return {
    groups: [
      {
        id: `g-${slotId}-1`,
        panes,
        activePaneId: activePaneId || panes[0] || fallback.groups[0].activePaneId,
      },
    ],
    splitDirection: fallback.splitDirection,
    visible: Boolean(data.visible ?? true),
    size: clampSlotSize(slotId, typeof data.size === 'number' ? data.size : undefined),
  };
}

export function normalizeWorkspaceLayout(
  raw: unknown,
  floatingIds: ReadonlySet<string> = new Set(),
  ensureAllPanesPresent = false
): WorkspaceLayout {
  if (!raw || typeof raw !== 'object') return cloneWorkspaceLayout(DEFAULT_LAYOUT);
  const parsed = raw as Record<string, unknown>;
  if (!parsed.left && !parsed.right && !parsed.bottom) {
    return cloneWorkspaceLayout(DEFAULT_LAYOUT);
  }

  const left = normalizeSlot(parsed.left, 'left');
  const right = normalizeSlot(parsed.right, 'right');
  const bottom = normalizeSlot(parsed.bottom, 'bottom');

  const seen = new Set<string>(floatingIds);
  const dedupeSlot = (slot: SlotState): SlotState => {
    const groups = slot.groups
      .map((g) => {
        const panes = g.panes.filter((p) => {
          if (seen.has(p)) return false;
          seen.add(p);
          return true;
        });
        return {
          ...g,
          panes,
          activePaneId: panes.includes(g.activePaneId) ? g.activePaneId : panes[0] || '',
        };
      })
      .filter((g) => g.panes.length > 0);
    return {
      ...slot,
      groups,
      groupSizes: normalizeGroupSizes(slot.groupSizes, groups.length),
      visible: groups.length > 0 ? slot.visible : false,
    };
  };

  const result: WorkspaceLayout = {
    left: dedupeSlot(left),
    right: dedupeSlot(right),
    bottom: dedupeSlot(bottom),
  };

  if (ensureAllPanesPresent) {
    for (const paneId of ALL_PANE_IDS) {
      if (seen.has(paneId)) continue;
      const targetSlotId = getDefaultSlotForPane(paneId);
      const targetSlot = result[targetSlotId];
      if (targetSlot.groups.length > 0) {
        targetSlot.groups[0].panes.push(paneId);
      } else {
        targetSlot.groups.push({
          id: `g-${targetSlotId}-1`,
          panes: [paneId],
          activePaneId: paneId,
        });
      }
      seen.add(paneId);
    }
  }

  return result;
}

export function normalizeFloatingPanes(raw: unknown): FloatingPane[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const normalized: FloatingPane[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id !== 'string' || !obj.id || seen.has(obj.id)) continue;
    seen.add(obj.id);
    const width =
      typeof obj.width === 'number' && Number.isFinite(obj.width)
        ? Math.max(FLOATING_SIZE_LIMITS.minWidth, Math.min(FLOATING_SIZE_LIMITS.maxWidth, obj.width))
        : FLOATING_SIZE_LIMITS.defaultWidth;
    const height =
      typeof obj.height === 'number' && Number.isFinite(obj.height)
        ? Math.max(FLOATING_SIZE_LIMITS.minHeight, Math.min(FLOATING_SIZE_LIMITS.maxHeight, obj.height))
        : FLOATING_SIZE_LIMITS.defaultHeight;
    const x = typeof obj.x === 'number' && Number.isFinite(obj.x) ? obj.x : 120 + i * 24;
    const y = typeof obj.y === 'number' && Number.isFinite(obj.y) ? obj.y : 80 + i * 24;
    const zIndex =
      typeof obj.zIndex === 'number' && Number.isFinite(obj.zIndex)
        ? obj.zIndex
        : FLOATING_SIZE_LIMITS.baseZIndex + i;
    const lastDockSlot: DockSlotId =
      obj.lastDockSlot === 'left' || obj.lastDockSlot === 'right' || obj.lastDockSlot === 'bottom'
        ? obj.lastDockSlot
        : getDefaultSlotForPane(obj.id);

    normalized.push({
      id: obj.id,
      x,
      y,
      width,
      height,
      zIndex,
      shaded: Boolean(obj.shaded),
      lastDockSlot,
    });
  }

  return normalized;
}

export function computeNextFloatingZIndex(panes: readonly FloatingPane[]): number {
  let maxZ: number = FLOATING_SIZE_LIMITS.baseZIndex;
  for (const p of panes) {
    if (p.zIndex > maxZ) maxZ = p.zIndex;
  }
  return maxZ + 1;
}

export function clampFloatingPaneRect(
  pane: FloatingPane,
  containerWidth: number,
  containerHeight: number
): FloatingPane {
  const safeW = Math.max(FLOATING_SIZE_LIMITS.minWidth + 16, containerWidth);
  const safeH = Math.max(FLOATING_SIZE_LIMITS.minHeight + 16, containerHeight);

  const width = Math.round(
    Math.max(
      FLOATING_SIZE_LIMITS.minWidth,
      Math.min(FLOATING_SIZE_LIMITS.maxWidth, safeW - 16, pane.width)
    )
  );
  const height = Math.round(
    Math.max(
      FLOATING_SIZE_LIMITS.minHeight,
      Math.min(FLOATING_SIZE_LIMITS.maxHeight, safeH - 16, pane.height)
    )
  );

  const visibleHeight = pane.shaded ? FLOATING_SIZE_LIMITS.headerHeight : height;
  const maxX = Math.max(8, safeW - Math.min(width, 120));
  const maxY = Math.max(8, safeH - Math.min(visibleHeight, FLOATING_SIZE_LIMITS.headerHeight + 12));

  const x = Math.round(Math.max(8, Math.min(maxX, pane.x)));
  const y = Math.round(Math.max(8, Math.min(maxY, pane.y)));

  if (x === pane.x && y === pane.y && width === pane.width && height === pane.height) {
    return pane;
  }
  return { ...pane, x, y, width, height };
}

export function clampAllFloatingPanes(
  panes: readonly FloatingPane[],
  containerWidth: number,
  containerHeight: number
): FloatingPane[] {
  let changed = false;
  const next = panes.map((pane) => {
    const clamped = clampFloatingPaneRect(pane, containerWidth, containerHeight);
    if (clamped !== pane) changed = true;
    return clamped;
  });
  return changed ? next : (panes as FloatingPane[]);
}

export function reorderPaneInList(
  panes: readonly string[],
  paneId: string,
  delta: -1 | 1
): string[] {
  const idx = panes.indexOf(paneId);
  if (idx === -1) return [...panes];
  const targetIdx = idx + delta;
  if (targetIdx < 0 || targetIdx >= panes.length) return [...panes];
  const next = [...panes];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return next;
}

export function isPaneVisibleInWorkspace(
  slots: WorkspaceLayout,
  floatingPanes: readonly FloatingPane[],
  paneId: string,
  uiVisibilityMode: UiVisibilityMode = 'full'
): boolean {
  if (uiVisibilityMode !== 'full') return false;
  if (floatingPanes.some((fp) => fp.id === paneId)) return true;
  return DOCK_SLOTS.some((slotId) => {
    const slot = slots[slotId];
    return slot.visible && slot.groups.some((g) => g.activePaneId === paneId);
  });
}

export function getClosedPanes(
  slots: WorkspaceLayout,
  floatingPanes: readonly FloatingPane[]
): string[] {
  const openSet = new Set<string>();
  for (const slotId of DOCK_SLOTS) {
    for (const group of slots[slotId].groups) {
      for (const p of group.panes) openSet.add(p);
    }
  }
  for (const fp of floatingPanes) openSet.add(fp.id);
  return ALL_PANE_IDS.filter((p) => !openSet.has(p));
}

export function findPresetById(
  presetId: string,
  customPresets: readonly WorkspacePreset[]
): WorkspacePreset | undefined {
  return (
    BUILT_IN_PRESETS.find((p) => p.id === presetId) ??
    customPresets.find((p) => p.id === presetId)
  );
}
