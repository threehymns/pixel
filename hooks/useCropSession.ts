import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import {
  CropAspectPreset,
  CropGuideMode,
  CropRect,
  ProjectState,
  ToolType,
} from '../types';
import { MAX_CANVAS_DIM, MIN_CANVAS_DIM } from '../constants';
import { getSelectionBoundingBox } from '../utils';
import {
  CropChangeSummary,
  clampCropRect,
  fitRectToAspectRatio,
  getAspectRatioValue,
  getProjectContentBounds,
  isFullCanvasCrop,
  summarizeCropChange,
} from '../utils/crop';
import { toast } from '../components/ui/toast';
import { setStatusMessage } from './useStatusStore';

export interface CropSessionController {
  isActive: boolean;
  cropRect: CropRect;
  aspectPreset: CropAspectPreset;
  guideMode: CropGuideMode;
  snapEnabled: boolean;
  contentBounds: CropRect | null;
  hasSelection: boolean;
  isDirty: boolean;
  cropSummary: CropChangeSummary;
  setCropRect: (rect: CropRect) => void;
  updateField: (field: 'x' | 'y' | 'w' | 'h', value: number) => void;
  setAspectPreset: (preset: CropAspectPreset) => void;
  swapDimensions: () => void;
  setGuideMode: (mode: CropGuideMode) => void;
  setSnapEnabled: (enabled: boolean) => void;
  fitToContent: (scope?: 'all-frames' | 'current-frame') => void;
  fitToSelection: () => void;
  resetToFullCanvas: () => void;
  nudgeCrop: (dx: number, dy: number, resize?: boolean) => void;
  applyCrop: () => void;
  cancelCrop: () => void;
}

interface UseCropSessionOptions {
  state: ProjectState;
  updateState: (
    updater: ProjectState | ((prev: ProjectState) => ProjectState),
    config?: any
  ) => void;
  cropToRect: (
    rect: CropRect,
    options?: { action?: string; nextTool?: ToolType }
  ) => boolean;
}

export function useCropSession({
  state,
  updateState,
  cropToRect,
}: UseCropSessionOptions): CropSessionController {
  const isActive = state.tool === 'crop';
  const previousToolRef = useRef<ToolType>('pencil');
  const [cropRect, setCropRectState] = useState<CropRect>({
    x: 0,
    y: 0,
    w: state.width,
    h: state.height,
  });
  const [aspectPreset, setAspectPresetState] = useState<CropAspectPreset>('free');
  const [guideMode, setGuideMode] = useState<CropGuideMode>('thirds');
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [contentBounds, setContentBounds] = useState<CropRect | null>(null);

  const stateRef = useRef(state);
  const cropRectRef = useRef(cropRect);
  const aspectPresetRef = useRef(aspectPreset);
  useLayoutEffect(() => {
    stateRef.current = state;
    cropRectRef.current = cropRect;
    aspectPresetRef.current = aspectPreset;
  });

  // Track last non-crop tool so Apply/Cancel returns seamlessly to it
  useEffect(() => {
    if (state.tool !== 'crop') {
      previousToolRef.current = state.tool;
    }
  }, [state.tool]);

  // Initialize crop rect & content bounds only when entering crop mode or switching projects/dimensions
  const initKeyRef = useRef<string>('');
  useEffect(() => {
    if (!isActive) {
      initKeyRef.current = '';
      return;
    }

    const key = `${state.id}:${state.width}x${state.height}`;
    if (initKeyRef.current === key) return;
    initKeyRef.current = key;

    const curState = stateRef.current;
    const bounds = getProjectContentBounds(
      curState.frames,
      curState.layers,
      curState.width,
      curState.height,
      { scope: 'all-frames', activeFrameIndex: curState.activeFrameIndex }
    );
    setContentBounds(bounds);
    setAspectPresetState('free');

    if (curState.selection && curState.selection.size > 0) {
      const selBox = getSelectionBoundingBox(curState.selection, curState.width);
      if (selBox.w > 0 && selBox.h > 0) {
        setCropRectState(clampCropRect(selBox));
        return;
      }
    }

    setCropRectState({
      x: 0,
      y: 0,
      w: curState.width,
      h: curState.height,
    });
  }, [isActive, state.id, state.width, state.height]);

  const setCropRect = useCallback((next: CropRect) => {
    setCropRectState(clampCropRect(next));
  }, []);

  const updateField = useCallback((field: 'x' | 'y' | 'w' | 'h', value: number) => {
    if (!Number.isFinite(value)) return;
    const rounded = Math.round(value);
    const cur = cropRectRef.current;
    const curState = stateRef.current;
    const ratio = getAspectRatioValue(aspectPresetRef.current, curState.width, curState.height);

    if (field === 'x' || field === 'y') {
      setCropRectState(clampCropRect({ ...cur, [field]: rounded }));
      return;
    }

    const clampedDim = Math.max(MIN_CANVAS_DIM, Math.min(MAX_CANVAS_DIM, rounded));
    if (ratio !== null && ratio > 0) {
      if (field === 'w') {
        const nextH = Math.max(MIN_CANVAS_DIM, Math.min(MAX_CANVAS_DIM, Math.round(clampedDim / ratio)));
        setCropRectState(clampCropRect({ ...cur, w: clampedDim, h: nextH }));
      } else {
        const nextW = Math.max(MIN_CANVAS_DIM, Math.min(MAX_CANVAS_DIM, Math.round(clampedDim * ratio)));
        setCropRectState(clampCropRect({ ...cur, w: nextW, h: clampedDim }));
      }
    } else {
      setCropRectState(clampCropRect({ ...cur, [field]: clampedDim }));
    }
  }, []);

  const setAspectPreset = useCallback((preset: CropAspectPreset) => {
    setAspectPresetState(preset);
    const curState = stateRef.current;
    const ratio = getAspectRatioValue(preset, curState.width, curState.height);
    if (ratio !== null) {
      setCropRectState((prev) => fitRectToAspectRatio(prev, ratio, curState.width, curState.height));
    }
  }, []);

  const swapDimensions = useCallback(() => {
    const cur = cropRectRef.current;
    const cx = cur.x + cur.w / 2;
    const cy = cur.y + cur.h / 2;
    const nextW = cur.h;
    const nextH = cur.w;
    setCropRectState(
      clampCropRect({
        x: Math.round(cx - nextW / 2),
        y: Math.round(cy - nextH / 2),
        w: nextW,
        h: nextH,
      })
    );
    setAspectPresetState((prev) => {
      if (prev === '4:3') return '3:4';
      if (prev === '3:4') return '4:3';
      if (prev === '16:9') return '9:16';
      if (prev === '9:16') return '16:9';
      if (prev === 'original' && stateRef.current.width !== stateRef.current.height) return 'free';
      return prev;
    });
  }, []);

  const fitToContent = useCallback((scope: 'all-frames' | 'current-frame' = 'all-frames') => {
    const curState = stateRef.current;
    const bounds = getProjectContentBounds(
      curState.frames,
      curState.layers,
      curState.width,
      curState.height,
      { scope, activeFrameIndex: curState.activeFrameIndex }
    );
    setContentBounds(bounds);
    if (!bounds) {
      toast.info('Canvas has no non-transparent pixels to trim.');
      return;
    }
    setAspectPresetState('free');
    setCropRectState(clampCropRect(bounds));
    setStatusMessage({ text: `Fitted crop to content (${bounds.w}×${bounds.h} px)`, type: 'info' });
  }, []);

  const fitToSelection = useCallback(() => {
    const curState = stateRef.current;
    if (!curState.selection || curState.selection.size === 0) return;
    const box = getSelectionBoundingBox(curState.selection, curState.width);
    if (box.w > 0 && box.h > 0) {
      setAspectPresetState('free');
      setCropRectState(clampCropRect(box));
      setStatusMessage({ text: `Fitted crop to selection (${box.w}×${box.h} px)`, type: 'info' });
    }
  }, []);

  const resetToFullCanvas = useCallback(() => {
    const curState = stateRef.current;
    setAspectPresetState('free');
    setCropRectState({
      x: 0,
      y: 0,
      w: curState.width,
      h: curState.height,
    });
  }, []);

  const nudgeCrop = useCallback((dx: number, dy: number, resize: boolean = false) => {
    setCropRectState((prev) => {
      if (resize) {
        return clampCropRect({
          ...prev,
          w: Math.max(MIN_CANVAS_DIM, prev.w + dx),
          h: Math.max(MIN_CANVAS_DIM, prev.h + dy),
        });
      }
      return clampCropRect({
        ...prev,
        x: prev.x + dx,
        y: prev.y + dy,
      });
    });
  }, []);

  const applyCrop = useCallback(() => {
    const curState = stateRef.current;
    const rect = clampCropRect(cropRectRef.current);
    const returnTool = previousToolRef.current === 'crop' ? 'pencil' : previousToolRef.current;

    if (isFullCanvasCrop(rect, curState.width, curState.height)) {
      updateState((prev) => ({ ...prev, tool: returnTool }));
      setStatusMessage({ text: 'Canvas unchanged', type: 'info' });
      return;
    }

    const summary = summarizeCropChange(rect, curState.width, curState.height);
    const verb =
      summary.mode === 'expand'
        ? 'Expand Canvas'
        : summary.mode === 'mixed'
          ? 'Resize & Crop'
          : 'Crop Canvas';
    const doneVerb =
      summary.mode === 'expand'
        ? 'Expanded'
        : summary.mode === 'mixed'
          ? 'Resized'
          : 'Cropped';

    const applied = cropToRect(rect, {
      action: `${verb} (${rect.w}×${rect.h})`,
      nextTool: returnTool,
    });
    if (applied) {
      setStatusMessage({ text: `${doneVerb} canvas to ${rect.w}×${rect.h} px`, type: 'success' });
    }
  }, [cropToRect, updateState]);

  const cancelCrop = useCallback(() => {
    const returnTool = previousToolRef.current === 'crop' ? 'pencil' : previousToolRef.current;
    updateState((prev) => ({ ...prev, tool: returnTool }));
    setStatusMessage({ text: 'Crop cancelled', type: 'info' });
  }, [updateState]);

  const hasSelection = Boolean(state.selection && state.selection.size > 0);
  const cropSummary = useMemo(
    () => summarizeCropChange(cropRect, state.width, state.height),
    [cropRect, state.width, state.height]
  );
  const isDirty = cropSummary.mode !== 'unchanged';

  return {
    isActive,
    cropRect,
    aspectPreset,
    guideMode,
    snapEnabled,
    contentBounds,
    hasSelection,
    isDirty,
    cropSummary,
    setCropRect,
    updateField,
    setAspectPreset,
    swapDimensions,
    setGuideMode,
    setSnapEnabled,
    fitToContent,
    fitToSelection,
    resetToFullCanvas,
    nudgeCrop,
    applyCrop,
    cancelCrop,
  };
}
