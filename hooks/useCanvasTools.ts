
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
  applyConvolution,
  hexToRgb,
  findNearestPaletteIndex,
  applyScaleSelectionInto,
  scaleSelectionMask,
  getLayerParentMap,
  isLayerVisible,
  isLayerEffectivelyLocked,
  isLayerMovementLocked,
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
import {
  resolveHydratedPixelGrid,
  samplePendingBitmapPixel,
} from '../utils/layerBitmapCache';
import {
  publishLiveStroke,
  clearLiveStroke,
  publishLiveShapePreview,
  clearLiveShapePreview,
} from './useLiveStrokeStore';
import { toast } from '../components/ui/toast';

const BLUR_KERNEL = [
  [1/9, 1/9, 1/9],
  [1/9, 1/9, 1/9],
  [1/9, 1/9, 1/9]
];

const SHARPEN_KERNEL = [
  [0, -1, 0],
  [-1, 5, -1],
  [0, -1, 0]
];

const DITHER_OFFSETS: readonly [number, number, number][] = [
  [1, 0, 7 / 16],
  [-1, 1, 3 / 16],
  [0, 1, 5 / 16],
  [1, 1, 1 / 16],
];

function distributeDitherError(
  localX: number,
  localY: number,
  errW: number,
  errH: number,
  errR: number,
  errG: number,
  errB: number,
  errorBufferR: Float32Array,
  errorBufferG: Float32Array,
  errorBufferB: Float32Array
) {
  for (let i = 0; i < DITHER_OFFSETS.length; i++) {
    const [dx, dy, factor] = DITHER_OFFSETS[i];
    const nx = localX + dx;
    const ny = localY + dy;
    if (nx >= 0 && nx < errW && ny >= 0 && ny < errH) {
      const ni = ny * errW + nx;
      errorBufferR[ni] += errR * factor;
      errorBufferG[ni] += errG * factor;
      errorBufferB[ni] += errB * factor;
    }
  }
}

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
  const pendingFilledShapeRef = useRef<{
    tool: 'filled-rect' | 'filled-ellipse';
    originX: number;
    originY: number;
    targetX: number;
    targetY: number;
    ctrlKey: boolean;
    colorHex: string;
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
    return resolveColorToPixel(nextHex, 'rgba', palette);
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

  const handleDrawStart = useCallback((pos: Position, _modifiers: Modifiers) => {
    const curState = stateRef.current;
    const { id, activeFrameIndex, activeLayerId, frames, width, height, tool, brushSize, brushShape } = curState;
    const currentFrame = frames[activeFrameIndex];
    if (!currentFrame) return;
    // Avoid hydrating 33MB CPU buffer on pointerdown for eyedropper (samples 1px directly from GPU bitmap)
    const isPickingTool = tool === 'eyedropper' || (tool === 'pencil' && _modifiers.alt);
    if (!isPickingTool) {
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
    }
    strokeBlockedRef.current = false;
    const basePixels = isPickingTool ? null : resolveHydratedPixelGrid(currentFrame.layerData[activeLayerId]);
    strokeStartDataRef.current = basePixels;
    activeStrokePixelsRef.current = null;
    isInPlaceStrokeRef.current = false;
    origPixelBackupRef.current.clear();
    strokeMetaRef.current = isPickingTool ? null : { projectId: id, frameIndex: activeFrameIndex, layerId: activeLayerId };
    strokeDirtyRef.current = false;
    strokeBoundsRef.current = null;
    lastReplayIndicesRef.current.length = 0;
    wasUsingStartBufferRef.current = false;
    strokePathRef.current = [];
    originRef.current = null;
    pendingFilledShapeRef.current = null;
    clearLiveShapePreview();
    lastSmudgePointRef.current = { x: pos.x, y: pos.y };

    if (tool === 'smudge') {
      smudgeReservoirRef.current.clear();
      if (basePixels) {
        const r = brushSize / 2;
        const radiusSq = r * r;
        const startOffset = Math.floor(brushSize / 2);
        for (let ry = -startOffset; ry <= startOffset; ry++) {
          for (let rx = -startOffset; rx <= startOffset; rx++) {
            const distSq = rx * rx + ry * ry;
            if (brushShape === 'circle' && brushSize > 1 && distSq > radiusSq) continue;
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
    }
  }, []);

  const handleDraw = useCallback((x: number, y: number, modifiers: Modifiers) => {
    const curState = stateRef.current;
    const { id, activeFrameIndex, activeLayerId, frames, tool, primaryColor, secondaryColor, width, height, selection, colorMode, palette, inkType, ditheringEnabled, symmetry } = curState;
    const currentFrame = frames[activeFrameIndex];
    if (!currentFrame) return;
    
    const isPicking = tool === 'eyedropper' || (tool === 'pencil' && modifiers.alt);
    if (isPicking) {
        let pickedHex: string | null = null;
        const sampleIdx = getIndex(x, y, width);
        for (let i = stateRef.current.layers.length - 1; i >= 0; i--) {
            const l = stateRef.current.layers[i];
            if (!isLayerVisible(l, stateRef.current.layers)) continue;
            const rawLayer = currentFrame.layerData[l.id];
            // Fast 1x1 GPU sample if this 4K layer is still an unhydrated ImageBitmap
            const pendingSample = samplePendingBitmapPixel(rawLayer, x, y);
            const pxVal = pendingSample !== null
              ? pendingSample
              : resolveHydratedPixelGrid(rawLayer)?.[sampleIdx];
            if (pxVal !== undefined && pxVal !== EMPTY_PIXEL) {
                pickedHex = pixelToHex(pxVal, palette);
                if (pickedHex) break;
            }
        }
        if (pickedHex) {
            if (modifiers.alt && tool === 'eyedropper') {
                updateStateRef.current({...stateRef.current, secondaryColor: pickedHex});
            } else {
                updateStateRef.current({...stateRef.current, primaryColor: pickedHex});
            }
        }
        return;
    }

    if (strokeBlockedRef.current) return;
    const activeLayer = curState.layers.find((l) => l.id === activeLayerId);
    if (!activeLayer || activeLayer.type === 'group') return;
    const isAlphaLocked = Boolean(activeLayer.lockAlpha);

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
      const activeColorHex = primaryColor;
      const activeVal = resolvePixelValue(activeColorHex);
      const isContiguous = modifiers.shift ? false : stateRef.current.fillContiguous;
      
      const variants = [{ x, y }];
      if (symmetry.x) variants.push({ x: width - 1 - x, y: y });
      if (symmetry.y) variants.push({ x: x, y: height - 1 - y });
      if (symmetry.x && symmetry.y) variants.push({ x: width - 1 - x, y: height - 1 - y });

      const fillBounds = { minX: width, minY: height, maxX: -1, maxY: -1 };
      const canInPlaceSingle =
        Boolean(basePixels && !isPixelGridBufferShared(basePixels)) &&
        variants.length === 1 &&
        inkType !== 'shading';

      let workingGrid: PixelGrid;
      let layerPatch: PixelLayerPatch | null = null;

      if (canInPlaceSingle && basePixels) {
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
        workingGrid = basePixels
          ? clonePixelGrid(basePixels)
          : createPixelGrid(width * height);
        let anyChanged = false;

        for (let vi = 0; vi < variants.length; vi++) {
          const v = variants[vi];
          const startVal = workingGrid[getIndex(v.x, v.y, width)];
          if (isAlphaLocked && startVal === EMPTY_PIXEL) continue;
          if (inkType === 'shading') {
            if (startVal === EMPTY_PIXEL) continue;
            const nextVal = getShadedValue(startVal, !modifiers.ctrl);
            if (nextVal === startVal) continue;
            if (floodFillInPlace(workingGrid, v.x, v.y, nextVal, width, height, isContiguous, selection, fillBounds)) {
              anyChanged = true;
            }
          } else {
            if (floodFillInPlace(workingGrid, v.x, v.y, activeVal, width, height, isContiguous, selection, fillBounds)) {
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

      const newFrames = frames.map((f, i) => i !== activeFrameIndex ? f : { ...f, layerData: { ...f.layerData, [activeLayerId]: workingGrid } });
      const nextState = { ...stateRef.current, frames: newFrames };
      stateRef.current = nextState;
      updateStateRef.current(nextState, {
        action: inkType === 'shading' ? 'Shading Fill' : 'Bucket Fill',
        tool: 'bucket',
        patch: { frameIndex: activeFrameIndex, layers: [layerPatch] },
      }); 
      return; 
    }

    // Fast path for Filled Rect / Filled Ellipse:
    // Publish a lightweight GPU vector preview during drag (zero 33MB buffer clone and zero per-pixel object allocations)
    // and rasterize with horizontal span fills on pointerup.
    if (tool === 'filled-rect' || tool === 'filled-ellipse') {
      if (!strokeMetaRef.current) {
        strokeStartDataRef.current = resolveHydratedPixelGrid(currentFrame.layerData[activeLayerId]);
        strokeMetaRef.current = { projectId: id, frameIndex: activeFrameIndex, layerId: activeLayerId };
      }
      if (!originRef.current) originRef.current = { x, y };
      let targetX = x;
      let targetY = y;
      if (modifiers.shift) {
        const dx = x - originRef.current.x;
        const dy = y - originRef.current.y;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        targetX = originRef.current.x + dist * Math.sign(dx);
        targetY = originRef.current.y + dist * Math.sign(dy);
      }

      const isShading = inkType === 'shading';
      pendingFilledShapeRef.current = {
        tool,
        originX: originRef.current.x,
        originY: originRef.current.y,
        targetX,
        targetY,
        ctrlKey: modifiers.ctrl,
        colorHex: primaryColor,
        isShading,
      };
      publishLiveShapePreview({
        projectId: id,
        tool,
        left: Math.min(originRef.current.x, targetX),
        top: Math.min(originRef.current.y, targetY),
        right: Math.max(originRef.current.x, targetX),
        bottom: Math.max(originRef.current.y, targetY),
        colorHex: primaryColor,
        isShading,
      });
      return;
    }

    const isShapeTool = ['line', 'rect', 'ellipse'].includes(tool);
    const isPixelPerfectPencil = stateRef.current.pixelPerfect && stateRef.current.brushSize === 1 && !modifiers.shift && tool === 'pencil';
    const isFullStrokeReplay = modifiers.shift || isShapeTool || isPixelPerfectPencil;

    const useStartBuffer = isFullStrokeReplay && ['pencil', 'eraser', 'line', 'rect', 'ellipse', 'blur', 'sharpen'].includes(tool);
    
    // Lazily acquire a working PixelGrid on the first write:
    // If the starting buffer is unshared (not referenced by any history snapshot), alias it in-place
    // with a sparse original-pixel backup Map to avoid a 33 MB clonePixelGrid hitch on 4K strokes.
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
    const setLayerPixel = (idx: number, nextVal: PixelValue) => {
      if (isAlphaLocked && (layerPixels[idx] === EMPTY_PIXEL || nextVal === EMPTY_PIXEL)) {
        return;
      }
      if (isInPlaceStroke && !origBackup.has(idx)) {
        origBackup.set(idx, layerPixels[idx]);
      }
      layerPixels[idx] = nextVal;
    };
    let dirtyMinX = width;
    let dirtyMinY = height;
    let dirtyMaxX = -1;
    let dirtyMaxY = -1;
    let fullRedraw = false;
    let changed = false;

    if (['pencil', 'eraser', 'smudge', 'line', 'rect', 'ellipse', 'blur', 'sharpen'].includes(tool)) {
      if (!originRef.current) originRef.current = {x, y};

      let pointsToDraw: Position[] = [];
      
      if (modifiers.shift || isShapeTool) {
          let targetX = x;
          let targetY = y;
          if (modifiers.shift && isShapeTool) {
              const dx = x - originRef.current.x;
              const dy = y - originRef.current.y;
              const dist = Math.max(Math.abs(dx), Math.abs(dy));
              targetX = originRef.current.x + dist * Math.sign(dx);
              targetY = originRef.current.y + dist * Math.sign(dy);
          }

          if (tool === 'line' || (!isShapeTool)) {
              pointsToDraw = bresenhamLine(originRef.current.x, originRef.current.y, targetX, targetY);
          } else if (tool === 'rect') {
              const left = Math.min(originRef.current.x, targetX);
              const right = Math.max(originRef.current.x, targetX);
              const top = Math.min(originRef.current.y, targetY);
              const bottom = Math.max(originRef.current.y, targetY);
              for (let cx = left; cx <= right; cx++) {
                  pointsToDraw.push({x: cx, y: top});
                  pointsToDraw.push({x: cx, y: bottom});
              }
              for (let cy = top + 1; cy < bottom; cy++) {
                  pointsToDraw.push({x: left, y: cy});
                  pointsToDraw.push({x: right, y: cy});
              }
          } else if (tool === 'ellipse') {
              pointsToDraw = bresenhamEllipse(originRef.current.x, originRef.current.y, targetX, targetY);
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
          // Fast incremental stroke: only process the new bresenham segment between lastPoint and current {x, y}
          if (strokePathRef.current.length === 0) {
              strokePathRef.current.push({x, y});
              pointsToDraw = [{x, y}];
          } else {
              const lastPoint = strokePathRef.current[strokePathRef.current.length - 1];
              if (lastPoint.x === x && lastPoint.y === y) {
                  return; // Same point, avoid duplicate processing
              }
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

      // For replay tools (shapes, Shift-line, pixel-perfect), restore only previously touched indices
      // instead of cloning the entire pixel array on every mouse move.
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

      const activeColorHex = modifiers.ctrl && tool === 'pencil' ? secondaryColor : primaryColor;
      const activeVal = resolvePixelValue(activeColorHex);

      const size = stateRef.current.brushSize;
      const radiusSq = (size / 2) * (size / 2);

      const isDitheredConv = (tool === 'blur' || tool === 'sharpen') && colorMode === 'indexed' && ditheringEnabled;
      const isSmudge = tool === 'smudge';
      const smudgeMode = stateRef.current.smudgeMode ?? 'blend';
      const smudgeStrength = stateRef.current.smudgeStrength ?? 0.7;
      const replayIndices = lastReplayIndicesRef.current;

      pointsToDraw.forEach((pt, pointIdxInStroke) => {
        const variants = [{ x: pt.x, y: pt.y }];
        if (symmetry.x) variants.push({ x: width - 1 - pt.x, y: pt.y });
        if (symmetry.y) variants.push({ x: pt.x, y: height - 1 - pt.y });
        if (symmetry.x && symmetry.y) variants.push({ x: width - 1 - pt.x, y: height - 1 - pt.y });

        const prevPt = lastSmudgePointRef.current ?? (pointIdxInStroke > 0 ? pointsToDraw[pointIdxInStroke - 1] : pt);
        const dx_vec = pt.x - prevPt.x;
        const dy_vec = pt.y - prevPt.y;
        lastSmudgePointRef.current = { x: pt.x, y: pt.y };

        variants.forEach(variant => {
          // Optimization: Only iterate the exact brush bounding box
          const r = size / 2;
          const startOffset = Math.floor(size / 2);
          const left = Math.max(0, variant.x - startOffset);
          const right = Math.min(width - 1, size % 2 === 0 ? variant.x + startOffset - 1 : variant.x + startOffset);
          const top = Math.max(0, variant.y - startOffset);
          const bottom = Math.min(height - 1, size % 2 === 0 ? variant.y + startOffset - 1 : variant.y + startOffset);

          // Brush-scoped error buffers (tens of bytes instead of ~100 MB on 4K canvases)
          let errorBufferR: Float32Array | null = null;
          let errorBufferG: Float32Array | null = null;
          let errorBufferB: Float32Array | null = null;
          let errW = 0;
          let errH = 0;
          let errOx = 0;
          let errOy = 0;
          if (isDitheredConv && right >= left && bottom >= top) {
            errOx = left - 1;
            errOy = top;
            errW = right - left + 3;
            errH = bottom - top + 2;
            const errLen = errW * errH;
            errorBufferR = new Float32Array(errLen);
            errorBufferG = new Float32Array(errLen);
            errorBufferB = new Float32Array(errLen);
          }

          for (let drawY = top; drawY <= bottom; drawY++) {
              for (let drawX = left; drawX <= right; drawX++) {
                  const relX = drawX - variant.x;
                  const relY = drawY - variant.y;
                  const distSq = relX * relX + relY * relY;
                  
                  // Check if inside brush
                  let inBrush = true;
                  if (size > 1) {
                      if (stateRef.current.brushShape === 'circle') {
                          if (distSq > radiusSq) inBrush = false;
                      } else {
                          if (Math.abs(relX) > r || Math.abs(relY) > r) inBrush = false;
                      }
                  }

                  if (!inBrush) continue;

                  const idx = getIndex(drawX, drawY, width);
                  if (selection && !selection.has(idx)) continue;

                  if (drawX < dirtyMinX) dirtyMinX = drawX;
                  if (drawX > dirtyMaxX) dirtyMaxX = drawX;
                  if (drawY < dirtyMinY) dirtyMinY = drawY;
                  if (drawY > dirtyMaxY) dirtyMaxY = drawY;
                  if (useStartBuffer) replayIndices.push(idx);
                  
                  if (['pencil', 'line', 'rect', 'filled-rect', 'ellipse', 'filled-ellipse'].includes(tool)) { 
                      if (inkType === 'shading') {
                          setLayerPixel(idx, getShadedValue(layerPixels[idx], !modifiers.ctrl));
                      } else {
                          setLayerPixel(idx, activeVal); 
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
                                      if (size === 1 || (Math.abs(relX - dx_vec) > r || Math.abs(relY - dy_vec) > r)) {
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
                          // Smart Blend mode
                          const key = `${relX},${relY}`;
                          let carriedVal = smudgeReservoirRef.current.get(key) ?? EMPTY_PIXEL;
                          const canvasVal = layerPixels[idx];

                          if (carriedVal === EMPTY_PIXEL) {
                              if (canvasVal !== EMPTY_PIXEL) {
                                  smudgeReservoirRef.current.set(key, canvasVal);
                                  carriedVal = canvasVal;
                              }
                          }

                          if (carriedVal !== EMPTY_PIXEL) {
                              if (canvasVal === EMPTY_PIXEL) {
                                  // Dragging paint into empty space: deposit carried paint smoothly
                                  setLayerPixel(idx, carriedVal);
                              } else {
                                  // Both carried color and canvas color are present -> Smart Color Blend
                                  const rgb1 = pixelToRgb(carriedVal, palette);
                                  const rgb2 = pixelToRgb(canvasVal, palette);
                                  if (rgb1 && rgb2) {
                                      const [r1, g1, b1] = rgb1;
                                      const [r2, g2, b2] = rgb2;

                                      let falloff = 1.0;
                                      if (size > 1) {
                                          const dist = Math.sqrt(distSq);
                                          const normDist = Math.min(1, dist / r);
                                          falloff = Math.max(0.25, 1.0 - 0.65 * normDist);
                                      }
                                      const blendFactor = Math.min(1, Math.max(0.08, smudgeStrength * falloff));

                                      const mixedR = Math.round(r2 * (1 - blendFactor) + r1 * blendFactor);
                                      const mixedG = Math.round(g2 * (1 - blendFactor) + g1 * blendFactor);
                                      const mixedB = Math.round(b2 * (1 - blendFactor) + b1 * blendFactor);

                                      const mixedVal: PixelValue = colorMode === 'rgba'
                                          ? packRGBA(mixedR, mixedG, mixedB, 255)
                                          : encodeIndexedPixel(findNearestPaletteIndex(mixedR, mixedG, mixedB, palette));
                                      setLayerPixel(idx, mixedVal);

                                      // Reservoir color pickup: brush absorbs some canvas color as it travels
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
                  } else if (tool === 'eraser') {
                      setLayerPixel(idx, EMPTY_PIXEL);
                  } else if (isDitheredConv && errorBufferR && errorBufferG && errorBufferB) {
                      const kernel = tool === 'blur' ? BLUR_KERNEL : SHARPEN_KERNEL;
                      
                      let r_conv = 0, g_conv = 0, b_conv = 0, weight = 0;
                      const kSize = kernel.length;
                      const kHalf = Math.floor(kSize / 2);
                      for (let ky = 0; ky < kSize; ky++) {
                          for (let kx = 0; kx < kSize; kx++) {
                              const nx = drawX + kx - kHalf;
                              const ny = drawY + ky - kHalf;
                              if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                                  const val = layerPixels[getIndex(nx, ny, width)];
                                  if (val !== EMPTY_PIXEL) {
                                      const rgb = pixelToRgb(val, palette);
                                      if (rgb) {
                                          const kw = kernel[ky][kx];
                                          r_conv += rgb[0] * kw;
                                          g_conv += rgb[1] * kw;
                                          b_conv += rgb[2] * kw;
                                          weight += kw;
                                      }
                                  }
                              }
                          }
                      }
                      if (weight > 0) {
                          const localX = drawX - errOx;
                          const localY = drawY - errOy;
                          const errIdx = localY * errW + localX;
                          const targetR = r_conv / weight + errorBufferR[errIdx];
                          const targetG = g_conv / weight + errorBufferG[errIdx];
                          const targetB = b_conv / weight + errorBufferB[errIdx];
                          
                          const paletteIndex = findNearestPaletteIndex(targetR, targetG, targetB, palette);
                          setLayerPixel(idx, encodeIndexedPixel(paletteIndex));
                          
                          const [pr, pg, pb] = hexToRgb(palette[paletteIndex]);
                          const errR = targetR - pr;
                          const errG = targetG - pg;
                          const errB = targetB - pb;
                          
                          distributeDitherError(
                              localX, localY, errW, errH,
                              errR, errG, errB,
                              errorBufferR, errorBufferG, errorBufferB
                          );
                      }
                  } else if (tool === 'blur') {
                      setLayerPixel(idx, applyConvolution(drawX, drawY, layerPixels, width, height, BLUR_KERNEL, palette, colorMode));
                  } else if (tool === 'sharpen') {
                      setLayerPixel(idx, applyConvolution(drawX, drawY, layerPixels, width, height, SHARPEN_KERNEL, palette, colorMode));
                  }
              }
          }
        });
      });
      changed = true; 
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

  const handleDrawEnd = useCallback(() => {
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

    const wasBlocked = strokeBlockedRef.current;
    strokeBlockedRef.current = false;
    clearLiveStroke();
    clearLiveShapePreview();
    if (wasBlocked) return;

    // Span-based rasterization for Filled Rect / Filled Ellipse (instant even across full 4K canvases)
    if (pendingShape) {
      const curState = stateRef.current;
      const { width, height, selection, symmetry, frames } = curState;
      const targetFrameIdx = meta && meta.projectId === curState.id ? meta.frameIndex : curState.activeFrameIndex;
      const targetLayerId = meta && meta.projectId === curState.id ? meta.layerId : curState.activeLayerId;
      const frame = frames[targetFrameIdx];
      if (!frame) return;

      const resolvedBase = basePixels ?? resolveHydratedPixelGrid(frame.layerData[targetLayerId]);
      const rawLeft = Math.min(pendingShape.originX, pendingShape.targetX);
      const rawRight = Math.max(pendingShape.originX, pendingShape.targetX);
      const rawTop = Math.min(pendingShape.originY, pendingShape.targetY);
      const rawBottom = Math.max(pendingShape.originY, pendingShape.targetY);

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
      const useShading = pendingShape.isShading;
      const moveForward = !pendingShape.ctrlKey;

      let dirtyMinX = width;
      let dirtyMinY = height;
      let dirtyMaxX = -1;
      let dirtyMaxY = -1;

      const targetLayer = curState.layers.find((l) => l.id === targetLayerId);
      const isAlphaLocked = Boolean(targetLayer?.lockAlpha);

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
        if (!selection && !useShading && !isAlphaLocked) {
          workingGrid.fill(activeVal, rowOff + left, rowOff + right + 1);
          return;
        }
        for (let cx = left; cx <= right; cx++) {
          const idx = rowOff + cx;
          if (selection && !selection.has(idx)) continue;
          if (isAlphaLocked && workingGrid[idx] === EMPTY_PIXEL) continue;
          if (useShading) {
            workingGrid[idx] = getShadedValue(workingGrid[idx], moveForward);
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
          pendingShape.originX,
          pendingShape.originY,
          pendingShape.targetX,
          pendingShape.targetY,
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
    handleMovePixels,
    handleRotatePixels,
    handleScalePixels,
    handleRotate90,
  };
}
