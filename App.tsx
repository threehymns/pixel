import React, { useState, useRef, useEffect } from 'react';
import type { CommandPaletteContext } from './components/CommandPalette';
import type { SizingDialogMode } from './components/CanvasResizeDialog';
import type { ReferenceImageConfig } from './components/ReferenceImageDialog';
import type { ExportFormat } from './components/ExportDialog';
import type { SpritePropertiesUpdate } from './components/SpritePropertiesDialog';
import { StudioToaster, toast } from './components/ui/toast';
import { StudioConfirmHost } from './components/ui/alert-dialog';
import { Layer, FrameTag, ProjectState, ColorMode, Slice, PixelHistoryPatch, ToolType, CanvasGuide } from './types';
import { MAX_ZOOM, MIN_ZOOM } from './constants';
import {
  AppShellLoadingFallback,
  DialogLoadingFallback,
  LazyChunkBoundary,
  lazyWithRetry,
  scheduleIdlePrefetch,
} from './utils/lazyLoad';

// Lazy Layouts (prevents desktop from downloading motion/react mobile UI and vice versa)
const DesktopLayout = lazyWithRetry(
  () => import('./components/DesktopLayout'),
  'DesktopLayout'
);
const MobileLayout = lazyWithRetry(
  () => import('./components/MobileLayout'),
  'MobileLayout'
);

// Lazy Dialogs (loaded on demand when opened)
const CommandPalette = lazyWithRetry(
  () => import('./components/CommandPalette'),
  'CommandPalette'
);
const KeyboardShortcutsDialog = lazyWithRetry(
  () => import('./components/commands/KeyboardShortcutsDialog'),
  'KeyboardShortcutsDialog'
);
const NewProjectDialog = lazyWithRetry(
  () => import('./components/NewProjectDialog'),
  'NewProjectDialog'
);
const CanvasResizeDialog = lazyWithRetry(
  () => import('./components/CanvasResizeDialog'),
  'CanvasResizeDialog'
);
const ReferenceImageDialog = lazyWithRetry(
  () => import('./components/ReferenceImageDialog'),
  'ReferenceImageDialog'
);
const ExportDialog = lazyWithRetry(
  () => import('./components/ExportDialog'),
  'ExportDialog'
);
const SpritePropertiesDialog = lazyWithRetry(
  () => import('./components/SpritePropertiesDialog'),
  'SpritePropertiesDialog'
);
const LayerPropertiesDialog = lazyWithRetry(
  () => import('./components/LayerPropertiesDialog'),
  'LayerPropertiesDialog'
);
const AnimationTagDialog = lazyWithRetry(
  () => import('./components/AnimationTagPopover'),
  'AnimationTagDialog'
);
const SlicesDialog = lazyWithRetry(
  () => import('./components/SlicesDialog'),
  'SlicesDialog'
);
const OutlineDialog = lazyWithRetry(
  () => import('./components/OutlineDialog'),
  'OutlineDialog'
);
const GuideLayoutDialog = lazyWithRetry(
  () => import('./components/viewport/GuideLayoutDialog'),
  'GuideLayoutDialog'
);

// Hooks
import { useProject, ProjectStateUpdater } from './hooks/useProject';
import { useCanvasTools } from './hooks/useCanvasTools';
import { useCropSession } from './hooks/useCropSession';
import { useAppCommands } from './hooks/useAppCommands';
import { useKeyboard } from './hooks/useKeyboard';
import { useFileSystem } from './hooks/useFileSystem';
import { useMobile } from './hooks/useMobile';
import { useLayout } from './hooks/useLayout';
import { isPaneVisibleInWorkspace } from './components/workspace/workspacePresets';
import { setCursorMousePos, setCursorDragStartPos } from './hooks/useCursorStore';
import {
  getCanvasViewport,
  requestCanvasFit,
  requestCanvasFitRect,
  requestCanvasZoom,
} from './hooks/useViewportStore';
import { getViewportOverlaySettings } from './components/viewport/viewportSettings';
import { clampZoom, getNextZoomStop } from './components/viewport/viewportUtils';
import { setStatusMessage } from './hooks/useStatusStore';
import { isFileDragEvent, isImageFile, isOpenableFile } from './utils/fileDrop';

const EMPTY_COMMANDS: any[] = [];
const CLOSED_LAYER_PROPS = { isOpen: false, layer: null };
const CLOSED_TAG_PROPS = { isOpen: false, tag: null, isNew: false };

interface AppDialogsProps {
  isCmdPaletteOpen: boolean;
  onCloseCmdPalette: () => void;
  commandPaletteContext?: CommandPaletteContext;
  isShortcutsDialogOpen: boolean;
  onCloseShortcutsDialog: () => void;
  commands: any[];
  isNewProjectDialogOpen: boolean;
  onCloseNewProjectDialog: () => void;
  onCreateProject: any;
  existingProjectCount: number;
  isResizeCanvasDialogOpen: boolean;
  resizeDialogMode: SizingDialogMode;
  onCloseResizeCanvasDialog: () => void;
  onResizeCanvas: any;
  onResampleSprite: any;
  isReferenceImageDialogOpen: boolean;
  onCloseReferenceImageDialog: () => void;
  onSetReferenceImage: (config: ReferenceImageConfig | null) => void;
  onPreviewReferenceImage: (config: ReferenceImageConfig | null) => void;
  onRevertReferenceImage: (snapshot: ReferenceImageConfig | null) => void;
  exportDialog: { isOpen: boolean; initialFormat?: ExportFormat };
  onCloseExportDialog: () => void;
  isSpritePropertiesOpen: boolean;
  onCloseSpriteProperties: () => void;
  onUpdateSpriteProperties: (props: SpritePropertiesUpdate) => void;
  onPreviewSpriteProperties: (props: SpritePropertiesUpdate) => void;
  onRevertSpriteProperties: (snapshot: SpritePropertiesUpdate) => void;
  isSlicesOpen: boolean;
  onCloseSlices: () => void;
  onUpdateSlices: (slices: Slice[]) => void;
  onPreviewSlices: (slices: Slice[]) => void;
  onRevertSlices: (snapshot: Slice[]) => void;
  isOutlineDialogOpen: boolean;
  onCloseOutlineDialog: () => void;
  onOutlinePreview: (previewState: ProjectState) => void;
  onOutlineConfirm: (finalState: ProjectState, actionSummary: string) => void;
  onOutlineCancel: (originalState?: ProjectState) => void;
  showModalLayerProperties: boolean;
  layerPropertiesLayer: Layer | null;
  onCloseLayerProperties: () => void;
  onUpdateLayer: (id: string, updates: Partial<Layer>) => void;
  onPreviewLayer: (id: string, updates: Partial<Layer>) => void;
  onRevertLayerPreview: (id: string, snapshot: Partial<Layer>) => void;
  showModalTagProperties: boolean;
  tagPropertiesTag: FrameTag | null;
  tagPropertiesIsNew: boolean;
  onCloseTagProperties: () => void;
  onSaveTag: (tag: FrameTag) => void;
  onDeleteTag: (tagId: string) => void;
  onPreviewTag: (tag: FrameTag) => void;
  onRevertTagPreview: (snapshotTag: FrameTag | null) => void;
  guideDialog: {
    isOpen: boolean;
    mode: 'single' | 'layout';
    editGuideId?: string;
    defaultOrientation?: 'horizontal' | 'vertical';
    defaultPosition?: number;
  };
  onCloseGuideDialog: () => void;
  onUpdateGuides: (guides: CanvasGuide[], actionLabel?: string) => void;
  dialogState: ProjectState | null;
}

const AppDialogs: React.FC<AppDialogsProps> = ({
  isCmdPaletteOpen,
  onCloseCmdPalette,
  commandPaletteContext,
  isShortcutsDialogOpen,
  onCloseShortcutsDialog,
  commands,
  isNewProjectDialogOpen,
  onCloseNewProjectDialog,
  onCreateProject,
  existingProjectCount,
  isResizeCanvasDialogOpen,
  resizeDialogMode,
  onCloseResizeCanvasDialog,
  onResizeCanvas,
  onResampleSprite,
  isReferenceImageDialogOpen,
  onCloseReferenceImageDialog,
  onSetReferenceImage,
  onPreviewReferenceImage,
  onRevertReferenceImage,
  exportDialog,
  onCloseExportDialog,
  isSpritePropertiesOpen,
  onCloseSpriteProperties,
  onUpdateSpriteProperties,
  onPreviewSpriteProperties,
  onRevertSpriteProperties,
  isSlicesOpen,
  onCloseSlices,
  onUpdateSlices,
  onPreviewSlices,
  onRevertSlices,
  isOutlineDialogOpen,
  onCloseOutlineDialog,
  onOutlinePreview,
  onOutlineConfirm,
  onOutlineCancel,
  showModalLayerProperties,
  layerPropertiesLayer,
  onCloseLayerProperties,
  onUpdateLayer,
  onPreviewLayer,
  onRevertLayerPreview,
  showModalTagProperties,
  tagPropertiesTag,
  tagPropertiesIsNew,
  onCloseTagProperties,
  onSaveTag,
  onDeleteTag,
  onPreviewTag,
  onRevertTagPreview,
  guideDialog,
  onCloseGuideDialog,
  onUpdateGuides,
  dialogState,
}) => {
  return (
    <>
      {isCmdPaletteOpen && (
        <LazyChunkBoundary
          label="Command Palette"
          variant="overlay"
          resetKey={isCmdPaletteOpen}
          onDismiss={onCloseCmdPalette}
          fallback={<DialogLoadingFallback label="Loading commands…" />}
        >
          <CommandPalette
            isOpen={isCmdPaletteOpen}
            onClose={onCloseCmdPalette}
            commands={commands}
            context={commandPaletteContext}
          />
        </LazyChunkBoundary>
      )}

      {isShortcutsDialogOpen && (
        <LazyChunkBoundary
          label="Keyboard Shortcuts"
          variant="overlay"
          resetKey={isShortcutsDialogOpen}
          onDismiss={onCloseShortcutsDialog}
          fallback={<DialogLoadingFallback label="Loading shortcuts…" />}
        >
          <KeyboardShortcutsDialog
            isOpen={isShortcutsDialogOpen}
            onClose={onCloseShortcutsDialog}
            commands={commands}
          />
        </LazyChunkBoundary>
      )}

      {isNewProjectDialogOpen && (
        <LazyChunkBoundary
          label="New Project dialog"
          variant="overlay"
          resetKey={isNewProjectDialogOpen}
          onDismiss={onCloseNewProjectDialog}
          fallback={<DialogLoadingFallback label="Loading dialog…" />}
        >
          <NewProjectDialog
            isOpen={isNewProjectDialogOpen}
            onClose={onCloseNewProjectDialog}
            onCreate={onCreateProject}
            existingProjectCount={existingProjectCount}
          />
        </LazyChunkBoundary>
      )}

      {isResizeCanvasDialogOpen && dialogState && (
        <LazyChunkBoundary
          label="Resize dialog"
          variant="overlay"
          resetKey={isResizeCanvasDialogOpen}
          onDismiss={onCloseResizeCanvasDialog}
          fallback={<DialogLoadingFallback label="Loading resize dialog…" />}
        >
          <CanvasResizeDialog
            isOpen={isResizeCanvasDialogOpen}
            onClose={onCloseResizeCanvasDialog}
            currentWidth={dialogState.width}
            currentHeight={dialogState.height}
            state={dialogState}
            initialMode={resizeDialogMode}
            onResize={onResizeCanvas}
            onResample={onResampleSprite}
          />
        </LazyChunkBoundary>
      )}

      {isReferenceImageDialogOpen && dialogState && (
        <LazyChunkBoundary
          label="Reference Image dialog"
          variant="overlay"
          resetKey={isReferenceImageDialogOpen}
          onDismiss={onCloseReferenceImageDialog}
          fallback={<DialogLoadingFallback label="Loading dialog…" />}
        >
          <ReferenceImageDialog
            isOpen={isReferenceImageDialogOpen}
            onClose={onCloseReferenceImageDialog}
            referenceImage={dialogState.referenceImage}
            onUpdate={onSetReferenceImage}
            onPreview={onPreviewReferenceImage}
            onRevertPreview={onRevertReferenceImage}
          />
        </LazyChunkBoundary>
      )}

      {exportDialog.isOpen && dialogState && (
        <LazyChunkBoundary
          label="Export dialog"
          variant="overlay"
          resetKey={exportDialog.isOpen}
          onDismiss={onCloseExportDialog}
          fallback={<DialogLoadingFallback label="Loading exporter…" />}
        >
          <ExportDialog
            isOpen={exportDialog.isOpen}
            onClose={onCloseExportDialog}
            state={dialogState}
            initialFormat={exportDialog.initialFormat}
          />
        </LazyChunkBoundary>
      )}

      {isSpritePropertiesOpen && dialogState && (
        <LazyChunkBoundary
          label="Sprite Properties"
          variant="overlay"
          resetKey={isSpritePropertiesOpen}
          onDismiss={onCloseSpriteProperties}
          fallback={<DialogLoadingFallback label="Loading properties…" />}
        >
          <SpritePropertiesDialog
            isOpen={isSpritePropertiesOpen}
            onClose={onCloseSpriteProperties}
            state={dialogState}
            onUpdateSpriteProperties={onUpdateSpriteProperties}
            onPreviewSpriteProperties={onPreviewSpriteProperties}
            onRevertPreview={onRevertSpriteProperties}
          />
        </LazyChunkBoundary>
      )}

      {isSlicesOpen && dialogState && (
        <LazyChunkBoundary
          label="Slices dialog"
          variant="overlay"
          resetKey={isSlicesOpen}
          onDismiss={onCloseSlices}
          fallback={<DialogLoadingFallback label="Loading slices…" />}
        >
          <SlicesDialog
            isOpen={isSlicesOpen}
            onClose={onCloseSlices}
            state={dialogState}
            onUpdateSlices={onUpdateSlices}
            onPreviewSlices={onPreviewSlices}
            onRevertPreview={onRevertSlices}
          />
        </LazyChunkBoundary>
      )}

      {isOutlineDialogOpen && dialogState && (
        <LazyChunkBoundary
          label="Outline dialog"
          variant="overlay"
          resetKey={isOutlineDialogOpen}
          onDismiss={onCloseOutlineDialog}
          fallback={<DialogLoadingFallback label="Loading outline tool…" />}
        >
          <OutlineDialog
            isOpen={isOutlineDialogOpen}
            onClose={onCloseOutlineDialog}
            state={dialogState}
            onPreview={onOutlinePreview}
            onConfirm={onOutlineConfirm}
            onCancel={onOutlineCancel}
          />
        </LazyChunkBoundary>
      )}

      {showModalLayerProperties && layerPropertiesLayer && (
        <LazyChunkBoundary
          label="Layer Properties"
          variant="overlay"
          resetKey={showModalLayerProperties}
          onDismiss={onCloseLayerProperties}
          fallback={<DialogLoadingFallback label="Loading properties…" />}
        >
          <LayerPropertiesDialog
            isOpen={showModalLayerProperties}
            onClose={onCloseLayerProperties}
            layer={layerPropertiesLayer}
            onUpdateLayer={onUpdateLayer}
            onPreviewLayer={onPreviewLayer}
            onRevertPreview={onRevertLayerPreview}
          />
        </LazyChunkBoundary>
      )}

      {showModalTagProperties && tagPropertiesTag && dialogState && (
        <LazyChunkBoundary
          label="Tag Properties"
          variant="overlay"
          resetKey={showModalTagProperties}
          onDismiss={onCloseTagProperties}
          fallback={<DialogLoadingFallback label="Loading tag editor…" />}
        >
          <AnimationTagDialog
            isOpen={showModalTagProperties}
            tag={tagPropertiesTag}
            isNew={tagPropertiesIsNew}
            totalFrames={dialogState.frames.length}
            frames={dialogState.frames}
            onSave={onSaveTag}
            onClose={onCloseTagProperties}
            onDelete={onDeleteTag}
            onPreviewTag={onPreviewTag}
            onRevertPreview={onRevertTagPreview}
          />
        </LazyChunkBoundary>
      )}

      {guideDialog.isOpen && dialogState && (
        <LazyChunkBoundary
          label="Guide Layout dialog"
          variant="overlay"
          resetKey={guideDialog.isOpen}
          onDismiss={onCloseGuideDialog}
          fallback={<DialogLoadingFallback label="Loading guides…" />}
        >
          <GuideLayoutDialog
            isOpen={guideDialog.isOpen}
            onClose={onCloseGuideDialog}
            spriteWidth={dialogState.width}
            spriteHeight={dialogState.height}
            existingGuides={dialogState.guides ?? []}
            initialMode={guideDialog.mode}
            editingGuide={
              guideDialog.editGuideId
                ? (dialogState.guides ?? []).find((g) => g.id === guideDialog.editGuideId) ?? null
                : null
            }
            defaultOrientation={guideDialog.defaultOrientation}
            defaultPosition={guideDialog.defaultPosition}
            onApplyGuides={onUpdateGuides}
          />
        </LazyChunkBoundary>
      )}
    </>
  );
};

export default function App() {
  const [isCmdPaletteOpen, setIsCmdPaletteOpen] = useState(false);
  const [isShortcutsDialogOpen, setIsShortcutsDialogOpen] = useState(false);
  const [isNewProjectDialogOpen, setIsNewProjectDialogOpen] = useState(false);
  const [isResizeCanvasDialogOpen, setIsResizeCanvasDialogOpen] = useState(false);
  const [resizeDialogMode, setResizeDialogMode] = useState<SizingDialogMode>('canvas');
  const [isReferenceImageDialogOpen, setIsReferenceImageDialogOpen] = useState(false);
  const [isSpritePropertiesOpen, setIsSpritePropertiesOpen] = useState(false);
  const [isSlicesOpen, setIsSlicesOpen] = useState(false);
  const [isOutlineDialogOpen, setIsOutlineDialogOpen] = useState(false);
  const [fitTrigger, setFitTrigger] = useState(0);

  const [layerPropertiesState, setLayerPropertiesState] = useState<{
    isOpen: boolean;
    layer: Layer | null;
  }>(CLOSED_LAYER_PROPS);
  const [tagPropertiesState, setTagPropertiesState] = useState<{
    isOpen: boolean;
    tag: FrameTag | null;
    isNew: boolean;
  }>(CLOSED_TAG_PROPS);
  const [exportDialog, setExportDialog] = useState<{
    isOpen: boolean;
    initialFormat?: ExportFormat;
  }>({
    isOpen: false,
    initialFormat: undefined,
  });
  const [guideDialog, setGuideDialog] = useState<{
    isOpen: boolean;
    mode: 'single' | 'layout';
    editGuideId?: string;
    defaultOrientation?: 'horizontal' | 'vertical';
    defaultPosition?: number;
  }>({
    isOpen: false,
    mode: 'single',
  });

  const openGuideDialog = (opts?: {
    mode?: 'single' | 'layout';
    editGuideId?: string;
    defaultOrientation?: 'horizontal' | 'vertical';
    defaultPosition?: number;
  }) => {
    setGuideDialog({
      isOpen: true,
      mode: opts?.mode ?? 'single',
      editGuideId: opts?.editGuideId,
      defaultOrientation: opts?.defaultOrientation,
      defaultPosition: opts?.defaultPosition,
    });
  };
  const closeGuideDialog = () => setGuideDialog((prev) => ({ ...prev, isOpen: false }));

  const openExportDialog = (format?: ExportFormat) => {
    setExportDialog({ isOpen: true, initialFormat: format });
  };
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewTagIdRef = useRef<string | null>(null);

  const isMobile = useMobile();

  const project = useProject();
  const fileSystem = useFileSystem();
  const layout = useLayout();
  const {
    actions: projectActions,
    state,
    projects,
    tabs,
    activeProjectId,
    recentProjects,
    history,
    historyIndex,
    lastSavedHistoryIndex,
    snapshots,
    comparingSnapshotId,
    historyBytes,
    historySettings,
    canUndo,
    canRedo,
  } = project;
  const { actions: layoutActions } = layout;
  const { updateState, getActiveState, getActiveHistoryInfo } = projectActions;

  const updateStateWithStatus = (
    newState: ProjectStateUpdater,
    config?: { action: string; tool?: ToolType; patch?: PixelHistoryPatch }
  ) => {
    updateState(newState, config);
    if (config?.action) {
      setStatusMessage({ text: config.action, type: 'info' });
    }
  };

  const canvasTools = useCanvasTools(state, updateStateWithStatus);
  const cropSession = useCropSession({
    state,
    updateState: updateStateWithStatus,
    cropToRect: projectActions.cropToRect,
  });

  useEffect(() => {
    const preventFileDropDefault = (e: DragEvent) => {
      if (isFileDragEvent(e)) {
        e.preventDefault();
      }
    };
    window.addEventListener('dragover', preventFileDropDefault);
    window.addEventListener('drop', preventFileDropDefault);
    return () => {
      window.removeEventListener('dragover', preventFileDropDefault);
      window.removeEventListener('drop', preventFileDropDefault);
    };
  }, []);

  // Warm the most frequently opened dialogs once initial paint completes and browser is idle.
  useEffect(() => {
    return scheduleIdlePrefetch([NewProjectDialog, CommandPalette, ExportDialog], 2000);
  }, []);

  const handleOpenFile = () => {
    fileInputRef.current?.click();
  };

  const handleImportFile = async (file: File) => {
    const ok = await projectActions.loadProjectFromFile(file);
    if (ok) {
      setStatusMessage({ text: `Opened ${file.name}`, type: 'success' });
      toast.success(`Opened ${file.name}`);
    } else {
      setStatusMessage({ text: `Failed to open ${file.name}`, type: 'error' });
      toast.error(`Failed to open ${file.name}`);
    }
  };

  const handleImportFiles = async (files: File[]) => {
    const supported = files.filter(isOpenableFile);
    if (supported.length === 0) {
      const msg = 'Unsupported file type. Drop an image or project file.';
      setStatusMessage({ text: msg, type: 'error' });
      toast.error(msg);
      return;
    }

    let openedCount = 0;
    let failedCount = 0;
    for (const file of supported) {
      const ok = await projectActions.loadProjectFromFile(file);
      if (ok) openedCount++;
      else failedCount++;
    }

    if (openedCount === 1 && failedCount === 0) {
      const msg = `Opened ${supported[0].name}`;
      setStatusMessage({ text: msg, type: 'success' });
      toast.success(msg);
    } else if (openedCount > 1 && failedCount === 0) {
      const msg = `Opened ${openedCount} files in new tabs`;
      setStatusMessage({ text: msg, type: 'success' });
      toast.success(msg);
    } else if (openedCount > 0 && failedCount > 0) {
      const msg = `Opened ${openedCount} file(s); ${failedCount} failed`;
      setStatusMessage({ text: msg, type: 'info' });
      toast.info(msg);
    } else {
      const msg =
        supported.length === 1
          ? `Failed to open ${supported[0].name}`
          : 'Failed to open dropped files';
      setStatusMessage({ text: msg, type: 'error' });
      toast.error(msg);
    }
  };

  const handleAddImageLayers = async (files: File[]) => {
    const imageFiles = files.filter(isImageFile);
    if (imageFiles.length === 0) {
      const msg = 'Drop image files to add them as layers.';
      setStatusMessage({ text: msg, type: 'error' });
      toast.error(msg);
      return;
    }

    const result = await projectActions.addLayersFromFiles(imageFiles);
    if (result.addedCount === 1 && result.failedCount === 0) {
      const msg = `Added layer "${result.layerNames[0]}"`;
      setStatusMessage({ text: msg, type: 'success' });
      toast.success(msg);
    } else if (result.addedCount > 1 && result.failedCount === 0) {
      const msg = `Added ${result.addedCount} layers`;
      setStatusMessage({ text: msg, type: 'success' });
      toast.success(msg);
    } else if (result.addedCount > 0 && result.failedCount > 0) {
      const msg = `Added ${result.addedCount} layer(s); ${result.failedCount} failed`;
      setStatusMessage({ text: msg, type: 'info' });
      toast.info(msg);
    } else if (result.failedCount > 0) {
      const msg = 'Failed to import dropped image(s) as layers';
      setStatusMessage({ text: msg, type: 'error' });
      toast.error(msg);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleImportFile(file);
    }
    if (e.target) e.target.value = '';
  };

  const handleQuickCreate = (width: number, height: number) => {
    projectActions.createProject({
      width,
      height,
      colorMode: 'rgba',
      title: `Untitled-${projects.length + 1}`,
    });
    setStatusMessage({ text: `Created ${width}×${height} canvas`, type: 'success' });
  };

  const handleZoomToLevel = (targetZoom: number, centerSprite = false) => {
    const clamped = clampZoom(targetZoom);
    const active = getActiveState();
    requestCanvasZoom(active.id, clamped, { centerSprite });
  };

  const handleZoomIn = () => {
    const active = getActiveState();
    const vp = getCanvasViewport();
    const curZoom = vp && vp.projectId === active.id ? vp.zoom : active.zoom;
    const next = getNextZoomStop(curZoom, 'in', getViewportOverlaySettings().integerZoomSnap);
    requestCanvasZoom(active.id, next);
  };

  const handleZoomOut = () => {
    const active = getActiveState();
    const vp = getCanvasViewport();
    const curZoom = vp && vp.projectId === active.id ? vp.zoom : active.zoom;
    const next = getNextZoomStop(curZoom, 'out', getViewportOverlaySettings().integerZoomSnap);
    requestCanvasZoom(active.id, next);
  };

  const handleZoomReset = () => {
    const active = getActiveState();
    requestCanvasZoom(active.id, 1, { centerSprite: true });
  };

  const handleZoomFit = () => {
    const active = getActiveState();
    const vp = getCanvasViewport();
    if (vp && vp.projectId === active.id) {
      requestCanvasFit(active.id);
    } else {
      setFitTrigger((n) => n + 1);
    }
  };

  const handleZoomToSelection = () => {
    const active = getActiveState();
    const box = active.selection?.getBoundingBox();
    if (!box) return;
    requestCanvasFitRect(active.id, box);
  };

  // Non-history live-preview helpers paired with Save/Cancel dialogs
  const handlePreviewLayer = (id: string, updates: Partial<Layer>) => {
    updateState((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => (l.id === id ? { ...l, ...updates } : l)),
    }));
  };

  const handleRevertLayerPreview = (id: string, snapshot: Partial<Layer>) => {
    updateState((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => (l.id === id ? { ...l, ...snapshot } : l)),
    }));
  };

  const handlePreviewSpriteProperties = (props: SpritePropertiesUpdate) => {
    updateState((prev) => ({
      ...prev,
      title: props.title ?? prev.title,
      pixelRatio: props.pixelRatio ?? prev.pixelRatio,
      transparentIndex: props.transparentIndex ?? prev.transparentIndex,
      colorMode: props.colorMode ?? prev.colorMode,
      grid: props.grid ?? prev.grid,
    }));
  };

  const handleRevertSpriteProperties = (snapshot: SpritePropertiesUpdate) => {
    handlePreviewSpriteProperties(snapshot);
  };

  const handlePreviewReferenceImage = (config: ReferenceImageConfig | null) => {
    updateState((prev) => ({ ...prev, referenceImage: config }));
  };

  const handleRevertReferenceImage = (snapshot: ReferenceImageConfig | null) => {
    updateState((prev) => ({ ...prev, referenceImage: snapshot }));
  };

  const handlePreviewSlices = (slices: Slice[]) => {
    updateState((prev) => ({ ...prev, slices }));
  };

  const handleRevertSlices = (snapshot: Slice[]) => {
    updateState((prev) => ({ ...prev, slices: snapshot }));
  };

  const handlePreviewTag = (previewTag: FrameTag) => {
    previewTagIdRef.current = previewTag.id;
    updateState((prev) => {
      const existing = prev.tags || [];
      const exists = existing.some((t) => t.id === previewTag.id);
      return {
        ...prev,
        tags: exists
          ? existing.map((t) => (t.id === previewTag.id ? previewTag : t))
          : [...existing, previewTag],
      };
    });
  };

  const handleRevertTagPreview = (snapshotTag: FrameTag | null) => {
    const previewId = previewTagIdRef.current;
    previewTagIdRef.current = null;
    updateState((prev) => {
      const existing = prev.tags || [];
      if (snapshotTag) {
        return {
          ...prev,
          tags: existing.map((t) => (t.id === snapshotTag.id ? snapshotTag : t)),
        };
      }
      if (previewId) {
        return {
          ...prev,
          tags: existing.filter((t) => t.id !== previewId),
        };
      }
      return prev;
    });
  };

  const handleOutlinePreview = (previewState: ProjectState) => {
    updateState(previewState);
  };

  const handleOutlineConfirm = (finalState: ProjectState, actionSummary: string) => {
    updateState(finalState, { action: actionSummary });
    setStatusMessage({ text: actionSummary, type: 'success' });
  };

  const handleOutlineCancel = (originalState?: ProjectState) => {
    if (originalState) {
      updateState(originalState);
      return;
    }
    projectActions.restoreCurrentHistoryState();
  };

  const openNewProjectDialog = () => setIsNewProjectDialogOpen(true);
  const openResizeDialog = () => {
    setResizeDialogMode('canvas');
    setIsResizeCanvasDialogOpen(true);
  };
  const openSpriteSizeDialog = () => {
    setResizeDialogMode('sprite');
    setIsResizeCanvasDialogOpen(true);
  };
  const openReferenceImageDialog = () => setIsReferenceImageDialogOpen(true);
  const openSpritePropertiesDialog = (targetProjectId?: string) => {
    if (targetProjectId && targetProjectId !== activeProjectId) {
      projectActions.setActiveProjectId(targetProjectId);
      requestAnimationFrame(() => setIsSpritePropertiesOpen(true));
      return;
    }
    setIsSpritePropertiesOpen(true);
  };
  const openSlicesDialog = () => setIsSlicesOpen(true);
  const openOutlineDialog = () => setIsOutlineDialogOpen(true);

  const openLayerPropertiesDialog = (layer?: Layer) => {
    const active = getActiveState();
    setLayerPropertiesState({
      isOpen: true,
      layer: layer || active.layers.find((l) => l.id === active.activeLayerId) || null,
    });
  };

  const openTagPropertiesDialog = (tag?: FrameTag) => {
    const active = getActiveState();
    const from =
      active.selectedFrameIndices.length > 0
        ? Math.min(...active.selectedFrameIndices)
        : active.activeFrameIndex;
    const to =
      active.selectedFrameIndices.length > 0
        ? Math.max(...active.selectedFrameIndices)
        : active.activeFrameIndex;
    const draft: FrameTag = tag
      ? { ...tag }
      : {
          id: `tag-${Date.now()}`,
          name: '',
          from,
          to,
          color: '#3b82f6',
          direction: 'forward',
          repeat: 0,
        };
    setTagPropertiesState({
      isOpen: true,
      tag: draft,
      isNew: !tag,
    });
  };

  const closeTagPopover = () => setTagPropertiesState(CLOSED_TAG_PROPS);
  const closeLayerProperties = () => setLayerPropertiesState(CLOSED_LAYER_PROPS);
  const closeCmdPalette = () => setIsCmdPaletteOpen(false);
  const closeShortcutsDialog = () => setIsShortcutsDialogOpen(false);
  const closeNewProjectDialog = () => setIsNewProjectDialogOpen(false);
  const closeResizeCanvasDialog = () => setIsResizeCanvasDialogOpen(false);
  const closeReferenceImageDialog = () => setIsReferenceImageDialogOpen(false);
  const closeExportDialog = () => setExportDialog((prev) => ({ ...prev, isOpen: false }));
  const closeSpriteProperties = () => setIsSpritePropertiesOpen(false);
  const closeSlices = () => setIsSlicesOpen(false);
  const closeOutlineDialog = () => setIsOutlineDialogOpen(false);
  const downloadImage = () => openExportDialog('png');
  const downloadSpriteSheet = () => openExportDialog('spritesheet');
  const downloadGif = () => openExportDialog('gif');
  const openCmdPalette = () => setIsCmdPaletteOpen(true);
  const openShortcutsDialog = () => setIsShortcutsDialogOpen(true);

  const handleUndoWithStatus = () => {
    const { history: activeHistory, historyIndex: activeHistoryIdx } = getActiveHistoryInfo();
    if (activeHistoryIdx > 0) {
      const action = activeHistory[activeHistoryIdx].action;
      projectActions.undo();
      setStatusMessage({ text: `Undid ${action}`, type: 'info' });
    }
  };

  const handleRedoWithStatus = () => {
    const { history: activeHistory, historyIndex: activeHistoryIdx } = getActiveHistoryInfo();
    if (activeHistoryIdx < activeHistory.length - 1) {
      const action = activeHistory[activeHistoryIdx + 1].action;
      projectActions.redo();
      setStatusMessage({ text: `Redid ${action}`, type: 'info' });
    }
  };

  const handleCreateSnapshotWithStatus = (options?: {
    name?: string;
    note?: string;
    fromHistoryIndex?: number;
  }) => {
    const created = projectActions.createSnapshot(options);
    if (created) {
      setStatusMessage({ text: `Saved snapshot "${created.name}"`, type: 'success' });
      toast.success(`Snapshot "${created.name}" saved`);
    }
  };

  const handleRestoreSnapshotWithStatus = (snapshotId: string) => {
    const snap = snapshots.find((s) => s.id === snapshotId);
    projectActions.restoreSnapshot(snapshotId);
    if (snap) {
      setStatusMessage({ text: `Restored snapshot "${snap.name}"`, type: 'info' });
    }
  };

  const handleSwitchHistoryBranchWithStatus = (forkIndex: number, branchId: string) => {
    projectActions.switchHistoryBranch(forkIndex, branchId);
    setStatusMessage({ text: `Switched alternate future at Step #${forkIndex + 1}`, type: 'info' });
  };

  const handlePurgeFutureHistoryWithStatus = (afterIndex?: number) => {
    projectActions.purgeFutureHistory(afterIndex);
    setStatusMessage({ text: 'Purged undone history steps', type: 'info' });
  };

  const handleClearHistoryWithStatus = () => {
    projectActions.clearHistory();
    setStatusMessage({ text: 'Cleared history stack', type: 'info' });
  };

  const handleJumpToLastSavedWithStatus = () => {
    projectActions.jumpToLastSaved();
    setStatusMessage({ text: 'Jumped to last saved state', type: 'info' });
  };

  const handleSetColorModeWithStatus = (mode: ColorMode) => {
    projectActions.setColorMode(mode);
    setStatusMessage({ text: `Changed to ${mode.toUpperCase()} mode`, type: 'info' });
  };

  const paneVisibility = {
    'file-tree': isPaneVisibleInWorkspace(
      layout.slots,
      layout.floatingPanes,
      'file-tree',
      layout.uiVisibilityMode
    ),
    palette: isPaneVisibleInWorkspace(
      layout.slots,
      layout.floatingPanes,
      'palette',
      layout.uiVisibilityMode
    ),
    layers: isPaneVisibleInWorkspace(
      layout.slots,
      layout.floatingPanes,
      'layers',
      layout.uiVisibilityMode
    ),
    history: isPaneVisibleInWorkspace(
      layout.slots,
      layout.floatingPanes,
      'history',
      layout.uiVisibilityMode
    ),
    timeline: isPaneVisibleInWorkspace(
      layout.slots,
      layout.floatingPanes,
      'timeline',
      layout.uiVisibilityMode
    ),
    preview: isPaneVisibleInWorkspace(
      layout.slots,
      layout.floatingPanes,
      'preview',
      layout.uiVisibilityMode
    ),
  };

  const commands = useAppCommands({
    state,
    updateState: updateStateWithStatus,
    projectActions: {
      ...projectActions,
      canUndo,
      canRedo,
      historyIndex,
      lastSavedHistoryIndex,
      undo: handleUndoWithStatus,
      redo: handleRedoWithStatus,
      createSnapshot: handleCreateSnapshotWithStatus,
      jumpToLastSaved: handleJumpToLastSavedWithStatus,
      purgeFutureHistory: handlePurgeFutureHistoryWithStatus,
      clearHistory: handleClearHistoryWithStatus,
      setColorMode: handleSetColorModeWithStatus,
      createProject: openNewProjectDialog,
      openResizeDialog,
      openSpriteSizeDialog,
      openReferenceImageDialog,
      openSpritePropertiesDialog,
      openSlicesDialog,
      openOutlineDialog,
      openLayerPropertiesDialog,
      openTagPropertiesDialog,
      openExportDialog,
      openGuideDialog,
      downloadImage,
      downloadSpriteSheet,
      downloadGif,
      rotate90: canvasTools.handleRotate90,
    },
    viewportActions: {
      zoomIn: handleZoomIn,
      zoomOut: handleZoomOut,
      zoomFit: handleZoomFit,
      zoomToLevel: handleZoomToLevel,
      zoomToSelection: handleZoomToSelection,
    },
    fileSystemActions: fileSystem,
    uiActions: {
      toggleFileTree: () => layoutActions.togglePaneVisibility('file-tree'),
      togglePalette: () => layoutActions.togglePaneVisibility('palette'),
      toggleLayers: () => layoutActions.togglePaneVisibility('layers'),
      toggleHistory: () => layoutActions.togglePaneVisibility('history'),
      toggleTimeline: () => layoutActions.togglePaneVisibility('timeline'),
      togglePreview: () => layoutActions.togglePaneVisibility('preview'),
      toggleCanvasOnlyUi: layoutActions.toggleCanvasOnlyUi,
      toggleDocksOnlyUi: layoutActions.toggleDocksOnlyUi,
      toggleWorkspaceLocked: () => layoutActions.toggleWorkspaceLocked(),
      resetWorkspace: layoutActions.resetActivePreset,
      applyPreset: layoutActions.applyPreset,
      paneVisibility,
      workspaceLocked: layout.workspaceLocked,
      uiVisibilityMode: layout.uiVisibilityMode,
      activePresetId: layout.activePresetId,
    },
    openCmdPalette,
    openShortcutsDialog,
    onOpenProject: handleOpenFile,
  });

  useKeyboard(commands, state, (newState) => updateState(newState), {
    deleteSelectedLayers: projectActions.deleteSelectedLayers,
    deleteSelectedFrames: projectActions.deleteSelectedFrames,
    handleMovePixels: canvasTools.handleMovePixels,
    applyCrop: cropSession.applyCrop,
    cancelCrop: cropSession.cancelCrop,
    nudgeCrop: cropSession.nudgeCrop,
    setQuickOpacity: projectActions.setQuickOpacity,
  });

  const selBox = state.selection?.getBoundingBox() ?? null;
  const selectionSize = selBox ? { w: selBox.w, h: selBox.h } : null;

  const layoutProjectActions = {
    ...projectActions,
    undo: handleUndoWithStatus,
    redo: handleRedoWithStatus,
    createSnapshot: handleCreateSnapshotWithStatus,
    restoreSnapshot: handleRestoreSnapshotWithStatus,
    switchHistoryBranch: handleSwitchHistoryBranchWithStatus,
    purgeFutureHistory: handlePurgeFutureHistoryWithStatus,
    clearHistory: handleClearHistoryWithStatus,
    jumpToLastSaved: handleJumpToLastSavedWithStatus,
    createProject: openNewProjectDialog,
    openSpritePropertiesDialog,
    openSlicesDialog,
    openOutlineDialog,
    openLayerPropertiesDialog,
    openTagPropertiesDialog,
    openExportDialog,
    openResizeDialog,
    openGuideDialog,
    downloadImage,
    downloadSpriteSheet,
    downloadGif,
  };

  const isPaneActiveOnDesktop = (paneId: string) =>
    !isMobile &&
    isPaneVisibleInWorkspace(
      layout.slots,
      layout.floatingPanes,
      paneId,
      layout.uiVisibilityMode
    );

  const isLayersPaneVisible = isPaneActiveOnDesktop('layers');
  const isTimelinePaneVisible = isPaneActiveOnDesktop('timeline');
  const showModalLayerProperties = Boolean(
    layerPropertiesState.isOpen && layerPropertiesState.layer && !isLayersPaneVisible
  );
  const showModalTagProperties = Boolean(
    tagPropertiesState.isOpen && tagPropertiesState.tag && !isTimelinePaneVisible
  );

  const hasStateDialogOpen =
    isResizeCanvasDialogOpen ||
    isReferenceImageDialogOpen ||
    exportDialog.isOpen ||
    isSpritePropertiesOpen ||
    isSlicesOpen ||
    isOutlineDialogOpen ||
    guideDialog.isOpen ||
    showModalTagProperties;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground select-none">
      <StudioToaster />
      <StudioConfirmHost />

      <AppDialogs
        isCmdPaletteOpen={isCmdPaletteOpen}
        onCloseCmdPalette={closeCmdPalette}
        commandPaletteContext={
          isCmdPaletteOpen
            ? {
                layers: state.layers,
                activeLayerId: state.activeLayerId,
                onSelectLayer: (layerId) =>
                  updateState((prev) => ({
                    ...prev,
                    activeLayerId: layerId,
                    selectedLayerIds: [layerId],
                  })),
                framesCount: state.frames.length,
                activeFrameIndex: state.activeFrameIndex,
                tags: state.tags,
                onSelectFrame: (frameIndex) =>
                  updateState((prev) => ({
                    ...prev,
                    activeFrameIndex: frameIndex,
                    selectedFrameIndices: [frameIndex],
                  })),
                tabs,
                activeProjectId,
                onSelectProject: projectActions.setActiveProjectId,
                palettes: state.paletteLibrary,
                activePaletteId: state.activePaletteId,
                onSelectPalette: (paletteId) => {
                  const target = state.paletteLibrary.find((p) => p.id === paletteId);
                  if (!target) return;
                  updateStateWithStatus(
                    (prev) => ({
                      ...prev,
                      activePaletteId: target.id,
                      palette: [...target.colors],
                    }),
                    { action: `Switched palette to ${target.name}` }
                  );
                },
                onSetZoom: handleZoomToLevel,
                onZoomFit: handleZoomFit,
                onZoomSelection: handleZoomToSelection,
                hasSelection: Boolean(state.selection && state.selection.size > 0),
                onOpenShortcutsDialog: openShortcutsDialog,
              }
            : undefined
        }
        isShortcutsDialogOpen={isShortcutsDialogOpen}
        onCloseShortcutsDialog={closeShortcutsDialog}
        commands={isCmdPaletteOpen || isShortcutsDialogOpen ? commands : EMPTY_COMMANDS}
        isNewProjectDialogOpen={isNewProjectDialogOpen}
        onCloseNewProjectDialog={closeNewProjectDialog}
        onCreateProject={projectActions.createProject}
        existingProjectCount={isNewProjectDialogOpen ? projects.length : 0}
        isResizeCanvasDialogOpen={isResizeCanvasDialogOpen}
        resizeDialogMode={resizeDialogMode}
        onCloseResizeCanvasDialog={closeResizeCanvasDialog}
        onResizeCanvas={projectActions.resizeCanvas}
        onResampleSprite={projectActions.resampleSprite}
        isReferenceImageDialogOpen={isReferenceImageDialogOpen}
        onCloseReferenceImageDialog={closeReferenceImageDialog}
        onSetReferenceImage={projectActions.setReferenceImage}
        onPreviewReferenceImage={handlePreviewReferenceImage}
        onRevertReferenceImage={handleRevertReferenceImage}
        exportDialog={exportDialog}
        onCloseExportDialog={closeExportDialog}
        isSpritePropertiesOpen={isSpritePropertiesOpen}
        onCloseSpriteProperties={closeSpriteProperties}
        onUpdateSpriteProperties={projectActions.updateSpriteProperties}
        onPreviewSpriteProperties={handlePreviewSpriteProperties}
        onRevertSpriteProperties={handleRevertSpriteProperties}
        isSlicesOpen={isSlicesOpen}
        onCloseSlices={closeSlices}
        onUpdateSlices={projectActions.updateSlices}
        onPreviewSlices={handlePreviewSlices}
        onRevertSlices={handleRevertSlices}
        isOutlineDialogOpen={isOutlineDialogOpen}
        onCloseOutlineDialog={closeOutlineDialog}
        onOutlinePreview={handleOutlinePreview}
        onOutlineConfirm={handleOutlineConfirm}
        onOutlineCancel={handleOutlineCancel}
        showModalLayerProperties={showModalLayerProperties}
        layerPropertiesLayer={layerPropertiesState.layer}
        onCloseLayerProperties={closeLayerProperties}
        onUpdateLayer={projectActions.updateLayer}
        onPreviewLayer={handlePreviewLayer}
        onRevertLayerPreview={handleRevertLayerPreview}
        showModalTagProperties={showModalTagProperties}
        tagPropertiesTag={tagPropertiesState.tag}
        tagPropertiesIsNew={tagPropertiesState.isNew}
        onCloseTagProperties={closeTagPopover}
        onSaveTag={projectActions.saveTag}
        onDeleteTag={projectActions.deleteTag}
        onPreviewTag={handlePreviewTag}
        onRevertTagPreview={handleRevertTagPreview}
        guideDialog={guideDialog}
        onCloseGuideDialog={closeGuideDialog}
        onUpdateGuides={projectActions.updateGuides}
        dialogState={hasStateDialogOpen ? state : null}
      />

      <LazyChunkBoundary
        label="Studio workspace"
        variant="fullscreen"
        resetKey={isMobile}
        fallback={<AppShellLoadingFallback />}
      >
        {isMobile ? (
          <MobileLayout
            state={state}
            updateState={updateState}
            commands={commands}
            projectActions={layoutProjectActions}
            activeProjectId={activeProjectId}
            tabs={tabs}
            recentProjects={recentProjects}
            history={history}
            historyIndex={historyIndex}
            lastSavedHistoryIndex={lastSavedHistoryIndex}
            snapshots={snapshots}
            comparingSnapshotId={comparingSnapshotId}
            historyBytes={historyBytes}
            historySettings={historySettings}
            canUndo={canUndo}
            canRedo={canRedo}
            activeTagPopover={CLOSED_TAG_PROPS}
            onCloseTagPopover={closeTagPopover}
            layerPropertiesState={CLOSED_LAYER_PROPS}
            onCloseLayerProperties={closeLayerProperties}
            canvasTools={canvasTools}
            handleFileChange={handleFileChange}
            fileInputRef={fileInputRef}
            setMousePos={setCursorMousePos}
            setDragStartPos={setCursorDragStartPos}
            selectionSize={selectionSize}
            onScalePixels={canvasTools.handleScalePixels}
            fitTrigger={fitTrigger}
            onZoomIn={handleZoomIn}
            onZoomOut={handleZoomOut}
            onZoomReset={handleZoomReset}
            onZoomFit={handleZoomFit}
            onQuickCreate={handleQuickCreate}
            onImportFile={handleImportFile}
            onImportFiles={handleImportFiles}
            onAddImageLayers={handleAddImageLayers}
            onPreviewLayer={handlePreviewLayer}
            onRevertLayerPreview={handleRevertLayerPreview}
            onPreviewTag={handlePreviewTag}
            onRevertTagPreview={handleRevertTagPreview}
            cropSession={cropSession}
          />
        ) : (
          <DesktopLayout
            state={state}
            updateState={updateState}
            commands={commands}
            projectActions={layoutProjectActions}
            activeProjectId={activeProjectId}
            tabs={tabs}
            recentProjects={recentProjects}
            history={history}
            historyIndex={historyIndex}
            lastSavedHistoryIndex={lastSavedHistoryIndex}
            snapshots={snapshots}
            comparingSnapshotId={comparingSnapshotId}
            historyBytes={historyBytes}
            historySettings={historySettings}
            canUndo={canUndo}
            canRedo={canRedo}
            onOpenCommandPalette={openCmdPalette}
            onOpenShortcutsDialog={openShortcutsDialog}
            activeTagPopover={isTimelinePaneVisible ? tagPropertiesState : CLOSED_TAG_PROPS}
            onCloseTagPopover={closeTagPopover}
            layerPropertiesState={isLayersPaneVisible ? layerPropertiesState : CLOSED_LAYER_PROPS}
            onCloseLayerProperties={closeLayerProperties}
            canvasTools={canvasTools}
            fileSystem={fileSystem}
            handleFileChange={handleFileChange}
            fileInputRef={fileInputRef}
            setMousePos={setCursorMousePos}
            setDragStartPos={setCursorDragStartPos}
            selectionSize={selectionSize}
            layoutActions={layoutActions}
            slots={layout.slots}
            floatingPanes={layout.floatingPanes}
            activePresetId={layout.activePresetId}
            customPresets={layout.customPresets}
            workspaceLocked={layout.workspaceLocked}
            uiVisibilityMode={layout.uiVisibilityMode}
            layoutVersion={layout.layoutVersion}
            draggedPane={layout.draggedPane}
            dragOverSlot={layout.dragOverSlot}
            dragOverIndex={layout.dragOverIndex}
            dragOverZone={layout.dragOverZone}
            onScalePixels={canvasTools.handleScalePixels}
            fitTrigger={fitTrigger}
            onZoomIn={handleZoomIn}
            onZoomOut={handleZoomOut}
            onZoomReset={handleZoomReset}
            onZoomFit={handleZoomFit}
            onSetZoom={handleZoomToLevel}
            onZoomSelection={handleZoomToSelection}
            onQuickCreate={handleQuickCreate}
            onImportFile={handleImportFile}
            onImportFiles={handleImportFiles}
            onAddImageLayers={handleAddImageLayers}
            onPreviewLayer={handlePreviewLayer}
            onRevertLayerPreview={handleRevertLayerPreview}
            onPreviewTag={handlePreviewTag}
            onRevertTagPreview={handleRevertTagPreview}
            cropSession={cropSession}
          />
        )}
      </LazyChunkBoundary>
    </div>
  );
}
