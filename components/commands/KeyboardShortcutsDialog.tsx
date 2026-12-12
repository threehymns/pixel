import React, { useRef, useState } from 'react';
import { Command } from '../../types';
import { ModalShell } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input, InputClear, InputGroup } from '../ui/input';
import { StudioSelect } from '../ui/select';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '../ui/segmented-control';
import { studioConfirm } from '../ui/alert-dialog';
import { toast } from '../ui/toast';
import {
  AlertTriangle,
  ArrowRightLeft,
  Download,
  RotateCcw,
  Search,
  Upload,
} from '../Icons';
import {
  KEYMAP_PRESETS,
  KeymapPresetId,
  clearCommandShortcut,
  exportKeymapJson,
  findShortcutConflicts,
  formatChordForDisplay,
  importKeymapSnapshot,
  normalizeChord,
  parseImportedKeymapJson,
  replaceConflictingShortcut,
  resetAllShortcuts,
  resetCommandShortcut,
  resolveCommandChords,
  setCommandShortcut,
  setKeymapPreset,
  swapCommandShortcuts,
  useIsMac,
  useKeymapSnapshot,
} from './keymap';
import { ShortcutRecorderControl } from './ShortcutRecorderControl';

export interface KeyboardShortcutsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  commands: Command[];
}

type FilterMode = 'all' | 'customized' | 'conflicts' | 'unbound';
type CategoryFilter = 'all' | Command['category'];

const CATEGORY_OPTIONS: readonly { value: CategoryFilter; label: string }[] = [
  { value: 'all', label: 'All Categories' },
  { value: 'File', label: 'File' },
  { value: 'Edit', label: 'Edit' },
  { value: 'Tools', label: 'Tools' },
  { value: 'View', label: 'View' },
  { value: 'Select', label: 'Select' },
  { value: 'Layer', label: 'Layer' },
  { value: 'Sprite', label: 'Sprite' },
];

const PRESET_OPTIONS = KEYMAP_PRESETS.map((p) => ({
  value: p.id,
  label: p.name,
}));

interface PendingConflict {
  commandId: string;
  chord: string;
  previousChords: string[];
  conflictingIds: string[];
}

export const KeyboardShortcutsDialog: React.FC<KeyboardShortcutsDialogProps> = ({
  isOpen,
  onClose,
  commands,
}) => {
  const snapshot = useKeymapSnapshot();
  const isMac = useIsMac();
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [pendingConflict, setPendingConflict] = useState<PendingConflict | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const commandById = new Map<string, Command>();
  const resolvedEntries = commands.map((cmd) => {
    commandById.set(cmd.id, cmd);
    const chords = resolveCommandChords(cmd.id, cmd.defaultKeys, snapshot);
    const defaultChords = resolveCommandChords(cmd.id, cmd.defaultKeys, {
      preset: snapshot.preset,
      overrides: {},
    });
    const isCustomized = cmd.id in snapshot.overrides;
    return {
      cmd,
      chords,
      primaryChord: chords[0] ?? null,
      secondaryChords: chords.slice(1),
      defaultPrimary: defaultChords[0] ?? null,
      isCustomized,
    };
  });

  const conflictsByChord = findShortcutConflicts(
    resolvedEntries.map((entry) => ({ id: entry.cmd.id, chords: entry.chords }))
  );

  const conflictingCommandIds = new Set<string>();
  for (const ids of conflictsByChord.values()) {
    for (const id of ids) {
      conflictingCommandIds.add(id);
    }
  }

  let customizedCount = 0;
  let unboundCount = 0;
  for (const entry of resolvedEntries) {
    if (entry.isCustomized) customizedCount++;
    if (entry.chords.length === 0) unboundCount++;
  }
  const conflictCount = conflictingCommandIds.size;

  const trimmedQuery = query.trim().toLowerCase();
  const normalizedQueryChord = normalizeChord(trimmedQuery);

  const filteredEntries = resolvedEntries.filter((entry) => {
    if (categoryFilter !== 'all' && entry.cmd.category !== categoryFilter) {
      return false;
    }
    if (filterMode === 'customized' && !entry.isCustomized) return false;
    if (filterMode === 'conflicts' && !conflictingCommandIds.has(entry.cmd.id)) return false;
    if (filterMode === 'unbound' && entry.chords.length > 0) return false;

    if (!trimmedQuery) return true;

    const haystacks = [
      entry.cmd.label.toLowerCase(),
      entry.cmd.category.toLowerCase(),
      entry.cmd.id.toLowerCase(),
      ...(entry.cmd.keywords ?? []).map((k) => k.toLowerCase()),
      ...entry.chords.map((c) => c.toLowerCase()),
      ...entry.chords.map((c) => formatChordForDisplay(c, isMac).toLowerCase()),
    ];

    if (haystacks.some((h) => h.includes(trimmedQuery))) {
      return true;
    }
    if (normalizedQueryChord && entry.chords.includes(normalizedQueryChord)) {
      return true;
    }
    return false;
  });

  const activePresetMeta =
    KEYMAP_PRESETS.find((p) => p.id === snapshot.preset) ?? KEYMAP_PRESETS[0];

  const handleExport = () => {
    const json = exportKeymapJson(snapshot);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `pixelforge-keymap-${snapshot.preset}.json`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success('Keymap exported as JSON');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedKeymapJson(text);
      importKeymapSnapshot(imported);
      setPendingConflict(null);
      toast.success(`Imported keymap (${Object.keys(imported.overrides).length} overrides)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to import keymap');
    }
  };

  const handleResetAll = async () => {
    const confirmed = await studioConfirm({
      title: 'Reset all keyboard shortcuts?',
      description:
        'This clears all custom key overrides and restores the active keymap preset defaults.',
      confirmLabel: 'Reset Shortcuts',
      destructive: true,
    });
    if (confirmed) {
      resetAllShortcuts(false);
      setPendingConflict(null);
      toast.success('Custom shortcuts reset to preset defaults');
    }
  };

  const handleRecordChange = (
    entry: (typeof resolvedEntries)[number],
    nextChord: string | null,
    reason: string
  ) => {
    const cmdId = entry.cmd.id;
    if (reason === 'reset') {
      resetCommandShortcut(cmdId);
      if (pendingConflict?.commandId === cmdId) setPendingConflict(null);
      return;
    }
    if (reason === 'clear' || nextChord === null) {
      clearCommandShortcut(cmdId);
      if (pendingConflict?.commandId === cmdId) setPendingConflict(null);
      return;
    }

    const previousChords = entry.chords;
    const conflictingIds = resolvedEntries
      .filter((other) => other.cmd.id !== cmdId && other.chords.includes(nextChord))
      .map((other) => other.cmd.id);

    setCommandShortcut(cmdId, [nextChord]);

    if (conflictingIds.length > 0) {
      setPendingConflict({
        commandId: cmdId,
        chord: nextChord,
        previousChords,
        conflictingIds,
      });
    } else if (pendingConflict?.commandId === cmdId) {
      setPendingConflict(null);
    }
  };

  const footer = (
    <div className="flex w-full items-center justify-between gap-2">
      <div className="flex items-center gap-1.5">
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleImportFile}
          className="hidden"
          aria-label="Import keymap JSON file"
        />
        <Button
          variant="outline"
          size="xs"
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload className="h-3 w-3" aria-hidden="true" />
          <span>Import</span>
        </Button>
        <Button variant="outline" size="xs" onClick={handleExport}>
          <Download className="h-3 w-3" aria-hidden="true" />
          <span>Export</span>
        </Button>
        <Button
          variant="ghost"
          size="xs"
          disabled={customizedCount === 0}
          onClick={handleResetAll}
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          <span>Reset All</span>
        </Button>
      </div>
      <Button variant="primary" size="xs" onClick={onClose}>
        Done
      </Button>
    </div>
  );

  return (
    <ModalShell
      open={isOpen}
      onClose={onClose}
      title="Keyboard Shortcuts"
      subtitle={activePresetMeta.description}
      maxWidthClassName="max-w-3xl"
      bodyClassName="flex flex-col overflow-hidden p-0"
      footer={footer}
    >
      <div className="flex flex-col gap-2.5 border-b border-border bg-muted/20 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-[14rem] flex-1">
            <InputGroup>
              <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <Input
                value={query}
                onValueChange={(next) => setQuery(next)}
                aria-label="Search commands or shortcuts"
                placeholder="Search action, category, or key (e.g. merge, alt+n, ⌘z)…"
                className="h-full border-0 bg-transparent px-0 focus-visible:ring-0"
              />
              {query && <InputClear onClick={() => setQuery('')} />}
            </InputGroup>
          </div>

          <div className="w-44 shrink-0">
            <StudioSelect<KeymapPresetId>
              aria-label="Keymap preset"
              value={snapshot.preset}
              options={PRESET_OPTIONS}
              onValueChange={(next) => {
                setKeymapPreset(next);
                setPendingConflict(null);
              }}
            />
          </div>

          <div className="w-36 shrink-0">
            <StudioSelect<CategoryFilter>
              aria-label="Filter by category"
              value={categoryFilter}
              options={CATEGORY_OPTIONS}
              onValueChange={(next) => setCategoryFilter(next)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="w-full max-w-md">
            <SegmentedControl<FilterMode>
              aria-label="Filter shortcuts by status"
              value={filterMode}
              onValueChange={(next) => {
                if (next) setFilterMode(next);
              }}
            >
              <SegmentedControlIndicator />
              <SegmentedControlItem value="all">All ({commands.length})</SegmentedControlItem>
              <SegmentedControlItem value="customized">
                Custom ({customizedCount})
              </SegmentedControlItem>
              <SegmentedControlItem value="conflicts">
                Conflicts ({conflictCount})
              </SegmentedControlItem>
              <SegmentedControlItem value="unbound">
                Unbound ({unboundCount})
              </SegmentedControlItem>
            </SegmentedControl>
          </div>

          {conflictCount > 0 && filterMode !== 'conflicts' && (
            <button
              type="button"
              onClick={() => setFilterMode('conflicts')}
              className="inline-flex items-center gap-1.5 rounded border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px] font-medium text-destructive transition-colors hover:bg-destructive/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{conflictCount} conflicting bindings</span>
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-border/60">
        {filteredEntries.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-xs text-muted-foreground">
            <span>No shortcuts match your current filter.</span>
            {(query || filterMode !== 'all' || categoryFilter !== 'all') && (
              <Button
                variant="outline"
                size="xs"
                onClick={() => {
                  setQuery('');
                  setFilterMode('all');
                  setCategoryFilter('all');
                }}
              >
                Clear Filters
              </Button>
            )}
          </div>
        ) : (
          filteredEntries.map((entry) => {
            const { cmd, primaryChord, secondaryChords, defaultPrimary, isCustomized } = entry;
            const conflictIds = primaryChord
              ? (conflictsByChord.get(primaryChord) ?? []).filter((id) => id !== cmd.id)
              : [];
            const conflictLabels = conflictIds
              .map((id) => commandById.get(id)?.label ?? id)
              .join(', ');
            const showResolution =
              pendingConflict?.commandId === cmd.id && conflictIds.length > 0;

            return (
              <div
                key={cmd.id}
                className="flex flex-col gap-1.5 px-4 py-2 transition-colors hover:bg-accent/30"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-xs font-medium text-foreground">
                        {cmd.label}
                      </span>
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {cmd.category}
                      </span>
                      {isCustomized && (
                        <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                          Custom
                        </span>
                      )}
                      {cmd.springLoadTool && (
                        <span className="hidden shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline">
                          Spring-loaded
                        </span>
                      )}
                    </div>
                    {secondaryChords.length > 0 && (
                      <div className="mt-0.5 text-[10px] text-muted-foreground">
                        Also:{' '}
                        {secondaryChords
                          .map((c) => formatChordForDisplay(c, isMac))
                          .join(', ')}
                      </div>
                    )}
                  </div>

                  <ShortcutRecorderControl
                    value={primaryChord}
                    defaultBinding={defaultPrimary}
                    commandLabel={cmd.label}
                    conflictLabel={conflictLabels || null}
                    isMac={isMac}
                    onValueChange={(next, details) =>
                      handleRecordChange(entry, next, details.reason)
                    }
                  />
                </div>

                {conflictIds.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        Also bound to <strong>{conflictLabels}</strong>
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {showResolution && conflictIds.length === 1 && (
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            swapCommandShortcuts(
                              cmd.id,
                              pendingConflict.chord,
                              conflictIds[0],
                              pendingConflict.previousChords
                            );
                            setPendingConflict(null);
                          }}
                        >
                          <ArrowRightLeft className="h-3 w-3" aria-hidden="true" />
                          <span>Swap</span>
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => {
                          if (!primaryChord) return;
                          replaceConflictingShortcut(cmd.id, primaryChord, conflictIds);
                          setPendingConflict(null);
                        }}
                      >
                        Keep Here (Unbind Other)
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
        <span className="font-medium text-foreground">Built-in Canvas Gestures:</span>
        <span>
          <kbd className="font-mono text-foreground">Space</kbd> Pan
        </span>
        <span>
          <kbd className="font-mono text-foreground">{isMac ? '⌥' : 'Alt'}</kbd> Eyedropper
        </span>
        <span>
          <kbd className="font-mono text-foreground">Hold Tool Key</kbd> Spring-Loaded Tool
        </span>
        <span>
          <kbd className="font-mono text-foreground">0–9</kbd> Move Opacity
        </span>
        <span>
          <kbd className="font-mono text-foreground">Arrows</kbd> Nudge ({isMac ? '⇧' : 'Shift'} 10px)
        </span>
        <span>
          <kbd className="font-mono text-foreground">F10</kbd> Menubar
        </span>
      </div>
    </ModalShell>
  );
};
