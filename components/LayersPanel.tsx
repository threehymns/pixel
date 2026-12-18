import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Frame, Layer, LayerBlendMode, SelectionMode } from '../types';
import { ENTITY_COLOR_TAGS } from '../constants';
import {
  ArrowDown,
  ArrowUp,
  BoxSelect,
  Check,
  ChevronsUpDown,
  Copy,
  Edit2,
  Eraser,
  Eye,
  EyeOff,
  FolderOutput,
  FolderPlus,
  Layers as LayersIcon,
  Lock,
  Move,
  Plus,
  Search,
  Settings,
  Tag,
  Trash2,
  Unlock,
  Upload,
} from './Icons';
import { extractDroppedFiles, isFileDragEvent } from '../utils/fileDrop';
import {
  getGroupChildren,
  isDescendant,
  isLayerEffectivelyLocked,
  isLayerVisible,
} from '../utils';
import {
  clearLiveLayerOpacity,
  publishLiveLayerOpacity,
} from '../hooks/useLiveStrokeStore';
import { Button, IconButton } from './ui/button';
import { Toggle } from './ui/toggle';
import { Toolbar, ToolbarGroup, ToolbarSeparator } from './ui/toolbar';
import {
  createTooltipController,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from './ui/tooltip';
import {
  createMenuController,
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from './ui/menu';
import { Popover, PopoverArrow, PopoverContent, PopoverTrigger } from './ui/popover';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from './ui/segmented-control';
import { LazyChunkBoundary, PanelLoadingFallback, lazyWithRetry } from '../utils/lazyLoad';

const LayerPropertiesDialog = lazyWithRetry(
  () => import('./LayerPropertiesDialog'),
  'LayerPropertiesDialog'
);
import { AlphaLockIcon } from './layers/AlphaLockIcon';
import { BlendModePicker } from './layers/BlendModePicker';
import { ScrubbyOpacity } from './layers/ScrubbyOpacity';
import { LayerFilterBar } from './layers/LayerFilterBar';
import { DropPosition, LayerRow } from './layers/LayerRow';
import { LayerTree } from './layers/layer-tree-react';
import {
  computeLayerDropPosition,
  computeQuickOpacity,
  computeTreeHierarchyMeta,
  DEFAULT_LAYER_FILTER,
  getGroupSubtreeGroupIds,
  getVisibleUiLayers,
  isLayerFilterActive,
  LayerFilterState,
  QuickOpacityBuffer,
  ThumbnailBounds,
  ThumbnailSize,
} from './layers/layerUtils';
import { cn } from '../lib/utils';

const VIEW_PREFS_STORAGE_KEY = 'pixelforge:layers-view-prefs';

interface LayerViewPrefs {
  thumbnailSize: ThumbnailSize;
  thumbnailBounds: ThumbnailBounds;
}

function readLayerViewPrefs(): LayerViewPrefs {
  try {
    const raw = window.localStorage.getItem(VIEW_PREFS_STORAGE_KEY);
    if (!raw) return { thumbnailSize: 'medium', thumbnailBounds: 'canvas' };
    const parsed = JSON.parse(raw);
    const size: ThumbnailSize = ['none', 'small', 'medium', 'large'].includes(parsed?.thumbnailSize)
      ? parsed.thumbnailSize
      : 'medium';
    const bounds: ThumbnailBounds =
      parsed?.thumbnailBounds === 'layer' || parsed?.thumbnailBounds === 'canvas'
        ? parsed.thumbnailBounds
        : 'canvas';
    return { thumbnailSize: size, thumbnailBounds: bounds };
  } catch {
    return { thumbnailSize: 'medium', thumbnailBounds: 'canvas' };
  }
}

interface DragState {
  draggedIds: string[];
  targetId: string | null;
  position: DropPosition | 'root-bottom' | null;
  copy: boolean;
}

interface SwipeState {
  field: 'visible' | 'locked';
  targetValue: boolean;
  visitedIds: Set<string>;
}

interface LayerMenuPayload {
  layerId: string;
}

function parseTargetIds(targetKey: string | undefined, fallbackIds: string[]): string[] {
  if (!targetKey) return fallbackIds;
  const parsed = targetKey.split(',').filter(Boolean);
  return parsed.length > 0 ? parsed : fallbackIds;
}

export interface LayersPanelProps {
  layers: Layer[];
  activeFrame: Frame | undefined;
  activeLayerId: string;
  selectedLayerIds: string[];
  palette: string[];
  width: number;
  height: number;
  soloTargetId?: string | null;
  onSelectLayers: (ids: string[], activeId: string) => void;
  onUpdateLayer: (id: string, updates: Partial<Layer>) => void;
  onUpdateLayers?: (ids: string[], updates: Partial<Layer>, customAction?: string) => void;
  onAddLayer: () => void;
  onAddGroupLayer: () => void;
  onGroupSelectedLayers: () => void;
  onUngroupSelectedLayers: () => void;
  onAddLayerToGroup: (groupId: string) => void;
  onToggleCollapseAllGroups: (forceCollapse?: boolean) => void;
  onToggleAlphaLock: (ids?: string[]) => void;
  onSoloLayer: (id: string) => void;
  onRestoreSolo?: () => void;
  onShowAllLayers: () => void;
  onMergeDown: (layerId?: string) => void;
  onMergeSelected: () => void;
  onMergeVisible: () => void;
  onStampVisible: () => void;
  onFlattenImage: () => void;
  onClearLayer: (layerId?: string) => void;
  onMoveLayerInStack: (direction: 'up' | 'down' | 'top' | 'bottom') => void;
  onDuplicateLayer: (id: string) => void;
  onDeleteLayer: (id: string) => void;
  onDuplicateSelectedLayers: () => void;
  onDeleteSelectedLayers: () => void;
  onReorderLayers: (
    draggedInput: string | string[],
    targetId: string,
    position: 'before' | 'after' | 'inside' | 'outside' | 'root-bottom',
    options?: { duplicate?: boolean }
  ) => void;
  onOpenLayerProperties?: (layer?: Layer) => void;
  layerPropertiesState?: { isOpen: boolean; layer: Layer | null };
  onCloseLayerProperties?: () => void;
  onPreviewLayer?: (id: string, updates: Partial<Layer>) => void;
  onRevertLayerPreview?: (id: string, snapshot: Partial<Layer>) => void;
  onSelectLayerPixels?: (layerId?: string, mode?: SelectionMode) => void;
  density?: 'compact' | 'touch';
  className?: string;
  onDropImageFiles?: (files: File[]) => void;
}

export const LayersPanel: React.FC<LayersPanelProps> = ({
  layers,
  activeFrame,
  activeLayerId,
  selectedLayerIds,
  palette,
  width,
  height,
  soloTargetId = null,
  onSelectLayers,
  onUpdateLayer,
  onUpdateLayers,
  onAddLayer,
  onAddGroupLayer,
  onGroupSelectedLayers,
  onUngroupSelectedLayers,
  onAddLayerToGroup,
  onToggleCollapseAllGroups,
  onToggleAlphaLock,
  onSoloLayer,
  onRestoreSolo,
  onShowAllLayers,
  onMergeDown,
  onMergeSelected,
  onMergeVisible,
  onStampVisible,
  onFlattenImage,
  onClearLayer,
  onMoveLayerInStack,
  onDuplicateLayer,
  onDeleteLayer,
  onDuplicateSelectedLayers,
  onDeleteSelectedLayers,
  onReorderLayers,
  onOpenLayerProperties,
  layerPropertiesState,
  onCloseLayerProperties,
  onPreviewLayer,
  onRevertLayerPreview,
  onSelectLayerPixels,
  density = 'compact',
  className,
  onDropImageFiles,
}) => {
  const isTouch = density === 'touch';

  const [viewPrefs, setViewPrefs] = useState<LayerViewPrefs>(() => readLayerViewPrefs());
  const [filter, setFilter] = useState<LayerFilterState>(DEFAULT_LAYER_FILTER);
  const [showFilterBar, setShowFilterBar] = useState(false);
  const [viewOptionsOpen, setViewOptionsOpen] = useState(false);
  const [propertiesAnchorEl, setPropertiesAnchorEl] = useState<HTMLElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);

  const [rowMenu] = useState(() => createMenuController<LayerMenuPayload>());
  const [rowTooltip] = useState(() => createTooltipController<string>());

  const [dragState, setDragState] = useState<DragState | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const dwellExpandTimerRef = useRef<number | null>(null);
  const dwellGroupIdRef = useRef<string | null>(null);

  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const selectionAnchorRef = useRef<string>(activeLayerId);
  const quickOpacityBufferRef = useRef<QuickOpacityBuffer | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const editInputRef = useRef<HTMLInputElement>(null);

  const swipeRef = useRef<SwipeState | null>(null);
  const swipeCleanupRef = useRef<(() => void) | null>(null);
  const [swipeOverrides, setSwipeOverrides] = useState<Record<string, Partial<Layer>> | null>(null);

  // Preserve original blend modes during live hover/keyboard preview so multi-select reverts cleanly.
  const blendPreviewSnapshotRef = useRef<Map<string, LayerBlendMode> | null>(null);

  const handleRowRef = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) rowRefs.current.set(id, el);
    else rowRefs.current.delete(id);
  }, []);

  const activeLayer = useMemo(
    () => layers.find((l) => l.id === activeLayerId),
    [layers, activeLayerId]
  );

  const selectedSet = useMemo<Set<string>>(() => {
    const base = selectedLayerIds.length > 0 ? selectedLayerIds : [activeLayerId];
    return new Set(base);
  }, [selectedLayerIds, activeLayerId]);

  const effectiveSelectedLayers = useMemo(
    () => layers.filter((l) => selectedSet.has(l.id)),
    [layers, selectedSet]
  );

  const effectiveSelectedIds = useMemo(
    () => effectiveSelectedLayers.map((l) => l.id),
    [effectiveSelectedLayers]
  );

  const selectionKey = effectiveSelectedIds.join(',');

  const activePropertiesLayer = useMemo(() => {
    if (!layerPropertiesState?.isOpen || !layerPropertiesState.layer) return null;
    return layers.find((l) => l.id === layerPropertiesState.layer?.id) ?? layerPropertiesState.layer;
  }, [layerPropertiesState, layers]);

  // Keep properties popover anchor in state so render never reads refs directly (React Compiler safe).
  useEffect(() => {
    if (!activePropertiesLayer) {
      setPropertiesAnchorEl(null);
      return;
    }
    setPropertiesAnchorEl(rowRefs.current.get(activePropertiesLayer.id) ?? panelRef.current);
  }, [activePropertiesLayer]);

  const updateViewPrefs = (patch: Partial<LayerViewPrefs>) => {
    setViewPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(VIEW_PREFS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  useEffect(() => {
    clearLiveLayerOpacity();
  }, [activeLayerId]);

  useEffect(() => {
    return () => {
      clearLiveLayerOpacity();
      if (dwellExpandTimerRef.current !== null) {
        window.clearTimeout(dwellExpandTimerRef.current);
      }
      swipeCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (!isFileDragOver) return;
    const clear = () => setIsFileDragOver(false);
    window.addEventListener('drop', clear);
    window.addEventListener('dragend', clear);
    return () => {
      window.removeEventListener('drop', clear);
      window.removeEventListener('dragend', clear);
    };
  }, [isFileDragOver]);

  useLayoutEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  const applyBatchUpdate = (ids: string[], updates: Partial<Layer>, customAction?: string) => {
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length === 0) return;
    if (onUpdateLayers) {
      onUpdateLayers(uniqueIds, updates, customAction);
    } else {
      uniqueIds.forEach((id) => onUpdateLayer(id, updates));
    }
  };

  const { uiLayers, ancestorContextIds, directMatchCount, parentMap } = useMemo(
    () => getVisibleUiLayers(layers, filter),
    [layers, filter]
  );

  const hierarchyMetaMap = useMemo(
    () => computeTreeHierarchyMeta(uiLayers, parentMap),
    [uiLayers, parentMap]
  );

  const groupChildCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of layers) {
      if (l.type === 'group') {
        counts.set(l.id, getGroupChildren(l.id, layers).length);
      }
    }
    return counts;
  }, [layers]);

  // Hoist effectiveLayers outside the row map so swipe previews stay O(N) instead of O(N^2).
  const effectiveLayers = useMemo(
    () =>
      swipeOverrides
        ? layers.map((l) => (swipeOverrides[l.id] ? { ...l, ...swipeOverrides[l.id] } : l))
        : layers,
    [layers, swipeOverrides]
  );

  const filterActive = isLayerFilterActive(filter);
  const hasGroups = useMemo(() => layers.some((l) => l.type === 'group'), [layers]);
  const anyGroupExpanded = useMemo(
    () => layers.some((l) => l.type === 'group' && !l.collapsed),
    [layers]
  );
  const hasHiddenLayer = useMemo(() => layers.some((l) => !l.visible), [layers]);

  // Multi-select aggregate state for header Blend Mode, Opacity, and Lock Strip
  const blendValues = useMemo(
    () => new Set(effectiveSelectedLayers.map((l) => l.blendMode || 'normal')),
    [effectiveSelectedLayers]
  );
  const isMixedBlend = blendValues.size > 1;
  const headerBlendMode: LayerBlendMode = activeLayer?.blendMode || 'normal';

  const opacityValues = useMemo(
    () => new Set(effectiveSelectedLayers.map((l) => Math.round(l.opacity ?? 100))),
    [effectiveSelectedLayers]
  );
  const isMixedOpacity = opacityValues.size > 1;
  const headerOpacity = Math.round(activeLayer?.opacity ?? 100);

  const selectedPixelLayers = useMemo(
    () => effectiveSelectedLayers.filter((l) => l.type !== 'group'),
    [effectiveSelectedLayers]
  );
  const allAlphaLocked =
    selectedPixelLayers.length > 0 && selectedPixelLayers.every((l) => l.lockAlpha);
  const allMoveLocked =
    effectiveSelectedLayers.length > 0 && effectiveSelectedLayers.every((l) => l.lockMovement);
  const allLocked =
    effectiveSelectedLayers.length > 0 && effectiveSelectedLayers.every((l) => l.locked);

  // 60fps canvas live blend mode preview on hover & keyboard navigation inside Select
  const handleBlendPreview = (mode: LayerBlendMode | null, targetKey?: string) => {
    const ids = parseTargetIds(targetKey, effectiveSelectedIds);
    if (ids.length === 0) return;

    if (mode === null) {
      clearLiveLayerOpacity();
      const snap = blendPreviewSnapshotRef.current;
      if (snap && onRevertLayerPreview) {
        blendPreviewSnapshotRef.current = null;
        snap.forEach((origMode, id) => {
          onRevertLayerPreview(id, { blendMode: origMode });
        });
      }
      return;
    }

    publishLiveLayerOpacity({ layerId: ids[0], layerIds: ids, blendMode: mode });
  };

  const handleBlendCommit = (mode: LayerBlendMode, targetKey?: string) => {
    clearLiveLayerOpacity();
    blendPreviewSnapshotRef.current = null;
    const ids = parseTargetIds(targetKey, effectiveSelectedIds);
    if (ids.length === 0) return;
    applyBatchUpdate(ids, { blendMode: mode }, ids.length > 1 ? `Blend Mode (${ids.length})` : undefined);
  };

  const handleOpacityLive = (val: number, targetKey?: string) => {
    const ids = parseTargetIds(targetKey, effectiveSelectedIds);
    if (ids.length === 0) return;
    publishLiveLayerOpacity({ layerId: ids[0], layerIds: ids, opacity: val });
  };

  const handleOpacityCommit = (val: number, targetKey?: string) => {
    clearLiveLayerOpacity();
    const ids = parseTargetIds(targetKey, effectiveSelectedIds);
    if (ids.length === 0) return;
    applyBatchUpdate(ids, { opacity: val }, ids.length > 1 ? `Opacity ${val}% (${ids.length})` : undefined);
  };

  const handleOpacityCancel = () => {
    clearLiveLayerOpacity();
  };

  const handleQuickOpacityDigit = (digit: string) => {
    const res = computeQuickOpacity(digit, quickOpacityBufferRef.current, Date.now());
    if (!res) return;
    quickOpacityBufferRef.current = res.nextBuffer;
    if (effectiveSelectedIds.length === 0) return;
    clearLiveLayerOpacity();
    applyBatchUpdate(effectiveSelectedIds, { opacity: res.opacity }, `Opacity ${res.opacity}%`);
  };

  // Selection helpers
  const selectRange = (fromId: string, toId: string) => {
    const ids = uiLayers.map((l) => l.id);
    const anchor = ids.includes(selectionAnchorRef.current) ? selectionAnchorRef.current : fromId;
    const anchorIdx = ids.indexOf(anchor);
    const toIdx = ids.indexOf(toId);
    if (anchorIdx === -1 || toIdx === -1) {
      onSelectLayers([toId], toId);
      return;
    }
    const start = Math.min(anchorIdx, toIdx);
    const end = Math.max(anchorIdx, toIdx);
    onSelectLayers(ids.slice(start, end + 1), toId);
  };

  const toggleLayerInSelection = (layerId: string) => {
    const next = new Set(effectiveSelectedIds);
    if (next.has(layerId) && next.size > 1) {
      next.delete(layerId);
      const arr = Array.from(next);
      const nextActive = layerId === activeLayerId ? arr[arr.length - 1] : activeLayerId;
      onSelectLayers(arr, nextActive);
    } else {
      next.add(layerId);
      onSelectLayers(Array.from(next), layerId);
    }
    selectionAnchorRef.current = layerId;
  };

  const handleRowClick = (e: React.MouseEvent, layer: Layer) => {
    if (editingId && editingId !== layer.id) {
      commitRename(0, false);
    }

    if (e.shiftKey) {
      selectRange(selectionAnchorRef.current || activeLayerId, layer.id);
      return;
    }

    if (e.ctrlKey || e.metaKey) {
      toggleLayerInSelection(layer.id);
      return;
    }

    selectionAnchorRef.current = layer.id;
    onSelectLayers([layer.id], layer.id);
  };

  const handleOpenContextMenu = (e: React.MouseEvent, layer: Layer) => {
    e.preventDefault();
    e.stopPropagation();
    rowMenu.open({
      payload: { layerId: layer.id },
      anchor: { x: e.clientX, y: e.clientY },
    });
  };

  const handleTreeSelectLayer = (
    id: string,
    modifiers: { shift: boolean; ctrlOrMeta: boolean }
  ) => {
    if (modifiers.shift) {
      selectRange(selectionAnchorRef.current || activeLayerId, id);
      return;
    }
    if (modifiers.ctrlOrMeta) {
      toggleLayerInSelection(id);
      return;
    }
    selectionAnchorRef.current = id;
    onSelectLayers([id], id);
  };

  const handleSelectAllVisible = () => {
    if (uiLayers.length === 0) return;
    const allIds = uiLayers.map((l) => l.id);
    const nextActive = allIds.includes(activeLayerId) ? activeLayerId : allIds[0];
    onSelectLayers(allIds, nextActive);
  };

  // Group collapse / recursive Alt+Click collapse
  const handleToggleGroupCollapse = (groupId: string, recursive: boolean) => {
    const group = layers.find((l) => l.id === groupId);
    if (!group || group.type !== 'group') return;
    const nextCollapsed = !group.collapsed;

    if (!recursive) {
      onUpdateLayer(groupId, { collapsed: nextCollapsed });
      return;
    }
    const groupIds = getGroupSubtreeGroupIds(layers, groupId);
    groupIds.forEach((id) => onUpdateLayer(id, { collapsed: nextCollapsed }));
  };

  // Inline renaming with Photoshop/Affinity Tab / Shift+Tab batch advance
  const startRename = (layer: Layer) => {
    setEditingId(layer.id);
    setEditName(layer.name);
  };

  const commitRename = (stepDelta: -1 | 0 | 1 = 0, restoreFocus = true) => {
    const currentId = editingId;
    if (!currentId) return;
    const layer = layers.find((l) => l.id === currentId);
    const trimmed = editName.trim();
    if (layer && trimmed && trimmed !== layer.name) {
      onUpdateLayer(currentId, { name: trimmed });
    }

    if (stepDelta !== 0) {
      const idx = uiLayers.findIndex((l) => l.id === currentId);
      const nextIdx = idx !== -1 ? idx + stepDelta : -1;
      const nextLayer = nextIdx >= 0 && nextIdx < uiLayers.length ? uiLayers[nextIdx] : undefined;
      if (nextLayer) {
        selectionAnchorRef.current = nextLayer.id;
        onSelectLayers([nextLayer.id], nextLayer.id);
        setEditingId(nextLayer.id);
        setEditName(nextLayer.name);
        return;
      }
    }

    setEditingId(null);
    setEditName('');
    if (restoreFocus) {
      requestAnimationFrame(() => {
        rowRefs.current.get(currentId)?.focus();
      });
    }
  };

  const cancelRename = () => {
    const currentId = editingId;
    setEditingId(null);
    setEditName('');
    if (currentId) {
      requestAnimationFrame(() => {
        rowRefs.current.get(currentId)?.focus();
      });
    }
  };

  // Pointer-swipe batch toggle for Eye & Lock
  const handleStartSwipe = (
    e: React.PointerEvent,
    layer: Layer,
    field: 'visible' | 'locked'
  ) => {
    e.stopPropagation();
    swipeCleanupRef.current?.();
    const targetValue = !layer[field];
    const visited = new Set<string>([layer.id]);
    swipeRef.current = { field, targetValue, visitedIds: visited };
    setSwipeOverrides({ [layer.id]: { [field]: targetValue } });

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const swipe = swipeRef.current;
      if (!swipe) return;
      const el = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const rowEl = el?.closest?.('[data-layer-id]') as HTMLElement | null;
      const rowId = rowEl?.dataset.layerId;
      if (!rowId || swipe.visitedIds.has(rowId)) return;
      swipe.visitedIds.add(rowId);
      setSwipeOverrides((prev) => ({
        ...(prev ?? {}),
        [rowId]: { [swipe.field]: swipe.targetValue },
      }));
    };

    const removeListeners = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishSwipe);
      window.removeEventListener('pointercancel', finishSwipe);
      swipeCleanupRef.current = null;
    };

    const finishSwipe = () => {
      removeListeners();
      const swipe = swipeRef.current;
      swipeRef.current = null;
      setSwipeOverrides(null);
      if (!swipe || swipe.visitedIds.size === 0) return;
      const ids: string[] = Array.from(swipe.visitedIds);
      const actionLabel =
        swipe.field === 'visible'
          ? swipe.targetValue
            ? ids.length > 1
              ? `Show ${ids.length} Layers`
              : 'Show Layer'
            : ids.length > 1
              ? `Hide ${ids.length} Layers`
              : 'Hide Layer'
          : swipe.targetValue
            ? ids.length > 1
              ? `Lock ${ids.length} Layers`
              : 'Lock Layer'
            : ids.length > 1
              ? `Unlock ${ids.length} Layers`
              : 'Unlock Layer';
      applyBatchUpdate(ids, { [swipe.field]: swipe.targetValue }, actionLabel);
    };

    swipeCleanupRef.current = () => {
      removeListeners();
      swipeRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishSwipe);
    window.addEventListener('pointercancel', finishSwipe);
  };

  const handleKeyboardToggleField = (
    layer: Layer,
    field: 'visible' | 'locked',
    altKey = false
  ) => {
    if (field === 'visible' && altKey) {
      onSoloLayer(layer.id);
      return;
    }
    onUpdateLayer(layer.id, { [field]: !layer[field] });
  };

  // Drag & Drop with Alt+Drag duplicate, left-outdent out of groups, and hover-dwell auto-expand
  const clearDwellTimer = () => {
    if (dwellExpandTimerRef.current !== null) {
      window.clearTimeout(dwellExpandTimerRef.current);
      dwellExpandTimerRef.current = null;
    }
    dwellGroupIdRef.current = null;
  };

  const handleDragStart = (e: React.DragEvent, layer: Layer) => {
    const draggedIds: string[] = selectedSet.has(layer.id) ? effectiveSelectedIds : [layer.id];
    e.dataTransfer.effectAllowed = 'copyMove';
    try {
      e.dataTransfer.setData('application/x-pixelforge-layers', JSON.stringify(draggedIds));
    } catch {
      // Ignore restricted drag environments
    }
    const next: DragState = {
      draggedIds,
      targetId: null,
      position: null,
      copy: e.altKey,
    };
    dragStateRef.current = next;
    setDragState(next);
  };

  const handleDragOver = (e: React.DragEvent, targetLayer: Layer) => {
    if (isFileDragEvent(e)) return;
    const current = dragStateRef.current;
    if (!current) return;

    const isSelfOrDescendant = current.draggedIds.some(
      (id) => id === targetLayer.id || isDescendant(targetLayer.id, id, layers)
    );
    if (isSelfOrDescendant) {
      clearDwellTimer();
      if (current.targetId !== null || current.position !== null) {
        const cleared: DragState = { ...current, targetId: null, position: null };
        dragStateRef.current = cleared;
        setDragState(cleared);
      }
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    const copy = e.altKey;
    e.dataTransfer.dropEffect = copy ? 'copy' : 'move';

    const rect = e.currentTarget.getBoundingClientRect();
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    const offsetX = e.clientX - rect.left;
    const targetLevel = hierarchyMetaMap.get(targetLayer.id)?.level ?? 1;
    const position = computeLayerDropPosition(targetLayer, relY, offsetX, targetLevel);

    // Hover-dwell auto-expand collapsed groups when dragging inside them
    if (targetLayer.type === 'group' && targetLayer.collapsed && position === 'inside') {
      if (dwellGroupIdRef.current !== targetLayer.id) {
        clearDwellTimer();
        dwellGroupIdRef.current = targetLayer.id;
        dwellExpandTimerRef.current = window.setTimeout(() => {
          dwellExpandTimerRef.current = null;
          onUpdateLayer(targetLayer.id, { collapsed: false });
        }, 450);
      }
    } else {
      clearDwellTimer();
    }

    if (
      current.targetId !== targetLayer.id ||
      current.position !== position ||
      current.copy !== copy
    ) {
      const next: DragState = {
        ...current,
        targetId: targetLayer.id,
        position,
        copy,
      };
      dragStateRef.current = next;
      setDragState(next);
    }
  };

  const handleDragLeave = (_e: React.DragEvent, targetLayer: Layer) => {
    if (dwellGroupIdRef.current === targetLayer.id) {
      clearDwellTimer();
    }
  };

  const handleDrop = (e: React.DragEvent, targetLayer: Layer) => {
    if (isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    clearDwellTimer();
    const current = dragStateRef.current;
    dragStateRef.current = null;
    setDragState(null);
    if (!current || !current.position) return;

    const isSelfOrDescendant = current.draggedIds.some(
      (id) => id === targetLayer.id || isDescendant(targetLayer.id, id, layers)
    );
    if (isSelfOrDescendant) return;

    onReorderLayers(current.draggedIds, targetLayer.id, current.position, {
      duplicate: e.altKey || current.copy,
    });
  };

  const handleDropRootBottom = (e: React.DragEvent) => {
    if (isFileDragEvent(e)) return;
    e.preventDefault();
    clearDwellTimer();
    const current = dragStateRef.current;
    dragStateRef.current = null;
    setDragState(null);
    if (!current) return;
    onReorderLayers(current.draggedIds, 'root-bottom', 'root-bottom', {
      duplicate: e.altKey || current.copy,
    });
  };

  const handleDragEnd = () => {
    clearDwellTimer();
    dragStateRef.current = null;
    setDragState(null);
  };

  // External image drop handlers
  const handlePanelDragOver = (e: React.DragEvent) => {
    if (!onDropImageFiles || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isFileDragOver) setIsFileDragOver(true);
  };

  const handlePanelDrop = (e: React.DragEvent) => {
    if (!onDropImageFiles || !isFileDragEvent(e)) return;
    e.preventDefault();
    setIsFileDragOver(false);
    const files = extractDroppedFiles(e.dataTransfer);
    if (files.length > 0) onDropImageFiles(files);
  };

  const nonGroupCount = useMemo(
    () => layers.filter((l) => l.type !== 'group').length,
    [layers]
  );
  const canDeleteSelected =
    layers.length > 1 &&
    (effectiveSelectedLayers.length < layers.length || nonGroupCount > 1);

  const soloTargetLayer = soloTargetId
    ? layers.find((l) => l.id === soloTargetId)
    : undefined;

  return (
    <div
      ref={panelRef}
      className={cn(
        'relative flex flex-col h-full w-full min-h-0 bg-panel text-foreground select-none overflow-hidden',
        className
      )}
      onDragOver={handlePanelDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsFileDragOver(false);
        }
      }}
      onDrop={handlePanelDrop}
    >
      {/* Top Bar 1: Blend Mode + Opacity + View Options */}
      <div className="px-2 pt-2 pb-1.5 border-b border-border/70 bg-panel-header/70 shrink-0 space-y-1.5">
        <div className="flex items-center gap-1.5">
          <BlendModePicker
            value={headerBlendMode}
            targetKey={selectionKey}
            mixed={isMixedBlend}
            disabled={!activeLayer}
            compact={isTouch}
            onPreview={handleBlendPreview}
            onChange={handleBlendCommit}
            className="flex-[1.2] min-w-0"
          />
          <ScrubbyOpacity
            value={headerOpacity}
            targetKey={selectionKey}
            mixed={isMixedOpacity}
            disabled={!activeLayer}
            compact={isTouch}
            onLiveChange={handleOpacityLive}
            onCommit={handleOpacityCommit}
            onCancel={handleOpacityCancel}
            className="flex-1 min-w-[82px] max-w-[116px]"
          />

          <Popover open={viewOptionsOpen} onOpenChange={setViewOptionsOpen}>
            <Tooltip open={viewOptionsOpen ? false : undefined}>
              <TooltipTrigger
                render={
                  <PopoverTrigger
                    render={
                      <IconButton
                        variant="ghost"
                        size={isTouch ? 'md' : 'xs'}
                        aria-label="Layer panel view options"
                        className={cn('text-muted-foreground hover:text-foreground', !isTouch && 'h-7 w-7')}
                      />
                    }
                  />
                }
              >
                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="bottom">Thumbnail size & bounds</TooltipContent>
            </Tooltip>
            <PopoverContent side="bottom" align="end" sideOffset={6} className="w-56 p-3 space-y-3">
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-muted-foreground block">
                  Thumbnail Size
                </span>
                <SegmentedControl<ThumbnailSize>
                  value={viewPrefs.thumbnailSize}
                  onValueChange={(next) => updateViewPrefs({ thumbnailSize: next })}
                  aria-label="Thumbnail size"
                >
                  <SegmentedControlIndicator />
                  <SegmentedControlItem value="none" className="text-[11px] px-1.5">
                    Off
                  </SegmentedControlItem>
                  <SegmentedControlItem value="small" className="text-[11px] px-1.5">
                    S
                  </SegmentedControlItem>
                  <SegmentedControlItem value="medium" className="text-[11px] px-1.5">
                    M
                  </SegmentedControlItem>
                  <SegmentedControlItem value="large" className="text-[11px] px-1.5">
                    L
                  </SegmentedControlItem>
                </SegmentedControl>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-muted-foreground block">
                  Thumbnail Bounds
                </span>
                <SegmentedControl<ThumbnailBounds>
                  value={viewPrefs.thumbnailBounds}
                  onValueChange={(next) => updateViewPrefs({ thumbnailBounds: next })}
                  aria-label="Thumbnail bounds"
                >
                  <SegmentedControlIndicator />
                  <SegmentedControlItem value="canvas" className="text-[11px] px-2">
                    Canvas
                  </SegmentedControlItem>
                  <SegmentedControlItem value="layer" className="text-[11px] px-2">
                    Layer Bounds
                  </SegmentedControlItem>
                </SegmentedControl>
              </div>
            </PopoverContent>
          </Popover>
        </div>

        {/* Top Bar 2: Lock Strip + Solo Restore / Show All + Filter & Fold Controls */}
        <div className="flex items-center justify-between gap-1">
          <Toolbar aria-label="Layer locks" className="gap-0.5">
            <span className="text-[10px] font-medium text-muted-foreground mr-1">Lock:</span>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Toggle
                    pressed={allAlphaLocked}
                    disabled={selectedPixelLayers.length === 0}
                    onPressedChange={() => onToggleAlphaLock(selectedPixelLayers.map((l) => l.id))}
                    variant="tint"
                    size={isTouch ? 'sm' : 'xs'}
                    aria-label="Lock transparent pixels"
                    className={cn('p-0', isTouch ? 'h-8 w-8' : 'h-6 w-6')}
                  />
                }
              >
                <AlphaLockIcon size={13} />
              </TooltipTrigger>
              <TooltipContent>Lock Transparent Pixels (/)</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <Toggle
                    pressed={allMoveLocked}
                    disabled={effectiveSelectedLayers.length === 0}
                    onPressedChange={() =>
                      applyBatchUpdate(
                        effectiveSelectedIds,
                        { lockMovement: !allMoveLocked },
                        !allMoveLocked ? 'Lock Movement' : 'Unlock Movement'
                      )
                    }
                    variant="tint"
                    size={isTouch ? 'sm' : 'xs'}
                    aria-label="Lock layer movement"
                    className={cn('p-0', isTouch ? 'h-8 w-8' : 'h-6 w-6')}
                  />
                }
              >
                <Move className="w-3 h-3" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>Lock Movement</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <Toggle
                    pressed={allLocked}
                    disabled={effectiveSelectedLayers.length === 0}
                    onPressedChange={() =>
                      applyBatchUpdate(
                        effectiveSelectedIds,
                        { locked: !allLocked },
                        !allLocked ? 'Lock Layer' : 'Unlock Layer'
                      )
                    }
                    variant="tint"
                    size={isTouch ? 'sm' : 'xs'}
                    aria-label="Lock all layer edits"
                    className={cn('p-0', isTouch ? 'h-8 w-8' : 'h-6 w-6')}
                  />
                }
              >
                <Lock className="w-3 h-3" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>Lock Layer</TooltipContent>
            </Tooltip>
          </Toolbar>

          <div className="flex items-center gap-1">
            {soloTargetLayer ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="secondary"
                      size="xs"
                      aria-label="Restore visibility from solo mode"
                      onClick={() => {
                        if (onRestoreSolo) onRestoreSolo();
                        else onSoloLayer(soloTargetLayer.id);
                      }}
                      className="h-5 px-1.5 text-[10px] border-amber-500/50 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                    />
                  }
                >
                  <Eye className="w-3 h-3" aria-hidden="true" />
                  <span>Unsolo</span>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  Restore visibility saved before soloing &ldquo;{soloTargetLayer.name}&rdquo;
                </TooltipContent>
              </Tooltip>
            ) : hasHiddenLayer ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label="Show all hidden layers"
                      onClick={onShowAllLayers}
                      className="h-5 px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
                    />
                  }
                >
                  <Eye className="w-3 h-3" aria-hidden="true" />
                  <span>Show All</span>
                </TooltipTrigger>
                <TooltipContent side="bottom">Make every layer visible</TooltipContent>
              </Tooltip>
            ) : null}

            {hasGroups && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <IconButton
                      variant="ghost"
                      size="xs"
                      aria-label={anyGroupExpanded ? 'Collapse all layer groups' : 'Expand all layer groups'}
                      onClick={() => onToggleCollapseAllGroups(anyGroupExpanded)}
                      className={cn('text-muted-foreground hover:text-foreground', isTouch ? 'h-8 w-8' : 'h-6 w-6')}
                    />
                  }
                >
                  <ChevronsUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent>
                  {anyGroupExpanded ? 'Collapse All Groups' : 'Expand All Groups'}
                </TooltipContent>
              </Tooltip>
            )}

            <Tooltip>
              <TooltipTrigger
                render={
                  <Toggle
                    pressed={showFilterBar || filterActive}
                    onPressedChange={(pressed) => {
                      setShowFilterBar(pressed);
                      if (pressed) {
                        requestAnimationFrame(() => filterInputRef.current?.focus());
                      } else if (filterActive) {
                        setFilter(DEFAULT_LAYER_FILTER);
                      }
                    }}
                    variant="tint"
                    size="xs"
                    aria-label="Toggle layer filter bar"
                    className={cn('p-0', isTouch ? 'h-8 w-8' : 'h-6 w-6')}
                  />
                }
              >
                <Search className="w-3 h-3" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>Filter Layers</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      {(showFilterBar || filterActive) && (
        <LayerFilterBar
          filter={filter}
          onChange={setFilter}
          totalCount={layers.length}
          matchCount={directMatchCount}
          isTouch={isTouch}
          inputRef={filterInputRef}
          onClose={() => {
            setShowFilterBar(false);
            requestAnimationFrame(() => {
              rowRefs.current.get(activeLayerId)?.focus();
            });
          }}
        />
      )}

      {/* Multi-selection summary strip */}
      {effectiveSelectedLayers.length > 1 && (
        <div className="flex items-center justify-between px-2.5 py-1 bg-primary/10 border-b border-primary/25 text-[10px] text-primary shrink-0">
          <span className="font-medium">{effectiveSelectedLayers.length} layers selected</span>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="xs"
              aria-label="Group selected layers"
              onClick={onGroupSelectedLayers}
              className="h-5 px-1.5 text-[10px] text-primary hover:bg-primary/15"
            >
              Group
            </Button>
            <Button
              variant="ghost"
              size="xs"
              aria-label="Merge selected layers"
              onClick={onMergeSelected}
              className="h-5 px-1.5 text-[10px] text-primary hover:bg-primary/15"
            >
              Merge
            </Button>
          </div>
        </div>
      )}

      {/* Layer Stack Tree */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
        {uiLayers.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center text-xs text-muted-foreground">
            <span>No layers match the current filter.</span>
            {filterActive && (
              <Button
                variant="secondary"
                size="xs"
                aria-label="Clear layer filters"
                onClick={() => setFilter(DEFAULT_LAYER_FILTER)}
              >
                Clear Filters
              </Button>
            )}
          </div>
        ) : (
          <LayerTree
            aria-label="Layers"
            activeId={activeLayerId}
            count={uiLayers.length}
            onSelectLayer={handleTreeSelectLayer}
            onExtendSelection={selectRange}
            onSelectAll={handleSelectAllVisible}
            onToggleExpand={handleToggleGroupCollapse}
            onToggleVisibility={(id, solo) => {
              if (solo) {
                onSoloLayer(id);
              } else {
                const target = layers.find((l) => l.id === id);
                if (target) onUpdateLayer(id, { visible: !target.visible });
              }
            }}
            onToggleAlphaLock={(id) => onToggleAlphaLock([id])}
            onRenameLayer={(id) => {
              const target = layers.find((l) => l.id === id);
              if (target) startRename(target);
            }}
            onDeleteSelected={() => {
              if (canDeleteSelected) onDeleteSelectedLayers();
            }}
            onOpenProperties={(id) => {
              const target = layers.find((l) => l.id === id);
              if (target && onOpenLayerProperties) onOpenLayerProperties(target);
            }}
            onQuickOpacity={handleQuickOpacityDigit}
            className="flex flex-col outline-none"
          >
            {uiLayers.map((layer, index) => {
              const override = swipeOverrides?.[layer.id];
              const displayVisible = override?.visible ?? layer.visible;
              const displayLocked = override?.locked ?? layer.locked;
              const effectivelyVisible = isLayerVisible(layer, effectiveLayers, parentMap);
              const effectivelyLocked = isLayerEffectivelyLocked(layer, effectiveLayers, parentMap);
              const meta = hierarchyMetaMap.get(layer.id) ?? {
                level: 1,
                posInSet: index + 1,
                setSize: uiLayers.length,
              };
              const isRowDropTarget =
                dragState?.targetId === layer.id &&
                dragState.position !== null &&
                dragState.position !== 'root-bottom';

              return (
                <LayerRow
                  key={layer.id}
                  layer={layer}
                  index={index}
                  layers={layers}
                  activeFrame={activeFrame}
                  palette={palette}
                  width={width}
                  height={height}
                  meta={meta}
                  isActive={layer.id === activeLayerId}
                  isSelected={selectedSet.has(layer.id)}
                  isSoloTarget={soloTargetId === layer.id}
                  isAncestorContext={ancestorContextIds.has(layer.id)}
                  displayVisible={displayVisible}
                  effectivelyVisible={effectivelyVisible}
                  displayLocked={displayLocked}
                  effectivelyLocked={effectivelyLocked}
                  groupChildCount={groupChildCounts.get(layer.id) ?? 0}
                  thumbnailSize={viewPrefs.thumbnailSize}
                  thumbnailBounds={viewPrefs.thumbnailBounds}
                  isTouch={isTouch}
                  isEditing={editingId === layer.id}
                  editName={editName}
                  editInputRef={editInputRef}
                  isDragging={Boolean(dragState?.draggedIds.includes(layer.id))}
                  dropPosition={isRowDropTarget ? (dragState?.position as DropPosition) : null}
                  isCopyDrop={Boolean(dragState?.copy)}
                  tooltipController={rowTooltip}
                  onRowRef={handleRowRef}
                  onRowClick={handleRowClick}
                  onOpenContextMenu={handleOpenContextMenu}
                  onToggleGroupCollapse={handleToggleGroupCollapse}
                  onStartRename={startRename}
                  onEditNameChange={setEditName}
                  onCommitRename={commitRename}
                  onCancelRename={cancelRename}
                  onStartSwipe={handleStartSwipe}
                  onKeyboardToggleField={handleKeyboardToggleField}
                  onSoloLayer={onSoloLayer}
                  onSelectLayerPixels={onSelectLayerPixels}
                  onOpenProperties={onOpenLayerProperties}
                  onDragStart={handleDragStart}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onDragEnd={handleDragEnd}
                />
              );
            })}
          </LayerTree>
        )}

        {/* Root-bottom drop zone for moving nested layers to the bottom of the root stack */}
        <div
          onDragOver={(e) => {
            if (isFileDragEvent(e) || !dragStateRef.current) return;
            clearDwellTimer();
            e.preventDefault();
            const copy = e.altKey;
            e.dataTransfer.dropEffect = copy ? 'copy' : 'move';
            if (
              dragStateRef.current.targetId !== 'root-bottom' ||
              dragStateRef.current.copy !== copy
            ) {
              const next: DragState = {
                ...dragStateRef.current,
                targetId: 'root-bottom',
                position: 'root-bottom',
                copy,
              };
              dragStateRef.current = next;
              setDragState(next);
            }
          }}
          onDrop={handleDropRootBottom}
          className={cn(
            'min-h-[28px] w-full transition-colors',
            dragState?.targetId === 'root-bottom' &&
              (dragState.copy
                ? 'border-t-2 border-emerald-500 bg-emerald-500/10'
                : 'border-t-2 border-primary bg-primary/10')
          )}
        />
      </div>

      {/* Footer Toolbar */}
      <Toolbar
        aria-label="Layer actions"
        className="justify-between px-1.5 py-1 border-t border-border bg-panel-header/80 shrink-0"
      >
        <ToolbarGroup className="gap-0.5">
          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  variant="ghost"
                  size={isTouch ? 'md' : 'xs'}
                  aria-label="New layer"
                  onClick={onAddLayer}
                  className={cn(!isTouch && 'h-6 w-6')}
                />
              }
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>New Layer (Shift+N)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  variant="ghost"
                  size={isTouch ? 'md' : 'xs'}
                  aria-label="New layer group"
                  onClick={onAddGroupLayer}
                  className={cn(!isTouch && 'h-6 w-6')}
                />
              }
            >
              <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>New Group</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  variant="ghost"
                  size={isTouch ? 'md' : 'xs'}
                  aria-label="Duplicate selected layers"
                  disabled={!activeLayer}
                  onClick={onDuplicateSelectedLayers}
                  className={cn(!isTouch && 'h-6 w-6')}
                />
              }
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>Duplicate (Ctrl+J · Alt+Drag)</TooltipContent>
          </Tooltip>

          <ToolbarSeparator />

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  variant="ghost"
                  size={isTouch ? 'md' : 'xs'}
                  aria-label="Move layer up"
                  disabled={layers.length < 2}
                  onClick={() => onMoveLayerInStack('up')}
                  className={cn(!isTouch && 'h-6 w-6')}
                />
              }
            >
              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>Move Up (Ctrl+])</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  variant="ghost"
                  size={isTouch ? 'md' : 'xs'}
                  aria-label="Move layer down"
                  disabled={layers.length < 2}
                  onClick={() => onMoveLayerInStack('down')}
                  className={cn(!isTouch && 'h-6 w-6')}
                />
              }
            >
              <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>Move Down (Ctrl+[)</TooltipContent>
          </Tooltip>

          <Menu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <MenuTrigger
                    render={
                      <IconButton
                        variant="ghost"
                        size={isTouch ? 'md' : 'xs'}
                        aria-label="Layer merge and group options"
                        className={cn(!isTouch && 'h-6 w-6')}
                      />
                    }
                  />
                }
              >
                <LayersIcon className="w-3.5 h-3.5" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="top">Merge & Flatten operations</TooltipContent>
            </Tooltip>
            <MenuContent side="top" align="start" className="w-56">
              <MenuItem onSelect={() => onMergeDown()}>
                {activeLayer?.type === 'group' ? 'Merge Group' : 'Merge Down'}
                <MenuShortcut>Ctrl+M</MenuShortcut>
              </MenuItem>
              <MenuItem
                disabled={effectiveSelectedLayers.length < 2 && activeLayer?.type !== 'group'}
                onSelect={onMergeSelected}
              >
                Merge Selected
                <MenuShortcut>Ctrl+Shift+M</MenuShortcut>
              </MenuItem>
              <MenuItem onSelect={onMergeVisible}>
                Merge Visible
                <MenuShortcut>Ctrl+Shift+E</MenuShortcut>
              </MenuItem>
              <MenuItem onSelect={onStampVisible}>
                Stamp Visible to New Layer
                <MenuShortcut>Ctrl+Alt+Shift+E</MenuShortcut>
              </MenuItem>
              <MenuItem onSelect={onFlattenImage}>Flatten Image</MenuItem>
              <MenuSeparator />
              <MenuItem onSelect={onGroupSelectedLayers}>
                Group Selected
                <MenuShortcut>Ctrl+G</MenuShortcut>
              </MenuItem>
              <MenuItem
                disabled={!effectiveSelectedLayers.some((l) => l.type === 'group')}
                onSelect={onUngroupSelectedLayers}
              >
                Ungroup
                <MenuShortcut>Ctrl+Shift+G</MenuShortcut>
              </MenuItem>
            </MenuContent>
          </Menu>
        </ToolbarGroup>

        <Tooltip>
          <TooltipTrigger
            render={
              <IconButton
                variant="ghost"
                size={isTouch ? 'md' : 'xs'}
                aria-label="Delete selected layers"
                disabled={!canDeleteSelected}
                onClick={onDeleteSelectedLayers}
                className={cn(
                  'text-muted-foreground hover:text-destructive',
                  !isTouch && 'h-6 w-6'
                )}
              />
            }
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Delete Layer(s) (Del)</TooltipContent>
        </Tooltip>
      </Toolbar>

      {/* Shared tooltip instance for all layer row inline controls */}
      <Tooltip controller={rowTooltip}>
        <TooltipContent side="top">
          {(state: { payload?: unknown }) =>
            typeof state.payload === 'string' ? state.payload : null
          }
        </TooltipContent>
      </Tooltip>

      {/* Shared context menu instance for all layer rows */}
      <Menu controller={rowMenu}>
        <MenuContent<LayerMenuPayload> align="start" className="w-56">
          {(menuState) => {
            const ctxLayerId = menuState.payload?.layerId;
            const layer = ctxLayerId ? layers.find((l) => l.id === ctxLayerId) : undefined;
            if (!layer) return null;

            const isGroup = layer.type === 'group';
            const isSoloTarget = soloTargetId === layer.id;
            const targetLayers =
              selectedSet.has(layer.id) && effectiveSelectedLayers.length > 1
                ? effectiveSelectedLayers
                : [layer];
            const batchTargetIds = targetLayers.map((l) => l.id);
            const batchCount = batchTargetIds.length;
            const batchSuffix = batchCount > 1 ? ` (${batchCount})` : '';

            const allTargetsLocked = targetLayers.every((l) => l.locked);
            const allTargetsMoveLocked = targetLayers.every((l) => l.lockMovement);
            const allTargetsVisible = targetLayers.every((l) => l.visible);
            const pixelTargets = targetLayers.filter((l) => l.type !== 'group');
            const hasPixelTarget = pixelTargets.length > 0;
            const allPixelTargetsAlphaLocked =
              hasPixelTarget && pixelTargets.every((l) => l.lockAlpha);

            return (
              <>
                <MenuItem onSelect={() => startRename(layer)}>
                  <MenuItemIcon>
                    <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  <span>Rename Layer</span>
                  <MenuShortcut>F2</MenuShortcut>
                </MenuItem>

                {onOpenLayerProperties && (
                  <MenuItem onSelect={() => onOpenLayerProperties(layer)}>
                    <MenuItemIcon>
                      <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                    </MenuItemIcon>
                    <span>Layer Properties…</span>
                    <MenuShortcut>Alt+Enter</MenuShortcut>
                  </MenuItem>
                )}

                <MenuSeparator />

                <MenuItem
                  onSelect={() => {
                    if (batchCount > 1) onDuplicateSelectedLayers();
                    else onDuplicateLayer(layer.id);
                  }}
                >
                  <MenuItemIcon>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  <span>Duplicate{batchSuffix}</span>
                  <MenuShortcut>Ctrl+J</MenuShortcut>
                </MenuItem>

                {isGroup ? (
                  <MenuItem onSelect={() => onAddLayerToGroup(layer.id)}>
                    <MenuItemIcon>
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    </MenuItemIcon>
                    <span>New Layer Inside Group</span>
                  </MenuItem>
                ) : (
                  <MenuItem onSelect={onAddLayer}>
                    <MenuItemIcon>
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    </MenuItemIcon>
                    <span>New Layer Above</span>
                    <MenuShortcut>Shift+N</MenuShortcut>
                  </MenuItem>
                )}

                <MenuItem onSelect={onGroupSelectedLayers}>
                  <MenuItemIcon>
                    <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  <span>Group Selected{batchSuffix}</span>
                  <MenuShortcut>Ctrl+G</MenuShortcut>
                </MenuItem>

                {isGroup && (
                  <MenuItem onSelect={onUngroupSelectedLayers}>
                    <MenuItemIcon>
                      <FolderOutput className="w-3.5 h-3.5" aria-hidden="true" />
                    </MenuItemIcon>
                    <span>Ungroup</span>
                    <MenuShortcut>Ctrl+Shift+G</MenuShortcut>
                  </MenuItem>
                )}

                <MenuSeparator />

                <MenuItem onSelect={() => onSoloLayer(layer.id)}>
                  <MenuItemIcon>
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  <span>{isSoloTarget ? 'Restore Visibility (Unsolo)' : 'Solo Layer'}</span>
                  <MenuShortcut>Alt+Click</MenuShortcut>
                </MenuItem>

                <MenuItem
                  onSelect={() =>
                    applyBatchUpdate(
                      batchTargetIds,
                      { visible: !allTargetsVisible },
                      allTargetsVisible
                        ? `Hide${batchSuffix || ' Layer'}`
                        : `Show${batchSuffix || ' Layer'}`
                    )
                  }
                >
                  <MenuItemIcon>
                    {allTargetsVisible ? (
                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </MenuItemIcon>
                  <span>{allTargetsVisible ? `Hide${batchSuffix}` : `Show${batchSuffix}`}</span>
                </MenuItem>

                {onSelectLayerPixels && (
                  <MenuItem onSelect={() => onSelectLayerPixels(layer.id, 'replace')}>
                    <MenuItemIcon>
                      <BoxSelect className="w-3.5 h-3.5" aria-hidden="true" />
                    </MenuItemIcon>
                    <span>{isGroup ? 'Select Group Pixels' : 'Select Layer Pixels'}</span>
                    <MenuShortcut>Ctrl+Click</MenuShortcut>
                  </MenuItem>
                )}

                <MenuSeparator />

                {hasPixelTarget && (
                  <MenuItem onSelect={() => onToggleAlphaLock(batchTargetIds)}>
                    <MenuItemIcon>
                      <AlphaLockIcon size={14} />
                    </MenuItemIcon>
                    <span>
                      {allPixelTargetsAlphaLocked
                        ? `Unlock Alpha${batchSuffix}`
                        : `Lock Transparent Pixels${batchSuffix}`}
                    </span>
                    <MenuShortcut>/</MenuShortcut>
                  </MenuItem>
                )}

                <MenuItem
                  onSelect={() =>
                    applyBatchUpdate(
                      batchTargetIds,
                      { lockMovement: !allTargetsMoveLocked },
                      !allTargetsMoveLocked
                        ? `Lock Movement${batchSuffix}`
                        : `Unlock Movement${batchSuffix}`
                    )
                  }
                >
                  <MenuItemIcon>
                    <Move className="w-3.5 h-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  <span>
                    {allTargetsMoveLocked
                      ? `Unlock Movement${batchSuffix}`
                      : `Lock Movement${batchSuffix}`}
                  </span>
                </MenuItem>

                <MenuItem
                  onSelect={() =>
                    applyBatchUpdate(
                      batchTargetIds,
                      { locked: !allTargetsLocked },
                      !allTargetsLocked
                        ? `Lock Layer${batchSuffix}`
                        : `Unlock Layer${batchSuffix}`
                    )
                  }
                >
                  <MenuItemIcon>
                    {allTargetsLocked ? (
                      <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </MenuItemIcon>
                  <span>{allTargetsLocked ? `Unlock${batchSuffix}` : `Lock${batchSuffix}`}</span>
                </MenuItem>

                <MenuSub>
                  <MenuSubTrigger>
                    <Tag className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                    <span>Color Tag{batchSuffix}</span>
                  </MenuSubTrigger>
                  <MenuSubContent className="w-40">
                    <MenuItem
                      onSelect={() =>
                        applyBatchUpdate(
                          batchTargetIds,
                          { colorTag: undefined },
                          `Clear Color Tag${batchSuffix}`
                        )
                      }
                    >
                      <span className="w-3 h-3 rounded-full border border-border inline-block shrink-0" />
                      <span>None</span>
                      {!layer.colorTag && (
                        <Check className="w-3 h-3 ml-auto text-primary" aria-hidden="true" />
                      )}
                    </MenuItem>
                    <MenuSeparator />
                    {ENTITY_COLOR_TAGS.map((tag) => {
                      const activeTag = layer.colorTag === tag.id || layer.colorTag === tag.hex;
                      return (
                        <MenuItem
                          key={tag.id}
                          onSelect={() =>
                            applyBatchUpdate(
                              batchTargetIds,
                              { colorTag: tag.id },
                              `Tag ${tag.label}${batchSuffix}`
                            )
                          }
                        >
                          <span
                            className="w-3 h-3 rounded-full inline-block shrink-0"
                            style={{ backgroundColor: tag.hex }}
                          />
                          <span>{tag.label}</span>
                          {activeTag && (
                            <Check className="w-3 h-3 ml-auto text-primary" aria-hidden="true" />
                          )}
                        </MenuItem>
                      );
                    })}
                  </MenuSubContent>
                </MenuSub>

                <MenuSeparator />

                <MenuSub>
                  <MenuSubTrigger>
                    <LayersIcon className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                    <span>Merge & Stack</span>
                  </MenuSubTrigger>
                  <MenuSubContent className="w-52">
                    <MenuItem onSelect={() => onMergeDown(layer.id)}>
                      <span>{isGroup ? 'Merge Group' : 'Merge Down'}</span>
                      <MenuShortcut>Ctrl+M</MenuShortcut>
                    </MenuItem>
                    <MenuItem
                      disabled={effectiveSelectedLayers.length < 2 && !isGroup}
                      onSelect={onMergeSelected}
                    >
                      <span>Merge Selected</span>
                      <MenuShortcut>Ctrl+Shift+M</MenuShortcut>
                    </MenuItem>
                    <MenuItem onSelect={onMergeVisible}>
                      <span>Merge Visible</span>
                      <MenuShortcut>Ctrl+Shift+E</MenuShortcut>
                    </MenuItem>
                    <MenuItem onSelect={onStampVisible}>
                      <span>Stamp Visible</span>
                      <MenuShortcut>Ctrl+Alt+Shift+E</MenuShortcut>
                    </MenuItem>
                    <MenuItem onSelect={onFlattenImage}>
                      <span>Flatten Image</span>
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem onSelect={() => onMoveLayerInStack('top')}>
                      <MenuItemIcon>
                        <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                      </MenuItemIcon>
                      <span>Bring to Top</span>
                      <MenuShortcut>Ctrl+Shift+]</MenuShortcut>
                    </MenuItem>
                    <MenuItem onSelect={() => onMoveLayerInStack('bottom')}>
                      <MenuItemIcon>
                        <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                      </MenuItemIcon>
                      <span>Send to Bottom</span>
                      <MenuShortcut>Ctrl+Shift+[</MenuShortcut>
                    </MenuItem>
                  </MenuSubContent>
                </MenuSub>

                {hasPixelTarget && (
                  <MenuItem onSelect={() => onClearLayer(batchCount === 1 ? layer.id : undefined)}>
                    <MenuItemIcon>
                      <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                    </MenuItemIcon>
                    <span>Clear Pixels{batchSuffix}</span>
                  </MenuItem>
                )}

                <MenuSeparator />

                <MenuItem
                  destructive
                  disabled={!canDeleteSelected}
                  onSelect={() => {
                    if (batchCount > 1) onDeleteSelectedLayers();
                    else onDeleteLayer(layer.id);
                  }}
                >
                  <MenuItemIcon>
                    <Trash2 className="w-3.5 h-3.5 text-destructive" aria-hidden="true" />
                  </MenuItemIcon>
                  <span>Delete{batchSuffix}</span>
                  <MenuShortcut>Del</MenuShortcut>
                </MenuItem>
              </>
            );
          }}
        </MenuContent>
      </Menu>

      {/* Embedded Layer Properties Popover */}
      {activePropertiesLayer && onCloseLayerProperties && (
        <Popover
          open={Boolean(layerPropertiesState?.isOpen && activePropertiesLayer)}
          anchor={propertiesAnchorEl}
          onOpenChange={(open) => {
            if (!open) onCloseLayerProperties();
          }}
        >
          <PopoverContent
            side="left"
            align="start"
            sideOffset={12}
            className="w-auto p-3"
          >
            <PopoverArrow />
            <LazyChunkBoundary
              label="Layer Properties"
              fallback={<PanelLoadingFallback label="Loading properties…" delayMs={80} />}
            >
              <LayerPropertiesDialog
                isOpen
                isEmbedded
                layer={activePropertiesLayer}
                onClose={onCloseLayerProperties}
                onUpdateLayer={onUpdateLayer}
                onPreviewLayer={onPreviewLayer}
                onRevertPreview={onRevertLayerPreview}
              />
            </LazyChunkBoundary>
          </PopoverContent>
        </Popover>
      )}

      {/* External image drop overlay */}
      {isFileDragOver && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-1 z-40 flex flex-col items-center justify-center gap-1.5 rounded-md border-2 border-dashed border-primary bg-background/90 backdrop-blur-xs text-xs font-medium text-primary"
        >
          <Upload className="w-5 h-5" />
          <span>Drop image(s) as new layer</span>
        </div>
      )}
    </div>
  );
};
