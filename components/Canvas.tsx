
import React, { useRef, useEffect, useState, useCallback, useLayoutEffect, useMemo } from 'react';
import {
  ProjectState,
  Frame,
  Layer,
  ColorMode,
  ToolType,
  SelectionMode,
  Position,
  Modifiers,
  PixelGrid,
  CropRect,
  CropAspectPreset,
  CropGuideMode,
} from '../types';
import { 
  getIndex,
  getRectSelection, getEllipseSelection, getPolygonSelection, getWandSelection,
  getPackedPalette255, pixelToPackedImageData, createRgbaImageDataView,
  getMergedSelectionSegments, Segment, getSelectionBoundingBox,
  getLayerParentMap, isLayerVisible, getEffectiveLayerOpacity, SelectionMask,
} from '../utils';
import {
  getPendingLayerBitmap,
  getHydratedSeedBitmap,
  releaseHydratedSeedBitmap,
  isHydratedReplacementFor,
  resolveHydratedPixelGrid,
} from '../utils/layerBitmapCache';
import {
  getPixelGridDelta,
  PixelDirtyRect,
} from '../utils/pixelBuffer';
import { setLiveZoom } from '../hooks/useCursorStore';
import { Check, Crop, Layers, RotateCcw, Scissors, X } from './Icons';
import { Button } from './ui/button';
import { isFileDragEvent, extractDroppedFiles } from '../utils/fileDrop';
import {
  CropHandle,
  CropSnapGuide,
  applyCropDrag,
  buildCropSnapTargets,
  clampCropRect,
  getAspectRatioValue,
  getCropHandleCursor,
  hitTestCropHandle,
  isFullCanvasCrop,
  isSameCropRect,
} from '../utils/crop';
import {
  subscribeLiveStroke,
  getLiveStroke,
  LiveStrokePayload,
  subscribeLiveShapePreview,
  getLiveShapePreview,
  subscribeLiveLayerOpacity,
  getLiveLayerOpacity,
  LiveLayerOpacityPreview,
} from '../hooks/useLiveStrokeStore';
import { MIN_ZOOM, MAX_ZOOM } from '../constants';

const CURSOR_SVG = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M10 2H14V8H10V2ZM10 16H14V22H10V16ZM2 10H8V14H2V10ZM16 10H22V14H16V10ZM10 10H14V14H10V10Z" fill="white"/></svg>`;
const CURSOR_URI = `data:image/svg+xml;utf8,${encodeURIComponent(CURSOR_SVG)}`;

interface CachedLayerCanvas {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  lastPixels: PixelGrid | null;
  lastPalette: string[] | null;
  lastColorMode: ColorMode | null;
  lastWidth: number;
  lastHeight: number;
}

interface TransformPreviewCache {
  layerId: string;
  box: { x: number; y: number; w: number; h: number };
  floatCanvas: HTMLCanvasElement;
  bgCanvas: HTMLCanvasElement;
  overlayOnPresentSource: boolean;
  effOpacity: number;
}

interface TransformDragState {
  mode: 'move' | 'rotate' | 'scale';
  moveStart: Position;
  moveOffset: Position;
  rotationPivot: Position;
  rotationAngle: number;
  scaleHandle: number;
  initialBox: { x: number; y: number; w: number; h: number };
  currentBox: { x: number; y: number; w: number; h: number };
}

interface CropDragState {
  handle: CropHandle;
  startFloatX: number;
  startFloatY: number;
  startPixelX: number;
  startPixelY: number;
  initialRect: CropRect;
  currentRect: CropRect;
  guides: CropSnapGuide[];
}

interface CachedSelectionPath {
  segments: Segment[];
  zoom: number;
  visMinX: number;
  visMaxX: number;
  visMinY: number;
  visMaxY: number;
  coversAll: boolean;
  isRotated: boolean;
  path: Path2D;
}

const LARGE_CANVAS_PIXELS = 1_000_000;
const MIPMAP_MIN_PIXELS = 512 * 512;
const MIPMAP_MAX_LEVELS = 4;

interface MipmapLevel {
  canvas: HTMLCanvasElement;
  scale: number;
  width: number;
  height: number;
}

interface MipmapPyramid {
  source: CanvasImageSource | null;
  width: number;
  height: number;
  levels: MipmapLevel[];
  dirty: boolean;
}

function releaseCanvas(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

function getCompositeOp(blendMode: Layer['blendMode']): GlobalCompositeOperation {
  return blendMode === 'normal'
    ? 'source-over'
    : blendMode === 'addition'
      ? 'lighter'
      : blendMode === 'subtract' || blendMode === 'divide'
        ? 'source-over'
        : (blendMode as GlobalCompositeOperation);
}

function getLiveEffectiveLayerOpacity(
  layer: Layer,
  layers: Layer[],
  parentMap: Map<string, Layer | null>,
  liveOpacity: LiveLayerOpacityPreview | null
): number {
  if (!liveOpacity) {
    return getEffectiveLayerOpacity(layer, layers, parentMap);
  }
  let opacity = 1;
  let current: Layer | null | undefined = layer;
  while (current) {
    const rawOp =
      current.id === liveOpacity.layerId
        ? liveOpacity.opacity
        : current.opacity != null && !isNaN(current.opacity)
          ? current.opacity
          : 100;
    opacity *= Math.max(0, Math.min(100, rawOp)) / 100;
    current = parentMap.get(current.id) ?? null;
  }
  return opacity * 100;
}

function uploadPixelsToCanvas(
  targetCtx: CanvasRenderingContext2D,
  pixels: PixelGrid,
  width: number,
  height: number,
  colorMode: ColorMode | string,
  paletteUint32: Uint32Array,
  getScratchImageData: () => ImageData
): void {
  // Zero-copy fast path: RGBA PixelGrid is already little-endian ABGR matching ImageData layout
  if (colorMode === 'rgba') {
    const directImg = createRgbaImageDataView(pixels, width, height);
    if (directImg) {
      targetCtx.putImageData(directImg, 0, 0);
      return;
    }
  }

  const totalPixels = width * height;
  const uploadImg = getScratchImageData();
  const data32 = new Uint32Array(uploadImg.data.buffer);
  const pxLen = Math.min(pixels.length, totalPixels);

  if (colorMode === 'rgba') {
    data32.set(pixels.subarray(0, pxLen));
    if (pxLen < totalPixels) data32.fill(0, pxLen);
  } else {
    data32.fill(0);
    for (let i = 0; i < pxLen; i++) {
      const val = pixels[i];
      if (val !== 0) {
        data32[i] = pixelToPackedImageData(val, paletteUint32);
      }
    }
  }
  targetCtx.putImageData(uploadImg, 0, 0);
}

function uploadDirtyRectToCanvas(
  targetCtx: CanvasRenderingContext2D,
  pixels: PixelGrid,
  width: number,
  height: number,
  colorMode: ColorMode | string,
  paletteUint32: Uint32Array,
  rect: PixelDirtyRect,
  dirtyImgRef: React.MutableRefObject<ImageData | null>
): PixelDirtyRect | null {
  const minX = Math.max(0, rect.x);
  const minY = Math.max(0, rect.y);
  const maxX = Math.min(width - 1, rect.x + rect.w - 1);
  const maxY = Math.min(height - 1, rect.y + rect.h - 1);
  if (maxX < minX || maxY < minY) return null;

  const rw = maxX - minX + 1;
  const rh = maxY - minY + 1;

  let dirtyImg = dirtyImgRef.current;
  if (!dirtyImg || dirtyImg.width < rw || dirtyImg.height < rh) {
    dirtyImg = targetCtx.createImageData(rw, rh);
    dirtyImgRef.current = dirtyImg;
  }
  const dirtyData32 = new Uint32Array(dirtyImg.data.buffer);
  const stride = dirtyImg.width;

  if (colorMode === 'rgba') {
    for (let row = 0; row < rh; row++) {
      const srcStart = (minY + row) * width + minX;
      dirtyData32.set(pixels.subarray(srcStart, srcStart + rw), row * stride);
    }
  } else {
    for (let row = 0; row < rh; row++) {
      const srcRowOff = (minY + row) * width + minX;
      const dstRowOff = row * stride;
      for (let col = 0; col < rw; col++) {
        const val = pixels[srcRowOff + col];
        dirtyData32[dstRowOff + col] = val === 0 ? 0 : pixelToPackedImageData(val, paletteUint32);
      }
    }
  }
  targetCtx.putImageData(dirtyImg, minX, minY, 0, 0, rw, rh);

  if (dirtyImg.width * dirtyImg.height > 262_144 && rw * rh < 16_384) {
    dirtyImgRef.current = null;
  }

  return { x: minX, y: minY, w: rw, h: rh };
}

// Precomputed circle brush boundary contours for instant, allocation-free rendering
const CIRCLE_CONTOUR_CACHE = new Map<number, Segment[]>();

const getCircleContour = (size: number): Segment[] => {
  let cached = CIRCLE_CONTOUR_CACHE.get(size);
  if (cached) return cached;

  if (size <= 1) {
    cached = [
      { x1: 0, y1: 0, x2: 1, y2: 0 },
      { x1: 1, y1: 0, x2: 1, y2: 1 },
      { x1: 0, y1: 1, x2: 1, y2: 1 },
      { x1: 0, y1: 0, x2: 0, y2: 1 }
    ];
    CIRCLE_CONTOUR_CACHE.set(size, cached);
    return cached;
  }

  const radiusSq = Math.pow(size / 2 - 0.1, 2);
  const inCircle: boolean[][] = [];
  for (let dy = 0; dy < size; dy++) {
    inCircle[dy] = [];
    for (let dx = 0; dx < size; dx++) {
      const cx = dx - (size - 1) / 2;
      const cy = dy - (size - 1) / 2;
      inCircle[dy][dx] = (cx * cx + cy * cy <= radiusSq);
    }
  }

  const segments: Segment[] = [];
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      if (!inCircle[dy][dx]) continue;
      // Top edge
      if (dy === 0 || !inCircle[dy - 1][dx]) segments.push({ x1: dx, y1: dy, x2: dx + 1, y2: dy });
      // Bottom edge
      if (dy === size - 1 || !inCircle[dy + 1][dx]) segments.push({ x1: dx, y1: dy + 1, x2: dx + 1, y2: dy + 1 });
      // Left edge
      if (dx === 0 || !inCircle[dy][dx - 1]) segments.push({ x1: dx, y1: dy, x2: dx, y2: dy + 1 });
      // Right edge
      if (dx === size - 1 || !inCircle[dy][dx + 1]) segments.push({ x1: dx + 1, y1: dy, x2: dx + 1, y2: dy + 1 });
    }
  }

  CIRCLE_CONTOUR_CACHE.set(size, segments);
  return segments;
};

interface CanvasProps {
  projectId: string;
  frames: Frame[];
  activeFrameIndex: number;
  layers: Layer[];
  activeLayerId: string;
  palette: string[];
  colorMode?: ColorMode;
  width: number;
  height: number;
  zoom: number;
  tool: ToolType;
  brushSize: number;
  brushShape: 'square' | 'circle';
  showGrid: boolean;
  onionSkin: boolean;
  tiled: boolean;
  symmetryX: boolean;
  symmetryY: boolean;
  selection: SelectionMask | null;
  selectionMode: SelectionMode;
  fillContiguous: boolean;
  rotationAlgorithm: 'nearest' | 'rotsprite';
  referenceImage: ProjectState['referenceImage'];
  onDrawStart: (pos: Position, modifiers: Modifiers) => void;
  onDraw: (x: number, y: number, modifiers: Modifiers) => void;
  onDrawEnd: () => void;
  onSelectionUpdate: (sel: SelectionMask | null) => void;
  onMovePixels: (newSelection: SelectionMask, offset: Position) => void;
  onRotatePixels: (newSelection: SelectionMask, angle: number, pivot: Position) => void;
  onScalePixels: (newSelection: SelectionMask, srcBox: any, destBox: any) => void;
  onZoom: (zoom: number) => void;
  onMousePosUpdate?: (pos: Position | null) => void;
  fitTrigger?: number;
  onDropImageFiles?: (files: File[]) => void;
  cropRect?: CropRect;
  cropAspectPreset?: CropAspectPreset;
  cropGuideMode?: CropGuideMode;
  cropSnapEnabled?: boolean;
  cropContentBounds?: CropRect | null;
  onCropRectChange?: (rect: CropRect) => void;
  onCropApply?: () => void;
  onCropCancel?: () => void;
  onCropFitContent?: () => void;
  onCropReset?: () => void;
}

const TILE_OFFSETS = [
  { tx: -1, ty: -1 },
  { tx: 0, ty: -1 },
  { tx: 1, ty: -1 },
  { tx: -1, ty: 0 },
  { tx: 1, ty: 0 },
  { tx: -1, ty: 1 },
  { tx: 0, ty: 1 },
  { tx: 1, ty: 1 },
] as const;

export const Canvas: React.FC<CanvasProps> = ({ 
  projectId,
  frames,
  activeFrameIndex,
  layers,
  activeLayerId,
  palette,
  colorMode = 'rgba',
  width,
  height,
  zoom,
  tool,
  brushSize,
  brushShape,
  showGrid,
  onionSkin,
  tiled,
  symmetryX,
  symmetryY,
  selection,
  selectionMode,
  fillContiguous,
  rotationAlgorithm,
  referenceImage,
  onDrawStart, 
  onDraw, 
  onDrawEnd,
  onSelectionUpdate,
  onMovePixels,
  onRotatePixels,
  onScalePixels,
  onZoom,
  onMousePosUpdate,
  fitTrigger,
  onDropImageFiles,
  cropRect,
  cropAspectPreset = 'free' as CropAspectPreset,
  cropGuideMode = 'thirds' as CropGuideMode,
  cropSnapEnabled = true,
  cropContentBounds = null,
  onCropRectChange,
  onCropApply,
  onCropCancel,
  onCropFitContent,
  onCropReset,
}) => {
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [cropHoverHandle, setCropHoverHandle] = useState<CropHandle | null>(null);
  const [isCropDragging, setIsCropDragging] = useState(false);
  const cropDragRef = useRef<CropDragState | null>(null);
  const cropHoverHandleRef = useRef<CropHandle | null>(null);
  const lastCropCommitRef = useRef<{ projectId: string; rect: CropRect; oldW: number; oldH: number } | null>(null);

  useEffect(() => {
    if (!isFileDragOver) return;
    const clear = () => setIsFileDragOver(false);
    window.addEventListener('drop', clear);
    window.addEventListener('dragend', clear);
    return () => {
      window.removeEventListener('drop', clear);
      window.removeEventListener('dragend', clear);
    };
  }, [isFileDragOver]);

  const handleCanvasDragEnter = (e: React.DragEvent) => {
    if (!onDropImageFiles || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setIsFileDragOver(true);
  };

  const handleCanvasDragOver = (e: React.DragEvent) => {
    if (!onDropImageFiles || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (!isFileDragOver) setIsFileDragOver(true);
  };

  const handleCanvasDragLeave = (e: React.DragEvent) => {
    if (!isFileDragOver) return;
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsFileDragOver(false);
    }
  };

  const handleCanvasDrop = (e: React.DragEvent) => {
    if (!onDropImageFiles || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setIsFileDragOver(false);
    const files = extractDroppedFiles(e);
    if (files.length > 0) {
      onDropImageFiles(files);
    }
  };

  const containerRef = useRef<HTMLDivElement>(null);
  const containerRectRef = useRef<DOMRect | null>(null);
  const checkerboardRef = useRef<HTMLDivElement>(null);
  const referenceImageElRef = useRef<HTMLDivElement>(null);
  const artCanvasRef = useRef<HTMLCanvasElement>(null);
  const uiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sharedUploadImageDataRef = useRef<ImageData | null>(null);
  const dirtyUploadImageDataRef = useRef<ImageData | null>(null);
  const onionSkinCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const onionSkinValidRef = useRef<boolean>(false);
  const onionSkinCacheKeyRef = useRef<{
    prevFrame: Frame | null;
    layers: Layer[] | null;
    palette: string[] | null;
    colorMode: ColorMode;
    width: number;
    height: number;
  } | null>(null);
  const layerCanvasCacheRef = useRef<Map<string, CachedLayerCanvas>>(new Map());
  const lastRenderedProjectIdRef = useRef<string>(projectId);
  const presentSourceRef = useRef<CanvasImageSource | null>(null);
  const presentSourceAlphaRef = useRef<number>(1);
  const directLayerIdRef = useRef<string | null>(null);
  const liveLayerOpacityRef = useRef<LiveLayerOpacityPreview | null>(null);
  const mipmapsRef = useRef<MipmapPyramid>({
    source: null,
    width: 0,
    height: 0,
    levels: [],
    dirty: true,
  });
  const lastCompositeMetaRef = useRef<{
    projectId: string;
    frameIndex: number;
    width: number;
    height: number;
    onionActive: boolean;
    layerSig: string;
  } | null>(null);
  const transformPreviewRef = useRef<TransformPreviewCache | null>(null);
  const transformDragRef = useRef<TransformDragState | null>(null);
  const transformRafIdRef = useRef<number | null>(null);
  const liveOpacityViewportModeRef = useRef<boolean>(false);
  const selectionPathCacheRef = useRef<CachedSelectionPath | null>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const mousePosRef = useRef<{x: number, y: number}>({ x: -100, y: -100 });
  const touchTimeoutRef = useRef<number | null>(null);
  const liveStateRef = useRef({
    projectId,
    frames,
    activeFrameIndex,
    layers,
    palette,
    colorMode,
    width,
    height,
    tiled,
  });
  const renderUIRef = useRef<() => void>(() => {});
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const containerSizeRef = useRef(containerSize);
  const referenceImageRef = useRef(referenceImage);

  const refreshContainerRect = useCallback(() => {
    if (containerRef.current) {
      containerRectRef.current = containerRef.current.getBoundingClientRect();
    }
  }, []);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    containerRectRef.current = el.getBoundingClientRect();
    const observer = new ResizeObserver((entries) => {
      containerRectRef.current = el.getBoundingClientRect();
      for (const entry of entries) {
        if (entry.contentRect) {
          setContainerSize({
            width: Math.floor(entry.contentRect.width),
            height: Math.floor(entry.contentRect.height)
          });
        }
      }
    });
    observer.observe(el);
    window.addEventListener('resize', refreshContainerRect, { passive: true });
    window.addEventListener('scroll', refreshContainerRect, { capture: true, passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', refreshContainerRect);
      window.removeEventListener('scroll', refreshContainerRect, true);
    };
  }, [refreshContainerRect]);

  const selectionMask = useMemo(
    () => SelectionMask.fromAny(selection, width, height),
    [selection, width, height]
  );

  // Precompute merged boundary segments for active selection.
  const selectionBorderSegments = useMemo(() => {
    if (!selectionMask || selectionMask.size === 0) return null;
    return getMergedSelectionSegments(selectionMask, width, height);
  }, [selectionMask, width, height]);

  const selectionBoundingBox = useMemo(() => {
    if (!selectionMask || selectionMask.size === 0) return null;
    return getSelectionBoundingBox(selectionMask, width);
  }, [selectionMask, width]);
  
  const callbacks = useRef({ onDrawStart, onDraw, onDrawEnd });
  useEffect(() => {
    callbacks.current = { onDrawStart, onDraw, onDrawEnd };
  }, [onDrawStart, onDraw, onDrawEnd]);

  const [isDrawing, setIsDrawing] = useState(false);
  const cursorPosRef = useRef<Position | null>(null);
  const uiRafIdRef = useRef<number | null>(null);
  const [showCursor, setShowCursor] = useState(false);
  const [useCustomCursor, setUseCustomCursor] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(hover: hover) and (pointer: fine)').matches
      : true
  );
  const [pan, setPan] = useState<Position>({ x: 0, y: 0 });
  const [localZoom, setLocalZoom] = useState(zoom);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const onChange = (e: MediaQueryListEvent) => setUseCustomCursor(e.matches);
    setUseCustomCursor(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const panRef = useRef<Position>({ x: 0, y: 0 });
  const zoomRef = useRef(zoom);

  // Performance refs: coordinate deduplication, imperative pan/zoom, and debounced settle commit
  const lastReportedCoordsRef = useRef<Position | null>(null);
  const viewportCommitTimerRef = useRef<number | null>(null);
  const pendingZoomCommitRef = useRef<boolean>(false);
  const wheelRafIdRef = useRef<number | null>(null);
  const touchRafIdRef = useRef<number | null>(null);
  const pendingTouchViewportRef = useRef<{ pan: Position; zoom: number } | null>(null);
  const pendingWheelRef = useRef<{
    panDx: number;
    panDy: number;
    zoomDelta: number;
    clientX: number;
    clientY: number;
    hasZoom: boolean;
  }>({ panDx: 0, panDy: 0, zoomDelta: 0, clientX: 0, clientY: 0, hasZoom: false });
  const lastCommittedZoomRef = useRef<number>(zoom);
  const prevProjectIdRef = useRef<string>(projectId);
  const onZoomRef = useRef(onZoom);
  const presentArtViewportRef = useRef<() => void>(() => {});

  // Keep live state refs fresh without clobbering in-flight imperative panRef / zoomRef during gestures
  useLayoutEffect(() => {
    liveStateRef.current = {
      projectId,
      frames,
      activeFrameIndex,
      layers,
      palette,
      colorMode,
      width,
      height,
      tiled,
    };
    containerSizeRef.current = containerSize;
    referenceImageRef.current = referenceImage;
    onZoomRef.current = onZoom;
  });

  const syncViewportDom = useCallback(() => {
    const curPan = panRef.current;
    const curZoom = zoomRef.current;
    const { width: w, height: h } = liveStateRef.current;
    const { width: cw, height: ch } = containerSizeRef.current;

    const checkerEl = checkerboardRef.current;
    if (checkerEl) {
      const spriteLeft = curPan.x;
      const spriteTop = curPan.y;
      const spriteRight = curPan.x + w * curZoom;
      const spriteBottom = curPan.y + h * curZoom;
      const clipLeft = Math.max(0, spriteLeft);
      const clipTop = Math.max(0, spriteTop);
      const clipRight = Math.min(cw, spriteRight);
      const clipBottom = Math.min(ch, spriteBottom);
      if (clipRight > clipLeft && clipBottom > clipTop) {
        checkerEl.style.display = 'block';
        checkerEl.style.width = `${clipRight - clipLeft}px`;
        checkerEl.style.height = `${clipBottom - clipTop}px`;
        checkerEl.style.transform = `translate(${clipLeft}px, ${clipTop}px)`;
        checkerEl.style.backgroundPosition = `${spriteLeft - clipLeft}px ${spriteTop - clipTop}px`;
      } else {
        checkerEl.style.display = 'none';
      }
    }

    const refImg = referenceImageRef.current;
    const refEl = referenceImageElRef.current;
    if (refImg && refImg.visible && refEl) {
      refEl.style.transform = `translate(${curPan.x + refImg.x * curZoom}px, ${curPan.y + refImg.y * curZoom}px) scale(${refImg.scale * curZoom})`;
    }
  }, []);

  useEffect(() => {
    const projectChanged = prevProjectIdRef.current !== projectId;
    prevProjectIdRef.current = projectId;
    if (projectChanged || zoom !== lastCommittedZoomRef.current) {
      if (viewportCommitTimerRef.current !== null) {
        window.clearTimeout(viewportCommitTimerRef.current);
        viewportCommitTimerRef.current = null;
      }
      pendingZoomCommitRef.current = false;
      setLiveZoom(null);
      lastCommittedZoomRef.current = zoom;
      zoomRef.current = zoom;
      setLocalZoom(zoom);
      syncViewportDom();
      presentArtViewportRef.current();
      renderUIRef.current();
    } else if (viewportCommitTimerRef.current === null) {
      zoomRef.current = zoom;
      setLocalZoom(zoom);
      syncViewportDom();
    }
  }, [zoom, projectId, syncViewportDom]);

  // Preserve visual sprite position on screen right after committing an interactive crop (from button, double-click, or Enter)
  const prevCropSnapshotRef = useRef<{ projectId: string; tool: ToolType; rect: CropRect; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const prev = prevCropSnapshotRef.current;
    const pending =
      lastCropCommitRef.current ??
      (prev &&
      prev.tool === 'crop' &&
      prev.projectId === projectId &&
      (width !== prev.w || height !== prev.h) &&
      width === prev.rect.w &&
      height === prev.rect.h
        ? { projectId: prev.projectId, rect: prev.rect, oldW: prev.w, oldH: prev.h }
        : null);

    if (pending && pending.projectId === projectId && width === pending.rect.w && height === pending.rect.h) {
      lastCropCommitRef.current = null;
      const z = zoomRef.current;
      const curPan = panRef.current;
      const shiftedX = curPan.x + pending.rect.x * z;
      const shiftedY = curPan.y + pending.rect.y * z;
      const cw = containerSizeRef.current.width;
      const ch = containerSizeRef.current.height;
      const newW = width * z;
      const newH = height * z;
      const isVisible =
        shiftedX + newW > 32 &&
        shiftedX < cw - 32 &&
        shiftedY + newH > 32 &&
        shiftedY < ch - 32;
      const nextPan = isVisible
        ? { x: shiftedX, y: shiftedY }
        : { x: (cw - newW) / 2, y: (ch - newH) / 2 };
      panRef.current = nextPan;
      setPan(nextPan);
      syncViewportDom();
      presentArtViewportRef.current();
      renderUIRef.current();
    } else if (lastCropCommitRef.current && (lastCropCommitRef.current.projectId !== projectId || width !== lastCropCommitRef.current.oldW || height !== lastCropCommitRef.current.oldH)) {
      lastCropCommitRef.current = null;
    }

    prevCropSnapshotRef.current =
      tool === 'crop' && cropRect
        ? { projectId, tool, rect: { ...cropRect }, w: width, h: height }
        : null;
  }, [projectId, tool, cropRect, width, height, syncViewportDom]);

  // Reset crop hover/drag state when leaving crop tool
  useEffect(() => {
    if (tool !== 'crop') {
      cropDragRef.current = null;
      cropHoverHandleRef.current = null;
      setCropHoverHandle(null);
      setIsCropDragging(false);
    }
  }, [tool]);

  const handleApplyCropWithAnchor = useCallback(() => {
    if (cropRect) {
      lastCropCommitRef.current = {
        projectId,
        rect: { ...cropRect },
        oldW: width,
        oldH: height,
      };
    }
    onCropApply?.();
  }, [cropRect, projectId, width, height, onCropApply]);

  useEffect(() => {
    return () => {
      if (viewportCommitTimerRef.current !== null) {
        window.clearTimeout(viewportCommitTimerRef.current);
        viewportCommitTimerRef.current = null;
      }
      if (wheelRafIdRef.current !== null) {
        cancelAnimationFrame(wheelRafIdRef.current);
        wheelRafIdRef.current = null;
      }
      if (touchRafIdRef.current !== null) {
        cancelAnimationFrame(touchRafIdRef.current);
        touchRafIdRef.current = null;
      }
      if (transformRafIdRef.current !== null) {
        cancelAnimationFrame(transformRafIdRef.current);
        transformRafIdRef.current = null;
      }
      transformDragRef.current = null;
      liveOpacityViewportModeRef.current = false;
      selectionPathCacheRef.current = null;
      setLiveZoom(null);

      // Release all offscreen canvas GPU/backing buffers on unmount
      releaseCanvas(offscreenCanvasRef.current);
      offscreenCanvasRef.current = null;
      releaseCanvas(layerCanvasRef.current);
      layerCanvasRef.current = null;
      releaseCanvas(onionSkinCanvasRef.current);
      onionSkinCanvasRef.current = null;
      sharedUploadImageDataRef.current = null;
      dirtyUploadImageDataRef.current = null;
      if (transformPreviewRef.current) {
        releaseCanvas(transformPreviewRef.current.floatCanvas);
        releaseCanvas(transformPreviewRef.current.bgCanvas);
        transformPreviewRef.current = null;
      }
      layerCanvasCacheRef.current.forEach((entry) => releaseCanvas(entry.canvas));
      layerCanvasCacheRef.current.clear();
      mipmapsRef.current.levels.forEach((lvl) => releaseCanvas(lvl.canvas));
      mipmapsRef.current.levels = [];
      mipmapsRef.current.source = null;
      mipmapsRef.current.dirty = true;
      presentSourceRef.current = null;
      directLayerIdRef.current = null;
      lastCompositeMetaRef.current = null;
    };
  }, []);

  // Imperatively updates pan/zoom DOM + art + UI canvases with zero React re-renders during active gestures,
  // committing React state only once the gesture settles.
  const applyImperativeViewport = useCallback(
    (nextPan: Position, nextZoom: number, zoomChanged: boolean) => {
      panRef.current = nextPan;
      zoomRef.current = nextZoom;

      syncViewportDom();
      presentArtViewportRef.current();
      renderUIRef.current();

      if (zoomChanged) {
        pendingZoomCommitRef.current = true;
        setLiveZoom(nextZoom);
      }

      if (viewportCommitTimerRef.current !== null) {
        window.clearTimeout(viewportCommitTimerRef.current);
      }
      viewportCommitTimerRef.current = window.setTimeout(() => {
        viewportCommitTimerRef.current = null;
        const settledPan = panRef.current;
        const settledZoom = zoomRef.current;
        const shouldCommitZoom = pendingZoomCommitRef.current;
        pendingZoomCommitRef.current = false;

        setPan(settledPan);
        if (shouldCommitZoom) {
          setLocalZoom(settledZoom);
          lastCommittedZoomRef.current = settledZoom;
          onZoomRef.current(settledZoom);
          setLiveZoom(null);
        }
      }, 120);
    },
    [syncViewportDom]
  );

  const [startPos, setStartPos] = useState<Position | null>(null);
  const [polyPoints, setPolyPoints] = useState<Position[]>([]);

  const [activeTransformMode, setActiveTransformMode] = useState<'move' | 'rotate' | 'scale' | null>(null);

  const releaseTransformPreview = useCallback(() => {
    const tp = transformPreviewRef.current;
    if (tp) {
      if (presentSourceRef.current === tp.bgCanvas) {
        presentSourceRef.current = null;
      }
      if (mipmapsRef.current.source === tp.bgCanvas) {
        for (let i = 0; i < mipmapsRef.current.levels.length; i++) {
          releaseCanvas(mipmapsRef.current.levels[i].canvas);
        }
        mipmapsRef.current.levels = [];
        mipmapsRef.current.source = null;
        mipmapsRef.current.dirty = true;
      }
      releaseCanvas(tp.floatCanvas);
      releaseCanvas(tp.bgCanvas);
      transformPreviewRef.current = null;
    }
  }, []);

  const buildTransformPreview = useCallback(
    (sel: SelectionMask, box: { x: number; y: number; w: number; h: number }) => {
      releaseTransformPreview();
      const frame = frames[activeFrameIndex];
      const rawLayerData = frame?.layerData?.[activeLayerId];
      const layerData = resolveHydratedPixelGrid(rawLayerData);
      if (!layerData || box.w <= 0 || box.h <= 0) return;

      const paletteUint32 = getPackedPalette255(palette);
      const bx = box.x;
      const by = box.y;
      const bw = box.w;
      const bh = box.h;

      // Check for an already-uploaded GPU source (layer cache or still-open hydrated ImageBitmap)
      const cached = layerCanvasCacheRef.current.get(activeLayerId);
      const cacheHit =
        cached &&
        cached.lastWidth === width &&
        cached.lastHeight === height &&
        (cached.lastPixels === layerData || isHydratedReplacementFor(layerData, cached.lastPixels)) &&
        cached.lastColorMode === colorMode &&
        (colorMode !== 'indexed' || cached.lastPalette === palette);

      const seedBmp =
        !cacheHit && colorMode === 'rgba' ? getHydratedSeedBitmap(layerData) : null;
      const validSeedBmp =
        seedBmp && seedBmp.width === width && seedBmp.height === height ? seedBmp : null;
      const gpuSource: CanvasImageSource | null = cacheHit
        ? cached.canvas
        : validSeedBmp;

      // 1. Build tightly cropped floating selection canvas (box.w x box.h)
      const floatCanvas = document.createElement('canvas');
      floatCanvas.width = bw;
      floatCanvas.height = bh;
      const floatCtx = floatCanvas.getContext('2d');
      if (!floatCtx) return;

      // 2. Build background canvas (active layer with selected region punched out once)
      const bgCanvas = document.createElement('canvas');
      bgCanvas.width = width;
      bgCanvas.height = height;
      const bgCtx = bgCanvas.getContext('2d');
      if (!bgCtx) {
        releaseCanvas(floatCanvas);
        return;
      }

      if (gpuSource) {
        bgCtx.drawImage(gpuSource, 0, 0);
      } else {
        uploadPixelsToCanvas(bgCtx, layerData, width, height, colorMode, paletteUint32, () =>
          bgCtx.createImageData(width, height)
        );
      }

      if (sel.isRect) {
        // Fast GPU-to-GPU blit for rectangular selections (1ms even for 4K Select All!)
        floatCtx.drawImage(gpuSource || bgCanvas, bx, by, bw, bh, 0, 0, bw, bh);
        bgCtx.clearRect(bx, by, bw, bh);
      } else {
        // Build selection mask canvas once and apply both destination-in (float) & destination-out (bg)
        const maskCanvas = document.createElement('canvas');
        maskCanvas.width = bw;
        maskCanvas.height = bh;
        const maskCtx = maskCanvas.getContext('2d');
        if (maskCtx) {
          const maskImg = maskCtx.createImageData(bw, bh);
          const mask32 = new Uint32Array(maskImg.data.buffer);
          sel.forEachCoord((px, py) => {
            mask32[(py - by) * bw + (px - bx)] = 0xffffffff;
          });
          maskCtx.putImageData(maskImg, 0, 0);

          floatCtx.drawImage(gpuSource || bgCanvas, bx, by, bw, bh, 0, 0, bw, bh);
          floatCtx.globalCompositeOperation = 'destination-in';
          floatCtx.drawImage(maskCanvas, 0, 0);
          floatCtx.globalCompositeOperation = 'source-over';

          bgCtx.globalCompositeOperation = 'destination-out';
          bgCtx.drawImage(maskCanvas, bx, by);
          bgCtx.globalCompositeOperation = 'source-over';
        }
        releaseCanvas(maskCanvas);
      }

      transformPreviewRef.current = {
        layerId: activeLayerId,
        box,
        floatCanvas,
        bgCanvas,
        overlayOnPresentSource: false,
        effOpacity: 100,
      };
    },
    [frames, activeFrameIndex, activeLayerId, palette, colorMode, width, height, releaseTransformPreview]
  );

  const gestureState = useRef({
      startZoom: zoom,
      startDist: 0,
      startPan: { x: 0, y: 0 },
      startCenter: { x: 0, y: 0 }
  });
  
  const lastCenteredRef = useRef<string | null>(null);
  
  useLayoutEffect(() => {
    if (projectId) {
      if (lastCenteredRef.current !== projectId && containerSize.width > 0 && containerSize.height > 0) {
        const contentW = width * zoom;
        const contentH = height * zoom;
        const centeredPan = {
          x: (containerSize.width - contentW) / 2,
          y: (containerSize.height - contentH) / 2
        };
        panRef.current = centeredPan;
        zoomRef.current = zoom;
        setPan(centeredPan);
        syncViewportDom();
        lastCenteredRef.current = projectId;
      }
    }
  }, [projectId, width, height, zoom, containerSize, syncViewportDom]);

  const lastFitTriggerRef = useRef<number | undefined>(fitTrigger);
  useEffect(() => {
    if (fitTrigger === undefined || fitTrigger === lastFitTriggerRef.current) return;
    lastFitTriggerRef.current = fitTrigger;
    if (containerSize.width <= 0 || containerSize.height <= 0) return;
    const padding = 48;
    const availW = Math.max(64, containerSize.width - padding);
    const availH = Math.max(64, containerSize.height - padding);
    const rawZoom = Math.min(availW / Math.max(1, width), availH / Math.max(1, height));
    const fittedZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.floor(rawZoom * 10) / 10));
    const nextPan = {
      x: (containerSize.width - width * fittedZoom) / 2,
      y: (containerSize.height - height * fittedZoom) / 2,
    };
    if (viewportCommitTimerRef.current !== null) {
      window.clearTimeout(viewportCommitTimerRef.current);
      viewportCommitTimerRef.current = null;
    }
    pendingZoomCommitRef.current = false;
    panRef.current = nextPan;
    setPan(nextPan);
    zoomRef.current = fittedZoom;
    setLocalZoom(fittedZoom);
    lastCommittedZoomRef.current = fittedZoom;
    setLiveZoom(null);
    syncViewportDom();
    presentArtViewportRef.current();
    renderUIRef.current();
    onZoomRef.current(fittedZoom);
  }, [fitTrigger, containerSize, width, height, syncViewportDom]);

  const getPixelCoords = useCallback((clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return null;
    const rect = containerRectRef.current || el.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const curPan = panRef.current;
    const curZoom = zoomRef.current;
    
    const x = Math.floor((mx - curPan.x) / curZoom);
    const y = Math.floor((my - curPan.y) / curZoom);
    return { x, y };
  }, []);

  const updateCustomCursor = (clientX: number, clientY: number) => {
    mousePosRef.current = { x: clientX, y: clientY };
    if (cursorRef.current) {
      cursorRef.current.style.transform = `translate(${clientX}px, ${clientY}px)`;
    }
  };

  const getModifiers = (e: React.PointerEvent | React.MouseEvent | TouchEvent): Modifiers => {
    return {
      shift: (e as any).shiftKey || false,
      ctrl: (e as any).ctrlKey || false,
      alt: (e as any).altKey || false,
      meta: (e as any).metaKey || false,
    };
  };

  const getScreenCoords = useCallback((clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return null;
    const rect = containerRectRef.current || el.getBoundingClientRect();
    return {
      sx: clientX - rect.left,
      sy: clientY - rect.top,
    };
  }, []);

  const cropSnapTargets = useMemo(
    () => (cropSnapEnabled ? buildCropSnapTargets(width, height, cropContentBounds) : null),
    [cropSnapEnabled, width, height, cropContentBounds]
  );

  const handlePointerDown = (clientX: number, clientY: number, modifiers: Modifiers, button: number = 0) => {
    if (button !== 0 && button !== -1) return; // Support touch (-1 usually or treat as 0)
    refreshContainerRect();
    
    const coords = getPixelCoords(clientX, clientY);
    if (!coords) return;
    const { x, y } = coords;

    // Interactive Crop Tool pointer handling
    if (tool === 'crop' && cropRect) {
      const screen = getScreenCoords(clientX, clientY);
      if (!screen) return;
      const curPan = panRef.current;
      const curZoom = zoomRef.current;
      const isTouch = button === -1;
      const handle = hitTestCropHandle(
        screen.sx,
        screen.sy,
        cropRect,
        curPan.x,
        curPan.y,
        curZoom,
        isTouch
      );
      const floatX = (screen.sx - curPan.x) / curZoom;
      const floatY = (screen.sy - curPan.y) / curZoom;

      cropDragRef.current = {
        handle,
        startFloatX: floatX,
        startFloatY: floatY,
        startPixelX: Math.round(floatX),
        startPixelY: Math.round(floatY),
        initialRect: { ...cropRect },
        currentRect: handle === 'new' ? { x, y, w: 1, h: 1 } : { ...cropRect },
        guides: [],
      };
      cropHoverHandleRef.current = handle;
      setCropHoverHandle(handle);
      setIsCropDragging(true);
      scheduleRenderUI();
      return;
    }

    if (tool === 'move' && selectionMask && selectionBoundingBox) {
        const box = selectionBoundingBox;
        
        // Rotation Handle Check
        const rotHandleX = box.x + box.w / 2;
        const rotHandleY = box.y - 2;
        if (Math.hypot(x - rotHandleX, y - rotHandleY) < 1.8) {
            buildTransformPreview(selectionMask, box);
            transformDragRef.current = {
              mode: 'rotate',
              moveStart: { x, y },
              moveOffset: { x: 0, y: 0 },
              rotationPivot: { x: box.x + box.w / 2, y: box.y + box.h / 2 },
              rotationAngle: 0,
              scaleHandle: -1,
              initialBox: { ...box },
              currentBox: { ...box },
            };
            setActiveTransformMode('rotate');
            return;
        }

        // Scale Handle Check
        const handles = [
            {x: box.x, y: box.y}, // 0: TL
            {x: box.x + box.w/2, y: box.y}, // 1: TC
            {x: box.x + box.w, y: box.y}, // 2: TR
            {x: box.x + box.w, y: box.y + box.h/2}, // 3: RC
            {x: box.x + box.w, y: box.y + box.h}, // 4: BR
            {x: box.x + box.w/2, y: box.y + box.h}, // 5: BC
            {x: box.x, y: box.y + box.h}, // 6: BL
            {x: box.x, y: box.y + box.h/2} // 7: LC
        ];

        for (let i = 0; i < handles.length; i++) {
            if (Math.hypot(x - handles[i].x, y - handles[i].y) < 1.5) {
                buildTransformPreview(selectionMask, box);
                transformDragRef.current = {
                  mode: 'scale',
                  moveStart: { x, y },
                  moveOffset: { x: 0, y: 0 },
                  rotationPivot: { x: box.x + box.w / 2, y: box.y + box.h / 2 },
                  rotationAngle: 0,
                  scaleHandle: i,
                  initialBox: { ...box },
                  currentBox: { ...box },
                };
                setActiveTransformMode('scale');
                return;
            }
        }
    }

    if (tool === 'move' && selectionMask && selectionBoundingBox && x >= 0 && x < width && y >= 0 && y < height && selectionMask.has(getIndex(x, y, width))) {
      const box = selectionBoundingBox;
      buildTransformPreview(selectionMask, box);
      transformDragRef.current = {
        mode: 'move',
        moveStart: { x, y },
        moveOffset: { x: 0, y: 0 },
        rotationPivot: { x: box.x + box.w / 2, y: box.y + box.h / 2 },
        rotationAngle: 0,
        scaleHandle: -1,
        initialBox: { ...box },
        currentBox: { ...box },
      };
      setActiveTransformMode('move');
      return;
    }

    if (tool === 'poly-lasso-select') {
      setPolyPoints(prev => [...prev, { x, y }]);
      return;
    }

    if (['rect-select', 'ellipse-select', 'lasso-select'].includes(tool)) {
      setIsDrawing(true);
      const pos = { x, y };
      setStartPos(pos);
      callbacks.current.onDrawStart(pos, modifiers);
      if (tool === 'lasso-select') setPolyPoints([pos]);
      return;
    }

    if (tool === 'magic-wand') {
      if (x < 0 || x >= width || y < 0 || y >= height) return;
      const frame = frames[activeFrameIndex];
      if (frame) {
        const layerData = resolveHydratedPixelGrid(frame.layerData[activeLayerId]) ?? undefined;
        const newSel = getWandSelection(layerData, x, y, width, height, fillContiguous);
        combineSelection(newSel);
      }
      return;
    }

    if (x >= 0 && x < width && y >= 0 && y < height) {
      setIsDrawing(true);
      callbacks.current.onDrawStart({x, y}, modifiers);
      callbacks.current.onDraw(x, y, modifiers);
    }
  };

  const scheduleRenderUI = useCallback(() => {
    if (uiRafIdRef.current !== null) return;
    uiRafIdRef.current = requestAnimationFrame(() => {
      uiRafIdRef.current = null;
      renderUIRef.current();
    });
  }, []);

  const scheduleTransformRepaint = useCallback(() => {
    if (transformRafIdRef.current !== null) return;
    transformRafIdRef.current = requestAnimationFrame(() => {
      transformRafIdRef.current = null;
      presentArtViewportRef.current();
      renderUIRef.current();
    });
  }, []);

  useEffect(() => {
    return () => {
      if (uiRafIdRef.current !== null) {
        cancelAnimationFrame(uiRafIdRef.current);
        uiRafIdRef.current = null;
      }
      if (transformRafIdRef.current !== null) {
        cancelAnimationFrame(transformRafIdRef.current);
        transformRafIdRef.current = null;
      }
    };
  }, []);

  const handlePointerMove = (clientX: number, clientY: number, modifiers: Modifiers) => {
    updateCustomCursor(clientX, clientY);
    const coords = getPixelCoords(clientX, clientY);
    const activeDrag = transformDragRef.current;
    
    // Update cursor ref and schedule UI overlay repaint without triggering a React re-render
    const lastReported = lastReportedCoordsRef.current;
    if (!lastReported || !coords || lastReported.x !== coords.x || lastReported.y !== coords.y) {
      lastReportedCoordsRef.current = coords;
      cursorPosRef.current = coords;
      if (!activeDrag) {
        scheduleRenderUI();
      }
      if (onMousePosUpdate) onMousePosUpdate(coords);
    }
    if (!coords) return;
    const { x, y } = coords;

    // Interactive Crop Tool drag & hover cursor
    if (tool === 'crop' && cropRect) {
      const screen = getScreenCoords(clientX, clientY);
      const cDrag = cropDragRef.current;
      if (cDrag && screen) {
        const curPan = panRef.current;
        const curZoom = zoomRef.current;
        const floatX = (screen.sx - curPan.x) / curZoom;
        const floatY = (screen.sy - curPan.y) / curZoom;
        const presetRatio = getAspectRatioValue(cropAspectPreset, width, height);
        const snapThresholdPx = cropSnapEnabled && !modifiers.ctrl && !modifiers.meta
          ? Math.max(0.5, 7 / Math.max(0.25, curZoom))
          : 0;

        let nextRect: CropRect;
        let guides: CropSnapGuide[] = [];

        if (cDrag.handle === 'new') {
          const sx = cDrag.startPixelX;
          const sy = cDrag.startPixelY;
          let ex = Math.round(floatX);
          let ey = Math.round(floatY);

          if (cropSnapTargets && snapThresholdPx > 0) {
            for (const t of cropSnapTargets.x) {
              if (Math.abs(ex - t.pos) <= snapThresholdPx) {
                ex = t.pos;
                guides.push({ axis: 'x', pos: t.pos, kind: t.kind });
                break;
              }
            }
            for (const t of cropSnapTargets.y) {
              if (Math.abs(ey - t.pos) <= snapThresholdPx) {
                ey = t.pos;
                guides.push({ axis: 'y', pos: t.pos, kind: t.kind });
                break;
              }
            }
          }

          let dxNew = ex - sx;
          let dyNew = ey - sy;
          const activeRatio = presetRatio ?? (modifiers.shift ? 1 : null);
          if (activeRatio !== null && activeRatio > 0) {
            const absW = Math.max(1, Math.abs(dxNew));
            const absH = Math.max(1, Math.abs(dyNew));
            if (absW / absH > activeRatio) {
              dyNew = Math.round(absW / activeRatio) * (dyNew < 0 ? -1 : 1);
            } else {
              dxNew = Math.round(absH * activeRatio) * (dxNew < 0 ? -1 : 1);
            }
          }

          if (modifiers.alt) {
            const halfW = Math.max(1, Math.abs(dxNew));
            const halfH = Math.max(1, Math.abs(dyNew));
            nextRect = clampCropRect({
              x: sx - halfW,
              y: sy - halfH,
              w: halfW * 2,
              h: halfH * 2,
            });
          } else {
            const rx = Math.min(sx, sx + dxNew);
            const ry = Math.min(sy, sy + dyNew);
            const rw = Math.max(1, Math.abs(dxNew));
            const rh = Math.max(1, Math.abs(dyNew));
            nextRect = clampCropRect({ x: rx, y: ry, w: rw, h: rh });
          }
        } else {
          const dx = Math.round(floatX - cDrag.startFloatX);
          const dy = Math.round(floatY - cDrag.startFloatY);
          const lockedRatio =
            presetRatio ??
            (modifiers.shift && cDrag.handle !== 'move'
              ? cDrag.initialRect.w / Math.max(1, cDrag.initialRect.h)
              : null);

          const res = applyCropDrag(cDrag.initialRect, {
            handle: cDrag.handle,
            dx,
            dy,
            aspectRatio: lockedRatio,
            symmetric: modifiers.alt,
            constrainAxis: modifiers.shift && cDrag.handle === 'move',
            snapTargets: cropSnapTargets,
            snapThreshold: snapThresholdPx,
          });
          nextRect = res.rect;
          guides = res.guides;
        }

        const changed = !isSameCropRect(cDrag.currentRect, nextRect);
        cDrag.currentRect = nextRect;
        cDrag.guides = guides;
        scheduleRenderUI();
        if (changed) {
          onCropRectChange?.(nextRect);
        }
        return;
      }

      if (screen) {
        const nextHover = hitTestCropHandle(
          screen.sx,
          screen.sy,
          cropRect,
          panRef.current.x,
          panRef.current.y,
          zoomRef.current,
          false
        );
        if (cropHoverHandleRef.current !== nextHover) {
          cropHoverHandleRef.current = nextHover;
          setCropHoverHandle(nextHover);
          scheduleRenderUI();
        }
      }
      return;
    }

    // Zero-React-render transform drag (Move / Rotate / Scale) via ref + RAF viewport blit
    if (activeDrag) {
      if (activeDrag.mode === 'scale') {
        const initBox = activeDrag.initialBox;
        const newBox = { ...initBox };
        const dx = x - activeDrag.moveStart.x;
        const dy = y - activeDrag.moveStart.y;
        const handle = activeDrag.scaleHandle;

        switch (handle) {
            case 0: // TL
                newBox.x += dx; newBox.y += dy; newBox.w -= dx; newBox.h -= dy; break;
            case 1: // TC
                newBox.y += dy; newBox.h -= dy; break;
            case 2: // TR
                newBox.y += dy; newBox.w += dx; newBox.h -= dy; break;
            case 3: // RC
                newBox.w += dx; break;
            case 4: // BR
                newBox.w += dx; newBox.h += dy; break;
            case 5: // BC
                newBox.h += dy; break;
            case 6: // BL
                newBox.x += dx; newBox.w -= dx; newBox.h += dy; break;
            case 7: // LC
                newBox.x += dx; newBox.w -= dx; break;
        }

        if (modifiers.shift) {
            const ratio = initBox.w / initBox.h;
            if (handle === 3 || handle === 7) newBox.h = newBox.w / ratio;
            else if (handle === 1 || handle === 5) newBox.w = newBox.h * ratio;
            else {
                const currentRatio = newBox.w / newBox.h;
                if (currentRatio > ratio) newBox.w = newBox.h * ratio;
                else newBox.h = newBox.w / ratio;
            }
        }
        
        if (newBox.w < 1) newBox.w = 1;
        if (newBox.h < 1) newBox.h = 1;
        activeDrag.currentBox = newBox;
        scheduleTransformRepaint();
        return;
      }

      if (activeDrag.mode === 'rotate') {
        activeDrag.rotationAngle =
          Math.atan2(y - activeDrag.rotationPivot.y, x - activeDrag.rotationPivot.x) + Math.PI / 2;
        scheduleTransformRepaint();
        return;
      }

      if (activeDrag.mode === 'move') {
        activeDrag.moveOffset = { x: x - activeDrag.moveStart.x, y: y - activeDrag.moveStart.y };
        scheduleTransformRepaint();
        return;
      }
    }

    if (isDrawing) {
      if (tool === 'lasso-select') {
        setPolyPoints(prev => [...prev, { x, y }]);
      } else if (['rect-select', 'ellipse-select'].includes(tool)) {
      } else if (['line', 'rect', 'filled-rect', 'ellipse', 'filled-ellipse'].includes(tool)) {
        const cx = Math.max(0, Math.min(width - 1, x));
        const cy = Math.max(0, Math.min(height - 1, y));
        callbacks.current.onDraw(cx, cy, modifiers);
      } else if (['pencil', 'eraser', 'smudge', 'blur', 'sharpen', 'color-replace'].includes(tool)) {
        if (x >= 0 && x < width && y >= 0 && y < height) {
          callbacks.current.onDraw(x, y, modifiers);
        }
      }
    }
  };

  const handlePointerUp = () => {
    const cDrag = cropDragRef.current;
    if (cDrag) {
      cropDragRef.current = null;
      setIsCropDragging(false);
      // If user single-clicked outside without dragging, keep initial rect instead of collapsing to 1x1
      if (
        cDrag.handle === 'new' &&
        cDrag.currentRect.w <= 1 &&
        cDrag.currentRect.h <= 1
      ) {
        onCropRectChange?.(cDrag.initialRect);
      } else {
        onCropRectChange?.(cDrag.currentRect);
      }
      scheduleRenderUI();
      return;
    }

    const activeDrag = transformDragRef.current;
    if (activeDrag && selectionMask) {
      if (transformRafIdRef.current !== null) {
        cancelAnimationFrame(transformRafIdRef.current);
        transformRafIdRef.current = null;
      }
      transformDragRef.current = null;

      if (activeDrag.mode === 'scale') {
        onScalePixels(selectionMask, activeDrag.initialBox, activeDrag.currentBox);
      } else if (activeDrag.mode === 'rotate') {
        onRotatePixels(selectionMask, activeDrag.rotationAngle, activeDrag.rotationPivot);
      } else if (activeDrag.mode === 'move') {
        if (activeDrag.moveOffset.x !== 0 || activeDrag.moveOffset.y !== 0) {
          onMovePixels(selectionMask, activeDrag.moveOffset);
        }
      }
      releaseTransformPreview();
      setActiveTransformMode(null);
      return;
    }

    if (tool === 'poly-lasso-select') return;

    if (isDrawing) {
      if (['rect-select', 'ellipse-select', 'lasso-select'].includes(tool) && startPos) {
         const cp = cursorPosRef.current || startPos;
         let newSel = SelectionMask.empty(width, height);
         const clamp = (val: number, max: number) => Math.max(0, Math.min(max - 1, val));
         const sx = clamp(startPos.x, width);
         const sy = clamp(startPos.y, height);
         const cx = clamp(cp.x, width);
         const cy = clamp(cp.y, height);

         if (tool === 'rect-select') newSel = getRectSelection(sx, sy, cx, cy, width, height);
         else if (tool === 'ellipse-select') newSel = getEllipseSelection(sx, sy, cx, cy, width, height);
         else if (tool === 'lasso-select') newSel = getPolygonSelection(polyPoints.length > 0 ? polyPoints : [startPos], width, height);
         combineSelection(newSel);
      }
      setIsDrawing(false);
      setStartPos(null);
      setPolyPoints([]);
      callbacks.current.onDrawEnd();
    }
  };

  const combineSelection = (newSelection: SelectionMask) => {
    let finalSel: SelectionMask;
    const current = selectionMask;
    switch (selectionMode) {
      case 'replace':
        finalSel = newSelection;
        break;
      case 'add':
        finalSel = current ? current.union(newSelection) : newSelection;
        break;
      case 'subtract':
        finalSel = current ? current.subtract(newSelection) : SelectionMask.empty(width, height);
        break;
      case 'intersect':
        finalSel = current ? current.intersect(newSelection) : SelectionMask.empty(width, height);
        break;
    }
    onSelectionUpdate(finalSel.size > 0 ? finalSel : null);
  };

  const pointerHandlersRef = useRef({ handlePointerDown, handlePointerMove, handlePointerUp, isDrawing });
  useLayoutEffect(() => {
    pointerHandlersRef.current = { handlePointerDown, handlePointerMove, handlePointerUp, isDrawing };
  });

  // Allow dragging crop handles smoothly even if pointer leaves the canvas container
  useEffect(() => {
    if (!isCropDragging) return;
    const onWinMove = (e: MouseEvent) => {
      pointerHandlersRef.current.handlePointerMove(e.clientX, e.clientY, {
        shift: e.shiftKey,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        meta: e.metaKey,
      });
    };
    const onWinUp = () => {
      pointerHandlersRef.current.handlePointerUp();
    };
    window.addEventListener('mousemove', onWinMove);
    window.addEventListener('mouseup', onWinUp);
    return () => {
      window.removeEventListener('mousemove', onWinMove);
      window.removeEventListener('mouseup', onWinUp);
    };
  }, [isCropDragging]);

  const handleWheel = useCallback((e: WheelEvent) => {
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;

    const pending = pendingWheelRef.current;
    const scale = e.deltaMode === 1 ? 33 : 1;
    if (e.ctrlKey) {
      pending.hasZoom = true;
      pending.zoomDelta += e.deltaY * scale;
      pending.clientX = e.clientX;
      pending.clientY = e.clientY;
    } else {
      pending.panDx += e.deltaX * scale;
      pending.panDy += e.deltaY * scale;
    }

    if (wheelRafIdRef.current !== null) return;

    wheelRafIdRef.current = requestAnimationFrame(() => {
      wheelRafIdRef.current = null;
      const curContainer = containerRef.current;
      if (!curContainer) return;

      const batch = pendingWheelRef.current;
      const panDx = batch.panDx;
      const panDy = batch.panDy;
      const hasZoom = batch.hasZoom;
      const zoomDelta = batch.zoomDelta;
      const clientX = batch.clientX;
      const clientY = batch.clientY;
      batch.panDx = 0;
      batch.panDy = 0;
      batch.zoomDelta = 0;
      batch.hasZoom = false;

      if (hasZoom) {
        const currentPan = panRef.current;
        const currentZoom = zoomRef.current;
        const rect = containerRectRef.current || curContainer.getBoundingClientRect();
        const mx = clientX - rect.left;
        const my = clientY - rect.top;
        const cx = mx - currentPan.x;
        const cy = my - currentPan.y;
        const ZOOM_SPEED = 0.006;
        const newZoom = Math.min(Math.max(currentZoom * Math.exp(-zoomDelta * ZOOM_SPEED), MIN_ZOOM), MAX_ZOOM);
        const newPanX = mx - (cx / currentZoom) * newZoom - panDx;
        const newPanY = my - (cy / currentZoom) * newZoom - panDy;
        applyImperativeViewport({ x: newPanX, y: newPanY }, newZoom, true);
      } else if (panDx !== 0 || panDy !== 0) {
        const prevPan = panRef.current;
        applyImperativeViewport({ x: prevPan.x - panDx, y: prevPan.y - panDy }, zoomRef.current, false);
      }
    });
  }, [applyImperativeViewport]);

  const handleTouchStart = useCallback((e: TouchEvent) => {
     if (e.target instanceof Element && e.target.closest('[data-canvas-ui]')) return;
     // Cancel any pending draw trigger
     if (touchTimeoutRef.current) {
         window.clearTimeout(touchTimeoutRef.current);
         touchTimeoutRef.current = null;
     }

     if (e.touches.length >= 2) {
         e.preventDefault();
         
         // Abort any current single-finger drawing action immediately
         if (pointerHandlersRef.current.isDrawing) {
            setIsDrawing(false);
            callbacks.current.onDrawEnd();
         }

         const t1 = e.touches[0];
         const t2 = e.touches[1];
         const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
         const cx = (t1.clientX + t2.clientX) / 2;
         const cy = (t1.clientY + t2.clientY) / 2;
         gestureState.current = { startZoom: zoomRef.current, startDist: dist, startPan: { ...panRef.current }, startCenter: { x: cx, y: cy } };
     } else if (e.touches.length === 1) {
         e.preventDefault();
         const t = e.touches[0];
         
         // Add a small delay (45ms) to single-finger touch down.
         // This is often enough for the hardware to report a second finger if it's a pinch.
         touchTimeoutRef.current = window.setTimeout(() => {
             pointerHandlersRef.current.handlePointerDown(t.clientX, t.clientY, { shift: false, ctrl: false, alt: false, meta: false }, -1);
             touchTimeoutRef.current = null;
         }, 45);
     }
  }, []);

  const handleTouchMove = useCallback((e: TouchEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-canvas-ui]')) return;
      if (e.touches.length >= 2) {
         e.preventDefault();
         
         // If a second finger lands, cancel the pending draw trigger if it hasn't fired yet
         if (touchTimeoutRef.current) {
            window.clearTimeout(touchTimeoutRef.current);
            touchTimeoutRef.current = null;
         }

         const t1 = e.touches[0];
         const t2 = e.touches[1];
         const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
         const cx = (t1.clientX + t2.clientX) / 2;
         const cy = (t1.clientY + t2.clientY) / 2;
         const { startZoom, startDist, startPan, startCenter } = gestureState.current;
         const scaleFactor = dist / Math.max(1, startDist);
         const newZoom = Math.min(Math.max(startZoom * scaleFactor, MIN_ZOOM), MAX_ZOOM);
         const dx = cx - startCenter.x;
         const dy = cy - startCenter.y;
         const rect = containerRectRef.current || containerRef.current!.getBoundingClientRect();
         const mx = startCenter.x - rect.left;
         const my = startCenter.y - rect.top;
         const canvasX = mx - startPan.x;
         const canvasY = my - startPan.y;
         const newPanX = mx - (canvasX / startZoom) * newZoom + dx;
         const newPanY = my - (canvasY / startZoom) * newZoom + dy;

         pendingTouchViewportRef.current = { pan: { x: newPanX, y: newPanY }, zoom: newZoom };
         if (touchRafIdRef.current === null) {
           touchRafIdRef.current = requestAnimationFrame(() => {
             touchRafIdRef.current = null;
             const pending = pendingTouchViewportRef.current;
             if (!pending) return;
             pendingTouchViewportRef.current = null;
             applyImperativeViewport(pending.pan, pending.zoom, true);
           });
         }
      } else if (e.touches.length === 1) {
          // Only move if we aren't waiting for a potential second finger
          if (!touchTimeoutRef.current) {
             e.preventDefault();
             pointerHandlersRef.current.handlePointerMove(e.touches[0].clientX, e.touches[0].clientY, { shift: false, ctrl: false, alt: false, meta: false });
          }
      }
  }, [applyImperativeViewport]);

  const handleTouchEnd = useCallback((e: TouchEvent) => {
    if (e.target instanceof Element && e.target.closest('[data-canvas-ui]')) return;
    if (touchTimeoutRef.current) {
        window.clearTimeout(touchTimeoutRef.current);
        touchTimeoutRef.current = null;
    }
    if (e.touches.length === 0) {
        pointerHandlersRef.current.handlePointerUp(); 
    }
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.addEventListener('wheel', handleWheel, { passive: false });
    container.addEventListener('touchstart', handleTouchStart, { passive: false });
    container.addEventListener('touchmove', handleTouchMove, { passive: false });
    container.addEventListener('touchend', handleTouchEnd);
    return () => {
        container.removeEventListener('wheel', handleWheel);
        container.removeEventListener('touchstart', handleTouchStart);
        container.removeEventListener('touchmove', handleTouchMove);
        container.removeEventListener('touchend', handleTouchEnd);
    };
  }, [handleWheel, handleTouchStart, handleTouchMove, handleTouchEnd]);

  const releaseMipmaps = useCallback(() => {
    const mip = mipmapsRef.current;
    for (let i = 0; i < mip.levels.length; i++) {
      releaseCanvas(mip.levels[i].canvas);
    }
    mip.levels = [];
    mip.source = null;
    mip.width = 0;
    mip.height = 0;
    mip.dirty = true;
  }, []);

  const invalidateMipmaps = useCallback(
    (source: CanvasImageSource | null, w: number, h: number, dirtyRect?: PixelDirtyRect | null) => {
      const mip = mipmapsRef.current;
      if (
        dirtyRect &&
        source &&
        !mip.dirty &&
        mip.source === source &&
        mip.width === w &&
        mip.height === h &&
        mip.levels.length > 0
      ) {
        // Incrementally update only the affected sub-rect across existing mip levels
        let prevSource: CanvasImageSource = source;
        let prevW = w;
        let prevH = h;
        let rx0 = Math.max(0, dirtyRect.x - 1);
        let ry0 = Math.max(0, dirtyRect.y - 1);
        let rx1 = Math.min(w, dirtyRect.x + dirtyRect.w + 1);
        let ry1 = Math.min(h, dirtyRect.y + dirtyRect.h + 1);

        for (let i = 0; i < mip.levels.length; i++) {
          const lvl = mip.levels[i];
          const ctx = lvl.canvas.getContext('2d');
          if (!ctx) {
            mip.dirty = true;
            return;
          }
          const scaleX = lvl.width / prevW;
          const scaleY = lvl.height / prevH;
          const dx0 = Math.max(0, Math.floor(rx0 * scaleX) - 1);
          const dy0 = Math.max(0, Math.floor(ry0 * scaleY) - 1);
          const dx1 = Math.min(lvl.width, Math.ceil(rx1 * scaleX) + 1);
          const dy1 = Math.min(lvl.height, Math.ceil(ry1 * scaleY) + 1);
          const dw = dx1 - dx0;
          const dh = dy1 - dy0;
          if (dw <= 0 || dh <= 0) break;

          const sx0 = (dx0 / lvl.width) * prevW;
          const sy0 = (dy0 / lvl.height) * prevH;
          const sw = (dw / lvl.width) * prevW;
          const sh = (dh / lvl.height) * prevH;

          ctx.clearRect(dx0, dy0, dw, dh);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'medium';
          ctx.drawImage(prevSource, sx0, sy0, sw, sh, dx0, dy0, dw, dh);

          prevSource = lvl.canvas;
          prevW = lvl.width;
          prevH = lvl.height;
          rx0 = dx0;
          ry0 = dy0;
          rx1 = dx1;
          ry1 = dy1;
        }
        return;
      }

      mip.source = source;
      mip.dirty = true;
    },
    []
  );

  const getMipmapForZoom = useCallback(
    (source: CanvasImageSource, w: number, h: number, curZoom: number): MipmapLevel | null => {
      if (curZoom > 0.5 || w * h < MIPMAP_MIN_PIXELS) return null;

      const mip = mipmapsRef.current;
      if (mip.dirty || mip.source !== source || mip.width !== w || mip.height !== h) {
        for (let i = 0; i < mip.levels.length; i++) {
          releaseCanvas(mip.levels[i].canvas);
        }
        mip.levels = [];
        mip.source = source;
        mip.width = w;
        mip.height = h;
        mip.dirty = false;
      }

      // Lazily build mip levels only down to the level needed for curZoom
      while (mip.levels.length < MIPMAP_MAX_LEVELS) {
        const lastLevel = mip.levels.length > 0 ? mip.levels[mip.levels.length - 1] : null;
        if (lastLevel && lastLevel.scale <= curZoom) break;

        const prevSource: CanvasImageSource = lastLevel ? lastLevel.canvas : source;
        const prevW = lastLevel ? lastLevel.width : w;
        const prevH = lastLevel ? lastLevel.height : h;
        if (prevW <= 256 && prevH <= 256) break;

        const nextW = Math.max(1, Math.round(prevW / 2));
        const nextH = Math.max(1, Math.round(prevH / 2));
        const nextScale = nextW / w;

        const c = document.createElement('canvas');
        c.width = nextW;
        c.height = nextH;
        const cCtx = c.getContext('2d');
        if (!cCtx) break;
        cCtx.imageSmoothingEnabled = true;
        cCtx.imageSmoothingQuality = 'medium';
        cCtx.drawImage(prevSource, 0, 0, nextW, nextH);

        mip.levels.push({ canvas: c, scale: nextScale, width: nextW, height: nextH });
        if (nextScale <= curZoom) break;
      }

      if (mip.levels.length === 0) return null;
      // Pick the smallest mip level whose scale >= curZoom (or the lowest level available)
      let chosen = mip.levels[0];
      for (let i = 0; i < mip.levels.length; i++) {
        if (mip.levels[i].scale >= curZoom) {
          chosen = mip.levels[i];
        } else {
          break;
        }
      }
      return chosen;
    },
    []
  );

  // Present the active art source (direct single-layer canvas/ImageBitmap, composited offscreen,
  // or viewport-direct multi-layer composite during live opacity/transform drags) onto artCanvasRef.
  const presentArtViewport = useCallback(() => {
    const canvas = artCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const { width: w, height: h, tiled: isTiled } = liveStateRef.current;
    const dprNow = window.devicePixelRatio || 1;
    const vw = canvas.width / dprNow;
    const vh = canvas.height / dprNow;
    if (vw <= 0 || vh <= 0 || w <= 0 || h <= 0) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const curPan = panRef.current;
    const curZoom = zoomRef.current;
    const tp = transformPreviewRef.current;
    const drag = transformDragRef.current;

    const drawTransformFloat = (
      targetCtx: CanvasRenderingContext2D,
      preview: TransformPreviewCache,
      dragState: TransformDragState,
      offsetX: number,
      offsetY: number
    ) => {
      if (dragState.mode === 'scale') {
        targetCtx.drawImage(
          preview.floatCanvas,
          offsetX + dragState.currentBox.x * curZoom,
          offsetY + dragState.currentBox.y * curZoom,
          dragState.currentBox.w * curZoom,
          dragState.currentBox.h * curZoom
        );
      } else if (dragState.mode === 'rotate') {
        targetCtx.save();
        targetCtx.translate(
          offsetX + dragState.rotationPivot.x * curZoom,
          offsetY + dragState.rotationPivot.y * curZoom
        );
        targetCtx.rotate(dragState.rotationAngle);
        targetCtx.drawImage(
          preview.floatCanvas,
          (preview.box.x - dragState.rotationPivot.x) * curZoom,
          (preview.box.y - dragState.rotationPivot.y) * curZoom,
          preview.box.w * curZoom,
          preview.box.h * curZoom
        );
        targetCtx.restore();
      } else {
        targetCtx.drawImage(
          preview.floatCanvas,
          offsetX + (preview.box.x + dragState.moveOffset.x) * curZoom,
          offsetY + (preview.box.y + dragState.moveOffset.y) * curZoom,
          preview.box.w * curZoom,
          preview.box.h * curZoom
        );
      }
    };

    ctx.setTransform(dprNow, 0, 0, dprNow, 0, 0);
    ctx.imageSmoothingEnabled = curZoom < 1;

    // Viewport-direct multi-layer composite path:
    // Used during live multi-layer opacity drags OR transform drags under upper layers / blend modes.
    // Composites ONLY the visible viewport pixels directly to artCanvasRef (zero 4K offscreen/mipmap churn!).
    const useViewportMultiLayer =
      liveOpacityViewportModeRef.current ||
      (tp !== null && drag !== null && !tp.overlayOnPresentSource);

    if (useViewportMultiLayer) {
      const { layers: curLayers, frames: curFrames, activeFrameIndex: curFrameIdx } = liveStateRef.current;
      const curFrame = curFrames[curFrameIdx];
      if (!curFrame) return;

      const parentMap = getLayerParentMap(curLayers);
      const liveOp = liveLayerOpacityRef.current;
      const hasOnion =
        onionSkinValidRef.current &&
        onionSkinCanvasRef.current !== null &&
        onionSkinCanvasRef.current.width === w &&
        onionSkinCanvasRef.current.height === h;

      const drawViewportMultiLayerInstance = (offsetX: number, offsetY: number, tileAlpha: number) => {
        const sx0 = Math.max(0, Math.floor(-offsetX / curZoom));
        const sy0 = Math.max(0, Math.floor(-offsetY / curZoom));
        const sx1 = Math.min(w, Math.ceil((vw - offsetX) / curZoom));
        const sy1 = Math.min(h, Math.ceil((vh - offsetY) / curZoom));
        if (sx1 <= sx0 || sy1 <= sy0) return;

        const sw = sx1 - sx0;
        const sh = sy1 - sy0;
        const dx = offsetX + sx0 * curZoom;
        const dy = offsetY + sy0 * curZoom;
        const dw = sw * curZoom;
        const dh = sh * curZoom;

        ctx.save();
        ctx.beginPath();
        ctx.rect(offsetX, offsetY, w * curZoom, h * curZoom);
        ctx.clip();

        if (hasOnion && onionSkinCanvasRef.current) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = tileAlpha * (80 / 255);
          ctx.drawImage(onionSkinCanvasRef.current, sx0, sy0, sw, sh, dx, dy, dw, dh);
        }

        for (let i = 0; i < curLayers.length; i++) {
          const layer = curLayers[i];
          if (layer.type === 'group') continue;
          if (!isLayerVisible(layer, curLayers, parentMap)) continue;
          const effOpacity = getLiveEffectiveLayerOpacity(layer, curLayers, parentMap, liveOp);
          if (effOpacity <= 0) continue;

          const compositeOp = getCompositeOp(layer.blendMode);
          if (tp && drag && layer.id === tp.layerId) {
            ctx.globalCompositeOperation = compositeOp;
            ctx.globalAlpha = tileAlpha * (effOpacity / 100);
            ctx.drawImage(tp.bgCanvas, sx0, sy0, sw, sh, dx, dy, dw, dh);
            drawTransformFloat(ctx, tp, drag, offsetX, offsetY);
            continue;
          }

          const pixels = curFrame.layerData[layer.id];
          if (!pixels) continue;
          const pendingBmp = getPendingLayerBitmap(pixels);
          let drawSrc: CanvasImageSource | null =
            pendingBmp && pendingBmp.bitmap.width === w && pendingBmp.bitmap.height === h
              ? pendingBmp.bitmap
              : null;
          if (!drawSrc) {
            const cached = layerCanvasCacheRef.current.get(layer.id);
            if (cached && cached.lastWidth === w && cached.lastHeight === h) {
              drawSrc = cached.canvas;
            }
          }
          if (!drawSrc) continue;

          ctx.globalCompositeOperation = compositeOp;
          ctx.globalAlpha = tileAlpha * (effOpacity / 100);
          ctx.drawImage(drawSrc, sx0, sy0, sw, sh, dx, dy, dw, dh);
        }

        ctx.restore();
      };

      if (isTiled) {
        const tileW = w * curZoom;
        const tileH = h * curZoom;
        for (let i = 0; i < TILE_OFFSETS.length; i++) {
          const { tx, ty } = TILE_OFFSETS[i];
          drawViewportMultiLayerInstance(curPan.x + tx * tileW, curPan.y + ty * tileH, 0.4);
        }
      }
      drawViewportMultiLayerInstance(curPan.x, curPan.y, 1);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      return;
    }

    const source = presentSourceRef.current;
    const baseAlpha = presentSourceAlphaRef.current;
    if (!source || baseAlpha <= 0) return;

    const mipLevel = getMipmapForZoom(source, w, h, curZoom);
    const drawSource: CanvasImageSource = mipLevel ? mipLevel.canvas : source;
    const srcScaleX = mipLevel ? mipLevel.width / w : 1;
    const srcScaleY = mipLevel ? mipLevel.height / h : 1;
    const maxSrcW = mipLevel ? mipLevel.width : w;
    const maxSrcH = mipLevel ? mipLevel.height : h;
    const overlayTransform = tp !== null && drag !== null && tp.overlayOnPresentSource && tp.effOpacity > 0;

    const drawClippedInstance = (offsetX: number, offsetY: number, alpha: number) => {
      const sx0 = Math.max(0, Math.floor(-offsetX / curZoom));
      const sy0 = Math.max(0, Math.floor(-offsetY / curZoom));
      const sx1 = Math.min(w, Math.ceil((vw - offsetX) / curZoom));
      const sy1 = Math.min(h, Math.ceil((vh - offsetY) / curZoom));
      if (sx1 <= sx0 || sy1 <= sy0) return;

      const sw = sx1 - sx0;
      const sh = sy1 - sy0;
      const dx = offsetX + sx0 * curZoom;
      const dy = offsetY + sy0 * curZoom;
      const dw = sw * curZoom;
      const dh = sh * curZoom;

      const msx = sx0 * srcScaleX;
      const msy = sy0 * srcScaleY;
      const msw = Math.min(maxSrcW - msx, sw * srcScaleX);
      const msh = Math.min(maxSrcH - msy, sh * srcScaleY);
      if (msw <= 0 || msh <= 0) return;

      ctx.globalAlpha = alpha * baseAlpha;
      ctx.drawImage(drawSource, msx, msy, msw, msh, dx, dy, dw, dh);

      if (overlayTransform && tp && drag) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(offsetX, offsetY, w * curZoom, h * curZoom);
        ctx.clip();
        ctx.globalAlpha = alpha * (tp.effOpacity / 100);
        drawTransformFloat(ctx, tp, drag, offsetX, offsetY);
        ctx.restore();
      }
    };

    if (isTiled) {
      const tileW = w * curZoom;
      const tileH = h * curZoom;
      for (let i = 0; i < TILE_OFFSETS.length; i++) {
        const { tx, ty } = TILE_OFFSETS[i];
        drawClippedInstance(curPan.x + tx * tileW, curPan.y + ty * tileH, 0.4);
      }
    }

    drawClippedInstance(curPan.x, curPan.y, 1);
    ctx.globalAlpha = 1;
  }, [getMipmapForZoom]);

  useLayoutEffect(() => {
    presentArtViewportRef.current = presentArtViewport;
  });

  const currentArtFrame = frames[activeFrameIndex];
  const prevOnionFrame =
    onionSkin && activeFrameIndex > 0 ? (frames[activeFrameIndex - 1] ?? null) : null;
  const isTransformActive = activeTransformMode !== null;

  // Art Rendering Effect (Direct Single-Layer GPU Present + Sub-Rect Dirty Uploads + Multi-Layer Compositor)
  useEffect(() => {
    if (!currentArtFrame) return;

    const totalPixels = width * height;
    const isLargeCanvas = totalPixels > LARGE_CANVAS_PIXELS;
    const paletteUint32 = getPackedPalette255(palette);
    const parentMap = getLayerParentMap(layers);
    const liveOpacityOverride = getLiveLayerOpacity();
    liveLayerOpacityRef.current = liveOpacityOverride;

    // On project switch, evict and zero all cached layer canvases and mipmaps immediately to release VRAM
    if (lastRenderedProjectIdRef.current !== projectId) {
      lastRenderedProjectIdRef.current = projectId;
      layerCanvasCacheRef.current.forEach((entry) => releaseCanvas(entry.canvas));
      layerCanvasCacheRef.current.clear();
      sharedUploadImageDataRef.current = null;
      dirtyUploadImageDataRef.current = null;
      releaseCanvas(onionSkinCanvasRef.current);
      onionSkinCanvasRef.current = null;
      onionSkinValidRef.current = false;
      onionSkinCacheKeyRef.current = null;
      releaseMipmaps();
      presentSourceRef.current = null;
      directLayerIdRef.current = null;
      lastCompositeMetaRef.current = null;
    } else if (layerCanvasCacheRef.current.size > layers.length) {
      // Prune stale layer caches for deleted layers
      const validIds = new Set<string>();
      for (let i = 0; i < layers.length; i++) validIds.add(layers[i].id);
      for (const [cachedId, entry] of layerCanvasCacheRef.current.entries()) {
        if (!validIds.has(cachedId)) {
          releaseCanvas(entry.canvas);
          layerCanvasCacheRef.current.delete(cachedId);
        }
      }
    }

    const activeLive = getLiveStroke();
    const tp = isTransformActive ? transformPreviewRef.current : null;

    // Collect currently visible drawable layers
    const visibleDrawables: { layer: Layer; effOpacity: number; pixels: PixelGrid | undefined }[] = [];
    for (let lIdx = 0; lIdx < layers.length; lIdx++) {
      const layer = layers[lIdx];
      if (layer.type === 'group') continue;
      if (!isLayerVisible(layer, layers, parentMap)) continue;
      const effOpacity = getLiveEffectiveLayerOpacity(layer, layers, parentMap, liveOpacityOverride);
      if (effOpacity <= 0) continue;

      const useLive =
        activeLive &&
        activeLive.projectId === projectId &&
        activeLive.frameIndex === activeFrameIndex &&
        activeLive.layerId === layer.id;
      const layerPixels = useLive ? activeLive.pixels : currentArtFrame.layerData[layer.id];
      if (!layerPixels && !(tp && layer.id === tp.layerId)) continue;
      visibleDrawables.push({ layer, effOpacity, pixels: layerPixels });
    }

    // Release onion skin surfaces when onion skin is off
    if (!prevOnionFrame) {
      if (onionSkinCanvasRef.current) {
        releaseCanvas(onionSkinCanvasRef.current);
        onionSkinCanvasRef.current = null;
      }
      if (layerCanvasRef.current) {
        releaseCanvas(layerCanvasRef.current);
        layerCanvasRef.current = null;
      }
      onionSkinValidRef.current = false;
      onionSkinCacheKeyRef.current = null;
    }

    // Helper: update or create per-layer offscreen canvas, returning dirty sub-rect when incremental
    const syncLayerCanvas = (
      layerId: string,
      layerPixels: PixelGrid,
      getSharedUploadImageData: () => ImageData
    ): { cache: CachedLayerCanvas; changed: boolean; dirtyRect: PixelDirtyRect | null } => {
      let layerCache = layerCanvasCacheRef.current.get(layerId);
      let newlyCreated = false;
      if (!layerCache || layerCache.lastWidth !== width || layerCache.lastHeight !== height) {
        if (layerCache) releaseCanvas(layerCache.canvas);
        const c = document.createElement('canvas');
        c.width = width;
        c.height = height;
        const cCtx = c.getContext('2d')!;
        layerCache = {
          canvas: c,
          ctx: cCtx,
          lastPixels: null,
          lastPalette: null,
          lastColorMode: null,
          lastWidth: width,
          lastHeight: height,
        };
        layerCanvasCacheRef.current.set(layerId, layerCache);
        newlyCreated = true;
      }

      // If hydration swapped a pending ImageBitmap placeholder for its exact Uint32Array,
      // and layerCache already holds those exact GPU pixels, skip putImageData.
      if (
        !newlyCreated &&
        layerCache.lastPixels !== layerPixels &&
        layerCache.lastColorMode === colorMode &&
        (colorMode !== 'indexed' || layerCache.lastPalette === palette) &&
        isHydratedReplacementFor(layerPixels, layerCache.lastPixels)
      ) {
        layerCache.lastPixels = layerPixels;
        releaseHydratedSeedBitmap(layerPixels);
        return { cache: layerCache, changed: false, dirtyRect: null };
      }

      const isDirty =
        newlyCreated ||
        layerCache.lastPixels !== layerPixels ||
        layerCache.lastColorMode !== colorMode ||
        (colorMode === 'indexed' && layerCache.lastPalette !== palette);

      if (!isDirty) {
        return { cache: layerCache, changed: false, dirtyRect: null };
      }

      let appliedDirtyRect: PixelDirtyRect | null = null;
      const pendingBmp = getPendingLayerBitmap(layerPixels);
      if (pendingBmp) {
        layerCache.ctx.clearRect(0, 0, width, height);
        layerCache.ctx.drawImage(pendingBmp.bitmap, 0, 0);
      } else {
        // Fast GPU-to-GPU seed handoff: if background worker hydration just completed for an
        // opened photo, blit its still-open GPU ImageBitmap into layerCache (1-2ms GPU copy)
        // instead of a 33MB CPU->GPU putImageData upload.
        const seedBmp = colorMode === 'rgba' ? getHydratedSeedBitmap(layerPixels) : null;
        if (seedBmp && seedBmp.width === width && seedBmp.height === height) {
          layerCache.ctx.clearRect(0, 0, width, height);
          layerCache.ctx.drawImage(seedBmp, 0, 0);
          releaseHydratedSeedBitmap(layerPixels);
        } else {
          const canCheckDelta =
            !newlyCreated &&
            layerCache.lastPixels !== null &&
            layerCache.lastColorMode === colorMode &&
            (colorMode !== 'indexed' || layerCache.lastPalette === palette);
          const deltaRect = canCheckDelta
            ? getPixelGridDelta(layerPixels, layerCache.lastPixels)
            : null;

          if (
            deltaRect &&
            deltaRect.w * deltaRect.h < totalPixels * 0.5
          ) {
            appliedDirtyRect = uploadDirtyRectToCanvas(
              layerCache.ctx,
              layerPixels,
              width,
              height,
              colorMode,
              paletteUint32,
              deltaRect,
              dirtyUploadImageDataRef
            );
          } else {
            uploadPixelsToCanvas(
              layerCache.ctx,
              layerPixels,
              width,
              height,
              colorMode,
              paletteUint32,
              getSharedUploadImageData
            );
          }
        }
      }

      layerCache.lastPixels = layerPixels;
      layerCache.lastPalette = palette;
      layerCache.lastColorMode = colorMode;
      return { cache: layerCache, changed: true, dirtyRect: appliedDirtyRect };
    };

    // FAST PATH 1: Zero visible layers & no onion skin -> present nothing without allocating 33MB offscreen
    if (!prevOnionFrame && visibleDrawables.length === 0) {
      presentSourceRef.current = null;
      presentSourceAlphaRef.current = 0;
      directLayerIdRef.current = null;
      lastCompositeMetaRef.current = null;
      if (isLargeCanvas && offscreenCanvasRef.current) {
        releaseCanvas(offscreenCanvasRef.current);
        offscreenCanvasRef.current = null;
      }
      presentArtViewport();
      return;
    }

    // FAST PATH 2: Direct Single-Layer Present (skip 33MB offscreenCanvas allocation & copy!)
    // Especially huge for 4K photos: goes directly from GPU ImageBitmap or single layerCache to viewport.
    if (
      !prevOnionFrame &&
      visibleDrawables.length === 1 &&
      visibleDrawables[0].layer.blendMode === 'normal'
    ) {
      const { layer, effOpacity, pixels: layerPixels } = visibleDrawables[0];

      // Single-layer transform fast path: present tp.bgCanvas directly (zero offscreen allocation!)
      // and overlay tp.floatCanvas at 60 FPS inside presentArtViewport.
      if (tp && layer.id === tp.layerId) {
        tp.overlayOnPresentSource = true;
        tp.effOpacity = effOpacity;
        if (isLargeCanvas && offscreenCanvasRef.current) {
          releaseCanvas(offscreenCanvasRef.current);
          offscreenCanvasRef.current = null;
        }
        lastCompositeMetaRef.current = null;
        directLayerIdRef.current = null;
        const prevSource = presentSourceRef.current;
        presentSourceRef.current = tp.bgCanvas;
        presentSourceAlphaRef.current = effOpacity / 100;
        if (prevSource !== tp.bgCanvas) {
          invalidateMipmaps(tp.bgCanvas, width, height);
        }
        presentArtViewport();
        return;
      }

      if (!tp && layerPixels) {
        const pendingBmp = getPendingLayerBitmap(layerPixels);

        if (isLargeCanvas && offscreenCanvasRef.current) {
          releaseCanvas(offscreenCanvasRef.current);
          offscreenCanvasRef.current = null;
        }
        lastCompositeMetaRef.current = null;

        if (pendingBmp) {
          // Zero extra GPU surfaces: present ImageBitmap straight to artCanvasRef!
          const prevSource = presentSourceRef.current;
          presentSourceRef.current = pendingBmp.bitmap;
          presentSourceAlphaRef.current = effOpacity / 100;
          directLayerIdRef.current = layer.id;
          if (prevSource !== pendingBmp.bitmap) {
            invalidateMipmaps(pendingBmp.bitmap, width, height);
          }
          presentArtViewport();
          return;
        }

        const getSharedUploadImageData = (): ImageData => {
          let img = sharedUploadImageDataRef.current;
          if (!img || img.width !== width || img.height !== height) {
            const tmpCanvas = layerCanvasCacheRef.current.get(layer.id)?.canvas;
            const tmpCtx = tmpCanvas?.getContext('2d');
            img = tmpCtx ? tmpCtx.createImageData(width, height) : new ImageData(width, height);
            sharedUploadImageDataRef.current = img;
          }
          return img;
        };

        const prevSource = presentSourceRef.current;
        // Detect if background hydration is handing off the exact GPU ImageBitmap currently presented;
        // if so, re-parent existing mipmaps onto cache.canvas so zero mipmap rebuild occurs!
        const seedBmpBeforeSync = colorMode === 'rgba' ? getHydratedSeedBitmap(layerPixels) : null;
        const seededFromPresentedBitmap =
          seedBmpBeforeSync !== null &&
          seedBmpBeforeSync === prevSource &&
          seedBmpBeforeSync.width === width &&
          seedBmpBeforeSync.height === height;

        const { cache, changed, dirtyRect } = syncLayerCanvas(
          layer.id,
          layerPixels,
          getSharedUploadImageData
        );
        presentSourceRef.current = cache.canvas;
        presentSourceAlphaRef.current = effOpacity / 100;
        directLayerIdRef.current = layer.id;

        if (seededFromPresentedBitmap) {
          const mip = mipmapsRef.current;
          if (mip.source === prevSource && !mip.dirty && mip.width === width && mip.height === height) {
            mip.source = cache.canvas;
          } else {
            invalidateMipmaps(cache.canvas, width, height);
          }
        } else if (changed || prevSource !== cache.canvas) {
          invalidateMipmaps(cache.canvas, width, height, prevSource === cache.canvas ? dirtyRect : null);
        }

        if (isLargeCanvas) {
          sharedUploadImageDataRef.current = null;
        }
        presentArtViewport();
        return;
      }
    }

    // MULTI-LAYER / ONION SKIN / TRANSFORM COMPOSITE PATH
    directLayerIdRef.current = null;
    if (!offscreenCanvasRef.current) offscreenCanvasRef.current = document.createElement('canvas');
    const offscreen = offscreenCanvasRef.current;
    let resizedOffscreen = false;
    if (offscreen.width !== width || offscreen.height !== height) {
      offscreen.width = width;
      offscreen.height = height;
      resizedOffscreen = true;
    }
    const offCtx = offscreen.getContext('2d');
    if (!offCtx) return;

    const getSharedUploadImageData = (): ImageData => {
      let img = sharedUploadImageDataRef.current;
      if (!img || img.width !== width || img.height !== height) {
        img = offCtx.createImageData(width, height);
        sharedUploadImageDataRef.current = img;
      }
      return img;
    };

    // 1. Update Onion Skin cache if needed
    let onionChanged = false;
    if (prevOnionFrame) {
      const cacheKey = onionSkinCacheKeyRef.current;
      const isOnionCacheHit =
        onionSkinValidRef.current &&
        onionSkinCanvasRef.current !== null &&
        onionSkinCanvasRef.current.width === width &&
        onionSkinCanvasRef.current.height === height &&
        cacheKey !== null &&
        cacheKey.prevFrame === prevOnionFrame &&
        cacheKey.layers === layers &&
        cacheKey.palette === palette &&
        cacheKey.colorMode === colorMode &&
        cacheKey.width === width &&
        cacheKey.height === height;

      if (!isOnionCacheHit) {
        onionChanged = true;
        if (!onionSkinCanvasRef.current) {
          onionSkinCanvasRef.current = document.createElement('canvas');
        }
        const onionCanvas = onionSkinCanvasRef.current;
        if (onionCanvas.width !== width || onionCanvas.height !== height) {
          onionCanvas.width = width;
          onionCanvas.height = height;
        }
        const onionCtx = onionCanvas.getContext('2d');
        if (onionCtx) {
          if (!layerCanvasRef.current) layerCanvasRef.current = document.createElement('canvas');
          const layerCanvas = layerCanvasRef.current;
          if (layerCanvas.width !== width || layerCanvas.height !== height) {
            layerCanvas.width = width;
            layerCanvas.height = height;
          }
          const layerCtx = layerCanvas.getContext('2d');

          onionCtx.globalCompositeOperation = 'source-over';
          onionCtx.globalAlpha = 1;
          onionCtx.clearRect(0, 0, width, height);

          if (layerCtx) {
            for (let lIdx = 0; lIdx < layers.length; lIdx++) {
              const layer = layers[lIdx];
              if (layer.type === 'group') continue;
              if (!isLayerVisible(layer, layers, parentMap)) continue;
              const pixels = prevOnionFrame.layerData[layer.id];
              if (!pixels) continue;
              const effOpacity = getEffectiveLayerOpacity(layer, layers, parentMap);
              if (effOpacity <= 0) continue;

              const pendingBmp = getPendingLayerBitmap(pixels);
              if (pendingBmp) {
                onionCtx.globalAlpha = effOpacity / 100;
                onionCtx.drawImage(pendingBmp.bitmap, 0, 0);
                continue;
              }

              uploadPixelsToCanvas(
                layerCtx,
                pixels,
                width,
                height,
                colorMode,
                paletteUint32,
                getSharedUploadImageData
              );
              onionCtx.globalAlpha = effOpacity / 100;
              onionCtx.drawImage(layerCanvas, 0, 0);
            }
          }
          if (isLargeCanvas) {
            releaseCanvas(layerCanvasRef.current);
            layerCanvasRef.current = null;
          }
          onionCtx.globalAlpha = 1;
          onionSkinValidRef.current = true;
          onionSkinCacheKeyRef.current = {
            prevFrame: prevOnionFrame,
            layers,
            palette,
            colorMode,
            width,
            height,
          };
        }
      }
    }

    // 2. Sync all visible layers first, tracking whether incremental dirty-rect recomposite is possible
    let layerSig = '';
    let anyLayerChanged = false;
    let allChangedHaveDirtyRect = true;
    let unionMinX = width;
    let unionMinY = height;
    let unionMaxX = -1;
    let unionMaxY = -1;

    const syncedDrawables: {
      layer: Layer;
      effOpacity: number;
      canvas: HTMLCanvasElement | null;
      isTransform: boolean;
    }[] = [];

    for (let i = 0; i < visibleDrawables.length; i++) {
      const item = visibleDrawables[i];
      layerSig += `${item.layer.id}:${item.effOpacity}:${item.layer.blendMode}|`;
      if (tp && item.layer.id === tp.layerId) {
        syncedDrawables.push({
          layer: item.layer,
          effOpacity: item.effOpacity,
          canvas: null,
          isTransform: true,
        });
        anyLayerChanged = true;
        allChangedHaveDirtyRect = false;
        continue;
      }
      if (!item.pixels) continue;
      const { cache, changed, dirtyRect } = syncLayerCanvas(
        item.layer.id,
        item.pixels,
        getSharedUploadImageData
      );
      syncedDrawables.push({
        layer: item.layer,
        effOpacity: item.effOpacity,
        canvas: cache.canvas,
        isTransform: false,
      });
      if (changed) {
        anyLayerChanged = true;
        if (dirtyRect) {
          if (dirtyRect.x < unionMinX) unionMinX = dirtyRect.x;
          if (dirtyRect.y < unionMinY) unionMinY = dirtyRect.y;
          const x2 = dirtyRect.x + dirtyRect.w - 1;
          const y2 = dirtyRect.y + dirtyRect.h - 1;
          if (x2 > unionMaxX) unionMaxX = x2;
          if (y2 > unionMaxY) unionMaxY = y2;
        } else {
          allChangedHaveDirtyRect = false;
        }
      }
    }

    const prevMeta = lastCompositeMetaRef.current;
    const canIncrementalComposite =
      !resizedOffscreen &&
      !tp &&
      !onionChanged &&
      presentSourceRef.current === offscreen &&
      prevMeta !== null &&
      prevMeta.projectId === projectId &&
      prevMeta.frameIndex === activeFrameIndex &&
      prevMeta.width === width &&
      prevMeta.height === height &&
      prevMeta.onionActive === Boolean(prevOnionFrame) &&
      prevMeta.layerSig === layerSig;

    if (canIncrementalComposite && !anyLayerChanged) {
      // Exact composite already on offscreen
      presentSourceRef.current = offscreen;
      presentSourceAlphaRef.current = 1;
      if (isLargeCanvas) sharedUploadImageDataRef.current = null;
      presentArtViewport();
      return;
    }

    if (
      canIncrementalComposite &&
      allChangedHaveDirtyRect &&
      unionMaxX >= unionMinX &&
      unionMaxY >= unionMinY
    ) {
      // Incremental dirty-rect multi-layer recomposite
      const rx = unionMinX;
      const ry = unionMinY;
      const rw = unionMaxX - unionMinX + 1;
      const rh = unionMaxY - unionMinY + 1;

      offCtx.globalCompositeOperation = 'source-over';
      offCtx.globalAlpha = 1;
      offCtx.clearRect(rx, ry, rw, rh);

      if (prevOnionFrame && onionSkinValidRef.current && onionSkinCanvasRef.current) {
        offCtx.globalAlpha = 80 / 255;
        offCtx.drawImage(onionSkinCanvasRef.current, rx, ry, rw, rh, rx, ry, rw, rh);
        offCtx.globalAlpha = 1;
      }

      for (let i = 0; i < syncedDrawables.length; i++) {
        const d = syncedDrawables[i];
        if (!d.canvas) continue;
        offCtx.globalAlpha = d.effOpacity / 100;
        offCtx.globalCompositeOperation = getCompositeOp(d.layer.blendMode);
        offCtx.drawImage(d.canvas, rx, ry, rw, rh, rx, ry, rw, rh);
        offCtx.globalAlpha = 1;
        offCtx.globalCompositeOperation = 'source-over';
      }

      presentSourceRef.current = offscreen;
      presentSourceAlphaRef.current = 1;
      invalidateMipmaps(offscreen, width, height, { x: rx, y: ry, w: rw, h: rh });
    } else if (tp) {
      // Transform-active multi-layer setup (runs ONCE on pointerdown, never during drag!).
      // If active transform layer is top-most with normal blendMode, composite static base ONCE
      // into offscreenCanvasRef + mipmaps and overlay tp.floatCanvas at 60 FPS in presentArtViewport.
      // Otherwise, presentArtViewport composites visible viewport slice directly from synced layer caches.
      const transformIdx = syncedDrawables.findIndex((d) => d.isTransform);
      const transformDrawable = transformIdx >= 0 ? syncedDrawables[transformIdx] : null;
      const canOverlayOnOffscreen =
        transformDrawable !== null &&
        transformIdx === syncedDrawables.length - 1 &&
        transformDrawable.layer.blendMode === 'normal';

      tp.overlayOnPresentSource = canOverlayOnOffscreen;
      tp.effOpacity = transformDrawable ? transformDrawable.effOpacity : 0;

      if (canOverlayOnOffscreen) {
        offCtx.globalCompositeOperation = 'source-over';
        offCtx.globalAlpha = 1;
        offCtx.clearRect(0, 0, width, height);

        if (prevOnionFrame && onionSkinValidRef.current && onionSkinCanvasRef.current) {
          offCtx.globalAlpha = 80 / 255;
          offCtx.drawImage(onionSkinCanvasRef.current, 0, 0);
          offCtx.globalAlpha = 1;
        }

        for (let i = 0; i < syncedDrawables.length; i++) {
          const d = syncedDrawables[i];
          const compositeOp = getCompositeOp(d.layer.blendMode);
          if (d.isTransform) {
            offCtx.globalAlpha = d.effOpacity / 100;
            offCtx.globalCompositeOperation = compositeOp;
            offCtx.drawImage(tp.bgCanvas, 0, 0);
            offCtx.globalAlpha = 1;
            offCtx.globalCompositeOperation = 'source-over';
            continue;
          }
          if (!d.canvas) continue;
          offCtx.globalAlpha = d.effOpacity / 100;
          offCtx.globalCompositeOperation = compositeOp;
          offCtx.drawImage(d.canvas, 0, 0);
          offCtx.globalAlpha = 1;
          offCtx.globalCompositeOperation = 'source-over';
        }

        presentSourceRef.current = offscreen;
        presentSourceAlphaRef.current = 1;
        invalidateMipmaps(offscreen, width, height);
      }
      // Force full recomposite once transform commits
      lastCompositeMetaRef.current = null;
      if (isLargeCanvas) {
        sharedUploadImageDataRef.current = null;
      }
      presentArtViewport();
      return;
    } else {
      // Full composite pass
      offCtx.globalCompositeOperation = 'source-over';
      offCtx.globalAlpha = 1;
      offCtx.clearRect(0, 0, width, height);

      if (prevOnionFrame && onionSkinValidRef.current && onionSkinCanvasRef.current) {
        offCtx.globalAlpha = 80 / 255;
        offCtx.drawImage(onionSkinCanvasRef.current, 0, 0);
        offCtx.globalAlpha = 1;
      }

      for (let i = 0; i < syncedDrawables.length; i++) {
        const d = syncedDrawables[i];
        if (!d.canvas) continue;
        offCtx.globalAlpha = d.effOpacity / 100;
        offCtx.globalCompositeOperation = getCompositeOp(d.layer.blendMode);
        offCtx.drawImage(d.canvas, 0, 0);
        offCtx.globalAlpha = 1;
        offCtx.globalCompositeOperation = 'source-over';
      }

      presentSourceRef.current = offscreen;
      presentSourceAlphaRef.current = 1;
      invalidateMipmaps(offscreen, width, height);
    }

    lastCompositeMetaRef.current = {
      projectId,
      frameIndex: activeFrameIndex,
      width,
      height,
      onionActive: Boolean(prevOnionFrame),
      layerSig,
    };

    // Release large scratch upload ImageData (>1MP) so we don't keep an idle 33MB CPU buffer around
    if (isLargeCanvas) {
      sharedUploadImageDataRef.current = null;
    }

    presentArtViewport();
  }, [
    projectId,
    currentArtFrame,
    prevOnionFrame,
    activeFrameIndex,
    layers,
    palette,
    colorMode,
    width,
    height,
    isTransformActive,
    presentArtViewport,
    invalidateMipmaps,
    releaseMipmaps,
  ]);

  // Lightweight viewport presentation effect on settled pan / zoom / tiled / container resize
  useEffect(() => {
    syncViewportDom();
    presentArtViewport();
    renderUIRef.current();
  }, [pan, localZoom, tiled, containerSize, width, height, referenceImage, syncViewportDom, presentArtViewport]);

  // Direct Live-Stroke Dirty-Rect Subscriber (zero React re-renders & dirty-rect compositing during brush drag)
  useEffect(() => {
    const handleLiveStroke = (live: LiveStrokePayload | null) => {
      if (!live) return;
      const curState = liveStateRef.current;
      if (live.projectId !== curState.projectId || live.frameIndex !== curState.activeFrameIndex) return;

      const { width, height, layers, palette, colorMode: curColorMode } = curState;
      const parentMap = getLayerParentMap(layers);
      const targetLayer = layers.find((l) => l.id === live.layerId);
      if (!targetLayer || targetLayer.type === 'group' || !isLayerVisible(targetLayer, layers, parentMap)) return;

      const liveOpacityOverride = liveLayerOpacityRef.current;
      const effOpacity = getLiveEffectiveLayerOpacity(targetLayer, layers, parentMap, liveOpacityOverride);
      if (effOpacity <= 0) return;

      const paletteUint32 = getPackedPalette255(palette);
      const totalPixels = width * height;
      const pixels = live.pixels;

      const isDirectSingle = directLayerIdRef.current === live.layerId;

      let layerCache = layerCanvasCacheRef.current.get(live.layerId);
      let needsFullRaster = Boolean(live.fullRedraw || !live.dirtyRect);
      let seededFromDirectBitmap = false;
      const prevDirectSource = isDirectSingle ? presentSourceRef.current : null;

      if (!layerCache || layerCache.lastWidth !== width || layerCache.lastHeight !== height) {
        if (layerCache) releaseCanvas(layerCache.canvas);
        const c = document.createElement('canvas');
        c.width = width;
        c.height = height;
        const cCtx = c.getContext('2d')!;
        layerCache = {
          canvas: c,
          ctx: cCtx,
          lastPixels: null,
          lastPalette: null,
          lastColorMode: null,
          lastWidth: width,
          lastHeight: height,
        };
        layerCanvasCacheRef.current.set(live.layerId, layerCache);

        // If user starts painting on a freshly opened 4K photo before idle hydration finished,
        // GPU-blit the already-presented ImageBitmap into layerCache and only upload the tiny brush dirtyRect!
        if (
          !live.fullRedraw &&
          live.dirtyRect &&
          curColorMode === 'rgba' &&
          prevDirectSource &&
          typeof ImageBitmap !== 'undefined' &&
          prevDirectSource instanceof ImageBitmap &&
          prevDirectSource.width === width &&
          prevDirectSource.height === height
        ) {
          cCtx.drawImage(prevDirectSource, 0, 0);
          seededFromDirectBitmap = true;
          const mip = mipmapsRef.current;
          if (mip.source === prevDirectSource && !mip.dirty && mip.width === width && mip.height === height) {
            mip.source = c;
          }
        } else {
          needsFullRaster = true;
        }
      } else if (
        layerCache.lastColorMode !== curColorMode ||
        (curColorMode === 'indexed' && layerCache.lastPalette !== palette) ||
        layerCache.lastPixels === null
      ) {
        needsFullRaster = true;
      }

      let dirtyRegion: PixelDirtyRect | null = null;

      if (!needsFullRaster && live.dirtyRect) {
        const rect: PixelDirtyRect = {
          x: live.dirtyRect.minX,
          y: live.dirtyRect.minY,
          w: live.dirtyRect.maxX - live.dirtyRect.minX + 1,
          h: live.dirtyRect.maxY - live.dirtyRect.minY + 1,
        };
        dirtyRegion = uploadDirtyRectToCanvas(
          layerCache.ctx,
          pixels,
          width,
          height,
          curColorMode,
          paletteUint32,
          rect,
          dirtyUploadImageDataRef
        );
        if (!dirtyRegion) return;
      } else {
        uploadPixelsToCanvas(
          layerCache.ctx,
          pixels,
          width,
          height,
          curColorMode,
          paletteUint32,
          () => {
            let uploadImg = sharedUploadImageDataRef.current;
            if (!uploadImg || uploadImg.width !== width || uploadImg.height !== height) {
              uploadImg = layerCache!.ctx.createImageData(width, height);
              if (totalPixels <= LARGE_CANVAS_PIXELS) {
                sharedUploadImageDataRef.current = uploadImg;
              }
            }
            return uploadImg;
          }
        );
      }

      layerCache.lastPixels = pixels;
      layerCache.lastPalette = palette;
      layerCache.lastColorMode = curColorMode;

      // Direct single-layer fast path: skip offscreen composite entirely!
      if (isDirectSingle) {
        const prevSource = presentSourceRef.current;
        presentSourceRef.current = layerCache.canvas;
        presentSourceAlphaRef.current = effOpacity / 100;
        invalidateMipmaps(
          layerCache.canvas,
          width,
          height,
          prevSource === layerCache.canvas || seededFromDirectBitmap ? dirtyRegion : null
        );
        presentArtViewport();
        return;
      }

      if (!offscreenCanvasRef.current) offscreenCanvasRef.current = document.createElement('canvas');
      const offscreen = offscreenCanvasRef.current;
      let resizedOffscreen = false;
      if (offscreen.width !== width || offscreen.height !== height) {
        offscreen.width = width;
        offscreen.height = height;
        resizedOffscreen = true;
        dirtyRegion = null;
      }
      const offCtx = offscreen.getContext('2d');
      if (!offCtx) return;

      const hasValidOnion =
        onionSkinValidRef.current &&
        onionSkinCanvasRef.current !== null &&
        onionSkinCanvasRef.current.width === width &&
        onionSkinCanvasRef.current.height === height;

      const currentFrame = curState.frames[curState.activeFrameIndex];

      // Composite only the dirty sub-rect when available, otherwise full canvas
      if (dirtyRegion && !resizedOffscreen) {
        const { x: rx, y: ry, w: rw, h: rh } = dirtyRegion;

        offCtx.globalCompositeOperation = 'source-over';
        offCtx.globalAlpha = 1;
        offCtx.clearRect(rx, ry, rw, rh);

        if (hasValidOnion && onionSkinCanvasRef.current) {
          offCtx.globalAlpha = 80 / 255;
          offCtx.drawImage(onionSkinCanvasRef.current, rx, ry, rw, rh, rx, ry, rw, rh);
          offCtx.globalAlpha = 1;
        }

        for (let lIdx = 0; lIdx < layers.length; lIdx++) {
          const layer = layers[lIdx];
          if (layer.type === 'group') continue;
          if (!isLayerVisible(layer, layers, parentMap)) continue;
          if (layer.id !== live.layerId && !currentFrame?.layerData[layer.id]) continue;
          const layerEffOpacity = getLiveEffectiveLayerOpacity(layer, layers, parentMap, liveOpacityOverride);
          if (layerEffOpacity <= 0) continue;

          const cached = layerCanvasCacheRef.current.get(layer.id);
          if (!cached || cached.lastWidth !== width || cached.lastHeight !== height) continue;

          offCtx.globalAlpha = layerEffOpacity / 100;
          offCtx.globalCompositeOperation = getCompositeOp(layer.blendMode);
          offCtx.drawImage(cached.canvas, rx, ry, rw, rh, rx, ry, rw, rh);
          offCtx.globalAlpha = 1;
          offCtx.globalCompositeOperation = 'source-over';
        }
      } else {
        offCtx.globalCompositeOperation = 'source-over';
        offCtx.globalAlpha = 1;
        offCtx.clearRect(0, 0, width, height);

        if (hasValidOnion && onionSkinCanvasRef.current) {
          offCtx.globalAlpha = 80 / 255;
          offCtx.drawImage(onionSkinCanvasRef.current, 0, 0);
          offCtx.globalAlpha = 1;
        }

        for (let lIdx = 0; lIdx < layers.length; lIdx++) {
          const layer = layers[lIdx];
          if (layer.type === 'group') continue;
          if (!isLayerVisible(layer, layers, parentMap)) continue;
          if (layer.id !== live.layerId && !currentFrame?.layerData[layer.id]) continue;
          const layerEffOpacity = getLiveEffectiveLayerOpacity(layer, layers, parentMap, liveOpacityOverride);
          if (layerEffOpacity <= 0) continue;

          const cached = layerCanvasCacheRef.current.get(layer.id);
          if (!cached || cached.lastWidth !== width || cached.lastHeight !== height) continue;

          offCtx.globalAlpha = layerEffOpacity / 100;
          offCtx.globalCompositeOperation = getCompositeOp(layer.blendMode);
          offCtx.drawImage(cached.canvas, 0, 0);
          offCtx.globalAlpha = 1;
          offCtx.globalCompositeOperation = 'source-over';
        }
      }

      presentSourceRef.current = offscreen;
      presentSourceAlphaRef.current = 1;
      invalidateMipmaps(offscreen, width, height, dirtyRegion);
      presentArtViewport();
    };

    return subscribeLiveStroke(handleLiveStroke);
  }, [presentArtViewport, invalidateMipmaps]);

  // Direct Live Layer Opacity Subscriber (60fps viewport-direct opacity drag with zero 4K offscreen/mipmap churn)
  useEffect(() => {
    const handleLiveOpacity = (preview: LiveLayerOpacityPreview | null) => {
      liveLayerOpacityRef.current = preview;
      const curState = liveStateRef.current;
      const { width, height, layers, frames: curFrames, activeFrameIndex: curFrameIdx, palette, colorMode: curColorMode } = curState;
      const currentFrame = curFrames[curFrameIdx];
      if (!currentFrame || width <= 0 || height <= 0) return;

      if (preview === null) {
        liveOpacityViewportModeRef.current = false;
        presentArtViewport();
        return;
      }

      const parentMap = getLayerParentMap(layers);

      // Ultra-fast single-layer GPU alpha update (0.1ms even on 4K—no recomposite or mipmap rebuild!)
      const directId = directLayerIdRef.current;
      if (directId && presentSourceRef.current) {
        let singleVisibleId: string | null = null;
        let singleEffOpacity = 0;
        let visibleCount = 0;

        for (let i = 0; i < layers.length; i++) {
          const layer = layers[i];
          if (layer.type === 'group') continue;
          if (!isLayerVisible(layer, layers, parentMap)) continue;
          if (!currentFrame.layerData[layer.id]) continue;
          const eff = getLiveEffectiveLayerOpacity(layer, layers, parentMap, preview);
          if (eff > 0) {
            visibleCount++;
            singleVisibleId = layer.id;
            singleEffOpacity = eff;
          }
        }

        if (visibleCount === 0) {
          liveOpacityViewportModeRef.current = false;
          presentSourceAlphaRef.current = 0;
          presentArtViewport();
          return;
        }
        if (visibleCount === 1 && singleVisibleId === directId) {
          liveOpacityViewportModeRef.current = false;
          presentSourceAlphaRef.current = singleEffOpacity / 100;
          presentArtViewport();
          return;
        }
      }

      // Multi-layer opacity drag: ensure visible layers exist in layerCanvasCache (once) and composite
      // ONLY the visible viewport pixels inside presentArtViewport — zero 4K offscreen or mipmap rebuilds!
      const paletteUint32 = getPackedPalette255(palette);
      for (let i = 0; i < layers.length; i++) {
        const layer = layers[i];
        if (layer.type === 'group') continue;
        if (!isLayerVisible(layer, layers, parentMap)) continue;
        const pixels = currentFrame.layerData[layer.id];
        if (!pixels) continue;
        const effOpacity = getLiveEffectiveLayerOpacity(layer, layers, parentMap, preview);
        if (effOpacity <= 0) continue;

        if (getPendingLayerBitmap(pixels)) continue;

        let cached = layerCanvasCacheRef.current.get(layer.id);
        if (
          cached &&
          cached.lastWidth === width &&
          cached.lastHeight === height &&
          cached.lastPixels !== pixels &&
          cached.lastColorMode === curColorMode &&
          (curColorMode !== 'indexed' || cached.lastPalette === palette) &&
          isHydratedReplacementFor(pixels, cached.lastPixels)
        ) {
          cached.lastPixels = pixels;
          releaseHydratedSeedBitmap(pixels);
          continue;
        }

        if (
          !cached ||
          cached.lastWidth !== width ||
          cached.lastHeight !== height ||
          cached.lastPixels !== pixels ||
          cached.lastColorMode !== curColorMode ||
          (curColorMode === 'indexed' && cached.lastPalette !== palette)
        ) {
          if (cached) releaseCanvas(cached.canvas);
          const c = document.createElement('canvas');
          c.width = width;
          c.height = height;
          const cCtx = c.getContext('2d')!;
          const seedBmp = curColorMode === 'rgba' ? getHydratedSeedBitmap(pixels) : null;
          if (seedBmp && seedBmp.width === width && seedBmp.height === height) {
            cCtx.drawImage(seedBmp, 0, 0);
            releaseHydratedSeedBitmap(pixels);
          } else {
            uploadPixelsToCanvas(cCtx, pixels, width, height, curColorMode, paletteUint32, () =>
              cCtx.createImageData(width, height)
            );
          }
          cached = {
            canvas: c,
            ctx: cCtx,
            lastPixels: pixels,
            lastPalette: palette,
            lastColorMode: curColorMode,
            lastWidth: width,
            lastHeight: height,
          };
          layerCanvasCacheRef.current.set(layer.id, cached);
        }
      }

      liveOpacityViewportModeRef.current = true;
      presentArtViewport();
    };

    return subscribeLiveLayerOpacity(handleLiveOpacity);
  }, [presentArtViewport]);

  // Subscribe to lightweight live filled-shape vector previews (zero React re-renders during drag)
  useEffect(() => {
    return subscribeLiveShapePreview(() => {
      scheduleRenderUI();
    });
  }, [scheduleRenderUI]);

  // UI Rendering Effect (Grid, Selection, Shape Preview, Brush)
  const renderUI = useCallback(() => {
    const canvas = uiCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.scale(dpr, dpr);

    const z = zoomRef.current;
    const px = panRef.current.x;
    const py = panRef.current.y;
    const dashOffset = (performance.now() / 30) % 8;
    const cursorPos = cursorPosRef.current;

    // 1. Draw Grid (Viewport-Clipped & Half-Pixel Snapped for crisp lines & faster rendering)
    if (showGrid && z > 4) {
      const cWidth = containerSize.width || canvas.width / dpr;
      const cHeight = containerSize.height || canvas.height / dpr;
      const startX = Math.max(0, Math.floor(-px / z));
      const endX = Math.min(width, Math.ceil((cWidth - px) / z));
      const startY = Math.max(0, Math.floor(-py / z));
      const endY = Math.min(height, Math.ceil((cHeight - py) / z));

      if (startX <= endX && startY <= endY) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = startX; x <= endX; x++) {
          const screenX = Math.round(px + x * z) + 0.5;
          ctx.moveTo(screenX, py + startY * z);
          ctx.lineTo(screenX, py + endY * z);
        }
        for (let y = startY; y <= endY; y++) {
          const screenY = Math.round(py + y * z) + 0.5;
          ctx.moveTo(px + startX * z, screenY);
          ctx.lineTo(px + endX * z, screenY);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // 2. Draw Symmetry Lines
    if (symmetryX || symmetryY) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 165, 0, 0.6)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        if (symmetryX) {
            const x = px + (width / 2) * z;
            ctx.beginPath(); ctx.moveTo(x, py); ctx.lineTo(x, py + height * z); ctx.stroke();
        }
        if (symmetryY) {
            const y = py + (height / 2) * z;
            ctx.beginPath(); ctx.moveTo(px, y); ctx.lineTo(px + width * z, y); ctx.stroke();
        }
        ctx.restore();
    }

    // 3. Draw Selection (Marching Ants with cached Path2D & sub-pixel decimation for 4K selections)
    const drag = transformDragRef.current;
    const dragIsScaling = drag?.mode === 'scale';
    const dragIsRotating = drag?.mode === 'rotate';
    const dragIsMoving = drag?.mode === 'move';
    const dragCurrentBox = dragIsScaling ? drag.currentBox : null;
    const dragRotationPivot = dragIsRotating ? drag.rotationPivot : null;
    const dragRotationAngle = dragIsRotating ? drag.rotationAngle : 0;
    const dragMoveOffset = dragIsMoving ? drag.moveOffset : null;

    if (selectionMask && selectionMask.size > 0) {
      ctx.save();
      ctx.translate(px, py);
      
      if (dragIsScaling && dragCurrentBox) {
          ctx.beginPath();
          ctx.rect(dragCurrentBox.x * z, dragCurrentBox.y * z, dragCurrentBox.w * z, dragCurrentBox.h * z);
          ctx.lineWidth = 1;
          ctx.setLineDash([]); ctx.strokeStyle = '#000000'; ctx.stroke();
          ctx.setLineDash([4, 4]); ctx.lineDashOffset = -dashOffset; ctx.strokeStyle = '#ffffff'; ctx.stroke();
      } else {
          if (dragIsRotating && dragRotationPivot) {
            const rpx = dragRotationPivot.x * z; const rpy = dragRotationPivot.y * z;
            ctx.translate(rpx, rpy); ctx.rotate(dragRotationAngle); ctx.translate(-rpx, -rpy);
          }
          
          const ox = dragMoveOffset ? dragMoveOffset.x : 0;
          const oy = dragMoveOffset ? dragMoveOffset.y : 0;
          
          if (selectionBorderSegments && selectionBorderSegments.length > 0) {
            const cWidth = containerSize.width || canvas.width / dpr;
            const cHeight = containerSize.height || canvas.height / dpr;
            const reqMinX = (-px) / z - ox - 2;
            const reqMaxX = (cWidth - px) / z - ox + 2;
            const reqMinY = (-py) / z - oy - 2;
            const reqMaxY = (cHeight - py) / z - oy + 2;

            let cachedPath = selectionPathCacheRef.current;
            const pathCacheHit =
              cachedPath !== null &&
              cachedPath.segments === selectionBorderSegments &&
              cachedPath.zoom === z &&
              cachedPath.isRotated === dragIsRotating &&
              (dragIsRotating ||
                cachedPath.coversAll ||
                (reqMinX >= cachedPath.visMinX &&
                  reqMaxX <= cachedPath.visMaxX &&
                  reqMinY >= cachedPath.visMinY &&
                  reqMaxY <= cachedPath.visMaxY));

            if (!pathCacheHit) {
              const path = new Path2D();
              const segCount = selectionBorderSegments.length;
              const padX = (cWidth / Math.max(z, 0.05)) * 0.25;
              const padY = (cHeight / Math.max(z, 0.05)) * 0.25;
              const padMinX = reqMinX - padX;
              const padMaxX = reqMaxX + padX;
              const padMinY = reqMinY - padY;
              const padMaxY = reqMaxY + padY;

              const coversAll = dragIsRotating || segCount <= 20_000;
              const shouldCull = !coversAll;
              // For huge zoomed-out 4K magic-wand selections, deduplicate sub-pixel segments
              // into 2x2 screen-pixel cells so Path2D stroking stays <1ms at 25 FPS.
              const useScreenDecimation = segCount > 8_000 && z < 1;

              let decGrid: Uint32Array | null = null;
              let decOriginX = 0;
              let decOriginY = 0;
              let decGridW = 0;
              let decGridH = 0;
              let decCellPx = 2;

              if (useScreenDecimation) {
                const spanMinX = shouldCull ? Math.max(0, padMinX) : 0;
                const spanMaxX = shouldCull ? Math.min(width, padMaxX) : width;
                const spanMinY = shouldCull ? Math.max(0, padMinY) : 0;
                const spanMaxY = shouldCull ? Math.min(height, padMaxY) : height;
                decOriginX = Math.floor((spanMinX * z) / decCellPx);
                decOriginY = Math.floor((spanMinY * z) / decCellPx);
                decGridW = Math.max(1, Math.ceil(((spanMaxX - spanMinX) * z) / decCellPx) + 2);
                decGridH = Math.max(1, Math.ceil(((spanMaxY - spanMinY) * z) / decCellPx) + 2);
                if (decGridW * decGridH > 2_000_000) {
                  decCellPx = 4;
                  decOriginX = Math.floor((spanMinX * z) / decCellPx);
                  decOriginY = Math.floor((spanMinY * z) / decCellPx);
                  decGridW = Math.max(1, Math.ceil(((spanMaxX - spanMinX) * z) / decCellPx) + 2);
                  decGridH = Math.max(1, Math.ceil(((spanMaxY - spanMinY) * z) / decCellPx) + 2);
                }
                decGrid = new Uint32Array(((decGridW * decGridH) + 31) >>> 5);
              }

              for (let i = 0; i < segCount; i++) {
                const seg = selectionBorderSegments[i];
                if (shouldCull) {
                  const sMinX = seg.x1 < seg.x2 ? seg.x1 : seg.x2;
                  const sMaxX = seg.x1 > seg.x2 ? seg.x1 : seg.x2;
                  const sMinY = seg.y1 < seg.y2 ? seg.y1 : seg.y2;
                  const sMaxY = seg.y1 > seg.y2 ? seg.y1 : seg.y2;
                  if (sMaxX < padMinX || sMinX > padMaxX || sMaxY < padMinY || sMinY > padMaxY) {
                    continue;
                  }
                }
                const sx1 = seg.x1 * z;
                const sy1 = seg.y1 * z;
                const sx2 = seg.x2 * z;
                const sy2 = seg.y2 * z;

                if (decGrid && Math.abs(sx2 - sx1) + Math.abs(sy2 - sy1) < 1.5) {
                  const cx = Math.floor(((sx1 + sx2) * 0.5) / decCellPx) - decOriginX;
                  const cy = Math.floor(((sy1 + sy2) * 0.5) / decCellPx) - decOriginY;
                  if (cx >= 0 && cx < decGridW && cy >= 0 && cy < decGridH) {
                    const bitIdx = cy * decGridW + cx;
                    const wordIdx = bitIdx >>> 5;
                    const mask = 1 << (bitIdx & 31);
                    if ((decGrid[wordIdx] & mask) !== 0) continue;
                    decGrid[wordIdx] |= mask;
                  }
                }

                path.moveTo(sx1, sy1);
                path.lineTo(sx2, sy2);
              }

              cachedPath = {
                segments: selectionBorderSegments,
                zoom: z,
                visMinX: padMinX,
                visMaxX: padMaxX,
                visMinY: padMinY,
                visMaxY: padMaxY,
                coversAll,
                isRotated: dragIsRotating,
                path,
              };
              selectionPathCacheRef.current = cachedPath;
            }

            ctx.save();
            if (ox !== 0 || oy !== 0) {
              ctx.translate(ox * z, oy * z);
            }
            ctx.lineWidth = 1;
            // 1st pass: Solid black line for crisp contrast
            ctx.setLineDash([]);
            ctx.strokeStyle = '#000000';
            ctx.stroke(cachedPath.path);

            // 2nd pass: Animated white dashed marching ants
            ctx.setLineDash([4, 4]);
            ctx.lineDashOffset = -dashOffset;
            ctx.strokeStyle = '#ffffff';
            ctx.stroke(cachedPath.path);
            ctx.restore();
          }
      }

      // Transformation Handles
      if (tool === 'move' && !dragIsMoving) {
          const box = dragIsScaling && dragCurrentBox ? dragCurrentBox : selectionBoundingBox;
          if (box) {
            if (!dragIsScaling) {
                const hx = (box.x + box.w / 2) * z;
                const hy = (box.y - 1.5) * z;
                ctx.setLineDash([]); ctx.strokeStyle = 'white'; ctx.beginPath(); ctx.moveTo(hx, box.y * z); ctx.lineTo(hx, hy); ctx.stroke();
                ctx.fillStyle = dragIsRotating ? 'white' : 'rgba(255,255,255,0.8)';
                ctx.beginPath(); ctx.arc(hx, hy, 4, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = 'black'; ctx.stroke();
            }
            const hs = 4;
            const handles = [
                {x: box.x, y: box.y}, {x: box.x + box.w/2, y: box.y}, {x: box.x + box.w, y: box.y},
                {x: box.x + box.w, y: box.y + box.h/2}, {x: box.x + box.w, y: box.y + box.h},
                {x: box.x + box.w/2, y: box.y + box.h}, {x: box.x, y: box.y + box.h}, {x: box.x, y: box.y + box.h/2}
            ];
            ctx.fillStyle = 'white'; ctx.strokeStyle = 'black'; ctx.setLineDash([]);
            handles.forEach(h => {
                ctx.fillRect(h.x * z - hs, h.y * z - hs, hs*2, hs*2);
                ctx.strokeRect(h.x * z - hs, h.y * z - hs, hs*2, hs*2);
            });
          }
      }
      ctx.restore();
    } else {
      selectionPathCacheRef.current = null;
    }

    // 4. Draw Active Selection Preview (Rect/Ellipse/Lasso)
    if (isDrawing && startPos && cursorPos) {
        ctx.save();
        ctx.translate(px, py);
        const minX = Math.min(startPos.x, cursorPos.x);
        const maxX = Math.max(startPos.x, cursorPos.x);
        const minY = Math.min(startPos.y, cursorPos.y);
        const maxY = Math.max(startPos.y, cursorPos.y);
        const rx = minX * z;
        const ry = minY * z;
        const rw = (maxX - minX + 1) * z;
        const rh = (maxY - minY + 1) * z;
        ctx.beginPath();
        if (tool === 'rect-select') {
            ctx.rect(rx, ry, rw, rh);
        } else if (tool === 'ellipse-select') {
            ctx.ellipse(rx + rw/2, ry + rh/2, rw/2, rh/2, 0, 0, 2 * Math.PI);
        }
        ctx.lineWidth = 1;
        ctx.setLineDash([]); ctx.strokeStyle = '#000000'; ctx.stroke();
        ctx.setLineDash([4, 4]); ctx.lineDashOffset = -dashOffset; ctx.strokeStyle = '#ffffff'; ctx.stroke();
        ctx.restore();
    }

    // 5. Draw Lasso/PolyLasso Points
    if (polyPoints.length > 0) {
        ctx.save();
        ctx.translate(px, py);
        ctx.beginPath();
        ctx.moveTo(polyPoints[0].x * z + z/2, polyPoints[0].y * z + z/2);
        for(let i=1; i<polyPoints.length; i++) ctx.lineTo(polyPoints[i].x * z + z/2, polyPoints[i].y * z + z/2);
        if (cursorPos && (tool === 'lasso-select' || tool === 'poly-lasso-select')) ctx.lineTo(cursorPos.x * z + z/2, cursorPos.y * z + z/2);
        ctx.lineWidth = 1;
        ctx.setLineDash([]); ctx.strokeStyle = '#000000'; ctx.stroke();
        ctx.setLineDash([4, 4]); ctx.lineDashOffset = -dashOffset; ctx.strokeStyle = '#ffffff'; ctx.stroke();
        ctx.restore();
    }

    // 5b. Draw Live Filled-Shape Vector Preview (instant GPU overlay for 4K filled-rect / filled-ellipse)
    const shapePreview = getLiveShapePreview();
    if (shapePreview && shapePreview.projectId === projectId) {
        const rects: { l: number; t: number; r: number; b: number }[] = [
          { l: shapePreview.left, t: shapePreview.top, r: shapePreview.right, b: shapePreview.bottom },
        ];
        if (symmetryX) {
          rects.push({
            l: width - 1 - shapePreview.right,
            t: shapePreview.top,
            r: width - 1 - shapePreview.left,
            b: shapePreview.bottom,
          });
        }
        if (symmetryY) {
          rects.push({
            l: shapePreview.left,
            t: height - 1 - shapePreview.bottom,
            r: shapePreview.right,
            b: height - 1 - shapePreview.top,
          });
        }
        if (symmetryX && symmetryY) {
          rects.push({
            l: width - 1 - shapePreview.right,
            t: height - 1 - shapePreview.bottom,
            r: width - 1 - shapePreview.left,
            b: height - 1 - shapePreview.top,
          });
        }

        ctx.save();
        ctx.translate(px, py);
        ctx.beginPath();
        ctx.rect(0, 0, width * z, height * z);
        ctx.clip();

        ctx.beginPath();
        for (let i = 0; i < rects.length; i++) {
          const item = rects[i];
          const rx = item.l * z;
          const ry = item.t * z;
          const rw = (item.r - item.l + 1) * z;
          const rh = (item.b - item.t + 1) * z;
          if (shapePreview.tool === 'filled-rect') {
            ctx.rect(rx, ry, rw, rh);
          } else {
            ctx.moveTo(rx + rw, ry + rh / 2);
            ctx.ellipse(rx + rw / 2, ry + rh / 2, rw / 2, rh / 2, 0, 0, Math.PI * 2);
          }
        }

        ctx.save();
        ctx.globalAlpha = shapePreview.isShading ? 0.25 : 0.65;
        ctx.fillStyle = shapePreview.isShading ? '#ffffff' : shapePreview.colorHex;
        ctx.fill();
        ctx.restore();

        ctx.lineWidth = 1;
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
        ctx.stroke();
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = -dashOffset;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.restore();
    }

    // 6. Draw Brush Preview (Optimized with direct rect & contour caching)
    const isBrushTool = ['pencil', 'eraser', 'smudge', 'blur', 'sharpen', 'color-replace'].includes(tool);
    const isOtherToolWithPreview = ['bucket', 'line', 'rect', 'filled-rect', 'ellipse', 'filled-ellipse', 'eyedropper'].includes(tool);
    if (cursorPos && !drag && (isBrushTool || (!isDrawing && isOtherToolWithPreview))) {
        const { x, y } = cursorPos;
        const size = (tool === 'bucket' || tool === 'eyedropper') ? 1 : brushSize;
        const startOffset = Math.floor(size / 2);
        const variants = [{ x, y }];
        if (symmetryX) variants.push({ x: width - 1 - x, y: y });
        if (symmetryY) variants.push({ x: x, y: height - 1 - y });
        if (symmetryX && symmetryY) variants.push({ x: width - 1 - x, y: height - 1 - y });

        ctx.save();
        ctx.translate(px, py);
        ctx.beginPath();
        
        const isSquare = brushShape === 'square' || size <= 1 || ['bucket', 'eyedropper'].includes(tool);

        if (isSquare) {
          variants.forEach(variant => {
            const bx = (variant.x - startOffset) * z;
            const by = (variant.y - startOffset) * z;
            const bw = size * z;
            ctx.rect(bx, by, bw, bw);
          });
        } else {
          const circleSegments = getCircleContour(size);
          variants.forEach(variant => {
            const ox = (variant.x - startOffset) * z;
            const oy = (variant.y - startOffset) * z;
            for (let i = 0; i < circleSegments.length; i++) {
              const seg = circleSegments[i];
              ctx.moveTo(ox + seg.x1 * z, oy + seg.y1 * z);
              ctx.lineTo(ox + seg.x2 * z, oy + seg.y2 * z);
            }
          });
        }
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
    }

    // 7. Interactive Crop Overlay (Darkened Scrim, Expansion Preview, Guides, Pro Handles & Live Readout)
    if (tool === 'crop' && cropRect) {
      const activeCrop = cropDragRef.current?.currentRect ?? cropRect;
      const activeGuides = cropDragRef.current?.guides ?? [];
      const activeHandle = cropDragRef.current?.handle ?? cropHoverHandleRef.current;
      const isDraggingNow = cropDragRef.current !== null;
      const vw = containerSize.width || canvas.width / dpr;
      const vh = containerSize.height || canvas.height / dpr;

      const rx = px + activeCrop.x * z;
      const ry = py + activeCrop.y * z;
      const rw = activeCrop.w * z;
      const rh = activeCrop.h * z;

      ctx.save();

      // 7a. Darkened scrim outside crop rectangle using evenodd cutout
      ctx.beginPath();
      ctx.rect(0, 0, vw, vh);
      ctx.rect(rx, ry, rw, rh);
      ctx.fillStyle = isDraggingNow ? 'rgba(0, 0, 0, 0.68)' : 'rgba(0, 0, 0, 0.56)';
      ctx.fill('evenodd');

      // 7b. Highlight expanded transparent region outside original canvas bounds
      const expandsCanvas =
        activeCrop.x < 0 ||
        activeCrop.y < 0 ||
        activeCrop.x + activeCrop.w > width ||
        activeCrop.y + activeCrop.h > height;
      if (expandsCanvas) {
        const origX = px;
        const origY = py;
        const origW = width * z;
        const origH = height * z;

        ctx.save();
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.clip();

        // Subtle cool tint on expanded padding area outside original canvas
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.rect(origX, origY, origW, origH);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.09)';
        ctx.fill('evenodd');

        // Crisp dashed border marking original canvas boundary
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.7)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(Math.round(origX) + 0.5, Math.round(origY) + 0.5, Math.round(origW), Math.round(origH));
        ctx.restore();
      }

      // 7c. Composition Guides (Rule of Thirds / Center Crosshair)
      if (cropGuideMode !== 'none' && rw >= 24 && rh >= 24) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.clip();
        ctx.strokeStyle = isDraggingNow ? 'rgba(255, 255, 255, 0.44)' : 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (cropGuideMode === 'thirds') {
          const x1 = Math.round(rx + rw / 3) + 0.5;
          const x2 = Math.round(rx + (rw * 2) / 3) + 0.5;
          const y1 = Math.round(ry + rh / 3) + 0.5;
          const y2 = Math.round(ry + (rh * 2) / 3) + 0.5;
          ctx.moveTo(x1, ry); ctx.lineTo(x1, ry + rh);
          ctx.moveTo(x2, ry); ctx.lineTo(x2, ry + rh);
          ctx.moveTo(rx, y1); ctx.lineTo(rx + rw, y1);
          ctx.moveTo(rx, y2); ctx.lineTo(rx + rw, y2);
        } else if (cropGuideMode === 'center') {
          const cxLine = Math.round(rx + rw / 2) + 0.5;
          const cyLine = Math.round(ry + rh / 2) + 0.5;
          ctx.moveTo(cxLine, ry); ctx.lineTo(cxLine, ry + rh);
          ctx.moveTo(rx, cyLine); ctx.lineTo(rx + rw, cyLine);
        }
        ctx.stroke();
        ctx.restore();
      }

      // 7d. Snap Guides (visible during active drag when snapping to canvas or content edges)
      if (isDraggingNow && activeGuides.length > 0) {
        ctx.save();
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        for (const g of activeGuides) {
          ctx.strokeStyle = g.kind === 'content' ? 'rgba(251, 191, 36, 0.9)' : 'rgba(56, 189, 248, 0.9)';
          ctx.beginPath();
          if (g.axis === 'x') {
            const gx = Math.round(px + g.pos * z) + 0.5;
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, vh);
          } else {
            const gy = Math.round(py + g.pos * z) + 0.5;
            ctx.moveTo(0, gy);
            ctx.lineTo(vw, gy);
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      // 7e. Crisp High-Contrast Crop Border
      const bx = Math.round(rx) + 0.5;
      const by = Math.round(ry) + 0.5;
      const bw = Math.max(1, Math.round(rw));
      const bh = Math.max(1, Math.round(rh));

      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.lineWidth = 3;
      ctx.strokeRect(bx, by, bw, bh);

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, bw, bh);

      // 7f. Pro L-Bracket Corner Handles & Edge Bars
      const armLen = Math.min(16, Math.max(8, Math.min(bw, bh) * 0.35));
      const armThick = 3.5;

      const drawCornerBracket = (
        handleId: CropHandle,
        cx: number,
        cy: number,
        dirX: 1 | -1,
        dirY: 1 | -1
      ) => {
        const isHot = activeHandle === handleId;
        const ox = cx - dirX * 1.5;
        const oy = cy - dirY * 1.5;
        ctx.beginPath();
        ctx.moveTo(ox + dirX * armLen, oy);
        ctx.lineTo(ox, oy);
        ctx.lineTo(ox, oy + dirY * armLen);

        ctx.lineCap = 'square';
        ctx.lineJoin = 'miter';
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
        ctx.lineWidth = armThick + 2.5;
        ctx.stroke();

        ctx.strokeStyle = isHot ? '#3b82f6' : '#ffffff';
        ctx.lineWidth = armThick;
        ctx.stroke();
      };

      drawCornerBracket('nw', rx, ry, 1, 1);
      drawCornerBracket('ne', rx + rw, ry, -1, 1);
      drawCornerBracket('se', rx + rw, ry + rh, -1, -1);
      drawCornerBracket('sw', rx, ry + rh, 1, -1);

      // Midpoint edge bars (only when side is wide enough so handles stay uncluttered)
      const drawEdgeBar = (
        handleId: CropHandle,
        x1: number,
        y1: number,
        x2: number,
        y2: number
      ) => {
        const isHot = activeHandle === handleId;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
        ctx.lineWidth = 5.5;
        ctx.stroke();
        ctx.strokeStyle = isHot ? '#3b82f6' : '#ffffff';
        ctx.lineWidth = 3;
        ctx.stroke();
      };

      const barHalf = 10;
      if (bw >= 44) {
        const mx = rx + rw / 2;
        drawEdgeBar('n', mx - barHalf, ry - 1, mx + barHalf, ry - 1);
        drawEdgeBar('s', mx - barHalf, ry + rh + 1, mx + barHalf, ry + rh + 1);
      }
      if (bh >= 44) {
        const my = ry + rh / 2;
        drawEdgeBar('w', rx - 1, my - barHalf, rx - 1, my + barHalf);
        drawEdgeBar('e', rx + rw + 1, my - barHalf, rx + rw + 1, my + barHalf);
      }

      // 7g. Live Dimension Readout Pill anchored cleanly to crop frame
      const posSuffix =
        activeCrop.x !== 0 || activeCrop.y !== 0
          ? `  ·  ${activeCrop.x}, ${activeCrop.y}`
          : '';
      const label = `${activeCrop.w} × ${activeCrop.h} px${posSuffix}`;
      ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
      const textMetrics = ctx.measureText(label);
      const pillPadX = 8;
      const pillW = Math.ceil(textMetrics.width + pillPadX * 2);
      const pillH = 22;

      let pillX = rx + rw / 2 - pillW / 2;
      let pillY = ry - pillH - 10;
      if (pillY < 10) {
        pillY = ry + rh + 10;
        if (pillY + pillH > vh - 64) {
          pillY = Math.max(10, ry + 10);
        }
      }
      pillX = Math.max(10, Math.min(vw - pillW - 10, pillX));

      ctx.fillStyle = 'rgba(20, 20, 23, 0.92)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f4f4f5';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(label, pillX + pillW / 2, pillY + pillH / 2 + 0.5);

      ctx.restore();
    }

    ctx.restore();
  }, [projectId, containerSize, showGrid, width, height, symmetryX, symmetryY, tool, brushSize, brushShape, selectionMask, selectionBorderSegments, selectionBoundingBox, startPos, polyPoints, isDrawing, activeTransformMode, cropRect, cropGuideMode, cropHoverHandle]);

  useLayoutEffect(() => {
    renderUIRef.current = renderUI;
  });

  useEffect(() => {
    renderUI();
  }, [renderUI]);

  const hasMarchingAnts = Boolean(
    (selectionMask && selectionMask.size > 0) || 
    polyPoints.length > 0 || 
    (isDrawing && startPos && ['rect-select', 'ellipse-select', 'lasso-select'].includes(tool))
  );

  useEffect(() => {
    if (!hasMarchingAnts) return;

    let animId: number;
    let lastTime = performance.now();

    const animate = (time: number) => {
      if (time - lastTime >= 40) {
        lastTime = time;
        renderUIRef.current();
      }
      animId = requestAnimationFrame(animate);
    };

    animId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(animId);
  }, [hasMarchingAnts]);

  const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
  const spriteLeft = pan.x;
  const spriteTop = pan.y;
  const spriteRight = pan.x + width * localZoom;
  const spriteBottom = pan.y + height * localZoom;
  const clipLeft = Math.max(0, spriteLeft);
  const clipTop = Math.max(0, spriteTop);
  const clipRight = Math.min(containerSize.width, spriteRight);
  const clipBottom = Math.min(containerSize.height, spriteBottom);
  const hasVisibleSprite = clipRight > clipLeft && clipBottom > clipTop;

  const isCropTool = tool === 'crop' && Boolean(cropRect);
  const effectiveCursor = isCropTool
    ? getCropHandleCursor(cropHoverHandle)
    : showCursor && useCustomCursor
      ? 'none'
      : 'crosshair';
  const showPixelCrosshair = showCursor && useCustomCursor && !isCropTool;
  const cropChanged = cropRect ? !isFullCanvasCrop(cropRect, width, height) : false;

  return (
    <div 
        ref={containerRef}
        className="w-full h-full flex-1 bg-canvas overflow-hidden relative shadow-inner border-l border-r border-background touch-none"
        style={{ cursor: effectiveCursor }}
        onMouseEnter={(e) => { refreshContainerRect(); mousePosRef.current = { x: e.clientX, y: e.clientY }; setShowCursor(true); }}
        onMouseLeave={() => {
          setShowCursor(false);
          cursorPosRef.current = null;
          lastReportedCoordsRef.current = null;
          scheduleRenderUI();
          if (onMousePosUpdate) onMousePosUpdate(null);
          if (!cropDragRef.current) {
            handlePointerUp();
          }
        }}
        onMouseDown={(e) => {
          if (e.target instanceof Element && e.target.closest('[data-canvas-ui]')) return;
          handlePointerDown(e.clientX, e.clientY, getModifiers(e), e.button);
        }}
        onMouseMove={(e) => handlePointerMove(e.clientX, e.clientY, getModifiers(e))}
        onMouseUp={handlePointerUp}
        onDoubleClick={(e) => {
          if (e.target instanceof Element && e.target.closest('[data-canvas-ui]')) return;
          if (tool === 'poly-lasso-select' && polyPoints.length > 2) {
            combineSelection(getPolygonSelection(polyPoints, width, height));
            setPolyPoints([]);
            return;
          }
          if (tool === 'crop' && cropRect) {
            const screen = getScreenCoords(e.clientX, e.clientY);
            if (screen) {
              const hit = hitTestCropHandle(
                screen.sx,
                screen.sy,
                cropRect,
                panRef.current.x,
                panRef.current.y,
                zoomRef.current,
                false
              );
              if (hit !== 'new') {
                handleApplyCropWithAnchor();
              }
            }
          }
        }}
        onDragEnter={handleCanvasDragEnter}
        onDragOver={handleCanvasDragOver}
        onDragLeave={handleCanvasDragLeave}
        onDrop={handleCanvasDrop}
    >
      {/* Reference Image Layer */}
      {referenceImage && referenceImage.visible && (
        <div 
          ref={referenceImageElRef}
          className="absolute top-0 left-0 pointer-events-none"
          style={{
            transform: `translate(${pan.x + referenceImage.x * localZoom}px, ${pan.y + referenceImage.y * localZoom}px) scale(${referenceImage.scale * localZoom})`,
            opacity: referenceImage.opacity / 100,
            transformOrigin: 'top left',
          }}
        >
          <img src={referenceImage.url} className="block" alt="Reference" referrerPolicy="no-referrer" />
        </div>
      )}

      {/* Viewport-Clamped Checkerboard Backdrop (imperatively positioned during pan/zoom gestures) */}
      <div
        ref={checkerboardRef}
        className="absolute top-0 left-0 shadow-2xl pointer-events-none"
        style={{
          display: hasVisibleSprite ? 'block' : 'none',
          width: `${Math.max(0, clipRight - clipLeft)}px`,
          height: `${Math.max(0, clipBottom - clipTop)}px`,
          transform: `translate(${clipLeft}px, ${clipTop}px)`,
          transformOrigin: 'top left',
          backgroundImage: 'conic-gradient(var(--checker-a) 90deg, var(--checker-b) 90deg 180deg, var(--checker-a) 180deg 270deg, var(--checker-b) 270deg)',
          backgroundPosition: `${spriteLeft - clipLeft}px ${spriteTop - clipTop}px`,
          backgroundSize: '32px 32px',
        }}
      />

      {/* Viewport-Sized Art Canvas (Main Sprite + GPU Tiled Mode Overlays) */}
      <canvas
        ref={artCanvasRef}
        width={Math.floor(containerSize.width * dpr)}
        height={Math.floor(containerSize.height * dpr)}
        style={{ width: `${containerSize.width}px`, height: `${containerSize.height}px` }}
        className="absolute inset-0 pointer-events-none"
      />

      {/* UI Overlay Layer (Grid, Selection, Handles) */}
      <canvas
        ref={uiCanvasRef}
        width={Math.floor(containerSize.width * dpr)}
        height={Math.floor(containerSize.height * dpr)}
        style={{ width: `${containerSize.width}px`, height: `${containerSize.height}px` }}
        className="absolute inset-0 pointer-events-none"
      />

      {showPixelCrosshair && (
        <div
          ref={(el) => {
            cursorRef.current = el;
            if (el) {
              el.style.transform = `translate(${mousePosRef.current.x}px, ${mousePosRef.current.y}px)`;
            }
          }}
          className="fixed top-0 left-0 pointer-events-none z-[9999] mix-blend-difference"
          style={{
            width: '24px',
            height: '24px',
            marginLeft: '-12px',
            marginTop: '-12px',
            backgroundImage: `url('${CURSOR_URI}')`,
            backgroundSize: 'contain',
            backgroundRepeat: 'no-repeat',
          }}
        />
      )}

      {/* Floating On-Canvas Crop Action Bar */}
      {isCropTool && cropRect && (
        <div
          data-canvas-ui="crop-bar"
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-lg border border-border-strong bg-card/95 px-2 py-1.5 shadow-2xl backdrop-blur-sm"
        >
          <div className="hidden sm:flex items-center gap-1.5 px-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
            <Crop size={12} className="text-primary shrink-0" />
            <span className="font-medium text-foreground">
              {cropRect.w}×{cropRect.h}
            </span>
            {cropChanged && (
              <span className="text-muted-foreground/80">
                (from {width}×{height})
              </span>
            )}
          </div>

          <div className="hidden sm:block h-4 w-px bg-border" />

          {onCropFitContent && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onCropFitContent}
              title="Fit crop tightly to non-transparent pixels"
              className="whitespace-nowrap shrink-0 text-muted-foreground hover:text-foreground"
            >
              <Scissors size={12} />
              <span>Trim</span>
            </Button>
          )}

          {onCropReset && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={!cropChanged}
              onClick={onCropReset}
              title="Reset crop to full canvas"
              className="whitespace-nowrap shrink-0 text-muted-foreground hover:text-foreground"
            >
              <RotateCcw size={12} />
              <span className="hidden sm:inline">Reset</span>
            </Button>
          )}

          <div className="h-4 w-px bg-border" />

          {onCropCancel && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onCropCancel}
              className="whitespace-nowrap shrink-0"
            >
              <X size={12} />
              <span>Cancel</span>
            </Button>
          )}

          {onCropApply && (
            <Button
              type="button"
              variant="primary"
              size="xs"
              onClick={handleApplyCropWithAnchor}
              className="whitespace-nowrap shrink-0"
            >
              <Check size={12} />
              <span>Apply</span>
            </Button>
          )}
        </div>
      )}

      {isFileDragOver && (
        <div className="pointer-events-none absolute inset-2 z-50 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-primary bg-primary/10 backdrop-blur-[1px]">
          <div className="flex items-center gap-2 rounded-md border border-primary/40 bg-card/95 px-3.5 py-2 shadow-lg">
            <Layers size={16} className="text-primary" />
            <span className="text-xs font-semibold text-foreground">
              Drop image(s) to add as layers
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
