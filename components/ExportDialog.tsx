import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  buildExportFilename,
  canvasToBlob,
  computeMaxSafeExportScale,
  computeSpriteSheetLayout,
  copyCanvasPngToClipboard,
  copyTextToClipboard,
  downloadBlob,
  downloadTextFile,
  generateGifBlob,
  generateSpriteSheetJson,
  renderCustomSpriteSheetCanvas,
  renderExportFrameCanvas,
  resolveExportBounds,
  resolveExportFrameIndices,
  resolveGifFrameDelayCs,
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

export const ExportDialog: React.FC<ExportDialogProps> = ({
  isOpen,
  onClose,
  state,
  initialFormat,
}) => {
  const dialogContentRef = useRef<HTMLDivElement>(null);

  const resolvedDefaultFormat: ExportFormat =
    initialFormat || (state.frames.length > 1 ? 'gif' : 'png');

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

  const [closeAfterExport, setCloseAfterExport] = useState<boolean>(false);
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

  const allPresets = useMemo(
    () => [...BUILT_IN_EXPORT_PRESETS, ...customPresets],
    [customPresets]
  );

  useEffect(() => {
    if (!isOpen) return;
    const smartDefault: ExportFormat =
      initialFormat || (state.frames.length > 1 ? 'gif' : 'png');
    setFormat(smartDefault);
    setFilename(state.title || 'pixel_art');
    setSingleFrameIndex(state.activeFrameIndex);
    setSelectedSliceId((prev) =>
      state.slices?.some((s) => s.id === prev) ? prev : (state.slices?.[0]?.id ?? '')
    );
    setSelectedTagId((prev) =>
      state.tags?.some((t) => t.id === prev) ? prev : (state.tags?.[0]?.id ?? '')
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
  }, [isOpen, initialFormat, state.id, state.title, state.activeFrameIndex, state.frames.length, state.width, state.height]);

  const targetFrames = useMemo(() => {
    if (format === 'png' || format === 'webp' || format === 'jpeg') {
      return [Math.max(0, Math.min(state.frames.length - 1, singleFrameIndex))];
    }
    return resolveExportFrameIndices({
      frameCount: state.frames.length,
      scope: frameScope,
      activeFrameIndex: state.activeFrameIndex,
      selectedFrameIndices: state.selectedFrameIndices,
      tags: state.tags,
      tagId: selectedTagId,
      applyTagDirection: format === 'gif',
    });
  }, [
    format,
    state.frames.length,
    singleFrameIndex,
    frameScope,
    state.activeFrameIndex,
    state.selectedFrameIndices,
    state.tags,
    selectedTagId,
  ]);

  const bounds = useMemo(
    () =>
      resolveExportBounds(state, {
        areaMode,
        frameIndices: targetFrames,
        layerScope,
        sliceId: selectedSliceId,
      }),
    [state, areaMode, targetFrames, layerScope, selectedSliceId]
  );

  const previewSheetGridCounts = useMemo(() => {
    if (format !== 'spritesheet') return { cols: 1, rows: 1 };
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
  }, [format, targetFrames, bounds.w, bounds.h, sheetLayout, sheetColumns, sheetRows]);

  const maxSafeScale = useMemo(() => {
    if (format === 'aseprite') return 1;
    if (format === 'spritesheet') {
      return computeMaxSafeExportScale(
        bounds.w,
        bounds.h,
        previewSheetGridCounts.cols,
        previewSheetGridCounts.rows,
        32,
        sheetPadding,
        sheetSpacing
      );
    }
    return computeMaxSafeExportScale(bounds.w, bounds.h, 1, 1, 32);
  }, [format, bounds.w, bounds.h, previewSheetGridCounts, sheetPadding, sheetSpacing]);

  const effectiveScale = Math.max(1, Math.min(scale, maxSafeScale));

  useEffect(() => {
    if (scale > maxSafeScale) {
      setScale(maxSafeScale);
    }
  }, [scale, maxSafeScale]);

  const sheetLayoutMetrics = useMemo(
    () =>
      computeSpriteSheetLayout({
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
      }),
    [
      targetFrames,
      state.frames,
      bounds.w,
      bounds.h,
      effectiveScale,
      sheetLayout,
      sheetColumns,
      sheetRows,
      sheetPadding,
      sheetSpacing,
      sheetPowerOfTwo,
    ]
  );

  const activeTag = useMemo(
    () =>
      frameScope === 'tag' ? state.tags?.find((t) => t.id === selectedTagId) ?? null : null,
    [frameScope, state.tags, selectedTagId]
  );

  const activeSlice = useMemo(
    () =>
      areaMode === 'slice' ? state.slices?.find((s) => s.id === selectedSliceId) ?? null : null,
    [areaMode, state.slices, selectedSliceId]
  );

  const resolvedFilename = useMemo(
    () =>
      buildExportFilename({
        baseName: filename,
        format,
        frameCount: state.frames.length,
        frameIndex: singleFrameIndex,
        tagName: activeTag?.name ?? null,
        sliceName: activeSlice?.name ?? null,
        includeFrameNumber,
      }),
    [
      filename,
      format,
      state.frames.length,
      singleFrameIndex,
      activeTag?.name,
      activeSlice?.name,
      includeFrameNumber,
    ]
  );

  const sheetJsonContent = useMemo(() => {
    if (format !== 'spritesheet') return '';
    return generateSpriteSheetJson({
      imageFilename: resolvedFilename,
      layout: sheetLayoutMetrics,
      scale: effectiveScale,
      sourceBounds: bounds,
      canvasWidth: state.width,
      canvasHeight: state.height,
      jsonFormat: sheetJsonFormat,
      tags: state.tags,
      layers: state.layers,
      slices: state.slices,
      baseName: filename,
    });
  }, [
    format,
    resolvedFilename,
    sheetLayoutMetrics,
    effectiveScale,
    bounds,
    state.width,
    state.height,
    sheetJsonFormat,
    state.tags,
    state.layers,
    state.slices,
    filename,
  ]);

  const sheetJsonBytes = useMemo(
    () => (sheetJsonContent ? new Blob([sheetJsonContent]).size : 0),
    [sheetJsonContent]
  );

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

  const totalGifDurationMs = useMemo(
    () =>
      targetFrames.reduce(
        (sum, idx) =>
          sum +
          resolveGifFrameDelayCs({
            frameDurationMs: state.frames[idx]?.duration,
            timingMode: gifTimingMode,
            fps: gifFps,
            speedMultiplier: gifSpeed,
          }) *
            10,
        0
      ),
    [targetFrames, state.frames, gifTimingMode, gifFps, gifSpeed]
  );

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

  const handleCopyPng = useCallback(async () => {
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
      window.setTimeout(() => setCopiedPng(false), 1600);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to copy PNG to clipboard.');
    } finally {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  }, [
    format,
    state,
    effectiveScale,
    sheetLayout,
    sheetColumns,
    sheetRows,
    sheetPadding,
    sheetSpacing,
    sheetPowerOfTwo,
    targetFrames,
    bounds,
    layerScope,
    resampling,
    effectiveBgColor,
    singleFrameIndex,
  ]);

  const handleCopyJson = useCallback(async () => {
    if (!sheetJsonContent) return;
    setErrorMessage(null);
    try {
      await copyTextToClipboard(sheetJsonContent);
      setCopiedJson(true);
      setStatusMessage('Copied sprite sheet JSON to clipboard');
      window.setTimeout(() => setCopiedJson(false), 1600);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to copy JSON to clipboard.');
    }
  }, [sheetJsonContent]);

  const handleExport = useCallback(async () => {
    if (isExporting) return;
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
          setStatusMessage(`Exported ${resolvedFilename}`);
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
            const jsonFilename = resolvedFilename.replace(/\.png$/i, '.json');
            downloadTextFile(sheetJsonContent, jsonFilename);
            setStatusMessage(`Exported ${resolvedFilename} + ${jsonFilename}`);
          } else {
            setStatusMessage(`Exported ${resolvedFilename}`);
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
        });
        setExportProgress(100);
        downloadBlob(blob, resolvedFilename);
        setStatusMessage(`Exported ${resolvedFilename}`);
      } else if (format === 'aseprite') {
        setExportProgress(35);
        const bytes = await encodeAsepriteAsync(state);
        setExportProgress(100);
        const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/octet-stream' });
        downloadBlob(blob, resolvedFilename);
        setStatusMessage(`Exported ${resolvedFilename}`);
      }

      if (closeAfterExport) {
        onClose();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Export failed unexpectedly.');
    } finally {
      setIsExporting(false);
    }
  }, [
    isExporting,
    format,
    state,
    singleFrameIndex,
    effectiveScale,
    bounds,
    layerScope,
    resampling,
    effectiveBgColor,
    quality,
    resolvedFilename,
    sheetLayout,
    sheetColumns,
    sheetRows,
    sheetPadding,
    sheetSpacing,
    sheetPowerOfTwo,
    targetFrames,
    sheetIncludeJson,
    sheetJsonContent,
    gifLoopMode,
    gifCustomLoopCount,
    gifFps,
    gifTimingMode,
    gifSpeed,
    bgMode,
    closeAfterExport,
    onClose,
  ]);

  const exportShortcutHint = useShortcutHint('mod+enter');

  useShortcut(isOpen ? 'mod+enter' : null, handleExport, {
    layer: dialogContentRef,
    when: () => isOpen && !isExporting,
    description: 'Run export',
  });

  useShortcut(isOpen && format === 'gif' ? 'space' : null, () => setIsPlayingPreview((p) => !p), {
    layer: dialogContentRef,
    when: () => isOpen && format === 'gif' && targetFrames.length > 1,
    description: 'Toggle GIF preview playback',
  });

  const canCopyPng = format === 'png' || format === 'webp' || format === 'jpeg' || format === 'spritesheet';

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
        className="max-w-4xl h-[min(88dvh,760px)]"
      >
        <DialogHeader className="h-auto py-2.5">
          <div className="min-w-0 pr-3">
            <DialogTitle className="truncate">Export Studio</DialogTitle>
            <DialogDescription className="truncate mt-0.5">
              {state.title} — {state.width}×{state.height} px • {state.frames.length}{' '}
              {state.frames.length === 1 ? 'frame' : 'frames'} • {state.layers.length}{' '}
              {state.layers.length === 1 ? 'layer' : 'layers'}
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
            <X className="h-3.5 w-3.5" />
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
            <TabsList aria-label="Export format" className="border-b-0 overflow-x-auto">
              {FORMAT_TABS.map((tab) => {
                const Icon = tab.icon;
                return (
                  <TabsTab key={tab.id} value={tab.id} className="py-2 shrink-0">
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </TabsTab>
                );
              })}
              <TabsIndicator />
            </TabsList>
          </div>

          {FORMAT_TABS.map((tab) => (
            <TabsPanel
              key={tab.id}
              value={tab.id}
              className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden p-4 md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] data-[hidden]:hidden"
            >
              {tab.id === format && (
                <>
                  <div className="flex min-h-0 flex-col gap-3">
                    <ExportPreviewPane
                      state={state}
                      format={format}
                      scale={effectiveScale}
                      bounds={bounds}
                      layerScope={layerScope}
                      resampling={resampling}
                      effectiveBgColor={effectiveBgColor}
                      quality={quality}
                      singleFrameIndex={singleFrameIndex}
                      targetFrames={targetFrames}
                      gifTimingMode={gifTimingMode}
                      gifFps={gifFps}
                      gifSpeed={gifSpeed}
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
                    />

                    {isExporting && (
                      <div className="rounded-md border border-border bg-muted/30 p-3">
                        <Progress value={exportProgress} min={0} max={100}>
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
                      </div>
                    )}

                    {errorMessage && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                      >
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{errorMessage}</span>
                      </div>
                    )}

                    {statusMessage && !errorMessage && !isExporting && (
                      <div
                        role="status"
                        className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300"
                      >
                        <Check className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{statusMessage}</span>
                      </div>
                    )}
                  </div>

                  <ScrollArea className="min-h-0 h-full pr-1">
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
                      sheetJsonBytes={sheetJsonBytes}
                      onCopySheetJson={handleCopyJson}
                      copiedJson={copiedJson}
                      bounds={bounds}
                      sheetLayoutMetrics={sheetLayoutMetrics}
                      targetFrames={targetFrames}
                      totalGifDurationMs={totalGifDurationMs}
                    />
                  </ScrollArea>
                </>
              )}
            </TabsPanel>
          ))}
        </Tabs>

        <DialogFooter className="h-auto flex-wrap justify-between gap-2 py-2.5">
          <div className="flex items-center gap-2">
            <Switch
              aria-label="Close Export Studio after export"
              checked={closeAfterExport}
              onCheckedChange={setCloseAfterExport}
            />
            <span className="text-xs text-muted-foreground select-none">Close after export</span>
          </div>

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
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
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
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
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
