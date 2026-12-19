import React, { useEffect, useRef, useState } from 'react';
import { useShortcut, useShortcutHint } from '@ui-sdk/react/shortcuts';
import { ProjectState } from '../types';
import {
  ExportAreaMode,
  ExportFormat,
  ExportFrameScope,
  ExportLayerScope,
  ExportResamplingMode,
  GifTimingMode,
  SpriteSheetJsonFormat,
  SpriteSheetLayoutMode,
  analyzeGifTiming,
  buildExportFilename,
  canvasToBlob,
  computeMaxSafeExportScale,
  computeSpriteSheetLayout,
  copyCanvasPngToClipboard,
  copyTextToClipboard,
  downloadBlob,
  downloadTextFile,
  formatBytes,
  generateGifBlob,
  generateSpriteSheetJson,
  getSidecarJsonFilename,
  isAbortError,
  renderCustomSpriteSheetCanvas,
  renderExportFrameCanvas,
  resolveExportBounds,
  resolveExportFrameIndices,
} from '../utils/exportUtils';
import { encodeAsepriteAsync } from '../utils/asepriteWorkerClient';
import { getFrameDurationMs } from '../utils/timelineUtils';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileCode,
  Film,
  GridIcon,
  ImageIcon,
  Loader2,
  X,
} from './Icons';
import { ExportPreviewPane } from './export/ExportPreviewPane';
import { ExportSettingsPanel } from './export/ExportSettingsPanel';
import {
  ExportStudioPreferences,
  PreviewBackdrop,
  PreviewZoomMode,
  loadExportPreferences,
  saveExportPreferences,
} from './export/exportPreferences';
import {
  BUILT_IN_EXPORT_PRESETS,
  ExportPreset,
  loadCustomExportPresets,
  saveCustomExportPresets,
} from './export/exportPresets';
import { Button, IconButton } from './ui/button';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Field, FieldLabel } from './ui/field';
import {
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
} from './ui/progress';
import { ScrollArea } from './ui/scroll-area';
import { Switch } from './ui/switch';
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from './ui/tabs';

export type { ExportFormat };

interface ExportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  state: ProjectState;
  initialFormat?: ExportFormat;
}

const FORMAT_TABS: readonly {
  id: ExportFormat;
  label: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'png', label: 'PNG', icon: ImageIcon },
  { id: 'webp', label: 'WebP', icon: ImageIcon },
  { id: 'jpeg', label: 'JPEG', icon: ImageIcon },
  { id: 'gif', label: 'GIF', icon: Film },
  { id: 'spritesheet', label: 'Sprite Sheet', icon: GridIcon },
  { id: 'aseprite', label: 'Aseprite', icon: FileCode },
];

const ZOOM_STEPS: readonly PreviewZoomMode[] = ['fit', '0.5', '1', '2', '4', '8'];

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable ||
    Boolean(target.closest('[role="combobox"], [role="textbox"]'))
  );
}

export const ExportDialog: React.FC<ExportDialogProps> = ({
  isOpen,
  onClose,
  state,
  initialFormat,
}) => {
  const dialogContentRef = useRef<HTMLDivElement>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const copyJsonTimerRef = useRef<number | null>(null);

  const resolvedDefaultFormat: ExportFormat =
    initialFormat || (state.frames.length > 1 ? 'gif' : 'png');

  const [prefs, setPrefs] = useState<ExportStudioPreferences>(() => loadExportPreferences());

  const [format, setFormat] = useState<ExportFormat>(resolvedDefaultFormat);
  const [filename, setFilename] = useState<string>(state.title || 'pixel_art');
  const [scale, setScale] = useState<number>(
    state.width <= 32 ? 8 : state.width <= 128 ? 4 : 1
  );
  const [resampling, setResampling] = useState<ExportResamplingMode>('nearest');
  const [layerScope, setLayerScope] = useState<ExportLayerScope>('visible');
  const [areaMode, setAreaMode] = useState<ExportAreaMode>('canvas');
  const [selectedSliceId, setSelectedSliceId] = useState<string>(state.slices?.[0]?.id ?? '');
  const [frameScope, setFrameScope] = useState<ExportFrameScope>('all');
  const [selectedTagId, setSelectedTagId] = useState<string>(state.tags?.[0]?.id ?? '');
  const [singleFrameIndex, setSingleFrameIndex] = useState<number>(state.activeFrameIndex);
  const [includeFrameNumber, setIncludeFrameNumber] = useState<boolean>(false);

  const [bgMode, setBgMode] = useState<'transparent' | 'solid'>('transparent');
  const [bgColor, setBgColor] = useState<string>('#18181b');
  const [quality, setQuality] = useState<number>(92);

  const [gifTimingMode, setGifTimingMode] = useState<GifTimingMode>('timeline');
  const [gifFps, setGifFps] = useState<number>(12);
  const [gifSpeed, setGifSpeed] = useState<number>(1);
  const [gifLoopMode, setGifLoopMode] = useState<'infinite' | 'once' | 'custom'>('infinite');
  const [gifCustomLoopCount, setGifCustomLoopCount] = useState<number>(3);
  const [isPlayingPreview, setIsPlayingPreview] = useState<boolean>(true);

  const [sheetLayout, setSheetLayout] = useState<SpriteSheetLayoutMode>('horizontal');
  const [sheetColumns, setSheetColumns] = useState<number>(4);
  const [sheetRows, setSheetRows] = useState<number>(2);
  const [sheetPadding, setSheetPadding] = useState<number>(0);
  const [sheetSpacing, setSheetSpacing] = useState<number>(0);
  const [sheetPowerOfTwo, setSheetPowerOfTwo] = useState<boolean>(false);
  const [sheetIncludeJson, setSheetIncludeJson] = useState<boolean>(true);
  const [sheetJsonFormat, setSheetJsonFormat] = useState<SpriteSheetJsonFormat>('hash');

  const [customPresets, setCustomPresets] = useState<ExportPreset[]>(() =>
    loadCustomExportPresets()
  );
  const [activePresetId, setActivePresetId] = useState<string>('custom');

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedPng, setCopiedPng] = useState<boolean>(false);
  const [copiedJson, setCopiedJson] = useState<boolean>(false);

  const [prevOpenSession, setPrevOpenSession] = useState<string | null>(null);
  const openSessionKey = isOpen ? `${state.id}:${initialFormat ?? 'auto'}` : null;

  if (openSessionKey !== prevOpenSession) {
    setPrevOpenSession(openSessionKey);
    if (isOpen) {
      const smartDefault: ExportFormat =
        initialFormat || (state.frames.length > 1 ? 'gif' : 'png');
      setFormat(smartDefault);
      setFilename(state.title || 'pixel_art');
      setSingleFrameIndex(state.activeFrameIndex);
      setSelectedSliceId(
        state.slices?.some((s) => s.id === selectedSliceId)
          ? selectedSliceId
          : (state.slices?.[0]?.id ?? '')
      );
      setSelectedTagId(
        state.tags?.some((t) => t.id === selectedTagId)
          ? selectedTagId
          : (state.tags?.[0]?.id ?? '')
      );
      if (areaMode === 'selection' && (!state.selection || state.selection.isEmpty)) {
        setAreaMode('canvas');
      }
      if (areaMode === 'slice' && (!state.slices || state.slices.length === 0)) {
        setAreaMode('canvas');
      }
      if (layerScope === 'selected' && state.selectedLayerIds.length <= 1) {
        setLayerScope('visible');
      }
      if (frameScope === 'selected' && state.selectedFrameIndices.length <= 1) {
        setFrameScope('all');
      }
      if (frameScope === 'tag' && (!state.tags || state.tags.length === 0)) {
        setFrameScope('all');
      }
      const maxEdge = Math.max(state.width, state.height);
      const defaultScale = maxEdge <= 32 ? 8 : maxEdge <= 64 ? 4 : maxEdge <= 256 ? 2 : 1;
      setScale(Math.min(defaultScale, computeMaxSafeExportScale(state.width, state.height)));
      setExportProgress(0);
      setIsExporting(false);
      setStatusMessage(null);
      setErrorMessage(null);
    }
  }

  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (copyJsonTimerRef.current !== null) window.clearTimeout(copyJsonTimerRef.current);
    };
  }, []);

  const updatePref = <K extends keyof ExportStudioPreferences>(
    key: K,
    value: ExportStudioPreferences[K]
  ) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      saveExportPreferences(next);
      return next;
    });
  };

  const allPresets = [...BUILT_IN_EXPORT_PRESETS, ...customPresets];

  const targetFrames =
    format === 'png' || format === 'webp' || format === 'jpeg'
      ? [Math.max(0, Math.min(state.frames.length - 1, singleFrameIndex))]
      : resolveExportFrameIndices({
          frameCount: state.frames.length,
          scope: frameScope,
          activeFrameIndex: state.activeFrameIndex,
          selectedFrameIndices: state.selectedFrameIndices,
          tags: state.tags,
          tagId: selectedTagId,
          applyTagDirection: format === 'gif',
        });

  const bounds = resolveExportBounds(state, {
    areaMode,
    frameIndices: targetFrames,
    layerScope,
    sliceId: selectedSliceId,
  });

  const previewSheetGridCounts =
    format !== 'spritesheet'
      ? { cols: 1, rows: 1 }
      : (() => {
          const probe = computeSpriteSheetLayout({
            frameIndices: targetFrames,
            cellWidth: bounds.w,
            cellHeight: bounds.h,
            layout: sheetLayout,
            columns: sheetColumns,
            rows: sheetRows,
            borderPadding: 0,
            cellSpacing: 0,
            powerOfTwo: false,
          });
          return { cols: probe.cols, rows: probe.rows };
        })();

  const maxSafeScale =
    format === 'aseprite'
      ? 1
      : format === 'spritesheet'
        ? computeMaxSafeExportScale(
            bounds.w,
            bounds.h,
            previewSheetGridCounts.cols,
            previewSheetGridCounts.rows,
            32,
            sheetPadding,
            sheetSpacing,
            sheetPowerOfTwo
          )
        : computeMaxSafeExportScale(bounds.w, bounds.h, 1, 1, 32);

  const effectiveScale = Math.max(1, Math.min(scale, maxSafeScale));

  const sheetLayoutMetrics = computeSpriteSheetLayout({
    frameIndices: targetFrames,
    frameDurationsMs: targetFrames.map((idx) => getFrameDurationMs(state.frames[idx])),
    cellWidth: bounds.w * effectiveScale,
    cellHeight: bounds.h * effectiveScale,
    layout: sheetLayout,
    columns: sheetColumns,
    rows: sheetRows,
    borderPadding: sheetPadding,
    cellSpacing: sheetSpacing,
    powerOfTwo: sheetPowerOfTwo,
  });

  const activeTag =
    frameScope === 'tag' ? state.tags?.find((t) => t.id === selectedTagId) ?? null : null;

  const activeSlice =
    areaMode === 'slice' ? state.slices?.find((s) => s.id === selectedSliceId) ?? null : null;

  const resolvedFilename = buildExportFilename({
    baseName: filename,
    format,
    frameCount: state.frames.length,
    frameIndex: singleFrameIndex,
    tagName: activeTag?.name ?? null,
    sliceName: activeSlice?.name ?? null,
    includeFrameNumber,
  });

  const sheetJsonContent =
    format !== 'spritesheet'
      ? ''
      : generateSpriteSheetJson({
          imageFilename: resolvedFilename,
          layout: sheetLayoutMetrics,
          scale: effectiveScale,
          sourceBounds: bounds,
          canvasWidth: state.width,
          canvasHeight: state.height,
          jsonFormat: sheetJsonFormat,
          colorMode: state.colorMode,
          tags: state.tags,
          layers: state.layers,
          slices: state.slices,
          baseName: filename,
        });

  const sheetJsonBytes = sheetJsonContent ? new Blob([sheetJsonContent]).size : 0;

  const effectiveBgColor =
    format === 'jpeg' ? bgColor : bgMode === 'solid' ? bgColor : null;

  const outputWidth =
    format === 'aseprite'
      ? state.width
      : format === 'spritesheet'
        ? sheetLayoutMetrics.sheetWidth
        : bounds.w * effectiveScale;

  const outputHeight =
    format === 'aseprite'
      ? state.height
      : format === 'spritesheet'
        ? sheetLayoutMetrics.sheetHeight
        : bounds.h * effectiveScale;

  const gifTimingAnalysis = analyzeGifTiming({
    frameDurationsMs: targetFrames.map((idx) => state.frames[idx]?.duration),
    timingMode: gifTimingMode,
    fps: gifFps,
    speedMultiplier: gifSpeed,
  });

  const handleApplyPreset = (presetId: string) => {
    setActivePresetId(presetId);
    const found = allPresets.find((p) => p.id === presetId);
    if (!found) return;
    const c = found.config;
    if (c.format) setFormat(c.format);
    if (c.scale !== undefined) setScale(c.scale);
    if (c.resampling) setResampling(c.resampling);
    if (c.areaMode) setAreaMode(c.areaMode);
    if (c.layerScope) setLayerScope(c.layerScope);
    if (c.bgMode) setBgMode(c.bgMode);
    if (c.bgColor) setBgColor(c.bgColor);
    if (c.quality !== undefined) setQuality(c.quality);
    if (c.gifTimingMode) setGifTimingMode(c.gifTimingMode);
    if (c.gifFps !== undefined) setGifFps(c.gifFps);
    if (c.gifSpeed !== undefined) setGifSpeed(c.gifSpeed);
    if (c.gifLoopMode) setGifLoopMode(c.gifLoopMode);
    if (c.gifCustomLoopCount !== undefined) setGifCustomLoopCount(c.gifCustomLoopCount);
    if (c.sheetLayout) setSheetLayout(c.sheetLayout);
    if (c.sheetColumns !== undefined) setSheetColumns(c.sheetColumns);
    if (c.sheetRows !== undefined) setSheetRows(c.sheetRows);
    if (c.sheetPadding !== undefined) setSheetPadding(c.sheetPadding);
    if (c.sheetSpacing !== undefined) setSheetSpacing(c.sheetSpacing);
    if (c.sheetPowerOfTwo !== undefined) setSheetPowerOfTwo(c.sheetPowerOfTwo);
    if (c.sheetIncludeJson !== undefined) setSheetIncludeJson(c.sheetIncludeJson);
    if (c.sheetJsonFormat) setSheetJsonFormat(c.sheetJsonFormat);
  };

  const handleSaveCustomPreset = (name: string) => {
    const id = `custom-${Date.now()}`;
    const nextPreset: ExportPreset = {
      id,
      name,
      config: {
        format,
        scale: effectiveScale,
        resampling,
        areaMode,
        layerScope,
        bgMode,
        bgColor,
        quality,
        gifTimingMode,
        gifFps,
        gifSpeed,
        gifLoopMode,
        gifCustomLoopCount,
        sheetLayout,
        sheetColumns,
        sheetRows,
        sheetPadding,
        sheetSpacing,
        sheetPowerOfTwo,
        sheetIncludeJson,
        sheetJsonFormat,
      },
    };
    const nextList = [...customPresets, nextPreset];
    setCustomPresets(nextList);
    saveCustomExportPresets(nextList);
    setActivePresetId(id);
    setStatusMessage(`Saved preset "${name}"`);
  };

  const handleDeleteCustomPreset = (presetId: string) => {
    const nextList = customPresets.filter((p) => p.id !== presetId);
    setCustomPresets(nextList);
    saveCustomExportPresets(nextList);
    setActivePresetId('custom');
    setStatusMessage('Deleted custom preset');
  };

  const handleCopyPng = async () => {
    if (format === 'aseprite' || format === 'gif') return;
    setErrorMessage(null);
    let canvas: HTMLCanvasElement | null = null;
    try {
      canvas =
        format === 'spritesheet'
          ? renderCustomSpriteSheetCanvas({
              state,
              scale: effectiveScale,
              layout: sheetLayout,
              columns: sheetColumns,
              rows: sheetRows,
              borderPadding: sheetPadding,
              cellSpacing: sheetSpacing,
              powerOfTwo: sheetPowerOfTwo,
              frameIndices: targetFrames,
              bounds,
              layerScope,
              resampling,
              backgroundColor: effectiveBgColor,
            })
          : renderExportFrameCanvas({
              state,
              frameIndex: singleFrameIndex,
              scale: effectiveScale,
              bounds,
              layerScope,
              resampling,
              backgroundColor: effectiveBgColor,
            });
      await copyCanvasPngToClipboard(canvas);
      setCopiedPng(true);
      setStatusMessage('Copied PNG to clipboard');
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedPng(false), 1600);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to copy PNG to clipboard.');
    } finally {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  };

  const handleCopyJson = async () => {
    if (!sheetJsonContent) return;
    setErrorMessage(null);
    try {
      await copyTextToClipboard(sheetJsonContent);
      setCopiedJson(true);
      setStatusMessage('Copied sprite sheet JSON to clipboard');
      if (copyJsonTimerRef.current !== null) window.clearTimeout(copyJsonTimerRef.current);
      copyJsonTimerRef.current = window.setTimeout(() => setCopiedJson(false), 1600);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to copy JSON to clipboard.');
    }
  };

  const handleCancelExport = () => {
    exportAbortRef.current?.abort();
  };

  const handleExport = async () => {
    if (isExporting) return;
    exportAbortRef.current?.abort();
    const abortController = new AbortController();
    exportAbortRef.current = abortController;

    setIsExporting(true);
    setExportProgress(10);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      if (format === 'png' || format === 'webp' || format === 'jpeg') {
        const rendered = renderExportFrameCanvas({
          state,
          frameIndex: singleFrameIndex,
          scale: effectiveScale,
          bounds,
          layerScope,
          resampling,
          backgroundColor: effectiveBgColor,
        });
        try {
          setExportProgress(60);
          const mime: 'image/png' | 'image/webp' | 'image/jpeg' =
            format === 'webp' ? 'image/webp' : format === 'jpeg' ? 'image/jpeg' : 'image/png';
          const blob = await canvasToBlob(rendered, mime, quality / 100);
          setExportProgress(100);
          downloadBlob(blob, resolvedFilename);
          setStatusMessage(`Exported ${resolvedFilename} (${formatBytes(blob.size)})`);
        } finally {
          rendered.width = 0;
          rendered.height = 0;
        }
      } else if (format === 'spritesheet') {
        const rendered = renderCustomSpriteSheetCanvas({
          state,
          scale: effectiveScale,
          layout: sheetLayout,
          columns: sheetColumns,
          rows: sheetRows,
          borderPadding: sheetPadding,
          cellSpacing: sheetSpacing,
          powerOfTwo: sheetPowerOfTwo,
          frameIndices: targetFrames,
          bounds,
          layerScope,
          resampling,
          backgroundColor: effectiveBgColor,
        });
        try {
          setExportProgress(65);
          const blob = await canvasToBlob(rendered, 'image/png');
          downloadBlob(blob, resolvedFilename);
          if (sheetIncludeJson && sheetJsonContent) {
            const jsonFilename = getSidecarJsonFilename(resolvedFilename);
            downloadTextFile(sheetJsonContent, jsonFilename);
            setStatusMessage(
              `Exported ${resolvedFilename} + ${jsonFilename} (${formatBytes(blob.size + sheetJsonBytes)})`
            );
          } else {
            setStatusMessage(`Exported ${resolvedFilename} (${formatBytes(blob.size)})`);
          }
          setExportProgress(100);
        } finally {
          rendered.width = 0;
          rendered.height = 0;
        }
      } else if (format === 'gif') {
        const resolvedLoop =
          gifLoopMode === 'infinite'
            ? 0
            : gifLoopMode === 'once'
              ? 1
              : Math.max(1, gifCustomLoopCount);
        const blob = await generateGifBlob({
          state,
          scale: effectiveScale,
          fps: gifFps,
          timingMode: gifTimingMode,
          speedMultiplier: gifSpeed,
          loop: resolvedLoop,
          frameIndices: targetFrames,
          bounds,
          layerScope,
          resampling,
          backgroundColor: effectiveBgColor,
          transparent: bgMode === 'transparent',
          onProgress: (pct) => setExportProgress(pct),
          signal: abortController.signal,
        });
        setExportProgress(100);
        downloadBlob(blob, resolvedFilename);
        setStatusMessage(`Exported ${resolvedFilename} (${formatBytes(blob.size)})`);
      } else if (format === 'aseprite') {
        setExportProgress(35);
        const bytes = await encodeAsepriteAsync(state);
        if (abortController.signal.aborted) {
          throw new DOMException('Aseprite export cancelled', 'AbortError');
        }
        setExportProgress(100);
        const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/octet-stream' });
        downloadBlob(blob, resolvedFilename);
        setStatusMessage(`Exported ${resolvedFilename} (${formatBytes(blob.size)})`);
      }

      if (prefs.closeAfterExport) {
        onClose();
      }
    } catch (err) {
      if (isAbortError(err)) {
        setStatusMessage('Export cancelled');
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Export failed unexpectedly.');
      }
    } finally {
      if (exportAbortRef.current === abortController) {
        exportAbortRef.current = null;
      }
      setIsExporting(false);
    }
  };

  const canCopyPng =
    format === 'png' || format === 'webp' || format === 'jpeg' || format === 'spritesheet';

  const exportShortcutHint = useShortcutHint('mod+enter');

  useShortcut(isOpen ? 'mod+enter' : null, handleExport, {
    layer: dialogContentRef,
    when: () => isOpen && !isExporting,
    description: 'Run export',
  });

  useShortcut(isOpen && canCopyPng ? 'mod+shift+c' : null, handleCopyPng, {
    layer: dialogContentRef,
    when: () => isOpen && canCopyPng && !isExporting,
    description: 'Copy exported PNG to clipboard',
  });

  useShortcut(
    isOpen && format === 'gif' ? 'space' : null,
    () => setIsPlayingPreview((p) => !p),
    {
      layer: dialogContentRef,
      when: () => isOpen && format === 'gif' && targetFrames.length > 1,
      description: 'Toggle GIF preview playback',
    }
  );

  const handleDialogKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
    if (e.key === '0') {
      e.preventDefault();
      updatePref('zoomMode', 'fit');
    } else if (e.key === '1') {
      e.preventDefault();
      updatePref('zoomMode', '1');
    } else if (e.key === '=' || e.key === '+') {
      e.preventDefault();
      const idx = ZOOM_STEPS.indexOf(prefs.zoomMode);
      updatePref('zoomMode', ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, idx + 1)]);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      const idx = ZOOM_STEPS.indexOf(prefs.zoomMode);
      updatePref('zoomMode', ZOOM_STEPS[Math.max(0, idx - 1)]);
    }
  };

  const markCustom = <T,>(setter: (val: T) => void) => (val: T) => {
    setActivePresetId('custom');
    setter(val);
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isExporting) onClose();
      }}
    >
      <DialogBackdrop />
      <DialogContent
        ref={dialogContentRef}
        onKeyDown={handleDialogKeyDown}
        className="h-[min(90dvh,800px)] max-w-5xl"
      >
        <DialogHeader className="h-auto py-2.5">
          <div className="min-w-0 pr-3">
            <DialogTitle className="truncate">Export Studio</DialogTitle>
            <DialogDescription className="mt-0.5 truncate font-mono text-[11px] tabular-nums">
              {state.title} · {state.width}×{state.height} px · {state.frames.length}{' '}
              {state.frames.length === 1 ? 'frame' : 'frames'} · {state.layers.length}{' '}
              {state.layers.length === 1 ? 'layer' : 'layers'} · {state.colorMode.toUpperCase()}
            </DialogDescription>
          </div>
          <DialogClose
            render={
              <IconButton
                variant="ghost"
                size="xs"
                aria-label="Close Export Studio"
                disabled={isExporting}
              />
            }
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </DialogClose>
        </DialogHeader>

        <Tabs
          value={format}
          onValueChange={(next) => {
            if (next) {
              setActivePresetId('custom');
              setFormat(next as ExportFormat);
            }
          }}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="shrink-0 border-b border-border bg-muted/20 px-4">
            <TabsList aria-label="Export format" className="overflow-x-auto border-b-0">
              {FORMAT_TABS.map((tab) => {
                const Icon = tab.icon;
                return (
                  <TabsTab key={tab.id} value={tab.id} className="shrink-0 py-2">
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </TabsTab>
                );
              })}
              <TabsIndicator />
            </TabsList>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden p-4 md:grid-cols-[minmax(0,1.15fr)_minmax(0,0.95fr)]">
            <div className="flex min-h-0 flex-col gap-2.5">
              <ExportPreviewPane
                state={state}
                format={format}
                scale={effectiveScale}
                bounds={bounds}
                layerScope={layerScope}
                resampling={resampling}
                effectiveBgColor={effectiveBgColor}
                bgMode={bgMode}
                quality={quality}
                singleFrameIndex={singleFrameIndex}
                targetFrames={targetFrames}
                gifTimingMode={gifTimingMode}
                gifFps={gifFps}
                gifSpeed={gifSpeed}
                gifTimingAnalysis={gifTimingAnalysis}
                isPlaying={isPlayingPreview}
                onTogglePlaying={() => setIsPlayingPreview((p) => !p)}
                sheetLayout={sheetLayoutMetrics}
                sheetPadding={sheetPadding}
                sheetSpacing={sheetSpacing}
                sheetPowerOfTwo={sheetPowerOfTwo}
                sheetIncludeJson={sheetIncludeJson}
                sheetJsonBytes={sheetJsonBytes}
                outputWidth={outputWidth}
                outputHeight={outputHeight}
                backdrop={prefs.backdrop}
                onBackdropChange={(b: PreviewBackdrop) => updatePref('backdrop', b)}
                zoomMode={prefs.zoomMode}
                onZoomModeChange={(z: PreviewZoomMode) => updatePref('zoomMode', z)}
                showSheetGrid={prefs.showSheetGrid}
                onShowSheetGridChange={(v) => updatePref('showSheetGrid', v)}
                showPixelGrid={prefs.showPixelGrid}
                onShowPixelGridChange={(v) => updatePref('showPixelGrid', v)}
                simulateGifAlpha={prefs.simulateGifAlpha}
                onSimulateGifAlphaChange={(v) => updatePref('simulateGifAlpha', v)}
                compareSplit={prefs.compareSplit}
                onCompareSplitChange={(v) => updatePref('compareSplit', v)}
              />

              {isExporting && (
                <div className="shrink-0 rounded-md border border-border bg-muted/30 p-3">
                  <div className="flex items-center gap-3">
                    <Progress value={exportProgress} min={0} max={100} className="flex-1">
                      <div className="flex items-center justify-between">
                        <ProgressLabel>
                          {format === 'gif'
                            ? 'Encoding GIF frames…'
                            : `Exporting ${format.toUpperCase()}…`}
                        </ProgressLabel>
                        <ProgressValue />
                      </div>
                      <ProgressTrack>
                        <ProgressIndicator />
                      </ProgressTrack>
                    </Progress>
                    <Button variant="ghost" size="xs" onClick={handleCancelExport}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="flex shrink-0 items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {statusMessage && !errorMessage && !isExporting && (
                <div
                  role="status"
                  className="flex shrink-0 items-center gap-2 rounded-md border border-success/35 bg-success/10 px-3 py-1.5 text-xs text-success"
                >
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate font-mono tabular-nums">{statusMessage}</span>
                </div>
              )}
            </div>

            {FORMAT_TABS.map((tab) => (
              <TabsPanel
                key={tab.id}
                value={tab.id}
                className="flex min-h-0 flex-1 flex-col overflow-hidden data-[hidden]:hidden"
              >
                {tab.id === format && (
                  <ScrollArea className="h-full min-h-0 pr-1">
                    <ExportSettingsPanel
                      state={state}
                      format={format}
                      filename={filename}
                      onFilenameChange={setFilename}
                      resolvedFilename={resolvedFilename}
                      presets={allPresets}
                      activePresetId={activePresetId}
                      onApplyPreset={handleApplyPreset}
                      onSaveCustomPreset={handleSaveCustomPreset}
                      onDeleteCustomPreset={handleDeleteCustomPreset}
                      scale={effectiveScale}
                      maxSafeScale={maxSafeScale}
                      onScaleChange={markCustom(setScale)}
                      resampling={resampling}
                      onResamplingChange={markCustom(setResampling)}
                      layerScope={layerScope}
                      onLayerScopeChange={markCustom(setLayerScope)}
                      areaMode={areaMode}
                      onAreaModeChange={markCustom(setAreaMode)}
                      selectedSliceId={selectedSliceId}
                      onSelectedSliceIdChange={setSelectedSliceId}
                      frameScope={frameScope}
                      onFrameScopeChange={setFrameScope}
                      selectedTagId={selectedTagId}
                      onSelectedTagIdChange={setSelectedTagId}
                      singleFrameIndex={singleFrameIndex}
                      onSingleFrameIndexChange={setSingleFrameIndex}
                      includeFrameNumber={includeFrameNumber}
                      onIncludeFrameNumberChange={setIncludeFrameNumber}
                      bgMode={bgMode}
                      onBgModeChange={markCustom(setBgMode)}
                      bgColor={bgColor}
                      onBgColorChange={markCustom(setBgColor)}
                      quality={quality}
                      onQualityChange={markCustom(setQuality)}
                      gifTimingMode={gifTimingMode}
                      onGifTimingModeChange={markCustom(setGifTimingMode)}
                      gifFps={gifFps}
                      onGifFpsChange={markCustom(setGifFps)}
                      gifSpeed={gifSpeed}
                      onGifSpeedChange={markCustom(setGifSpeed)}
                      gifLoopMode={gifLoopMode}
                      onGifLoopModeChange={markCustom(setGifLoopMode)}
                      gifCustomLoopCount={gifCustomLoopCount}
                      onGifCustomLoopCountChange={markCustom(setGifCustomLoopCount)}
                      gifTimingAnalysis={gifTimingAnalysis}
                      sheetLayout={sheetLayout}
                      onSheetLayoutChange={markCustom(setSheetLayout)}
                      sheetColumns={sheetColumns}
                      onSheetColumnsChange={markCustom(setSheetColumns)}
                      sheetRows={sheetRows}
                      onSheetRowsChange={markCustom(setSheetRows)}
                      sheetPadding={sheetPadding}
                      onSheetPaddingChange={markCustom(setSheetPadding)}
                      sheetSpacing={sheetSpacing}
                      onSheetSpacingChange={markCustom(setSheetSpacing)}
                      sheetPowerOfTwo={sheetPowerOfTwo}
                      onSheetPowerOfTwoChange={markCustom(setSheetPowerOfTwo)}
                      sheetIncludeJson={sheetIncludeJson}
                      onSheetIncludeJsonChange={markCustom(setSheetIncludeJson)}
                      sheetJsonFormat={sheetJsonFormat}
                      onSheetJsonFormatChange={markCustom(setSheetJsonFormat)}
                      sheetJsonContent={sheetJsonContent}
                      sheetJsonBytes={sheetJsonBytes}
                      showJsonPreview={prefs.showJsonPreview}
                      onShowJsonPreviewChange={(open) => updatePref('showJsonPreview', open)}
                      onCopySheetJson={handleCopyJson}
                      copiedJson={copiedJson}
                      bounds={bounds}
                      sheetLayoutMetrics={sheetLayoutMetrics}
                      targetFrames={targetFrames}
                    />
                  </ScrollArea>
                )}
              </TabsPanel>
            ))}
          </div>
        </Tabs>

        <DialogFooter className="h-auto flex-wrap justify-between gap-2 py-2.5">
          <Field className="flex-row items-center gap-2">
            <Switch
              checked={prefs.closeAfterExport}
              onCheckedChange={(checked) => updatePref('closeAfterExport', checked)}
            />
            <FieldLabel className="cursor-pointer text-xs font-normal text-muted-foreground">
              Close after export
            </FieldLabel>
          </Field>

          <div className="flex items-center gap-2">
            {canCopyPng && (
              <Button
                variant="outline"
                size="md"
                onClick={handleCopyPng}
                disabled={isExporting}
                aria-label="Copy exported PNG to clipboard"
              >
                {copiedPng ? (
                  <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedPng ? 'Copied PNG' : 'Copy PNG'}</span>
              </Button>
            )}
            <Button variant="ghost" size="md" onClick={onClose} disabled={isExporting}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={handleExport}
              disabled={isExporting}
              aria-keyshortcuts={exportShortcutHint.ariaKeyshortcuts}
            >
              {isExporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {isExporting
                  ? 'Exporting…'
                  : format === 'spritesheet' && sheetIncludeJson
                    ? 'Export Sheet + JSON'
                    : `Export ${format === 'spritesheet' ? 'Sheet' : format.toUpperCase()}`}
              </span>
              {!isExporting && (
                <kbd
                  aria-hidden="true"
                  className="ml-1 rounded bg-primary-foreground/15 px-1 py-0.5 font-mono text-[10px] leading-none"
                >
                  {exportShortcutHint.text}
                </kbd>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
