import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ProjectState, ToolType } from '../types';
import { SelectionMask } from '../utils';
import {
  DockSlotId,
  DragOverZone,
  DragZonePosition,
  FloatingPane,
  UiVisibilityMode,
  WorkspaceLayout,
  WorkspaceLayoutActions,
  WorkspacePreset,
} from '../hooks/useLayout';
import { ProjectStateUpdater } from '../hooks/useProject';
import { CropSessionController } from '../hooks/useCropSession';
import { Menubar } from './Menubar';
import { TabStrip } from './TabStrip';
import { Home } from './Home';
import { StatusBar } from './StatusBar';
import {
  LazyChunkBoundary,
  PanelLoadingFallback,
  lazyWithRetry,
  scheduleIdlePrefetch,
} from '../utils/lazyLoad';

const Canvas = lazyWithRetry(() => import('./Canvas'), 'Canvas');
const Palette = lazyWithRetry(() => import('./Palette'), 'Palette');
const Timeline = lazyWithRetry(() => import('./Timeline'), 'Timeline');
const Preview = lazyWithRetry(() => import('./Preview'), 'Preview');
const HistoryPanel = lazyWithRetry(() => import('./HistoryPanel'), 'HistoryPanel');
const LayersPanel = lazyWithRetry(() => import('./LayersPanel'), 'LayersPanel');
const FileTree = lazyWithRetry(() => import('./FileTree'), 'FileTree');
const ToolRail = lazyWithRetry(() => import('./tools/ToolRail'), 'ToolRail');
const ToolOptionsBar = lazyWithRetry(() => import('./tools/ToolOptionsBar'), 'ToolOptionsBar');
import { DockSlot } from './workspace/DockSlot';
import { CollapsedDockRail } from './workspace/CollapsedDockRail';
import { FloatingPanelWindow } from './workspace/FloatingPanelWindow';
import { WorkspaceSwitcher } from './workspace/WorkspaceSwitcher';
import { PANE_METADATA, getPaneTitle, getSlotLabel } from './workspace/paneMetadata';
import {
  DOCK_SLOTS,
  SLOT_SIZE_LIMITS,
  TabMenuPayload,
} from './workspace/workspaceTypes';
import { getClosedPanes } from './workspace/workspacePresets';
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  createMenuController,
} from './ui/menu';
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
  createResizableController,
} from './ui/resizable';
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from './ui/tooltip';
import { Button, IconButton } from './ui/button';
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  Command as CommandIcon,
  Download,
  Eye,
  FlipVertical,
  Keyboard,
  Minus,
  Move,
  PanelBottom,
  PanelLeft,
  PanelRight,
  RotateCcw,
  X,
} from './Icons';
import { chordToAriaKeyshortcuts, useIsMac } from './commands/keymap';

const NOOP = () => {};


interface DesktopLayoutProps {
  state: ProjectState;
  updateState: (s: ProjectStateUpdater, config?: any) => void;
  commands: any[];
  projectActions: any;
  activeProjectId: string;
  tabs: any[];
  recentProjects: any[];
  history: any[];
  historyIndex: number;
  lastSavedHistoryIndex?: number;
  snapshots?: any[];
  comparingSnapshotId?: string | null;
  historyBytes?: number;
  historySettings?: any;
  canUndo?: boolean;
  canRedo?: boolean;
  onOpenCommandPalette?: () => void;
  onOpenShortcutsDialog?: () => void;
  canvasTools: any;
  fileSystem: any;
  handleFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  mousePos?: any;
  dragStartPos?: any;
  setMousePos: (pos: any) => void;
  setDragStartPos: (pos: any) => void;
  onScalePixels: (selection: SelectionMask | null, srcBox: any, destBox: any) => void;
  selectionSize: any;
  layoutActions: WorkspaceLayoutActions;
  slots: WorkspaceLayout;
  floatingPanes: FloatingPane[];
  activePresetId: string;
  customPresets: WorkspacePreset[];
  workspaceLocked: boolean;
  uiVisibilityMode: UiVisibilityMode;
  layoutVersion: number;
  draggedPane: { paneId: string; sourceSlot: string; sourceGroupId?: string } | null;
  dragOverSlot: string | null;
  dragOverIndex: { slotId: string; groupId?: string; index: number } | null;
  dragOverZone: DragOverZone | null;
  activeTagPopover?: any;
  onCloseTagPopover?: () => void;
  layerPropertiesState?: { isOpen: boolean; layer: any };
  onCloseLayerProperties?: () => void;
  fitTrigger?: number;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
  onZoomFit?: () => void;
  onSetZoom?: (zoom: number, centerSprite?: boolean) => void;
  onZoomSelection?: () => void;
  onQuickCreate?: (width: number, height: number) => void;
  onImportFile?: (file: File) => void;
  onImportFiles?: (files: File[]) => void;
  onAddImageLayers?: (files: File[]) => void;
  onPreviewLayer?: (id: string, updates: any) => void;
  onRevertLayerPreview?: (id: string, snapshot: any) => void;
  onPreviewTag?: (tag: any) => void;
  onRevertTagPreview?: (snapshotTag: any) => void;
  cropSession?: CropSessionController;
}



interface DesktopWorkspaceProps {
  state: ProjectState;
  updateState: (s: ProjectStateUpdater, config?: any) => void;
  projectActions: any;
  history: any[];
  historyIndex: number;
  lastSavedHistoryIndex?: number;
  snapshots?: any[];
  comparingSnapshotId?: string | null;
  historyBytes?: number;
  historySettings?: any;
  canUndo: boolean;
  canRedo: boolean;
  canvasTools: any;
  fileSystem: any;
  setMousePos: (pos: any) => void;
  setDragStartPos: (pos: any) => void;
  onScalePixels: (selection: SelectionMask, srcBox: any, destBox: any) => void;
  layoutActions: WorkspaceLayoutActions;
  slots: WorkspaceLayout;
  floatingPanes: FloatingPane[];
  workspaceLocked: boolean;
  uiVisibilityMode: UiVisibilityMode;
  layoutVersion: number;
  draggedPane: { paneId: string; sourceSlot: string; sourceGroupId?: string } | null;
  dragOverSlot: string | null;
  dragOverIndex: { slotId: string; groupId?: string; index: number } | null;
  dragOverZone: DragOverZone | null;
  activeTagPopover?: any;
  onCloseTagPopover?: () => void;
  layerPropertiesState?: { isOpen: boolean; layer: any };
  onCloseLayerProperties?: () => void;
  fitTrigger?: number;
  onZoomFit?: () => void;
  onPreviewLayer?: (id: string, updates: any) => void;
  onRevertLayerPreview?: (id: string, snapshot: any) => void;
  onPreviewTag?: (tag: any) => void;
  onRevertTagPreview?: (snapshotTag: any) => void;
  onAddImageLayers?: (files: File[]) => void;
  tabMenu: ReturnType<typeof createMenuController<TabMenuPayload>>;
  cropSession?: CropSessionController;
}

const resolvePaneElement = (
  paneId: string | undefined,
  fileTreeEl: React.ReactNode,
  paletteEl: React.ReactNode,
  layersEl: React.ReactNode,
  historyEl: React.ReactNode,
  timelineEl: React.ReactNode,
  previewEl: React.ReactNode
): React.ReactNode => {
  switch (paneId) {
    case 'file-tree':
      return (
        <LazyChunkBoundary
          label="Files panel"
          resetKey={paneId}
          fallback={<PanelLoadingFallback label="Loading files…" />}
        >
          {fileTreeEl}
        </LazyChunkBoundary>
      );
    case 'palette':
      return (
        <LazyChunkBoundary
          label="Palette panel"
          resetKey={paneId}
          fallback={<PanelLoadingFallback label="Loading palette…" />}
        >
          {paletteEl}
        </LazyChunkBoundary>
      );
    case 'layers':
      return (
        <LazyChunkBoundary
          label="Layers panel"
          resetKey={paneId}
          fallback={<PanelLoadingFallback label="Loading layers…" />}
        >
          {layersEl}
        </LazyChunkBoundary>
      );
    case 'history':
      return (
        <LazyChunkBoundary
          label="History panel"
          resetKey={paneId}
          fallback={<PanelLoadingFallback label="Loading history…" />}
        >
          {historyEl}
        </LazyChunkBoundary>
      );
    case 'timeline':
      return (
        <LazyChunkBoundary
          label="Timeline panel"
          resetKey={paneId}
          fallback={<PanelLoadingFallback label="Loading timeline…" />}
        >
          {timelineEl}
        </LazyChunkBoundary>
      );
    case 'preview':
      return (
        <LazyChunkBoundary
          label="Preview panel"
          resetKey={paneId}
          fallback={<PanelLoadingFallback label="Loading preview…" />}
        >
          {previewEl}
        </LazyChunkBoundary>
      );
    default:
      return null;
  }
};

const DesktopWorkspace: React.FC<DesktopWorkspaceProps> = ({
  state,
  updateState,
  projectActions,
  history,
  historyIndex,
  lastSavedHistoryIndex,
  snapshots,
  comparingSnapshotId,
  historyBytes,
  historySettings,
  canUndo,
  canRedo,
  canvasTools,
  fileSystem,
  setMousePos,
  setDragStartPos,
  onScalePixels,
  layoutActions,
  slots,
  floatingPanes,
  workspaceLocked,
  uiVisibilityMode,
  layoutVersion,
  draggedPane,
  dragOverSlot,
  dragOverIndex,
  dragOverZone,
  activeTagPopover,
  onCloseTagPopover,
  layerPropertiesState,
  onCloseLayerProperties,
  fitTrigger,
  onZoomFit,
  onPreviewLayer,
  onRevertLayerPreview,
  onPreviewTag,
  onRevertTagPreview,
  onAddImageLayers,
  tabMenu,
  cropSession,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const horizResizableRef = useRef<HTMLDivElement>(null);
  const vertResizableRef = useRef<HTMLDivElement>(null);
  const [horizController] = useState(() => createResizableController());
  const [vertController] = useState(() => createResizableController());

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      layoutActions.clampFloatingPanes(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [layoutActions]);

  const isPreviewDocked = DOCK_SLOTS.some(
    (slotId) => slots[slotId].visible && slots[slotId].groups.some((g) => g.panes.includes('preview'))
  );
  const isPreviewFloating = floatingPanes.some((fp) => fp.id === 'preview');
  const isPreviewVisible = uiVisibilityMode === 'full' && (isPreviewDocked || isPreviewFloating);

  const closedPanes = getClosedPanes(slots, floatingPanes);

  const handleSelectTool = (tool: ToolType) => {
    updateState((prev) => ({ ...prev, tool }));
  };

  const handleSetPrimaryColor = (primaryColor: string) => {
    updateState((prev) => ({ ...prev, primaryColor }));
  };

  const handleSetSecondaryColor = (secondaryColor: string) => {
    updateState((prev) => ({ ...prev, secondaryColor }));
  };

  const handleSwapColors = () => {
    updateState((prev) => ({
      ...prev,
      primaryColor: prev.secondaryColor,
      secondaryColor: prev.primaryColor,
      ...(prev.inkType === 'shading' ? { shades: [...prev.shades].reverse() } : {}),
    }));
  };

  const handleResetColors = () => {
    updateState((prev) => ({
      ...prev,
      primaryColor: '#000000',
      secondaryColor: '#ffffff',
    }));
  };

  const handlePaletteColorSelect = (c: string, isPrimary: boolean) => {
    updateState((prev) => (isPrimary ? { ...prev, primaryColor: c } : { ...prev, secondaryColor: c }));
  };

  const handlePaletteAddColor = (c: string) => {
    projectActions.addPaletteColor(c);
  };

  const handlePaletteColorsSelected = (selectedColors: string[]) => {
    updateState((prev) => ({ ...prev, shades: selectedColors, inkType: 'shading' }));
  };

  const handleSelectLayers = (ids: string[], active: string) => {
    updateState((prev) => ({ ...prev, selectedLayerIds: ids, activeLayerId: active }));
  };

  const handleSelectFrames = (indices: number[], active: number, layerId?: string) => {
    updateState((prev) => ({
      ...prev,
      selectedFrameIndices: indices,
      activeFrameIndex: active,
      ...(layerId ? { activeLayerId: layerId, selectedLayerIds: [layerId] } : {}),
    }));
  };

  const handleTimelineSelectLayer = (id: string) => {
    updateState((prev) => ({ ...prev, activeLayerId: id, selectedLayerIds: [id] }));
  };

  const handleTimelineToggleLayerVisibility = (id: string) => {
    updateState((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l)),
    }));
  };

  const handleTimelineToggleLayerLock = (id: string) => {
    updateState((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => (l.id === id ? { ...l, locked: !l.locked } : l)),
    }));
  };

  const handleClosePreview = () => {
    layoutActions.handleClosePane('preview');
  };

  const handleCanvasDrawStart = (pos: any, modifiers?: any) => {
    setDragStartPos(pos);
    canvasTools.handleDrawStart(
      pos,
      modifiers ?? { shift: false, ctrl: false, alt: false, meta: false }
    );
  };

  const handleCanvasDrawEnd = () => {
    setDragStartPos(null);
    canvasTools.handleDrawEnd();
  };

  const handleCanvasDrawCancel = () => {
    setDragStartPos(null);
    canvasTools.handleDrawCancel?.();
  };

  const handleCanvasSelectionUpdate = (sel: SelectionMask | null) => {
    const currentTool = projectActions.getActiveState().tool;
    updateState((prev) => ({ ...prev, selection: sel }), { action: 'Select Area', tool: currentTool });
  };

  const handleCanvasZoom = (z: number) => {
    updateState((prev) => ({ ...prev, zoom: z }));
  };

  const slotTabListRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});
  const handleRegisterTabListRef = (key: string, el: HTMLDivElement | null) => {
    slotTabListRefs.current[key] = el;
  };
  const [tabDropIndicator, setTabDropIndicator] = useState<{ key: string; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!dragOverIndex || dragOverZone?.position !== 'tab-bar') {
      setTabDropIndicator(null);
      return;
    }
    const key = `${dragOverIndex.slotId}-${dragOverIndex.groupId || ''}`;
    const container = slotTabListRefs.current[key];
    if (!container) {
      setTabDropIndicator(null);
      return;
    }

    const tabEls = Array.from(container.querySelectorAll('[data-tab-id]')) as HTMLElement[];
    let left: number;
    if (tabEls.length === 0) {
      left = 4;
    } else {
      const idx = dragOverIndex.index;
      if (idx <= 0) {
        left = tabEls[0].offsetLeft;
      } else if (idx >= tabEls.length) {
        const last = tabEls[tabEls.length - 1];
        left = last.offsetLeft + last.offsetWidth;
      } else {
        const prev = tabEls[idx - 1];
        const curr = tabEls[idx];
        left = Math.round((prev.offsetLeft + prev.offsetWidth + curr.offsetLeft) / 2);
      }
    }
    setTabDropIndicator({ key, left });
  }, [dragOverIndex, dragOverZone, slots]);

  const hasDraggedPane = draggedPane !== null;
  const activeFrame = state.frames[state.activeFrameIndex];

  // Each panel JSX element is constructed at top-level with narrow props so React Compiler
  // memoizes each panel independently on ONLY the exact state fields it consumes.
  const fileTreeElement = (
    <FileTree
      rootHandle={fileSystem.rootHandle}
      onOpenFolder={fileSystem.openFolder}
      onFileOpen={projectActions.loadProjectFromFile}
      onResizeStart={NOOP}
      width={0}
    />
  );

  const paletteElement = (
    <Palette
      width={0}
      colors={state.palette}
      palettes={state.paletteLibrary}
      activePaletteId={state.activePaletteId}
      primaryColor={state.primaryColor}
      secondaryColor={state.secondaryColor}
      frames={state.frames}
      colorMode={state.colorMode}
      paletteNames={state.paletteNames}
      shadingRamp={state.shades}
      onColorSelect={handlePaletteColorSelect}
      onAddColor={handlePaletteAddColor}
      onSelectPalette={projectActions.selectPalette}
      onImportPalette={projectActions.importPalette}
      onResizeStart={NOOP}
      onColorsSelected={handlePaletteColorsSelected}
      onPreviewPaletteColor={projectActions.previewPaletteColor}
      onRevertPalettePreview={projectActions.revertPalettePreview}
      onEditPaletteColor={projectActions.editPaletteColor}
      onInsertPaletteColorAt={projectActions.insertPaletteColorAt}
      onDeletePaletteColors={projectActions.deletePaletteColors}
      onReorderPaletteColors={projectActions.reorderPaletteColors}
      onSortPalette={projectActions.sortPalette}
      onDeduplicatePalette={projectActions.deduplicateActivePalette}
      onRemoveUnusedColors={projectActions.removeUnusedPaletteColors}
      onExtractPaletteFromSprite={projectActions.extractPaletteFromCurrentSprite}
      onApplyPaletteGradient={projectActions.applyPaletteGradient}
      onAppendPaletteColors={projectActions.appendPaletteColors}
      onCreatePalette={projectActions.createNewPalette}
      onDuplicatePalette={projectActions.duplicateActivePalette}
      onRenamePalette={projectActions.renameActivePalette}
      onDeletePalette={projectActions.deleteSavedPalette}
    />
  );

  const layersElement = (
    <LayersPanel
      layers={state.layers}
      activeFrame={activeFrame}
      activeLayerId={state.activeLayerId}
      selectedLayerIds={state.selectedLayerIds}
      palette={state.palette}
      width={state.width}
      height={state.height}
      onSelectLayers={handleSelectLayers}
      onUpdateLayer={projectActions.updateLayer}
      onUpdateLayers={projectActions.updateLayers}
      onPreviewLayer={onPreviewLayer}
      onRevertLayerPreview={onRevertLayerPreview}
      onAddLayer={projectActions.addLayer}
      onAddGroupLayer={projectActions.addGroupLayer}
      onGroupSelectedLayers={projectActions.groupSelectedLayers}
      onUngroupSelectedLayers={projectActions.ungroupSelectedLayers}
      onAddLayerToGroup={projectActions.addLayerToGroup}
      onToggleCollapseAllGroups={projectActions.toggleCollapseAllGroups}
      onToggleAlphaLock={projectActions.toggleAlphaLock}
      soloTargetId={projectActions.soloTargetId}
      onSoloLayer={projectActions.soloLayer}
      onRestoreSolo={projectActions.restoreSolo}
      onShowAllLayers={projectActions.showAllLayers}
      onMergeDown={projectActions.mergeDown}
      onMergeSelected={projectActions.mergeSelectedLayers}
      onMergeVisible={projectActions.mergeVisibleLayers}
      onStampVisible={projectActions.stampVisibleLayer}
      onFlattenImage={projectActions.flattenImage}
      onClearLayer={projectActions.clearLayer}
      onMoveLayerInStack={projectActions.moveLayerInStack}
      onDuplicateLayer={projectActions.duplicateLayer}
      onDeleteLayer={projectActions.deleteLayer}
      onDuplicateSelectedLayers={projectActions.duplicateSelectedLayers}
      onDeleteSelectedLayers={projectActions.deleteSelectedLayers}
      onReorderLayers={projectActions.reorderLayers}
      onOpenLayerProperties={projectActions.openLayerPropertiesDialog}
      onSelectLayerPixels={projectActions.selectLayerPixels}
      layerPropertiesState={layerPropertiesState}
      onCloseLayerProperties={onCloseLayerProperties}
      onDropImageFiles={onAddImageLayers}
      className="h-full w-full flex-1"
    />
  );

  const historyElement = (
    <HistoryPanel
      history={history}
      historyIndex={historyIndex}
      lastSavedHistoryIndex={lastSavedHistoryIndex}
      snapshots={snapshots}
      comparingSnapshotId={comparingSnapshotId}
      historyBytes={historyBytes}
      historySettings={historySettings}
      onJumpToHistory={projectActions.jumpToHistory}
      onCreateSnapshot={projectActions.createSnapshot}
      onRestoreSnapshot={projectActions.restoreSnapshot}
      onPreviewSnapshot={projectActions.previewSnapshot}
      onRenameSnapshot={projectActions.renameSnapshot}
      onDeleteSnapshot={projectActions.deleteSnapshot}
      onSwitchHistoryBranch={projectActions.switchHistoryBranch}
      onDeleteHistoryBranch={projectActions.deleteHistoryBranch}
      onPurgeFutureHistory={projectActions.purgeFutureHistory}
      onClearHistory={projectActions.clearHistory}
      onJumpToLastSaved={projectActions.jumpToLastSaved}
      onUpdateHistorySettings={projectActions.updateHistorySettings}
      className="h-full w-full flex-1"
    />
  );

  const timelineElement = (
    <Timeline
      layers={state.layers}
      frames={state.frames}
      activeFrameIndex={state.activeFrameIndex}
      activeLayerId={state.activeLayerId}
      selectedFrameIndices={state.selectedFrameIndices}
      selectedLayerIds={state.selectedLayerIds}
      tags={state.tags}
      onSelectFrames={handleSelectFrames}
      onSelectLayers={handleSelectLayers}
      onAddFrame={projectActions.addFrame}
      onDuplicateFrame={projectActions.duplicateFrame}
      onDeleteFrame={projectActions.deleteFrame}
      onDuplicateSelectedFrames={projectActions.duplicateSelectedFrames}
      onDeleteSelectedFrames={projectActions.deleteSelectedFrames}
      onInsertFrame={projectActions.insertFrame}
      onTweenFrames={projectActions.tweenFrames}
      onSetFrameDuration={projectActions.setFrameDuration}
      onSetFramesDuration={projectActions.setFramesDuration}
      onAddTag={projectActions.addTag}
      onSaveTag={projectActions.saveTag}
      onDeleteTag={projectActions.deleteTag}
      onOpenTagProperties={projectActions.openTagPropertiesDialog}
      activeTagPopover={activeTagPopover}
      onCloseTagPopover={onCloseTagPopover}
      onPreviewTag={onPreviewTag}
      onRevertTagPreview={onRevertTagPreview}
      onSelectLayer={handleTimelineSelectLayer}
      onAddLayer={projectActions.addLayer}
      onAddGroupLayer={projectActions.addGroupLayer}
      onUpdateLayer={projectActions.updateLayer}
      onToggleLayerVisibility={handleTimelineToggleLayerVisibility}
      onToggleLayerLock={handleTimelineToggleLayerLock}
      onSoloLayer={projectActions.soloLayer}
      onShowAllLayers={projectActions.showAllLayers}
      onToggleAlphaLock={(id) => projectActions.toggleAlphaLock([id])}
      onDuplicateLayer={projectActions.duplicateLayer}
      onDeleteLayer={projectActions.deleteLayer}
      onOpenLayerProperties={(id) => {
        const layer = state.layers.find((l) => l.id === id);
        if (layer) projectActions.openLayerPropertiesDialog?.(layer);
      }}
      onReorderLayers={projectActions.reorderLayers}
      onReorderFrames={projectActions.reorderFrames}
      onReorderFrameBlock={projectActions.reorderFrameBlock}
      onReverseFrames={projectActions.reverseSelectedFrames}
      onClearCels={projectActions.clearCels}
      onTransferCels={projectActions.transferCels}
      onDuplicateCelToNext={projectActions.duplicateCelToNextFrame}
      onCopyCels={projectActions.copyCels}
      onPasteCels={projectActions.pasteCels}
      hasCelClipboard={projectActions.hasCelClipboard}
      onionSkin={state.onionSkin}
      onToggleOnionSkin={() =>
        updateState((prev) => ({ ...prev, onionSkin: !prev.onionSkin }))
      }
      onDropImageFiles={onAddImageLayers}
    />
  );

  const previewElement = (
    <Preview
      width={0}
      projectId={state.id}
      frames={state.frames}
      layers={state.layers}
      tags={state.tags}
      palette={state.palette}
      colorMode={state.colorMode}
      spriteWidth={state.width}
      spriteHeight={state.height}
      activeFrameIndex={state.activeFrameIndex}
      zoom={state.zoom}
      onZoom={(nextZoom) => updateState((prev) => ({ ...prev, zoom: nextZoom }))}
      onZoomFit={onZoomFit}
      onSelectFrame={(frameIndex) => handleSelectFrames([frameIndex], frameIndex)}
      onClose={handleClosePreview}
    />
  );

  const leftPrimaryPane = resolvePaneElement(
    slots.left.groups[0]?.activePaneId,
    fileTreeElement,
    paletteElement,
    layersElement,
    historyElement,
    timelineElement,
    previewElement
  );
  const leftSecondaryPane =
    slots.left.groups.length > 1
      ? resolvePaneElement(
          slots.left.groups[1]?.activePaneId,
          fileTreeElement,
          paletteElement,
          layersElement,
          historyElement,
          timelineElement,
          previewElement
        )
      : undefined;
  const leftExtraPanes =
    slots.left.groups.length > 2
      ? slots.left.groups
          .slice(2)
          .map((g: any) =>
            resolvePaneElement(
              g.activePaneId,
              fileTreeElement,
              paletteElement,
              layersElement,
              historyElement,
              timelineElement,
              previewElement
            )
          )
      : null;

  const rightPrimaryPane = resolvePaneElement(
    slots.right.groups[0]?.activePaneId,
    fileTreeElement,
    paletteElement,
    layersElement,
    historyElement,
    timelineElement,
    previewElement
  );
  const rightSecondaryPane =
    slots.right.groups.length > 1
      ? resolvePaneElement(
          slots.right.groups[1]?.activePaneId,
          fileTreeElement,
          paletteElement,
          layersElement,
          historyElement,
          timelineElement,
          previewElement
        )
      : undefined;
  const rightExtraPanes =
    slots.right.groups.length > 2
      ? slots.right.groups
          .slice(2)
          .map((g: any) =>
            resolvePaneElement(
              g.activePaneId,
              fileTreeElement,
              paletteElement,
              layersElement,
              historyElement,
              timelineElement,
              previewElement
            )
          )
      : null;

  const bottomPrimaryPane = resolvePaneElement(
    slots.bottom.groups[0]?.activePaneId,
    fileTreeElement,
    paletteElement,
    layersElement,
    historyElement,
    timelineElement,
    previewElement
  );
  const bottomSecondaryPane =
    slots.bottom.groups.length > 1
      ? resolvePaneElement(
          slots.bottom.groups[1]?.activePaneId,
          fileTreeElement,
          paletteElement,
          layersElement,
          historyElement,
          timelineElement,
          previewElement
        )
      : undefined;
  const bottomExtraPanes =
    slots.bottom.groups.length > 2
      ? slots.bottom.groups
          .slice(2)
          .map((g: any) =>
            resolvePaneElement(
              g.activePaneId,
              fileTreeElement,
              paletteElement,
              layersElement,
              historyElement,
              timelineElement,
              previewElement
            )
          )
      : null;

  const leftTabDropIndicator =
    tabDropIndicator && tabDropIndicator.key.startsWith('left-') ? tabDropIndicator : null;
  const rightTabDropIndicator =
    tabDropIndicator && tabDropIndicator.key.startsWith('right-') ? tabDropIndicator : null;
  const bottomTabDropIndicator =
    tabDropIndicator && tabDropIndicator.key.startsWith('bottom-') ? tabDropIndicator : null;

  const toolRailElement = (
    <ToolRail
      tool={state.tool}
      primaryColor={state.primaryColor}
      secondaryColor={state.secondaryColor}
      palette={state.palette}
      colorMode={state.colorMode}
      onSelectTool={handleSelectTool}
      onSetPrimaryColor={handleSetPrimaryColor}
      onSetSecondaryColor={handleSetSecondaryColor}
      onSwapColors={handleSwapColors}
      onResetColors={handleResetColors}
      onAddToPalette={handlePaletteAddColor}
      onSetShadingRamp={handlePaletteColorsSelected}
    />
  );

  const canvasElement = (
    <Canvas
      projectId={state.id}
      frames={state.frames}
      activeFrameIndex={state.activeFrameIndex}
      layers={state.layers}
      activeLayerId={state.activeLayerId}
      selectedLayerIds={state.selectedLayerIds}
      palette={state.palette}
      colorMode={state.colorMode}
      width={state.width}
      height={state.height}
      zoom={state.zoom}
      tool={state.tool}
      brushSize={state.brushSize}
      brushShape={state.brushShape}
      showGrid={state.showGrid}
      onionSkin={state.onionSkin}
      tiled={state.tiled}
      symmetryX={state.symmetry.x}
      symmetryY={state.symmetry.y}
      selection={state.selection}
      selectionMode={state.selectionMode}
      fillContiguous={state.fillContiguous}
      wandTolerance={state.wandTolerance ?? 0}
      wandSampleAllLayers={state.wandSampleAllLayers ?? false}
      rotationAlgorithm={state.rotationAlgorithm}
      referenceImage={state.referenceImage}
      onDrawStart={handleCanvasDrawStart}
      onDraw={canvasTools.handleDraw}
      onDrawEnd={handleCanvasDrawEnd}
      onDrawCancel={handleCanvasDrawCancel}
      onSelectionUpdate={handleCanvasSelectionUpdate}
      onMovePixels={canvasTools.handleMovePixels}
      onRotatePixels={canvasTools.handleRotatePixels}
      onScalePixels={onScalePixels}
      onZoom={handleCanvasZoom}
      onMousePosUpdate={setMousePos}
      fitTrigger={fitTrigger}
      onDropImageFiles={onAddImageLayers}
      cropRect={cropSession?.cropRect}
      cropAspectPreset={cropSession?.aspectPreset}
      cropGuideMode={cropSession?.guideMode}
      cropSnapEnabled={cropSession?.snapEnabled}
      cropContentBounds={cropSession?.contentBounds}
      onCropRectChange={cropSession?.setCropRect}
      onCropApply={cropSession?.applyCrop}
      onCropCancel={cropSession?.cancelCrop}
      onCropFitContent={cropSession ? () => cropSession.fitToContent('all-frames') : undefined}
      onCropReset={cropSession?.resetToFullCanvas}
      cropHasSelection={cropSession?.hasSelection}
      onCropFitSelection={cropSession?.fitToSelection}
      guides={state.guides}
      onUpdateGuides={projectActions.updateGuides}
      onOpenGuideDialog={projectActions.openGuideDialog}
      gridConfig={state.grid}
      slices={state.slices}
    />
  );

  const showDocks = uiVisibilityMode === 'full';
  const showTools = uiVisibilityMode !== 'canvas-only';
  const isLeftVisible =
    showDocks && slots.left.visible && slots.left.groups.some((g) => g.panes.length > 0);
  const isRightVisible =
    showDocks && slots.right.visible && slots.right.groups.some((g) => g.panes.length > 0);
  const isBottomVisible =
    showDocks && slots.bottom.visible && slots.bottom.groups.some((g) => g.panes.length > 0);

  const horizLayoutKey = `h-${isLeftVisible ? 'L' : '_'}-${isRightVisible ? 'R' : '_'}-v${layoutVersion}`;
  const vertLayoutKey = `v-${isBottomVisible ? 'B' : '_'}-v${layoutVersion}`;

  const handleHorizontalCommit = (layout: number[]) => {
    const containerW = horizResizableRef.current?.getBoundingClientRect().width ?? 0;
    if (isLeftVisible) {
      if (horizController.isCollapsed('dock-left') || (layout[0] ?? 0) <= 0.5) {
        layoutActions.setSlotVisibility('left', false);
      } else if (containerW > 0) {
        layoutActions.setSlotSize('left', Math.round(((layout[0] ?? 0) / 100) * containerW));
      }
    }
    if (isRightVisible) {
      const rightIdx = layout.length - 1;
      if (horizController.isCollapsed('dock-right') || (layout[rightIdx] ?? 0) <= 0.5) {
        layoutActions.setSlotVisibility('right', false);
      } else if (containerW > 0) {
        layoutActions.setSlotSize('right', Math.round(((layout[rightIdx] ?? 0) / 100) * containerW));
      }
    }
  };

  const handleVerticalCommit = (layout: number[]) => {
    if (!isBottomVisible) return;
    const containerH = vertResizableRef.current?.getBoundingClientRect().height ?? 0;
    const bottomIdx = layout.length - 1;
    if (vertController.isCollapsed('dock-bottom') || (layout[bottomIdx] ?? 0) <= 0.5) {
      layoutActions.setSlotVisibility('bottom', false);
    } else if (containerH > 0) {
      layoutActions.setSlotSize('bottom', Math.round(((layout[bottomIdx] ?? 0) / 100) * containerH));
    }
  };

  return (
    <>
      {showTools && (
        <LazyChunkBoundary label="Tool Options" fallback={<div className="h-9 shrink-0 border-b border-border bg-card" />}>
          <ToolOptionsBar
          tool={state.tool}
          colorMode={state.colorMode}
          inkType={state.inkType}
          shades={state.shades}
          primaryColor={state.inkType === 'shading' ? state.primaryColor : ''}
          symmetryX={state.symmetry.x}
          symmetryY={state.symmetry.y}
          brushSize={state.brushSize}
          brushShape={state.brushShape}
          brushOpacity={state.brushOpacity ?? 100}
          linkBrushAcrossTools={Boolean(state.linkBrushAcrossTools)}
          pixelPerfect={state.pixelPerfect}
          smudgeMode={state.smudgeMode}
          smudgeStrength={state.smudgeStrength}
          effectStrength={state.effectStrength ?? 0.5}
          colorReplaceTolerance={state.colorReplaceTolerance ?? 0}
          fillContiguous={state.fillContiguous}
          fillTolerance={state.fillTolerance ?? 0}
          fillSampleAllLayers={state.fillSampleAllLayers ?? false}
          eyedropperSampleAllLayers={state.eyedropperSampleAllLayers ?? true}
          selectionMode={state.selectionMode}
          wandTolerance={state.wandTolerance ?? 0}
          wandSampleAllLayers={state.wandSampleAllLayers ?? false}
          rotationAlgorithm={state.rotationAlgorithm}
          showGrid={state.showGrid}
          onionSkin={state.onionSkin}
          isPreviewVisible={isPreviewVisible}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={projectActions.undo}
          onRedo={projectActions.redo}
          onFlipPixels={projectActions.flipPixels}
          onRotate90={canvasTools.handleRotate90}
          onExpandSelection={() => projectActions.expandSelection?.(1)}
          onContractSelection={() => projectActions.contractSelection?.(1)}
          onInvertSelection={() => {
            updateState(
              (prev) => {
                const nextSel = prev.selection
                  ? prev.selection.invert()
                  : SelectionMask.full(prev.width, prev.height);
                return { ...prev, selection: nextSel.size > 0 ? nextSel : null };
              },
              { action: 'Invert Selection' }
            );
          }}
          onDeselect={() =>
            updateState((prev) => ({ ...prev, selection: null }), { action: 'Deselect' })
          }
          onSetColorMode={projectActions.setColorMode}
          updateState={updateState}
          togglePaneVisibility={layoutActions.togglePaneVisibility}
          hasSelection={Boolean(state.selection && state.selection.size > 0)}
          cropSession={cropSession}
          />
        </LazyChunkBoundary>
      )}

      <div
        ref={stageRef}
        data-workspace-stage="true"
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
        onDragOver={(e) => {
          if (workspaceLocked) return;
          e.preventDefault();
          if (draggedPane && (dragOverSlot !== null || dragOverZone !== null)) {
            layoutActions.clearDragOverState();
          }
        }}
        onDrop={(e) => {
          if (workspaceLocked || !draggedPane) return;
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left - 80;
          const y = e.clientY - rect.top - 15;
          layoutActions.floatPane(
            draggedPane.paneId,
            draggedPane.sourceSlot,
            draggedPane.sourceGroupId,
            x,
            y
          );
          layoutActions.handleDragEnd();
        }}
      >
        {showDocks &&
          floatingPanes.map((pane) => (
            <FloatingPanelWindow
              key={pane.id}
              pane={pane}
              title={getPaneTitle(pane.id)}
              icon={PANE_METADATA[pane.id]?.renderIcon(13)}
              workspaceLocked={workspaceLocked}
              stageRef={stageRef}
              onFocusPane={layoutActions.focusFloatingPane}
              onUpdateBounds={layoutActions.updateFloatingPaneBounds}
              onToggleShade={layoutActions.toggleShadeFloatingPane}
              onResetSize={layoutActions.resetFloatingPaneSize}
              onDockToSlot={layoutActions.handleAddPaneToSlot}
              onDragStart={layoutActions.handleDragStart}
              onDragEnd={layoutActions.handleDragEnd}
              onClosePane={layoutActions.handleClosePane}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                tabMenu.open({
                  payload: { paneId: pane.id, slotId: 'floating' },
                  anchor: { x: e.clientX, y: e.clientY },
                });
              }}
            >
              {resolvePaneElement(
                pane.id,
                fileTreeElement,
                paletteElement,
                layersElement,
                historyElement,
                timelineElement,
                previewElement
              )}
            </FloatingPanelWindow>
          ))}

        <div className="flex min-h-0 flex-1 flex-col">
          <Resizable
            key={vertLayoutKey}
            ref={vertResizableRef}
            controller={vertController}
            orientation="vertical"
            disabled={workspaceLocked}
            onLayoutCommit={handleVerticalCommit}
            className="min-h-0 flex-1"
          >
            <ResizablePanel id="workspace-top" minSize={35}>
              <div className="flex h-full w-full min-h-0 min-w-0">
                {showDocks && !isLeftVisible && (
                  <CollapsedDockRail
                    slotId="left"
                    slot={slots.left}
                    workspaceLocked={workspaceLocked}
                    hasDraggedPane={hasDraggedPane}
                    isDragOverSlot={dragOverSlot === 'left'}
                    layoutActions={layoutActions}
                  />
                )}

                <Resizable
                  key={horizLayoutKey}
                  ref={horizResizableRef}
                  controller={horizController}
                  orientation="horizontal"
                  disabled={workspaceLocked}
                  onLayoutCommit={handleHorizontalCommit}
                  className="min-w-0 flex-1"
                >
                  {isLeftVisible && (
                    <>
                      <ResizablePanel
                        id="dock-left"
                        defaultSize={`${slots.left.size ?? SLOT_SIZE_LIMITS.left.defaultSize}px`}
                        minSize={`${SLOT_SIZE_LIMITS.left.min}px`}
                        maxSize={`${SLOT_SIZE_LIMITS.left.max}px`}
                        collapsible
                        collapsedSize={0}
                      >
                        <DockSlot
                          slotId="left"
                          slot={slots.left}
                          layoutVersion={layoutVersion}
                          closedPanes={closedPanes}
                          workspaceLocked={workspaceLocked}
                          hasDraggedPane={hasDraggedPane}
                          isDragOverSlot={dragOverSlot === 'left'}
                          dragOverZone={dragOverSlot === 'left' ? dragOverZone : null}
                          tabDropIndicator={leftTabDropIndicator}
                          layoutActions={layoutActions}
                          tabMenu={tabMenu}
                          onRegisterTabListRef={handleRegisterTabListRef}
                          primaryPaneContent={leftPrimaryPane}
                          secondaryPaneContent={leftSecondaryPane}
                          extraPaneContents={leftExtraPanes}
                        />
                      </ResizablePanel>
                      <ResizableHandle aria-label="Resize left dock" />
                    </>
                  )}

                  <ResizablePanel id="workspace-stage" minSize={30}>
                    <div className="relative flex h-full w-full min-w-0 overflow-hidden bg-canvas">
                      {showTools && (
                        <LazyChunkBoundary
                          label="Tools"
                          fallback={<div className="h-full w-10 shrink-0 border-r border-border bg-card" />}
                        >
                          {toolRailElement}
                        </LazyChunkBoundary>
                      )}
                      <div className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
                        <LazyChunkBoundary
                          label="Canvas"
                          fallback={<PanelLoadingFallback label="Loading canvas…" delayMs={80} />}
                        >
                          {canvasElement}
                        </LazyChunkBoundary>
                        {uiVisibilityMode !== 'full' && (
                          <div className="pointer-events-auto absolute top-2.5 right-2.5 z-30">
                            <Button
                              variant="secondary"
                              size="xs"
                              aria-label="Restore studio panels"
                              onClick={() => layoutActions.setUiVisibilityMode('full')}
                              className="border-border-strong bg-card/90 shadow-lg backdrop-blur-sm"
                            >
                              <Eye size={12} aria-hidden="true" />
                              <span>
                                {uiVisibilityMode === 'canvas-only'
                                  ? 'Restore UI (Tab)'
                                  : 'Show Panels (Shift+Tab)'}
                              </span>
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  </ResizablePanel>

                  {isRightVisible && (
                    <>
                      <ResizableHandle aria-label="Resize right dock" />
                      <ResizablePanel
                        id="dock-right"
                        defaultSize={`${slots.right.size ?? SLOT_SIZE_LIMITS.right.defaultSize}px`}
                        minSize={`${SLOT_SIZE_LIMITS.right.min}px`}
                        maxSize={`${SLOT_SIZE_LIMITS.right.max}px`}
                        collapsible
                        collapsedSize={0}
                      >
                        <DockSlot
                          slotId="right"
                          slot={slots.right}
                          layoutVersion={layoutVersion}
                          closedPanes={closedPanes}
                          workspaceLocked={workspaceLocked}
                          hasDraggedPane={hasDraggedPane}
                          isDragOverSlot={dragOverSlot === 'right'}
                          dragOverZone={dragOverSlot === 'right' ? dragOverZone : null}
                          tabDropIndicator={rightTabDropIndicator}
                          layoutActions={layoutActions}
                          tabMenu={tabMenu}
                          onRegisterTabListRef={handleRegisterTabListRef}
                          primaryPaneContent={rightPrimaryPane}
                          secondaryPaneContent={rightSecondaryPane}
                          extraPaneContents={rightExtraPanes}
                        />
                      </ResizablePanel>
                    </>
                  )}
                </Resizable>

                {showDocks && !isRightVisible && (
                  <CollapsedDockRail
                    slotId="right"
                    slot={slots.right}
                    workspaceLocked={workspaceLocked}
                    hasDraggedPane={hasDraggedPane}
                    isDragOverSlot={dragOverSlot === 'right'}
                    layoutActions={layoutActions}
                  />
                )}
              </div>
            </ResizablePanel>

            {isBottomVisible && (
              <>
                <ResizableHandle aria-label="Resize bottom dock" />
                <ResizablePanel
                  id="dock-bottom"
                  defaultSize={`${slots.bottom.size ?? SLOT_SIZE_LIMITS.bottom.defaultSize}px`}
                  minSize={`${SLOT_SIZE_LIMITS.bottom.min}px`}
                  maxSize={`${SLOT_SIZE_LIMITS.bottom.max}px`}
                  collapsible
                  collapsedSize={0}
                >
                  <DockSlot
                    slotId="bottom"
                    slot={slots.bottom}
                    layoutVersion={layoutVersion}
                    closedPanes={closedPanes}
                    workspaceLocked={workspaceLocked}
                    hasDraggedPane={hasDraggedPane}
                    isDragOverSlot={dragOverSlot === 'bottom'}
                    dragOverZone={dragOverSlot === 'bottom' ? dragOverZone : null}
                    tabDropIndicator={bottomTabDropIndicator}
                    layoutActions={layoutActions}
                    tabMenu={tabMenu}
                    onRegisterTabListRef={handleRegisterTabListRef}
                    primaryPaneContent={bottomPrimaryPane}
                    secondaryPaneContent={bottomSecondaryPane}
                    extraPaneContents={bottomExtraPanes}
                  />
                </ResizablePanel>
              </>
            )}
          </Resizable>

          {showDocks && !isBottomVisible && (
            <CollapsedDockRail
              slotId="bottom"
              slot={slots.bottom}
              workspaceLocked={workspaceLocked}
              hasDraggedPane={hasDraggedPane}
              isDragOverSlot={dragOverSlot === 'bottom'}
              layoutActions={layoutActions}
            />
          )}
        </div>
      </div>
    </>
  );
};

export const DesktopLayout: React.FC<DesktopLayoutProps> = ({
  state,
  updateState,
  commands,
  projectActions,
  activeProjectId,
  tabs,
  recentProjects,
  history,
  historyIndex,
  lastSavedHistoryIndex,
  snapshots,
  comparingSnapshotId,
  historyBytes,
  historySettings,
  canUndo = false,
  canRedo = false,
  onOpenCommandPalette,
  onOpenShortcutsDialog,
  canvasTools,
  fileSystem,
  handleFileChange,
  fileInputRef,
  setMousePos,
  setDragStartPos,
  onScalePixels,
  selectionSize,
  layoutActions,
  slots,
  floatingPanes,
  activePresetId,
  customPresets,
  workspaceLocked,
  uiVisibilityMode,
  layoutVersion,
  draggedPane,
  dragOverSlot,
  dragOverIndex,
  dragOverZone,
  activeTagPopover,
  onCloseTagPopover,
  layerPropertiesState,
  onCloseLayerProperties,
  fitTrigger,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onZoomFit,
  onSetZoom,
  onZoomSelection,
  onQuickCreate,
  onImportFile,
  onImportFiles,
  onAddImageLayers,
  onPreviewLayer,
  onRevertLayerPreview,
  onPreviewTag,
  onRevertTagPreview,
  cropSession,
}) => {
  const [tabMenu] = useState(() => createMenuController<TabMenuPayload>());

  const handleExportClick = () => {
    if (projectActions.openExportDialog) {
      projectActions.openExportDialog();
    } else {
      projectActions.downloadImage();
    }
  };

  const handleImportProject = () => {
    fileInputRef.current?.click();
  };

  const handleOpenCommandPalette = () => {
    if (onOpenCommandPalette) {
      onOpenCommandPalette();
    } else {
      commands.find((c) => c.id === 'app.commandPalette')?.perform();
    }
  };

  const handleOpenShortcuts = () => {
    if (onOpenShortcutsDialog) {
      onOpenShortcutsDialog();
    } else {
      commands.find((c) => c.id === 'app.keyboardShortcuts')?.perform();
    }
  };

  const isMac = useIsMac();
  const cmdPaletteCommand = commands.find((c) => c.id === 'app.commandPalette');
  const shortcutsCommand = commands.find((c) => c.id === 'app.keyboardShortcuts');
  const newProjectCommand = commands.find((c) => c.id === 'file.new');
  const closeTabCommand = commands.find((c) => c.id === 'file.close');
  const cmdPaletteHint = cmdPaletteCommand?.hotkey || (isMac ? '⌘K' : 'Ctrl+K');
  const shortcutsHint = shortcutsCommand?.hotkey || (isMac ? '⌘/' : 'Ctrl+/');
  const newProjectShortcut = newProjectCommand?.hotkey || undefined;
  const closeTabShortcut = closeTabCommand?.hotkey || undefined;

  // Keep TabStrip handlers referentially stable across canvas strokes and zoom ticks.
  const tabHandlersRef = useRef({
    projectActions,
    onImportFiles,
  });
  useLayoutEffect(() => {
    tabHandlersRef.current = { projectActions, onImportFiles };
  });
  const [stableTabHandlers] = useState(() => ({
    onSelectProject: (id: string) => tabHandlersRef.current.projectActions.setActiveProjectId(id),
    onCloseProject: (id: string) => tabHandlersRef.current.projectActions.closeProject(id),
    onCloseOtherProjects: (keepId: string) =>
      tabHandlersRef.current.projectActions.closeOtherProjects(keepId),
    onCloseProjectsToRight: (anchorId: string) =>
      tabHandlersRef.current.projectActions.closeProjectsToRight(anchorId),
    onCloseSavedProjects: () => tabHandlersRef.current.projectActions.closeSavedProjects(),
    onCloseAllProjects: () => tabHandlersRef.current.projectActions.closeAllProjects(),
    onDuplicateProject: (id: string) => tabHandlersRef.current.projectActions.duplicateProject(id),
    onRenameProject: (id: string, nextTitle: string) =>
      tabHandlersRef.current.projectActions.renameProject(id, nextTitle),
    onTogglePinProject: (id: string) => tabHandlersRef.current.projectActions.togglePinProject(id),
    onReorderProjects: (fromId: string, targetIndex: number) =>
      tabHandlersRef.current.projectActions.reorderProjects(fromId, targetIndex),
    onSaveProject: (targetProjectId?: string) =>
      tabHandlersRef.current.projectActions.saveProject(targetProjectId),
    onOpenSpriteProperties: (targetProjectId?: string) =>
      tabHandlersRef.current.projectActions.openSpritePropertiesDialog(targetProjectId),
    onNewProject: () => tabHandlersRef.current.projectActions.createProject(),
    onDropFiles: (files: File[]) => tabHandlersRef.current.onImportFiles?.(files),
  }));

  const isHome = activeProjectId === 'home';
  const activeLayerName = state.layers.find((l) => l.id === state.activeLayerId)?.name;

  // Prefetch the core editor workspace chunks while the user is browsing the Home screen.
  // Secondary/tabbed panels (FileTree, HistoryPanel, Preview) stay purely on-demand.
  useEffect(() => {
    if (!isHome) return;
    return scheduleIdlePrefetch(
      [Canvas, ToolRail, ToolOptionsBar, Palette, LayersPanel, Timeline],
      900
    );
  }, [isHome]);

  const dockIconForSlot = (targetSlot: DockSlotId) => {
    if (targetSlot === 'left') return <PanelLeft size={13} aria-hidden="true" />;
    if (targetSlot === 'right') return <PanelRight size={13} aria-hidden="true" />;
    return <PanelBottom size={13} aria-hidden="true" />;
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <input
        type="file"
        ref={fileInputRef}
        className="hidden"
        accept=".aseprite,.ase,.png,.jpg,.jpeg,.gif,.json,.pxa"
        onChange={handleFileChange}
      />

      <div className="z-50 flex h-8 shrink-0 items-center justify-between border-b border-border bg-card px-2 text-xs">
        <Menubar
          commands={commands}
          recentProjects={recentProjects}
          onOpenRecent={projectActions.loadRecentProject}
          onClearRecent={projectActions.clearRecents}
        />

        <div className="flex items-center gap-2">
          <WorkspaceSwitcher
            activePresetId={activePresetId}
            customPresets={customPresets}
            workspaceLocked={workspaceLocked}
            uiVisibilityMode={uiVisibilityMode}
            onApplyPreset={layoutActions.applyPreset}
            onSaveCustomPreset={layoutActions.saveCustomPreset}
            onDeleteCustomPreset={layoutActions.deleteCustomPreset}
            onResetWorkspace={layoutActions.resetActivePreset}
            onToggleWorkspaceLocked={layoutActions.toggleWorkspaceLocked}
            onToggleCanvasOnlyUi={layoutActions.toggleCanvasOnlyUi}
            onToggleDocksOnlyUi={layoutActions.toggleDocksOnlyUi}
          />

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  variant="ghost"
                  size="xs"
                  aria-label="Keyboard Shortcuts"
                  aria-keyshortcuts={chordToAriaKeyshortcuts(
                    shortcutsCommand?.canonicalShortcut,
                    isMac
                  )}
                  onClick={handleOpenShortcuts}
                  className="text-muted-foreground hover:text-foreground"
                />
              }
            >
              <Keyboard size={13} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>
              Keyboard Shortcuts
              {shortcutsHint && <TooltipShortcut>{shortcutsHint}</TooltipShortcut>}
            </TooltipContent>
          </Tooltip>

          <Button
            variant="outline"
            size="xs"
            aria-keyshortcuts={chordToAriaKeyshortcuts(
              cmdPaletteCommand?.canonicalShortcut,
              isMac
            )}
            onClick={handleOpenCommandPalette}
            className="text-muted-foreground hover:text-foreground"
          >
            <CommandIcon size={11} aria-hidden="true" />
            <span>Commands</span>
            <kbd className="font-mono text-[11px] text-muted-foreground/80">
              {cmdPaletteHint}
            </kbd>
          </Button>

          {!isHome && (
            <Button variant="primary" size="xs" onClick={handleExportClick}>
              <Download size={12} aria-hidden="true" />
              <span>Export</span>
            </Button>
          )}
        </div>
      </div>

      <TabStrip
        tabs={tabs}
        activeProjectId={activeProjectId}
        onSelectProject={stableTabHandlers.onSelectProject}
        onCloseProject={stableTabHandlers.onCloseProject}
        onCloseOtherProjects={stableTabHandlers.onCloseOtherProjects}
        onCloseProjectsToRight={stableTabHandlers.onCloseProjectsToRight}
        onCloseSavedProjects={stableTabHandlers.onCloseSavedProjects}
        onCloseAllProjects={stableTabHandlers.onCloseAllProjects}
        onDuplicateProject={stableTabHandlers.onDuplicateProject}
        onRenameProject={stableTabHandlers.onRenameProject}
        onTogglePinProject={stableTabHandlers.onTogglePinProject}
        onReorderProjects={stableTabHandlers.onReorderProjects}
        onSaveProject={stableTabHandlers.onSaveProject}
        onOpenSpriteProperties={stableTabHandlers.onOpenSpriteProperties}
        onNewProject={stableTabHandlers.onNewProject}
        onDropFiles={onImportFiles ? stableTabHandlers.onDropFiles : undefined}
        newProjectShortcut={newProjectShortcut}
        closeTabShortcut={closeTabShortcut}
      />

      {isHome ? (
        <Home
          onCreateProject={projectActions.createProject}
          onImportProject={handleImportProject}
          onImportFile={onImportFile}
          onQuickCreate={onQuickCreate}
          recentProjects={recentProjects}
          onOpenRecent={projectActions.loadRecentProject}
          onClearRecent={projectActions.clearRecents}
        />
      ) : (
        <DesktopWorkspace
          state={state}
          updateState={updateState}
          projectActions={projectActions}
          history={history}
          historyIndex={historyIndex}
          lastSavedHistoryIndex={lastSavedHistoryIndex}
          snapshots={snapshots}
          comparingSnapshotId={comparingSnapshotId}
          historyBytes={historyBytes}
          historySettings={historySettings}
          canUndo={canUndo}
          canRedo={canRedo}
          canvasTools={canvasTools}
          fileSystem={fileSystem}
          setMousePos={setMousePos}
          setDragStartPos={setDragStartPos}
          onScalePixels={onScalePixels}
          layoutActions={layoutActions}
          slots={slots}
          floatingPanes={floatingPanes}
          workspaceLocked={workspaceLocked}
          uiVisibilityMode={uiVisibilityMode}
          layoutVersion={layoutVersion}
          draggedPane={draggedPane}
          dragOverSlot={dragOverSlot}
          dragOverIndex={dragOverIndex}
          dragOverZone={dragOverZone}
          activeTagPopover={activeTagPopover}
          onCloseTagPopover={onCloseTagPopover}
          layerPropertiesState={layerPropertiesState}
          onCloseLayerProperties={onCloseLayerProperties}
          fitTrigger={fitTrigger}
          onZoomFit={onZoomFit}
          onPreviewLayer={onPreviewLayer}
          onRevertLayerPreview={onRevertLayerPreview}
          onPreviewTag={onPreviewTag}
          onRevertTagPreview={onRevertTagPreview}
          onAddImageLayers={onAddImageLayers}
          tabMenu={tabMenu}
          cropSession={cropSession}
        />
      )}

      <Menu controller={tabMenu}>
        <MenuContent<TabMenuPayload> align="start" className="w-56">
          {(menuState) => {
            const ctx = menuState.payload;
            if (!ctx) return null;
            const title = getPaneTitle(ctx.paneId);
            const isFloating = ctx.slotId === 'floating';
            const slotObj = !isFloating ? slots[ctx.slotId] : null;
            const groupObj =
              slotObj && ctx.groupId ? slotObj.groups.find((g) => g.id === ctx.groupId) : null;
            const paneIndex = groupObj ? groupObj.panes.indexOf(ctx.paneId) : -1;
            const floatingObj = isFloating
              ? floatingPanes.find((fp) => fp.id === ctx.paneId)
              : null;

            return (
              <>
                <MenuGroup>
                  <MenuGroupLabel>
                    {title}
                    {workspaceLocked ? ' (Locked)' : ''}
                  </MenuGroupLabel>
                  <MenuItem
                    value="close-tab"
                    disabled={workspaceLocked}
                    onSelect={() => layoutActions.handleClosePane(ctx.paneId)}
                  >
                    <MenuItemIcon>
                      <X size={13} aria-hidden="true" />
                    </MenuItemIcon>
                    <span>Close Panel</span>
                  </MenuItem>

                  {!isFloating && ctx.groupId && (
                    <MenuItem
                      value="close-others"
                      disabled={workspaceLocked || !groupObj || groupObj.panes.length <= 1}
                      onSelect={() =>
                        layoutActions.handleCloseOtherPanesInGroup(
                          ctx.slotId as DockSlotId,
                          ctx.groupId!,
                          ctx.paneId
                        )
                      }
                    >
                      <MenuItemIcon>
                        <Minus size={13} aria-hidden="true" />
                      </MenuItemIcon>
                      <span>Close Other Panels</span>
                    </MenuItem>
                  )}

                  {!isFloating && (
                    <MenuItem
                      value="close-all-dock"
                      destructive
                      disabled={workspaceLocked}
                      data-agent-confirm={`Close all panels in ${ctx.slotId} dock`}
                      onSelect={() =>
                        layoutActions.handleCloseAllPanesInSlot(ctx.slotId as DockSlotId)
                      }
                    >
                      <MenuItemIcon>
                        <X size={13} aria-hidden="true" className="text-destructive" />
                      </MenuItemIcon>
                      <span>Close All Panels in Dock</span>
                    </MenuItem>
                  )}
                </MenuGroup>

                {!isFloating && ctx.groupId && groupObj && groupObj.panes.length > 1 && (
                  <>
                    <MenuSeparator />
                    <MenuGroup>
                      <MenuItem
                        value="move-tab-left"
                        disabled={workspaceLocked || paneIndex <= 0}
                        onSelect={() =>
                          layoutActions.reorderPaneInGroup(
                            ctx.slotId as DockSlotId,
                            ctx.groupId!,
                            ctx.paneId,
                            -1
                          )
                        }
                      >
                        <MenuItemIcon>
                          <ArrowLeft size={13} aria-hidden="true" />
                        </MenuItemIcon>
                        <span>Move Tab Left</span>
                      </MenuItem>
                      <MenuItem
                        value="move-tab-right"
                        disabled={workspaceLocked || paneIndex >= groupObj.panes.length - 1}
                        onSelect={() =>
                          layoutActions.reorderPaneInGroup(
                            ctx.slotId as DockSlotId,
                            ctx.groupId!,
                            ctx.paneId,
                            1
                          )
                        }
                      >
                        <MenuItemIcon>
                          <ArrowRight size={13} aria-hidden="true" />
                        </MenuItemIcon>
                        <span>Move Tab Right</span>
                      </MenuItem>
                    </MenuGroup>
                  </>
                )}

                {!isFloating && (
                  <>
                    {ctx.groupId && (
                      <>
                        <MenuSeparator />
                        <MenuGroup>
                          <MenuItem
                            value="split-down"
                            disabled={workspaceLocked || !groupObj || groupObj.panes.length <= 1}
                            onSelect={() =>
                              layoutActions.splitGroup(
                                ctx.slotId as DockSlotId,
                                ctx.groupId!,
                                ctx.paneId,
                                'vertical'
                              )
                            }
                          >
                            <MenuItemIcon>
                              <FlipVertical size={13} aria-hidden="true" />
                            </MenuItemIcon>
                            <span>Split Down</span>
                          </MenuItem>
                          <MenuItem
                            value="split-right"
                            disabled={workspaceLocked || !groupObj || groupObj.panes.length <= 1}
                            onSelect={() =>
                              layoutActions.splitGroup(
                                ctx.slotId as DockSlotId,
                                ctx.groupId!,
                                ctx.paneId,
                                'horizontal'
                              )
                            }
                          >
                            <MenuItemIcon>
                              <FlipVertical size={13} aria-hidden="true" className="rotate-90" />
                            </MenuItemIcon>
                            <span>Split Right</span>
                          </MenuItem>
                          {slotObj && slotObj.groups.length > 1 && (
                            <MenuItem
                              value="unsplit"
                              disabled={workspaceLocked}
                              onSelect={() =>
                                layoutActions.unsplitSlot(ctx.slotId as DockSlotId)
                              }
                            >
                              <MenuItemIcon>
                                <ArrowRightLeft size={13} aria-hidden="true" />
                              </MenuItemIcon>
                              <span>Merge Split Groups</span>
                            </MenuItem>
                          )}
                        </MenuGroup>
                      </>
                    )}

                    <MenuSeparator />
                    <MenuGroup>
                      <MenuItem
                        value="float"
                        disabled={workspaceLocked}
                        onSelect={() =>
                          layoutActions.floatPane(ctx.paneId, ctx.slotId, ctx.groupId, 160, 120)
                        }
                      >
                        <MenuItemIcon>
                          <Move size={13} aria-hidden="true" />
                        </MenuItemIcon>
                        <span>Float Window</span>
                      </MenuItem>
                      {DOCK_SLOTS.filter((s) => s !== ctx.slotId).map((targetSlot) => (
                        <MenuItem
                          key={targetSlot}
                          value={`move-${targetSlot}`}
                          disabled={workspaceLocked}
                          onSelect={() => layoutActions.handleAddPaneToSlot(targetSlot, ctx.paneId)}
                        >
                          <MenuItemIcon>{dockIconForSlot(targetSlot)}</MenuItemIcon>
                          <span>Move to {getSlotLabel(targetSlot)} Dock</span>
                        </MenuItem>
                      ))}
                    </MenuGroup>
                  </>
                )}

                {isFloating && (
                  <>
                    <MenuSeparator />
                    <MenuGroup>
                      <MenuItem
                        value="toggle-shade"
                        onSelect={() => layoutActions.toggleShadeFloatingPane(ctx.paneId)}
                      >
                        <MenuItemIcon>
                          {floatingObj?.shaded ? (
                            <ChevronDown size={13} aria-hidden="true" />
                          ) : (
                            <ChevronUp size={13} aria-hidden="true" />
                          )}
                        </MenuItemIcon>
                        <span>{floatingObj?.shaded ? 'Expand Window' : 'Shade Window'}</span>
                      </MenuItem>
                      <MenuItem
                        value="reset-float-size"
                        disabled={workspaceLocked}
                        onSelect={() => layoutActions.resetFloatingPaneSize(ctx.paneId)}
                      >
                        <MenuItemIcon>
                          <RotateCcw size={13} aria-hidden="true" />
                        </MenuItemIcon>
                        <span>Reset Window Size</span>
                      </MenuItem>
                    </MenuGroup>
                    <MenuSeparator />
                    <MenuGroup>
                      {DOCK_SLOTS.map((targetSlot) => (
                        <MenuItem
                          key={targetSlot}
                          value={`dock-${targetSlot}`}
                          disabled={workspaceLocked}
                          onSelect={() => layoutActions.handleAddPaneToSlot(targetSlot, ctx.paneId)}
                        >
                          <MenuItemIcon>{dockIconForSlot(targetSlot)}</MenuItemIcon>
                          <span>Dock to {getSlotLabel(targetSlot)}</span>
                        </MenuItem>
                      ))}
                    </MenuGroup>
                  </>
                )}
              </>
            );
          }}
        </MenuContent>
      </Menu>

      <StatusBar
        tool={state.tool}
        inkType={state.inkType}
        smudgeMode={state.smudgeMode}
        width={state.width}
        height={state.height}
        activeFrameIndex={state.activeFrameIndex}
        frameCount={state.frames.length}
        zoom={state.zoom}
        activeLayerName={activeLayerName}
        isHome={isHome}
        selectionSize={selectionSize}
        colorMode={state.colorMode}
        pixelRatio={state.pixelRatio}
        guides={state.guides}
        gridConfig={state.grid}
        sliceCount={state.slices?.length ?? 0}
        showPixelGrid={state.showGrid}
        tiledMode={state.tiled}
        onionSkin={state.onionSkin}
        onZoomIn={onZoomIn}
        onZoomOut={onZoomOut}
        onZoomReset={onZoomReset}
        onZoomFit={onZoomFit}
        onSetZoom={onSetZoom}
        onZoomSelection={onZoomSelection}
        onSelectFrame={(idx) =>
          updateState((prev) => ({
            ...prev,
            activeFrameIndex: idx,
            selectedFrameIndices: [idx],
          }))
        }
        onOpenCanvasSize={projectActions.openResizeDialog}
        onOpenSpriteProperties={projectActions.openSpritePropertiesDialog}
        onTogglePixelGrid={() =>
          updateState((prev) => ({ ...prev, showGrid: !prev.showGrid }))
        }
        onToggleTiledMode={() =>
          updateState((prev) => ({ ...prev, tiled: !prev.tiled }))
        }
        onToggleOnionSkin={() =>
          updateState((prev) => ({ ...prev, onionSkin: !prev.onionSkin }))
        }
        onUpdateGuides={projectActions.updateGuides}
        onOpenGuideDialog={projectActions.openGuideDialog}
      />
    </div>
  );
};
