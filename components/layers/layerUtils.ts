import { Layer, LayerBlendMode, PixelGrid } from '../../types';
import { ENTITY_COLOR_TAGS, resolveEntityColorHex } from '../../constants';
import { getGroupChildren, getLayerParentMap, isDescendant } from '../../utils';

export type ThumbnailSize = 'none' | 'small' | 'medium' | 'large';
export type ThumbnailBounds = 'canvas' | 'layer';
export type LayerKindFilter = 'all' | 'pixel' | 'group';
export type LayerAttributeFilter = 'hidden' | 'locked' | 'alphaLock' | 'nonNormalBlend';

export interface LayerFilterState {
  query: string;
  kind: LayerKindFilter;
  attributes: LayerAttributeFilter[];
  colorTag: string | null;
}

export const DEFAULT_LAYER_FILTER: LayerFilterState = {
  query: '',
  kind: 'all',
  attributes: [],
  colorTag: null,
};

export interface BlendModeEntry {
  value: LayerBlendMode;
  label: string;
  shortLabel: string;
}

export interface BlendModeGroup {
  group: string;
  modes: BlendModeEntry[];
}

export const BLEND_MODE_GROUPS: BlendModeGroup[] = [
  {
    group: 'Normal',
    modes: [{ value: 'normal', label: 'Normal', shortLabel: 'Normal' }],
  },
  {
    group: 'Darken',
    modes: [
      { value: 'darken', label: 'Darken', shortLabel: 'Darken' },
      { value: 'multiply', label: 'Multiply', shortLabel: 'Multiply' },
      { value: 'color-burn', label: 'Color Burn', shortLabel: 'C. Burn' },
    ],
  },
  {
    group: 'Lighten',
    modes: [
      { value: 'lighten', label: 'Lighten', shortLabel: 'Lighten' },
      { value: 'screen', label: 'Screen', shortLabel: 'Screen' },
      { value: 'color-dodge', label: 'Color Dodge', shortLabel: 'C. Dodge' },
      { value: 'addition', label: 'Add (Linear Dodge)', shortLabel: 'Add' },
    ],
  },
  {
    group: 'Contrast',
    modes: [
      { value: 'overlay', label: 'Overlay', shortLabel: 'Overlay' },
      { value: 'soft-light', label: 'Soft Light', shortLabel: 'Soft Lt' },
      { value: 'hard-light', label: 'Hard Light', shortLabel: 'Hard Lt' },
    ],
  },
  {
    group: 'Inversion & Math',
    modes: [
      { value: 'difference', label: 'Difference', shortLabel: 'Diff' },
      { value: 'exclusion', label: 'Exclusion', shortLabel: 'Excl' },
      { value: 'subtract', label: 'Subtract', shortLabel: 'Sub' },
      { value: 'divide', label: 'Divide', shortLabel: 'Div' },
    ],
  },
  {
    group: 'Component',
    modes: [
      { value: 'hue', label: 'Hue', shortLabel: 'Hue' },
      { value: 'saturation', label: 'Saturation', shortLabel: 'Sat' },
      { value: 'color', label: 'Color', shortLabel: 'Color' },
      { value: 'luminosity', label: 'Luminosity', shortLabel: 'Lum' },
    ],
  },
];

export const BLEND_MODE_LIST: BlendModeEntry[] = BLEND_MODE_GROUPS.flatMap((g) => g.modes);

export function getBlendModeLabel(mode: LayerBlendMode): string {
  return BLEND_MODE_LIST.find((m) => m.value === mode)?.label ?? 'Normal';
}

export function getBlendModeShortLabel(mode: LayerBlendMode): string {
  return BLEND_MODE_LIST.find((m) => m.value === mode)?.shortLabel ?? 'Normal';
}

export function getNextBlendMode(current: LayerBlendMode, delta: 1 | -1): LayerBlendMode {
  const idx = BLEND_MODE_LIST.findIndex((m) => m.value === current);
  const safeIdx = idx === -1 ? 0 : idx;
  const nextIdx = (safeIdx + delta + BLEND_MODE_LIST.length) % BLEND_MODE_LIST.length;
  return BLEND_MODE_LIST[nextIdx].value;
}

export function isLayerFilterActive(filter: LayerFilterState): boolean {
  return (
    filter.query.trim().length > 0 ||
    filter.kind !== 'all' ||
    filter.attributes.length > 0 ||
    filter.colorTag !== null
  );
}

export interface FilteredLayersResult {
  uiLayers: Layer[];
  matchedIds: Set<string>;
  ancestorContextIds: Set<string>;
  directMatchCount: number;
  parentMap: Map<string, Layer>;
}

function colorTagMatches(layerTag: string | undefined, filterTag: string): boolean {
  if (!layerTag) return false;
  const resolvedLayer = resolveEntityColorHex(layerTag)?.toLowerCase();
  const resolvedFilter = resolveEntityColorHex(filterTag)?.toLowerCase();
  if (resolvedLayer && resolvedFilter && resolvedLayer === resolvedFilter) return true;
  return layerTag.toLowerCase() === filterTag.toLowerCase();
}

function layerMatchesQuery(layer: Layer, query: string): boolean {
  if (!query) return true;
  if (layer.name.toLowerCase().includes(query)) return true;
  if (layer.blendMode && layer.blendMode.toLowerCase().includes(query)) return true;
  if (layer.colorTag) {
    const resolvedHex = resolveEntityColorHex(layer.colorTag)?.toLowerCase();
    const tagPreset = ENTITY_COLOR_TAGS.find(
      (t) => t.id === layer.colorTag || t.hex.toLowerCase() === resolvedHex
    );
    if (
      layer.colorTag.toLowerCase().includes(query) ||
      (tagPreset && tagPreset.label.toLowerCase().includes(query))
    ) {
      return true;
    }
  }
  if (query === 'locked' && (layer.locked || layer.lockMovement)) return true;
  if (query === 'alpha' && layer.lockAlpha) return true;
  if (query === 'hidden' && !layer.visible) return true;
  if (query === 'group' && layer.type === 'group') return true;
  return false;
}

function layerMatchesFilter(layer: Layer, filter: LayerFilterState): boolean {
  if (filter.kind === 'pixel' && layer.type === 'group') return false;
  if (filter.kind === 'group' && layer.type !== 'group') return false;
  if (filter.colorTag && !colorTagMatches(layer.colorTag, filter.colorTag)) return false;

  for (const attr of filter.attributes) {
    if (attr === 'hidden' && layer.visible) return false;
    if (attr === 'locked' && !layer.locked && !layer.lockMovement) return false;
    if (attr === 'alphaLock' && !layer.lockAlpha) return false;
    if (attr === 'nonNormalBlend' && (layer.blendMode === 'normal' || !layer.blendMode)) {
      return false;
    }
  }

  const normalizedQuery = filter.query.trim().toLowerCase();
  if (normalizedQuery && !layerMatchesQuery(layer, normalizedQuery)) return false;

  return true;
}

export function getVisibleUiLayers(
  layers: Layer[],
  filter: LayerFilterState = DEFAULT_LAYER_FILTER
): FilteredLayersResult {
  const parentMap = getLayerParentMap(layers);
  const reversed = layers.slice().reverse();
  const active = isLayerFilterActive(filter);

  if (!active) {
    const isHiddenByCollapsedAncestor = (layer: Layer): boolean => {
      let curr: Layer | undefined = layer;
      const visited = new Set<string>();
      while (curr) {
        if (visited.has(curr.id)) break;
        visited.add(curr.id);
        const parent = parentMap.get(curr.id);
        if (!parent) break;
        if (parent.collapsed) return true;
        curr = parent;
      }
      return false;
    };

    const uiLayers = reversed.filter((l) => !isHiddenByCollapsedAncestor(l));
    const allIds = new Set(uiLayers.map((l) => l.id));
    return {
      uiLayers,
      matchedIds: allIds,
      ancestorContextIds: new Set(),
      directMatchCount: uiLayers.length,
      parentMap,
    };
  }

  const matchedIds = new Set<string>();
  const includedIds = new Set<string>();

  for (const layer of reversed) {
    if (!layerMatchesFilter(layer, filter)) continue;
    matchedIds.add(layer.id);
    includedIds.add(layer.id);

    let curr: Layer | undefined = layer;
    const visited = new Set<string>();
    while (curr) {
      if (visited.has(curr.id)) break;
      visited.add(curr.id);
      const parent = parentMap.get(curr.id);
      if (!parent) break;
      includedIds.add(parent.id);
      curr = parent;
    }
  }

  const ancestorContextIds = new Set<string>();
  includedIds.forEach((id) => {
    if (!matchedIds.has(id)) ancestorContextIds.add(id);
  });

  const uiLayers = reversed.filter((l) => includedIds.has(l.id));
  return {
    uiLayers,
    matchedIds,
    ancestorContextIds,
    directMatchCount: matchedIds.size,
    parentMap,
  };
}

export function getGroupSubtreeGroupIds(layers: Layer[], groupId: string): string[] {
  const group = layers.find((l) => l.id === groupId);
  if (!group || group.type !== 'group') return [];
  const descendants = getGroupChildren(groupId, layers).filter((l) => l.type === 'group');
  return [groupId, ...descendants.map((d) => d.id)];
}

export interface LayerContentBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  w: number;
  h: number;
}

export function computeLayerContentBounds(
  grid: PixelGrid | undefined,
  width: number,
  height: number
): LayerContentBounds | null {
  if (!grid || width <= 0 || height <= 0) return null;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  const maxLen = Math.min(grid.length, width * height);

  for (let i = 0; i < maxLen; i++) {
    if (grid[i] === 0) continue;
    const x = i % width;
    const y = (i - x) / width;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  if (maxX < minX || maxY < minY) return null;
  return {
    minX,
    minY,
    maxX,
    maxY,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
  };
}

export interface AdjacentLayerSelectionResult {
  activeLayerId: string;
  selectedLayerIds: string[];
  anchorLayerId: string;
}

export function computeAdjacentLayerSelection(
  visibleUiLayerIds: string[],
  activeLayerId: string,
  selectedLayerIds: string[],
  anchorLayerId: string | null,
  direction: 'up' | 'down',
  extend: boolean
): AdjacentLayerSelectionResult | null {
  if (visibleUiLayerIds.length === 0) return null;

  const curIdx = visibleUiLayerIds.indexOf(activeLayerId);
  const delta = direction === 'up' ? -1 : 1;
  const nextIdx =
    curIdx === -1
      ? 0
      : Math.max(0, Math.min(visibleUiLayerIds.length - 1, curIdx + delta));
  const nextId = visibleUiLayerIds[nextIdx];

  if (!extend) {
    return {
      activeLayerId: nextId,
      selectedLayerIds: [nextId],
      anchorLayerId: nextId,
    };
  }

  const effectiveAnchor =
    anchorLayerId && visibleUiLayerIds.includes(anchorLayerId)
      ? anchorLayerId
      : curIdx !== -1
        ? activeLayerId
        : nextId;
  const anchorIdx = visibleUiLayerIds.indexOf(effectiveAnchor);
  const start = Math.min(anchorIdx, nextIdx);
  const end = Math.max(anchorIdx, nextIdx);
  const rangeIds = visibleUiLayerIds.slice(start, end + 1);

  if (
    nextId === activeLayerId &&
    rangeIds.length === selectedLayerIds.length &&
    rangeIds.every((id) => selectedLayerIds.includes(id))
  ) {
    return null;
  }

  return {
    activeLayerId: nextId,
    selectedLayerIds: rangeIds,
    anchorLayerId: effectiveAnchor,
  };
}

export type StackMovePosition = 'before' | 'after' | 'inside' | 'outside' | 'root-bottom';

export interface StackMoveTarget {
  targetId: string;
  position: StackMovePosition;
}

export function computeStackMoveTarget(
  layers: Layer[],
  rootIds: string[],
  direction: 'up' | 'down' | 'top' | 'bottom'
): StackMoveTarget | null {
  if (layers.length < 2 || rootIds.length === 0) return null;

  const dedupRoots = rootIds.filter(
    (id) =>
      layers.some((l) => l.id === id) &&
      !rootIds.some((other) => other !== id && isDescendant(id, other, layers))
  );
  if (dedupRoots.length === 0) return null;

  const uiOrder = layers.slice().reverse();
  const parentMap = getLayerParentMap(layers);
  const memberIds = new Set<string>();
  for (const id of dedupRoots) {
    memberIds.add(id);
    const layer = layers.find((item) => item.id === id);
    if (layer?.type === 'group') {
      getGroupChildren(id, layers).forEach((desc) => memberIds.add(desc.id));
    }
  }

  if (direction === 'top') {
    const topOther = uiOrder.find((l) => !memberIds.has(l.id));
    return topOther ? { targetId: topOther.id, position: 'before' } : null;
  }

  if (direction === 'bottom') {
    return { targetId: 'root-bottom', position: 'root-bottom' };
  }

  const rootUiIndices = dedupRoots
    .map((id) => uiOrder.findIndex((l) => l.id === id))
    .filter((i) => i !== -1);
  if (rootUiIndices.length === 0) return null;

  const singleRoot = dedupRoots.length === 1 ? layers.find((l) => l.id === dedupRoots[0]) : undefined;
  const singleParent = singleRoot ? parentMap.get(singleRoot.id) : undefined;

  if (direction === 'up') {
    const minUiIdx = Math.min(...rootUiIndices);
    if (minUiIdx <= 0) return null;
    const above = uiOrder[minUiIdx - 1];
    if (!above || memberIds.has(above.id)) return null;

    if (singleParent && above.id === singleParent.id) {
      return { targetId: singleParent.id, position: 'before' };
    }

    if (above.type === 'group' && !above.collapsed) {
      return { targetId: above.id, position: 'inside' };
    }

    let collapsedAncestor: Layer | null = null;
    let curr: Layer | undefined = above;
    const visited = new Set<string>();
    while (curr) {
      if (visited.has(curr.id)) break;
      visited.add(curr.id);
      const p = parentMap.get(curr.id);
      if (!p) break;
      if (p.collapsed) collapsedAncestor = p;
      curr = p;
    }
    if (collapsedAncestor && !memberIds.has(collapsedAncestor.id)) {
      return { targetId: collapsedAncestor.id, position: 'before' };
    }

    const aboveParent = parentMap.get(above.id);
    if (
      aboveParent &&
      !aboveParent.collapsed &&
      (!singleParent || aboveParent.id !== singleParent.id) &&
      !memberIds.has(aboveParent.id)
    ) {
      return { targetId: above.id, position: 'after' };
    }

    return { targetId: above.id, position: 'before' };
  }

  let maxMemberUiIdx = -1;
  uiOrder.forEach((l, idx) => {
    if (memberIds.has(l.id) && idx > maxMemberUiIdx) maxMemberUiIdx = idx;
  });

  if (maxMemberUiIdx === -1) return null;
  const below = uiOrder[maxMemberUiIdx + 1];

  if (!below) {
    if (singleParent && singleRoot) {
      return { targetId: singleRoot.id, position: 'outside' };
    }
    return null;
  }

  if (singleParent && singleRoot && !isDescendant(below.id, singleParent.id, layers)) {
    return { targetId: singleRoot.id, position: 'outside' };
  }

  if (below.type === 'group' && !below.collapsed) {
    return { targetId: below.id, position: 'inside' };
  }

  return { targetId: below.id, position: 'after' };
}

export interface QuickOpacityBuffer {
  firstDigit: string;
  timestamp: number;
}

export function computeQuickOpacity(
  digit: string,
  prevBuffer: QuickOpacityBuffer | null,
  now: number,
  windowMs = 650
): { opacity: number; nextBuffer: QuickOpacityBuffer | null } | null {
  if (!/^[0-9]$/.test(digit)) return null;

  if (prevBuffer && now - prevBuffer.timestamp <= windowMs) {
    const combined = Number(`${prevBuffer.firstDigit}${digit}`);
    return {
      opacity: Math.max(0, Math.min(100, combined)),
      nextBuffer: null,
    };
  }

  const single = digit === '0' ? 100 : Number(digit) * 10;
  return {
    opacity: single,
    nextBuffer: { firstDigit: digit, timestamp: now },
  };
}

export interface TreeItemHierarchyMeta {
  level: number;
  posInSet: number;
  setSize: number;
  parentId?: string;
}

export function computeTreeHierarchyMeta(
  uiLayers: Layer[],
  parentMap: Map<string, Layer>
): Map<string, TreeItemHierarchyMeta> {
  const visibleIds = new Set(uiLayers.map((l) => l.id));
  const siblingsByParent = new Map<string, Layer[]>();
  const resolvedParent = new Map<string, string | undefined>();

  for (const layer of uiLayers) {
    const rawParent = parentMap.get(layer.id);
    const parentId = rawParent && visibleIds.has(rawParent.id) ? rawParent.id : undefined;
    resolvedParent.set(layer.id, parentId);
    const key = parentId ?? '__root__';
    const list = siblingsByParent.get(key) ?? [];
    list.push(layer);
    siblingsByParent.set(key, list);
  }

  const meta = new Map<string, TreeItemHierarchyMeta>();
  for (const layer of uiLayers) {
    const parentId = resolvedParent.get(layer.id);
    const siblings = siblingsByParent.get(parentId ?? '__root__') ?? [layer];
    const posInSet = siblings.findIndex((s) => s.id === layer.id) + 1;
    let level = 1;
    let currParent = parentId;
    const visited = new Set<string>([layer.id]);
    while (currParent && !visited.has(currParent)) {
      visited.add(currParent);
      level++;
      currParent = resolvedParent.get(currParent);
    }
    meta.set(layer.id, {
      level,
      posInSet: Math.max(1, posInSet),
      setSize: Math.max(1, siblings.length),
      parentId,
    });
  }
  return meta;
}

export type LayerDropPosition = 'before' | 'after' | 'inside' | 'outside';

export function computeLayerDropPosition(
  targetLayer: Layer,
  relY: number,
  offsetX: number,
  targetLevel: number
): LayerDropPosition {
  const isGroup = targetLayer.type === 'group';
  const depth = Math.max(0, targetLevel - 1);
  const indentEdgePx = 8 + depth * 14;
  const wantsOutdent = depth > 0 && offsetX < indentEdgePx;

  if (isGroup) {
    if (relY < 0.25) return 'before';
    if (relY > 0.75) return wantsOutdent ? 'outside' : 'after';
    return 'inside';
  }

  if (relY < 0.5) return 'before';
  return wantsOutdent ? 'outside' : 'after';
}
