import React, { useEffect, useState } from 'react';
import {
  Menubar as PrimitiveMenubar,
  createMenubarController,
} from '@ui-sdk/react/menubar';
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from './ui/menu';
import { studioConfirm } from './ui/alert-dialog';
import { Command, RecentProject } from '../types';
import {
  Command as CommandIcon,
  Keyboard,
  Redo,
  Repeat,
  Save,
  Trash2,
  Undo,
} from './Icons';
import { chordToAriaKeyshortcuts, useIsMac } from './commands/keymap';
import { FOCUS_MENUBAR_EVENT } from './commands/commandMetadata';

interface MenubarProps {
  commands: Command[];
  recentProjects?: RecentProject[];
  onOpenRecent?: (project: RecentProject) => void;
  onClearRecent?: () => void;
}

const CATEGORIES = ['File', 'Edit', 'Tools', 'View', 'Select', 'Layer', 'Sprite'] as const;
type CategoryName = (typeof CATEGORIES)[number];

const SEPARATOR_AFTER = new Set([
  'file.close',
  'edit.redo',
  'history.clear',
  'edit.paste',
  'edit.rotate90ccw',
  'edit.clearEdit',
  'fx.outline',
  'tool.move',
  'tool.crop',
  'tool.resetColors',
  'tool.brushSize.decreaseFast',
  'view.prevTab',
  'view.preview',
  'view.togglePanelsOnly',
  'view.clearGuides',
  'view.referenceImage',
  'view.integerZoomSnap',
  'select.layerPixels',
  'select.contract',
  'select.stroke',
  'layer.duplicate',
  'layer.toggleCollapseAll',
  'layer.showAll',
  'layer.flatten',
  'layer.moveBottom',
  'layer.selectBelow',
  'layer.centerContent',
  'frame.duplicate',
  'frame.delete',
  'sprite.dithering',
  'sprite.trim',
]);

function renderCommandIcon(id: string): React.ReactNode {
  switch (id) {
    case 'file.save':
      return <Save className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'edit.undo':
      return <Undo className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'edit.redo':
      return <Redo className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'app.repeatLastCommand':
      return <Repeat className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'app.keyboardShortcuts':
      return <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'app.commandPalette':
      return <CommandIcon className="h-3.5 w-3.5" aria-hidden="true" />;
    default:
      return null;
  }
}

interface RecentProjectsSubmenuProps {
  recentProjects: RecentProject[];
  onOpenRecent?: (project: RecentProject) => void;
  onClearRecent?: () => void;
}

const RecentProjectsSubmenu: React.FC<RecentProjectsSubmenuProps> = ({
  recentProjects,
  onOpenRecent,
  onClearRecent,
}) => {
  const handleClearRecent = async () => {
    if (!onClearRecent) return;
    const confirmed = await studioConfirm({
      title: 'Clear recent files?',
      description: 'This removes your saved recent project shortcuts from this browser.',
      confirmLabel: 'Clear Recent',
      destructive: true,
    });
    if (confirmed) onClearRecent();
  };

  return (
    <MenuSub>
      <MenuSubTrigger>Open Recent</MenuSubTrigger>
      <MenuSubContent className="w-56">
        {recentProjects.length === 0 ? (
          <div className="px-2.5 py-2 text-[11px] text-muted-foreground">No recent files</div>
        ) : (
          <>
            <MenuGroup>
              <MenuGroupLabel>Recent Projects</MenuGroupLabel>
              {recentProjects.map((recent) => (
                <MenuItem
                  key={recent.id}
                  value={`recent-${recent.id}`}
                  onSelect={() => onOpenRecent?.(recent)}
                  className="flex-col items-start gap-0.5 py-1.5"
                >
                  <span className="w-full truncate text-xs font-medium">{recent.title}</span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {recent.width}×{recent.height} ·{' '}
                    {new Date(recent.timestamp).toLocaleDateString()}
                  </span>
                </MenuItem>
              ))}
            </MenuGroup>
            {onClearRecent && (
              <>
                <MenuSeparator />
                <MenuItem value="clear-recent" destructive onSelect={handleClearRecent}>
                  <MenuItemIcon>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  <span>Clear Recent List</span>
                </MenuItem>
              </>
            )}
          </>
        )}
      </MenuSubContent>
    </MenuSub>
  );
};

interface MenubarCategoryMenuProps {
  category: CategoryName;
  categoryCommands: Command[];
  isMac: boolean;
  recentSubmenu?: React.ReactNode;
}

const MenubarCategoryMenu: React.FC<MenubarCategoryMenuProps> = ({
  category,
  categoryCommands,
  isMac,
  recentSubmenu,
}) => {
  const workspacePresetCommands =
    category === 'View'
      ? categoryCommands.filter((c) => c.id.startsWith('workspace.preset.'))
      : [];
  const firstWorkspacePresetId = workspacePresetCommands[0]?.id;
  const activeWorkspacePresetId = workspacePresetCommands.find((c) => c.checked)?.id ?? '';
  const rgbaModeCmd =
    category === 'Sprite'
      ? categoryCommands.find((c) => c.id === 'sprite.modeRGBA')
      : undefined;

  return (
    <Menu>
      <MenuTrigger className="cursor-pointer rounded-sm px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[open]:bg-accent data-[open]:text-foreground">
        {category}
      </MenuTrigger>
      <MenuContent align="start" sideOffset={4} className="w-64">
        {categoryCommands.map((cmd) => {
          if (cmd.id === 'sprite.modeRGBA' || cmd.id === 'app.focusMenubar') return null;

          if (category === 'View' && cmd.id.startsWith('workspace.preset.')) {
            if (cmd.id !== firstWorkspacePresetId) return null;
            return (
              <React.Fragment key="view-workspace-submenu">
                <MenuSub>
                  <MenuSubTrigger>Workspace Presets</MenuSubTrigger>
                  <MenuSubContent className="w-48">
                    <MenuRadioGroup
                      value={activeWorkspacePresetId}
                      onValueChange={(nextId) => {
                        workspacePresetCommands.find((c) => c.id === nextId)?.perform();
                      }}
                    >
                      <MenuGroupLabel>Layouts</MenuGroupLabel>
                      {workspacePresetCommands.map((presetCmd) => (
                        <MenuRadioItem key={presetCmd.id} value={presetCmd.id}>
                          {presetCmd.label.replace(/^Workspace:\s*/, '')}
                        </MenuRadioItem>
                      ))}
                    </MenuRadioGroup>
                  </MenuSubContent>
                </MenuSub>
                <MenuSeparator />
              </React.Fragment>
            );
          }

          if (category === 'Edit' && cmd.id === 'fx.outline') {
            const ariaKey = chordToAriaKeyshortcuts(cmd.canonicalShortcut, isMac);
            return (
              <React.Fragment key="edit-fx-group">
                <MenuSub>
                  <MenuSubTrigger>FX</MenuSubTrigger>
                  <MenuSubContent className="w-48">
                    <MenuItem
                      value={cmd.id}
                      disabled={cmd.disabled}
                      aria-keyshortcuts={ariaKey}
                      onSelect={cmd.perform}
                    >
                      <span className="flex-1 truncate">{cmd.label}</span>
                      {cmd.hotkey && <MenuShortcut>{cmd.hotkey}</MenuShortcut>}
                    </MenuItem>
                  </MenuSubContent>
                </MenuSub>
                <MenuSeparator />
              </React.Fragment>
            );
          }

          if (cmd.id === 'sprite.modeIndexed') {
            const indexedCmd = cmd;
            const activeMode = indexedCmd.checked ? 'indexed' : 'rgba';

            return (
              <MenuSub key="color-mode-submenu">
                <MenuSubTrigger>Color Mode</MenuSubTrigger>
                <MenuSubContent className="w-44">
                  <MenuRadioGroup
                    value={activeMode}
                    onValueChange={(next) => {
                      if (next === 'indexed') indexedCmd.perform();
                      else if (next === 'rgba') rgbaModeCmd?.perform();
                    }}
                  >
                    <MenuGroupLabel>Color Space</MenuGroupLabel>
                    <MenuRadioItem value="indexed">Indexed</MenuRadioItem>
                    {rgbaModeCmd && <MenuRadioItem value="rgba">RGBA</MenuRadioItem>}
                  </MenuRadioGroup>
                </MenuSubContent>
              </MenuSub>
            );
          }

          const ariaKey = chordToAriaKeyshortcuts(cmd.canonicalShortcut, isMac);
          const icon = renderCommandIcon(cmd.id);

          const menuEntry =
            cmd.checked !== undefined ? (
              <MenuCheckboxItem
                key={cmd.id}
                value={cmd.id}
                checked={cmd.checked}
                disabled={cmd.disabled}
                aria-keyshortcuts={ariaKey}
                onCheckedChange={() => cmd.perform()}
              >
                <span className="flex-1 truncate">{cmd.label}</span>
                {cmd.hotkey && <MenuShortcut>{cmd.hotkey}</MenuShortcut>}
              </MenuCheckboxItem>
            ) : (
              <MenuItem
                key={cmd.id}
                value={cmd.id}
                disabled={cmd.disabled}
                aria-keyshortcuts={ariaKey}
                onSelect={cmd.perform}
              >
                {icon && <MenuItemIcon>{icon}</MenuItemIcon>}
                <span className="flex-1 truncate">{cmd.label}</span>
                {cmd.hotkey && <MenuShortcut>{cmd.hotkey}</MenuShortcut>}
              </MenuItem>
            );

          if (category === 'File' && cmd.id === 'file.open') {
            return (
              <React.Fragment key="file-open-with-recent">
                {menuEntry}
                {recentSubmenu}
              </React.Fragment>
            );
          }

          if (SEPARATOR_AFTER.has(cmd.id)) {
            return (
              <React.Fragment key={cmd.id}>
                {menuEntry}
                <MenuSeparator />
              </React.Fragment>
            );
          }

          return menuEntry;
        })}
      </MenuContent>
    </Menu>
  );
};

export const Menubar: React.FC<MenubarProps> = ({
  commands,
  recentProjects = [],
  onOpenRecent,
  onClearRecent,
}) => {
  const [menubar] = useState(() => createMenubarController());
  const isMac = useIsMac();

  useEffect(() => {
    const handleFocusMenubar = () => {
      menubar.focus();
    };
    window.addEventListener(FOCUS_MENUBAR_EVENT, handleFocusMenubar);
    return () => {
      window.removeEventListener(FOCUS_MENUBAR_EVENT, handleFocusMenubar);
    };
  }, [menubar]);

  const byCategory = new Map<CategoryName, Command[]>();
  for (const category of CATEGORIES) {
    byCategory.set(category, []);
  }
  for (const cmd of commands) {
    const bucket = byCategory.get(cmd.category as CategoryName);
    if (bucket) {
      bucket.push(cmd);
    }
  }

  const recentSubmenu = (
    <RecentProjectsSubmenu
      recentProjects={recentProjects}
      onOpenRecent={onOpenRecent}
      onClearRecent={onClearRecent}
    />
  );

  return (
    <PrimitiveMenubar
      controller={menubar}
      aria-label="Application menu"
      className="flex items-center gap-0.5"
    >
      {CATEGORIES.map((category) => (
        <MenubarCategoryMenu
          key={category}
          category={category}
          categoryCommands={byCategory.get(category) ?? []}
          isMac={isMac}
          recentSubmenu={category === 'File' ? recentSubmenu : undefined}
        />
      ))}
    </PrimitiveMenubar>
  );
};