
import { useRef, useLayoutEffect, useCallback } from 'react';
import { ProjectState, PixelGrid, Position, ToolType, Modifiers, PixelValue, PixelHistoryPatch, PixelLayerPatch } from '../types';
import {
  EMPTY_PIXEL,
  createPixelGrid,
  clonePixelGrid,
  packRGBA,
  encodeIndexedPixel,
  pixelToHex,
  pixelToRgb,
  resolveColorToPixel,
  buildLayerPatch,
  getSelectionBoundingBox,
  getLayersContentBounds,
  bresenhamLine,
  pixelPerfectFilter,
  getIndex,
  floodFillInPlace,
  bresenhamEllipse,
  forEachFilledEllipseSpan,
  getRotatedSelectionBounds,
  applyRotateSelectionInto,
  rotateSelectionMask,
  hexToRgb,
  findNearestPaletteIndex,
  applyScaleSelectionInto,
  scaleSelectionMask,
  getLayerParentMap,
  isLayerVisible,
  isLayerEffectivelyLocked,
  isLayerMovementLocked,
  getCompositePixelsForWand,
  SelectionMask,
} from '../utils';
import {
  buildLayerPatchFromRect,
  createAliasedPixelGridView,
  extractRectPatch,
  isPixelGridBufferShared,
  markPixelGridContentFromPatch,
  markPixelGridDelta,
  prepareCoWGrid,
} from '../utils/pixelBuffer';
import { resolveHydratedPixelGrid } from '../utils/layerBitmapCache';
import {
  applyConvolutionDab,
  blendRgbaOver,
  colorsWithinToleranceRgb,
  computeShapeBounds,
  eraseRgbaByOpacity,
  floodFillAdvancedInPlace,
  getBrushMask,
  sampleCompositedPixelAt,
} from '../utils/brushEngine';
import {
  publishLiveStroke,
  clearLiveStroke,
  publishLiveShapePreview,
  clearLiveShapePreview,
  publishLiveEyedropper,
  clearLiveEyedropper,
  setLastStrokeAnchor,
} from './useLiveStrokeStore';
import { toast } from '../components/ui/toast';

const BRUSH_CHAIN_TOOLS: ReadonlySet<ToolType> = new Set([
  'pencil',
  'eraser',
  'smudge',
  'blur',
  'sharpen',
  'color-replace',
]);

const ALT_EYEDROPPER_TOOLS: ReadonlySet<ToolType> = new Set([
  'pencil',
  'eraser',
  'smudge',
  'blur',
  'sharpen',
  'color-replace',
  'bucket',
  'line',
  'rect',
  'filled-rect',
  'ellipse',
  'filled-ellipse',
]);

export function useCanvasTools(
  state: ProjectState,
  updateState: (s: ProjectState, historyConfig?: { action: string; tool?: ToolType; patch?: PixelHistoryPatch }) => void
) {
  const strokeStartDataRef = useRef<PixelGrid | null>(null);
  const activeStrokePixelsRef = useRef<PixelGrid | null>(null);
  const isInPlaceStrokeRef = useRef<boolean>(false);
  const origPixelBackupRef = useRef<Map<number, number>>(new Map());
  const strokeMetaRef = useRef<{ projectId: string; frameIndex: number; layerId: string } | null>(null);
  const strokeDirtyRef = useRef<boolean>(false);
  const strokeBoundsRef = useRef<{ minX: number; minY: number; maxX: number; maxY: number } | null>(null);
  const lastReplayIndicesRef = useRef<number[]>([]);
  const wasUsingStartBufferRef = useRef<boolean>(false);
  const strokePathRef = useRef<Position[]>([]);
  const originRef = useRef<Position | null>(null);
  const lastShapeCursorRef = useRef<Position | null>(null);
  const lastBrushPointRef = useRef<Position | null>(null);
  const lastStrokeEndRef = useRef<{
    projectId: string;
    layerId: string;
    frameIndex: number;
    tool: ToolType;
    x: number;
    y: number;
  } | null>(null);

  const strokeSecondaryRef = useRef<boolean>(false);
  const isPickingSessionRef = useRef<boolean>(false);
  const pendingPickRef = useRef<{ hex: string; target: 'primary' | 'secondary' } | null>(null);
  const pickPreviousHexRef = useRef<string>('#000000');

  const pendingFilledShapeRef = useRef<{
    tool: 'filled-rect' | 'filled-ellipse';
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    reverseShading: boolean;
    colorHex: string;
    opacity01: number;
    isShading: boolean;
  } | null>(null);
  const smudgeReservoirRef = useRef<Map<string, PixelValue>>(new Map());
  const lastSmudgePointRef = useRef<Position | null>(null);
  const strokeBlockedRef = useRef<boolean>(false);
  const lastBlockToastRef = useRef<{ msg: string; ts: number }>({ msg: '', ts: 0 });

  const stateRef = useRef(state);
  const updateStateRef = useRef(updateState);
  useLayoutEffect(() => {
    stateRef.current = state;
    updateStateRef.current = updateState;
  });

  const resolvePixelValue = (hex: string): PixelValue => {
    const { colorMode, palette } = stateRef.current;
    return resolveColorToPixel(hex, colorMode, palette);
  };

  const getShadedValue = (currentVal: PixelValue, moveForward: boolean): PixelValue => {
    if (currentVal === EMPTY_PIXEL) return EMPTY_PIXEL;
    const { shades, palette, colorMode } = stateRef.current;
    if (shades.length < 2) return currentVal;

    const currentHex = pixelToHex(currentVal, palette);
    if (!currentHex) return currentVal;

    const lowerHex = currentHex.toLowerCase();
    const shadeIndex = shades.findIndex(s => s.toLowerCase() === lowerHex);

    if (shadeIndex === -1) return currentVal;

    let nextIndex = moveForward ? shadeIndex + 1 : shadeIndex - 1;
    if (nextIndex < 0) nextIndex = 0;
    if (nextIndex >= shades.length) nextIndex = shades.length - 1;

    const nextHex = shades[nextIndex];
    if (colorMode === 'indexed') {
      const pIdx = palette.findIndex(p => p.toLowerCase() === nextHex.toLowerCase());
      return pIdx === -1 ? currentVal : encodeIndexedPixel(pIdx);
    }
    const existingA = (currentVal >>> 24) & 0xff;
    const [nr, ng, nb] = hexToRgb(nextHex);
    return packRGBA(nr, ng, nb, existingA || 255);
  };

  const notifyPaintBlocked = (reason: string) => {
    const now = Date.now();
    if (lastBlockToastRef.current.msg === reason && now - lastBlockToastRef.current.ts < 1200) {
      return;
    }
    lastBlockToastRef.current = { msg: reason, ts: now };
    toast.info(reason);
  };

  const getActiveLayerPaintBlockReason = (curState: ProjectState, activeTool: ToolType): string | null => {
    const activeLayer = curState.layers.find((l) => l.id === curState.activeLayerId);
    if (!activeLayer) return 'No active layer selected';
    if (activeLayer.type === 'group') return 'Cannot paint on a layer group — select a pixel layer';
    const parentMap = getLayerParentMap(curState.layers);
    if (isLayerEffectivelyLocked(activeLayer, curState.layers, parentMap)) {
      return activeLayer.locked ? 'Active layer is locked' : 'Active layer is inside a locked group';
    }
    if (!isLayerVisible(activeLayer, curState.layers, parentMap)) {
      return 'Active layer is hidden';
    }
    if (activeTool === 'eraser' && activeLayer.lockAlpha) {
      return 'Alpha Lock is enabled — cannot erase pixels';
    }
    return null;
  };

  const handleDrawStart = useCallback((pos: Position, modifiers: Modifiers) => {
    const curState = stateRef.current;
    const {
      id,
      activeFrameIndex,
      activeLayerId,
      frames,
      width,
      height,
      tool,
      brushSize,
      brushShape,
      primaryColor,
      secondaryColor,
    } = curState;
    const currentFrame = frames[activeFrameIndex];
    if (!currentFrame) return;

    const isSecondary = Boolean(modifiers.secondary);
    strokeSecondaryRef.current = isSecondary;

    // Alt + click enters temporary Eyedropper on all paint/fill/shape tools.
    // (When dragging a shape without Alt at start, pressing Alt mid-drag triggers From-Center instead.)
    const isPickingTool = tool === 'eyedropper' || (modifiers.alt && ALT_EYEDROPPER_TOOLS.has(tool));
    isPickingSessionRef.current = isPickingTool;
    pendingPickRef.current = null;

    if (isPickingTool) {
      const targetSecondary = isSecondary || (tool === 'eyedropper' && modifiers.alt);
      pickPreviousHexRef.current = targetSecondary ? secondaryColor : primaryColor;
      strokeBlockedRef.current = false;
      strokeStartDataRef.current = null;
      activeStrokePixelsRef.current = null;
      strokeMetaRef.current = null;
      pendingFilledShapeRef.current = null;
      clearLiveShapePreview();
      return;
    }

    const blockReason = getActiveLayerPaintBlockReason(curState, tool);
    if (blockReason) {
      strokeBlockedRef.current = true;
      strokeStartDataRef.current = null;
      activeStrokePixelsRef.current = null;
      strokeMetaRef.current = null;
      pendingFilledShapeRef.current = null;
      clearLiveShapePreview();
      notifyPaintBlocked(blockReason);
      return;
    }

    strokeBlockedRef.current = false;
    const basePixels = resolveHydratedPixelGrid(currentFrame.layerData[activeLayerId]);
    strokeStartDataRef.current = basePixels;
    activeStrokePixelsRef.current = null;
    isInPlaceStrokeRef.current = false;
    origPixelBackupRef.current.clear();
    strokeMetaRef.current = { projectId: id, frameIndex: activeFrameIndex, layerId: activeLayerId };
    strokeDirtyRef.current = false;
    strokeBoundsRef.current = null;
    lastReplayIndicesRef.current.length = 0;
    wasUsingStartBufferRef.current = false;
    strokePathRef.current = [];
    lastShapeCursorRef.current = { x: pos.x, y: pos.y };
    lastBrushPointRef.current = { x: pos.x, y: pos.y };
    pendingFilledShapeRef.current = null;
    clearLiveShapePreview();
    clearLiveEyedropper();
    lastSmudgePointRef.current = { x: pos.x, y: pos.y };

    // Shift+Click straight-line chaining for freehand brush tools
    const prevEnd = lastStrokeEndRef.current;
    if (
      modifiers.shift &&
      BRUSH_CHAIN_TOOLS.has(tool) &&
      prevEnd &&
      prevEnd.projectId === id &&
      prevEnd.layerId === activeLayerId &&
      prevEnd.frameIndex === activeFrameIndex &&
      prevEnd.tool === tool
    ) {
      originRef.current = { x: prevEnd.x, y: prevEnd.y };
    } else {
      originRef.current = { x: pos.x, y: pos.y };
    }

    if (tool === 'smudge') {
      smudgeReservoirRef.current.clear();
      if (basePixels) {
        const mask = getBrushMask(brushSize, brushShape);
        const offsets = mask.offsets;
        for (let i = 0; i < offsets.length; i += 2) {
          const rx = offsets[i];
          const ry = offsets[i + 1];
          const sampleX = pos.x + rx;
          const sampleY = pos.y + ry;
          if (sampleX >= 0 && sampleX < width && sampleY >= 0 && sampleY < height) {
            const idx = getIndex(sampleX, sampleY, width);
            const val = basePixels[idx];
            if (val !== EMPTY_PIXEL) {
              smudgeReservoirRef.current.set(`${rx},${ry}`, val);
            }
          }
        }
      }
    }
  }, []);

  const handleDraw = useCallback((x: number, y: number, modifiers: Modifiers) => {
    const curState = stateRef.current;
    const {
      id,
      activeFrameIndex,
      activeLayerId,
      frames,
      tool,
      primaryColor,
      secondaryColor,
      width,
      height,
      selection,
      colorMode,
      palette,
      inkType,
      symmetry,
    } = curState;
    const currentFrame = frames[activeFrameIndex];
    if (!currentFrame) return;

    const isSecondary = strokeSecondaryRef.current || Boolean(modifiers.secondary);

    // Eyedropper / Alt-Eyedropper session: exact composited sampling + 60fps Loupe preview
    if (isPickingSessionRef.current) {
      const sampleAll = curState.eyedropperSampleAllLayers ?? true;
      const sampled = sampleCompositedPixelAt(curState, activeFrameIndex, x, y, sampleAll);
      const targetSecondary = isSecondary || (tool === 'eyedropper' && modifiers.alt);
      const target: 'primary' | 'secondary' = targetSecondary ? 'secondary' : 'primary';

      publishLiveEyedropper({
        projectId: id,
        x,
        y,
        pickedHex: sampled ? sampled.hex : null,
        previousHex: pickPreviousHexRef.current,
        target,
        alpha: sampled ? sampled.a : 0,
      });

      if (sampled) {
        pendingPickRef.current = { hex: sampled.hex, target };
      } else {
        pendingPickRef.current = null;
      }
      return;
    }

    if (strokeBlockedRef.current) return;
    const activeLayer = curState.layers.find((l) => l.id === activeLayerId);
    if (!activeLayer || activeLayer.type === 'group') return;
    const isAlphaLocked = Boolean(activeLayer.lockAlpha);
    const brushOpacity01 =
      colorMode === 'rgba'
        ? Math.max(0.01, Math.min(1, (curState.brushOpacity ?? 100) / 100))
        : 1;

    // -------------------------------------------------------------------------
    // Paint Bucket (Tolerance, Sample All Layers, Opacity, Right-Click Secondary)
    // -------------------------------------------------------------------------
    if (tool === 'bucket') {
      const blockReason = getActiveLayerPaintBlockReason(curState, tool);
      if (blockReason) {
        notifyPaintBlocked(blockReason);
        return;
      }
      const basePixels = resolveHydratedPixelGrid(currentFrame.layerData[activeLayerId]);
      if (isAlphaLocked) {
        const clickedVal = basePixels ? basePixels[getIndex(x, y, width)] : EMPTY_PIXEL;
        if (clickedVal === EMPTY_PIXEL) {
          notifyPaintBlocked('Alpha Lock is enabled — cannot fill transparent area');
          return;
        }
      }

      const activeColorHex = isSecondary ? secondaryColor : primaryColor;
      const activeVal = resolvePixelValue(activeColorHex);
      const activeRgb = hexToRgb(activeColorHex);
      const isContiguous = modifiers.shift ? false : curState.fillContiguous;
      const fillTolerance = Math.max(0, Math.min(255, curState.fillTolerance ?? 0));
      const sampleAllLayers = Boolean(curState.fillSampleAllLayers);
      const reverseShading = isSecondary || modifiers.ctrl;

      const variants = [{ x, y }];
      if (symmetry.x) variants.push({ x: width - 1 - x, y });
      if (symmetry.y) variants.push({ x, y: height - 1 - y });
      if (symmetry.x && symmetry.y) variants.push({ x: width - 1 - x, y: height - 1 - y });

      const fillBounds = { minX: width, minY: height, maxX: -1, maxY: -1 };
      const useFastExactInPlace =
        Boolean(basePixels && !isPixelGridBufferShared(basePixels)) &&
        variants.length === 1 &&
        inkType !== 'shading' &&
        fillTolerance === 0 &&
        !sampleAllLayers &&
        brushOpacity01 >= 0.999 &&
        !isAlphaLocked;

      let workingGrid: PixelGrid;
      let layerPatch: PixelLayerPatch | null = null;

      if (useFastExactInPlace && basePixels) {
        const startIdx = getIndex(x, y, width);
        const origTargetVal = basePixels[startIdx];
        const spans: number[] = [];
        workingGrid = createAliasedPixelGridView(basePixels);
        const changed = floodFillInPlace(
          workingGrid,
          x,
          y,
          activeVal,
          width,
          height,
          isContiguous,
          selection,
          fillBounds,
          spans
        );
        if (!changed || fillBounds.maxX < fillBounds.minX || fillBounds.maxY < fillBounds.minY) {
          return;
        }
        const pw = fillBounds.maxX - fillBounds.minX + 1;
        const ph = fillBounds.maxY - fillBounds.minY + 1;
        const after = extractRectPatch(workingGrid, width, fillBounds.minX, fillBounds.minY, pw, ph);
        const before = new Uint32Array(after);
        for (let s = 0; s < spans.length; s += 3) {
          const sy = spans[s] - fillBounds.minY;
          const slx = spans[s + 1] - fillBounds.minX;
          const srx = spans[s + 2] - fillBounds.minX;
          const rowOff = sy * pw;
          before.fill(origTargetVal, rowOff + slx, rowOff + srx + 1);
        }
        markPixelGridContentFromPatch(workingGrid, basePixels, after);
        layerPatch = {
          layerId: activeLayerId,
          x: fillBounds.minX,
          y: fillBounds.minY,
          w: pw,
          h: ph,
          before,
          after,
        };
      } else {
        const sampleGrid = sampleAllLayers ? getCompositePixelsForWand(curState, activeFrameIndex) : undefined;
        workingGrid = basePixels ? clonePixelGrid(basePixels) : createPixelGrid(width * height);
        let anyChanged = false;

        for (let vi = 0; vi < variants.length; vi++) {
          const v = variants[vi];
          const startIdx = getIndex(v.x, v.y, width);
          const startVal = workingGrid[startIdx];
          if (isAlphaLocked && startVal === EMPTY_PIXEL) continue;

          if (inkType === 'shading') {
            if (startVal === EMPTY_PIXEL) continue;
            const nextVal = getShadedValue(startVal, !reverseShading);
            if (nextVal === startVal) continue;
            const nextHex = pixelToHex(nextVal, palette);
            const nextRgb = nextHex ? hexToRgb(nextHex) : activeRgb;
            if (
              floodFillAdvancedInPlace({
                targetPixels: workingGrid,
                samplePixels: sampleGrid,
                startX: v.x,
                startY: v.y,
                width,
                height,
                fillValue: nextVal,
                fillRgb: nextRgb,
                colorMode,
                palette,
                opacity01: 1,
                tolerance: fillTolerance,
                contiguous: isContiguous,
                lockAlpha: isAlphaLocked,
                selection,
                outBounds: fillBounds,
              })
            ) {
              anyChanged = true;
            }
          } else {
            if (
              floodFillAdvancedInPlace({
                targetPixels: workingGrid,
                samplePixels: sampleGrid,
                startX: v.x,
                startY: v.y,
                width,
                height,
                fillValue: activeVal,
                fillRgb: activeRgb,
                colorMode,
                palette,
                opacity01: brushOpacity01,
                tolerance: fillTolerance,
                contiguous: isContiguous,
                lockAlpha: isAlphaLocked,
                selection,
                outBounds: fillBounds,
              })
            ) {
              anyChanged = true;
            }
          }
        }

        if (!anyChanged || fillBounds.maxX < fillBounds.minX || fillBounds.maxY < fillBounds.minY) return;
        layerPatch = buildLayerPatch(activeLayerId, basePixels, workingGrid, width, height, fillBounds);
      }

      if (!layerPatch) return;
      markPixelGridDelta(workingGrid, basePixels, {
        x: layerPatch.x,
        y: layerPatch.y,
        w: layerPatch.w,
        h: layerPatch.h,
      });

      const newFrames = frames.map((f, i) =>
        i !== activeFrameIndex ? f : { ...f, layerData: { ...f.layerData, [activeLayerId]: workingGrid } }
      );
      const nextState = { ...stateRef.current, frames: newFrames };
      stateRef.current = nextState;
      updateStateRef.current(nextState, {
        action: inkType === 'shading' ? 'Shading Fill' : 'Bucket Fill',
        tool: 'bucket',
        patch: { frameIndex: activeFrameIndex, layers: [layerPatch] },
      });
      return;
    }

    // -------------------------------------------------------------------------
    // Fast Vector Preview Path for Filled Rect / Filled Ellipse
    // Supports Shift (1:1 without collapse), Alt (From Center), Space (Reposition),
    // Right-Click Secondary Color, and RGBA Brush Opacity
    // -------------------------------------------------------------------------
    if (tool === 'filled-rect' || tool === 'filled-ellipse') {
      if (!strokeMetaRef.current) {
        strokeStartDataRef.current = resolveHydratedPixelGrid(currentFrame.layerData[activeLayerId]);
        strokeMetaRef.current = { projectId: id, frameIndex: activeFrameIndex, layerId: activeLayerId };
      }
      if (!originRef.current) originRef.current = { x, y };
      if (modifiers.space && lastShapeCursorRef.current) {
        const sdx = x - lastShapeCursorRef.current.x;
        const sdy = y - lastShapeCursorRef.current.y;
        originRef.current = { x: originRef.current.x + sdx, y: originRef.current.y + sdy };
      }
      lastShapeCursorRef.current = { x, y };

      const bounds = computeShapeBounds(originRef.current, { x, y }, {
        square: modifiers.shift,
        fromCenter: modifiers.alt,
      });

      const activeColorHex = isSecondary ? secondaryColor : primaryColor;
      const isShading = inkType === 'shading';
      pendingFilledShapeRef.current = {
        tool,
        x0: bounds.x0,
        y0: bounds.y0,
        x1: bounds.x1,
        y1: bounds.y1,
        reverseShading: isSecondary || modifiers.ctrl,
        colorHex: activeColorHex,
        opacity01: brushOpacity01,
        isShading,
      };
      publishLiveShapePreview({
        projectId: id,
        tool,
        x0: bounds.x0,
        y0: bounds.y0,
        x1: bounds.x1,
        y1: bounds.y1,
        left: bounds.left,
        top: bounds.top,
        right: bounds.right,
        bottom: bounds.bottom,
        colorHex: activeColorHex,
        opacity: brushOpacity01,
        isShading,
        renderVectorFill: true,
      });
      return;
    }

    // -------------------------------------------------------------------------
    // Brush, Outlined Shape, Smudge, Blur, Sharpen, and Color Replace Pipeline
    // -------------------------------------------------------------------------
    const isShapeTool = tool === 'line' || tool === 'rect' || tool === 'ellipse';
    const isPixelPerfectPencil = curState.pixelPerfect && curState.brushSize === 1 && !modifiers.shift && tool === 'pencil';
    const isFullStrokeReplay = modifiers.shift || isShapeTool || isPixelPerfectPencil;
    const useStartBuffer =
      isFullStrokeReplay &&
      (tool === 'pencil' ||
        tool === 'eraser' ||
        tool === 'line' ||
        tool === 'rect' ||
        tool === 'ellipse' ||
        tool === 'blur' ||
        tool === 'sharpen' ||
        tool === 'color-replace');

    if (!strokeMetaRef.current) {
      strokeStartDataRef.current = resolveHydratedPixelGrid(currentFrame.layerData[activeLayerId]);
      strokeMetaRef.current = { projectId: id, frameIndex: activeFrameIndex, layerId: activeLayerId };
      strokeDirtyRef.current = false;
      strokeBoundsRef.current = null;
      lastReplayIndicesRef.current.length = 0;
      wasUsingStartBufferRef.current = false;
      isInPlaceStrokeRef.current = false;
      origPixelBackupRef.current.clear();
    }
    if (!activeStrokePixelsRef.current) {
      const startBuf = strokeStartDataRef.current;
      if (startBuf && !isPixelGridBufferShared(startBuf)) {
        activeStrokePixelsRef.current = createAliasedPixelGridView(startBuf);
        isInPlaceStrokeRef.current = true;
      } else {
        activeStrokePixelsRef.current = startBuf
          ? clonePixelGrid(startBuf)
          : createPixelGrid(width * height);
        isInPlaceStrokeRef.current = false;
      }
    }

    const layerPixels = activeStrokePixelsRef.current;
    const isInPlaceStroke = isInPlaceStrokeRef.current;
    const origBackup = origPixelBackupRef.current;
    const startBufRef = strokeStartDataRef.current;

    const getPreStrokePixel = (idx: number): PixelValue => {
      if (isInPlaceStroke) {
        const backed = origBackup.get(idx);
        return backed !== undefined ? backed : layerPixels[idx];
      }
      return startBufRef ? startBufRef[idx] : EMPTY_PIXEL;
    };

    const setLayerPixel = (idx: number, nextVal: PixelValue) => {
      const currentVal = layerPixels[idx];
      if (isAlphaLocked && (currentVal === EMPTY_PIXEL || nextVal === EMPTY_PIXEL)) {
        return;
      }
      if (isInPlaceStroke && !origBackup.has(idx)) {
        origBackup.set(idx, currentVal);
      }
      layerPixels[idx] = nextVal;
    };

    let dirtyMinX = width;
    let dirtyMinY = height;
    let dirtyMaxX = -1;
    let dirtyMaxY = -1;
    let fullRedraw = false;
    let changed = false;

    const isPaintOrEffectTool =
      tool === 'pencil' ||
      tool === 'eraser' ||
      tool === 'smudge' ||
      tool === 'line' ||
      tool === 'rect' ||
      tool === 'ellipse' ||
      tool === 'blur' ||
      tool === 'sharpen' ||
      tool === 'color-replace';

    if (isPaintOrEffectTool) {
      if (!originRef.current) originRef.current = { x, y };

      if (isShapeTool && modifiers.space && lastShapeCursorRef.current) {
        const sdx = x - lastShapeCursorRef.current.x;
        const sdy = y - lastShapeCursorRef.current.y;
        originRef.current = { x: originRef.current.x + sdx, y: originRef.current.y + sdy };
      }
      lastShapeCursorRef.current = { x, y };
      lastBrushPointRef.current = { x, y };

      const activeColorHex = isSecondary || (modifiers.ctrl && tool === 'pencil') ? secondaryColor : primaryColor;
      const activeVal = resolvePixelValue(activeColorHex);
      const activeRgb = hexToRgb(activeColorHex);

      let pointsToDraw: Position[] = [];

      if (modifiers.shift || isShapeTool) {
        if (tool === 'line') {
          const shapeBounds = computeShapeBounds(originRef.current, { x, y }, {
            square: modifiers.shift,
            fromCenter: modifiers.alt,
            isLine: true,
          });
          pointsToDraw = bresenhamLine(shapeBounds.x0, shapeBounds.y0, shapeBounds.x1, shapeBounds.y1);
          publishLiveShapePreview({
            projectId: id,
            tool: 'line',
            x0: shapeBounds.x0,
            y0: shapeBounds.y0,
            x1: shapeBounds.x1,
            y1: shapeBounds.y1,
            left: shapeBounds.left,
            top: shapeBounds.top,
            right: shapeBounds.right,
            bottom: shapeBounds.bottom,
            colorHex: activeColorHex,
            opacity: brushOpacity01,
            isShading: inkType === 'shading',
            renderVectorFill: false,
          });
        } else if (tool === 'rect') {
          const shapeBounds = computeShapeBounds(originRef.current, { x, y }, {
            square: modifiers.shift,
            fromCenter: modifiers.alt,
          });
          for (let cx = shapeBounds.left; cx <= shapeBounds.right; cx++) {
            pointsToDraw.push({ x: cx, y: shapeBounds.top });
            if (shapeBounds.bottom !== shapeBounds.top) {
              pointsToDraw.push({ x: cx, y: shapeBounds.bottom });
            }
          }
          for (let cy = shapeBounds.top + 1; cy < shapeBounds.bottom; cy++) {
            pointsToDraw.push({ x: shapeBounds.left, y: cy });
            if (shapeBounds.right !== shapeBounds.left) {
              pointsToDraw.push({ x: shapeBounds.right, y: cy });
            }
          }
          publishLiveShapePreview({
            projectId: id,
            tool: 'rect',
            x0: shapeBounds.x0,
            y0: shapeBounds.y0,
            x1: shapeBounds.x1,
            y1: shapeBounds.y1,
            left: shapeBounds.left,
            top: shapeBounds.top,
            right: shapeBounds.right,
            bottom: shapeBounds.bottom,
            colorHex: activeColorHex,
            opacity: brushOpacity01,
            isShading: inkType === 'shading',
            renderVectorFill: false,
          });
        } else if (tool === 'ellipse') {
          const shapeBounds = computeShapeBounds(originRef.current, { x, y }, {
            square: modifiers.shift,
            fromCenter: modifiers.alt,
          });
          pointsToDraw = bresenhamEllipse(shapeBounds.x0, shapeBounds.y0, shapeBounds.x1, shapeBounds.y1);
          publishLiveShapePreview({
            projectId: id,
            tool: 'ellipse',
            x0: shapeBounds.x0,
            y0: shapeBounds.y0,
            x1: shapeBounds.x1,
            y1: shapeBounds.y1,
            left: shapeBounds.left,
            top: shapeBounds.top,
            right: shapeBounds.right,
            bottom: shapeBounds.bottom,
            colorHex: activeColorHex,
            opacity: brushOpacity01,
            isShading: inkType === 'shading',
            renderVectorFill: false,
          });
        } else {
          // Shift-constrained straight line for freehand brush tools (and Shift+Click line chain)
          pointsToDraw = bresenhamLine(originRef.current.x, originRef.current.y, x, y);
        }
      } else if (isFullStrokeReplay) {
        if (strokePathRef.current.length > 0) {
          const lastPoint = strokePathRef.current[strokePathRef.current.length - 1];
          if (lastPoint.x === x && lastPoint.y === y) return;
          const newPoints = bresenhamLine(lastPoint.x, lastPoint.y, x, y);
          strokePathRef.current.push(...newPoints.slice(1));
        } else {
          strokePathRef.current.push({ x, y });
        }
        pointsToDraw = strokePathRef.current;
      } else {
        if (strokePathRef.current.length === 0) {
          strokePathRef.current.push({ x, y });
          pointsToDraw = [{ x, y }];
        } else {
          const lastPoint = strokePathRef.current[strokePathRef.current.length - 1];
          if (lastPoint.x === x && lastPoint.y === y) return;
          const newPoints = bresenhamLine(lastPoint.x, lastPoint.y, x, y);
          const incrementalPoints = newPoints.slice(1);
          strokePathRef.current.push(...incrementalPoints);
          pointsToDraw = incrementalPoints;
        }
      }

      if (isPixelPerfectPencil) {
        pointsToDraw = pixelPerfectFilter(pointsToDraw);
      }

      if (pointsToDraw.length === 0) return;

      // Restore previously replayed indices for shapes / Shift-lines / pixel-perfect
      if (useStartBuffer) {
        const startBuf = strokeStartDataRef.current;
        if (!wasUsingStartBufferRef.current && strokeDirtyRef.current) {
          if (isInPlaceStroke) {
            origBackup.forEach((origVal, idx) => {
              layerPixels[idx] = origVal;
            });
          } else if (startBuf) {
            layerPixels.set(startBuf);
          } else {
            layerPixels.fill(EMPTY_PIXEL);
          }
          fullRedraw = true;
          lastReplayIndicesRef.current.length = 0;
        } else {
          const prevIndices = lastReplayIndicesRef.current;
          for (let i = 0; i < prevIndices.length; i++) {
            const idx = prevIndices[i];
            if (isInPlaceStroke) {
              const origVal = origBackup.get(idx);
              if (origVal !== undefined) {
                layerPixels[idx] = origVal;
              }
            } else {
              layerPixels[idx] = startBuf ? startBuf[idx] : EMPTY_PIXEL;
            }
            const px = idx % width;
            const py = (idx / width) | 0;
            if (px < dirtyMinX) dirtyMinX = px;
            if (px > dirtyMaxX) dirtyMaxX = px;
            if (py < dirtyMinY) dirtyMinY = py;
            if (py > dirtyMaxY) dirtyMaxY = py;
          }
          prevIndices.length = 0;
        }
        wasUsingStartBufferRef.current = true;
      } else {
        wasUsingStartBufferRef.current = false;
      }

      const size = curState.brushSize;
      const mask = getBrushMask(size, curState.brushShape);
      const maskOffsets = mask.offsets;
      const maskRadius = Math.max(0.5, size / 2);

      const isSmudge = tool === 'smudge';
      const smudgeMode = curState.smudgeMode ?? 'blend';
      const smudgeStrength = curState.smudgeStrength ?? 0.7;
      const reverseShading = isSecondary || modifiers.ctrl;
      const replayIndices = lastReplayIndicesRef.current;

      // Color Replace target & replacement setup
      const crTargetHex = isSecondary ? primaryColor : secondaryColor;
      const crReplaceHex = isSecondary ? secondaryColor : primaryColor;
      const crTargetRgb = hexToRgb(crTargetHex);
      const crReplaceRgb = hexToRgb(crReplaceHex);
      const crReplaceVal = resolvePixelValue(crReplaceHex);
      const crTolerance = Math.max(0, Math.min(255, curState.colorReplaceTolerance ?? 0));

      // Snapshot-based Blur & Sharpen (eliminates in-place feedback explosion and alpha halos)
      if (tool === 'blur' || tool === 'sharpen') {
        const dabCoords: { x: number; y: number }[] = [];
        for (let pi = 0; pi < pointsToDraw.length; pi++) {
          const pt = pointsToDraw[pi];
          const variants = [{ x: pt.x, y: pt.y }];
          if (symmetry.x) variants.push({ x: width - 1 - pt.x, y: pt.y });
          if (symmetry.y) variants.push({ x: pt.x, y: height - 1 - pt.y });
          if (symmetry.x && symmetry.y) variants.push({ x: width - 1 - pt.x, y: height - 1 - pt.y });
          for (let vi = 0; vi < variants.length; vi++) {
            const v = variants[vi];
            for (let oi = 0; oi < maskOffsets.length; oi += 2) {
              const drawX = v.x + maskOffsets[oi];
              const drawY = v.y + maskOffsets[oi + 1];
              if (drawX >= 0 && drawX < width && drawY >= 0 && drawY < height) {
                dabCoords.push({ x: drawX, y: drawY });
              }
            }
          }
        }
        const convChanged = applyConvolutionDab({
          mode: tool,
          pixels: layerPixels,
          width,
          height,
          dabCoords,
          palette,
          colorMode,
          strength: curState.effectStrength ?? 0.5,
          lockAlpha: isAlphaLocked,
          selection,
          onBeforeWrite: (idx, oldVal) => {
            if (isInPlaceStroke && !origBackup.has(idx)) {
              origBackup.set(idx, oldVal);
            }
          },
          onAfterWrite: (px, py, idx) => {
            if (px < dirtyMinX) dirtyMinX = px;
            if (px > dirtyMaxX) dirtyMaxX = px;
            if (py < dirtyMinY) dirtyMinY = py;
            if (py > dirtyMaxY) dirtyMaxY = py;
            if (useStartBuffer) replayIndices.push(idx);
          },
        });
        changed = convChanged || useStartBuffer;
      } else {
        const isDrawColorTool = tool === 'pencil' || tool === 'line' || tool === 'rect' || tool === 'ellipse';
        const useOpacityBlend = colorMode === 'rgba' && (brushOpacity01 < 0.999 || isAlphaLocked);

        for (let pi = 0; pi < pointsToDraw.length; pi++) {
          const pt = pointsToDraw[pi];
          const variants = [{ x: pt.x, y: pt.y }];
          if (symmetry.x) variants.push({ x: width - 1 - pt.x, y: pt.y });
          if (symmetry.y) variants.push({ x: pt.x, y: height - 1 - pt.y });
          if (symmetry.x && symmetry.y) variants.push({ x: width - 1 - pt.x, y: height - 1 - pt.y });

          const prevPt = lastSmudgePointRef.current ?? (pi > 0 ? pointsToDraw[pi - 1] : pt);
          const dx_vec = pt.x - prevPt.x;
          const dy_vec = pt.y - prevPt.y;
          lastSmudgePointRef.current = { x: pt.x, y: pt.y };

          for (let vi = 0; vi < variants.length; vi++) {
            const variant = variants[vi];
            for (let oi = 0; oi < maskOffsets.length; oi += 2) {
              const relX = maskOffsets[oi];
              const relY = maskOffsets[oi + 1];
              const drawX = variant.x + relX;
              const drawY = variant.y + relY;
              if (drawX < 0 || drawX >= width || drawY < 0 || drawY >= height) continue;

              const idx = drawY * width + drawX;
              if (selection && !selection.has(idx)) continue;

              if (drawX < dirtyMinX) dirtyMinX = drawX;
              if (drawX > dirtyMaxX) dirtyMaxX = drawX;
              if (drawY < dirtyMinY) dirtyMinY = drawY;
              if (drawY > dirtyMaxY) dirtyMaxY = drawY;
              if (useStartBuffer) replayIndices.push(idx);

              if (isDrawColorTool) {
                if (inkType === 'shading') {
                  const baseForShade = getPreStrokePixel(idx);
                  setLayerPixel(idx, getShadedValue(baseForShade, !reverseShading));
                } else if (useOpacityBlend) {
                  // Non-stacking single-stroke alpha compositing onto pre-stroke pixel
                  const preVal = getPreStrokePixel(idx);
                  const blended = blendRgbaOver(preVal, activeRgb[0], activeRgb[1], activeRgb[2], brushOpacity01, isAlphaLocked);
                  setLayerPixel(idx, blended);
                } else {
                  setLayerPixel(idx, activeVal);
                }
              } else if (tool === 'eraser') {
                if (colorMode === 'rgba' && brushOpacity01 < 0.999) {
                  const preVal = getPreStrokePixel(idx);
                  setLayerPixel(idx, eraseRgbaByOpacity(preVal, brushOpacity01));
                } else {
                  setLayerPixel(idx, EMPTY_PIXEL);
                }
              } else if (tool === 'color-replace') {
                const preVal = getPreStrokePixel(idx);
                if (preVal === EMPTY_PIXEL) continue;
                const preRgb = pixelToRgb(preVal, palette);
                if (!preRgb) continue;
                if (!colorsWithinToleranceRgb(preRgb[0], preRgb[1], preRgb[2], crTargetRgb[0], crTargetRgb[1], crTargetRgb[2], crTolerance)) {
                  continue;
                }
                if (colorMode === 'rgba') {
                  const blended = blendRgbaOver(preVal, crReplaceRgb[0], crReplaceRgb[1], crReplaceRgb[2], brushOpacity01, true);
                  setLayerPixel(idx, blended);
                } else {
                  setLayerPixel(idx, crReplaceVal);
                }
              } else if (isSmudge) {
                if (smudgeMode === 'push') {
                  if (dx_vec !== 0 || dy_vec !== 0) {
                    const sx = Math.round(drawX - dx_vec);
                    const sy = Math.round(drawY - dy_vec);
                    if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
                      const srcIdx = getIndex(sx, sy, width);
                      const srcVal = layerPixels[srcIdx];
                      if (srcVal !== EMPTY_PIXEL) {
                        setLayerPixel(idx, srcVal);
                        if (size === 1 || Math.abs(relX - dx_vec) > maskRadius || Math.abs(relY - dy_vec) > maskRadius) {
                          setLayerPixel(srcIdx, EMPTY_PIXEL);
                          if (sx < dirtyMinX) dirtyMinX = sx;
                          if (sx > dirtyMaxX) dirtyMaxX = sx;
                          if (sy < dirtyMinY) dirtyMinY = sy;
                          if (sy > dirtyMaxY) dirtyMaxY = sy;
                        }
                      }
                    }
                  }
                } else {
                  const key = `${relX},${relY}`;
                  let carriedVal = smudgeReservoirRef.current.get(key) ?? EMPTY_PIXEL;
                  const canvasVal = layerPixels[idx];

                  if (carriedVal === EMPTY_PIXEL && canvasVal !== EMPTY_PIXEL) {
                    smudgeReservoirRef.current.set(key, canvasVal);
                    carriedVal = canvasVal;
                  }

                  if (carriedVal !== EMPTY_PIXEL) {
                    if (canvasVal === EMPTY_PIXEL) {
                      setLayerPixel(idx, carriedVal);
                    } else {
                      const rgb1 = pixelToRgb(carriedVal, palette);
                      const rgb2 = pixelToRgb(canvasVal, palette);
                      if (rgb1 && rgb2) {
                        const [r1, g1, b1] = rgb1;
                        const [r2, g2, b2] = rgb2;

                        let falloff = 1.0;
                        if (size > 1) {
                          const dist = Math.hypot(relX, relY);
                          const normDist = Math.min(1, dist / maskRadius);
                          falloff = Math.max(0.25, 1.0 - 0.65 * normDist);
                        }
                        const blendFactor = Math.min(1, Math.max(0.08, smudgeStrength * falloff));

                        const mixedR = Math.round(r2 * (1 - blendFactor) + r1 * blendFactor);
                        const mixedG = Math.round(g2 * (1 - blendFactor) + g1 * blendFactor);
                        const mixedB = Math.round(b2 * (1 - blendFactor) + b1 * blendFactor);
                        const canvasA = colorMode === 'rgba' ? ((canvasVal >>> 24) & 0xff) : 255;

                        const mixedVal: PixelValue = colorMode === 'rgba'
                          ? packRGBA(mixedR, mixedG, mixedB, canvasA || 255)
                          : encodeIndexedPixel(findNearestPaletteIndex(mixedR, mixedG, mixedB, palette));
                        setLayerPixel(idx, mixedVal);

                        const pickupRate = Math.min(0.65, (1 - blendFactor * 0.4) * 0.45 * falloff);
                        const carriedR = Math.round(r1 * (1 - pickupRate) + r2 * pickupRate);
                        const carriedG = Math.round(g1 * (1 - pickupRate) + g2 * pickupRate);
                        const carriedB = Math.round(b1 * (1 - pickupRate) + b2 * pickupRate);

                        const nextCarriedVal: PixelValue = colorMode === 'rgba'
                          ? packRGBA(carriedR, carriedG, carriedB, 255)
                          : encodeIndexedPixel(findNearestPaletteIndex(carriedR, carriedG, carriedB, palette));
                        smudgeReservoirRef.current.set(key, nextCarriedVal);
                      }
                    }
                  }
                }
              }
            }
          }
        }
        changed = true;
      }
    }

    if (changed) {
      strokeDirtyRef.current = true;
      activeStrokePixelsRef.current = layerPixels;
      const dirtyRect = dirtyMaxX >= dirtyMinX && dirtyMaxY >= dirtyMinY
        ? { minX: dirtyMinX, minY: dirtyMinY, maxX: dirtyMaxX, maxY: dirtyMaxY }
        : null;

      if (fullRedraw) {
        strokeBoundsRef.current = { minX: 0, minY: 0, maxX: width - 1, maxY: height - 1 };
      } else if (dirtyRect) {
        const prevBounds = strokeBoundsRef.current;
        if (!prevBounds) {
          strokeBoundsRef.current = { ...dirtyRect };
        } else {
          if (dirtyRect.minX < prevBounds.minX) prevBounds.minX = dirtyRect.minX;
          if (dirtyRect.minY < prevBounds.minY) prevBounds.minY = dirtyRect.minY;
          if (dirtyRect.maxX > prevBounds.maxX) prevBounds.maxX = dirtyRect.maxX;
          if (dirtyRect.maxY > prevBounds.maxY) prevBounds.maxY = dirtyRect.maxY;
        }
      }

      publishLiveStroke({
        projectId: id,
        frameIndex: activeFrameIndex,
        layerId: activeLayerId,
        pixels: layerPixels,
        dirtyRect,
        fullRedraw,
      });
    }
  }, []);

  const handleDrawCancel = useCallback(() => {
    const meta = strokeMetaRef.current;
    const activePixels = activeStrokePixelsRef.current;
    const wasInPlace = isInPlaceStrokeRef.current;

    if (wasInPlace && activePixels && origPixelBackupRef.current.size > 0) {
      origPixelBackupRef.current.forEach((origVal, idx) => {
        activePixels[idx] = origVal;
      });
      if (meta) {
        publishLiveStroke({
          projectId: meta.projectId,
          frameIndex: meta.frameIndex,
          layerId: meta.layerId,
          pixels: activePixels,
          dirtyRect: null,
          fullRedraw: true,
        });
      }
    }

    smudgeReservoirRef.current.clear();
    lastSmudgePointRef.current = null;
    strokeStartDataRef.current = null;
    activeStrokePixelsRef.current = null;
    isInPlaceStrokeRef.current = false;
    origPixelBackupRef.current.clear();
    strokeMetaRef.current = null;
    strokeDirtyRef.current = false;
    strokeBoundsRef.current = null;
    lastReplayIndicesRef.current.length = 0;
    wasUsingStartBufferRef.current = false;
    pendingFilledShapeRef.current = null;
    strokePathRef.current = [];
    originRef.current = null;
    lastShapeCursorRef.current = null;
    lastBrushPointRef.current = null;
    strokeSecondaryRef.current = false;
    isPickingSessionRef.current = false;
    pendingPickRef.current = null;
    strokeBlockedRef.current = false;

    clearLiveStroke();
    clearLiveShapePreview();
    clearLiveEyedropper();
  }, []);

  const handleDrawEnd = useCallback(() => {
    // Commit Eyedropper / Alt-Eyedropper pick cleanly on release
    if (isPickingSessionRef.current) {
      const picked = pendingPickRef.current;
      isPickingSessionRef.current = false;
      pendingPickRef.current = null;
      strokeSecondaryRef.current = false;
      clearLiveEyedropper();
      if (picked) {
        const cur = stateRef.current;
        if (picked.target === 'secondary') {
          if (cur.secondaryColor !== picked.hex) {
            const nextState = { ...cur, secondaryColor: picked.hex };
            stateRef.current = nextState;
            updateStateRef.current(nextState);
          }
        } else {
          if (cur.primaryColor !== picked.hex) {
            const nextState = { ...cur, primaryColor: picked.hex };
            stateRef.current = nextState;
            updateStateRef.current(nextState);
          }
        }
      }
      return;
    }

    const meta = strokeMetaRef.current;
    const basePixels = strokeStartDataRef.current;
    const finalPixels = activeStrokePixelsRef.current;
    const wasInPlace = isInPlaceStrokeRef.current;
    let origBackupEntries: [number, number][] | null = null;
    if (wasInPlace) {
      origBackupEntries = [];
      origPixelBackupRef.current.forEach((origVal, idx) => {
        origBackupEntries!.push([idx, origVal]);
      });
    }
    const bounds = strokeBoundsRef.current;
    const isDirty = strokeDirtyRef.current;
    const pendingShape = pendingFilledShapeRef.current;
    const lastBrushPt = lastBrushPointRef.current;

    // Reset refs immediately so duplicate pointerUp calls are strictly idempotent
    smudgeReservoirRef.current.clear();
    lastSmudgePointRef.current = null;
    strokeStartDataRef.current = null;
    activeStrokePixelsRef.current = null;
    isInPlaceStrokeRef.current = false;
    origPixelBackupRef.current.clear();
    strokeMetaRef.current = null;
    strokeDirtyRef.current = false;
    strokeBoundsRef.current = null;
    lastReplayIndicesRef.current.length = 0;
    wasUsingStartBufferRef.current = false;
    pendingFilledShapeRef.current = null;
    const hadStroke = strokePathRef.current.length > 0 || originRef.current !== null || pendingShape !== null;
    strokePathRef.current = [];
    originRef.current = null;
    lastShapeCursorRef.current = null;
    lastBrushPointRef.current = null;
    strokeSecondaryRef.current = false;

    const wasBlocked = strokeBlockedRef.current;
    strokeBlockedRef.current = false;
    clearLiveStroke();
    clearLiveShapePreview();
    clearLiveEyedropper();
    if (wasBlocked) return;

    // Record last stroke endpoint for Shift+Click straight-line chaining
    if (lastBrushPt && BRUSH_CHAIN_TOOLS.has(stateRef.current.tool) && meta) {
      const anchor = {
        projectId: meta.projectId,
        layerId: meta.layerId,
        frameIndex: meta.frameIndex,
        tool: stateRef.current.tool,
        x: lastBrushPt.x,
        y: lastBrushPt.y,
      };
      lastStrokeEndRef.current = anchor;
      setLastStrokeAnchor(anchor);
    }

    // Span-based rasterization for Filled Rect / Filled Ellipse
    if (pendingShape) {
      const curState = stateRef.current;
      const { width, height, selection, symmetry, frames, colorMode } = curState;
      const targetFrameIdx = meta && meta.projectId === curState.id ? meta.frameIndex : curState.activeFrameIndex;
      const targetLayerId = meta && meta.projectId === curState.id ? meta.layerId : curState.activeLayerId;
      const frame = frames[targetFrameIdx];
      if (!frame) return;

      const resolvedBase = basePixels ?? resolveHydratedPixelGrid(frame.layerData[targetLayerId]);
      const rawLeft = Math.min(pendingShape.x0, pendingShape.x1);
      const rawRight = Math.max(pendingShape.x0, pendingShape.x1);
      const rawTop = Math.min(pendingShape.y0, pendingShape.y1);
      const rawBottom = Math.max(pendingShape.y0, pendingShape.y1);

      let estMinX = Math.max(0, rawLeft);
      let estMaxX = Math.min(width - 1, rawRight);
      let estMinY = Math.max(0, rawTop);
      let estMaxY = Math.min(height - 1, rawBottom);
      if (symmetry.x) {
        estMinX = Math.min(estMinX, Math.max(0, width - 1 - rawRight));
        estMaxX = Math.max(estMaxX, Math.min(width - 1, width - 1 - rawLeft));
      }
      if (symmetry.y) {
        estMinY = Math.min(estMinY, Math.max(0, height - 1 - rawBottom));
        estMaxY = Math.max(estMaxY, Math.min(height - 1, height - 1 - rawTop));
      }
      if (estMaxX < estMinX || estMaxY < estMinY) return;

      const { grid: workingGrid, isInPlace } = prepareCoWGrid(resolvedBase, width * height);
      const estW = estMaxX - estMinX + 1;
      const estH = estMaxY - estMinY + 1;
      const beforeRect = isInPlace && resolvedBase
        ? extractRectPatch(resolvedBase, width, estMinX, estMinY, estW, estH)
        : null;
      const activeVal = resolvePixelValue(pendingShape.colorHex);
      const activeRgb = hexToRgb(pendingShape.colorHex);
      const useShading = pendingShape.isShading;
      const moveForward = !pendingShape.reverseShading;
      const opacity01 = colorMode === 'rgba' ? pendingShape.opacity01 : 1;

      let dirtyMinX = width;
      let dirtyMinY = height;
      let dirtyMaxX = -1;
      let dirtyMaxY = -1;

      const targetLayer = curState.layers.find((l) => l.id === targetLayerId);
      const isAlphaLocked = Boolean(targetLayer?.lockAlpha);
      const useOpacityBlend = colorMode === 'rgba' && (opacity01 < 0.999 || isAlphaLocked);

      const fillSingleSpan = (sy: number, sx0: number, sx1: number) => {
        if (sy < 0 || sy >= height) return;
        const left = sx0 < 0 ? 0 : sx0;
        const right = sx1 >= width ? width - 1 : sx1;
        if (right < left) return;

        if (left < dirtyMinX) dirtyMinX = left;
        if (right > dirtyMaxX) dirtyMaxX = right;
        if (sy < dirtyMinY) dirtyMinY = sy;
        if (sy > dirtyMaxY) dirtyMaxY = sy;

        const rowOff = sy * width;
        if (!selection && !useShading && !isAlphaLocked && !useOpacityBlend) {
          workingGrid.fill(activeVal, rowOff + left, rowOff + right + 1);
          return;
        }
        for (let cx = left; cx <= right; cx++) {
          const idx = rowOff + cx;
          if (selection && !selection.has(idx)) continue;
          if (isAlphaLocked && workingGrid[idx] === EMPTY_PIXEL) continue;
          if (useShading) {
            workingGrid[idx] = getShadedValue(workingGrid[idx], moveForward);
          } else if (useOpacityBlend) {
            const origVal = beforeRect
              ? beforeRect[(sy - estMinY) * estW + (cx - estMinX)]
              : (resolvedBase ? resolvedBase[idx] : EMPTY_PIXEL);
            workingGrid[idx] = blendRgbaOver(origVal, activeRgb[0], activeRgb[1], activeRgb[2], opacity01, isAlphaLocked);
          } else {
            workingGrid[idx] = activeVal;
          }
        }
      };

      const fillSpanWithSymmetry = (sy: number, sx0: number, sx1: number) => {
        fillSingleSpan(sy, sx0, sx1);
        if (symmetry.x) {
          fillSingleSpan(sy, width - 1 - sx1, width - 1 - sx0);
        }
        if (symmetry.y) {
          fillSingleSpan(height - 1 - sy, sx0, sx1);
        }
        if (symmetry.x && symmetry.y) {
          fillSingleSpan(height - 1 - sy, width - 1 - sx1, width - 1 - sx0);
        }
      };

      if (pendingShape.tool === 'filled-rect') {
        for (let sy = rawTop; sy <= rawBottom; sy++) {
          fillSpanWithSymmetry(sy, rawLeft, rawRight);
        }
      } else {
        forEachFilledEllipseSpan(
          pendingShape.x0,
          pendingShape.y0,
          pendingShape.x1,
          pendingShape.y1,
          fillSpanWithSymmetry
        );
      }

      if (dirtyMaxX < dirtyMinX || dirtyMaxY < dirtyMinY) return;
      const shapeBounds = { minX: dirtyMinX, minY: dirtyMinY, maxX: dirtyMaxX, maxY: dirtyMaxY };
      let layerPatch: PixelLayerPatch | null;
      if (beforeRect) {
        const afterRect = extractRectPatch(workingGrid, width, estMinX, estMinY, estW, estH);
        layerPatch = buildLayerPatchFromRect(
          targetLayerId,
          estMinX,
          estMinY,
          estW,
          estH,
          beforeRect,
          afterRect,
          workingGrid,
          resolvedBase
        );
      } else {
        layerPatch = buildLayerPatch(targetLayerId, resolvedBase, workingGrid, width, height, shapeBounds);
      }
      if (!layerPatch) return;
      markPixelGridDelta(workingGrid, resolvedBase, {
        x: layerPatch.x,
        y: layerPatch.y,
        w: layerPatch.w,
        h: layerPatch.h,
      });

      const prefix = useShading ? 'Shading ' : '';
      const actionName =
        pendingShape.tool === 'filled-rect'
          ? `${prefix}Filled Rectangle`
          : `${prefix}Filled Ellipse`;

      const newFrames = curState.frames.map((f, i) =>
        i !== targetFrameIdx ? f : { ...f, layerData: { ...f.layerData, [targetLayerId]: workingGrid } }
      );
      const nextState = { ...curState, frames: newFrames };
      stateRef.current = nextState;
      updateStateRef.current(nextState, {
        action: actionName,
        tool: pendingShape.tool,
        patch: { frameIndex: targetFrameIdx, layers: [layerPatch] },
      });
      return;
    }

    if (hadStroke && isDirty && finalPixels) {
      const curState = stateRef.current;
      const targetFrameIdx = meta && meta.projectId === curState.id ? meta.frameIndex : curState.activeFrameIndex;
      const targetLayerId = meta && meta.projectId === curState.id ? meta.layerId : curState.activeLayerId;

      let layerPatch: PixelLayerPatch | null = null;
      if (wasInPlace && origBackupEntries) {
        const w = curState.width;
        const h = curState.height;
        let minX = w;
        let minY = h;
        let maxX = -1;
        let maxY = -1;
        for (let i = 0; i < origBackupEntries.length; i++) {
          const [idx, origVal] = origBackupEntries[i];
          if (finalPixels[idx] !== origVal) {
            const px = idx % w;
            const py = (idx / w) | 0;
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
          }
        }
        if (maxX >= minX && maxY >= minY) {
          const pw = maxX - minX + 1;
          const ph = maxY - minY + 1;
          const after = extractRectPatch(finalPixels, w, minX, minY, pw, ph);
          const before = new Uint32Array(after);
          for (let i = 0; i < origBackupEntries.length; i++) {
            const [idx, origVal] = origBackupEntries[i];
            const px = idx % w;
            const py = (idx / w) | 0;
            if (px >= minX && px <= maxX && py >= minY && py <= maxY) {
              before[(py - minY) * pw + (px - minX)] = origVal;
            }
          }
          markPixelGridContentFromPatch(finalPixels, basePixels, after);
          layerPatch = { layerId: targetLayerId, x: minX, y: minY, w: pw, h: ph, before, after };
        }
      } else {
        layerPatch = buildLayerPatch(targetLayerId, basePixels, finalPixels, curState.width, curState.height, bounds);
      }

      if (!layerPatch) {
        return;
      }
      markPixelGridDelta(finalPixels, basePixels, {
        x: layerPatch.x,
        y: layerPatch.y,
        w: layerPatch.w,
        h: layerPatch.h,
      });

      let actionName = 'Draw';
      const isShading = curState.inkType === 'shading';
      const prefix = isShading ? 'Shading ' : '';

      if (curState.tool === 'pencil') actionName = `${prefix}Pencil Stroke`;
      else if (curState.tool === 'eraser') actionName = 'Eraser';
      else if (curState.tool === 'smudge') actionName = curState.smudgeMode === 'push' ? 'Push Pixels' : 'Smudge';
      else if (curState.tool === 'line') actionName = `${prefix}Line`;
      else if (curState.tool === 'rect') actionName = `${prefix}Rectangle`;
      else if (curState.tool === 'filled-rect') actionName = `${prefix}Filled Rectangle`;
      else if (curState.tool === 'ellipse') actionName = `${prefix}Ellipse`;
      else if (curState.tool === 'filled-ellipse') actionName = `${prefix}Filled Ellipse`;
      else if (curState.tool === 'blur') actionName = 'Blur Brush';
      else if (curState.tool === 'sharpen') actionName = 'Sharpen Brush';
      else if (curState.tool === 'color-replace') actionName = 'Color Replace';

      const newFrames = curState.frames.map((f, i) =>
        i !== targetFrameIdx ? f : { ...f, layerData: { ...f.layerData, [targetLayerId]: finalPixels } }
      );
      const nextState = { ...curState, frames: newFrames };
      stateRef.current = nextState;
      updateStateRef.current(nextState, {
        action: actionName,
        tool: curState.tool,
        patch: layerPatch ? { frameIndex: targetFrameIdx, layers: [layerPatch] } : undefined,
      });
    }
  }, []);

  const resolveEditableLayerIds = useCallback((curState: ProjectState): string[] => {
    const candidates = curState.selectedLayerIds.length > 0
      ? curState.selectedLayerIds
      : [curState.activeLayerId];
    const layerMap = new Map(curState.layers.map((l) => [l.id, l]));
    const parentMap = getLayerParentMap(curState.layers);
    const editable = candidates.filter((id) => {
      const layer = layerMap.get(id);
      return layer && layer.type !== 'group' && !isLayerMovementLocked(layer, curState.layers, parentMap);
    });
    if (editable.length === 0) {
      const hasFullLock = candidates.some((id) => {
        const layer = layerMap.get(id);
        return layer ? isLayerEffectivelyLocked(layer, curState.layers, parentMap) : false;
      });
      const hasMoveLock = candidates.some((id) => {
        const layer = layerMap.get(id);
        return layer ? isLayerMovementLocked(layer, curState.layers, parentMap) : false;
      });
      toast.info(
        hasFullLock
          ? 'Selected layer is locked'
          : hasMoveLock
            ? 'Selected layer movement is locked'
            : 'Select an unlocked pixel layer to transform'
      );
    }
    return editable;
  }, []);

  const handleMovePixels = useCallback((
    selection: SelectionMask | null,
    offset: Position,
    options?: { duplicate?: boolean }
  ) => {
    if (offset.x === 0 && offset.y === 0) return;
    const curState = stateRef.current;
    const { activeFrameIndex, frames, width, height } = curState;
    const editableLayerIds = resolveEditableLayerIds(curState);
    if (editableLayerIds.length === 0) return;

    const currentFrame = frames[activeFrameIndex];
    if (!currentFrame) return;

    const hasExplicitSelection = Boolean(selection && selection.size > 0);
    let effectiveSelection: SelectionMask;
    let oldBox: { x: number; y: number; w: number; h: number } | null;

    if (hasExplicitSelection && selection) {
      effectiveSelection = selection;
      oldBox = getSelectionBoundingBox(selection, width);
    } else {
      oldBox = getLayersContentBounds(currentFrame.layerData, editableLayerIds, width, height);
      if (!oldBox || oldBox.w <= 0 || oldBox.h <= 0) return;
      effectiveSelection = SelectionMask.fromRect(oldBox.x, oldBox.y, oldBox.w, oldBox.h, width, height);
    }

    if (!oldBox || oldBox.w <= 0 || oldBox.h <= 0) return;
    const duplicate = Boolean(options?.duplicate);

    const bounds = {
      minX: Math.max(0, Math.min(oldBox.x, oldBox.x + offset.x)),
      minY: Math.max(0, Math.min(oldBox.y, oldBox.y + offset.y)),
      maxX: Math.min(width - 1, Math.max(oldBox.x + oldBox.w - 1, oldBox.x + oldBox.w - 1 + offset.x)),
      maxY: Math.min(height - 1, Math.max(oldBox.y + oldBox.h - 1, oldBox.y + oldBox.h - 1 + offset.y)),
    };
    const bw = bounds.maxX - bounds.minX + 1;
    const bh = bounds.maxY - bounds.minY + 1;
    const layerPatches: PixelLayerPatch[] = [];

    const newFrames = frames.map((f, i) => {
      if (i !== activeFrameIndex) return f;
      const newLayerData = { ...f.layerData };
      editableLayerIds.forEach((layerId) => {
        const basePixels = resolveHydratedPixelGrid(f.layerData[layerId]);
        if (!basePixels) return;
        const { grid: updatedPixels, isInPlace } = prepareCoWGrid(basePixels, width * height);
        const beforeRect = isInPlace && bw > 0 && bh > 0
          ? extractRectPatch(basePixels, width, bounds.minX, bounds.minY, bw, bh)
          : null;

        if (!duplicate) {
          effectiveSelection.forEach((idx) => { updatedPixels[idx] = EMPTY_PIXEL; });
        }
        effectiveSelection.forEachCoord((x, y, idx) => {
          const nx = x + offset.x;
          const ny = y + offset.y;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
            const val = beforeRect
              ? beforeRect[(y - bounds.minY) * bw + (x - bounds.minX)]
              : basePixels[idx];
            if (val !== EMPTY_PIXEL) {
              updatedPixels[ny * width + nx] = val;
            }
          }
        });
        newLayerData[layerId] = updatedPixels;
        let patch: PixelLayerPatch | null;
        if (beforeRect) {
          const afterRect = extractRectPatch(updatedPixels, width, bounds.minX, bounds.minY, bw, bh);
          patch = buildLayerPatchFromRect(
            layerId,
            bounds.minX,
            bounds.minY,
            bw,
            bh,
            beforeRect,
            afterRect,
            updatedPixels,
            basePixels
          );
        } else {
          patch = buildLayerPatch(layerId, basePixels, updatedPixels, width, height, bounds);
        }
        if (patch) {
          markPixelGridDelta(updatedPixels, basePixels, { x: patch.x, y: patch.y, w: patch.w, h: patch.h });
          layerPatches.push(patch);
        }
      });
      return { ...f, layerData: newLayerData };
    });

    const finalSelection = hasExplicitSelection && selection
      ? (() => {
          const translated = selection.translate(offset.x, offset.y);
          return translated.size > 0 ? translated : null;
        })()
      : null;

    const actionVerb = duplicate ? 'Duplicate & Move' : 'Move Pixels';
    const layerSuffix = editableLayerIds.length > 1 ? ` (${editableLayerIds.length} Layers)` : '';

    updateStateRef.current(
      { ...curState, frames: newFrames, selection: finalSelection },
      {
        action: `${actionVerb}${layerSuffix}`,
        tool: 'move',
        patch: layerPatches.length > 0 ? {
          frameIndex: activeFrameIndex,
          layers: layerPatches,
          selectionBefore: curState.selection,
          selectionAfter: finalSelection,
        } : undefined,
      }
    );
  }, [resolveEditableLayerIds]);

  const handleRotatePixels = useCallback((
    selection: SelectionMask | null,
    angle: number,
    pivot: Position
  ) => {
    if (Math.abs(angle) < 1e-6) return;
    const curState = stateRef.current;
    const { activeFrameIndex, frames, width, height, rotationAlgorithm } = curState;
    const editableLayerIds = resolveEditableLayerIds(curState);
    if (editableLayerIds.length === 0) return;

    const currentFrame = frames[activeFrameIndex];
    if (!currentFrame) return;

    const hasExplicitSelection = Boolean(selection && selection.size > 0);
    let effectiveSelection: SelectionMask;
    if (hasExplicitSelection && selection) {
      effectiveSelection = selection;
    } else {
      const contentBox = getLayersContentBounds(currentFrame.layerData, editableLayerIds, width, height);
      if (!contentBox) return;
      effectiveSelection = SelectionMask.fromRect(contentBox.x, contentBox.y, contentBox.w, contentBox.h, width, height);
    }

    const rotBounds = getRotatedSelectionBounds(effectiveSelection, angle, pivot, width, height);
    if (!rotBounds) return;
    const { box: srcBox } = rotBounds;
    const bounds = {
      minX: Math.max(0, Math.min(srcBox.x, rotBounds.minX)),
      minY: Math.max(0, Math.min(srcBox.y, rotBounds.minY)),
      maxX: Math.min(width - 1, Math.max(srcBox.x + srcBox.w - 1, rotBounds.maxX)),
      maxY: Math.min(height - 1, Math.max(srcBox.y + srcBox.h - 1, rotBounds.maxY)),
    };
    const bw = bounds.maxX - bounds.minX + 1;
    const bh = bounds.maxY - bounds.minY + 1;

    const finalSelection = hasExplicitSelection && selection
      ? (() => {
          const rotated = rotateSelectionMask(selection, angle, pivot, width, height);
          return rotated.size > 0 ? rotated : null;
        })()
      : null;
    const layerPatches: PixelLayerPatch[] = [];

    const newFrames = frames.map((f, i) => {
      if (i !== activeFrameIndex) return f;
      const newLayerData = { ...f.layerData };
      editableLayerIds.forEach((layerId) => {
        const basePixels = resolveHydratedPixelGrid(f.layerData[layerId]);
        if (!basePixels) return;
        const { grid: updatedPixels, isInPlace } = prepareCoWGrid(basePixels, width * height);
        const beforeRect = isInPlace && bw > 0 && bh > 0
          ? extractRectPatch(basePixels, width, bounds.minX, bounds.minY, bw, bh)
          : null;
        const srcSnapshot = beforeRect
          ? { x: bounds.minX, y: bounds.minY, w: bw, h: bh, data: beforeRect }
          : null;

        effectiveSelection.forEach((idx) => { updatedPixels[idx] = EMPTY_PIXEL; });
        applyRotateSelectionInto(
          effectiveSelection,
          updatedPixels,
          angle,
          pivot,
          width,
          height,
          rotationAlgorithm,
          srcSnapshot,
          beforeRect ? null : basePixels
        );

        newLayerData[layerId] = updatedPixels;
        let patch: PixelLayerPatch | null;
        if (beforeRect) {
          const afterRect = extractRectPatch(updatedPixels, width, bounds.minX, bounds.minY, bw, bh);
          patch = buildLayerPatchFromRect(
            layerId,
            bounds.minX,
            bounds.minY,
            bw,
            bh,
            beforeRect,
            afterRect,
            updatedPixels,
            basePixels
          );
        } else {
          patch = buildLayerPatch(layerId, basePixels, updatedPixels, width, height, bounds);
        }
        if (patch) {
          markPixelGridDelta(updatedPixels, basePixels, { x: patch.x, y: patch.y, w: patch.w, h: patch.h });
          layerPatches.push(patch);
        }
      });
      return { ...f, layerData: newLayerData };
    });

    const deg = Math.round((angle * 180) / Math.PI);
    const layerSuffix = editableLayerIds.length > 1 ? ` (${editableLayerIds.length} Layers)` : '';
    updateStateRef.current(
      { ...curState, frames: newFrames, selection: finalSelection },
      {
        action: `Rotate ${deg}°${layerSuffix}`,
        tool: 'move',
        patch: layerPatches.length > 0 ? {
          frameIndex: activeFrameIndex,
          layers: layerPatches,
          selectionBefore: curState.selection,
          selectionAfter: finalSelection,
        } : undefined,
      }
    );
  }, [resolveEditableLayerIds]);

  const handleScalePixels = useCallback((
    selection: SelectionMask | null,
    srcBox: { x: number; y: number; w: number; h: number },
    destBox: { x: number; y: number; w: number; h: number; flipX?: boolean; flipY?: boolean }
  ) => {
    if (
      srcBox.x === destBox.x &&
      srcBox.y === destBox.y &&
      srcBox.w === destBox.w &&
      srcBox.h === destBox.h &&
      !destBox.flipX &&
      !destBox.flipY
    ) {
      return;
    }
    const curState = stateRef.current;
    const { activeFrameIndex, frames, width, height } = curState;
    const editableLayerIds = resolveEditableLayerIds(curState);
    if (editableLayerIds.length === 0) return;

    const hasExplicitSelection = Boolean(selection && selection.size > 0);
    const effectiveSelection = hasExplicitSelection && selection
      ? selection
      : SelectionMask.fromRect(srcBox.x, srcBox.y, srcBox.w, srcBox.h, width, height);

    const finalSelection = hasExplicitSelection && selection
      ? (() => {
          const scaled = scaleSelectionMask(selection, srcBox, destBox, width, height);
          return scaled.size > 0 ? scaled : null;
        })()
      : null;

    const bounds = {
      minX: Math.max(0, Math.floor(Math.min(srcBox.x, destBox.x))),
      minY: Math.max(0, Math.floor(Math.min(srcBox.y, destBox.y))),
      maxX: Math.min(width - 1, Math.ceil(Math.max(srcBox.x + srcBox.w, destBox.x + destBox.w)) - 1),
      maxY: Math.min(height - 1, Math.ceil(Math.max(srcBox.y + srcBox.h, destBox.y + destBox.h)) - 1),
    };
    const bw = Math.max(0, bounds.maxX - bounds.minX + 1);
    const bh = Math.max(0, bounds.maxY - bounds.minY + 1);
    const layerPatches: PixelLayerPatch[] = [];

    const newFrames = frames.map((f, i) => {
      if (i !== activeFrameIndex) return f;
      const newLayerData = { ...f.layerData };
      editableLayerIds.forEach((layerId) => {
        const basePixels = resolveHydratedPixelGrid(f.layerData[layerId]);
        if (!basePixels) return;
        const { grid: updatedPixels, isInPlace } = prepareCoWGrid(basePixels, width * height);
        const beforeRect = isInPlace && bw > 0 && bh > 0
          ? extractRectPatch(basePixels, width, bounds.minX, bounds.minY, bw, bh)
          : null;
        const srcSnapshot = beforeRect
          ? { x: bounds.minX, y: bounds.minY, w: bw, h: bh, data: beforeRect }
          : null;

        effectiveSelection.forEach((idx) => { updatedPixels[idx] = EMPTY_PIXEL; });
        applyScaleSelectionInto(
          effectiveSelection,
          updatedPixels,
          srcBox,
          destBox,
          width,
          height,
          srcSnapshot,
          beforeRect ? null : basePixels
        );

        newLayerData[layerId] = updatedPixels;
        let patch: PixelLayerPatch | null;
        if (beforeRect) {
          const afterRect = extractRectPatch(updatedPixels, width, bounds.minX, bounds.minY, bw, bh);
          patch = buildLayerPatchFromRect(
            layerId,
            bounds.minX,
            bounds.minY,
            bw,
            bh,
            beforeRect,
            afterRect,
            updatedPixels,
            basePixels
          );
        } else {
          patch = buildLayerPatch(layerId, basePixels, updatedPixels, width, height, bounds);
        }
        if (patch) {
          markPixelGridDelta(updatedPixels, basePixels, { x: patch.x, y: patch.y, w: patch.w, h: patch.h });
          layerPatches.push(patch);
        }
      });
      return { ...f, layerData: newLayerData };
    });

    const layerSuffix = editableLayerIds.length > 1 ? ` (${editableLayerIds.length} Layers)` : '';
    updateStateRef.current(
      { ...curState, frames: newFrames, selection: finalSelection },
      {
        action: `Scale ${destBox.w}×${destBox.h}${layerSuffix}`,
        tool: 'move',
        patch: layerPatches.length > 0 ? {
          frameIndex: activeFrameIndex,
          layers: layerPatches,
          selectionBefore: curState.selection,
          selectionAfter: finalSelection,
        } : undefined,
      }
    );
  }, [resolveEditableLayerIds]);

  const handleRotate90 = useCallback((direction: 'cw' | 'ccw') => {
    const curState = stateRef.current;
    const { activeFrameIndex, frames, width, height, selection } = curState;
    const editableLayerIds = resolveEditableLayerIds(curState);
    if (editableLayerIds.length === 0) return;

    const currentFrame = frames[activeFrameIndex];
    if (!currentFrame) return;

    const hasExplicitSelection = Boolean(selection && selection.size > 0);
    const srcBox = hasExplicitSelection && selection
      ? getSelectionBoundingBox(selection, width)
      : getLayersContentBounds(currentFrame.layerData, editableLayerIds, width, height);
    if (!srcBox || srcBox.w <= 0 || srcBox.h <= 0) return;

    const effectiveSelection = hasExplicitSelection && selection
      ? selection
      : SelectionMask.fromRect(srcBox.x, srcBox.y, srcBox.w, srcBox.h, width, height);

    const newW = srcBox.h;
    const newH = srcBox.w;
    const destX0 = Math.round(srcBox.x + (srcBox.w - newW) / 2);
    const destY0 = Math.round(srcBox.y + (srcBox.h - newH) / 2);

    const bounds = {
      minX: Math.max(0, Math.min(srcBox.x, destX0)),
      minY: Math.max(0, Math.min(srcBox.y, destY0)),
      maxX: Math.min(width - 1, Math.max(srcBox.x + srcBox.w - 1, destX0 + newW - 1)),
      maxY: Math.min(height - 1, Math.max(srcBox.y + srcBox.h - 1, destY0 + newH - 1)),
    };
    const bw = Math.max(0, bounds.maxX - bounds.minX + 1);
    const bh = Math.max(0, bounds.maxY - bounds.minY + 1);
    const layerPatches: PixelLayerPatch[] = [];

    const newFrames = frames.map((f, i) => {
      if (i !== activeFrameIndex) return f;
      const newLayerData = { ...f.layerData };
      editableLayerIds.forEach((layerId) => {
        const basePixels = resolveHydratedPixelGrid(f.layerData[layerId]);
        if (!basePixels) return;
        const { grid: updatedPixels, isInPlace } = prepareCoWGrid(basePixels, width * height);
        const beforeRect = isInPlace && bw > 0 && bh > 0
          ? extractRectPatch(basePixels, width, bounds.minX, bounds.minY, bw, bh)
          : null;

        effectiveSelection.forEach((idx) => { updatedPixels[idx] = EMPTY_PIXEL; });
        effectiveSelection.forEachCoord((x, y, idx) => {
          const lx = x - srcBox.x;
          const ly = y - srcBox.y;
          const dx = direction === 'cw' ? (srcBox.h - 1 - ly) : ly;
          const dy = direction === 'cw' ? lx : (srcBox.w - 1 - lx);
          const nx = destX0 + dx;
          const ny = destY0 + dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
            const val = beforeRect
              ? beforeRect[(y - bounds.minY) * bw + (x - bounds.minX)]
              : basePixels[idx];
            if (val !== EMPTY_PIXEL) {
              updatedPixels[ny * width + nx] = val;
            }
          }
        });

        newLayerData[layerId] = updatedPixels;
        let patch: PixelLayerPatch | null;
        if (beforeRect) {
          const afterRect = extractRectPatch(updatedPixels, width, bounds.minX, bounds.minY, bw, bh);
          patch = buildLayerPatchFromRect(
            layerId,
            bounds.minX,
            bounds.minY,
            bw,
            bh,
            beforeRect,
            afterRect,
            updatedPixels,
            basePixels
          );
        } else {
          patch = buildLayerPatch(layerId, basePixels, updatedPixels, width, height, bounds);
        }
        if (patch) {
          markPixelGridDelta(updatedPixels, basePixels, { x: patch.x, y: patch.y, w: patch.w, h: patch.h });
          layerPatches.push(patch);
        }
      });
      return { ...f, layerData: newLayerData };
    });

    let finalSelection: SelectionMask | null = null;
    if (hasExplicitSelection && selection) {
      if (selection.isRect) {
        const nextRect = SelectionMask.fromRect(destX0, destY0, newW, newH, width, height);
        finalSelection = nextRect.size > 0 ? nextRect : null;
      } else {
        const rotatedMask = SelectionMask.empty(width, height);
        selection.forEachCoord((x, y) => {
          const lx = x - srcBox.x;
          const ly = y - srcBox.y;
          const dx = direction === 'cw' ? (srcBox.h - 1 - ly) : ly;
          const dy = direction === 'cw' ? lx : (srcBox.w - 1 - lx);
          const nx = destX0 + dx;
          const ny = destY0 + dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
            rotatedMask.addCoord(nx, ny);
          }
        });
        finalSelection = rotatedMask.size > 0 ? rotatedMask : null;
      }
    }

    updateStateRef.current(
      { ...curState, frames: newFrames, selection: finalSelection },
      {
        action: `Rotate 90° ${direction === 'cw' ? 'CW' : 'CCW'}`,
        tool: 'move',
        patch: layerPatches.length > 0 ? {
          frameIndex: activeFrameIndex,
          layers: layerPatches,
          selectionBefore: curState.selection,
          selectionAfter: finalSelection,
        } : undefined,
      }
    );
  }, [resolveEditableLayerIds]);

  return {
    handleDrawStart,
    handleDraw,
    handleDrawEnd,
    handleDrawCancel,
    handleMovePixels,
    handleRotatePixels,
    handleScalePixels,
    handleRotate90,
  };
}
