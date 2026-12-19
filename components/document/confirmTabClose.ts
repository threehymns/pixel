import { studioConfirm } from '../ui/alert-dialog';

export interface ClosableTabInfo {
  id: string;
  title: string;
  isDirty: boolean;
  isPinned?: boolean;
}

export async function confirmCloseSingleTab(tab: ClosableTabInfo): Promise<boolean> {
  if (!tab.isDirty) return true;
  return studioConfirm({
    title: `Close "${tab.title}"?`,
    description: 'This document has unsaved changes. Closing it will discard those changes.',
    confirmLabel: 'Discard & Close',
    cancelLabel: 'Cancel',
    destructive: true,
    agentConfirm: `Discard unsaved changes and close ${tab.title}`,
  });
}

export async function confirmCloseTabs(
  targets: readonly ClosableTabInfo[],
  scopeLabel: string
): Promise<boolean> {
  const unpinned = targets.filter((t) => !t.isPinned);
  if (unpinned.length === 0) return false;
  const dirty = unpinned.filter((t) => t.isDirty);
  if (dirty.length === 0) return true;
  if (dirty.length === 1) {
    return confirmCloseSingleTab(dirty[0]);
  }
  const preview = dirty
    .slice(0, 3)
    .map((t) => t.title)
    .join(', ');
  const suffix = dirty.length > 3 ? ` and ${dirty.length - 3} more` : '';
  return studioConfirm({
    title: `${scopeLabel}?`,
    description: `${dirty.length} tabs have unsaved changes (${preview}${suffix}). Closing them will discard those changes.`,
    confirmLabel: 'Discard & Close',
    cancelLabel: 'Cancel',
    destructive: true,
    agentConfirm: `Discard unsaved changes in ${dirty.length} tabs and close them`,
  });
}
