import React, { useState } from 'react';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Field, FieldError, FieldLabel } from '../ui/field';
import { Input } from '../ui/input';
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
} from '../ui/menu';
import { studioConfirm } from '../ui/alert-dialog';
import { toast } from '../ui/toast';
import {
  ChevronDown,
  LayoutGrid,
  Lock,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from '../Icons';
import { BUILT_IN_PRESETS } from './workspacePresets';
import { UiVisibilityMode, WorkspacePreset } from './workspaceTypes';

export interface WorkspaceSwitcherProps {
  activePresetId: string;
  customPresets: WorkspacePreset[];
  workspaceLocked: boolean;
  uiVisibilityMode: UiVisibilityMode;
  onApplyPreset: (presetId: string) => void;
  onSaveCustomPreset: (name: string) => WorkspacePreset | null;
  onDeleteCustomPreset: (presetId: string) => void;
  onResetWorkspace: () => void;
  onToggleWorkspaceLocked: (locked?: boolean) => void;
  onToggleCanvasOnlyUi: () => void;
  onToggleDocksOnlyUi: () => void;
}

export const WorkspaceSwitcher: React.FC<WorkspaceSwitcherProps> = ({
  activePresetId,
  customPresets,
  workspaceLocked,
  uiVisibilityMode,
  onApplyPreset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  onResetWorkspace,
  onToggleWorkspaceLocked,
  onToggleCanvasOnlyUi,
  onToggleDocksOnlyUi,
}) => {
  const [isSaveOpen, setIsSaveOpen] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);

  const activePreset =
    BUILT_IN_PRESETS.find((p) => p.id === activePresetId) ??
    customPresets.find((p) => p.id === activePresetId) ??
    BUILT_IN_PRESETS[0];

  const handleOpenSaveDialog = () => {
    setPresetName('');
    setNameError(null);
    setIsSaveOpen(true);
  };

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed) {
      setNameError('Enter a name for this workspace preset.');
      return;
    }
    const created = onSaveCustomPreset(trimmed);
    if (created) {
      toast.success(`Saved workspace "${created.name}"`);
      setIsSaveOpen(false);
      setPresetName('');
      setNameError(null);
    }
  };

  const handleDeletePreset = async (preset: WorkspacePreset) => {
    const confirmed = await studioConfirm({
      title: `Delete workspace "${preset.name}"?`,
      description: 'This custom panel arrangement will be permanently removed from this browser.',
      confirmLabel: 'Delete Workspace',
      destructive: true,
      agentConfirm: `Delete custom workspace preset ${preset.name}`,
    });
    if (confirmed) {
      onDeleteCustomPreset(preset.id);
      toast.info(`Deleted workspace "${preset.name}"`);
    }
  };

  return (
    <>
      <Menu>
        <MenuTrigger
          render={
            <Button
              variant="outline"
              size="xs"
              aria-label={`Workspace: ${activePreset.name}${workspaceLocked ? ' (Locked)' : ''}`}
              className="gap-1.5 text-muted-foreground hover:text-foreground data-[open]:border-primary/50 data-[open]:text-foreground"
            />
          }
        >
          <LayoutGrid size={11} aria-hidden="true" />
          <span className="max-w-[110px] truncate">{activePreset.name}</span>
          {workspaceLocked && (
            <Lock size={10} aria-hidden="true" className="text-primary" />
          )}
          <ChevronDown size={11} aria-hidden="true" className="opacity-70" />
        </MenuTrigger>

        <MenuContent align="end" sideOffset={4} className="w-60">
          <MenuGroup>
            <MenuGroupLabel>Studio Presets</MenuGroupLabel>
            <MenuRadioGroup
              value={activePreset.id}
              onValueChange={(next) => {
                if (next) {
                  onApplyPreset(next);
                  const found =
                    BUILT_IN_PRESETS.find((p) => p.id === next) ??
                    customPresets.find((p) => p.id === next);
                  if (found) toast.info(`Workspace: ${found.name}`);
                }
              }}
            >
              {BUILT_IN_PRESETS.map((preset) => (
                <MenuRadioItem key={preset.id} value={preset.id}>
                  <span className="flex-1 truncate">{preset.name}</span>
                </MenuRadioItem>
              ))}
              {customPresets.length > 0 && (
                <>
                  <MenuSeparator />
                  <MenuGroupLabel>Custom Workspaces</MenuGroupLabel>
                  {customPresets.map((preset) => (
                    <MenuRadioItem key={preset.id} value={preset.id}>
                      <span className="flex-1 truncate">{preset.name}</span>
                    </MenuRadioItem>
                  ))}
                </>
              )}
            </MenuRadioGroup>
          </MenuGroup>

          <MenuSeparator />

          <MenuGroup>
            <MenuItem value="save-workspace" onSelect={handleOpenSaveDialog}>
              <MenuItemIcon>
                <Plus size={13} aria-hidden="true" />
              </MenuItemIcon>
              <span className="flex-1">Save Current Workspace...</span>
            </MenuItem>

            <MenuItem
              value="reset-workspace"
              onSelect={() => {
                onResetWorkspace();
                toast.info(`Reset "${activePreset.name}" layout`);
              }}
            >
              <MenuItemIcon>
                <RotateCcw size={13} aria-hidden="true" />
              </MenuItemIcon>
              <span className="flex-1">Reset {activePreset.name}</span>
            </MenuItem>

            {customPresets.length > 0 && (
              <MenuSub>
                <MenuSubTrigger>
                  <Trash2 size={13} aria-hidden="true" className="text-muted-foreground" />
                  <span>Delete Custom Workspace</span>
                </MenuSubTrigger>
                <MenuSubContent className="w-48">
                  {customPresets.map((preset) => (
                    <MenuItem
                      key={preset.id}
                      value={`delete-${preset.id}`}
                      destructive
                      data-agent-confirm={`Delete custom workspace ${preset.name}`}
                      onSelect={() => handleDeletePreset(preset)}
                    >
                      <MenuItemIcon>
                        <Trash2 size={12} aria-hidden="true" className="text-destructive" />
                      </MenuItemIcon>
                      <span className="truncate">{preset.name}</span>
                    </MenuItem>
                  ))}
                </MenuSubContent>
              </MenuSub>
            )}
          </MenuGroup>

          <MenuSeparator />

          <MenuGroup>
            <MenuCheckboxItem
              value="lock-workspace"
              checked={workspaceLocked}
              onCheckedChange={(checked) => {
                onToggleWorkspaceLocked(checked);
                toast.info(checked ? 'Workspace locked' : 'Workspace unlocked');
              }}
            >
              <span className="flex-1">Lock Workspace</span>
            </MenuCheckboxItem>

            <MenuCheckboxItem
              value="toggle-canvas-only"
              checked={uiVisibilityMode === 'canvas-only'}
              onCheckedChange={() => onToggleCanvasOnlyUi()}
            >
              <span className="flex-1">Hide All Studio UI</span>
              <MenuShortcut>Tab</MenuShortcut>
            </MenuCheckboxItem>

            <MenuCheckboxItem
              value="toggle-docks-only"
              checked={uiVisibilityMode === 'no-docks'}
              onCheckedChange={() => onToggleDocksOnlyUi()}
            >
              <span className="flex-1">Hide Side & Bottom Panels</span>
              <MenuShortcut>Shift+Tab</MenuShortcut>
            </MenuCheckboxItem>
          </MenuGroup>
        </MenuContent>
      </Menu>

      <Dialog open={isSaveOpen} onOpenChange={setIsSaveOpen}>
        <DialogBackdrop />
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Save Workspace Preset</DialogTitle>
            <DialogClose
              render={
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label="Close save workspace dialog"
                  className="h-6 w-6 p-0"
                />
              }
            >
              <X size={13} aria-hidden="true" />
            </DialogClose>
          </DialogHeader>
          <form onSubmit={handleSaveSubmit}>
            <div className="flex flex-col gap-3 p-4">
              <DialogDescription>
                Capture your current dock splits, sizes, collapsed rails, and floating panels.
              </DialogDescription>
              <Field invalid={Boolean(nameError)}>
                <FieldLabel>Workspace Name</FieldLabel>
                <Input
                  value={presetName}
                  onValueChange={(val) => {
                    setPresetName(val);
                    if (nameError) setNameError(null);
                  }}
                  placeholder="e.g. Isometric Sprites"
                  autoFocus
                />
                {nameError && <FieldError>{nameError}</FieldError>}
              </Field>
            </div>
            <DialogFooter>
              <DialogClose render={<Button variant="secondary" size="sm" />}>Cancel</DialogClose>
              <Button type="submit" variant="primary" size="sm">
                Save Preset
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};
