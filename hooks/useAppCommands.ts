import { useLayoutEffect, useMemo, useRef } from 'react';
import { Command, ProjectState, ToolType, ColorMode, FrameTag, Layer } from '../types';
import { MIN_BRUSH_SIZE, MAX_BRUSH_SIZE, MIN_ZOOM, MAX_ZOOM } from '../constants';
import { SelectionMask } from '../utils';
import { TIMELINE_PLAYBACK_TOGGLE_EVENT } from '../components/Timeline';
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
    closeProject: (id: string) => void;
    switchTab: (dir: 'next' | 'prev') => void;
    setColorMode: (mode: ColorMode) => void;
    openResizeDialog: () => void;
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

interface RawCommandDef {
  id: string;
  label: string;
  category: Command['category'];
  defaultKeys?: string[];
  perform: () => void;
  disabled?: boolean;
  checked?: boolean;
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

  const lastRectTool = useRef<ToolType>('rect');
  const lastEllipseTool = useRef<ToolType>('ellipse');
  const lastMarqueeTool = useRef<ToolType>('rect-select');
  const lastLassoTool = useRef<ToolType>('lasso-select');
  const commandLookupRef = useRef<Map<string, Command>>(new Map());

  const latestRef = useRef({
    state,
    updateState,
    projectActions,
    viewportActions,
    fileSystemActions,
    uiActions,
    openCmdPalette,
    openShortcutsDialog,
    onOpenProject,
  });

  useLayoutEffect(() => {
    latestRef.current = {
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
    const rawDefs: RawCommandDef[] = [
      {
        id: 'file.new',
        label: 'New Project...',
        category: 'File',
        defaultKeys: ['alt+t'],
        perform: () => latestRef.current.projectActions.createProject(),
      },
      {
        id: 'file.open',
        label: 'Open File...',
        category: 'File',
        defaultKeys: ['mod+o'],
        perform: () => latestRef.current.onOpenProject(),
      },
      {
        id: 'file.openFolder',
        label: 'Open Folder...',
        category: 'File',
        defaultKeys: ['mod+shift+o'],
        perform: () => {
          latestRef.current.uiActions.toggleFileTree();
          latestRef.current.fileSystemActions.openFolder();
        },
      },
      {
        id: 'file.save',
        label: 'Save Project',
        category: 'File',
        defaultKeys: ['mod+s'],
        perform: () => latestRef.current.projectActions.saveProject(),
      },
      {
        id: 'file.saveAs',
        label: 'Save As...',
        category: 'File',
        defaultKeys: ['mod+shift+s'],
        perform: () => latestRef.current.projectActions.saveProjectAs(),
      },
      {
        id: 'file.close',
        label: 'Close Project',
        category: 'File',
        defaultKeys: ['alt+w'],
        perform: () => latestRef.current.projectActions.closeProject(latestRef.current.state.id),
      },
      {
        id: 'file.export',
        label: 'Export Frame (PNG)...',
        category: 'File',
        defaultKeys: ['shift+e'],
        perform: () => latestRef.current.projectActions.downloadImage(),
      },
      {
        id: 'file.exportGif',
        label: 'Export Animated GIF...',
        category: 'File',
        defaultKeys: ['mod+e'],
        perform: () => {
          const pa = latestRef.current.projectActions;
          if (pa.downloadGif) pa.downloadGif();
          else pa.downloadImage();
        },
      },
      {
        id: 'file.exportSpritesheet',
        label: 'Export Sprite Sheet...',
        category: 'File',
        perform: () => latestRef.current.projectActions.downloadSpriteSheet(),
      },
      {
        id: 'view.nextTab',
        label: 'Next Tab',
        category: 'View',
        defaultKeys: ['ctrl+tab'],
        perform: () => latestRef.current.projectActions.switchTab('next'),
      },
      {
        id: 'view.prevTab',
        label: 'Previous Tab',
        category: 'View',
        defaultKeys: ['ctrl+shift+tab'],
        perform: () => latestRef.current.projectActions.switchTab('prev'),
      },
      {
        id: 'view.fileTree',
        label: 'Files Panel',
        category: 'View',
        defaultKeys: ['mod+b'],
        perform: () => latestRef.current.uiActions.toggleFileTree(),
        checked: fileTreeVisible,
      },
      {
        id: 'view.palette',
        label: 'Palette Panel',
        category: 'View',
        perform: () => latestRef.current.uiActions.togglePalette(),
        checked: paletteVisible,
      },
      {
        id: 'view.layers',
        label: 'Layers Panel',
        category: 'View',
        perform: () => latestRef.current.uiActions.toggleLayers(),
        checked: layersVisible,
      },
      {
        id: 'view.history',
        label: 'History Panel',
        category: 'View',
        perform: () => latestRef.current.uiActions.toggleHistory(),
        checked: historyVisible,
      },
      {
        id: 'view.timeline',
        label: 'Timeline Panel',
        category: 'View',
        perform: () => latestRef.current.uiActions.toggleTimeline(),
        checked: timelineVisible,
      },
      {
        id: 'view.preview',
        label: 'Preview Panel',
        category: 'View',
        perform: () => latestRef.current.uiActions.togglePreview(),
        checked: previewVisible,
      },
      {
        id: 'view.toggleStudioUi',
        label: 'Hide All Studio UI',
        category: 'View',
        defaultKeys: ['tab'],
        perform: () => latestRef.current.uiActions.toggleCanvasOnlyUi(),
        checked: uiVisibilityMode === 'canvas-only',
      },
      {
        id: 'view.togglePanelsOnly',
        label: 'Hide Side & Bottom Panels',
        category: 'View',
        defaultKeys: ['shift+tab'],
        perform: () => latestRef.current.uiActions.toggleDocksOnlyUi(),
        checked: uiVisibilityMode === 'no-docks',
      },
      {
        id: 'view.lockWorkspace',
        label: 'Lock Workspace',
        category: 'View',
        perform: () => latestRef.current.uiActions.toggleWorkspaceLocked(),
        checked: workspaceLocked,
      },
      {
        id: 'view.resetWorkspace',
        label: 'Reset Workspace Layout',
        category: 'View',
        perform: () => latestRef.current.uiActions.resetWorkspace(),
      },
      ...BUILT_IN_PRESETS.map((preset) => ({
        id: `workspace.preset.${preset.id}`,
        label: `Workspace: ${preset.name}`,
        category: 'View' as const,
        perform: () => latestRef.current.uiActions.applyPreset(preset.id),
        checked: activePresetId === preset.id,
      })),
      {
        id: 'edit.undo',
        label: 'Undo',
        category: 'Edit',
        defaultKeys: ['mod+z'],
        perform: () => latestRef.current.projectActions.undo(),
        disabled: !canUndo,
      },
      {
        id: 'edit.redo',
        label: 'Redo',
        category: 'Edit',
        defaultKeys: ['mod+y', 'mod+shift+z'],
        perform: () => latestRef.current.projectActions.redo(),
        disabled: !canRedo,
      },
      {
        id: 'history.snapshot',
        label: 'Create History Snapshot',
        category: 'Edit',
        perform: () => latestRef.current.projectActions.createSnapshot?.(),
      },
      {
        id: 'history.jumpSaved',
        label: 'Jump to Last Saved State',
        category: 'Edit',
        perform: () => latestRef.current.projectActions.jumpToLastSaved?.(),
      },
      {
        id: 'history.purgeFuture',
        label: 'Purge Undone History Steps',
        category: 'Edit',
        perform: () => latestRef.current.projectActions.purgeFutureHistory?.(),
        disabled: !canRedo,
      },
      {
        id: 'history.clear',
        label: 'Clear History Stack',
        category: 'Edit',
        perform: () => latestRef.current.projectActions.clearHistory?.(),
        disabled: !canUndo && !canRedo,
      },
      {
        id: 'edit.cut',
        label: 'Cut',
        category: 'Edit',
        defaultKeys: ['mod+x'],
        perform: () => latestRef.current.projectActions.cutSelection?.(),
      },
      {
        id: 'edit.copy',
        label: 'Copy',
        category: 'Edit',
        defaultKeys: ['mod+c'],
        perform: () => latestRef.current.projectActions.copySelection?.(),
      },
      {
        id: 'edit.paste',
        label: 'Paste',
        category: 'Edit',
        defaultKeys: ['mod+v'],
        perform: () => latestRef.current.projectActions.pasteSelection?.(),
      },
      {
        id: 'edit.flipH',
        label: 'Flip Horizontal',
        category: 'Edit',
        defaultKeys: ['shift+h'],
        perform: () => latestRef.current.projectActions.flipPixels('h'),
      },
      {
        id: 'edit.flipV',
        label: 'Flip Vertical',
        category: 'Edit',
        defaultKeys: ['shift+v'],
        perform: () => latestRef.current.projectActions.flipPixels('v'),
      },
      {
        id: 'edit.rotate90cw',
        label: 'Rotate 90° CW',
        category: 'Edit',
        perform: () => latestRef.current.projectActions.rotate90?.('cw'),
      },
      {
        id: 'edit.rotate90ccw',
        label: 'Rotate 90° CCW',
        category: 'Edit',
        perform: () => latestRef.current.projectActions.rotate90?.('ccw'),
      },
      {
        id: 'edit.clearEdit',
        label: 'Clear Selection',
        category: 'Edit',
        defaultKeys: ['delete', 'backspace'],
        perform: () => latestRef.current.projectActions.clearSelection(),
        disabled: !hasSelection,
      },
      {
        id: 'fx.outline',
        label: 'Outline...',
        category: 'Edit',
        defaultKeys: ['shift+o'],
        perform: () => {
          const pa = latestRef.current.projectActions;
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
        perform: () => {
          const targetId = getLastExecutedCommandId();
          if (!targetId) return;
          const cmd = commandLookupRef.current.get(targetId);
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
        perform: () => latestRef.current.openShortcutsDialog?.(),
      },
      {
        id: 'select.all',
        label: 'Select All',
        category: 'Select',
        defaultKeys: ['mod+a'],
        perform: () => {
          const s = latestRef.current.state;
          const all = SelectionMask.full(s.width, s.height);
          latestRef.current.updateState({ ...s, selection: all }, { action: 'Select All' });
        },
      },
      {
        id: 'select.none',
        label: 'Deselect',
        category: 'Select',
        defaultKeys: ['mod+d'],
        perform: () =>
          latestRef.current.updateState(
            { ...latestRef.current.state, selection: null },
            { action: 'Deselect' }
          ),
      },
      {
        id: 'select.invert',
        label: 'Invert Selection',
        category: 'Select',
        defaultKeys: ['mod+shift+i'],
        perform: () => {
          const s = latestRef.current.state;
          const nextSel = s.selection
            ? s.selection.invert()
            : SelectionMask.full(s.width, s.height);
          latestRef.current.updateState(
            { ...s, selection: nextSel.size > 0 ? nextSel : null },
            { action: 'Invert Selection' }
          );
        },
      },
      {
        id: 'select.layerPixels',
        label: 'Select Layer Pixels',
        category: 'Select',
        perform: () => latestRef.current.projectActions.selectLayerPixels?.(),
      },
      {
        id: 'select.expand',
        label: 'Expand Selection (+1px)',
        category: 'Select',
        perform: () => latestRef.current.projectActions.expandSelection?.(1),
        disabled: !hasSelection,
      },
      {
        id: 'select.contract',
        label: 'Contract Selection (-1px)',
        category: 'Select',
        perform: () => latestRef.current.projectActions.contractSelection?.(1),
        disabled: !hasSelection,
      },
      {
        id: 'select.stroke',
        label: 'Stroke Selection',
        category: 'Select',
        perform: () => latestRef.current.projectActions.strokeSelection(),
        disabled: !hasSelection,
      },
      {
        id: 'view.rulers',
        label: 'Show Rulers',
        category: 'View',
        defaultKeys: ['mod+r'],
        perform: () =>
          updateViewportOverlaySettings((prev) => ({ ...prev, showRulers: !prev.showRulers })),
        checked: overlaySettings.showRulers,
      },
      {
        id: 'view.guides',
        label: 'Show Guides',
        category: 'View',
        defaultKeys: ['mod+;'],
        perform: () =>
          updateViewportOverlaySettings((prev) => ({ ...prev, showGuides: !prev.showGuides })),
        checked: overlaySettings.showGuides,
      },
      {
        id: 'view.lockGuides',
        label: 'Lock Guides',
        category: 'View',
        defaultKeys: ['mod+alt+;'],
        perform: () =>
          updateViewportOverlaySettings((prev) => ({ ...prev, lockGuides: !prev.lockGuides })),
        checked: overlaySettings.lockGuides,
      },
      {
        id: 'view.newGuide',
        label: 'New Guide...',
        category: 'View',
        perform: () => latestRef.current.projectActions.openGuideDialog?.({ mode: 'single' }),
      },
      {
        id: 'view.guideLayout',
        label: 'New Guide Layout...',
        category: 'View',
        perform: () => latestRef.current.projectActions.openGuideDialog?.({ mode: 'layout' }),
      },
      {
        id: 'view.clearGuides',
        label: 'Clear All Guides',
        category: 'View',
        disabled: !hasGuides || overlaySettings.lockGuides,
        perform: () => {
          if (!latestRef.current.state.guides?.length) return;
          latestRef.current.projectActions.updateGuides?.([], 'Clear All Guides');
        },
      },
      {
        id: 'view.grid',
        label: 'Pixel Grid',
        category: 'View',
        defaultKeys: ['shift+g'],
        perform: () => {
          const s = latestRef.current.state;
          latestRef.current.updateState({ ...s, showGrid: !s.showGrid });
        },
        checked: showGrid,
      },
      {
        id: 'view.tileGrid',
        label: 'Tile Grid',
        category: 'View',
        defaultKeys: ["mod+'"],
        perform: () =>
          updateViewportOverlaySettings((prev) => ({ ...prev, showTileGrid: !prev.showTileGrid })),
        checked: overlaySettings.showTileGrid,
      },
      {
        id: 'view.slicesOverlay',
        label: 'Slices Overlay',
        category: 'View',
        perform: () =>
          updateViewportOverlaySettings((prev) => ({ ...prev, showSlices: !prev.showSlices })),
        checked: overlaySettings.showSlices,
      },
      {
        id: 'view.onion',
        label: 'Toggle Onion Skin',
        category: 'View',
        defaultKeys: ['alt+o'],
        perform: () => {
          const s = latestRef.current.state;
          latestRef.current.updateState({ ...s, onionSkin: !s.onionSkin });
        },
        checked: onionSkin,
      },
      {
        id: 'view.tiled',
        label: 'Tiled View',
        category: 'View',
        defaultKeys: ['t'],
        perform: () => {
          const s = latestRef.current.state;
          latestRef.current.updateState({ ...s, tiled: !s.tiled });
        },
        checked: tiled,
      },
      {
        id: 'view.referenceImage',
        label: 'Reference Image...',
        category: 'View',
        defaultKeys: ['alt+r'],
        perform: () => latestRef.current.projectActions.openReferenceImageDialog(),
      },
      {
        id: 'layer.new',
        label: 'New Layer',
        category: 'Layer',
        defaultKeys: ['shift+n'],
        perform: () => latestRef.current.projectActions.addLayer(),
      },
      {
        id: 'layer.newGroup',
        label: 'New Layer Group',
        category: 'Layer',
        perform: () => latestRef.current.projectActions.addGroupLayer?.(),
      },
      {
        id: 'layer.duplicate',
        label: 'Duplicate Layer(s)',
        category: 'Layer',
        defaultKeys: ['mod+j'],
        perform: () => {
          const s = latestRef.current.state;
          const actions = latestRef.current.projectActions;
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
        perform: () => latestRef.current.projectActions.groupSelectedLayers?.(),
      },
      {
        id: 'layer.ungroupSelected',
        label: 'Ungroup Layers',
        category: 'Layer',
        defaultKeys: ['mod+shift+g'],
        perform: () => latestRef.current.projectActions.ungroupSelectedLayers?.(),
      },
      {
        id: 'layer.toggleCollapseAll',
        label: 'Collapse / Expand All Groups',
        category: 'Layer',
        perform: () => latestRef.current.projectActions.toggleCollapseAllGroups?.(),
      },
      {
        id: 'layer.toggleAlphaLock',
        label: 'Lock Transparent Pixels',
        category: 'Layer',
        defaultKeys: ['/'],
        perform: () => latestRef.current.projectActions.toggleAlphaLock?.(),
        checked: activeLayerAlphaLocked,
      },
      {
        id: 'layer.showAll',
        label: 'Show All Layers',
        category: 'Layer',
        perform: () => latestRef.current.projectActions.showAllLayers?.(),
        disabled: !hasHiddenLayer,
      },
      {
        id: 'layer.mergeDown',
        label: 'Merge Down',
        category: 'Layer',
        defaultKeys: ['mod+m'],
        perform: () => latestRef.current.projectActions.mergeDown?.(),
      },
      {
        id: 'layer.mergeSelected',
        label: 'Merge Selected Layers',
        category: 'Layer',
        defaultKeys: ['mod+shift+m'],
        perform: () => latestRef.current.projectActions.mergeSelectedLayers?.(),
        disabled: !hasMultiLayerSelection,
      },
      {
        id: 'layer.mergeVisible',
        label: 'Merge Visible',
        category: 'Layer',
        defaultKeys: ['mod+shift+e'],
        perform: () => latestRef.current.projectActions.mergeVisibleLayers?.(),
      },
      {
        id: 'layer.stampVisible',
        label: 'Stamp Visible to New Layer',
        category: 'Layer',
        defaultKeys: ['mod+alt+shift+e'],
        perform: () => latestRef.current.projectActions.stampVisibleLayer?.(),
      },
      {
        id: 'layer.flatten',
        label: 'Flatten Image',
        category: 'Layer',
        perform: () => latestRef.current.projectActions.flattenImage?.(),
      },
      {
        id: 'layer.moveUp',
        label: 'Move Layer Up',
        category: 'Layer',
        defaultKeys: ['mod+]'],
        perform: () => latestRef.current.projectActions.moveLayerInStack?.('up'),
      },
      {
        id: 'layer.moveDown',
        label: 'Move Layer Down',
        category: 'Layer',
        defaultKeys: ['mod+['],
        perform: () => latestRef.current.projectActions.moveLayerInStack?.('down'),
      },
      {
        id: 'layer.moveTop',
        label: 'Bring Layer to Top',
        category: 'Layer',
        defaultKeys: ['mod+shift+]'],
        perform: () => latestRef.current.projectActions.moveLayerInStack?.('top'),
      },
      {
        id: 'layer.moveBottom',
        label: 'Send Layer to Bottom',
        category: 'Layer',
        defaultKeys: ['mod+shift+['],
        perform: () => latestRef.current.projectActions.moveLayerInStack?.('bottom'),
      },
      {
        id: 'layer.selectAbove',
        label: 'Select Layer Above',
        category: 'Layer',
        defaultKeys: ['alt+]'],
        perform: () => latestRef.current.projectActions.selectAdjacentLayer?.('up', false),
      },
      {
        id: 'layer.selectBelow',
        label: 'Select Layer Below',
        category: 'Layer',
        defaultKeys: ['alt+['],
        perform: () => latestRef.current.projectActions.selectAdjacentLayer?.('down', false),
      },
      {
        id: 'layer.extendSelectAbove',
        label: 'Extend Layer Selection Above',
        category: 'Layer',
        defaultKeys: ['alt+shift+]'],
        perform: () => latestRef.current.projectActions.selectAdjacentLayer?.('up', true),
      },
      {
        id: 'layer.extendSelectBelow',
        label: 'Extend Layer Selection Below',
        category: 'Layer',
        defaultKeys: ['alt+shift+['],
        perform: () => latestRef.current.projectActions.selectAdjacentLayer?.('down', true),
      },
      {
        id: 'layer.nextBlendMode',
        label: 'Next Layer Blend Mode',
        category: 'Layer',
        defaultKeys: ['shift+='],
        perform: () => latestRef.current.projectActions.cycleBlendMode?.(1),
      },
      {
        id: 'layer.prevBlendMode',
        label: 'Previous Layer Blend Mode',
        category: 'Layer',
        defaultKeys: ['shift+-'],
        perform: () => latestRef.current.projectActions.cycleBlendMode?.(-1),
      },
      {
        id: 'layer.restoreSolo',
        label: 'Restore Visibility (Unsolo)',
        category: 'Layer',
        perform: () => latestRef.current.projectActions.restoreSolo?.(),
        disabled: !soloActive,
      },
      {
        id: 'layer.clear',
        label: 'Clear Active Layer',
        category: 'Layer',
        perform: () => latestRef.current.projectActions.clearLayer?.(),
      },
      {
        id: 'layer.centerContent',
        label: 'Center Content',
        category: 'Layer',
        perform: () => latestRef.current.projectActions.centerContent(),
      },
      {
        id: 'layer.properties',
        label: 'Layer Properties...',
        category: 'Layer',
        perform: () => latestRef.current.projectActions.openLayerPropertiesDialog?.(),
      },
      {
        id: 'frame.new',
        label: 'New Empty Frame',
        category: 'Sprite',
        defaultKeys: ['alt+n'],
        perform: () => latestRef.current.projectActions.addFrame(),
      },
      {
        id: 'frame.duplicate',
        label: 'Duplicate Frame',
        category: 'Sprite',
        defaultKeys: ['alt+d'],
        perform: () => latestRef.current.projectActions.duplicateFrame(),
      },
      {
        id: 'frame.prev',
        label: 'Previous Frame',
        category: 'Sprite',
        defaultKeys: [','],
        perform: () => {
          const s = latestRef.current.state;
          if (s.frames.length <= 1) return;
          const nextIdx = (s.activeFrameIndex - 1 + s.frames.length) % s.frames.length;
          latestRef.current.updateState({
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
        perform: () => {
          const s = latestRef.current.state;
          if (s.frames.length <= 1) return;
          const nextIdx = (s.activeFrameIndex + 1) % s.frames.length;
          latestRef.current.updateState({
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
        perform: () => {
          window.dispatchEvent(new CustomEvent(TIMELINE_PLAYBACK_TOGGLE_EVENT));
        },
        disabled: !hasMultipleFrames,
      },
      {
        id: 'frame.reverse',
        label: 'Reverse Frames',
        category: 'Sprite',
        perform: () => latestRef.current.projectActions.reverseSelectedFrames?.(),
        disabled: !hasMultipleFrames,
      },
      {
        id: 'frame.delete',
        label: 'Delete Selected Frames',
        category: 'Sprite',
        perform: () => latestRef.current.projectActions.deleteSelectedFrames?.(),
        disabled: !canDeleteFrames,
      },
      {
        id: 'sprite.tween',
        label: 'Interpolate (Tween)',
        category: 'Sprite',
        defaultKeys: ['alt+i'],
        perform: () => latestRef.current.projectActions.tweenFrames(),
      },
      {
        id: 'sprite.dithering',
        label: 'Toggle Dithering',
        category: 'Sprite',
        perform: () => {
          const s = latestRef.current.state;
          latestRef.current.updateState({ ...s, ditheringEnabled: !s.ditheringEnabled });
        },
        checked: ditheringEnabled,
      },
      {
        id: 'sprite.modeIndexed',
        label: 'Color Mode: Indexed',
        category: 'Sprite',
        perform: () => latestRef.current.projectActions.setColorMode('indexed'),
        checked: colorMode === 'indexed',
      },
      {
        id: 'sprite.modeRGBA',
        label: 'Color Mode: RGBA',
        category: 'Sprite',
        perform: () => latestRef.current.projectActions.setColorMode('rgba'),
        checked: colorMode === 'rgba',
      },
      {
        id: 'sprite.resize',
        label: 'Canvas Size...',
        category: 'Sprite',
        defaultKeys: ['alt+c'],
        perform: () => latestRef.current.projectActions.openResizeDialog(),
      },
      {
        id: 'sprite.properties',
        label: 'Sprite Properties...',
        category: 'Sprite',
        perform: () => latestRef.current.projectActions.openSpritePropertiesDialog?.(),
      },
      {
        id: 'sprite.slices',
        label: 'Slice Manager...',
        category: 'Sprite',
        perform: () => latestRef.current.projectActions.openSlicesDialog?.(),
      },
      {
        id: 'sprite.newTag',
        label: 'New Animation Tag...',
        category: 'Sprite',
        defaultKeys: ['alt+m'],
        perform: () => latestRef.current.projectActions.openTagPropertiesDialog?.(),
      },
      {
        id: 'sprite.cropInteractive',
        label: 'Crop Canvas...',
        category: 'Sprite',
        perform: () => latestRef.current.updateState({ ...latestRef.current.state, tool: 'crop' }),
      },
      {
        id: 'sprite.crop',
        label: 'Crop to Selection',
        category: 'Sprite',
        perform: () => latestRef.current.projectActions.cropCanvas(),
        disabled: !hasSelection,
      },
      {
        id: 'sprite.trim',
        label: 'Trim Transparent Pixels',
        category: 'Sprite',
        perform: () => latestRef.current.projectActions.trimTransparentPixels?.(),
      },
      {
        id: 'tool.pencil',
        label: 'Pencil Tool',
        category: 'Tools',
        defaultKeys: ['b'],
        perform: () => latestRef.current.updateState({ ...latestRef.current.state, tool: 'pencil' }),
      },
      {
        id: 'tool.line',
        label: 'Line Tool',
        category: 'Tools',
        defaultKeys: ['l'],
        perform: () => latestRef.current.updateState({ ...latestRef.current.state, tool: 'line' }),
      },
      {
        id: 'tool.rect_toggle',
        label: 'Rectangle Tool',
        category: 'Tools',
        defaultKeys: ['u'],
        perform: () => {
          const s = latestRef.current.state;
          if (s.tool === 'rect') {
            lastRectTool.current = 'filled-rect';
            latestRef.current.updateState({ ...s, tool: 'filled-rect' });
          } else if (s.tool === 'filled-rect') {
            lastRectTool.current = 'rect';
            latestRef.current.updateState({ ...s, tool: 'rect' });
          } else {
            latestRef.current.updateState({ ...s, tool: lastRectTool.current });
          }
        },
      },
      {
        id: 'tool.ellipse_toggle',
        label: 'Ellipse Tool',
        category: 'Tools',
        defaultKeys: ['shift+u'],
        perform: () => {
          const s = latestRef.current.state;
          if (s.tool === 'ellipse') {
            lastEllipseTool.current = 'filled-ellipse';
            latestRef.current.updateState({ ...s, tool: 'filled-ellipse' });
          } else if (s.tool === 'filled-ellipse') {
            lastEllipseTool.current = 'ellipse';
            latestRef.current.updateState({ ...s, tool: 'ellipse' });
          } else {
            latestRef.current.updateState({ ...s, tool: lastEllipseTool.current });
          }
        },
      },
      {
        id: 'tool.smudge',
        label: 'Smudge / Push Tool',
        category: 'Tools',
        defaultKeys: ['s'],
        perform: () => latestRef.current.updateState({ ...latestRef.current.state, tool: 'smudge' }),
      },
      {
        id: 'tool.blur',
        label: 'Blur Tool',
        category: 'Tools',
        defaultKeys: ['r'],
        perform: () => latestRef.current.updateState({ ...latestRef.current.state, tool: 'blur' }),
      },
      {
        id: 'tool.sharpen',
        label: 'Sharpen Tool',
        category: 'Tools',
        defaultKeys: ['shift+r'],
        perform: () => latestRef.current.updateState({ ...latestRef.current.state, tool: 'sharpen' }),
      },
      {
        id: 'tool.eraser',
        label: 'Eraser Tool',
        category: 'Tools',
        defaultKeys: ['e'],
        perform: () => latestRef.current.updateState({ ...latestRef.current.state, tool: 'eraser' }),
      },
      {
        id: 'tool.fill',
        label: 'Fill Bucket',
        category: 'Tools',
        defaultKeys: ['g'],
        perform: () => latestRef.current.updateState({ ...latestRef.current.state, tool: 'bucket' }),
      },
      {
        id: 'tool.color_replace',
        label: 'Color Replace Tool',
        category: 'Tools',
        defaultKeys: ['shift+c'],
        perform: () =>
          latestRef.current.updateState({ ...latestRef.current.state, tool: 'color-replace' }),
      },
      {
        id: 'tool.picker',
        label: 'Color Picker',
        category: 'Tools',
        defaultKeys: ['i'],
        perform: () =>
          latestRef.current.updateState({ ...latestRef.current.state, tool: 'eyedropper' }),
      },
      {
        id: 'tool.move',
        label: 'Move Tool',
        category: 'Tools',
        defaultKeys: ['v'],
        perform: () => latestRef.current.updateState({ ...latestRef.current.state, tool: 'move' }),
      },
      {
        id: 'tool.crop',
        label: 'Crop Tool',
        category: 'Tools',
        defaultKeys: ['c'],
        perform: () => latestRef.current.updateState({ ...latestRef.current.state, tool: 'crop' }),
      },
      {
        id: 'tool.select.rect',
        label: 'Marquee Select (Rect / Ellipse)',
        category: 'Select',
        defaultKeys: ['m', 'shift+m'],
        perform: () => {
          const s = latestRef.current.state;
          if (s.tool === 'rect-select') {
            lastMarqueeTool.current = 'ellipse-select';
            latestRef.current.updateState({ ...s, tool: 'ellipse-select' });
          } else if (s.tool === 'ellipse-select') {
            lastMarqueeTool.current = 'rect-select';
            latestRef.current.updateState({ ...s, tool: 'rect-select' });
          } else {
            latestRef.current.updateState({ ...s, tool: lastMarqueeTool.current });
          }
        },
      },
      {
        id: 'tool.select.lasso',
        label: 'Lasso Select (Free / Poly)',
        category: 'Select',
        defaultKeys: ['q', 'shift+q'],
        perform: () => {
          const s = latestRef.current.state;
          if (s.tool === 'lasso-select') {
            lastLassoTool.current = 'poly-lasso-select';
            latestRef.current.updateState({ ...s, tool: 'poly-lasso-select' });
          } else if (s.tool === 'poly-lasso-select') {
            lastLassoTool.current = 'lasso-select';
            latestRef.current.updateState({ ...s, tool: 'lasso-select' });
          } else {
            latestRef.current.updateState({ ...s, tool: lastLassoTool.current });
          }
        },
      },
      {
        id: 'tool.select.wand',
        label: 'Magic Wand',
        category: 'Select',
        defaultKeys: ['w'],
        perform: () =>
          latestRef.current.updateState({ ...latestRef.current.state, tool: 'magic-wand' }),
      },
      {
        id: 'tool.swapColors',
        label: 'Swap Primary & Secondary Colors',
        category: 'Tools',
        defaultKeys: ['x'],
        perform: () => {
          const s = latestRef.current.state;
          latestRef.current.updateState({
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
        perform: () => {
          const s = latestRef.current.state;
          latestRef.current.updateState({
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
        perform: () => latestRef.current.projectActions.extractPaletteFromCurrentSprite?.(),
      },
      {
        id: 'palette.sortHue',
        label: 'Palette: Sort by Hue (OKLCH)',
        category: 'Sprite',
        perform: () => latestRef.current.projectActions.sortPalette?.('hue'),
      },
      {
        id: 'palette.sortLightness',
        label: 'Palette: Sort by Lightness (OKLCH)',
        category: 'Sprite',
        perform: () => latestRef.current.projectActions.sortPalette?.('lightness'),
      },
      {
        id: 'palette.deduplicate',
        label: 'Palette: Deduplicate Colors',
        category: 'Sprite',
        perform: () => latestRef.current.projectActions.deduplicateActivePalette?.(),
      },
      {
        id: 'palette.removeUnused',
        label: 'Palette: Remove Unused Colors',
        category: 'Sprite',
        perform: () => latestRef.current.projectActions.removeUnusedPaletteColors?.(),
      },
      {
        id: 'tool.brushSize.increase',
        label: 'Increase Brush Size',
        category: 'Tools',
        defaultKeys: [']'],
        perform: () => {
          const s = latestRef.current.state;
          const step = s.brushSize < 10 ? 1 : s.brushSize < 24 ? 2 : 4;
          latestRef.current.updateState({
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
        perform: () => {
          const s = latestRef.current.state;
          const step = s.brushSize <= 10 ? 1 : s.brushSize <= 24 ? 2 : 4;
          latestRef.current.updateState({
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
        perform: () => {
          const s = latestRef.current.state;
          latestRef.current.updateState({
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
        perform: () => {
          const s = latestRef.current.state;
          latestRef.current.updateState({
            ...s,
            brushSize: Math.max(MIN_BRUSH_SIZE, s.brushSize - 5),
          });
        },
      },
      {
        id: 'tool.resetActive',
        label: 'Reset Active Tool Settings',
        category: 'Tools',
        perform: () => {
          const s = latestRef.current.state;
          latestRef.current.updateState(resetActiveToolSettings(s));
        },
      },
      {
        id: 'tool.resetAll',
        label: 'Reset All Tool Settings',
        category: 'Tools',
        perform: () => {
          const s = latestRef.current.state;
          latestRef.current.updateState(resetAllToolSettings(s));
        },
      },
      {
        id: 'tool.toggleLinkBrush',
        label: 'Link Brush Size Across Tools',
        category: 'Tools',
        checked: linkBrushAcrossTools,
        perform: () => {
          const s = latestRef.current.state;
          latestRef.current.updateState({ ...s, linkBrushAcrossTools: !s.linkBrushAcrossTools });
        },
      },
      {
        id: 'view.zoomIn',
        label: 'Zoom In',
        category: 'View',
        defaultKeys: ['mod+=', 'mod+shift+='],
        perform: () => {
          if (latestRef.current.viewportActions) {
            latestRef.current.viewportActions.zoomIn();
            return;
          }
          const s = latestRef.current.state;
          latestRef.current.updateState({ ...s, zoom: Math.min(MAX_ZOOM, s.zoom * 2) });
        },
      },
      {
        id: 'view.zoomOut',
        label: 'Zoom Out',
        category: 'View',
        defaultKeys: ['mod+-'],
        perform: () => {
          if (latestRef.current.viewportActions) {
            latestRef.current.viewportActions.zoomOut();
            return;
          }
          const s = latestRef.current.state;
          latestRef.current.updateState({ ...s, zoom: Math.max(MIN_ZOOM, s.zoom / 2) });
        },
      },
      {
        id: 'view.zoomFit',
        label: 'Fit to Screen',
        category: 'View',
        defaultKeys: ['mod+0'],
        perform: () => latestRef.current.viewportActions?.zoomFit(),
      },
      {
        id: 'view.zoomSelection',
        label: 'Zoom to Selection',
        category: 'View',
        defaultKeys: ['mod+alt+0'],
        disabled: !hasSelection,
        perform: () => {
          if (!latestRef.current.state.selection?.size) return;
          latestRef.current.viewportActions?.zoomToSelection();
        },
      },
      {
        id: 'view.zoom100',
        label: 'Actual Pixels (100%)',
        category: 'View',
        defaultKeys: ['mod+1'],
        perform: () => latestRef.current.viewportActions?.zoomToLevel(1, true),
      },
      {
        id: 'view.zoom200',
        label: 'Zoom 200%',
        category: 'View',
        defaultKeys: ['mod+2'],
        perform: () => latestRef.current.viewportActions?.zoomToLevel(2),
      },
      {
        id: 'view.zoom400',
        label: 'Zoom 400%',
        category: 'View',
        defaultKeys: ['mod+3'],
        perform: () => latestRef.current.viewportActions?.zoomToLevel(4),
      },
      {
        id: 'view.integerZoomSnap',
        label: 'Integer Zoom Snap',
        category: 'View',
        checked: overlaySettings.integerZoomSnap,
        perform: () =>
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
        perform: () => {
          window.dispatchEvent(new CustomEvent(FOCUS_MENUBAR_EVENT));
        },
      },
      {
        id: 'app.commandPalette',
        label: 'Command Palette',
        category: 'View',
        defaultKeys: ['mod+k', 'mod+p', 'f1'],
        perform: () => latestRef.current.openCmdPalette(),
      },
    ];

    return rawDefs.map((def): Command => {
      const resolvedKeys = resolveCommandChords(def.id, def.defaultKeys, keymapSnapshot);
      const canonicalShortcut = resolvedKeys[0];
      const hotkey = canonicalShortcut ? formatChordForDisplay(canonicalShortcut, isMac) : undefined;
      const keywords = COMMAND_KEYWORDS[def.id] ? [...COMMAND_KEYWORDS[def.id]] : undefined;
      const springLoadTool = SPRING_LOAD_TOOL_BY_COMMAND[def.id];
      return {
        id: def.id,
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
        perform: () => {
          recordCommandExecution(def.id);
          def.perform();
        },
      };
    });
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
  ]);

  useLayoutEffect(() => {
    const map = new Map<string, Command>();
    for (const cmd of commands) {
      map.set(cmd.id, cmd);
    }
    commandLookupRef.current = map;
  }, [commands]);

  return commands;
}
