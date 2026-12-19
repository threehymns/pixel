import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { Command, ProjectState, ToolType, ColorMode, FrameTag, Layer } from '../types';
import {
  MIN_BRUSH_SIZE,
  MAX_BRUSH_SIZE,
  MIN_ZOOM,
  MAX_ZOOM,
  TIMELINE_PLAYBACK_TOGGLE_EVENT,
} from '../constants';
import { SelectionMask } from '../utils';
import { BUILT_IN_PRESETS } from '../components/workspace/workspacePresets';
import { UiVisibilityMode } from '../components/workspace/workspaceTypes';
import {
  resetActiveToolSettings,
  resetAllToolSettings,
} from '../components/tools/toolConfig';
import {
  updateViewportOverlaySettings,
  useViewportOverlaySettings,
} from '../components/viewport/viewportSettings';
import {
  formatChordForDisplay,
  getLastExecutedCommandId,
  recordCommandExecution,
  resolveCommandChords,
  useIsMac,
  useKeymapSnapshot,
  useRecentCommandIds,
} from '../components/commands/keymap';
import {
  COMMAND_KEYWORDS,
  FOCUS_MENUBAR_EVENT,
  SPRING_LOAD_TOOL_BY_COMMAND,
} from '../components/commands/commandMetadata';
import { confirmCloseSingleTab } from '../components/document/confirmTabClose';

interface UseAppCommandsProps {
  state: ProjectState;
  updateState: (s: ProjectState, historyConfig?: { action: string; tool?: ToolType }) => void;
  projectActions: {
    undo: () => void;
    redo: () => void;
    canUndo: boolean;
    canRedo: boolean;
    createSnapshot?: (options?: { name?: string; note?: string }) => void;
    jumpToLastSaved?: () => void;
    purgeFutureHistory?: () => void;
    clearHistory?: () => void;
    addLayer: () => void;
    addGroupLayer?: () => void;
    duplicateLayer?: (id: string) => void;
    duplicateSelectedLayers?: () => void;
    groupSelectedLayers?: () => void;
    ungroupSelectedLayers?: () => void;
    toggleCollapseAllGroups?: () => void;
    toggleAlphaLock?: (ids?: string[]) => void;
    restoreSolo?: () => void;
    soloTargetId?: string | null;
    showAllLayers?: () => void;
    cycleBlendMode?: (delta: 1 | -1) => void;
    mergeDown?: (layerId?: string) => void;
    mergeSelectedLayers?: () => void;
    mergeVisibleLayers?: () => void;
    stampVisibleLayer?: () => void;
    flattenImage?: () => void;
    clearLayer?: (layerId?: string) => void;
    moveLayerInStack?: (direction: 'up' | 'down' | 'top' | 'bottom') => void;
    selectAdjacentLayer?: (direction: 'up' | 'down', extend?: boolean) => void;
    addFrame: () => void;
    duplicateFrame: () => void;
    deleteSelectedFrames?: () => void;
    reverseSelectedFrames?: () => void;
    tweenFrames: () => void;
    downloadImage: () => void;
    downloadSpriteSheet: () => void;
    downloadGif?: () => void;
    openExportDialog?: (format?: any) => void;
    saveProject: () => void;
    saveProjectAs: () => void;
    createProject: () => void;
    duplicateProject?: (id: string) => void;
    closeProject: (id: string) => void;
    switchTab: (dir: 'next' | 'prev') => void;
    switchTabByIndex?: (tabIndex: number) => void;
    moveActiveTab?: (delta: -1 | 1) => void;
    historyIndex?: number;
    lastSavedHistoryIndex?: number;
    setColorMode: (mode: ColorMode) => void;
    openResizeDialog: () => void;
    openSpriteSizeDialog?: () => void;
    openReferenceImageDialog: () => void;
    openSpritePropertiesDialog?: () => void;
    openSlicesDialog?: () => void;
    openTagPropertiesDialog?: (tag?: FrameTag) => void;
    openLayerPropertiesDialog?: (layer?: Layer) => void;
    flipPixels: (axis: 'h' | 'v') => void;
    rotate90?: (direction: 'cw' | 'ccw') => void;
    copySelection?: () => void;
    cutSelection?: () => void;
    pasteSelection?: () => void;
    expandSelection?: (radius?: number) => void;
    contractSelection?: (radius?: number) => void;
    selectLayerPixels?: (
      layerId?: string,
      mode?: 'replace' | 'add' | 'subtract' | 'intersect'
    ) => void;
    clearSelection: () => void;
    cropCanvas: () => void;
    trimTransparentPixels?: () => void;
    centerContent: () => void;
    generateOutline: () => void;
    openOutlineDialog?: () => void;
    strokeSelection: () => void;
    sortPalette?: (mode: 'hue' | 'lightness' | 'chroma' | 'luminance' | 'reverse') => void;
    deduplicateActivePalette?: () => void;
    removeUnusedPaletteColors?: () => void;
    extractPaletteFromCurrentSprite?: () => void;
    updateGuides?: (guides: ProjectState['guides'] & {}, actionLabel?: string) => void;
    openGuideDialog?: (opts?: { mode?: 'single' | 'layout' }) => void;
  };
  viewportActions?: {
    zoomIn: () => void;
    zoomOut: () => void;
    zoomFit: () => void;
    zoomToLevel: (zoom: number, centerSprite?: boolean) => void;
    zoomToSelection: () => void;
  };
  fileSystemActions: {
    openFolder: () => void;
  };
  uiActions: {
    toggleFileTree: () => void;
    togglePalette: () => void;
    toggleLayers: () => void;
    toggleHistory: () => void;
    toggleTimeline: () => void;
    togglePreview: () => void;
    toggleCanvasOnlyUi: () => void;
    toggleDocksOnlyUi: () => void;
    toggleWorkspaceLocked: () => void;
    resetWorkspace: () => void;
    applyPreset: (presetId: string) => void;
    paneVisibility: Record<string, boolean>;
    workspaceLocked: boolean;
    uiVisibilityMode: UiVisibilityMode;
    activePresetId: string;
  };
  openCmdPalette: () => void;
  openShortcutsDialog?: () => void;
  onOpenProject: () => void;
}

interface CommandRuntime {
  latest: UseAppCommandsProps;
  lastRectTool: ToolType;
  lastEllipseTool: ToolType;
  lastMarqueeTool: ToolType;
  lastLassoTool: ToolType;
  commandLookup: Map<string, Command>;
}

interface CommandBuildFlags {
  canUndo: boolean;
  canRedo: boolean;
  soloActive: boolean;
  hasSelection: boolean;
  hasHiddenLayer: boolean;
  hasMultiLayerSelection: boolean;
  activeLayerAlphaLocked: boolean;
  hasGuides: boolean;
  hasMultipleFrames: boolean;
  canDeleteFrames: boolean;
  showGrid: boolean;
  onionSkin: boolean;
  tiled: boolean;
  ditheringEnabled: boolean;
  colorMode: ColorMode;
  linkBrushAcrossTools: boolean;
  fileTreeVisible: boolean;
  paletteVisible: boolean;
  layersVisible: boolean;
  historyVisible: boolean;
  timelineVisible: boolean;
  previewVisible: boolean;
  workspaceLocked: boolean;
  uiVisibilityMode: UiVisibilityMode;
  activePresetId: string;
  overlayShowRulers: boolean;
  overlayShowGuides: boolean;
  overlayLockGuides: boolean;
  overlayShowTileGrid: boolean;
  overlayShowSlices: boolean;
  overlayIntegerZoomSnap: boolean;
  keymapSnapshot: ReturnType<typeof useKeymapSnapshot>;
  isMac: boolean;
  lastCommandId: string | null;
}

interface RawCommandDef {
  id: string;
  label: string;
  category: Command['category'];
  defaultKeys?: string[];
  perform: (rt: CommandRuntime) => void;
  disabled?: boolean;
  checked?: boolean;
}

function buildAppCommands(
  flags: CommandBuildFlags,
  makePerform: (cmdId: string, fn: (rt: CommandRuntime) => void) => () => void
): Command[] {
  const {
    canUndo,
    canRedo,
    soloActive,
    hasSelection,
    hasHiddenLayer,
    hasMultiLayerSelection,
    activeLayerAlphaLocked,
    hasGuides,
    hasMultipleFrames,
    canDeleteFrames,
    showGrid,
    onionSkin,
    tiled,
    ditheringEnabled,
    colorMode,
    linkBrushAcrossTools,
    fileTreeVisible,
    paletteVisible,
    layersVisible,
    historyVisible,
    timelineVisible,
    previewVisible,
    workspaceLocked,
    uiVisibilityMode,
    activePresetId,
    overlayShowRulers,
    overlayShowGuides,
    overlayLockGuides,
    overlayShowTileGrid,
    overlayShowSlices,
    overlayIntegerZoomSnap,
    keymapSnapshot,
    isMac,
    lastCommandId,
  } = flags;

    const rawDefs: RawCommandDef[] = [
      {
        id: 'file.new',
        label: 'New Project...',
        category: 'File',
        defaultKeys: ['alt+t'],
        perform: (rt) => rt.latest.projectActions.createProject(),
      },
      {
        id: 'file.open',
        label: 'Open File...',
        category: 'File',
        defaultKeys: ['mod+o'],
        perform: (rt) => rt.latest.onOpenProject(),
      },
      {
        id: 'file.openFolder',
        label: 'Open Folder...',
        category: 'File',
        defaultKeys: ['mod+shift+o'],
        perform: (rt) => {
          rt.latest.uiActions.toggleFileTree();
          rt.latest.fileSystemActions.openFolder();
        },
      },
      {
        id: 'file.save',
        label: 'Save Project',
        category: 'File',
        defaultKeys: ['mod+s'],
        perform: (rt) => rt.latest.projectActions.saveProject(),
      },
      {
        id: 'file.saveAs',
        label: 'Save As...',
        category: 'File',
        defaultKeys: ['mod+shift+s'],
        perform: (rt) => rt.latest.projectActions.saveProjectAs(),
      },
      {
        id: 'file.duplicateDocument',
        label: 'Duplicate Tab',
        category: 'File',
        perform: (rt) => rt.latest.projectActions.duplicateProject?.(rt.latest.state.id),
      },
      {
        id: 'file.close',
        label: 'Close Project',
        category: 'File',
        defaultKeys: ['alt+w'],
        perform: (rt) => {
          const pa = rt.latest.projectActions;
          const st = rt.latest.state;
          if (!st?.id || st.id === 'default') return;
          const isDirty =
            typeof pa.historyIndex === 'number' &&
            typeof pa.lastSavedHistoryIndex === 'number' &&
            pa.historyIndex !== pa.lastSavedHistoryIndex;
          if (!isDirty) {
            pa.closeProject(st.id);
            return;
          }
          void confirmCloseSingleTab({
            id: st.id,
            title: st.title,
            isDirty: true,
          }).then((ok) => {
            if (ok) pa.closeProject(st.id);
          });
        },
      },
      {
        id: 'file.export',
        label: 'Export Frame (PNG)...',
        category: 'File',
        defaultKeys: ['shift+e'],
        perform: (rt) => rt.latest.projectActions.downloadImage(),
      },
      {
        id: 'file.exportGif',
        label: 'Export Animated GIF...',
        category: 'File',
        defaultKeys: ['mod+e'],
        perform: (rt) => {
          const pa = rt.latest.projectActions;
          if (pa.downloadGif) pa.downloadGif();
          else pa.downloadImage();
        },
      },
      {
        id: 'file.exportSpritesheet',
        label: 'Export Sprite Sheet...',
        category: 'File',
        perform: (rt) => rt.latest.projectActions.downloadSpriteSheet(),
      },
      {
        id: 'view.nextTab',
        label: 'Next Tab',
        category: 'View',
        defaultKeys: ['ctrl+tab'],
        perform: (rt) => rt.latest.projectActions.switchTab('next'),
      },
      {
        id: 'view.prevTab',
        label: 'Previous Tab',
        category: 'View',
        defaultKeys: ['ctrl+shift+tab'],
        perform: (rt) => rt.latest.projectActions.switchTab('prev'),
      },
      {
        id: 'view.moveTabLeft',
        label: 'Move Tab Left',
        category: 'View',
        defaultKeys: ['alt+shift+arrowleft'],
        perform: (rt) => rt.latest.projectActions.moveActiveTab?.(-1),
      },
      {
        id: 'view.moveTabRight',
        label: 'Move Tab Right',
        category: 'View',
        defaultKeys: ['alt+shift+arrowright'],
        perform: (rt) => rt.latest.projectActions.moveActiveTab?.(1),
      },
      ...Array.from({ length: 8 }, (_, idx) => ({
        id: `view.tab${idx + 1}`,
        label: `Switch to Tab ${idx + 1}`,
        category: 'View' as const,
        defaultKeys: [`alt+${idx + 1}`],
        perform: (rt: CommandRuntime) => rt.latest.projectActions.switchTabByIndex?.(idx),
      })),
      {
        id: 'view.lastTab',
        label: 'Switch to Last Tab',
        category: 'View',
        defaultKeys: ['alt+9'],
        perform: (rt) => rt.latest.projectActions.switchTabByIndex?.(-1),
      },
      {
        id: 'view.fileTree',
        label: 'Files Panel',
        category: 'View',
        defaultKeys: ['mod+b'],
        perform: (rt) => rt.latest.uiActions.toggleFileTree(),
        checked: fileTreeVisible,
      },
      {
        id: 'view.palette',
        label: 'Palette Panel',
        category: 'View',
        perform: (rt) => rt.latest.uiActions.togglePalette(),
        checked: paletteVisible,
      },
      {
        id: 'view.layers',
        label: 'Layers Panel',
        category: 'View',
        perform: (rt) => rt.latest.uiActions.toggleLayers(),
        checked: layersVisible,
      },
      {
        id: 'view.history',
        label: 'History Panel',
        category: 'View',
        perform: (rt) => rt.latest.uiActions.toggleHistory(),
        checked: historyVisible,
      },
      {
        id: 'view.timeline',
        label: 'Timeline Panel',
        category: 'View',
        perform: (rt) => rt.latest.uiActions.toggleTimeline(),
        checked: timelineVisible,
      },
      {
        id: 'view.preview',
        label: 'Preview Panel',
        category: 'View',
        perform: (rt) => rt.latest.uiActions.togglePreview(),
        checked: previewVisible,
      },
      {
        id: 'view.toggleStudioUi',
        label: 'Hide All Studio UI',
        category: 'View',
        defaultKeys: ['tab'],
        perform: (rt) => rt.latest.uiActions.toggleCanvasOnlyUi(),
        checked: uiVisibilityMode === 'canvas-only',
      },
      {
        id: 'view.togglePanelsOnly',
        label: 'Hide Side & Bottom Panels',
        category: 'View',
        defaultKeys: ['shift+tab'],
        perform: (rt) => rt.latest.uiActions.toggleDocksOnlyUi(),
        checked: uiVisibilityMode === 'no-docks',
      },
      {
        id: 'view.lockWorkspace',
        label: 'Lock Workspace',
        category: 'View',
        perform: (rt) => rt.latest.uiActions.toggleWorkspaceLocked(),
        checked: workspaceLocked,
      },
      {
        id: 'view.resetWorkspace',
        label: 'Reset Workspace Layout',
        category: 'View',
        perform: (rt) => rt.latest.uiActions.resetWorkspace(),
      },
      ...BUILT_IN_PRESETS.map((preset) => ({
        id: `workspace.preset.${preset.id}`,
        label: `Workspace: ${preset.name}`,
        category: 'View' as const,
        perform: (rt) => rt.latest.uiActions.applyPreset(preset.id),
        checked: activePresetId === preset.id,
      })),
      {
        id: 'edit.undo',
        label: 'Undo',
        category: 'Edit',
        defaultKeys: ['mod+z'],
        perform: (rt) => rt.latest.projectActions.undo(),
        disabled: !canUndo,
      },
      {
        id: 'edit.redo',
        label: 'Redo',
        category: 'Edit',
        defaultKeys: ['mod+y', 'mod+shift+z'],
        perform: (rt) => rt.latest.projectActions.redo(),
        disabled: !canRedo,
      },
      {
        id: 'history.snapshot',
        label: 'Create History Snapshot',
        category: 'Edit',
        perform: (rt) => rt.latest.projectActions.createSnapshot?.(),
      },
      {
        id: 'history.jumpSaved',
        label: 'Jump to Last Saved State',
        category: 'Edit',
        perform: (rt) => rt.latest.projectActions.jumpToLastSaved?.(),
      },
      {
        id: 'history.purgeFuture',
        label: 'Purge Undone History Steps',
        category: 'Edit',
        perform: (rt) => rt.latest.projectActions.purgeFutureHistory?.(),
        disabled: !canRedo,
      },
      {
        id: 'history.clear',
        label: 'Clear History Stack',
        category: 'Edit',
        perform: (rt) => rt.latest.projectActions.clearHistory?.(),
        disabled: !canUndo && !canRedo,
      },
      {
        id: 'edit.cut',
        label: 'Cut',
        category: 'Edit',
        defaultKeys: ['mod+x'],
        perform: (rt) => rt.latest.projectActions.cutSelection?.(),
      },
      {
        id: 'edit.copy',
        label: 'Copy',
        category: 'Edit',
        defaultKeys: ['mod+c'],
        perform: (rt) => rt.latest.projectActions.copySelection?.(),
      },
      {
        id: 'edit.paste',
        label: 'Paste',
        category: 'Edit',
        defaultKeys: ['mod+v'],
        perform: (rt) => rt.latest.projectActions.pasteSelection?.(),
      },
      {
        id: 'edit.flipH',
        label: 'Flip Horizontal',
        category: 'Edit',
        defaultKeys: ['shift+h'],
        perform: (rt) => rt.latest.projectActions.flipPixels('h'),
      },
      {
        id: 'edit.flipV',
        label: 'Flip Vertical',
        category: 'Edit',
        defaultKeys: ['shift+v'],
        perform: (rt) => rt.latest.projectActions.flipPixels('v'),
      },
      {
        id: 'edit.rotate90cw',
        label: 'Rotate 90° CW',
        category: 'Edit',
        perform: (rt) => rt.latest.projectActions.rotate90?.('cw'),
      },
      {
        id: 'edit.rotate90ccw',
        label: 'Rotate 90° CCW',
        category: 'Edit',
        perform: (rt) => rt.latest.projectActions.rotate90?.('ccw'),
      },
      {
        id: 'edit.clearEdit',
        label: 'Clear Selection',
        category: 'Edit',
        defaultKeys: ['delete', 'backspace'],
        perform: (rt) => rt.latest.projectActions.clearSelection(),
        disabled: !hasSelection,
      },
      {
        id: 'fx.outline',
        label: 'Outline...',
        category: 'Edit',
        defaultKeys: ['shift+o'],
        perform: (rt) => {
          const pa = rt.latest.projectActions;
          if (pa.openOutlineDialog) pa.openOutlineDialog();
          else pa.generateOutline();
        },
      },
      {
        id: 'app.repeatLastCommand',
        label: 'Repeat Last Command',
        category: 'Edit',
        defaultKeys: ['alt+f'],
        disabled: !lastCommandId,
        perform: (rt) => {
          const targetId = getLastExecutedCommandId();
          if (!targetId) return;
          const cmd = rt.commandLookup.get(targetId);
          if (cmd && !cmd.disabled) {
            cmd.perform();
          }
        },
      },
      {
        id: 'app.keyboardShortcuts',
        label: 'Keyboard Shortcuts...',
        category: 'Edit',
        defaultKeys: ['mod+/'],
        perform: (rt) => rt.latest.openShortcutsDialog?.(),
      },
      {
        id: 'select.all',
        label: 'Select All',
        category: 'Select',
        defaultKeys: ['mod+a'],
        perform: (rt) => {
          const s = rt.latest.state;
          const all = SelectionMask.full(s.width, s.height);
          rt.latest.updateState({ ...s, selection: all }, { action: 'Select All' });
        },
      },
      {
        id: 'select.none',
        label: 'Deselect',
        category: 'Select',
        defaultKeys: ['mod+d'],
        perform: (rt) =>
          rt.latest.updateState(
            { ...rt.latest.state, selection: null },
            { action: 'Deselect' }
          ),
      },
      {
        id: 'select.invert',
        label: 'Invert Selection',
        category: 'Select',
        defaultKeys: ['mod+shift+i'],
        perform: (rt) => {
          const s = rt.latest.state;
          const nextSel = s.selection
            ? s.selection.invert()
            : SelectionMask.full(s.width, s.height);
          rt.latest.updateState(
            { ...s, selection: nextSel.size > 0 ? nextSel : null },
            { action: 'Invert Selection' }
          );
        },
      },
      {
        id: 'select.layerPixels',
        label: 'Select Layer Pixels',
        category: 'Select',
        perform: (rt) => rt.latest.projectActions.selectLayerPixels?.(),
      },
      {
        id: 'select.expand',
        label: 'Expand Selection (+1px)',
        category: 'Select',
        perform: (rt) => rt.latest.projectActions.expandSelection?.(1),
        disabled: !hasSelection,
      },
      {
        id: 'select.contract',
        label: 'Contract Selection (-1px)',
        category: 'Select',
        perform: (rt) => rt.latest.projectActions.contractSelection?.(1),
        disabled: !hasSelection,
      },
      {
        id: 'select.stroke',
        label: 'Stroke Selection',
        category: 'Select',
        perform: (rt) => rt.latest.projectActions.strokeSelection(),
        disabled: !hasSelection,
      },
      {
        id: 'view.rulers',
        label: 'Show Rulers',
        category: 'View',
        defaultKeys: ['mod+r'],
        perform: (rt) =>
          updateViewportOverlaySettings((prev) => ({ ...prev, showRulers: !prev.showRulers })),
        checked: overlayShowRulers,
      },
      {
        id: 'view.guides',
        label: 'Show Guides',
        category: 'View',
        defaultKeys: ['mod+;'],
        perform: (rt) =>
          updateViewportOverlaySettings((prev) => ({ ...prev, showGuides: !prev.showGuides })),
        checked: overlayShowGuides,
      },
      {
        id: 'view.lockGuides',
        label: 'Lock Guides',
        category: 'View',
        defaultKeys: ['mod+alt+;'],
        perform: (rt) =>
          updateViewportOverlaySettings((prev) => ({ ...prev, lockGuides: !prev.lockGuides })),
        checked: overlayLockGuides,
      },
      {
        id: 'view.newGuide',
        label: 'New Guide...',
        category: 'View',
        perform: (rt) => rt.latest.projectActions.openGuideDialog?.({ mode: 'single' }),
      },
      {
        id: 'view.guideLayout',
        label: 'New Guide Layout...',
        category: 'View',
        perform: (rt) => rt.latest.projectActions.openGuideDialog?.({ mode: 'layout' }),
      },
      {
        id: 'view.clearGuides',
        label: 'Clear All Guides',
        category: 'View',
        disabled: !hasGuides || overlayLockGuides,
        perform: (rt) => {
          if (!rt.latest.state.guides?.length) return;
          rt.latest.projectActions.updateGuides?.([], 'Clear All Guides');
        },
      },
      {
        id: 'view.grid',
        label: 'Pixel Grid',
        category: 'View',
        defaultKeys: ['shift+g'],
        perform: (rt) => {
          const s = rt.latest.state;
          rt.latest.updateState({ ...s, showGrid: !s.showGrid });
        },
        checked: showGrid,
      },
      {
        id: 'view.tileGrid',
        label: 'Tile Grid',
        category: 'View',
        defaultKeys: ["mod+'"],
        perform: (rt) =>
          updateViewportOverlaySettings((prev) => ({ ...prev, showTileGrid: !prev.showTileGrid })),
        checked: overlayShowTileGrid,
      },
      {
        id: 'view.slicesOverlay',
        label: 'Slices Overlay',
        category: 'View',
        perform: (rt) =>
          updateViewportOverlaySettings((prev) => ({ ...prev, showSlices: !prev.showSlices })),
        checked: overlayShowSlices,
      },
      {
        id: 'view.onion',
        label: 'Toggle Onion Skin',
        category: 'View',
        defaultKeys: ['alt+o'],
        perform: (rt) => {
          const s = rt.latest.state;
          rt.latest.updateState({ ...s, onionSkin: !s.onionSkin });
        },
        checked: onionSkin,
      },
      {
        id: 'view.tiled',
        label: 'Tiled View',
        category: 'View',
        defaultKeys: ['t'],
        perform: (rt) => {
          const s = rt.latest.state;
          rt.latest.updateState({ ...s, tiled: !s.tiled });
        },
        checked: tiled,
      },
      {
        id: 'view.referenceImage',
        label: 'Reference Image...',
        category: 'View',
        defaultKeys: ['alt+r'],
        perform: (rt) => rt.latest.projectActions.openReferenceImageDialog(),
      },
      {
        id: 'layer.new',
        label: 'New Layer',
        category: 'Layer',
        defaultKeys: ['shift+n'],
        perform: (rt) => rt.latest.projectActions.addLayer(),
      },
      {
        id: 'layer.newGroup',
        label: 'New Layer Group',
        category: 'Layer',
        perform: (rt) => rt.latest.projectActions.addGroupLayer?.(),
      },
      {
        id: 'layer.duplicate',
        label: 'Duplicate Layer(s)',
        category: 'Layer',
        defaultKeys: ['mod+j'],
        perform: (rt) => {
          const s = rt.latest.state;
          const actions = rt.latest.projectActions;
          if (s.selectedLayerIds.length > 1) {
            actions.duplicateSelectedLayers?.();
          } else {
            actions.duplicateLayer?.(s.activeLayerId);
          }
        },
      },
      {
        id: 'layer.groupSelected',
        label: 'Group Selected Layers',
        category: 'Layer',
        defaultKeys: ['mod+g'],
        perform: (rt) => rt.latest.projectActions.groupSelectedLayers?.(),
      },
      {
        id: 'layer.ungroupSelected',
        label: 'Ungroup Layers',
        category: 'Layer',
        defaultKeys: ['mod+shift+g'],
        perform: (rt) => rt.latest.projectActions.ungroupSelectedLayers?.(),
      },
      {
        id: 'layer.toggleCollapseAll',
        label: 'Collapse / Expand All Groups',
        category: 'Layer',
        perform: (rt) => rt.latest.projectActions.toggleCollapseAllGroups?.(),
      },
      {
        id: 'layer.toggleAlphaLock',
        label: 'Lock Transparent Pixels',
        category: 'Layer',
        defaultKeys: ['/'],
        perform: (rt) => rt.latest.projectActions.toggleAlphaLock?.(),
        checked: activeLayerAlphaLocked,
      },
      {
        id: 'layer.showAll',
        label: 'Show All Layers',
        category: 'Layer',
        perform: (rt) => rt.latest.projectActions.showAllLayers?.(),
        disabled: !hasHiddenLayer,
      },
      {
        id: 'layer.mergeDown',
        label: 'Merge Down',
        category: 'Layer',
        defaultKeys: ['mod+m'],
        perform: (rt) => rt.latest.projectActions.mergeDown?.(),
      },
      {
        id: 'layer.mergeSelected',
        label: 'Merge Selected Layers',
        category: 'Layer',
        defaultKeys: ['mod+shift+m'],
        perform: (rt) => rt.latest.projectActions.mergeSelectedLayers?.(),
        disabled: !hasMultiLayerSelection,
      },
      {
        id: 'layer.mergeVisible',
        label: 'Merge Visible',
        category: 'Layer',
        defaultKeys: ['mod+shift+e'],
        perform: (rt) => rt.latest.projectActions.mergeVisibleLayers?.(),
      },
      {
        id: 'layer.stampVisible',
        label: 'Stamp Visible to New Layer',
        category: 'Layer',
        defaultKeys: ['mod+alt+shift+e'],
        perform: (rt) => rt.latest.projectActions.stampVisibleLayer?.(),
      },
      {
        id: 'layer.flatten',
        label: 'Flatten Image',
        category: 'Layer',
        perform: (rt) => rt.latest.projectActions.flattenImage?.(),
      },
      {
        id: 'layer.moveUp',
        label: 'Move Layer Up',
        category: 'Layer',
        defaultKeys: ['mod+]'],
        perform: (rt) => rt.latest.projectActions.moveLayerInStack?.('up'),
      },
      {
        id: 'layer.moveDown',
        label: 'Move Layer Down',
        category: 'Layer',
        defaultKeys: ['mod+['],
        perform: (rt) => rt.latest.projectActions.moveLayerInStack?.('down'),
      },
      {
        id: 'layer.moveTop',
        label: 'Bring Layer to Top',
        category: 'Layer',
        defaultKeys: ['mod+shift+]'],
        perform: (rt) => rt.latest.projectActions.moveLayerInStack?.('top'),
      },
      {
        id: 'layer.moveBottom',
        label: 'Send Layer to Bottom',
        category: 'Layer',
        defaultKeys: ['mod+shift+['],
        perform: (rt) => rt.latest.projectActions.moveLayerInStack?.('bottom'),
      },
      {
        id: 'layer.selectAbove',
        label: 'Select Layer Above',
        category: 'Layer',
        defaultKeys: ['alt+]'],
        perform: (rt) => rt.latest.projectActions.selectAdjacentLayer?.('up', false),
      },
      {
        id: 'layer.selectBelow',
        label: 'Select Layer Below',
        category: 'Layer',
        defaultKeys: ['alt+['],
        perform: (rt) => rt.latest.projectActions.selectAdjacentLayer?.('down', false),
      },
      {
        id: 'layer.extendSelectAbove',
        label: 'Extend Layer Selection Above',
        category: 'Layer',
        defaultKeys: ['alt+shift+]'],
        perform: (rt) => rt.latest.projectActions.selectAdjacentLayer?.('up', true),
      },
      {
        id: 'layer.extendSelectBelow',
        label: 'Extend Layer Selection Below',
        category: 'Layer',
        defaultKeys: ['alt+shift+['],
        perform: (rt) => rt.latest.projectActions.selectAdjacentLayer?.('down', true),
      },
      {
        id: 'layer.nextBlendMode',
        label: 'Next Layer Blend Mode',
        category: 'Layer',
        defaultKeys: ['shift+='],
        perform: (rt) => rt.latest.projectActions.cycleBlendMode?.(1),
      },
      {
        id: 'layer.prevBlendMode',
        label: 'Previous Layer Blend Mode',
        category: 'Layer',
        defaultKeys: ['shift+-'],
        perform: (rt) => rt.latest.projectActions.cycleBlendMode?.(-1),
      },
      {
        id: 'layer.restoreSolo',
        label: 'Restore Visibility (Unsolo)',
        category: 'Layer',
        perform: (rt) => rt.latest.projectActions.restoreSolo?.(),
        disabled: !soloActive,
      },
      {
        id: 'layer.clear',
        label: 'Clear Active Layer',
        category: 'Layer',
        perform: (rt) => rt.latest.projectActions.clearLayer?.(),
      },
      {
        id: 'layer.centerContent',
        label: 'Center Content',
        category: 'Layer',
        perform: (rt) => rt.latest.projectActions.centerContent(),
      },
      {
        id: 'layer.properties',
        label: 'Layer Properties...',
        category: 'Layer',
        perform: (rt) => rt.latest.projectActions.openLayerPropertiesDialog?.(),
      },
      {
        id: 'frame.new',
        label: 'New Empty Frame',
        category: 'Sprite',
        defaultKeys: ['alt+n'],
        perform: (rt) => rt.latest.projectActions.addFrame(),
      },
      {
        id: 'frame.duplicate',
        label: 'Duplicate Frame',
        category: 'Sprite',
        defaultKeys: ['alt+d'],
        perform: (rt) => rt.latest.projectActions.duplicateFrame(),
      },
      {
        id: 'frame.prev',
        label: 'Previous Frame',
        category: 'Sprite',
        defaultKeys: [','],
        perform: (rt) => {
          const s = rt.latest.state;
          if (s.frames.length <= 1) return;
          const nextIdx = (s.activeFrameIndex - 1 + s.frames.length) % s.frames.length;
          rt.latest.updateState({
            ...s,
            activeFrameIndex: nextIdx,
            selectedFrameIndices: [nextIdx],
          });
        },
        disabled: !hasMultipleFrames,
      },
      {
        id: 'frame.next',
        label: 'Next Frame',
        category: 'Sprite',
        defaultKeys: ['.'],
        perform: (rt) => {
          const s = rt.latest.state;
          if (s.frames.length <= 1) return;
          const nextIdx = (s.activeFrameIndex + 1) % s.frames.length;
          rt.latest.updateState({
            ...s,
            activeFrameIndex: nextIdx,
            selectedFrameIndices: [nextIdx],
          });
        },
        disabled: !hasMultipleFrames,
      },
      {
        id: 'frame.playToggle',
        label: 'Play / Pause Animation',
        category: 'Sprite',
        defaultKeys: ['enter'],
        perform: (rt) => {
          window.dispatchEvent(new CustomEvent(TIMELINE_PLAYBACK_TOGGLE_EVENT));
        },
        disabled: !hasMultipleFrames,
      },
      {
        id: 'frame.reverse',
        label: 'Reverse Frames',
        category: 'Sprite',
        perform: (rt) => rt.latest.projectActions.reverseSelectedFrames?.(),
        disabled: !hasMultipleFrames,
      },
      {
        id: 'frame.delete',
        label: 'Delete Selected Frames',
        category: 'Sprite',
        perform: (rt) => rt.latest.projectActions.deleteSelectedFrames?.(),
        disabled: !canDeleteFrames,
      },
      {
        id: 'sprite.tween',
        label: 'Interpolate (Tween)',
        category: 'Sprite',
        defaultKeys: ['alt+i'],
        perform: (rt) => rt.latest.projectActions.tweenFrames(),
      },
      {
        id: 'sprite.dithering',
        label: 'Toggle Dithering',
        category: 'Sprite',
        perform: (rt) => {
          const s = rt.latest.state;
          rt.latest.updateState({ ...s, ditheringEnabled: !s.ditheringEnabled });
        },
        checked: ditheringEnabled,
      },
      {
        id: 'sprite.modeIndexed',
        label: 'Color Mode: Indexed',
        category: 'Sprite',
        perform: (rt) => rt.latest.projectActions.setColorMode('indexed'),
        checked: colorMode === 'indexed',
      },
      {
        id: 'sprite.modeRGBA',
        label: 'Color Mode: RGBA',
        category: 'Sprite',
        perform: (rt) => rt.latest.projectActions.setColorMode('rgba'),
        checked: colorMode === 'rgba',
      },
      {
        id: 'sprite.resize',
        label: 'Canvas Size...',
        category: 'Sprite',
        defaultKeys: ['alt+c'],
        perform: (rt) => rt.latest.projectActions.openResizeDialog(),
      },
      {
        id: 'sprite.scale',
        label: 'Sprite Size...',
        category: 'Sprite',
        defaultKeys: ['alt+shift+s'],
        perform: (rt) => rt.latest.projectActions.openSpriteSizeDialog?.(),
      },
      {
        id: 'sprite.properties',
        label: 'Sprite Properties...',
        category: 'Sprite',
        perform: (rt) => rt.latest.projectActions.openSpritePropertiesDialog?.(),
      },
      {
        id: 'sprite.slices',
        label: 'Slice Manager...',
        category: 'Sprite',
        perform: (rt) => rt.latest.projectActions.openSlicesDialog?.(),
      },
      {
        id: 'sprite.newTag',
        label: 'New Animation Tag...',
        category: 'Sprite',
        defaultKeys: ['alt+m'],
        perform: (rt) => rt.latest.projectActions.openTagPropertiesDialog?.(),
      },
      {
        id: 'sprite.cropInteractive',
        label: 'Crop Canvas...',
        category: 'Sprite',
        perform: (rt) => rt.latest.updateState({ ...rt.latest.state, tool: 'crop' }),
      },
      {
        id: 'sprite.crop',
        label: 'Crop to Selection',
        category: 'Sprite',
        perform: (rt) => rt.latest.projectActions.cropCanvas(),
        disabled: !hasSelection,
      },
      {
        id: 'sprite.trim',
        label: 'Trim Transparent Pixels',
        category: 'Sprite',
        perform: (rt) => rt.latest.projectActions.trimTransparentPixels?.(),
      },
      {
        id: 'tool.pencil',
        label: 'Pencil Tool',
        category: 'Tools',
        defaultKeys: ['b'],
        perform: (rt) => rt.latest.updateState({ ...rt.latest.state, tool: 'pencil' }),
      },
      {
        id: 'tool.line',
        label: 'Line Tool',
        category: 'Tools',
        defaultKeys: ['l'],
        perform: (rt) => rt.latest.updateState({ ...rt.latest.state, tool: 'line' }),
      },
      {
        id: 'tool.rect_toggle',
        label: 'Rectangle Tool',
        category: 'Tools',
        defaultKeys: ['u'],
        perform: (rt) => {
          const s = rt.latest.state;
          if (s.tool === 'rect') {
            rt.lastRectTool = 'filled-rect';
            rt.latest.updateState({ ...s, tool: 'filled-rect' });
          } else if (s.tool === 'filled-rect') {
            rt.lastRectTool = 'rect';
            rt.latest.updateState({ ...s, tool: 'rect' });
          } else {
            rt.latest.updateState({ ...s, tool: rt.lastRectTool });
          }
        },
      },
      {
        id: 'tool.ellipse_toggle',
        label: 'Ellipse Tool',
        category: 'Tools',
        defaultKeys: ['shift+u'],
        perform: (rt) => {
          const s = rt.latest.state;
          if (s.tool === 'ellipse') {
            rt.lastEllipseTool = 'filled-ellipse';
            rt.latest.updateState({ ...s, tool: 'filled-ellipse' });
          } else if (s.tool === 'filled-ellipse') {
            rt.lastEllipseTool = 'ellipse';
            rt.latest.updateState({ ...s, tool: 'ellipse' });
          } else {
            rt.latest.updateState({ ...s, tool: rt.lastEllipseTool });
          }
        },
      },
      {
        id: 'tool.smudge',
        label: 'Smudge / Push Tool',
        category: 'Tools',
        defaultKeys: ['s'],
        perform: (rt) => rt.latest.updateState({ ...rt.latest.state, tool: 'smudge' }),
      },
      {
        id: 'tool.blur',
        label: 'Blur Tool',
        category: 'Tools',
        defaultKeys: ['r'],
        perform: (rt) => rt.latest.updateState({ ...rt.latest.state, tool: 'blur' }),
      },
      {
        id: 'tool.sharpen',
        label: 'Sharpen Tool',
        category: 'Tools',
        defaultKeys: ['shift+r'],
        perform: (rt) => rt.latest.updateState({ ...rt.latest.state, tool: 'sharpen' }),
      },
      {
        id: 'tool.eraser',
        label: 'Eraser Tool',
        category: 'Tools',
        defaultKeys: ['e'],
        perform: (rt) => rt.latest.updateState({ ...rt.latest.state, tool: 'eraser' }),
      },
      {
        id: 'tool.fill',
        label: 'Fill Bucket',
        category: 'Tools',
        defaultKeys: ['g'],
        perform: (rt) => rt.latest.updateState({ ...rt.latest.state, tool: 'bucket' }),
      },
      {
        id: 'tool.color_replace',
        label: 'Color Replace Tool',
        category: 'Tools',
        defaultKeys: ['shift+c'],
        perform: (rt) =>
          rt.latest.updateState({ ...rt.latest.state, tool: 'color-replace' }),
      },
      {
        id: 'tool.picker',
        label: 'Color Picker',
        category: 'Tools',
        defaultKeys: ['i'],
        perform: (rt) =>
          rt.latest.updateState({ ...rt.latest.state, tool: 'eyedropper' }),
      },
      {
        id: 'tool.move',
        label: 'Move Tool',
        category: 'Tools',
        defaultKeys: ['v'],
        perform: (rt) => rt.latest.updateState({ ...rt.latest.state, tool: 'move' }),
      },
      {
        id: 'tool.crop',
        label: 'Crop Tool',
        category: 'Tools',
        defaultKeys: ['c'],
        perform: (rt) => rt.latest.updateState({ ...rt.latest.state, tool: 'crop' }),
      },
      {
        id: 'tool.select.rect',
        label: 'Marquee Select (Rect / Ellipse)',
        category: 'Select',
        defaultKeys: ['m', 'shift+m'],
        perform: (rt) => {
          const s = rt.latest.state;
          if (s.tool === 'rect-select') {
            rt.lastMarqueeTool = 'ellipse-select';
            rt.latest.updateState({ ...s, tool: 'ellipse-select' });
          } else if (s.tool === 'ellipse-select') {
            rt.lastMarqueeTool = 'rect-select';
            rt.latest.updateState({ ...s, tool: 'rect-select' });
          } else {
            rt.latest.updateState({ ...s, tool: rt.lastMarqueeTool });
          }
        },
      },
      {
        id: 'tool.select.lasso',
        label: 'Lasso Select (Free / Poly)',
        category: 'Select',
        defaultKeys: ['q', 'shift+q'],
        perform: (rt) => {
          const s = rt.latest.state;
          if (s.tool === 'lasso-select') {
            rt.lastLassoTool = 'poly-lasso-select';
            rt.latest.updateState({ ...s, tool: 'poly-lasso-select' });
          } else if (s.tool === 'poly-lasso-select') {
            rt.lastLassoTool = 'lasso-select';
            rt.latest.updateState({ ...s, tool: 'lasso-select' });
          } else {
            rt.latest.updateState({ ...s, tool: rt.lastLassoTool });
          }
        },
      },
      {
        id: 'tool.select.wand',
        label: 'Magic Wand',
        category: 'Select',
        defaultKeys: ['w'],
        perform: (rt) =>
          rt.latest.updateState({ ...rt.latest.state, tool: 'magic-wand' }),
      },
      {
        id: 'tool.swapColors',
        label: 'Swap Primary & Secondary Colors',
        category: 'Tools',
        defaultKeys: ['x'],
        perform: (rt) => {
          const s = rt.latest.state;
          rt.latest.updateState({
            ...s,
            primaryColor: s.secondaryColor,
            secondaryColor: s.primaryColor,
            ...(s.inkType === 'shading' ? { shades: [...s.shades].reverse() } : {}),
          });
        },
      },
      {
        id: 'tool.resetColors',
        label: 'Reset Default Colors',
        category: 'Tools',
        defaultKeys: ['d'],
        perform: (rt) => {
          const s = rt.latest.state;
          rt.latest.updateState({
            ...s,
            primaryColor: '#000000',
            secondaryColor: '#ffffff',
          });
        },
      },
      {
        id: 'palette.extractFromSprite',
        label: 'Palette: Create Palette from Sprite',
        category: 'Sprite',
        perform: (rt) => rt.latest.projectActions.extractPaletteFromCurrentSprite?.(),
      },
      {
        id: 'palette.sortHue',
        label: 'Palette: Sort by Hue (OKLCH)',
        category: 'Sprite',
        perform: (rt) => rt.latest.projectActions.sortPalette?.('hue'),
      },
      {
        id: 'palette.sortLightness',
        label: 'Palette: Sort by Lightness (OKLCH)',
        category: 'Sprite',
        perform: (rt) => rt.latest.projectActions.sortPalette?.('lightness'),
      },
      {
        id: 'palette.deduplicate',
        label: 'Palette: Deduplicate Colors',
        category: 'Sprite',
        perform: (rt) => rt.latest.projectActions.deduplicateActivePalette?.(),
      },
      {
        id: 'palette.removeUnused',
        label: 'Palette: Remove Unused Colors',
        category: 'Sprite',
        perform: (rt) => rt.latest.projectActions.removeUnusedPaletteColors?.(),
      },
      {
        id: 'tool.brushSize.increase',
        label: 'Increase Brush Size',
        category: 'Tools',
        defaultKeys: [']'],
        perform: (rt) => {
          const s = rt.latest.state;
          const step = s.brushSize < 10 ? 1 : s.brushSize < 24 ? 2 : 4;
          rt.latest.updateState({
            ...s,
            brushSize: Math.min(MAX_BRUSH_SIZE, s.brushSize + step),
          });
        },
      },
      {
        id: 'tool.brushSize.decrease',
        label: 'Decrease Brush Size',
        category: 'Tools',
        defaultKeys: ['['],
        perform: (rt) => {
          const s = rt.latest.state;
          const step = s.brushSize <= 10 ? 1 : s.brushSize <= 24 ? 2 : 4;
          rt.latest.updateState({
            ...s,
            brushSize: Math.max(MIN_BRUSH_SIZE, s.brushSize - step),
          });
        },
      },
      {
        id: 'tool.brushSize.increaseFast',
        label: 'Increase Brush Size (+5)',
        category: 'Tools',
        defaultKeys: ['shift+]'],
        perform: (rt) => {
          const s = rt.latest.state;
          rt.latest.updateState({
            ...s,
            brushSize: Math.min(MAX_BRUSH_SIZE, s.brushSize + 5),
          });
        },
      },
      {
        id: 'tool.brushSize.decreaseFast',
        label: 'Decrease Brush Size (-5)',
        category: 'Tools',
        defaultKeys: ['shift+['],
        perform: (rt) => {
          const s = rt.latest.state;
          rt.latest.updateState({
            ...s,
            brushSize: Math.max(MIN_BRUSH_SIZE, s.brushSize - 5),
          });
        },
      },
      {
        id: 'tool.resetActive',
        label: 'Reset Active Tool Settings',
        category: 'Tools',
        perform: (rt) => {
          const s = rt.latest.state;
          rt.latest.updateState(resetActiveToolSettings(s));
        },
      },
      {
        id: 'tool.resetAll',
        label: 'Reset All Tool Settings',
        category: 'Tools',
        perform: (rt) => {
          const s = rt.latest.state;
          rt.latest.updateState(resetAllToolSettings(s));
        },
      },
      {
        id: 'tool.toggleLinkBrush',
        label: 'Link Brush Size Across Tools',
        category: 'Tools',
        checked: linkBrushAcrossTools,
        perform: (rt) => {
          const s = rt.latest.state;
          rt.latest.updateState({ ...s, linkBrushAcrossTools: !s.linkBrushAcrossTools });
        },
      },
      {
        id: 'view.zoomIn',
        label: 'Zoom In',
        category: 'View',
        defaultKeys: ['mod+=', 'mod+shift+='],
        perform: (rt) => {
          if (rt.latest.viewportActions) {
            rt.latest.viewportActions.zoomIn();
            return;
          }
          const s = rt.latest.state;
          rt.latest.updateState({ ...s, zoom: Math.min(MAX_ZOOM, s.zoom * 2) });
        },
      },
      {
        id: 'view.zoomOut',
        label: 'Zoom Out',
        category: 'View',
        defaultKeys: ['mod+-'],
        perform: (rt) => {
          if (rt.latest.viewportActions) {
            rt.latest.viewportActions.zoomOut();
            return;
          }
          const s = rt.latest.state;
          rt.latest.updateState({ ...s, zoom: Math.max(MIN_ZOOM, s.zoom / 2) });
        },
      },
      {
        id: 'view.zoomFit',
        label: 'Fit to Screen',
        category: 'View',
        defaultKeys: ['mod+0'],
        perform: (rt) => rt.latest.viewportActions?.zoomFit(),
      },
      {
        id: 'view.zoomSelection',
        label: 'Zoom to Selection',
        category: 'View',
        defaultKeys: ['mod+alt+0'],
        disabled: !hasSelection,
        perform: (rt) => {
          if (!rt.latest.state.selection?.size) return;
          rt.latest.viewportActions?.zoomToSelection();
        },
      },
      {
        id: 'view.zoom100',
        label: 'Actual Pixels (100%)',
        category: 'View',
        defaultKeys: ['mod+1'],
        perform: (rt) => rt.latest.viewportActions?.zoomToLevel(1, true),
      },
      {
        id: 'view.zoom200',
        label: 'Zoom 200%',
        category: 'View',
        defaultKeys: ['mod+2'],
        perform: (rt) => rt.latest.viewportActions?.zoomToLevel(2),
      },
      {
        id: 'view.zoom400',
        label: 'Zoom 400%',
        category: 'View',
        defaultKeys: ['mod+3'],
        perform: (rt) => rt.latest.viewportActions?.zoomToLevel(4),
      },
      {
        id: 'view.integerZoomSnap',
        label: 'Integer Zoom Snap',
        category: 'View',
        checked: overlayIntegerZoomSnap,
        perform: (rt) =>
          updateViewportOverlaySettings((prev) => ({
            ...prev,
            integerZoomSnap: !prev.integerZoomSnap,
          })),
      },
      {
        id: 'app.focusMenubar',
        label: 'Focus Application Menubar',
        category: 'View',
        defaultKeys: ['f10'],
        perform: (rt) => {
          window.dispatchEvent(new CustomEvent(FOCUS_MENUBAR_EVENT));
        },
      },
      {
        id: 'app.commandPalette',
        label: 'Command Palette',
        category: 'View',
        defaultKeys: ['mod+k', 'mod+p', 'f1'],
        perform: (rt) => rt.latest.openCmdPalette(),
      },
    ];

    const resolvedCommands: Command[] = [];
    for (let i = 0; i < rawDefs.length; i++) {
      const def = rawDefs[i];
      const resolvedKeys = resolveCommandChords(def.id, def.defaultKeys, keymapSnapshot);
      const canonicalShortcut = resolvedKeys[0];
      const hotkey = canonicalShortcut ? formatChordForDisplay(canonicalShortcut, isMac) : undefined;
      const keywords = COMMAND_KEYWORDS[def.id] ? [...COMMAND_KEYWORDS[def.id]] : undefined;
      const springLoadTool = SPRING_LOAD_TOOL_BY_COMMAND[def.id];
      const runPerform = def.perform;
      const cmdId = def.id;
      resolvedCommands.push({
        id: cmdId,
        label: def.label,
        category: def.category,
        hotkey,
        canonicalShortcut,
        keys: resolvedKeys.length > 0 ? resolvedKeys : undefined,
        defaultKeys: def.defaultKeys,
        keywords,
        springLoadTool,
        disabled: def.disabled,
        checked: def.checked,
        perform: makePerform(cmdId, runPerform),
      });
    }
    return resolvedCommands;
}

export function useAppCommands({
  state,
  updateState,
  projectActions,
  viewportActions,
  fileSystemActions,
  uiActions,
  openCmdPalette,
  openShortcutsDialog,
  onOpenProject,
}: UseAppCommandsProps): Command[] {
  const overlaySettings = useViewportOverlaySettings();
  const keymapSnapshot = useKeymapSnapshot();
  const recentCommandIds = useRecentCommandIds();
  const isMac = useIsMac();

  const runtimeRef = useRef<CommandRuntime>({
    latest: {
      state,
      updateState,
      projectActions,
      viewportActions,
      fileSystemActions,
      uiActions,
      openCmdPalette,
      openShortcutsDialog,
      onOpenProject,
    },
    lastRectTool: 'rect',
    lastEllipseTool: 'ellipse',
    lastMarqueeTool: 'rect-select',
    lastLassoTool: 'lasso-select',
    commandLookup: new Map(),
  });

  useLayoutEffect(() => {
    runtimeRef.current.latest = {
      state,
      updateState,
      projectActions,
      viewportActions,
      fileSystemActions,
      uiActions,
      openCmdPalette,
      openShortcutsDialog,
      onOpenProject,
    };
  });

  const makePerform = useCallback(
    (cmdId: string, fn: (rt: CommandRuntime) => void) => () => {
      recordCommandExecution(cmdId);
      fn(runtimeRef.current);
    },
    []
  );

  // Extract narrow scalar flags so unrelated state mutations (brush strokes, color picks,
  // frame index scrubs, zoom ticks) keep the commands array referentially stable.
  const canUndo = projectActions.canUndo;
  const canRedo = projectActions.canRedo;
  const soloActive = Boolean(projectActions.soloTargetId);
  const hasSelection = Boolean(state.selection && state.selection.size > 0);
  const hasHiddenLayer = state.layers.some((l) => !l.visible);
  const hasMultiLayerSelection = state.selectedLayerIds.length >= 2;
  const activeLayerAlphaLocked = Boolean(
    state.layers.find((l) => l.id === state.activeLayerId)?.lockAlpha
  );
  const hasGuides = Boolean(state.guides && state.guides.length > 0);
  const hasMultipleFrames = state.frames.length > 1;
  const canDeleteFrames =
    state.frames.length > 1 && state.selectedFrameIndices.length < state.frames.length;
  const { showGrid, onionSkin, tiled, ditheringEnabled, colorMode } = state;
  const linkBrushAcrossTools = Boolean(state.linkBrushAcrossTools);

  const fileTreeVisible = Boolean(uiActions.paneVisibility['file-tree']);
  const paletteVisible = Boolean(uiActions.paneVisibility.palette);
  const layersVisible = Boolean(uiActions.paneVisibility.layers);
  const historyVisible = Boolean(uiActions.paneVisibility.history);
  const timelineVisible = Boolean(uiActions.paneVisibility.timeline);
  const previewVisible = Boolean(uiActions.paneVisibility.preview);
  const workspaceLocked = uiActions.workspaceLocked;
  const uiVisibilityMode = uiActions.uiVisibilityMode;
  const activePresetId = uiActions.activePresetId;
  const lastCommandId = recentCommandIds[0] ?? null;

  const commands = useMemo<Command[]>(() => {
    return buildAppCommands(
      {
        canUndo,
        canRedo,
        soloActive,
        hasSelection,
        hasHiddenLayer,
        hasMultiLayerSelection,
        activeLayerAlphaLocked,
        hasGuides,
        hasMultipleFrames,
        canDeleteFrames,
        showGrid,
        onionSkin,
        tiled,
        ditheringEnabled,
        colorMode,
        linkBrushAcrossTools,
        fileTreeVisible,
        paletteVisible,
        layersVisible,
        historyVisible,
        timelineVisible,
        previewVisible,
        workspaceLocked,
        uiVisibilityMode,
        activePresetId,
        overlayShowRulers: overlaySettings.showRulers,
        overlayShowGuides: overlaySettings.showGuides,
        overlayLockGuides: overlaySettings.lockGuides,
        overlayShowTileGrid: overlaySettings.showTileGrid,
        overlayShowSlices: overlaySettings.showSlices,
        overlayIntegerZoomSnap: overlaySettings.integerZoomSnap,
        keymapSnapshot,
        isMac,
        lastCommandId,
      },
      makePerform
    );
  }, [
    canUndo,
    canRedo,
    soloActive,
    hasSelection,
    hasHiddenLayer,
    hasMultiLayerSelection,
    activeLayerAlphaLocked,
    hasGuides,
    hasMultipleFrames,
    canDeleteFrames,
    showGrid,
    onionSkin,
    tiled,
    ditheringEnabled,
    colorMode,
    linkBrushAcrossTools,
    fileTreeVisible,
    paletteVisible,
    layersVisible,
    historyVisible,
    timelineVisible,
    previewVisible,
    workspaceLocked,
    uiVisibilityMode,
    activePresetId,
    overlaySettings.showRulers,
    overlaySettings.showGuides,
    overlaySettings.lockGuides,
    overlaySettings.showTileGrid,
    overlaySettings.showSlices,
    overlaySettings.integerZoomSnap,
    keymapSnapshot,
    isMac,
    lastCommandId,
    makePerform,
  ]);

  useLayoutEffect(() => {
    const map = new Map<string, Command>();
    for (const cmd of commands) {
      map.set(cmd.id, cmd);
    }
    runtimeRef.current.commandLookup = map;
  }, [commands]);

  return commands;
}
