import React, { useState } from 'react';
import {
  Command as CommandRoot,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemText,
  CommandList,
  CommandSeparator,
  CommandShortcut,
  CommandStatus,
  createCommandController,
  type CommandData,
  type CommandDataItem,
} from '@ui-sdk/react/command';
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from './ui/dialog';
import { Command, FrameTag, Layer, SavedPalette } from '../types';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Clock,
  EyeOff,
  File,
  Film,
  Keyboard,
  Layers,
  Lock,
  Palette,
  Search,
  ZoomIn,
} from './Icons';
import {
  chordToAriaKeyshortcuts,
  useIsMac,
  useRecentCommandIds,
} from './commands/keymap';

export interface CommandPaletteContext {
  layers?: readonly Layer[];
  activeLayerId?: string;
  onSelectLayer?: (layerId: string) => void;
  framesCount?: number;
  activeFrameIndex?: number;
  tags?: readonly FrameTag[];
  onSelectFrame?: (frameIndex: number) => void;
  tabs?: readonly { id: string; title: string; isDirty?: boolean }[];
  activeProjectId?: string;
  onSelectProject?: (projectId: string) => void;
  palettes?: readonly SavedPalette[];
  activePaletteId?: string;
  onSelectPalette?: (paletteId: string) => void;
  onSetZoom?: (zoom: number, centerSprite?: boolean) => void;
  onZoomFit?: () => void;
  onZoomSelection?: () => void;
  hasSelection?: boolean;
  onOpenShortcutsDialog?: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  commands: Command[];
  context?: CommandPaletteContext;
}

const CATEGORY_ORDER: readonly Command['category'][] = [
  'File',
  'Edit',
  'Tools',
  'View',
  'Select',
  'Layer',
  'Sprite',
];

const PAGE_LABELS: Record<string, string> = {
  'page:layers': 'Jump to Layer',
  'page:frames': 'Jump to Frame or Tag',
  'page:documents': 'Switch Document',
  'page:palettes': 'Switch Palette',
  'page:zoom': 'Set Zoom Level',
};

const ZOOM_PRESETS = [
  { value: 'zoom:fit', label: 'Fit Canvas to Viewport', keywords: ['fit', 'center', 'reset'] },
  { value: 'zoom:selection', label: 'Zoom to Selection', keywords: ['selection', 'focus'] },
  { value: 'zoom:0.5', label: '50%', zoom: 0.5, keywords: ['half'] },
  { value: 'zoom:1', label: '100% (Actual Pixels)', zoom: 1, keywords: ['1:1', 'actual', 'native'] },
  { value: 'zoom:2', label: '200% (2×)', zoom: 2, keywords: ['2x'] },
  { value: 'zoom:4', label: '400% (4×)', zoom: 4, keywords: ['4x'] },
  { value: 'zoom:8', label: '800% (8×)', zoom: 8, keywords: ['8x'] },
  { value: 'zoom:16', label: '1600% (16×)', zoom: 16, keywords: ['16x'] },
] as const;

interface ItemMeta {
  kind: 'command' | 'page' | 'layer' | 'frame' | 'tag' | 'document' | 'palette' | 'zoom';
  command?: Command;
  badge?: string;
  checked?: boolean;
  hidden?: boolean;
  locked?: boolean;
  dirty?: boolean;
  colors?: string[];
}

function toCommandDataItem(cmd: Command): CommandDataItem {
  const keywords: string[] = [cmd.category];
  if (cmd.keywords) keywords.push(...cmd.keywords);
  if (cmd.hotkey) keywords.push(cmd.hotkey);
  if (cmd.canonicalShortcut) keywords.push(cmd.canonicalShortcut);
  return {
    value: cmd.id,
    label: cmd.label,
    keywords,
    disabled: cmd.disabled,
  };
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  commands,
  context,
}) => {
  const [controller] = useState(() => createCommandController());
  const [pages, setPages] = useState<string[]>([]);
  const recentIds = useRecentCommandIds();
  const isMac = useIsMac();

  const commandMap = new Map<string, Command>();
  for (const cmd of commands) {
    commandMap.set(cmd.id, cmd);
  }

  const itemMeta = new Map<string, ItemMeta>();
  for (const cmd of commands) {
    itemMeta.set(cmd.id, {
      kind: 'command',
      command: cmd,
      badge: cmd.category,
      checked: cmd.checked,
    });
  }

  const jumpPageItems: CommandDataItem[] = [];

  if (context?.layers && context.layers.length > 0 && context.onSelectLayer) {
    const layerItems: CommandDataItem[] = [...context.layers].reverse().map((layer) => {
      const val = `layer-jump:${layer.id}`;
      itemMeta.set(val, {
        kind: 'layer',
        checked: layer.id === context.activeLayerId,
        hidden: !layer.visible,
        locked: layer.locked,
        badge: layer.type === 'group' ? 'Group' : `${layer.opacity}%`,
      });
      return {
        value: val,
        label: layer.name,
        keywords: [layer.blendMode, layer.visible ? 'visible' : 'hidden', layer.locked ? 'locked' : ''],
      };
    });
    itemMeta.set('page:layers', { kind: 'page', badge: `${layerItems.length}` });
    jumpPageItems.push({
      value: 'page:layers',
      label: 'Jump to Layer…',
      keywords: ['layer', 'select layer', 'goto', 'stack'],
      items: layerItems,
    });
  }

  if (context?.framesCount && context.framesCount > 0 && context.onSelectFrame) {
    const frameEntries: CommandData = [];
    if (context.tags && context.tags.length > 0) {
      const tagItems: CommandDataItem[] = context.tags.map((tag) => {
        const val = `tag-jump:${tag.id}:${tag.from}`;
        itemMeta.set(val, {
          kind: 'tag',
          badge: `F${tag.from + 1}–${tag.to + 1}`,
          checked:
            (context.activeFrameIndex ?? -1) >= tag.from &&
            (context.activeFrameIndex ?? -1) <= tag.to,
        });
        return {
          value: val,
          label: tag.name,
          keywords: ['tag', 'animation', 'clip', tag.direction ?? 'forward'],
        };
      });
      frameEntries.push({ type: 'group', label: 'Animation Tags', items: tagItems });
    }

    const frameItems: CommandDataItem[] = Array.from({ length: context.framesCount }, (_, idx) => {
      const val = `frame-jump:${idx}`;
      itemMeta.set(val, {
        kind: 'frame',
        checked: idx === context.activeFrameIndex,
        badge: `#${idx + 1}`,
      });
      return {
        value: val,
        label: `Frame ${idx + 1}`,
        keywords: ['frame', 'cel', String(idx + 1)],
      };
    });
    frameEntries.push({ type: 'group', label: 'Frames', items: frameItems });

    itemMeta.set('page:frames', {
      kind: 'page',
      badge: `${context.framesCount}F`,
    });
    jumpPageItems.push({
      value: 'page:frames',
      label: 'Jump to Frame or Tag…',
      keywords: ['frame', 'animation', 'tag', 'timeline', 'cel'],
      items: frameEntries,
    });
  }

  if (context?.tabs && context.tabs.length > 1 && context.onSelectProject) {
    const docItems: CommandDataItem[] = context.tabs.map((tab) => {
      const val = `doc-jump:${tab.id}`;
      itemMeta.set(val, {
        kind: 'document',
        checked: tab.id === context.activeProjectId,
        dirty: tab.isDirty,
        badge: tab.isDirty ? 'Unsaved' : undefined,
      });
      return {
        value: val,
        label: tab.title,
        keywords: ['tab', 'project', 'document'],
      };
    });
    itemMeta.set('page:documents', { kind: 'page', badge: `${docItems.length}` });
    jumpPageItems.push({
      value: 'page:documents',
      label: 'Switch Open Document…',
      keywords: ['tab', 'project', 'document', 'window', 'switch'],
      items: docItems,
    });
  }

  if (context?.palettes && context.palettes.length > 0 && context.onSelectPalette) {
    const paletteItems: CommandDataItem[] = context.palettes.map((pal) => {
      const val = `palette-jump:${pal.id}`;
      itemMeta.set(val, {
        kind: 'palette',
        checked: pal.id === context.activePaletteId,
        badge: `${pal.colors.length} colors`,
        colors: pal.colors.slice(0, 5),
      });
      return {
        value: val,
        label: pal.name,
        keywords: ['palette', 'colors', 'swatches'],
      };
    });
    itemMeta.set('page:palettes', { kind: 'page', badge: `${paletteItems.length}` });
    jumpPageItems.push({
      value: 'page:palettes',
      label: 'Switch Palette…',
      keywords: ['palette', 'color', 'swatches', 'ramp'],
      items: paletteItems,
    });
  }

  if (context?.onSetZoom || context?.onZoomFit) {
    const zoomItems: CommandDataItem[] = ZOOM_PRESETS.map((preset) => {
      const disabled = preset.value === 'zoom:selection' && !context.hasSelection;
      itemMeta.set(preset.value, { kind: 'zoom' });
      return {
        value: preset.value,
        label: preset.label,
        keywords: [...preset.keywords, 'zoom'],
        disabled,
      };
    });
    itemMeta.set('page:zoom', { kind: 'page' });
    jumpPageItems.push({
      value: 'page:zoom',
      label: 'Set Zoom Level…',
      keywords: ['zoom', 'magnify', 'scale', 'viewport', 'fit'],
      items: zoomItems,
    });
  }

  const categoryGroups: CommandData = [];
  for (const cat of CATEGORY_ORDER) {
    const catCommands = commands.filter((c) => c.category === cat);
    if (catCommands.length === 0) continue;
    categoryGroups.push({
      type: 'group',
      label: cat,
      items: catCommands.map(toCommandDataItem),
    });
  }

  const allItems: CommandData = [
    ...(jumpPageItems.length > 0
      ? [{ type: 'group' as const, label: 'Quick Jump', items: jumpPageItems }]
      : []),
    ...categoryGroups,
  ];

  const recentCommands = recentIds
    .map((id) => commandMap.get(id))
    .filter((cmd): cmd is Command => Boolean(cmd))
    .slice(0, 6);

  const emptyItems: CommandData = [
    ...(recentCommands.length > 0
      ? [
          {
            type: 'group' as const,
            label: 'Recent',
            items: recentCommands.map(toCommandDataItem),
          },
        ]
      : []),
    ...(jumpPageItems.length > 0
      ? [{ type: 'group' as const, label: 'Quick Jump', items: jumpPageItems }]
      : []),
    ...categoryGroups,
  ];

  const shortcutsCmd = commandMap.get('app.keyboardShortcuts');

  const handleAction = (value: string) => {
    if (value.startsWith('layer-jump:')) {
      const layerId = value.slice('layer-jump:'.length);
      context?.onSelectLayer?.(layerId);
      onClose();
      return;
    }
    if (value.startsWith('frame-jump:')) {
      const idx = Number(value.slice('frame-jump:'.length));
      if (!Number.isNaN(idx)) context?.onSelectFrame?.(idx);
      onClose();
      return;
    }
    if (value.startsWith('tag-jump:')) {
      const parts = value.split(':');
      const fromIdx = Number(parts[parts.length - 1]);
      if (!Number.isNaN(fromIdx)) context?.onSelectFrame?.(fromIdx);
      onClose();
      return;
    }
    if (value.startsWith('doc-jump:')) {
      const projectId = value.slice('doc-jump:'.length);
      context?.onSelectProject?.(projectId);
      onClose();
      return;
    }
    if (value.startsWith('palette-jump:')) {
      const paletteId = value.slice('palette-jump:'.length);
      context?.onSelectPalette?.(paletteId);
      onClose();
      return;
    }
    if (value === 'zoom:fit') {
      context?.onZoomFit?.();
      onClose();
      return;
    }
    if (value === 'zoom:selection') {
      if (context?.hasSelection) {
        context.onZoomSelection?.();
        onClose();
      }
      return;
    }
    if (value.startsWith('zoom:')) {
      const level = Number(value.slice('zoom:'.length));
      if (!Number.isNaN(level)) {
        context?.onSetZoom?.(level, level === 1);
      }
      onClose();
      return;
    }

    const cmd = commandMap.get(value);
    if (cmd && !cmd.disabled) {
      onClose();
      cmd.perform();
    }
  };

  const renderPageIcon = (value: string) => {
    switch (value) {
      case 'page:layers':
        return <Layers className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
      case 'page:frames':
        return <Film className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
      case 'page:documents':
        return <File className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
      case 'page:palettes':
        return <Palette className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
      case 'page:zoom':
        return <ZoomIn className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
      default:
        return null;
    }
  };

  const renderEntries = (entries: CommandData, isRecentGroup = false): React.ReactNode =>
    entries.map((entry, idx) => {
      if (typeof entry !== 'string' && 'type' in entry) {
        if (entry.type === 'separator') {
          return <CommandSeparator key={`sep-${idx}`} className="my-1 h-px bg-border" />;
        }
        return (
          <CommandGroup key={`group-${entry.label}`}>
            <CommandGroupLabel className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
              {entry.label === 'Recent' && (
                <Clock className="h-3 w-3 text-muted-foreground/80" aria-hidden="true" />
              )}
              <span>{entry.label}</span>
            </CommandGroupLabel>
            {renderEntries(entry.items, entry.label === 'Recent')}
          </CommandGroup>
        );
      }

      const item: CommandDataItem =
        typeof entry === 'string' ? { value: entry, label: entry } : entry;
      const meta = itemMeta.get(item.value);
      const cmd = meta?.command;
      const isPage = meta?.kind === 'page';
      const ariaKey = cmd ? chordToAriaKeyshortcuts(cmd.canonicalShortcut, isMac) : undefined;

      return (
        <CommandItem
          key={isRecentGroup ? `recent-${item.value}` : item.value}
          value={item.value}
          label={item.label}
          keywords={item.keywords}
          disabled={item.disabled}
          aria-keyshortcuts={ariaKey}
          className="flex w-full cursor-default select-none items-center justify-between gap-2.5 rounded-sm px-2.5 py-1.5 text-xs text-foreground outline-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-40"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {isPage ? (
              renderPageIcon(item.value)
            ) : meta?.checked ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            ) : meta?.kind === 'palette' && meta.colors ? (
              <span className="inline-flex shrink-0 items-center gap-0.5" aria-hidden="true">
                {meta.colors.map((hex) => (
                  <span
                    key={hex}
                    className="h-2.5 w-2.5 rounded-[2px] border border-border/70"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </span>
            ) : null}

            <CommandItemText className="min-w-0 flex-1 truncate [&>mark]:rounded-[2px] [&>mark]:bg-primary/25 [&>mark]:px-0.5 [&>mark]:text-primary">
              {item.label}
            </CommandItemText>

            {meta?.hidden && (
              <EyeOff className="h-3 w-3 shrink-0 text-muted-foreground/70" aria-hidden="true" />
            )}
            {meta?.locked && (
              <Lock className="h-3 w-3 shrink-0 text-muted-foreground/70" aria-hidden="true" />
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {meta?.badge && (isRecentGroup || meta.kind !== 'command') && (
              <span className="rounded bg-muted/80 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {meta.badge}
              </span>
            )}
            {cmd?.hotkey && (
              <CommandShortcut className="shrink-0 font-mono text-[11px] text-muted-foreground">
                {cmd.hotkey}
              </CommandShortcut>
            )}
            {isPage && (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
          </div>
        </CommandItem>
      );
    });

  const currentPage = pages[pages.length - 1];
  const currentPageLabel = currentPage ? PAGE_LABELS[currentPage] ?? currentPage : null;

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogBackdrop />
      <DialogContent className="top-[12vh] max-w-xl translate-y-0 border-border-strong bg-popover text-popover-foreground">
        <DialogTitle className="sr-only">Command Palette</DialogTitle>
        <CommandRoot
          controller={controller}
          items={allItems}
          emptyItems={emptyItems}
          pages={pages}
          onPagesChange={(nextPages) => setPages(nextPages)}
          onAction={handleAction}
          filter="fuzzy"
          autoHighlight
          loop
          className="flex flex-col"
        >
          <div className="flex h-11 items-center gap-2 border-b border-border px-3.5">
            {currentPageLabel ? (
              <button
                type="button"
                aria-label="Go back to all commands"
                onClick={() => controller.pop()}
                className="inline-flex h-6 items-center gap-1 rounded bg-muted px-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                <span>{currentPageLabel}</span>
              </button>
            ) : (
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}

            <CommandInput
              aria-label={currentPageLabel ? `Search ${currentPageLabel}` : 'Search commands'}
              placeholder={
                currentPageLabel
                  ? `Filter ${currentPageLabel.toLowerCase()}…`
                  : 'Search commands, tools, layers, or shortcuts…'
              }
              autoFocus
              className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground outline-none"
            />
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground">
              Esc
            </kbd>
          </div>

          <CommandEmpty className="text-center text-xs text-muted-foreground data-[empty]:px-4 data-[empty]:py-10">
            {(state) =>
              state.query
                ? `No commands matching “${state.query}”`
                : 'No commands available'
            }
          </CommandEmpty>

          <CommandList className="max-h-[360px] overflow-y-auto p-1.5">
            {(state) => renderEntries(state.items)}
          </CommandList>

          <div className="flex h-8 items-center justify-between border-t border-border bg-muted/40 px-3.5 text-[11px] text-muted-foreground">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border border-border bg-background px-1 font-mono text-[10px]">
                  ↑↓
                </kbd>
                Navigate
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border border-border bg-background px-1 font-mono text-[10px]">
                  ↵
                </kbd>
                Run
              </span>
              {currentPageLabel && (
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded border border-border bg-background px-1 font-mono text-[10px]">
                    ⌫
                  </kbd>
                  Back
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              {context?.onOpenShortcutsDialog && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    context.onOpenShortcutsDialog?.();
                  }}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Keyboard className="h-3 w-3" aria-hidden="true" />
                  <span>Shortcuts</span>
                  {shortcutsCmd?.hotkey && (
                    <kbd className="font-mono text-[10px] text-muted-foreground/80">
                      {shortcutsCmd.hotkey}
                    </kbd>
                  )}
                </button>
              )}
              <CommandStatus className="tabular-nums">
                {(state) =>
                  `${state.count} ${state.count === 1 ? 'result' : 'results'}`
                }
              </CommandStatus>
            </div>
          </div>
        </CommandRoot>
      </DialogContent>
    </Dialog>
  );
};