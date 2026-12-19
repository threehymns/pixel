import type { ColorMode } from '../../types';

export interface TabLike {
  id: string;
  title: string;
  isDirty: boolean;
  isPinned?: boolean;
  width?: number;
  height?: number;
  colorMode?: ColorMode;
  frameCount?: number;
  hasFileHandle?: boolean;
}

export function splitTabFilename(title: string): { base: string; ext: string } {
  const trimmed = title.trim();
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx >= trimmed.length - 1) {
    return { base: trimmed, ext: '' };
  }
  const ext = trimmed.slice(dotIdx);
  if (ext.length > 10 || /\s/.test(ext)) {
    return { base: trimmed, ext: '' };
  }
  return { base: trimmed.slice(0, dotIdx), ext };
}

export function getNextUntitledTitle(existingTitles: readonly string[]): string {
  const used = new Set<number>();
  for (let i = 0; i < existingTitles.length; i++) {
    const match = /^Untitled-(\d+)$/i.exec(existingTitles[i].trim());
    if (match) {
      used.add(Number(match[1]));
    }
  }
  let n = 1;
  while (used.has(n)) n++;
  return `Untitled-${n}`;
}

export function getDuplicateTitle(sourceTitle: string, existingTitles: readonly string[]): string {
  const existing = new Set(existingTitles.map((t) => t.toLowerCase()));
  const { base, ext } = splitTabFilename(sourceTitle || 'Untitled');
  const candidate = `${base} copy${ext}`;
  if (!existing.has(candidate.toLowerCase())) {
    return candidate;
  }
  let n = 2;
  while (existing.has(`${base} copy ${n}${ext}`.toLowerCase())) {
    n++;
  }
  return `${base} copy ${n}${ext}`;
}

export function getTabDisplayMeta(tab: TabLike): {
  shortMode: string | null;
  dimsLabel: string | null;
  fullModeLabel: string | null;
} {
  const dimsLabel =
    typeof tab.width === 'number' && typeof tab.height === 'number'
      ? `${tab.width}×${tab.height}`
      : null;

  let shortMode: string | null = null;
  let fullModeLabel: string | null = null;
  if (tab.colorMode === 'indexed') {
    shortMode = 'IDX';
    fullModeLabel = 'Indexed';
  } else if (tab.colorMode === 'rgba') {
    fullModeLabel = 'RGBA';
  }

  return { shortMode, dimsLabel, fullModeLabel };
}

export function getPinnedTabCount<T extends { isPinned?: boolean }>(tabs: readonly T[]): number {
  let count = 0;
  for (let i = 0; i < tabs.length; i++) {
    if (tabs[i].isPinned) count++;
  }
  return count;
}

export function partitionPinnedTabs<T extends { isPinned?: boolean }>(tabs: readonly T[]): T[] {
  const pinned: T[] = [];
  const unpinned: T[] = [];
  for (let i = 0; i < tabs.length; i++) {
    if (tabs[i].isPinned) pinned.push(tabs[i]);
    else unpinned.push(tabs[i]);
  }
  return pinned.length === 0 || pinned.length === tabs.length
    ? tabs.slice()
    : [...pinned, ...unpinned];
}

export function getPinBounds<T extends { id: string; isPinned?: boolean }>(
  tabs: readonly T[],
  tabId: string
): { min: number; max: number } {
  const tab = tabs.find((t) => t.id === tabId);
  if (!tab || tabs.length === 0) return { min: 0, max: Math.max(0, tabs.length - 1) };
  const pinnedCount = getPinnedTabCount(tabs);
  if (tab.isPinned) {
    return { min: 0, max: Math.max(0, pinnedCount - 1) };
  }
  return { min: pinnedCount, max: Math.max(pinnedCount, tabs.length - 1) };
}

export function reorderOrderWithPins(
  currentTabs: readonly { id: string; isPinned?: boolean }[],
  nextOrderIds: readonly string[]
): string[] {
  const byId = new Map(currentTabs.map((t) => [t.id, t]));
  const pinned: string[] = [];
  const unpinned: string[] = [];
  for (let i = 0; i < nextOrderIds.length; i++) {
    const id = nextOrderIds[i];
    const item = byId.get(id);
    if (!item) continue;
    if (item.isPinned) pinned.push(id);
    else unpinned.push(id);
  }
  return [...pinned, ...unpinned];
}

export function reorderTabsWithPins<T extends { id: string; isPinned?: boolean }>(
  tabs: readonly T[],
  fromId: string,
  targetIndex: number
): T[] {
  const fromIdx = tabs.findIndex((t) => t.id === fromId);
  if (fromIdx === -1) return tabs.slice();

  const { min, max } = getPinBounds(tabs, fromId);
  const clampedTarget = Math.max(min, Math.min(max, targetIndex));
  if (clampedTarget === fromIdx) return tabs.slice();

  const next = tabs.slice();
  const [moved] = next.splice(fromIdx, 1);
  next.splice(clampedTarget, 0, moved);
  return partitionPinnedTabs(next);
}

export function filterTabsByQuery<T extends TabLike>(tabs: readonly T[], query: string): T[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return tabs.slice();
  const terms = trimmed.split(/\s+/);
  return tabs.filter((tab) => {
    const { fullModeLabel, dimsLabel, shortMode } = getTabDisplayMeta(tab);
    const haystack = [
      tab.title,
      dimsLabel ?? '',
      shortMode ?? '',
      fullModeLabel ?? '',
      tab.isDirty ? 'unsaved dirty modified' : 'saved clean',
      tab.isPinned ? 'pinned' : '',
    ]
      .join(' ')
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

export function computeRevealScrollLeft(
  viewportWidth: number,
  currentScrollLeft: number,
  itemLeft: number,
  itemWidth: number,
  padding = 24
): number | null {
  if (viewportWidth <= 0) return null;
  const viewStart = currentScrollLeft;
  const viewEnd = currentScrollLeft + viewportWidth;
  const itemEnd = itemLeft + itemWidth;

  if (itemLeft < viewStart + padding) {
    return Math.max(0, itemLeft - padding);
  }
  if (itemEnd > viewEnd - padding) {
    return Math.max(0, itemEnd - viewportWidth + padding);
  }
  return null;
}

export function findMovedTab(
  prevIds: readonly string[],
  rawNextIds: readonly string[]
): { fromId: string; targetIndex: number } | null {
  if (prevIds.length !== rawNextIds.length || prevIds.length < 2) return null;

  let unchanged = true;
  for (let i = 0; i < prevIds.length; i++) {
    if (prevIds[i] !== rawNextIds[i]) {
      unchanged = false;
      break;
    }
  }
  if (unchanged) return null;

  for (let i = 0; i < prevIds.length; i++) {
    const candidate = prevIds[i];
    const withoutPrev = prevIds.filter((id) => id !== candidate);
    const withoutNext = rawNextIds.filter((id) => id !== candidate);
    let matches = withoutPrev.length === withoutNext.length;
    if (matches) {
      for (let j = 0; j < withoutPrev.length; j++) {
        if (withoutPrev[j] !== withoutNext[j]) {
          matches = false;
          break;
        }
      }
    }
    if (matches) {
      const targetIndex = rawNextIds.indexOf(candidate);
      if (targetIndex !== -1 && targetIndex !== i) {
        return { fromId: candidate, targetIndex };
      }
    }
  }

  // Fallback for multi-position shifts: pick the id with the largest displacement.
  let bestId: string | null = null;
  let bestDist = 0;
  let bestTarget = -1;
  for (let i = 0; i < rawNextIds.length; i++) {
    const id = rawNextIds[i];
    const oldIdx = prevIds.indexOf(id);
    if (oldIdx === -1) continue;
    const dist = Math.abs(i - oldIdx);
    if (dist > bestDist) {
      bestDist = dist;
      bestId = id;
      bestTarget = i;
    }
  }
  return bestId ? { fromId: bestId, targetIndex: bestTarget } : null;
}

export function formatTabSubtitle(tab: TabLike): string {
  const { dimsLabel, fullModeLabel } = getTabDisplayMeta(tab);
  const parts: string[] = [];
  if (dimsLabel) parts.push(`${dimsLabel} px`);
  if (fullModeLabel) parts.push(fullModeLabel);
  if (typeof tab.frameCount === 'number' && tab.frameCount > 1) {
    parts.push(`${tab.frameCount} frames`);
  }
  if (tab.isPinned) parts.push('Pinned');
  if (tab.isDirty) parts.push('Unsaved');
  return parts.join(' · ');
}

