import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BUILT_IN_PRESETS,
  DEFAULT_LAYOUT,
  DEFAULT_PRESET_ID,
  clampAllFloatingPanes,
  clampFloatingPaneRect,
  clampSlotSize,
  cloneFloatingPanes,
  cloneWorkspaceLayout,
  computeNextFloatingZIndex,
  findPresetById,
  getDefaultSlotForPane,
  normalizeFloatingPanes,
  normalizeGroupSizes,
  normalizeWorkspaceLayout,
  reorderPaneInList,
} from '../components/workspace/workspacePresets';
import {
  DOCK_SLOTS,
  DockSlotId,
  DragOverZone,
  DragZonePosition,
  FLOATING_SIZE_LIMITS,
  FloatingPane,
  PaneGroup,
  SlotState,
  SplitDirection,
  UiVisibilityMode,
  WorkspaceLayout,
  WorkspacePreset,
} from '../components/workspace/workspaceTypes';

export type {
  DockSlotId,
  DragOverZone,
  DragZonePosition,
  FloatingPane,
  PaneGroup,
  SlotState,
  SplitDirection,
  UiVisibilityMode,
  WorkspaceLayout,
  WorkspacePreset,
};

const LAYOUT_STORAGE_KEY = 'pixelforge_studio_layout_v3';
const FLOATING_STORAGE_KEY = 'pixelforge_studio_floating_panes_v3';
const PRESETS_STORAGE_KEY = 'pixelforge_studio_custom_presets_v1';
const META_STORAGE_KEY = 'pixelforge_studio_workspace_meta_v1';

interface WorkspaceMeta {
  activePresetId: string;
  workspaceLocked: boolean;
}

function safeReadJson(key: string): unknown {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function loadInitialFloatingPanes(): FloatingPane[] {
  const saved = safeReadJson(FLOATING_STORAGE_KEY);
  const panes = normalizeFloatingPanes(saved);
  // Migrate any legacy per-pane floating sizes into unified FloatingPane state once
  return panes.map((pane) => {
    const legacyRaw = safeReadJson(`floating_pane_size_${pane.id}`);
    if (legacyRaw && typeof legacyRaw === 'object') {
      const legacy = legacyRaw as Record<string, unknown>;
      const w = typeof legacy.width === 'number' ? legacy.width : pane.width;
      const h = typeof legacy.height === 'number' ? legacy.height : pane.height;
      return {
        ...pane,
        width: Math.max(FLOATING_SIZE_LIMITS.minWidth, Math.min(FLOATING_SIZE_LIMITS.maxWidth, w)),
        height: Math.max(FLOATING_SIZE_LIMITS.minHeight, Math.min(FLOATING_SIZE_LIMITS.maxHeight, h)),
      };
    }
    return pane;
  });
}

function loadInitialSlots(initialFloating: readonly FloatingPane[]): WorkspaceLayout {
  const saved = safeReadJson(LAYOUT_STORAGE_KEY);
  if (!saved) return cloneWorkspaceLayout(DEFAULT_LAYOUT);
  const floatingIds = new Set(initialFloating.map((p) => p.id));
  return normalizeWorkspaceLayout(saved, floatingIds, true);
}

function loadInitialCustomPresets(): WorkspacePreset[] {
  const saved = safeReadJson(PRESETS_STORAGE_KEY);
  if (!Array.isArray(saved)) return [];
  const valid: WorkspacePreset[] = [];
  for (const raw of saved) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    if (typeof obj.id !== 'string' || !obj.id || typeof obj.name !== 'string' || !obj.name.trim()) {
      continue;
    }
    const floatingPanes = normalizeFloatingPanes(obj.floatingPanes);
    const floatingIds = new Set(floatingPanes.map((p) => p.id));
    valid.push({
      id: obj.id,
      name: obj.name.trim(),
      description: typeof obj.description === 'string' ? obj.description : 'Custom workspace preset',
      builtIn: false,
      slots: normalizeWorkspaceLayout(obj.slots, floatingIds, false),
      floatingPanes,
    });
  }
  return valid;
}

function loadInitialMeta(): WorkspaceMeta {
  const saved = safeReadJson(META_STORAGE_KEY);
  if (saved && typeof saved === 'object') {
    const obj = saved as Record<string, unknown>;
    return {
      activePresetId:
        typeof obj.activePresetId === 'string' && obj.activePresetId
          ? obj.activePresetId
          : DEFAULT_PRESET_ID,
      workspaceLocked: Boolean(obj.workspaceLocked),
    };
  }
  return { activePresetId: DEFAULT_PRESET_ID, workspaceLocked: false };
}

export function useLayout() {
  const [floatingPanes, setFloatingPanes] = useState<FloatingPane[]>(loadInitialFloatingPanes);
  const [slots, setSlots] = useState<WorkspaceLayout>(() => loadInitialSlots(floatingPanes));
  const [customPresets, setCustomPresets] = useState<WorkspacePreset[]>(loadInitialCustomPresets);
  const [meta, setMeta] = useState<WorkspaceMeta>(loadInitialMeta);
  const [uiVisibilityMode, setUiVisibilityMode] = useState<UiVisibilityMode>('full');
  const [layoutVersion, setLayoutVersion] = useState(0);

  const [draggedPane, setDraggedPane] = useState<{
    paneId: string;
    sourceSlot: string;
    sourceGroupId?: string;
  } | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<string | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<{
    slotId: string;
    groupId?: string;
    index: number;
  } | null>(null);
  const [dragOverZone, setDragOverZone] = useState<DragOverZone | null>(null);

  useEffect(() => {
    safeWriteJson(LAYOUT_STORAGE_KEY, slots);
  }, [slots]);

  useEffect(() => {
    safeWriteJson(FLOATING_STORAGE_KEY, floatingPanes);
  }, [floatingPanes]);

  useEffect(() => {
    safeWriteJson(PRESETS_STORAGE_KEY, customPresets);
  }, [customPresets]);

  useEffect(() => {
    safeWriteJson(META_STORAGE_KEY, meta);
  }, [meta]);

  const layoutStateRef = useRef({
    slots,
    floatingPanes,
    customPresets,
    meta,
    uiVisibilityMode,
    draggedPane,
    dragOverSlot,
    dragOverIndex,
    dragOverZone,
  });
  useLayoutEffect(() => {
    layoutStateRef.current = {
      slots,
      floatingPanes,
      customPresets,
      meta,
      uiVisibilityMode,
      draggedPane,
      dragOverSlot,
      dragOverIndex,
      dragOverZone,
    };
  });

  const allPresets: WorkspacePreset[] = [...BUILT_IN_PRESETS, ...customPresets];

  const focusOrOpenPane = (paneId: string) => {
    if (layoutStateRef.current.uiVisibilityMode !== 'full') {
      setUiVisibilityMode('full');
    }

    const existingFloat = layoutStateRef.current.floatingPanes.find((p) => p.id === paneId);
    if (existingFloat) {
      setFloatingPanes((curr) => {
        const nextZ = computeNextFloatingZIndex(curr);
        return curr.map((p) => (p.id === paneId ? { ...p, zIndex: nextZ, shaded: false } : p));
      });
      return;
    }

    setSlots((curr) => {
      for (const slotKey of DOCK_SLOTS) {
        const slot = curr[slotKey];
        for (const group of slot.groups) {
          if (group.panes.includes(paneId)) {
            const updatedGroups = slot.groups.map((g) =>
              g.id === group.id ? { ...g, activePaneId: paneId } : g
            );
            return {
              ...curr,
              [slotKey]: { ...slot, groups: updatedGroups, visible: true },
            };
          }
        }
      }

      const defaultSlotId = getDefaultSlotForPane(paneId);
      const slot = curr[defaultSlotId];
      if (slot.groups.length > 0) {
        const updatedGroups = slot.groups.map((g, idx) =>
          idx === 0
            ? { ...g, panes: Array.from(new Set([...g.panes, paneId])), activePaneId: paneId }
            : g
        );
        return {
          ...curr,
          [defaultSlotId]: { ...slot, groups: updatedGroups, visible: true },
        };
      }
      return {
        ...curr,
        [defaultSlotId]: {
          ...slot,
          groups: [{ id: `g-${defaultSlotId}-1`, panes: [paneId], activePaneId: paneId }],
          visible: true,
        },
      };
    });
  };

  const togglePaneVisibility = (paneId: string) => {
    if (layoutStateRef.current.uiVisibilityMode !== 'full') {
      setUiVisibilityMode('full');
      focusOrOpenPane(paneId);
      return;
    }

    const isFloating = layoutStateRef.current.floatingPanes.some((p) => p.id === paneId);
    if (isFloating) {
      setFloatingPanes((curr) => curr.filter((p) => p.id !== paneId));
      return;
    }

    setSlots((curr) => {
      let foundSlotId: DockSlotId | null = null;
      let foundGroup: PaneGroup | null = null;

      for (const slotKey of DOCK_SLOTS) {
        for (const group of curr[slotKey].groups) {
          if (group.panes.includes(paneId)) {
            foundSlotId = slotKey;
            foundGroup = group;
            break;
          }
        }
        if (foundSlotId) break;
      }

      if (foundSlotId && foundGroup) {
        const slot = curr[foundSlotId];
        if (foundGroup.activePaneId === paneId && slot.visible) {
          return {
            ...curr,
            [foundSlotId]: { ...slot, visible: false },
          };
        }
        const updatedGroups = slot.groups.map((g) =>
          g.id === foundGroup!.id ? { ...g, activePaneId: paneId } : g
        );
        return {
          ...curr,
          [foundSlotId]: { ...slot, groups: updatedGroups, visible: true },
        };
      }

      const defaultSlotId = getDefaultSlotForPane(paneId);
      const slot = curr[defaultSlotId];
      const targetGroup = slot.groups[0];

      if (targetGroup) {
        const updatedGroups = slot.groups.map((g, idx) =>
          idx === 0
            ? { ...g, panes: Array.from(new Set([...g.panes, paneId])), activePaneId: paneId }
            : g
        );
        return {
          ...curr,
          [defaultSlotId]: { ...slot, groups: updatedGroups, visible: true },
        };
      }

      return {
        ...curr,
        [defaultSlotId]: {
          ...slot,
          groups: [{ id: `g-${defaultSlotId}-1`, panes: [paneId], activePaneId: paneId }],
          visible: true,
        },
      };
    });
  };

  const handleDragStart = (
    e: React.DragEvent,
    paneId: string,
    sourceSlot: string,
    sourceGroupId?: string
  ) => {
    if (layoutStateRef.current.meta.workspaceLocked) {
      e.preventDefault();
      return;
    }
    setDraggedPane({ paneId, sourceSlot, sourceGroupId });
    e.dataTransfer.setData('text/plain', paneId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, slotId: string) => {
    const cur = layoutStateRef.current;
    if (!cur.draggedPane || cur.meta.workspaceLocked) return;
    e.preventDefault();
    if (cur.dragOverSlot !== slotId) setDragOverSlot(slotId);
  };

  const handleDragOverBody = (slotId: string, groupId: string, position: DragZonePosition) => {
    const cur = layoutStateRef.current;
    if (!cur.draggedPane || cur.meta.workspaceLocked) return;
    if (cur.dragOverSlot !== slotId) setDragOverSlot(slotId);

    if (
      !cur.dragOverZone ||
      cur.dragOverZone.slotId !== slotId ||
      cur.dragOverZone.groupId !== groupId ||
      cur.dragOverZone.position !== position
    ) {
      setDragOverZone({ slotId, groupId, position });
    }

    if (cur.dragOverIndex !== null) {
      setDragOverIndex(null);
    }
  };

  const handleDragOverTabBar = (e: React.DragEvent, slotId: string, groupId: string) => {
    const cur = layoutStateRef.current;
    if (!cur.draggedPane || cur.meta.workspaceLocked) return;
    e.preventDefault();
    if (cur.dragOverSlot !== slotId) setDragOverSlot(slotId);

    if (
      !cur.dragOverZone ||
      cur.dragOverZone.slotId !== slotId ||
      cur.dragOverZone.groupId !== groupId ||
      cur.dragOverZone.position !== 'tab-bar'
    ) {
      setDragOverZone({ slotId, groupId, position: 'tab-bar' });
    }

    const slot = cur.slots[slotId as DockSlotId];
    const group = slot?.groups.find((g) => g.id === groupId);
    const count = group?.panes.length || 0;

    if (
      !cur.dragOverIndex ||
      cur.dragOverIndex.slotId !== slotId ||
      cur.dragOverIndex.groupId !== groupId ||
      cur.dragOverIndex.index !== count
    ) {
      setDragOverIndex({ slotId, groupId, index: count });
    }
  };

  const handleDragOverTab = (
    e: React.DragEvent,
    _paneId: string,
    slotId: string,
    groupId: string,
    index: number
  ) => {
    const cur = layoutStateRef.current;
    if (!cur.draggedPane || cur.meta.workspaceLocked) return;
    e.preventDefault();
    e.stopPropagation();
    if (cur.dragOverSlot !== slotId) setDragOverSlot(slotId);

    if (
      !cur.dragOverZone ||
      cur.dragOverZone.slotId !== slotId ||
      cur.dragOverZone.groupId !== groupId ||
      cur.dragOverZone.position !== 'tab-bar'
    ) {
      setDragOverZone({ slotId, groupId, position: 'tab-bar' });
    }

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const midX = rect.left + rect.width / 2;
    const targetIndex = e.clientX < midX ? index : index + 1;

    if (
      !cur.dragOverIndex ||
      cur.dragOverIndex.slotId !== slotId ||
      cur.dragOverIndex.groupId !== groupId ||
      cur.dragOverIndex.index !== targetIndex
    ) {
      setDragOverIndex({ slotId, groupId, index: targetIndex });
    }
  };

  const handleDragEnd = () => {
    setDraggedPane(null);
    setDragOverSlot(null);
    setDragOverIndex(null);
    setDragOverZone(null);
  };

  const clearDragOverState = () => {
    setDragOverSlot(null);
    setDragOverIndex(null);
    setDragOverZone(null);
  };

  const handleSelectTab = (slotId: DockSlotId, groupId: string, paneId: string) => {
    setSlots((curr) => {
      const slot = curr[slotId];
      if (!slot) return curr;
      const updatedGroups = slot.groups.map((g) =>
        g.id === groupId ? { ...g, activePaneId: paneId } : g
      );
      return {
        ...curr,
        [slotId]: { ...slot, groups: updatedGroups, visible: true },
      };
    });
  };

  const reorderPaneInGroup = (
    slotId: DockSlotId,
    groupId: string,
    paneId: string,
    delta: -1 | 1
  ) => {
    if (layoutStateRef.current.meta.workspaceLocked) return;
    setSlots((curr) => {
      const slot = curr[slotId];
      if (!slot) return curr;
      const updatedGroups = slot.groups.map((g) =>
        g.id === groupId ? { ...g, panes: reorderPaneInList(g.panes, paneId, delta) } : g
      );
      return {
        ...curr,
        [slotId]: { ...slot, groups: updatedGroups },
      };
    });
  };

  const splitGroup = (
    slotId: DockSlotId,
    groupId: string,
    paneId: string,
    direction: SplitDirection
  ) => {
    if (layoutStateRef.current.meta.workspaceLocked) return;
    setSlots((curr) => {
      const slot = curr[slotId];
      if (!slot) return curr;

      const groupIdx = slot.groups.findIndex((g) => g.id === groupId);
      if (groupIdx === -1) return curr;

      const sourceGroup = slot.groups[groupIdx];
      const remainingPanes = sourceGroup.panes.filter((p) => p !== paneId);

      const updatedGroups = [...slot.groups];

      if (remainingPanes.length === 0) {
        if (slot.groups.length > 1) {
          return {
            ...curr,
            [slotId]: { ...slot, splitDirection: direction },
          };
        }
        return curr;
      }

      updatedGroups[groupIdx] = {
        ...sourceGroup,
        panes: remainingPanes,
        activePaneId:
          sourceGroup.activePaneId === paneId ? remainingPanes[0] : sourceGroup.activePaneId,
      };

      const newGroup: PaneGroup = {
        id: `g-${slotId}-${Date.now()}`,
        panes: [paneId],
        activePaneId: paneId,
      };

      updatedGroups.splice(groupIdx + 1, 0, newGroup);

      return {
        ...curr,
        [slotId]: {
          ...slot,
          groups: updatedGroups,
          groupSizes: undefined,
          splitDirection: direction,
          visible: true,
        },
      };
    });
  };

  const unsplitSlot = (slotId: DockSlotId) => {
    if (layoutStateRef.current.meta.workspaceLocked) return;
    setSlots((curr) => {
      const slot = curr[slotId];
      if (!slot || slot.groups.length <= 1) return curr;

      const allPanes = Array.from(new Set<string>(slot.groups.flatMap((g) => g.panes)));
      const activePaneId = slot.groups[0]?.activePaneId || allPanes[0] || '';

      const mergedGroup: PaneGroup = {
        id: slot.groups[0]?.id || `g-${slotId}-merged`,
        panes: allPanes,
        activePaneId,
      };

      return {
        ...curr,
        [slotId]: {
          ...slot,
          groups: [mergedGroup],
          groupSizes: undefined,
          visible: true,
        },
      };
    });
  };

  const handleClosePane = (paneId: string) => {
    if (layoutStateRef.current.meta.workspaceLocked) return;
    setFloatingPanes((curr) => curr.filter((p) => p.id !== paneId));

    setSlots((curr) => {
      const updated = { ...curr };
      for (const slotKey of DOCK_SLOTS) {
        const slot = updated[slotKey];
        let changed = false;

        const updatedGroups = slot.groups
          .map((group) => {
            if (group.panes.includes(paneId)) {
              changed = true;
              const remaining = group.panes.filter((p) => p !== paneId);
              return {
                ...group,
                panes: remaining,
                activePaneId:
                  group.activePaneId === paneId ? remaining[0] || '' : group.activePaneId,
              };
            }
            return group;
          })
          .filter((group) => group.panes.length > 0);

        if (changed) {
          updated[slotKey] = {
            ...slot,
            groups: updatedGroups,
            groupSizes:
              updatedGroups.length === slot.groups.length ? slot.groupSizes : undefined,
            visible: updatedGroups.length > 0 ? slot.visible : false,
          };
        }
      }
      return updated;
    });
  };

  const handleCloseOtherPanesInGroup = (
    slotId: DockSlotId,
    groupId: string,
    keepPaneId: string
  ) => {
    if (layoutStateRef.current.meta.workspaceLocked) return;
    setSlots((curr) => {
      const slot = curr[slotId];
      if (!slot) return curr;

      const updatedGroups = slot.groups.map((g) =>
        g.id === groupId ? { ...g, panes: [keepPaneId], activePaneId: keepPaneId } : g
      );

      return {
        ...curr,
        [slotId]: { ...slot, groups: updatedGroups, visible: true },
      };
    });
  };

  const handleCloseAllPanesInSlot = (slotId: DockSlotId) => {
    if (layoutStateRef.current.meta.workspaceLocked) return;
    setSlots((curr) => ({
      ...curr,
      [slotId]: { ...curr[slotId], groups: [], groupSizes: undefined, visible: false },
    }));
  };

  const handleAddPaneToGroup = (slotId: DockSlotId, groupId: string, paneId: string) => {
    if (layoutStateRef.current.meta.workspaceLocked) return;
    setFloatingPanes((curr) => curr.filter((p) => p.id !== paneId));

    setSlots((curr) => {
      const updated = { ...curr };

      for (const slotKey of DOCK_SLOTS) {
        const slot = updated[slotKey];
        const updatedGroups = slot.groups
          .map((g) => {
            const remaining = g.panes.filter((p) => p !== paneId);
            return {
              ...g,
              panes: remaining,
              activePaneId: g.activePaneId === paneId ? remaining[0] || '' : g.activePaneId,
            };
          })
          .filter((g) => g.panes.length > 0);

        updated[slotKey] = {
          ...slot,
          groups: updatedGroups,
          groupSizes:
            updatedGroups.length === slot.groups.length ? slot.groupSizes : undefined,
          visible: updatedGroups.length > 0 ? slot.visible : false,
        };
      }

      const targetSlot = updated[slotId];
      let targetGroups = targetSlot.groups;

      if (targetGroups.length === 0) {
        targetGroups = [{ id: `g-${slotId}-1`, panes: [paneId], activePaneId: paneId }];
      } else {
        const hasMatch = targetGroups.some((g) => g.id === groupId);
        targetGroups = targetGroups.map((g, idx) => {
          if ((hasMatch && g.id === groupId) || (!hasMatch && idx === 0)) {
            return {
              ...g,
              panes: Array.from(new Set<string>([...g.panes, paneId])),
              activePaneId: paneId,
            };
          }
          return g;
        });
      }

      updated[slotId] = {
        ...targetSlot,
        groups: targetGroups,
        visible: true,
      };

      return updated;
    });
  };

  const handleAddPaneToSlot = (slotId: DockSlotId, paneId: string) => {
    const slot = layoutStateRef.current.slots[slotId];
    const targetGroupId = slot.groups[0]?.id || `g-${slotId}-1`;
    handleAddPaneToGroup(slotId, targetGroupId, paneId);
  };

  const floatPane = (
    paneId: string,
    sourceSlot: string,
    _sourceGroupId: string | undefined,
    x: number,
    y: number
  ) => {
    if (layoutStateRef.current.meta.workspaceLocked) return;
    const dockOrigin: DockSlotId =
      sourceSlot === 'left' || sourceSlot === 'right' || sourceSlot === 'bottom'
        ? sourceSlot
        : getDefaultSlotForPane(paneId);

    if (sourceSlot && sourceSlot !== 'floating') {
      setSlots((curr) => {
        const slotKey = sourceSlot as DockSlotId;
        const slot = curr[slotKey];
        if (!slot) return curr;

        const updatedGroups = slot.groups
          .map((g) => {
            if (g.panes.includes(paneId)) {
              const remaining = g.panes.filter((p) => p !== paneId);
              return {
                ...g,
                panes: remaining,
                activePaneId: g.activePaneId === paneId ? remaining[0] || '' : g.activePaneId,
              };
            }
            return g;
          })
          .filter((g) => g.panes.length > 0);

        return {
          ...curr,
          [slotKey]: {
            ...slot,
            groups: updatedGroups,
            groupSizes:
              updatedGroups.length === slot.groups.length ? slot.groupSizes : undefined,
            visible: updatedGroups.length > 0 ? slot.visible : false,
          },
        };
      });
    }

    const stageW = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const stageH = typeof window !== 'undefined' ? window.innerHeight - 120 : 720;

    setFloatingPanes((curr) => {
      const existing = curr.find((p) => p.id === paneId);
      const nextZ = computeNextFloatingZIndex(curr);
      const draft: FloatingPane = {
        id: paneId,
        x,
        y,
        width: existing?.width ?? FLOATING_SIZE_LIMITS.defaultWidth,
        height: existing?.height ?? FLOATING_SIZE_LIMITS.defaultHeight,
        zIndex: nextZ,
        shaded: false,
        lastDockSlot: existing?.lastDockSlot ?? dockOrigin,
      };
      const clamped = clampFloatingPaneRect(draft, stageW, stageH);
      return [...curr.filter((p) => p.id !== paneId), clamped];
    });
  };

  const focusFloatingPane = (paneId: string) => {
    setFloatingPanes((curr) => {
      const target = curr.find((p) => p.id === paneId);
      if (!target) return curr;
      const highest = curr.reduce((max, p) => Math.max(max, p.zIndex), FLOATING_SIZE_LIMITS.baseZIndex);
      if (target.zIndex === highest && curr.filter((p) => p.zIndex === highest).length === 1) {
        return curr;
      }
      const nextZ = highest + 1;
      return curr.map((p) => (p.id === paneId ? { ...p, zIndex: nextZ } : p));
    });
  };

  const updateFloatingPanePosition = (paneId: string, x: number, y: number) => {
    if (layoutStateRef.current.meta.workspaceLocked) return;
    const stageW = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const stageH = typeof window !== 'undefined' ? window.innerHeight - 120 : 720;
    setFloatingPanes((curr) =>
      curr.map((p) =>
        p.id === paneId ? clampFloatingPaneRect({ ...p, x, y }, stageW, stageH) : p
      )
    );
  };

  const updateFloatingPaneBounds = (
    paneId: string,
    bounds: Partial<Pick<FloatingPane, 'x' | 'y' | 'width' | 'height'>>,
    containerBounds?: { width: number; height: number }
  ) => {
    if (layoutStateRef.current.meta.workspaceLocked) return;
    const stageW = containerBounds?.width ?? (typeof window !== 'undefined' ? window.innerWidth : 1200);
    const stageH =
      containerBounds?.height ?? (typeof window !== 'undefined' ? window.innerHeight - 120 : 720);
    setFloatingPanes((curr) =>
      curr.map((p) =>
        p.id === paneId ? clampFloatingPaneRect({ ...p, ...bounds }, stageW, stageH) : p
      )
    );
  };

  const toggleShadeFloatingPane = (paneId: string) => {
    setFloatingPanes((curr) =>
      curr.map((p) => (p.id === paneId ? { ...p, shaded: !p.shaded } : p))
    );
  };

  const resetFloatingPaneSize = (paneId: string) => {
    if (layoutStateRef.current.meta.workspaceLocked) return;
    const stageW = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const stageH = typeof window !== 'undefined' ? window.innerHeight - 120 : 720;
    setFloatingPanes((curr) =>
      curr.map((p) =>
        p.id === paneId
          ? clampFloatingPaneRect(
              {
                ...p,
                width: FLOATING_SIZE_LIMITS.defaultWidth,
                height: FLOATING_SIZE_LIMITS.defaultHeight,
                shaded: false,
              },
              stageW,
              stageH
            )
          : p
      )
    );
  };

  const clampFloatingPanes = (containerWidth: number, containerHeight: number) => {
    if (containerWidth <= 0 || containerHeight <= 0) return;
    setFloatingPanes((curr) =>
      curr.length === 0 ? curr : clampAllFloatingPanes(curr, containerWidth, containerHeight)
    );
  };

  const handleDrop = (e: React.DragEvent, slotId: DockSlotId, targetGroupId?: string) => {
    e.preventDefault();
    const cur = layoutStateRef.current;
    if (!cur.draggedPane || cur.meta.workspaceLocked) {
      handleDragEnd();
      return;
    }

    const { paneId, sourceSlot } = cur.draggedPane;
    const curDragOverZone = cur.dragOverZone;
    const curDragOverIndex = cur.dragOverIndex;

    if (sourceSlot === 'floating') {
      setFloatingPanes((curr) => curr.filter((p) => p.id !== paneId));
    }

    setSlots((curr) => {
      const updated = { ...curr };

      for (const sKey of DOCK_SLOTS) {
        const s = updated[sKey];
        const remGroups = s.groups
          .map((g) => {
            if (g.panes.includes(paneId)) {
              const rem = g.panes.filter((p) => p !== paneId);
              return {
                ...g,
                panes: rem,
                activePaneId: g.activePaneId === paneId ? rem[0] || '' : g.activePaneId,
              };
            }
            return g;
          })
          .filter((g) => g.panes.length > 0);

        updated[sKey] = {
          ...s,
          groups: remGroups,
          groupSizes: remGroups.length === s.groups.length ? s.groupSizes : undefined,
          visible: remGroups.length > 0 ? s.visible : false,
        };
      }

      const targetSlot = updated[slotId];
      const isSplitDrop =
        curDragOverZone?.slotId === slotId &&
        (curDragOverZone.position === 'body-bottom' ||
          curDragOverZone.position === 'body-left' ||
          curDragOverZone.position === 'body-right');

      const splitDir: SplitDirection =
        curDragOverZone?.position === 'body-left' || curDragOverZone?.position === 'body-right'
          ? 'horizontal'
          : 'vertical';

      if (isSplitDrop) {
        const newGroup: PaneGroup = {
          id: `g-${slotId}-${Date.now()}`,
          panes: [paneId],
          activePaneId: paneId,
        };

        const targetIdx = targetGroupId
          ? targetSlot.groups.findIndex((g) => g.id === targetGroupId)
          : 0;
        const insertIdx =
          curDragOverZone?.position === 'body-left'
            ? targetIdx !== -1
              ? targetIdx
              : 0
            : targetIdx !== -1
              ? targetIdx + 1
              : targetSlot.groups.length;

        const newGroups = [...targetSlot.groups];
        newGroups.splice(insertIdx, 0, newGroup);

        updated[slotId] = {
          ...targetSlot,
          groups: newGroups,
          groupSizes: undefined,
          splitDirection: splitDir,
          visible: true,
        };
      } else {
        let gList = targetSlot.groups;
        if (gList.length === 0) {
          gList = [{ id: `g-${slotId}-1`, panes: [paneId], activePaneId: paneId }];
        } else {
          const matchedGroupIdx = targetGroupId
            ? gList.findIndex((g) => g.id === targetGroupId)
            : 0;
          const targetGroupIdx = matchedGroupIdx !== -1 ? matchedGroupIdx : 0;

          gList = gList.map((g, idx) => {
            if (idx === targetGroupIdx) {
              const filterPanes = g.panes.filter((p) => p !== paneId);
              let insertIdx = filterPanes.length;
              if (
                curDragOverIndex &&
                curDragOverIndex.slotId === slotId &&
                curDragOverIndex.groupId === g.id
              ) {
                insertIdx = Math.min(curDragOverIndex.index, filterPanes.length);
              }
              filterPanes.splice(insertIdx, 0, paneId);
              return {
                ...g,
                panes: filterPanes,
                activePaneId: paneId,
              };
            }
            return g;
          });
        }

        updated[slotId] = {
          ...targetSlot,
          groups: gList,
          visible: true,
        };
      }

      return updated;
    });

    handleDragEnd();
  };

  const setSlotVisibility = (slotId: DockSlotId, visible: boolean) => {
    setSlots((curr) => ({
      ...curr,
      [slotId]: { ...curr[slotId], visible },
    }));
  };

  const setSlotSize = (slotId: DockSlotId, sizePx: number) => {
    const clamped = clampSlotSize(slotId, sizePx);
    setSlots((curr) => {
      if (curr[slotId].size === clamped) return curr;
      return {
        ...curr,
        [slotId]: { ...curr[slotId], size: clamped },
      };
    });
  };

  const setSlotGroupSizes = (slotId: DockSlotId, sizes: number[]) => {
    setSlots((curr) => {
      const slot = curr[slotId];
      const normalized = normalizeGroupSizes(sizes, slot.groups.length);
      if (!normalized) return curr;
      return {
        ...curr,
        [slotId]: { ...slot, groupSizes: normalized },
      };
    });
  };

  const applyPreset = (presetId: string) => {
    const preset = findPresetById(presetId, layoutStateRef.current.customPresets);
    if (!preset) return;
    setSlots(cloneWorkspaceLayout(preset.slots));
    setFloatingPanes(cloneFloatingPanes(preset.floatingPanes));
    setUiVisibilityMode('full');
    setMeta((curr) => ({ ...curr, activePresetId: preset.id }));
    setLayoutVersion((v) => v + 1);
  };

  const saveCustomPreset = (name: string): WorkspacePreset | null => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const cur = layoutStateRef.current;
    const existingByName = cur.customPresets.find(
      (p) => p.name.toLowerCase() === trimmed.toLowerCase()
    );
    const id = existingByName?.id ?? `custom-${Date.now()}`;
    const preset: WorkspacePreset = {
      id,
      name: trimmed,
      description: 'Custom studio workspace',
      builtIn: false,
      slots: cloneWorkspaceLayout(cur.slots),
      floatingPanes: cloneFloatingPanes(cur.floatingPanes),
    };
    setCustomPresets((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      if (idx === -1) return [...prev, preset];
      const next = [...prev];
      next[idx] = preset;
      return next;
    });
    setMeta((prev) => ({ ...prev, activePresetId: id }));
    return preset;
  };

  const deleteCustomPreset = (presetId: string) => {
    setCustomPresets((prev) => prev.filter((p) => p.id !== presetId));
    setMeta((prev) =>
      prev.activePresetId === presetId ? { ...prev, activePresetId: DEFAULT_PRESET_ID } : prev
    );
  };

  const resetActivePreset = () => {
    const cur = layoutStateRef.current;
    const preset = findPresetById(cur.meta.activePresetId, cur.customPresets) ?? BUILT_IN_PRESETS[0];
    setSlots(cloneWorkspaceLayout(preset.slots));
    setFloatingPanes(cloneFloatingPanes(preset.floatingPanes));
    setUiVisibilityMode('full');
    setLayoutVersion((v) => v + 1);
  };

  const resetToDefault = () => {
    applyPreset(DEFAULT_PRESET_ID);
  };

  const toggleWorkspaceLocked = (nextLocked?: boolean) => {
    setMeta((curr) => ({
      ...curr,
      workspaceLocked: typeof nextLocked === 'boolean' ? nextLocked : !curr.workspaceLocked,
    }));
  };

  const toggleCanvasOnlyUi = () => {
    setUiVisibilityMode((curr) => (curr === 'canvas-only' ? 'full' : 'canvas-only'));
  };

  const toggleDocksOnlyUi = () => {
    setUiVisibilityMode((curr) => (curr === 'no-docks' ? 'full' : 'no-docks'));
  };

  const actions = {
    togglePaneVisibility,
    focusOrOpenPane,
    handleDragStart,
    handleDragOver,
    handleDragOverBody,
    handleDragOverTabBar,
    handleDragOverTab,
    handleDragEnd,
    clearDragOverState,
    handleDrop,
    unsplitSlot,
    splitGroup,
    floatPane,
    focusFloatingPane,
    updateFloatingPanePosition,
    updateFloatingPaneBounds,
    toggleShadeFloatingPane,
    resetFloatingPaneSize,
    clampFloatingPanes,
    handleSelectTab,
    reorderPaneInGroup,
    handleClosePane,
    handleCloseOtherPanesInGroup,
    handleCloseAllPanesInSlot,
    handleAddPaneToGroup,
    handleAddPaneToSlot,
    setSlotVisibility,
    setSlotSize,
    setSlotGroupSizes,
    setSlots,
    applyPreset,
    saveCustomPreset,
    deleteCustomPreset,
    resetActivePreset,
    resetToDefault,
    toggleWorkspaceLocked,
    toggleCanvasOnlyUi,
    toggleDocksOnlyUi,
    setUiVisibilityMode,
  };

  return {
    actions,
    slots,
    floatingPanes,
    presets: allPresets,
    customPresets,
    activePresetId: meta.activePresetId,
    workspaceLocked: meta.workspaceLocked,
    uiVisibilityMode,
    layoutVersion,
    draggedPane,
    dragOverSlot,
    dragOverIndex,
    dragOverZone,
    ...actions,
  };
}

export type WorkspaceLayoutActions = ReturnType<typeof useLayout>['actions'];
