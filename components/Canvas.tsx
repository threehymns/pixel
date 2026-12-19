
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
  CanvasGuide,
  Slice,
} from '../types';
import { 
  getIndex,
  getRectSelection, getEllipseSelection, getPolygonSelection, getWandSelection,
  getCompositePixelsForWand, getLayersContentBounds,
  getPackedPalette255, pixelToPackedImageData, createRgbaImageDataView,
  getMergedSelectionSegments, Segment, getSelectionBoundingBox,
  getLayerParentMap, isLayerVisible, getEffectiveLayerOpacity, isLayerMovementLocked,
  getCompositeOp, applyCustomBlendOnCanvas, SelectionMask,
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
import { setCursorPixelSample, setLiveZoom } from '../hooks/useCursorStore';
import {
  publishCanvasViewport,
  requestCanvasFit,
  requestCanvasZoom,
  subscribeCanvasViewportCommand,
} from '../hooks/useViewportStore';
import {
  ArrowRightLeft,
  Check,
  Crop,
  Edit2,
  Layers,
  LayoutGrid,
  Lock,
  Plus,
  RotateCcw,
  Scissors,
  Trash2,
  X,
} from './Icons';
import { Button } from './ui/button';
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarSeparator,
} from './ui/toolbar';
import {
  Tooltip,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
} from './ui/tooltip';
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  createMenuController,
} from './ui/menu';
import { CanvasRulers } from './viewport/CanvasRulers';
import {
  DEFAULT_GUIDE_COLOR,
  RULER_THICKNESS,
  computeFitRectViewport,
  dedupeGuides,
  formatPackedPixelSample,
  getBackdropStyleCss,
  getNextZoomStop,
  hitTestGuide,
  snapGuidePosition,
  snapZoomValue,
} from './viewport/viewportUtils';
import {
  updateViewportOverlaySettings,
  useViewportOverlaySettings,
} from './viewport/viewportSettings';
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
  isSameCropRect,
  snapCropCoord,
  summarizeCropChange,
} from '../utils/crop';
import {
  TransformHandle,
  TransformScaleHandle,
  ScaleTransformResult,
  ROTATE_STEM_SCREEN_PX,
  applyScaleDrag,
  computeMarqueeRect,
  computeRotationAngle,
  constrainMoveDelta,
  getTransformHandleCursor,
  hitTestTransformHandle,
  isRotateHandle,
  isScaleHandle,
  resolveSelectionBooleanMode,
  snapPolyPoint45,
} from '../utils/transform';
import {
  subscribeLiveStroke,
  getLiveStroke,
  LiveStrokePayload,
  subscribeLiveShapePreview,
  getLiveShapePreview,
  subscribeLiveEyedropper,
  getLiveEyedropper,
  getLastStrokeAnchor,
  subscribeLiveLayerOpacity,
  getLiveLayerOpacity,
  LiveLayerOpacityPreview,
} from '../hooks/useLiveStrokeStore';
import { getBrushContour } from '../utils/brushEngine';
import { MIN_ZOOM, MAX_ZOOM } from '../constants';

const PAINT_SECONDARY_TOOLS: ReadonlySet<ToolType> = new Set([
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
  'eyedropper',
]);

const ALT_EYEDROPPER_HOVER_TOOLS: ReadonlySet<ToolType> = new Set([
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

const BRUSH_CHAIN_HOVER_TOOLS: ReadonlySet<ToolType> = new Set([
  'pencil',
  'eraser',
  'smudge',
  'blur',
  'sharpen',
  'color-replace',
]);

const SHAPE_DRAG_TOOLS: ReadonlySet<ToolType> = new Set([
  'line',
  'rect',
  'filled-rect',
  'ellipse',
  'filled-ellipse',
]);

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

interface TransformLayerPreview {
  layerId: string;
  floatCanvas: HTMLCanvasElement;
  bgCanvas: HTMLCanvasElement;
}

interface TransformPreviewCache {
  layers: Map<string, TransformLayerPreview>;
  singleLayerId: string | null;
  box: { x: number; y: number; w: number; h: number };
}

interface TransformDragState {
  mode: 'move' | 'rotate' | 'scale' | 'pivot';
  hasExplicitSelection: boolean;
  targetSelection: SelectionMask;
  startFloatX: number;
  startFloatY: number;
  moveStart: Position;
  moveOffset: Position;
  constrainAxis: 'h' | 'v' | 'diag-pos' | 'diag-neg' | null;
  duplicate: boolean;
  rotationPivot: Position;
  startPointerAngle: number;
  rotationAngle: number;
  rotationDeg: number;
  rotationSnapped: boolean;
  scaleHandle: TransformScaleHandle | null;
  initialBox: { x: number; y: number; w: number; h: number };
  currentBox: ScaleTransformResult;
  scaleAspectLocked: boolean;
  scaleSymmetric: boolean;
  lastClientX: number;
  lastClientY: number;
}

interface SelectionDragState {
  kind: 'rect' | 'ellipse' | 'lasso' | 'move-outline';
  effectiveMode: SelectionMode;
  startPixel: Position;
  currentPixel: Position;
  startScreenX: number;
  startScreenY: number;
  movedBeyondClick: boolean;
  shiftHeldAtDown: boolean;
  altHeldAtDown: boolean;
  shiftReleasedSinceDown: boolean;
  altReleasedSinceDown: boolean;
  square: boolean;
  fromCenter: boolean;
  spaceDragging: boolean;
  spaceOffsetX: number;
  spaceOffsetY: number;
  spaceAnchorPixel: Position | null;
  outlineOffset: Position;
  outlineAxis: 'h' | 'v' | 'diag-pos' | 'diag-neg' | null;
  lastClientX: number;
  lastClientY: number;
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
  lastClientX: number;
  lastClientY: number;
  spaceDragging: boolean;
  spaceAnchorFloatX: number;
  spaceAnchorFloatY: number;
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

function isLayerMatchedByLivePreview(
  layerId: string,
  livePreview: LiveLayerOpacityPreview | null
): boolean {
  if (!livePreview) return false;
  if (livePreview.layerIds && livePreview.layerIds.length > 0) {
    return livePreview.layerIds.includes(layerId);
  }
  return livePreview.layerId === layerId;
}

function getLiveEffectiveLayerOpacity(
  layer: Layer,
  layers: Layer[],
  parentMap: Map<string, Layer | null>,
  liveOpacity: LiveLayerOpacityPreview | null
): number {
  if (!liveOpacity || liveOpacity.opacity === undefined) {
    return getEffectiveLayerOpacity(layer, layers, parentMap);
  }
  let opacity = 1;
  let current: Layer | null | undefined = layer;
  while (current) {
    const rawOp = isLayerMatchedByLivePreview(current.id, liveOpacity)
      ? liveOpacity.opacity
      : current.opacity != null && !isNaN(current.opacity)
        ? current.opacity
        : 100;
    opacity *= Math.max(0, Math.min(100, rawOp)) / 100;
    current = parentMap.get(current.id) ?? null;
  }
  return opacity * 100;
}

function getLiveLayerBlendMode(
  layer: Layer,
  livePreview: LiveLayerOpacityPreview | null
): Layer['blendMode'] {
  if (livePreview?.blendMode && isLayerMatchedByLivePreview(layer.id, livePreview)) {
    return livePreview.blendMode;
  }
  return layer.blendMode;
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

// Exact brush contour from shared brushEngine ensures preview matches painted pixels 1:1
const getCircleContour = (size: number): Segment[] => {
  const edges = getBrushContour(size, 'circle');
  const segments: Segment[] = new Array(edges.length);
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    segments[i] = { x1: e[0], y1: e[1], x2: e[2], y2: e[3] };
  }
  return segments;
};

interface CanvasProps {
  projectId: string;
  frames: Frame[];
  activeFrameIndex: number;
  layers: Layer[];
  activeLayerId: string;
  selectedLayerIds?: string[];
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
  wandTolerance?: number;
  wandSampleAllLayers?: boolean;
  rotationAlgorithm: 'nearest' | 'rotsprite';
  referenceImage: ProjectState['referenceImage'];
  onDrawStart: (pos: Position, modifiers: Modifiers) => void;
  onDraw: (x: number, y: number, modifiers: Modifiers) => void;
  onDrawEnd: () => void;
  onDrawCancel?: () => void;
  onSelectionUpdate: (sel: SelectionMask | null) => void;
  onMovePixels: (newSelection: SelectionMask | null, offset: Position, options?: { duplicate?: boolean }) => void;
  onRotatePixels: (newSelection: SelectionMask | null, angle: number, pivot: Position) => void;
  onScalePixels: (
    newSelection: SelectionMask | null,
    srcBox: { x: number; y: number; w: number; h: number },
    destBox: { x: number; y: number; w: number; h: number; flipX?: boolean; flipY?: boolean }
  ) => void;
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
  cropHasSelection?: boolean;
  onCropFitSelection?: () => void;
  guides?: CanvasGuide[];
  onUpdateGuides?: (guides: CanvasGuide[], actionLabel?: string) => void;
  onOpenGuideDialog?: (opts?: {
    mode?: 'single' | 'layout';
    editGuideId?: string;
    defaultOrientation?: 'horizontal' | 'vertical';
    defaultPosition?: number;
  }) => void;
  gridConfig?: ProjectState['grid'];
  slices?: Slice[];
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
  selectedLayerIds,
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
  wandTolerance = 0,
  wandSampleAllLayers = false,
  rotationAlgorithm,
  referenceImage,
  onDrawStart,
  onDraw,
  onDrawEnd,
  onDrawCancel,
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
  cropHasSelection = false,
  onCropFitSelection,
  guides = [],
  onUpdateGuides,
  onOpenGuideDialog,
  gridConfig,
  slices = [],
}) => {
  const overlaySettings = useViewportOverlaySettings();
  const overlaySettingsRef = useRef(overlaySettings);
  const guidesRef = useRef<readonly CanvasGuide[]>(guides);
  const onUpdateGuidesRef = useRef(onUpdateGuides);
  const gridConfigRef = useRef(gridConfig);
  useLayoutEffect(() => {
    overlaySettingsRef.current = overlaySettings;
    guidesRef.current = guides;
    onUpdateGuidesRef.current = onUpdateGuides;
    gridConfigRef.current = gridConfig;
  });

  const [hoveredGuideId, setHoveredGuideId] = useState<string | null>(null);
  const hoveredGuideIdRef = useRef<string | null>(null);
  const [isGuideDragging, setIsGuideDragging] = useState(false);
  const [activeGuideDragOrientation, setActiveGuideDragOrientation] = useState<'horizontal' | 'vertical' | null>(null);
  const guideDragRef = useRef<{
    guideId: string | null;
    isNew: boolean;
    orientation: 'horizontal' | 'vertical';
    effectiveOrientation?: 'horizontal' | 'vertical';
    position: number;
    color: string;
    overRuler: boolean;
    snappedTo: string | null;
    lastClientX: number;
    lastClientY: number;
  } | null>(null);
  const [guideMenu] = useState(() => createMenuController<{ guide: CanvasGuide }>());

  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [cropHoverHandle, setCropHoverHandle] = useState<CropHandle | null>(null);
  const [isCropDragging, setIsCropDragging] = useState(false);
  const cropDragRef = useRef<CropDragState | null>(null);
  const cropHoverHandleRef = useRef<CropHandle | null>(null);
  const lastCropCommitRef = useRef<{ projectId: string; rect: CropRect; oldW: number; oldH: number } | null>(null);
  const [transformHoverHandle, setTransformHoverHandle] = useState<TransformHandle>(null);
  const transformHoverHandleRef = useRef<TransformHandle>(null);
  const [altHoveringMove, setAltHoveringMove] = useState(false);
  const [altHoveringPaint, setAltHoveringPaint] = useState(false);
  const [shiftHoveringBrush, setShiftHoveringBrush] = useState(false);
  const [spacePanMode, setSpacePanMode] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const spacePanModeRef = useRef<boolean>(false);
  const panDragRef = useRef<{ lastClientX: number; lastClientY: number } | null>(null);
  const activeDrawSecondaryRef = useRef<boolean>(false);
  const spaceHeldDuringDrawRef = useRef<boolean>(false);
  const lastDrawClientRef = useRef<{ x: number; y: number } | null>(null);
  const isDrawingRef = useRef<boolean>(false);
  const [selectionHoverMoveOutline, setSelectionHoverMoveOutline] = useState(false);
  const [isSelectionMovingOutline, setIsSelectionMovingOutline] = useState(false);
  const [customPivot, setCustomPivot] = useState<Position | null>(null);
  const customPivotRef = useRef<Position | null>(null);
  const selectionDragRef = useRef<SelectionDragState | null>(null);
  const [isSelectionDragging, setIsSelectionDragging] = useState(false);
  const polyEffectiveModeRef = useRef<SelectionMode>('replace');
  const polyShiftRef = useRef<boolean>(false);
  const polyHoverCloseRef = useRef<boolean>(false);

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
  const transformOverlayOnPresentRef = useRef<boolean>(false);
  const transformOverlayEffOpacityRef = useRef<number>(100);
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

  const editableTransformLayerIds = useMemo(() => {
    const candidates = selectedLayerIds && selectedLayerIds.length > 0 ? selectedLayerIds : [activeLayerId];
    const layerMap = new Map<string, Layer>(layers.map((l) => [l.id, l]));
    const parentMap = getLayerParentMap(layers);
    return candidates.filter((id) => {
      const layer = layerMap.get(id);
      return layer && layer.type !== 'group' && !isLayerMovementLocked(layer, layers, parentMap);
    });
  }, [layers, selectedLayerIds, activeLayerId]);

  const transformTargetBox = useMemo(() => {
    if (selectionMask && selectionMask.size > 0 && selectionBoundingBox) {
      return selectionBoundingBox;
    }
    if (tool !== 'move') return null;
    const frame = frames[activeFrameIndex];
    if (!frame || editableTransformLayerIds.length === 0) return null;
    return getLayersContentBounds(frame.layerData, editableTransformLayerIds, width, height);
  }, [selectionMask, selectionBoundingBox, tool, frames, activeFrameIndex, editableTransformLayerIds, width, height]);

  // Reset custom rotation pivot when selection, active layer, frame, or project changes
  useEffect(() => {
    customPivotRef.current = null;
    setCustomPivot(null);
  }, [selection, activeLayerId, activeFrameIndex, projectId]);
  
  const callbacks = useRef({ onDrawStart, onDraw, onDrawEnd, onDrawCancel });
  useEffect(() => {
    callbacks.current = { onDrawStart, onDraw, onDrawEnd, onDrawCancel };
  }, [onDrawStart, onDraw, onDrawEnd, onDrawCancel]);

  const [isDrawing, setIsDrawing] = useState(false);
  useLayoutEffect(() => {
    isDrawingRef.current = isDrawing;
  }, [isDrawing]);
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

    if (cw > 0 && ch > 0 && curZoom > 0) {
      publishCanvasViewport({
        projectId: liveStateRef.current.projectId,
        pan: { x: curPan.x, y: curPan.y },
        zoom: curZoom,
        containerWidth: cw,
        containerHeight: ch,
        spriteWidth: w,
        spriteHeight: h,
      });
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
      setCursorPixelSample(null);
      publishCanvasViewport(null);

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
        transformPreviewRef.current.layers.forEach((entry) => {
          releaseCanvas(entry.floatCanvas);
          releaseCanvas(entry.bgCanvas);
        });
        transformPreviewRef.current = null;
        transformOverlayOnPresentRef.current = false;
        transformOverlayEffOpacityRef.current = 100;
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

  useEffect(() => {
    return subscribeCanvasViewportCommand((cmd) => {
      const live = liveStateRef.current;
      if (cmd.projectId !== live.projectId) return;
      const { width: cw, height: ch } = containerSizeRef.current;
      if (cw <= 0 || ch <= 0) return;

      const inset = overlaySettingsRef.current.showRulers ? RULER_THICKNESS : 0;
      const usableW = Math.max(64, cw - inset);
      const usableH = Math.max(64, ch - inset);
      const centerX = inset + usableW / 2;
      const centerY = inset + usableH / 2;

      if (cmd.type === 'center-on') {
        const curZoom = zoomRef.current;
        const nextPan = {
          x: centerX - cmd.spriteX * curZoom,
          y: centerY - cmd.spriteY * curZoom,
        };
        applyImperativeViewport(nextPan, curZoom, false);
        return;
      }

      if (cmd.type === 'set-zoom') {
        const curZoom = zoomRef.current;
        const curPan = panRef.current;
        const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cmd.zoom));
        const anchorSpriteX = cmd.centerSprite
          ? live.width / 2
          : (centerX - curPan.x) / curZoom;
        const anchorSpriteY = cmd.centerSprite
          ? live.height / 2
          : (centerY - curPan.y) / curZoom;
        const nextPan = {
          x: centerX - anchorSpriteX * nextZoom,
          y: centerY - anchorSpriteY * nextZoom,
        };
        applyImperativeViewport(nextPan, nextZoom, true);
        return;
      }

      if (cmd.type === 'fit') {
        const fitted = computeFitRectViewport(
          { x: 0, y: 0, w: live.width, h: live.height },
          cw,
          ch,
          {
            padding: 48,
            insetLeft: inset,
            insetTop: inset,
            integerSnap: overlaySettingsRef.current.integerZoomSnap,
          }
        );
        applyImperativeViewport(fitted.pan, fitted.zoom, true);
        return;
      }

      if (cmd.type === 'fit-rect') {
        const fitted = computeFitRectViewport(cmd.rect, cw, ch, {
          padding: 56,
          insetLeft: inset,
          insetTop: inset,
          integerSnap: overlaySettingsRef.current.integerZoomSnap,
        });
        applyImperativeViewport(fitted.pan, fitted.zoom, true);
      }
    });
  }, [applyImperativeViewport]);

  const [startPos, setStartPos] = useState<Position | null>(null);
  const [polyPoints, setPolyPoints] = useState<Position[]>([]);

  const [activeTransformMode, setActiveTransformMode] = useState<'move' | 'rotate' | 'scale' | 'pivot' | null>(null);

  // Clear stale polygonal lasso points when switching tools or projects
  useEffect(() => {
    if (tool !== 'poly-lasso-select') {
      setPolyPoints([]);
      polyHoverCloseRef.current = false;
    }
  }, [tool, projectId]);

  const releaseTransformPreview = useCallback(() => {
    const tp = transformPreviewRef.current;
    if (tp) {
      tp.layers.forEach((entry) => {
        if (presentSourceRef.current === entry.bgCanvas) {
          presentSourceRef.current = null;
        }
        if (mipmapsRef.current.source === entry.bgCanvas) {
          for (let i = 0; i < mipmapsRef.current.levels.length; i++) {
            releaseCanvas(mipmapsRef.current.levels[i].canvas);
          }
          mipmapsRef.current.levels = [];
          mipmapsRef.current.source = null;
          mipmapsRef.current.dirty = true;
        }
        releaseCanvas(entry.floatCanvas);
        releaseCanvas(entry.bgCanvas);
      });
      transformPreviewRef.current = null;
    }
  }, []);

  const buildTransformPreview = useCallback(
    (sel: SelectionMask, box: { x: number; y: number; w: number; h: number }): boolean => {
      releaseTransformPreview();
      const frame = frames[activeFrameIndex];
      if (!frame || box.w <= 0 || box.h <= 0 || editableTransformLayerIds.length === 0) {
        return false;
      }

      const paletteUint32 = getPackedPalette255(palette);
      const bx = box.x;
      const by = box.y;
      const bw = box.w;
      const bh = box.h;

      // Build non-rectangular mask canvas once and share across all transformed layers
      let sharedMaskCanvas: HTMLCanvasElement | null = null;
      if (!sel.isRect) {
        sharedMaskCanvas = document.createElement('canvas');
        sharedMaskCanvas.width = bw;
        sharedMaskCanvas.height = bh;
        const maskCtx = sharedMaskCanvas.getContext('2d');
        if (maskCtx) {
          const maskImg = maskCtx.createImageData(bw, bh);
          const mask32 = new Uint32Array(maskImg.data.buffer);
          sel.forEachCoord((px, py) => {
            const lx = px - bx;
            const ly = py - by;
            if (lx >= 0 && lx < bw && ly >= 0 && ly < bh) {
              mask32[ly * bw + lx] = 0xffffffff;
            }
          });
          maskCtx.putImageData(maskImg, 0, 0);
        }
      }

      const previewLayers = new Map<string, TransformLayerPreview>();

      for (let i = 0; i < editableTransformLayerIds.length; i++) {
        const layerId = editableTransformLayerIds[i];
        const rawLayerData = frame.layerData[layerId];
        const layerData = resolveHydratedPixelGrid(rawLayerData);
        if (!layerData) continue;

        const cached = layerCanvasCacheRef.current.get(layerId);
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
        const gpuSource: CanvasImageSource | null = cacheHit ? cached.canvas : validSeedBmp;

        const floatCanvas = document.createElement('canvas');
        floatCanvas.width = bw;
        floatCanvas.height = bh;
        const floatCtx = floatCanvas.getContext('2d');
        if (!floatCtx) continue;

        const bgCanvas = document.createElement('canvas');
        bgCanvas.width = width;
        bgCanvas.height = height;
        const bgCtx = bgCanvas.getContext('2d');
        if (!bgCtx) {
          releaseCanvas(floatCanvas);
          continue;
        }

        if (gpuSource) {
          bgCtx.drawImage(gpuSource, 0, 0);
        } else {
          uploadPixelsToCanvas(bgCtx, layerData, width, height, colorMode, paletteUint32, () =>
            bgCtx.createImageData(width, height)
          );
        }

        if (sel.isRect) {
          floatCtx.drawImage(gpuSource || bgCanvas, bx, by, bw, bh, 0, 0, bw, bh);
          bgCtx.clearRect(bx, by, bw, bh);
        } else if (sharedMaskCanvas) {
          floatCtx.drawImage(gpuSource || bgCanvas, bx, by, bw, bh, 0, 0, bw, bh);
          floatCtx.globalCompositeOperation = 'destination-in';
          floatCtx.drawImage(sharedMaskCanvas, 0, 0);
          floatCtx.globalCompositeOperation = 'source-over';

          bgCtx.globalCompositeOperation = 'destination-out';
          bgCtx.drawImage(sharedMaskCanvas, bx, by);
          bgCtx.globalCompositeOperation = 'source-over';
        }

        previewLayers.set(layerId, { layerId, floatCanvas, bgCanvas });
      }

      releaseCanvas(sharedMaskCanvas);

      if (previewLayers.size === 0) return false;
      const singleLayerId = previewLayers.size === 1 ? previewLayers.keys().next().value ?? null : null;

      transformPreviewRef.current = {
        layers: previewLayers,
        singleLayerId,
        box,
      };
      transformOverlayOnPresentRef.current = false;
      transformOverlayEffOpacityRef.current = 100;
      return true;
    },
    [frames, activeFrameIndex, editableTransformLayerIds, palette, colorMode, width, height, releaseTransformPreview]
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
    const inset = overlaySettingsRef.current.showRulers ? RULER_THICKNESS : 0;
    const fitted = computeFitRectViewport(
      { x: 0, y: 0, w: width, h: height },
      containerSize.width,
      containerSize.height,
      {
        padding: 48,
        insetLeft: inset,
        insetTop: inset,
        integerSnap: overlaySettingsRef.current.integerZoomSnap,
      }
    );
    const fittedZoom = fitted.zoom;
    const nextPan = fitted.pan;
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

  const cropSnapTargets = useMemo(() => {
    if (!cropSnapEnabled) return null;
    const activeGuides =
      overlaySettings.showGuides && overlaySettings.snapToGuides && guides.length > 0
        ? guides
        : undefined;
    return buildCropSnapTargets(width, height, cropContentBounds, {
      guides: activeGuides,
      includeCenter: true,
    });
  }, [cropSnapEnabled, width, height, cropContentBounds, overlaySettings.showGuides, overlaySettings.snapToGuides, guides]);

  const samplePixelAt = useCallback((x: number, y: number) => {
    const live = liveStateRef.current;
    if (x < 0 || y < 0 || x >= live.width || y >= live.height) {
      setCursorPixelSample(null);
      return;
    }
    const frame = live.frames[live.activeFrameIndex];
    if (!frame) {
      setCursorPixelSample(null);
      return;
    }
    const parentMap = getLayerParentMap(live.layers);
    const idx = y * live.width + x;
    let foundPacked = 0;
    for (let i = live.layers.length - 1; i >= 0; i--) {
      const layer = live.layers[i];
      if (layer.type === 'group' || !isLayerVisible(layer, live.layers, parentMap)) continue;
      const grid = resolveHydratedPixelGrid(frame.layerData[layer.id]);
      if (!grid) continue;
      const v = grid[idx] || 0;
      if (v !== 0) {
        foundPacked = v;
        break;
      }
    }
    setCursorPixelSample(formatPackedPixelSample(foundPacked, live.colorMode, live.palette));
  }, []);

  const canInteractWithGuideAt = useCallback(
    (pxX: number, pxY: number): boolean => {
      if (tool === 'move') return true;
      return pxX < 0 || pxY < 0 || pxX >= width || pxY >= height;
    },
    [tool, width, height]
  );

  const startGuideDragFromRuler = useCallback(
    (orientation: 'horizontal' | 'vertical', clientX: number, clientY: number) => {
      refreshContainerRect();
      if (!overlaySettingsRef.current.showGuides) {
        updateViewportOverlaySettings({ showGuides: true });
      }
      const screen = getScreenCoords(clientX, clientY);
      const curPan = panRef.current;
      const curZoom = zoomRef.current;
      const rawPos = screen
        ? orientation === 'vertical'
          ? (screen.sx - curPan.x) / curZoom
          : (screen.sy - curPan.y) / curZoom
        : 0;
      guideDragRef.current = {
        guideId: null,
        isNew: true,
        orientation,
        effectiveOrientation: orientation,
        position: Math.round(rawPos),
        color: DEFAULT_GUIDE_COLOR,
        overRuler: true,
        snappedTo: null,
        lastClientX: clientX,
        lastClientY: clientY,
      };
      setActiveGuideDragOrientation(orientation);
      setIsGuideDragging(true);
      renderUIRef.current();
    },
    [refreshContainerRect, getScreenCoords]
  );

  const handleQuickAddGuide = useCallback(
    (orientation: 'horizontal' | 'vertical', position: number) => {
      const updater = onUpdateGuidesRef.current;
      if (!updater || overlaySettingsRef.current.lockGuides) return;
      if (!overlaySettingsRef.current.showGuides) {
        updateViewportOverlaySettings({ showGuides: true });
      }
      const created: CanvasGuide = {
        id: `guide_${orientation[0]}_${Math.round(position)}_${Date.now()}`,
        orientation,
        position: Math.round(position),
        color: DEFAULT_GUIDE_COLOR,
      };
      updater(dedupeGuides([...guidesRef.current, created]), 'Add Guide');
    },
    []
  );

  const handlePointerDown = (clientX: number, clientY: number, modifiers: Modifiers, button: number = 0) => {
    refreshContainerRect();

    // Middle-mouse-button OR Spacebar + Left-Drag panning (Photoshop / Affinity / Aseprite standard)
    if (button === 1 || (button === 0 && spacePanModeRef.current)) {
      panDragRef.current = { lastClientX: clientX, lastClientY: clientY };
      setIsPanning(true);
      return;
    }

    const screenForGuide = getScreenCoords(clientX, clientY);
    const coordsForGuide = getPixelCoords(clientX, clientY);
    if (
      button === 0 &&
      screenForGuide &&
      coordsForGuide &&
      overlaySettingsRef.current.showGuides &&
      !overlaySettingsRef.current.lockGuides &&
      guidesRef.current.length > 0 &&
      canInteractWithGuideAt(coordsForGuide.x, coordsForGuide.y)
    ) {
      const hitGuide = hitTestGuide(
        screenForGuide.sx,
        screenForGuide.sy,
        guidesRef.current,
        panRef.current,
        zoomRef.current,
        6
      );
      if (hitGuide) {
        guideDragRef.current = {
          guideId: hitGuide.id,
          isNew: false,
          orientation: hitGuide.orientation,
          effectiveOrientation: hitGuide.orientation,
          position: hitGuide.position,
          color: hitGuide.color || DEFAULT_GUIDE_COLOR,
          overRuler: false,
          snappedTo: null,
          lastClientX: clientX,
          lastClientY: clientY,
        };
        setActiveGuideDragOrientation(hitGuide.orientation);
        setIsGuideDragging(true);
        renderUIRef.current();
        return;
      }
    }

    const isRightClick = button === 2;
    if (isRightClick && !PAINT_SECONDARY_TOOLS.has(tool)) return;
    if (button !== 0 && button !== -1 && !isRightClick) return; // Support left, touch (-1), and paint right-click (2)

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
        lastClientX: clientX,
        lastClientY: clientY,
        spaceDragging: false,
        spaceAnchorFloatX: floatX,
        spaceAnchorFloatY: floatY,
      };
      cropHoverHandleRef.current = handle;
      setCropHoverHandle(handle);
      setIsCropDragging(true);
      scheduleRenderUI();
      return;
    }

    // Interactive Move / Transform Tool (works with explicit selection OR active/selected layer content!)
    if (tool === 'move') {
      const box = transformTargetBox;
      if (!box || box.w <= 0 || box.h <= 0) return;

      const screen = getScreenCoords(clientX, clientY);
      if (!screen) return;
      const curPan = panRef.current;
      const curZoom = zoomRef.current;
      const isTouch = button === -1;
      const floatX = (screen.sx - curPan.x) / curZoom;
      const floatY = (screen.sy - curPan.y) / curZoom;
      const activePivot = customPivotRef.current ?? { x: box.x + box.w / 2, y: box.y + box.h / 2 };

      const hit = hitTestTransformHandle(
        screen.sx,
        screen.sy,
        box,
        activePivot,
        curPan.x,
        curPan.y,
        curZoom,
        isTouch
      );

      const hasExplicitSelection = Boolean(selectionMask && selectionMask.size > 0);
      const targetSelection =
        hasExplicitSelection && selectionMask
          ? selectionMask
          : SelectionMask.fromRect(box.x, box.y, box.w, box.h, width, height);

      if (hit === 'pivot') {
        transformDragRef.current = {
          mode: 'pivot',
          hasExplicitSelection,
          targetSelection,
          startFloatX: floatX,
          startFloatY: floatY,
          moveStart: { x, y },
          moveOffset: { x: 0, y: 0 },
          constrainAxis: null,
          duplicate: false,
          rotationPivot: { ...activePivot },
          startPointerAngle: 0,
          rotationAngle: 0,
          rotationDeg: 0,
          rotationSnapped: false,
          scaleHandle: null,
          initialBox: { ...box },
          currentBox: { ...box, flipX: false, flipY: false },
          scaleAspectLocked: false,
          scaleSymmetric: false,
          lastClientX: clientX,
          lastClientY: clientY,
        };
        transformHoverHandleRef.current = 'pivot';
        setTransformHoverHandle('pivot');
        setActiveTransformMode('pivot');
        scheduleRenderUI();
        return;
      }

      if (editableTransformLayerIds.length === 0) {
        // Trigger locked-layer notification cleanly through handler
        onMovePixels(hasExplicitSelection ? selectionMask : null, { x: 1, y: 0 });
        return;
      }

      if (isRotateHandle(hit)) {
        if (!buildTransformPreview(targetSelection, box)) return;
        const startPointerAngle = Math.atan2(floatY - activePivot.y, floatX - activePivot.x);
        transformDragRef.current = {
          mode: 'rotate',
          hasExplicitSelection,
          targetSelection,
          startFloatX: floatX,
          startFloatY: floatY,
          moveStart: { x, y },
          moveOffset: { x: 0, y: 0 },
          constrainAxis: null,
          duplicate: false,
          rotationPivot: { ...activePivot },
          startPointerAngle,
          rotationAngle: 0,
          rotationDeg: 0,
          rotationSnapped: modifiers.shift,
          scaleHandle: null,
          initialBox: { ...box },
          currentBox: { ...box, flipX: false, flipY: false },
          scaleAspectLocked: false,
          scaleSymmetric: false,
          lastClientX: clientX,
          lastClientY: clientY,
        };
        transformHoverHandleRef.current = hit;
        setTransformHoverHandle(hit);
        setActiveTransformMode('rotate');
        return;
      }

      if (isScaleHandle(hit)) {
        if (!buildTransformPreview(targetSelection, box)) return;
        transformDragRef.current = {
          mode: 'scale',
          hasExplicitSelection,
          targetSelection,
          startFloatX: floatX,
          startFloatY: floatY,
          moveStart: { x, y },
          moveOffset: { x: 0, y: 0 },
          constrainAxis: null,
          duplicate: false,
          rotationPivot: { ...activePivot },
          startPointerAngle: 0,
          rotationAngle: 0,
          rotationDeg: 0,
          rotationSnapped: false,
          scaleHandle: hit,
          initialBox: { ...box },
          currentBox: { ...box, flipX: false, flipY: false },
          scaleAspectLocked: modifiers.shift,
          scaleSymmetric: modifiers.alt,
          lastClientX: clientX,
          lastClientY: clientY,
        };
        transformHoverHandleRef.current = hit;
        setTransformHoverHandle(hit);
        setActiveTransformMode('scale');
        return;
      }

      // Move inside or anywhere on canvas (Photoshop/Aseprite Move tool behavior)
      if (!buildTransformPreview(targetSelection, box)) return;
      transformDragRef.current = {
        mode: 'move',
        hasExplicitSelection,
        targetSelection,
        startFloatX: floatX,
        startFloatY: floatY,
        moveStart: { x, y },
        moveOffset: { x: 0, y: 0 },
        constrainAxis: null,
        duplicate: modifiers.alt,
        rotationPivot: { ...activePivot },
        startPointerAngle: 0,
        rotationAngle: 0,
        rotationDeg: 0,
        rotationSnapped: false,
        scaleHandle: null,
        initialBox: { ...box },
        currentBox: { ...box, flipX: false, flipY: false },
        scaleAspectLocked: false,
        scaleSymmetric: false,
        lastClientX: clientX,
        lastClientY: clientY,
      };
      transformHoverHandleRef.current = 'move';
      setTransformHoverHandle('move');
      setActiveTransformMode('move');
      return;
    }

    if (tool === 'poly-lasso-select') {
      const screen = getScreenCoords(clientX, clientY);
      if (polyPoints.length === 0) {
        polyEffectiveModeRef.current = resolveSelectionBooleanMode(
          selectionMode,
          modifiers.shift,
          modifiers.alt
        );
      } else if (polyPoints.length >= 3 && screen) {
        const curPan = panRef.current;
        const curZoom = zoomRef.current;
        const firstScreenX = curPan.x + (polyPoints[0].x + 0.5) * curZoom;
        const firstScreenY = curPan.y + (polyPoints[0].y + 0.5) * curZoom;
        if (Math.hypot(screen.sx - firstScreenX, screen.sy - firstScreenY) <= 10) {
          combineSelection(
            getPolygonSelection(polyPoints, width, height),
            polyEffectiveModeRef.current
          );
          setPolyPoints([]);
          polyHoverCloseRef.current = false;
          scheduleRenderUI();
          return;
        }
      }
      const nextPt =
        modifiers.shift && polyPoints.length > 0
          ? snapPolyPoint45(polyPoints[polyPoints.length - 1], { x, y })
          : { x, y };
      setPolyPoints((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.x === nextPt.x && last.y === nextPt.y) return prev;
        return [...prev, nextPt];
      });
      return;
    }

    if (['rect-select', 'ellipse-select', 'lasso-select'].includes(tool)) {
      const screen = getScreenCoords(clientX, clientY);
      const effectiveMode = resolveSelectionBooleanMode(
        selectionMode,
        modifiers.shift,
        modifiers.alt
      );
      const clickedInsideSelection =
        effectiveMode === 'replace' &&
        selectionMask !== null &&
        selectionMask.size > 0 &&
        x >= 0 &&
        x < width &&
        y >= 0 &&
        y < height &&
        selectionMask.has(getIndex(x, y, width));

      const kind: SelectionDragState['kind'] = clickedInsideSelection
        ? 'move-outline'
        : tool === 'rect-select'
          ? 'rect'
          : tool === 'ellipse-select'
            ? 'ellipse'
            : 'lasso';

      const pos = { x, y };
      selectionDragRef.current = {
        kind,
        effectiveMode,
        startPixel: pos,
        currentPixel: pos,
        startScreenX: screen?.sx ?? clientX,
        startScreenY: screen?.sy ?? clientY,
        movedBeyondClick: false,
        shiftHeldAtDown: modifiers.shift,
        altHeldAtDown: modifiers.alt,
        shiftReleasedSinceDown: !modifiers.shift,
        altReleasedSinceDown: !modifiers.alt,
        square: false,
        fromCenter: false,
        spaceDragging: false,
        spaceOffsetX: 0,
        spaceOffsetY: 0,
        spaceAnchorPixel: null,
        outlineOffset: { x: 0, y: 0 },
        outlineAxis: null,
        lastClientX: clientX,
        lastClientY: clientY,
      };
      setIsSelectionMovingOutline(kind === 'move-outline');
      setIsSelectionDragging(true);
      setIsDrawing(true);
      setStartPos(pos);
      if (kind === 'lasso') {
        setPolyPoints([pos]);
      } else {
        setPolyPoints([]);
      }
      scheduleRenderUI();
      return;
    }

    if (tool === 'magic-wand') {
      if (x < 0 || x >= width || y < 0 || y >= height) return;
      const frame = frames[activeFrameIndex];
      if (frame) {
        const effectiveMode = resolveSelectionBooleanMode(
          selectionMode,
          modifiers.shift,
          modifiers.alt
        );
        const sourcePixels = wandSampleAllLayers
          ? getCompositePixelsForWand(
              { width, height, frames, palette, layers, colorMode: colorMode as ColorMode },
              activeFrameIndex
            )
          : (resolveHydratedPixelGrid(frame.layerData[activeLayerId]) ?? undefined);
        const newSel = getWandSelection(
          sourcePixels,
          x,
          y,
          width,
          height,
          fillContiguous,
          wandTolerance,
          wandSampleAllLayers ? undefined : palette
        );
        combineSelection(newSel, effectiveMode);
      }
      return;
    }

    if (x >= 0 && x < width && y >= 0 && y < height) {
      const drawModifiers: Modifiers = {
        ...modifiers,
        secondary: isRightClick,
        space: false,
      };
      activeDrawSecondaryRef.current = isRightClick;
      spaceHeldDuringDrawRef.current = false;
      lastDrawClientRef.current = { x: clientX, y: clientY };
      isDrawingRef.current = true;
      setIsDrawing(true);
      callbacks.current.onDrawStart({ x, y }, drawModifiers);
      callbacks.current.onDraw(x, y, drawModifiers);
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

  const cancelActiveDrag = useCallback(() => {
    if (transformDragRef.current) {
      if (transformRafIdRef.current !== null) {
        cancelAnimationFrame(transformRafIdRef.current);
        transformRafIdRef.current = null;
      }
      transformDragRef.current = null;
      releaseTransformPreview();
      setActiveTransformMode(null);
      presentArtViewportRef.current();
      renderUIRef.current();
      return true;
    }
    if (selectionDragRef.current) {
      selectionDragRef.current = null;
      setIsSelectionMovingOutline(false);
      setIsSelectionDragging(false);
      setIsDrawing(false);
      setStartPos(null);
      setPolyPoints([]);
      renderUIRef.current();
      return true;
    }
    if (cropDragRef.current) {
      const initial = cropDragRef.current.initialRect;
      cropDragRef.current = null;
      setIsCropDragging(false);
      onCropRectChange?.(initial);
      renderUIRef.current();
      return true;
    }
    if (guideDragRef.current) {
      guideDragRef.current = null;
      setActiveGuideDragOrientation(null);
      setIsGuideDragging(false);
      renderUIRef.current();
      return true;
    }
    if (isDrawingRef.current) {
      isDrawingRef.current = false;
      activeDrawSecondaryRef.current = false;
      spaceHeldDuringDrawRef.current = false;
      lastDrawClientRef.current = null;
      setIsDrawing(false);
      setStartPos(null);
      setPolyPoints([]);
      callbacks.current.onDrawCancel?.();
      renderUIRef.current();
      return true;
    }
    return false;
  }, [releaseTransformPreview, onCropRectChange]);

  const handlePointerMove = (clientX: number, clientY: number, modifiers: Modifiers) => {
    updateCustomCursor(clientX, clientY);

    // Imperative 60fps hand panning (Space+Drag or Middle-Mouse-Button Drag)
    const activePanDrag = panDragRef.current;
    if (activePanDrag) {
      const dx = clientX - activePanDrag.lastClientX;
      const dy = clientY - activePanDrag.lastClientY;
      activePanDrag.lastClientX = clientX;
      activePanDrag.lastClientY = clientY;
      if (dx !== 0 || dy !== 0) {
        panRef.current = { x: panRef.current.x + dx, y: panRef.current.y + dy };
        syncViewportDom();
        presentArtViewportRef.current();
        renderUIRef.current();
      }
      return;
    }

    const activeGuideDrag = guideDragRef.current;
    if (activeGuideDrag) {
      const screen = getScreenCoords(clientX, clientY);
      if (screen) {
        activeGuideDrag.lastClientX = clientX;
        activeGuideDrag.lastClientY = clientY;
        const effectiveOrientation: 'horizontal' | 'vertical' = modifiers.alt
          ? activeGuideDrag.orientation === 'vertical'
            ? 'horizontal'
            : 'vertical'
          : activeGuideDrag.orientation;
        const curPan = panRef.current;
        const curZoom = zoomRef.current;
        const rawPos =
          effectiveOrientation === 'vertical'
            ? (screen.sx - curPan.x) / curZoom
            : (screen.sy - curPan.y) / curZoom;
        const snapped = snapGuidePosition(rawPos, effectiveOrientation, width, height, {
          shiftHeld: modifiers.shift,
          grid: gridConfigRef.current,
          zoom: curZoom,
        });
        const rulerInset = overlaySettingsRef.current.showRulers ? RULER_THICKNESS : 0;
        const overRuler =
          effectiveOrientation === 'vertical'
            ? screen.sx < Math.max(rulerInset, 4)
            : screen.sy < Math.max(rulerInset, 4);
        activeGuideDrag.position = snapped.position;
        activeGuideDrag.snappedTo = snapped.snappedTo;
        activeGuideDrag.overRuler = overRuler;
        if (activeGuideDrag.effectiveOrientation !== effectiveOrientation) {
          activeGuideDrag.effectiveOrientation = effectiveOrientation;
          setActiveGuideDragOrientation(effectiveOrientation);
        }
        renderUIRef.current();
      }
      return;
    }

    const coords = getPixelCoords(clientX, clientY);
    const activeDrag = transformDragRef.current;
    const activeSelDrag = selectionDragRef.current;

    // Update cursor ref and schedule UI overlay repaint without triggering a React re-render
    const lastReported = lastReportedCoordsRef.current;
    if (!lastReported || !coords || lastReported.x !== coords.x || lastReported.y !== coords.y) {
      lastReportedCoordsRef.current = coords;
      cursorPosRef.current = coords;
      if (coords) {
        samplePixelAt(coords.x, coords.y);
      } else {
        setCursorPixelSample(null);
      }
      if (!activeDrag && !activeSelDrag) {
        scheduleRenderUI();
      }
      if (onMousePosUpdate) onMousePosUpdate(coords);
    }

    if (
      coords &&
      !isDrawingRef.current &&
      !activeDrag &&
      !activeSelDrag &&
      !cropDragRef.current &&
      !panDragRef.current &&
      overlaySettingsRef.current.showGuides &&
      !overlaySettingsRef.current.lockGuides &&
      guidesRef.current.length > 0 &&
      canInteractWithGuideAt(coords.x, coords.y)
    ) {
      const screen = getScreenCoords(clientX, clientY);
      const hit = screen
        ? hitTestGuide(screen.sx, screen.sy, guidesRef.current, panRef.current, zoomRef.current, 6)
        : null;
      const nextHoverId = hit?.id ?? null;
      if (hoveredGuideIdRef.current !== nextHoverId) {
        hoveredGuideIdRef.current = nextHoverId;
        setHoveredGuideId(nextHoverId);
        scheduleRenderUI();
      }
    } else if (hoveredGuideIdRef.current !== null) {
      hoveredGuideIdRef.current = null;
      setHoveredGuideId(null);
      scheduleRenderUI();
    }

    if (!coords) return;
    const { x, y } = coords;

    // Interactive Crop Tool drag & hover cursor
    if (tool === 'crop' && cropRect) {
      const screen = getScreenCoords(clientX, clientY);
      const cDrag = cropDragRef.current;
      if (cDrag && screen) {
        cDrag.lastClientX = clientX;
        cDrag.lastClientY = clientY;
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
          if (cDrag.spaceDragging) {
            const shiftX = floatX - cDrag.spaceAnchorFloatX;
            const shiftY = floatY - cDrag.spaceAnchorFloatY;
            cDrag.startFloatX += shiftX;
            cDrag.startFloatY += shiftY;
            cDrag.startPixelX = Math.round(cDrag.startFloatX);
            cDrag.startPixelY = Math.round(cDrag.startFloatY);
            cDrag.spaceAnchorFloatX = floatX;
            cDrag.spaceAnchorFloatY = floatY;
          }
          const sx = cDrag.startPixelX;
          const sy = cDrag.startPixelY;
          let ex = Math.round(floatX);
          let ey = Math.round(floatY);

          if (!cDrag.spaceDragging && cropSnapTargets && snapThresholdPx > 0) {
            const sxSnap = snapCropCoord(ex, cropSnapTargets.x, snapThresholdPx);
            if (sxSnap.snapped) {
              ex = sxSnap.value;
              guides.push({ axis: 'x', pos: sxSnap.snapped.pos, kind: sxSnap.snapped.kind });
            }
            const sySnap = snapCropCoord(ey, cropSnapTargets.y, snapThresholdPx);
            if (sySnap.snapped) {
              ey = sySnap.value;
              guides.push({ axis: 'y', pos: sySnap.snapped.pos, kind: sySnap.snapped.kind });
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

    // Zero-React-render transform drag (Move / Rotate / Scale / Pivot) via ref + RAF viewport blit
    if (activeDrag) {
      const screen = getScreenCoords(clientX, clientY);
      const curPan = panRef.current;
      const curZoom = zoomRef.current;
      const floatX = screen ? (screen.sx - curPan.x) / curZoom : x;
      const floatY = screen ? (screen.sy - curPan.y) / curZoom : y;
      activeDrag.lastClientX = clientX;
      activeDrag.lastClientY = clientY;

      if (activeDrag.mode === 'pivot') {
        let nextPx = Math.round(floatX * 2) / 2;
        let nextPy = Math.round(floatY * 2) / 2;
        if (modifiers.shift) {
          const b = activeDrag.initialBox;
          const xs = [b.x, b.x + b.w / 2, b.x + b.w];
          const ys = [b.y, b.y + b.h / 2, b.y + b.h];
          let bestDist = Infinity;
          for (const ax of xs) {
            for (const ay of ys) {
              const d = Math.hypot(floatX - ax, floatY - ay);
              if (d < bestDist) {
                bestDist = d;
                nextPx = ax;
                nextPy = ay;
              }
            }
          }
        }
        activeDrag.rotationPivot = { x: nextPx, y: nextPy };
        customPivotRef.current = { x: nextPx, y: nextPy };
        scheduleRenderUI();
        return;
      }

      if (activeDrag.mode === 'scale' && activeDrag.scaleHandle) {
        const dx = floatX - activeDrag.startFloatX;
        const dy = floatY - activeDrag.startFloatY;
        activeDrag.scaleAspectLocked = modifiers.shift;
        activeDrag.scaleSymmetric = modifiers.alt;
        activeDrag.currentBox = applyScaleDrag(
          activeDrag.initialBox,
          activeDrag.scaleHandle,
          dx,
          dy,
          { lockAspect: modifiers.shift, symmetric: modifiers.alt }
        );
        scheduleTransformRepaint();
        return;
      }

      if (activeDrag.mode === 'rotate') {
        const { angleRad, angleDeg } = computeRotationAngle(
          floatX,
          floatY,
          activeDrag.rotationPivot,
          activeDrag.startPointerAngle,
          modifiers.shift
        );
        activeDrag.rotationAngle = angleRad;
        activeDrag.rotationDeg = angleDeg;
        activeDrag.rotationSnapped = modifiers.shift;
        scheduleTransformRepaint();
        return;
      }

      if (activeDrag.mode === 'move') {
        const constrained = constrainMoveDelta(
          floatX - activeDrag.startFloatX,
          floatY - activeDrag.startFloatY,
          modifiers.shift
        );
        activeDrag.moveOffset = { x: constrained.dx, y: constrained.dy };
        activeDrag.constrainAxis = constrained.axis;
        activeDrag.duplicate = modifiers.alt;
        if (altHoveringMove !== modifiers.alt) {
          setAltHoveringMove(modifiers.alt);
        }
        scheduleTransformRepaint();
        return;
      }
    }

    // Active Selection Drag (Marquee / Lasso / Move Selection Outline)
    if (activeSelDrag) {
      const screen = getScreenCoords(clientX, clientY);
      activeSelDrag.lastClientX = clientX;
      activeSelDrag.lastClientY = clientY;
      if (screen && !activeSelDrag.movedBeyondClick) {
        if (Math.hypot(screen.sx - activeSelDrag.startScreenX, screen.sy - activeSelDrag.startScreenY) >= 3) {
          activeSelDrag.movedBeyondClick = true;
        }
      }

      if (activeSelDrag.kind === 'move-outline') {
        const rawDx = x - activeSelDrag.startPixel.x;
        const rawDy = y - activeSelDrag.startPixel.y;
        const constrained = constrainMoveDelta(rawDx, rawDy, modifiers.shift);
        activeSelDrag.outlineOffset = { x: constrained.dx, y: constrained.dy };
        activeSelDrag.outlineAxis = constrained.axis;
        activeSelDrag.currentPixel = { x, y };
        scheduleRenderUI();
        return;
      }

      if (activeSelDrag.kind === 'lasso') {
        activeSelDrag.currentPixel = { x, y };
        setPolyPoints((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.x === x && last.y === y) return prev;
          return [...prev, { x, y }];
        });
        scheduleRenderUI();
        return;
      }

      // Rect / Ellipse Marquee with Photoshop-grade Shift/Alt/Space handling
      if (!modifiers.shift) activeSelDrag.shiftReleasedSinceDown = true;
      if (!modifiers.alt) activeSelDrag.altReleasedSinceDown = true;
      activeSelDrag.square = modifiers.shift && activeSelDrag.shiftReleasedSinceDown;
      activeSelDrag.fromCenter = modifiers.alt && activeSelDrag.altReleasedSinceDown;

      if (activeSelDrag.spaceDragging) {
        if (activeSelDrag.spaceAnchorPixel) {
          activeSelDrag.spaceOffsetX += x - activeSelDrag.spaceAnchorPixel.x;
          activeSelDrag.spaceOffsetY += y - activeSelDrag.spaceAnchorPixel.y;
        }
        activeSelDrag.spaceAnchorPixel = { x, y };
      } else {
        activeSelDrag.currentPixel = {
          x: x - activeSelDrag.spaceOffsetX,
          y: y - activeSelDrag.spaceOffsetY,
        };
      }
      scheduleRenderUI();
      return;
    }

    // Hover feedback for Move tool handles & Alt-duplicate cursor
    if (tool === 'move') {
      const screen = getScreenCoords(clientX, clientY);
      const box = transformTargetBox;
      if (screen && box) {
        const activePivot = customPivotRef.current ?? { x: box.x + box.w / 2, y: box.y + box.h / 2 };
        const nextHover = hitTestTransformHandle(
          screen.sx,
          screen.sy,
          box,
          activePivot,
          panRef.current.x,
          panRef.current.y,
          zoomRef.current,
          false
        );
        if (transformHoverHandleRef.current !== nextHover) {
          transformHoverHandleRef.current = nextHover;
          setTransformHoverHandle(nextHover);
          scheduleRenderUI();
        }
      } else if (transformHoverHandleRef.current !== null) {
        transformHoverHandleRef.current = null;
        setTransformHoverHandle(null);
      }
      if (altHoveringMove !== modifiers.alt) {
        setAltHoveringMove(modifiers.alt);
      }
      return;
    } else if (transformHoverHandleRef.current !== null) {
      transformHoverHandleRef.current = null;
      setTransformHoverHandle(null);
    }

    // Hover feedback for Polygonal Lasso (45° Shift preview + snap-to-close ring)
    if (tool === 'poly-lasso-select') {
      polyShiftRef.current = modifiers.shift;
      if (polyPoints.length >= 3) {
        const screen = getScreenCoords(clientX, clientY);
        const curPan = panRef.current;
        const curZoom = zoomRef.current;
        const firstScreenX = curPan.x + (polyPoints[0].x + 0.5) * curZoom;
        const firstScreenY = curPan.y + (polyPoints[0].y + 0.5) * curZoom;
        const nearFirst = screen
          ? Math.hypot(screen.sx - firstScreenX, screen.sy - firstScreenY) <= 10
          : false;
        if (polyHoverCloseRef.current !== nearFirst) {
          polyHoverCloseRef.current = nearFirst;
          scheduleRenderUI();
        }
      } else if (polyHoverCloseRef.current) {
        polyHoverCloseRef.current = false;
      }
      return;
    }

    // Hover feedback for dragging inside an existing selection outline in Replace mode
    if (['rect-select', 'ellipse-select', 'lasso-select'].includes(tool)) {
      const effectiveHoverMode = resolveSelectionBooleanMode(
        selectionMode,
        modifiers.shift,
        modifiers.alt
      );
      const inside =
        effectiveHoverMode === 'replace' &&
        selectionMask !== null &&
        selectionMask.size > 0 &&
        x >= 0 &&
        x < width &&
        y >= 0 &&
        y < height &&
        selectionMask.has(getIndex(x, y, width));
      if (selectionHoverMoveOutline !== inside) {
        setSelectionHoverMoveOutline(inside);
      }
    } else if (selectionHoverMoveOutline) {
      setSelectionHoverMoveOutline(false);
    }

    if (isDrawing) {
      lastDrawClientRef.current = { x: clientX, y: clientY };
      const drawModifiers: Modifiers = {
        ...modifiers,
        secondary: activeDrawSecondaryRef.current,
        space: spaceHeldDuringDrawRef.current,
      };
      if (SHAPE_DRAG_TOOLS.has(tool) || tool === 'eyedropper' || getLiveEyedropper() !== null) {
        const cx = Math.max(0, Math.min(width - 1, x));
        const cy = Math.max(0, Math.min(height - 1, y));
        callbacks.current.onDraw(cx, cy, drawModifiers);
      } else if (['pencil', 'eraser', 'smudge', 'blur', 'sharpen', 'color-replace'].includes(tool)) {
        const cx = Math.max(0, Math.min(width - 1, x));
        const cy = Math.max(0, Math.min(height - 1, y));
        if (x >= 0 && x < width && y >= 0 && y < height) {
          callbacks.current.onDraw(x, y, drawModifiers);
        } else if (modifiers.shift) {
          // Allow Shift-line drag smoothly to the canvas border when cursor crosses outside
          callbacks.current.onDraw(cx, cy, drawModifiers);
        }
      }
    }
  };

  const handlePointerUp = () => {
    const activeGuideDrag = guideDragRef.current;
    if (activeGuideDrag) {
      guideDragRef.current = null;
      setActiveGuideDragOrientation(null);
      setIsGuideDragging(false);
      const updater = onUpdateGuidesRef.current;
      const finalOrientation = activeGuideDrag.effectiveOrientation ?? activeGuideDrag.orientation;
      if (updater) {
        if (activeGuideDrag.overRuler) {
          if (!activeGuideDrag.isNew && activeGuideDrag.guideId) {
            updater(
              guidesRef.current.filter((g) => g.id !== activeGuideDrag.guideId),
              'Delete Guide'
            );
          }
        } else if (activeGuideDrag.isNew) {
          const created: CanvasGuide = {
            id: `guide_${finalOrientation[0]}_${activeGuideDrag.position}_${Date.now()}`,
            orientation: finalOrientation,
            position: activeGuideDrag.position,
            color: activeGuideDrag.color,
          };
          updater(dedupeGuides([...guidesRef.current, created]), 'Add Guide');
        } else if (activeGuideDrag.guideId) {
          const next = guidesRef.current.map((g) =>
            g.id === activeGuideDrag.guideId
              ? { ...g, orientation: finalOrientation, position: activeGuideDrag.position }
              : g
          );
          updater(dedupeGuides(next), 'Move Guide');
        }
      }
      renderUIRef.current();
      return;
    }
    if (panDragRef.current) {
      panDragRef.current = null;
      setIsPanning(false);
      setPan({ ...panRef.current });
      return;
    }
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
    if (activeDrag) {
      if (transformRafIdRef.current !== null) {
        cancelAnimationFrame(transformRafIdRef.current);
        transformRafIdRef.current = null;
      }
      transformDragRef.current = null;

      if (activeDrag.mode === 'pivot') {
        setCustomPivot({ ...activeDrag.rotationPivot });
        setActiveTransformMode(null);
        scheduleRenderUI();
        return;
      }

      const selArg = activeDrag.hasExplicitSelection ? activeDrag.targetSelection : null;
      if (activeDrag.mode === 'scale') {
        onScalePixels(selArg, activeDrag.initialBox, activeDrag.currentBox);
      } else if (activeDrag.mode === 'rotate') {
        if (Math.abs(activeDrag.rotationAngle) >= 1e-4) {
          onRotatePixels(selArg, activeDrag.rotationAngle, activeDrag.rotationPivot);
        }
      } else if (activeDrag.mode === 'move') {
        if (activeDrag.moveOffset.x !== 0 || activeDrag.moveOffset.y !== 0) {
          onMovePixels(selArg, activeDrag.moveOffset, { duplicate: activeDrag.duplicate });
        }
      }
      releaseTransformPreview();
      setActiveTransformMode(null);
      return;
    }

    if (tool === 'poly-lasso-select') return;

    const selDrag = selectionDragRef.current;
    if (selDrag) {
      selectionDragRef.current = null;
      setIsSelectionMovingOutline(false);
      setIsSelectionDragging(false);
      setIsDrawing(false);
      setStartPos(null);

      if (selDrag.kind === 'move-outline') {
        if (!selDrag.movedBeyondClick) {
          // Single-click inside selection in replace mode -> deselect cleanly
          onSelectionUpdate(null);
        } else if (
          selectionMask &&
          (selDrag.outlineOffset.x !== 0 || selDrag.outlineOffset.y !== 0)
        ) {
          const moved = selectionMask.translate(selDrag.outlineOffset.x, selDrag.outlineOffset.y);
          onSelectionUpdate(moved.size > 0 ? moved : null);
        }
        setPolyPoints([]);
        scheduleRenderUI();
        return;
      }

      if (selDrag.kind === 'rect' || selDrag.kind === 'ellipse') {
        // Single click without drag in replace mode -> deselect cleanly instead of selecting 1x1 speck
        if (!selDrag.movedBeyondClick && selDrag.effectiveMode === 'replace') {
          onSelectionUpdate(null);
          setPolyPoints([]);
          scheduleRenderUI();
          return;
        }
        const rect = computeMarqueeRect(selDrag.startPixel, selDrag.currentPixel, {
          square: selDrag.square,
          fromCenter: selDrag.fromCenter,
          width,
          height,
          offsetX: selDrag.spaceOffsetX,
          offsetY: selDrag.spaceOffsetY,
        });
        if (rect) {
          const newSel =
            selDrag.kind === 'rect'
              ? getRectSelection(rect.x0, rect.y0, rect.x1, rect.y1, width, height)
              : getEllipseSelection(rect.x0, rect.y0, rect.x1, rect.y1, width, height);
          combineSelection(newSel, selDrag.effectiveMode);
        } else if (selDrag.effectiveMode === 'replace') {
          onSelectionUpdate(null);
        }
        setPolyPoints([]);
        scheduleRenderUI();
        return;
      }

      if (selDrag.kind === 'lasso') {
        if (!selDrag.movedBeyondClick && selDrag.effectiveMode === 'replace') {
          onSelectionUpdate(null);
        } else if (polyPoints.length >= 3) {
          combineSelection(getPolygonSelection(polyPoints, width, height), selDrag.effectiveMode);
        }
        setPolyPoints([]);
        scheduleRenderUI();
        return;
      }
    }

    if (isDrawing) {
      isDrawingRef.current = false;
      activeDrawSecondaryRef.current = false;
      spaceHeldDuringDrawRef.current = false;
      lastDrawClientRef.current = null;
      setIsDrawing(false);
      setStartPos(null);
      setPolyPoints([]);
      callbacks.current.onDrawEnd();
    }
  };

  const combineSelection = (newSelection: SelectionMask, modeOverride?: SelectionMode) => {
    const mode = modeOverride ?? selectionMode;
    let finalSel: SelectionMask;
    const current = selectionMask;
    switch (mode) {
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

  const pointerHandlersRef = useRef({
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    cancelActiveDrag,
    combineSelection,
    isDrawing,
  });
  useLayoutEffect(() => {
    pointerHandlersRef.current = {
      handlePointerDown,
      handlePointerMove,
      handlePointerUp,
      cancelActiveDrag,
      combineSelection,
      isDrawing,
    };
  });

  // Window-level capture during Crop, Transform, Selection, Drawing, or Panning drags so dragging
  // past the canvas viewport edge never prematurely cuts off a stroke, and Escape / Space / Alt / Shift work live.
  const isModalDragActive = isCropDragging || activeTransformMode !== null || isSelectionDragging || isDrawing || isPanning || isGuideDragging;
  useEffect(() => {
    if (!isModalDragActive) return;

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
    const onWinKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        pointerHandlersRef.current.cancelActiveDrag();
        return;
      }
      // Live Space-drag to reposition crop sweep, marquee, OR shape origin while drawing
      if (e.code === 'Space') {
        if (cropDragRef.current?.handle === 'new') {
          const cDrag = cropDragRef.current;
          e.preventDefault();
          if (!cDrag.spaceDragging) {
            const screen = getScreenCoords(cDrag.lastClientX, cDrag.lastClientY);
            if (screen) {
              cDrag.spaceDragging = true;
              cDrag.spaceAnchorFloatX = (screen.sx - panRef.current.x) / zoomRef.current;
              cDrag.spaceAnchorFloatY = (screen.sy - panRef.current.y) / zoomRef.current;
              scheduleRenderUI();
            }
          }
          return;
        }
        if (selectionDragRef.current) {
          const sDrag = selectionDragRef.current;
          if (sDrag.kind === 'rect' || sDrag.kind === 'ellipse') {
            e.preventDefault();
            if (!sDrag.spaceDragging) {
              sDrag.spaceDragging = true;
              const curCoords = getPixelCoords(sDrag.lastClientX, sDrag.lastClientY);
              sDrag.spaceAnchorPixel = curCoords ?? {
                x: sDrag.currentPixel.x + sDrag.spaceOffsetX,
                y: sDrag.currentPixel.y + sDrag.spaceOffsetY,
              };
              scheduleRenderUI();
            }
          }
          return;
        }
        if (isDrawingRef.current && SHAPE_DRAG_TOOLS.has(tool)) {
          e.preventDefault();
          e.stopPropagation();
          spaceHeldDuringDrawRef.current = true;
          return;
        }
      }
      // Live Shift / Alt / Control / Meta toggle without needing mouse movement
      if (e.key === 'Shift' || e.key === 'Alt' || e.key === 'Control' || e.key === 'Meta') {
        const cDrag = cropDragRef.current;
        const tDrag = transformDragRef.current;
        const sDrag = selectionDragRef.current;
        if (cDrag) {
          pointerHandlersRef.current.handlePointerMove(cDrag.lastClientX, cDrag.lastClientY, {
            shift: e.shiftKey,
            ctrl: e.ctrlKey,
            alt: e.altKey,
            meta: e.metaKey,
          });
        } else if (tDrag) {
          pointerHandlersRef.current.handlePointerMove(tDrag.lastClientX, tDrag.lastClientY, {
            shift: e.shiftKey,
            ctrl: e.ctrlKey,
            alt: e.altKey,
            meta: e.metaKey,
          });
        } else if (sDrag) {
          pointerHandlersRef.current.handlePointerMove(sDrag.lastClientX, sDrag.lastClientY, {
            shift: e.shiftKey,
            ctrl: e.ctrlKey,
            alt: e.altKey,
            meta: e.metaKey,
          });
        } else if (isDrawingRef.current && lastDrawClientRef.current) {
          pointerHandlersRef.current.handlePointerMove(
            lastDrawClientRef.current.x,
            lastDrawClientRef.current.y,
            {
              shift: e.shiftKey,
              ctrl: e.ctrlKey,
              alt: e.altKey,
              meta: e.metaKey,
            }
          );
        }
      }
    };
    const onWinKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        if (cropDragRef.current?.spaceDragging) {
          cropDragRef.current.spaceDragging = false;
          scheduleRenderUI();
          return;
        }
        if (selectionDragRef.current?.spaceDragging) {
          selectionDragRef.current.spaceDragging = false;
          selectionDragRef.current.spaceAnchorPixel = null;
          scheduleRenderUI();
          return;
        }
        if (spaceHeldDuringDrawRef.current) {
          spaceHeldDuringDrawRef.current = false;
          return;
        }
      }
      if (e.key === 'Shift' || e.key === 'Alt' || e.key === 'Control' || e.key === 'Meta') {
        const cDrag = cropDragRef.current;
        const tDrag = transformDragRef.current;
        const sDrag = selectionDragRef.current;
        if (cDrag) {
          pointerHandlersRef.current.handlePointerMove(cDrag.lastClientX, cDrag.lastClientY, {
            shift: e.shiftKey,
            ctrl: e.ctrlKey,
            alt: e.altKey,
            meta: e.metaKey,
          });
        } else if (tDrag) {
          pointerHandlersRef.current.handlePointerMove(tDrag.lastClientX, tDrag.lastClientY, {
            shift: e.shiftKey,
            ctrl: e.ctrlKey,
            alt: e.altKey,
            meta: e.metaKey,
          });
        } else if (sDrag) {
          pointerHandlersRef.current.handlePointerMove(sDrag.lastClientX, sDrag.lastClientY, {
            shift: e.shiftKey,
            ctrl: e.ctrlKey,
            alt: e.altKey,
            meta: e.metaKey,
          });
        } else if (isDrawingRef.current && lastDrawClientRef.current) {
          pointerHandlersRef.current.handlePointerMove(
            lastDrawClientRef.current.x,
            lastDrawClientRef.current.y,
            {
              shift: e.shiftKey,
              ctrl: e.ctrlKey,
              alt: e.altKey,
              meta: e.metaKey,
            }
          );
        }
      }
    };

    window.addEventListener('mousemove', onWinMove);
    window.addEventListener('mouseup', onWinUp);
    window.addEventListener('keydown', onWinKeyDown, true);
    window.addEventListener('keyup', onWinKeyUp, true);
    return () => {
      window.removeEventListener('mousemove', onWinMove);
      window.removeEventListener('mouseup', onWinUp);
      window.removeEventListener('keydown', onWinKeyDown, true);
      window.removeEventListener('keyup', onWinKeyUp, true);
    };
  }, [isModalDragActive, tool, getPixelCoords, scheduleRenderUI]);

  // Keyboard ergonomics for in-progress Polygonal Lasso (Backspace = undo point, Enter = close, Escape = cancel)
  useEffect(() => {
    if (tool !== 'poly-lasso-select' || polyPoints.length === 0) return;
    const onPolyKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        e.stopPropagation();
        setPolyPoints((prev) => prev.slice(0, -1));
        scheduleRenderUI();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setPolyPoints([]);
        polyHoverCloseRef.current = false;
        scheduleRenderUI();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (polyPoints.length >= 3) {
          pointerHandlersRef.current.combineSelection(
            getPolygonSelection(polyPoints, width, height),
            polyEffectiveModeRef.current
          );
        }
        setPolyPoints([]);
        polyHoverCloseRef.current = false;
        scheduleRenderUI();
      } else if (e.key === 'Shift') {
        polyShiftRef.current = true;
        scheduleRenderUI();
      }
    };
    const onPolyKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        polyShiftRef.current = false;
        scheduleRenderUI();
      }
    };
    window.addEventListener('keydown', onPolyKeyDown, true);
    window.addEventListener('keyup', onPolyKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onPolyKeyDown, true);
      window.removeEventListener('keyup', onPolyKeyUp, true);
    };
  }, [tool, polyPoints, width, height, scheduleRenderUI]);

  // Track Space (Hand Pan), Alt (Move Duplicate / Paint Eyedropper), and Shift (Brush Line Chain preview)
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      return (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        if (tool === 'move') setAltHoveringMove(true);
        if (ALT_EYEDROPPER_HOVER_TOOLS.has(tool) && !isDrawingRef.current) {
          setAltHoveringPaint(true);
          scheduleRenderUI();
        }
      } else if (e.key === 'Shift') {
        if (BRUSH_CHAIN_HOVER_TOOLS.has(tool) && !isDrawingRef.current) {
          setShiftHoveringBrush(true);
          scheduleRenderUI();
        }
      } else if (e.code === 'Space') {
        if (
          !isTypingTarget(e.target) &&
          !isDrawingRef.current &&
          !selectionDragRef.current &&
          !transformDragRef.current &&
          !cropDragRef.current
        ) {
          e.preventDefault();
          if (!spacePanModeRef.current) {
            spacePanModeRef.current = true;
            setSpacePanMode(true);
          }
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        setAltHoveringMove(false);
        setAltHoveringPaint(false);
        scheduleRenderUI();
      } else if (e.key === 'Shift') {
        setShiftHoveringBrush(false);
        scheduleRenderUI();
      } else if (e.code === 'Space') {
        if (spacePanModeRef.current) {
          spacePanModeRef.current = false;
          setSpacePanMode(false);
        }
      }
    };

    const onBlur = () => {
      setAltHoveringMove(false);
      setAltHoveringPaint(false);
      setShiftHoveringBrush(false);
      spacePanModeRef.current = false;
      setSpacePanMode(false);
      scheduleRenderUI();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [tool, scheduleRenderUI]);

  const handleWheel = useCallback((e: WheelEvent) => {
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;

    const pending = pendingWheelRef.current;
    const scale = e.deltaMode === 1 ? 33 : 1;
    if (e.ctrlKey || e.altKey) {
      pending.hasZoom = true;
      pending.zoomDelta += e.deltaY * scale;
      pending.clientX = e.clientX;
      pending.clientY = e.clientY;
    } else if (e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      pending.panDx += e.deltaY * scale;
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
        let newZoom: number;
        if (overlaySettingsRef.current.integerZoomSnap && Math.abs(zoomDelta) >= 24) {
          newZoom = getNextZoomStop(currentZoom, zoomDelta < 0 ? 'in' : 'out', true);
        } else {
          const ZOOM_SPEED = 0.006;
          const rawNext = Math.min(Math.max(currentZoom * Math.exp(-zoomDelta * ZOOM_SPEED), MIN_ZOOM), MAX_ZOOM);
          newZoom = overlaySettingsRef.current.integerZoomSnap
            ? snapZoomValue(rawNext, true)
            : rawNext;
        }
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
      floatCanvas: HTMLCanvasElement,
      box: { x: number; y: number; w: number; h: number },
      dragState: TransformDragState,
      offsetX: number,
      offsetY: number
    ) => {
      if (dragState.mode === 'scale') {
        const dx = offsetX + dragState.currentBox.x * curZoom;
        const dy = offsetY + dragState.currentBox.y * curZoom;
        const dw = dragState.currentBox.w * curZoom;
        const dh = dragState.currentBox.h * curZoom;
        if (dragState.currentBox.flipX || dragState.currentBox.flipY) {
          targetCtx.save();
          targetCtx.translate(dx + dw / 2, dy + dh / 2);
          targetCtx.scale(
            dragState.currentBox.flipX ? -1 : 1,
            dragState.currentBox.flipY ? -1 : 1
          );
          targetCtx.drawImage(floatCanvas, -dw / 2, -dh / 2, dw, dh);
          targetCtx.restore();
        } else {
          targetCtx.drawImage(floatCanvas, dx, dy, dw, dh);
        }
      } else if (dragState.mode === 'rotate') {
        targetCtx.save();
        targetCtx.translate(
          offsetX + dragState.rotationPivot.x * curZoom,
          offsetY + dragState.rotationPivot.y * curZoom
        );
        targetCtx.rotate(dragState.rotationAngle);
        targetCtx.drawImage(
          floatCanvas,
          (box.x - dragState.rotationPivot.x) * curZoom,
          (box.y - dragState.rotationPivot.y) * curZoom,
          box.w * curZoom,
          box.h * curZoom
        );
        targetCtx.restore();
      } else if (dragState.mode === 'pivot') {
        targetCtx.drawImage(
          floatCanvas,
          offsetX + box.x * curZoom,
          offsetY + box.y * curZoom,
          box.w * curZoom,
          box.h * curZoom
        );
      } else {
        if (dragState.duplicate) {
          targetCtx.drawImage(
            floatCanvas,
            offsetX + box.x * curZoom,
            offsetY + box.y * curZoom,
            box.w * curZoom,
            box.h * curZoom
          );
        }
        targetCtx.drawImage(
          floatCanvas,
          offsetX + (box.x + dragState.moveOffset.x) * curZoom,
          offsetY + (box.y + dragState.moveOffset.y) * curZoom,
          box.w * curZoom,
          box.h * curZoom
        );
      }
    };

    ctx.setTransform(dprNow, 0, 0, dprNow, 0, 0);
    ctx.imageSmoothingEnabled = curZoom < 1;

    // Viewport-direct multi-layer composite path:
    // Used during live multi-layer opacity drags OR transform drags under upper layers / blend modes / multi-layer selections.
    // Composites ONLY the visible viewport pixels directly to artCanvasRef (zero 4K offscreen/mipmap churn!).
    const useViewportMultiLayer =
      liveOpacityViewportModeRef.current ||
      (tp !== null && drag !== null && !transformOverlayOnPresentRef.current);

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

          const effBlendMode = getLiveLayerBlendMode(layer, liveOp);
          const compositeOp = getCompositeOp(effBlendMode);
          const tpEntry = tp && drag ? tp.layers.get(layer.id) : undefined;
          if (tp && drag && tpEntry) {
            ctx.globalCompositeOperation = compositeOp;
            ctx.globalAlpha = tileAlpha * (effOpacity / 100);
            ctx.drawImage(tpEntry.bgCanvas, sx0, sy0, sw, sh, dx, dy, dw, dh);
            drawTransformFloat(ctx, tpEntry.floatCanvas, tp.box, drag, offsetX, offsetY);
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

          if (effBlendMode === 'subtract' || effBlendMode === 'divide') {
            applyCustomBlendOnCanvas(
              ctx,
              drawSrc,
              effBlendMode,
              tileAlpha * (effOpacity / 100),
              sx0,
              sy0,
              sw,
              sh,
              dx * dprNow,
              dy * dprNow,
              dw * dprNow,
              dh * dprNow
            );
          } else {
            ctx.globalCompositeOperation = compositeOp;
            ctx.globalAlpha = tileAlpha * (effOpacity / 100);
            ctx.drawImage(drawSrc, sx0, sy0, sw, sh, dx, dy, dw, dh);
          }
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
    const singleTransformEntry =
      tp && tp.singleLayerId ? tp.layers.get(tp.singleLayerId) ?? null : null;
    const overlayTransform =
      tp !== null &&
      drag !== null &&
      transformOverlayOnPresentRef.current &&
      transformOverlayEffOpacityRef.current > 0 &&
      singleTransformEntry !== null;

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

      if (overlayTransform && tp && drag && singleTransformEntry) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(offsetX, offsetY, w * curZoom, h * curZoom);
        ctx.clip();
        ctx.globalAlpha = alpha * (transformOverlayEffOpacityRef.current / 100);
        drawTransformFloat(ctx, singleTransformEntry.floatCanvas, tp.box, drag, offsetX, offsetY);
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
      if (!layerPixels && !(tp && tp.layers.has(layer.id))) continue;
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

      // Single-layer transform fast path: present tpSingleEntry.bgCanvas directly (zero offscreen allocation!)
      // and overlay tpSingleEntry.floatCanvas at 60 FPS inside presentArtViewport.
      const tpSingleEntry =
        tp && tp.singleLayerId === layer.id ? tp.layers.get(layer.id) ?? null : null;
      if (tp && tpSingleEntry) {
        transformOverlayOnPresentRef.current = true;
        transformOverlayEffOpacityRef.current = effOpacity;
        if (isLargeCanvas && offscreenCanvasRef.current) {
          releaseCanvas(offscreenCanvasRef.current);
          offscreenCanvasRef.current = null;
        }
        lastCompositeMetaRef.current = null;
        directLayerIdRef.current = null;
        const prevSource = presentSourceRef.current;
        presentSourceRef.current = tpSingleEntry.bgCanvas;
        presentSourceAlphaRef.current = effOpacity / 100;
        if (prevSource !== tpSingleEntry.bgCanvas) {
          invalidateMipmaps(tpSingleEntry.bgCanvas, width, height);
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
      if (tp && tp.layers.has(item.layer.id)) {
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
        if (d.layer.blendMode === 'subtract' || d.layer.blendMode === 'divide') {
          applyCustomBlendOnCanvas(
            offCtx,
            d.canvas,
            d.layer.blendMode,
            d.effOpacity / 100,
            rx,
            ry,
            rw,
            rh,
            rx,
            ry,
            rw,
            rh
          );
        } else {
          offCtx.globalAlpha = d.effOpacity / 100;
          offCtx.globalCompositeOperation = getCompositeOp(d.layer.blendMode);
          offCtx.drawImage(d.canvas, rx, ry, rw, rh, rx, ry, rw, rh);
        }
        offCtx.globalAlpha = 1;
        offCtx.globalCompositeOperation = 'source-over';
      }

      presentSourceRef.current = offscreen;
      presentSourceAlphaRef.current = 1;
      invalidateMipmaps(offscreen, width, height, { x: rx, y: ry, w: rw, h: rh });
    } else if (tp) {
      // Transform-active multi-layer setup (runs ONCE on pointerdown, never during drag!).
      // If transforming a single top-most layer with normal blendMode, composite static base ONCE
      // into offscreenCanvasRef + mipmaps and overlay its floatCanvas at 60 FPS in presentArtViewport.
      // Otherwise (multi-layer or non-top/blendMode), presentArtViewport composites visible viewport slice directly.
      const singleEntry =
        tp.layers.size === 1 && tp.singleLayerId ? tp.layers.get(tp.singleLayerId) ?? null : null;
      const transformIdx =
        singleEntry !== null ? syncedDrawables.findIndex((d) => d.isTransform) : -1;
      const transformDrawable = transformIdx >= 0 ? syncedDrawables[transformIdx] : null;
      const canOverlayOnOffscreen =
        singleEntry !== null &&
        transformDrawable !== null &&
        transformIdx === syncedDrawables.length - 1 &&
        transformDrawable.layer.blendMode === 'normal';

      transformOverlayOnPresentRef.current = canOverlayOnOffscreen;
      transformOverlayEffOpacityRef.current = transformDrawable ? transformDrawable.effOpacity : 0;

      if (canOverlayOnOffscreen && singleEntry) {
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
            if (d.layer.blendMode === 'subtract' || d.layer.blendMode === 'divide') {
              applyCustomBlendOnCanvas(offCtx, singleEntry.bgCanvas, d.layer.blendMode, d.effOpacity / 100, 0, 0, width, height, 0, 0, width, height);
            } else {
              offCtx.globalAlpha = d.effOpacity / 100;
              offCtx.globalCompositeOperation = compositeOp;
              offCtx.drawImage(singleEntry.bgCanvas, 0, 0);
            }
            offCtx.globalAlpha = 1;
            offCtx.globalCompositeOperation = 'source-over';
            continue;
          }
          if (!d.canvas) continue;
          if (d.layer.blendMode === 'subtract' || d.layer.blendMode === 'divide') {
            applyCustomBlendOnCanvas(offCtx, d.canvas, d.layer.blendMode, d.effOpacity / 100, 0, 0, width, height, 0, 0, width, height);
          } else {
            offCtx.globalAlpha = d.effOpacity / 100;
            offCtx.globalCompositeOperation = compositeOp;
            offCtx.drawImage(d.canvas, 0, 0);
          }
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
        if (d.layer.blendMode === 'subtract' || d.layer.blendMode === 'divide') {
          applyCustomBlendOnCanvas(offCtx, d.canvas, d.layer.blendMode, d.effOpacity / 100, 0, 0, width, height, 0, 0, width, height);
        } else {
          offCtx.globalAlpha = d.effOpacity / 100;
          offCtx.globalCompositeOperation = getCompositeOp(d.layer.blendMode);
          offCtx.drawImage(d.canvas, 0, 0);
        }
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

          if (layer.blendMode === 'subtract' || layer.blendMode === 'divide') {
            applyCustomBlendOnCanvas(offCtx, cached.canvas, layer.blendMode, layerEffOpacity / 100, rx, ry, rw, rh, rx, ry, rw, rh);
          } else {
            offCtx.globalAlpha = layerEffOpacity / 100;
            offCtx.globalCompositeOperation = getCompositeOp(layer.blendMode);
            offCtx.drawImage(cached.canvas, rx, ry, rw, rh, rx, ry, rw, rh);
          }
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

          if (layer.blendMode === 'subtract' || layer.blendMode === 'divide') {
            applyCustomBlendOnCanvas(offCtx, cached.canvas, layer.blendMode, layerEffOpacity / 100, 0, 0, width, height, 0, 0, width, height);
          } else {
            offCtx.globalAlpha = layerEffOpacity / 100;
            offCtx.globalCompositeOperation = getCompositeOp(layer.blendMode);
            offCtx.drawImage(cached.canvas, 0, 0);
          }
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
      // Bypass when previewing a live blend mode so multi-layer blend compositing runs accurately.
      const directId = directLayerIdRef.current;
      if (directId && presentSourceRef.current && !preview.blendMode) {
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

  // Subscribe to lightweight live shape & eyedropper loupe previews (zero React re-renders during drag)
  useEffect(() => {
    const unsubShape = subscribeLiveShapePreview(() => {
      scheduleRenderUI();
    });
    const unsubEye = subscribeLiveEyedropper(() => {
      scheduleRenderUI();
    });
    return () => {
      unsubShape();
      unsubEye();
    };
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

    // 1b. Draw Tile Grid (from Sprite Properties grid config)
    const curOverlays = overlaySettingsRef.current;
    if (curOverlays.showTileGrid) {
      const tileW = Math.max(1, Math.round(gridConfig?.width ?? 16));
      const tileH = Math.max(1, Math.round(gridConfig?.height ?? 16));
      const originX = Math.round(gridConfig?.x ?? 0);
      const originY = Math.round(gridConfig?.y ?? 0);
      if (tileW * z >= 4 && tileH * z >= 4) {
        ctx.save();
        ctx.strokeStyle = 'rgba(96, 165, 250, 0.42)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        const firstCol = Math.ceil((0 - originX) / tileW);
        const lastCol = Math.floor((width - originX) / tileW);
        for (let col = firstCol; col <= lastCol; col++) {
          const gx = originX + col * tileW;
          if (gx <= 0 || gx >= width) continue;
          const screenX = Math.round(px + gx * z) + 0.5;
          ctx.moveTo(screenX, py);
          ctx.lineTo(screenX, py + height * z);
        }
        const firstRow = Math.ceil((0 - originY) / tileH);
        const lastRow = Math.floor((height - originY) / tileH);
        for (let row = firstRow; row <= lastRow; row++) {
          const gy = originY + row * tileH;
          if (gy <= 0 || gy >= height) continue;
          const screenY = Math.round(py + gy * z) + 0.5;
          ctx.moveTo(px, screenY);
          ctx.lineTo(px + width * z, screenY);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // 1c. Draw Slices Overlay
    if (curOverlays.showSlices && slices.length > 0) {
      ctx.save();
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      for (const slice of slices) {
        if (!slice.keys || slice.keys.length === 0) continue;
        let activeKey = slice.keys[0];
        let bestFrame = -Infinity;
        for (const k of slice.keys) {
          const kf = k.frameIndex ?? k.frame ?? 0;
          if (kf <= activeFrameIndex && kf >= bestFrame) {
            bestFrame = kf;
            activeKey = k;
          }
        }
        if (!activeKey) continue;
        const sx = Math.round(px + activeKey.x * z) + 0.5;
        const sy = Math.round(py + activeKey.y * z) + 0.5;
        const sw = Math.max(1, Math.round(activeKey.w * z));
        const sh = Math.max(1, Math.round(activeKey.h * z));
        const sliceColor = slice.color || '#f59e0b';

        ctx.strokeStyle = sliceColor;
        ctx.lineWidth = 1;
        ctx.setLineDash([]);
        ctx.strokeRect(sx, sy, sw, sh);

        if (activeKey.center) {
          const cx = Math.round(px + (activeKey.x + activeKey.center.x) * z) + 0.5;
          const cy = Math.round(py + (activeKey.y + activeKey.center.y) * z) + 0.5;
          const cw = Math.max(1, Math.round(activeKey.center.w * z));
          const ch = Math.max(1, Math.round(activeKey.center.h * z));
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = sliceColor;
          ctx.globalAlpha = 0.75;
          ctx.strokeRect(cx, cy, cw, ch);
          ctx.restore();
        }

        if (activeKey.pivot) {
          const pivX = px + (activeKey.x + activeKey.pivot.x) * z;
          const pivY = py + (activeKey.y + activeKey.pivot.y) * z;
          ctx.beginPath();
          ctx.moveTo(pivX - 4, pivY);
          ctx.lineTo(pivX + 4, pivY);
          ctx.moveTo(pivX, pivY - 4);
          ctx.lineTo(pivX, pivY + 4);
          ctx.stroke();
        }

        if (sw >= 18) {
          const tagText = slice.name || 'Slice';
          const textW = ctx.measureText(tagText).width;
          const tagW = Math.ceil(textW + 8);
          const tagH = 14;
          ctx.fillStyle = sliceColor;
          ctx.fillRect(sx - 0.5, sy - 0.5, tagW, tagH);
          ctx.fillStyle = '#09090b';
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'left';
          ctx.fillText(tagText, sx + 3.5, sy + tagH / 2);
        }
      }
      ctx.restore();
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

    // Shared translucent HUD pill renderer (consistent with Crop readout)
    const vwUi = containerSize.width || canvas.width / dpr;
    const vhUi = containerSize.height || canvas.height / dpr;
    const drawHudPill = (label: string, anchorX: number, anchorY: number, fallbackBelowY?: number) => {
      ctx.save();
      ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
      const textMetrics = ctx.measureText(label);
      const pillPadX = 8;
      const pillW = Math.ceil(textMetrics.width + pillPadX * 2);
      const pillH = 22;

      let pillX = anchorX - pillW / 2;
      let pillY = anchorY - pillH - 10;
      if (pillY < 10) {
        pillY = fallbackBelowY !== undefined ? fallbackBelowY + 10 : anchorY + 14;
        if (pillY + pillH > vhUi - 16) {
          pillY = Math.max(10, vhUi - pillH - 16);
        }
      }
      pillX = Math.max(10, Math.min(vwUi - pillW - 10, pillX));

      ctx.fillStyle = 'rgba(20, 20, 23, 0.92)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f4f4f5';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(label, pillX + pillW / 2, pillY + pillH / 2 + 0.5);
      ctx.restore();
    };

    const formatSigned = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
    const modeBadgeText = (mode: SelectionMode) =>
      mode === 'add' ? ' · + Add' : mode === 'subtract' ? ' · − Sub' : mode === 'intersect' ? ' · ∩ Int' : '';

    // 3. Draw Selection (Marching Ants with cached Path2D & sub-pixel decimation for 4K selections)
    const drag = transformDragRef.current;
    const selDrag = selectionDragRef.current;
    const dragIsScaling = drag?.mode === 'scale';
    const dragIsRotating = drag?.mode === 'rotate';
    const dragIsMoving = drag?.mode === 'move';
    const dragIsPivot = drag?.mode === 'pivot';
    const dragCurrentBox = dragIsScaling ? drag.currentBox : null;
    const dragRotationPivot = dragIsRotating ? drag.rotationPivot : null;
    const dragRotationAngle = dragIsRotating ? drag.rotationAngle : 0;
    const dragMoveOffset = dragIsMoving ? drag.moveOffset : null;
    const outlineMoveOffset = selDrag?.kind === 'move-outline' ? selDrag.outlineOffset : null;

    if (selectionMask && selectionMask.size > 0) {
      ctx.save();
      ctx.translate(px, py);

      if (dragIsScaling && dragCurrentBox) {
        ctx.beginPath();
        ctx.rect(dragCurrentBox.x * z, dragCurrentBox.y * z, dragCurrentBox.w * z, dragCurrentBox.h * z);
        ctx.lineWidth = 1;
        ctx.setLineDash([]);
        ctx.strokeStyle = '#000000';
        ctx.stroke();
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = -dashOffset;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      } else {
        if (dragIsRotating && dragRotationPivot) {
          const rpx = dragRotationPivot.x * z;
          const rpy = dragRotationPivot.y * z;
          ctx.translate(rpx, rpy);
          ctx.rotate(dragRotationAngle);
          ctx.translate(-rpx, -rpy);
        }

        const ox = dragMoveOffset ? dragMoveOffset.x : outlineMoveOffset ? outlineMoveOffset.x : 0;
        const oy = dragMoveOffset ? dragMoveOffset.y : outlineMoveOffset ? outlineMoveOffset.y : 0;

        if (selectionBorderSegments && selectionBorderSegments.length > 0) {
          const cWidth = vwUi;
          const cHeight = vhUi;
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
          ctx.setLineDash([]);
          ctx.strokeStyle = '#000000';
          ctx.stroke(cachedPath.path);

          ctx.setLineDash([4, 4]);
          ctx.lineDashOffset = -dashOffset;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke(cachedPath.path);
          ctx.restore();
        }
      }
      ctx.restore();
    } else {
      selectionPathCacheRef.current = null;
    }

    // 3b. Transform Bounding Box, Screen-Space Handles, Pivot Reticle, Axis Guides & Live HUD
    if (tool === 'move') {
      const box = dragIsScaling && dragCurrentBox ? dragCurrentBox : transformTargetBox;
      if (box) {
        const hoverH = drag
          ? dragIsScaling
            ? drag.scaleHandle
            : dragIsRotating
              ? 'rotate'
              : dragIsPivot
                ? 'pivot'
                : 'move'
          : transformHoverHandleRef.current;

        const curMoveOx = dragIsMoving && dragMoveOffset ? dragMoveOffset.x : 0;
        const curMoveOy = dragIsMoving && dragMoveOffset ? dragMoveOffset.y : 0;
        const curPivot =
          dragIsRotating && dragRotationPivot
            ? dragRotationPivot
            : dragIsPivot && drag
              ? drag.rotationPivot
              : customPivotRef.current ?? { x: box.x + box.w / 2, y: box.y + box.h / 2 };

        const sx0 = px + (box.x + curMoveOx) * z;
        const sy0 = py + (box.y + curMoveOy) * z;
        const swPx = box.w * z;
        const shPx = box.h * z;

        // Axis-lock guide line while Move-dragging with Shift
        if (dragIsMoving && drag?.constrainAxis) {
          const originSx = px + (box.x + box.w / 2) * z;
          const originSy = py + (box.y + box.h / 2) * z;
          ctx.save();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          if (drag.constrainAxis === 'h') {
            ctx.moveTo(0, originSy);
            ctx.lineTo(vwUi, originSy);
          } else if (drag.constrainAxis === 'v') {
            ctx.moveTo(originSx, 0);
            ctx.lineTo(originSx, vhUi);
          } else {
            const slope = drag.constrainAxis === 'diag-pos' ? 1 : -1;
            const span = Math.max(vwUi, vhUi) * 1.5;
            ctx.moveTo(originSx - span, originSy - span * slope);
            ctx.lineTo(originSx + span, originSy + span * slope);
          }
          ctx.stroke();
          ctx.restore();
        }

        ctx.save();
        if (dragIsRotating && dragRotationPivot) {
          const rpx = px + dragRotationPivot.x * z;
          const rpy = py + dragRotationPivot.y * z;
          ctx.translate(rpx, rpy);
          ctx.rotate(dragRotationAngle);
          ctx.translate(-rpx, -rpy);
        }

        // Crisp transform bounding box frame (essential both when no selection is active and for non-rect selections)
        const showBoxOutline = !selectionMask || selectionMask.size === 0 || !selectionMask.isRect || dragIsRotating || dragIsScaling;
        if (showBoxOutline) {
          ctx.save();
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
          ctx.strokeRect(Math.round(sx0) + 0.5, Math.round(sy0) + 0.5, Math.round(swPx), Math.round(shPx));
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
          ctx.setLineDash(selectionMask && selectionMask.size > 0 && !selectionMask.isRect ? [4, 4] : []);
          ctx.strokeRect(Math.round(sx0) + 0.5, Math.round(sy0) + 0.5, Math.round(swPx), Math.round(shPx));
          ctx.restore();
        }

        // Handles & Pivot (hidden during Move drag for unobstructed alignment)
        if (!dragIsMoving) {
          // Fixed screen-space lollipop rotation stem (always 24px above top edge regardless of zoom)
          if (!dragIsScaling) {
            const stemTopX = sx0 + swPx / 2;
            const stemTopY = sy0 - ROTATE_STEM_SCREEN_PX;
            const isRotActive = hoverH === 'rotate' || dragIsRotating;
            ctx.setLineDash([]);
            ctx.lineWidth = 2;
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
            ctx.beginPath();
            ctx.moveTo(stemTopX, sy0);
            ctx.lineTo(stemTopX, stemTopY);
            ctx.stroke();
            ctx.lineWidth = 1;
            ctx.strokeStyle = isRotActive ? '#38bdf8' : '#ffffff';
            ctx.beginPath();
            ctx.moveTo(stemTopX, sy0);
            ctx.lineTo(stemTopX, stemTopY);
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(stemTopX, stemTopY, 4.5, 0, Math.PI * 2);
            ctx.fillStyle = isRotActive ? '#38bdf8' : '#ffffff';
            ctx.fill();
            ctx.lineWidth = 1.25;
            ctx.strokeStyle = '#09090b';
            ctx.stroke();
          }

          // 8 Screen-Space Scale Handles
          const hs = 4;
          const handlePoints: { id: TransformScaleHandle; x: number; y: number }[] = [
            { id: 'nw', x: sx0, y: sy0 },
            { id: 'n', x: sx0 + swPx / 2, y: sy0 },
            { id: 'ne', x: sx0 + swPx, y: sy0 },
            { id: 'e', x: sx0 + swPx, y: sy0 + shPx / 2 },
            { id: 'se', x: sx0 + swPx, y: sy0 + shPx },
            { id: 's', x: sx0 + swPx / 2, y: sy0 + shPx },
            { id: 'sw', x: sx0, y: sy0 + shPx },
            { id: 'w', x: sx0, y: sy0 + shPx / 2 },
          ];
          ctx.setLineDash([]);
          ctx.lineWidth = 1.25;
          for (let i = 0; i < handlePoints.length; i++) {
            const hp = handlePoints[i];
            const active = hoverH === hp.id;
            const r = active ? hs + 0.5 : hs;
            ctx.fillStyle = active ? '#38bdf8' : '#ffffff';
            ctx.strokeStyle = '#09090b';
            ctx.fillRect(Math.round(hp.x - r) + 0.5, Math.round(hp.y - r) + 0.5, r * 2, r * 2);
            ctx.strokeRect(Math.round(hp.x - r) + 0.5, Math.round(hp.y - r) + 0.5, r * 2, r * 2);
          }

          // Center / Custom Rotation Pivot Reticle
          if (!dragIsScaling && swPx >= 18 && shPx >= 18) {
            const pivSx = px + curPivot.x * z;
            const pivSy = py + curPivot.y * z;
            const isPivActive = hoverH === 'pivot' || dragIsPivot;
            const isCustomPiv = customPivotRef.current !== null;
            const pivColor = isPivActive ? '#38bdf8' : isCustomPiv ? '#f59e0b' : 'rgba(255,255,255,0.92)';

            ctx.save();
            ctx.setLineDash([]);
            // Outer shadow for contrast
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(pivSx, pivSy, 4.5, 0, Math.PI * 2);
            ctx.moveTo(pivSx - 7.5, pivSy);
            ctx.lineTo(pivSx + 7.5, pivSy);
            ctx.moveTo(pivSx, pivSy - 7.5);
            ctx.lineTo(pivSx, pivSy + 7.5);
            ctx.stroke();

            ctx.strokeStyle = pivColor;
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.arc(pivSx, pivSy, 4.5, 0, Math.PI * 2);
            ctx.moveTo(pivSx - 7, pivSy);
            ctx.lineTo(pivSx + 7, pivSy);
            ctx.moveTo(pivSx, pivSy - 7);
            ctx.lineTo(pivSx, pivSy + 7);
            ctx.stroke();
            ctx.restore();
          }
        }
        ctx.restore();

        // Live Transform HUD Readout Pill
        if (drag) {
          if (dragIsMoving && dragMoveOffset) {
            const dupTag = drag.duplicate ? ' · Duplicate' : '';
            const axisTag = drag.constrainAxis ? ' · Lock' : '';
            drawHudPill(
              `Δ ${formatSigned(dragMoveOffset.x)}, ${formatSigned(dragMoveOffset.y)} px${dupTag}${axisTag}`,
              sx0 + swPx / 2,
              sy0,
              sy0 + shPx
            );
          } else if (dragIsScaling && dragCurrentBox) {
            const pctX = Math.round((dragCurrentBox.w / Math.max(1, drag.initialBox.w)) * 100);
            const pctY = Math.round((dragCurrentBox.h / Math.max(1, drag.initialBox.h)) * 100);
            const flipTag =
              dragCurrentBox.flipX && dragCurrentBox.flipY
                ? ' · Flip HV'
                : dragCurrentBox.flipX
                  ? ' · Flip H'
                  : dragCurrentBox.flipY
                    ? ' · Flip V'
                    : '';
            const pctStr = pctX === pctY ? `${pctX}%` : `${pctX}% × ${pctY}%`;
            drawHudPill(
              `${dragCurrentBox.w} × ${dragCurrentBox.h} px (${pctStr})${flipTag}`,
              sx0 + swPx / 2,
              sy0,
              sy0 + shPx
            );
          } else if (dragIsRotating) {
            const degStr = Number.isInteger(drag.rotationDeg)
              ? `${drag.rotationDeg}°`
              : `${drag.rotationDeg.toFixed(1)}°`;
            const snapTag = drag.rotationSnapped ? ' · 15° Snap' : '';
            drawHudPill(
              `${degStr}${snapTag}`,
              sx0 + swPx / 2,
              sy0 - ROTATE_STEM_SCREEN_PX,
              sy0 + shPx
            );
          } else if (dragIsPivot) {
            drawHudPill(
              `Pivot ${curPivot.x.toFixed(1)}, ${curPivot.y.toFixed(1)} px`,
              px + curPivot.x * z,
              py + curPivot.y * z
            );
          }
        }
      }
    }

    // 3c. Selection Outline Move Axis Guide & HUD
    if (selDrag?.kind === 'move-outline' && selectionBoundingBox) {
      const box = selectionBoundingBox;
      const sx0 = px + (box.x + selDrag.outlineOffset.x) * z;
      const sy0 = py + (box.y + selDrag.outlineOffset.y) * z;
      const swPx = box.w * z;
      const shPx = box.h * z;
      if (selDrag.outlineAxis) {
        const originSx = px + (box.x + box.w / 2) * z;
        const originSy = py + (box.y + box.h / 2) * z;
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        if (selDrag.outlineAxis === 'h') {
          ctx.moveTo(0, originSy);
          ctx.lineTo(vwUi, originSy);
        } else if (selDrag.outlineAxis === 'v') {
          ctx.moveTo(originSx, 0);
          ctx.lineTo(originSx, vhUi);
        } else {
          const slope = selDrag.outlineAxis === 'diag-pos' ? 1 : -1;
          const span = Math.max(vwUi, vhUi) * 1.5;
          ctx.moveTo(originSx - span, originSy - span * slope);
          ctx.lineTo(originSx + span, originSy + span * slope);
        }
        ctx.stroke();
        ctx.restore();
      }
      drawHudPill(
        `Selection Δ ${formatSigned(selDrag.outlineOffset.x)}, ${formatSigned(selDrag.outlineOffset.y)} px`,
        sx0 + swPx / 2,
        sy0,
        sy0 + shPx
      );
    }

    // 4. Draw Active Marquee Preview (Rect / Ellipse with Shift 1:1, Alt from-center, Space reposition)
    if (selDrag && (selDrag.kind === 'rect' || selDrag.kind === 'ellipse')) {
      const rect = computeMarqueeRect(
        selDrag.startPixel,
        selDrag.currentPixel,
        {
          square: selDrag.square,
          fromCenter: selDrag.fromCenter,
          width,
          height,
          offsetX: selDrag.spaceOffsetX,
          offsetY: selDrag.spaceOffsetY,
        }
      );
      if (rect) {
        const rx = px + rect.x * z;
        const ry = py + rect.y * z;
        const rw = rect.w * z;
        const rh = rect.h * z;
        ctx.save();
        ctx.beginPath();
        if (selDrag.kind === 'rect') {
          ctx.rect(rx, ry, rw, rh);
        } else {
          ctx.ellipse(rx + rw / 2, ry + rh / 2, rw / 2, rh / 2, 0, 0, 2 * Math.PI);
        }
        ctx.lineWidth = 1;
        ctx.setLineDash([]);
        ctx.strokeStyle = '#000000';
        ctx.stroke();
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = -dashOffset;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.restore();

        const sqTag = selDrag.square ? ' · 1:1' : '';
        drawHudPill(
          `${rect.w} × ${rect.h} px${sqTag}${modeBadgeText(selDrag.effectiveMode)}`,
          rx + rw / 2,
          ry,
          ry + rh
        );
      }
    }

    // 5. Draw Lasso / Polygonal Lasso Preview (45° Shift snap, vertex markers, close-snap ring)
    if (polyPoints.length > 0) {
      ctx.save();
      ctx.translate(px, py);
      ctx.beginPath();
      ctx.moveTo(polyPoints[0].x * z + z / 2, polyPoints[0].y * z + z / 2);
      for (let i = 1; i < polyPoints.length; i++) {
        ctx.lineTo(polyPoints[i].x * z + z / 2, polyPoints[i].y * z + z / 2);
      }
      if (tool === 'poly-lasso-select' && cursorPos) {
        const previewPt = polyShiftRef.current
          ? snapPolyPoint45(polyPoints[polyPoints.length - 1], cursorPos)
          : cursorPos;
        ctx.lineTo(previewPt.x * z + z / 2, previewPt.y * z + z / 2);
      } else if (tool === 'lasso-select' && polyPoints.length > 2) {
        // Show closed loop hint for freehand lasso
        ctx.closePath();
      }
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.strokeStyle = '#000000';
      ctx.stroke();
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -dashOffset;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      // Vertex markers & close-snap ring for Polygonal Lasso
      if (tool === 'poly-lasso-select') {
        ctx.setLineDash([]);
        for (let i = 0; i < polyPoints.length; i++) {
          const vx = polyPoints[i].x * z + z / 2;
          const vy = polyPoints[i].y * z + z / 2;
          const isCloseTarget = i === 0 && polyPoints.length >= 3 && polyHoverCloseRef.current;
          ctx.beginPath();
          ctx.arc(vx, vy, isCloseTarget ? 6 : 2.5, 0, Math.PI * 2);
          ctx.fillStyle = isCloseTarget ? 'rgba(56, 189, 248, 0.35)' : '#ffffff';
          ctx.fill();
          ctx.lineWidth = isCloseTarget ? 1.75 : 1;
          ctx.strokeStyle = isCloseTarget ? '#38bdf8' : '#09090b';
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 5b. Draw Live Shape / Line Vector Preview & On-Canvas Dimension/Angle HUD Pill
    const shapePreview = getLiveShapePreview();
    if (shapePreview && shapePreview.projectId === projectId) {
      if (shapePreview.renderVectorFill && (shapePreview.tool === 'filled-rect' || shapePreview.tool === 'filled-ellipse')) {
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
        const op = shapePreview.opacity ?? 1;
        ctx.globalAlpha = shapePreview.isShading ? 0.25 : Math.max(0.12, Math.min(0.85, op * 0.72));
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

      // Live HUD Pill (W × H px for Rect/Ellipse, Length + Angle for Line)
      const vw = containerSize.width || canvas.width / dpr;
      const vh = containerSize.height || canvas.height / dpr;
      let hudText: string;
      let anchorSx: number;
      let anchorSy: number;
      if (shapePreview.tool === 'line') {
        const dx = shapePreview.x1 - shapePreview.x0;
        const dy = shapePreview.y1 - shapePreview.y0;
        const lenPx = Math.round(Math.hypot(dx, dy) + 1);
        const degRaw = (Math.atan2(-dy, dx) * 180) / Math.PI;
        const deg = Math.round(degRaw);
        hudText = `${lenPx} px  ·  ${deg}°  (${dx >= 0 ? '+' : ''}${dx}, ${dy >= 0 ? '+' : ''}${dy})`;
        anchorSx = px + ((shapePreview.x0 + shapePreview.x1 + 1) / 2) * z;
        anchorSy = py + Math.min(shapePreview.y0, shapePreview.y1) * z;
      } else {
        const wPx = shapePreview.right - shapePreview.left + 1;
        const hPx = shapePreview.bottom - shapePreview.top + 1;
        hudText = `${wPx} × ${hPx} px`;
        anchorSx = px + ((shapePreview.left + shapePreview.right + 1) / 2) * z;
        anchorSy = py + shapePreview.top * z;
      }

      ctx.save();
      ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
      const tw = ctx.measureText(hudText).width;
      const pillW = Math.ceil(tw + 16);
      const pillH = 22;
      let pillX = anchorSx - pillW / 2;
      let pillY = anchorSy - pillH - 10;
      if (pillY < 10) {
        pillY = py + (shapePreview.bottom + 1) * z + 10;
      }
      pillX = Math.max(10, Math.min(vw - pillW - 10, pillX));
      pillY = Math.max(10, Math.min(vh - pillH - 10, pillY));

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
      ctx.fillText(hudText, pillX + pillW / 2, pillY + pillH / 2 + 0.5);
      ctx.restore();
    }

    // 5c. Shift-Hover Straight-Line Chain Guide (from previous stroke end to cursor)
    if (shiftHoveringBrush && !isDrawing && cursorPos && BRUSH_CHAIN_HOVER_TOOLS.has(tool)) {
      const anchor = getLastStrokeAnchor();
      if (
        anchor &&
        anchor.projectId === projectId &&
        anchor.layerId === activeLayerId &&
        anchor.frameIndex === activeFrameIndex &&
        anchor.tool === tool
      ) {
        const ax = px + (anchor.x + 0.5) * z;
        const ay = py + (anchor.y + 0.5) * z;
        const bx = px + (cursorPos.x + 0.5) * z;
        const by = py + (cursorPos.y + 0.5) * z;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.lineWidth = 2.5;
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
        ctx.stroke();
        ctx.lineWidth = 1.25;
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(ax, ay, 3, 0, Math.PI * 2);
        ctx.fillStyle = '#38bdf8';
        ctx.fill();
        ctx.strokeStyle = '#09090b';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 5d. Photoshop / Affinity-Style Dual-Ring Eyedropper Color Loupe
    const eyePreview = getLiveEyedropper();
    if (eyePreview && eyePreview.projectId === projectId) {
      const vw = containerSize.width || canvas.width / dpr;
      const vh = containerSize.height || canvas.height / dpr;
      const targetSx = px + (eyePreview.x + 0.5) * z;
      const targetSy = py + (eyePreview.y + 0.5) * z;

      const outerR = 30;
      const innerR = 19;
      let cx = targetSx;
      let cy = targetSy - outerR - 18;
      if (cy - outerR < 10) {
        cy = targetSy + outerR + 18;
      }
      cx = Math.max(outerR + 12, Math.min(vw - outerR - 12, cx));
      cy = Math.max(outerR + 12, Math.min(vh - outerR - 38, cy));

      ctx.save();
      // Subtle highlight square around the sampled pixel
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(px + eyePreview.x * z, py + eyePreview.y * z, Math.max(1, z), Math.max(1, z));
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + eyePreview.x * z, py + eyePreview.y * z, Math.max(1, z), Math.max(1, z));

      // Drop shadow for loupe ring
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 2;

      // Top half-ring: newly sampled color
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, Math.PI, Math.PI * 2, false);
      ctx.arc(cx, cy, innerR, Math.PI * 2, Math.PI, true);
      ctx.closePath();
      ctx.fillStyle = eyePreview.pickedHex ?? '#27272a';
      ctx.fill();

      // Bottom half-ring: previous FG/BG color for instant comparison
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI, false);
      ctx.arc(cx, cy, innerR, Math.PI, 0, true);
      ctx.closePath();
      ctx.fillStyle = eyePreview.previousHex;
      ctx.fill();

      // Inner center preview fill
      ctx.beginPath();
      ctx.arc(cx, cy, innerR - 1, 0, Math.PI * 2);
      ctx.fillStyle = eyePreview.pickedHex ?? '#18181b';
      ctx.fill();

      // Crisp inner & outer divider borders
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR - 0.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
      ctx.stroke();

      // Horizontal split ticks between new (top) and previous (bottom)
      ctx.beginPath();
      ctx.moveTo(cx - outerR, cy);
      ctx.lineTo(cx - innerR, cy);
      ctx.moveTo(cx + innerR, cy);
      ctx.lineTo(cx + outerR, cy);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Attached hex & FG/BG badge below loupe
      const badgeTarget = eyePreview.target === 'secondary' ? 'BG' : 'FG';
      const alphaPct = Math.round((eyePreview.alpha / 255) * 100);
      const hexLabel = eyePreview.pickedHex
        ? `${badgeTarget} ${eyePreview.pickedHex.toUpperCase()}${alphaPct < 100 ? ` · ${alphaPct}%` : ''}`
        : `${badgeTarget} Transparent`;
      ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, monospace';
      const bw = Math.ceil(ctx.measureText(hexLabel).width + 14);
      const bh = 20;
      const bx = Math.max(8, Math.min(vw - bw - 8, cx - bw / 2));
      const by = Math.min(vh - bh - 8, cy + outerR + 6);

      ctx.fillStyle = 'rgba(20, 20, 23, 0.94)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f4f4f5';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(hexLabel, bx + bw / 2, by + bh / 2 + 0.5);
      ctx.restore();
    }

    // 6. Draw Brush Preview (Exact symmetric contour matching brushEngine)
    const isBrushTool = ['pencil', 'eraser', 'smudge', 'blur', 'sharpen', 'color-replace'].includes(tool);
    const isOtherToolWithPreview = ['bucket', 'line', 'rect', 'filled-rect', 'ellipse', 'filled-ellipse', 'eyedropper'].includes(tool);
    if (cursorPos && !drag && !spacePanMode && !isPanning && !eyePreview && (isBrushTool || (!isDrawing && isOtherToolWithPreview))) {
      const { x, y } = cursorPos;
      const effectivePickingHover = altHoveringPaint || tool === 'eyedropper';
      const size = (effectivePickingHover || tool === 'bucket') ? 1 : brushSize;
      const startOffset = Math.floor(size / 2);
      const variants = [{ x, y }];
      if (!effectivePickingHover) {
        if (symmetryX) variants.push({ x: width - 1 - x, y });
        if (symmetryY) variants.push({ x, y: height - 1 - y });
        if (symmetryX && symmetryY) variants.push({ x: width - 1 - x, y: height - 1 - y });
      }

      ctx.save();
      ctx.translate(px, py);
      ctx.beginPath();

      const isSquare = brushShape === 'square' || size <= 1 || effectivePickingHover || tool === 'bucket';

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
      ctx.strokeStyle = effectivePickingHover ? '#38bdf8' : 'rgba(255, 255, 255, 0.95)';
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

      // 7d. Snap Guides (visible during active drag when snapping to canvas, center, content, or user guides)
      if (isDraggingNow && activeGuides.length > 0) {
        ctx.save();
        ctx.lineWidth = 1;
        for (const g of activeGuides) {
          if (g.kind === 'content') {
            ctx.strokeStyle = 'rgba(251, 191, 36, 0.92)';
            ctx.setLineDash([4, 3]);
          } else if (g.kind === 'guide') {
            ctx.strokeStyle = 'rgba(45, 212, 191, 0.95)';
            ctx.setLineDash([]);
          } else if (g.kind === 'center') {
            ctx.strokeStyle = 'rgba(167, 139, 250, 0.9)';
            ctx.setLineDash([6, 3, 2, 3]);
          } else {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
            ctx.setLineDash([4, 3]);
          }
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

      // 7g. Live Dimension Readout Pill anchored cleanly to crop frame & clear of rulers/crop bar
      const summary = summarizeCropChange(activeCrop, width, height);
      const posSuffix =
        activeCrop.x !== 0 || activeCrop.y !== 0
          ? `  ·  ${activeCrop.x}, ${activeCrop.y}`
          : '';
      const deltaSuffix = summary.deltaLabel ? `  ·  ${summary.deltaLabel}` : '';
      const ratioSuffix = cropAspectPreset !== 'free' ? `  ·  ${cropAspectPreset === 'original' ? 'Orig' : cropAspectPreset}` : '';
      const snapLabel =
        isDraggingNow && activeGuides.length > 0
          ? `  ·  Snap: ${
              activeGuides.some((g) => g.kind === 'guide')
                ? 'Guide'
                : activeGuides.some((g) => g.kind === 'content')
                  ? 'Content'
                  : activeGuides.some((g) => g.kind === 'center')
                    ? 'Center'
                    : 'Canvas'
            }`
          : '';
      const label = `${activeCrop.w} × ${activeCrop.h} px${posSuffix}${deltaSuffix}${ratioSuffix}${snapLabel}`;
      ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
      const textMetrics = ctx.measureText(label);
      const pillPadX = 9;
      const pillW = Math.ceil(textMetrics.width + pillPadX * 2);
      const pillH = 22;

      const rulerInset = overlaySettings.showRulers ? RULER_THICKNESS : 0;
      const minPillX = rulerInset + 10;
      const minPillY = rulerInset + 10;

      let pillX = rx + rw / 2 - pillW / 2;
      let pillY = ry - pillH - 10;
      if (pillY < minPillY) {
        pillY = ry + rh + 10;
        if (pillY + pillH > vh - 64) {
          pillY = Math.max(minPillY, ry + 10);
        }
      }
      pillX = Math.max(minPillX, Math.min(vw - pillW - 10, pillX));

      ctx.fillStyle = 'rgba(22, 22, 26, 0.94)';
      ctx.strokeStyle =
        summary.mode === 'expand'
          ? 'rgba(96, 165, 250, 0.55)'
          : summary.mode === 'crop'
            ? 'rgba(251, 191, 36, 0.45)'
            : 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f4f4f5';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(label, pillX + pillW / 2, pillY + pillH / 2 + 0.5);

      ctx.restore();
    }

    // Draw Canvas Guides & Active Guide Drag HUD
    const activeGuideDrag = guideDragRef.current;
    const vwGuide = containerSize.width || canvas.width / dpr;
    const vhGuide = containerSize.height || canvas.height / dpr;
    if (curOverlays.showGuides && guides.length > 0) {
      ctx.save();
      for (const guide of guides) {
        if (activeGuideDrag && !activeGuideDrag.isNew && activeGuideDrag.guideId === guide.id) {
          continue;
        }
        const isHovered = hoveredGuideIdRef.current === guide.id;
        const lineColor = guide.color || DEFAULT_GUIDE_COLOR;
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = isHovered ? 2 : 1;
        ctx.globalAlpha = isHovered ? 1 : 0.85;
        ctx.setLineDash([]);
        ctx.beginPath();
        if (guide.orientation === 'vertical') {
          const gx = Math.round(px + guide.position * z) + 0.5;
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, vhGuide);
        } else {
          const gy = Math.round(py + guide.position * z) + 0.5;
          ctx.moveTo(0, gy);
          ctx.lineTo(vwGuide, gy);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    if (activeGuideDrag) {
      const effectiveOrientation = activeGuideDrag.effectiveOrientation ?? activeGuideDrag.orientation;
      ctx.save();
      ctx.strokeStyle = activeGuideDrag.overRuler ? '#ef4444' : activeGuideDrag.color || DEFAULT_GUIDE_COLOR;
      ctx.lineWidth = 1.5;
      ctx.setLineDash(activeGuideDrag.overRuler ? [4, 4] : []);
      ctx.beginPath();
      if (effectiveOrientation === 'vertical') {
        const gx = Math.round(px + activeGuideDrag.position * z) + 0.5;
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, vhGuide);
      } else {
        const gy = Math.round(py + activeGuideDrag.position * z) + 0.5;
        ctx.moveTo(0, gy);
        ctx.lineTo(vwGuide, gy);
      }
      ctx.stroke();
      ctx.restore();

      const rect = containerRectRef.current;
      const localX = rect ? activeGuideDrag.lastClientX - rect.left : vwGuide / 2;
      const localY = rect ? activeGuideDrag.lastClientY - rect.top : vhGuide / 2;
      const axisLabel = effectiveOrientation === 'vertical' ? 'X' : 'Y';
      const hudLabel = activeGuideDrag.overRuler
        ? activeGuideDrag.isNew
          ? 'Drag onto canvas to place guide'
          : 'Release on ruler to delete guide'
        : `${axisLabel}: ${activeGuideDrag.position} px${activeGuideDrag.snappedTo ? ` · ${activeGuideDrag.snappedTo}` : ''}`;
      drawHudPill(hudLabel, localX, Math.max(36, localY));
    }

    ctx.restore();
  }, [projectId, activeLayerId, activeFrameIndex, containerSize, showGrid, gridConfig, slices, guides, overlaySettings, hoveredGuideId, isGuideDragging, width, height, symmetryX, symmetryY, tool, brushSize, brushShape, selectionMask, selectionBorderSegments, selectionBoundingBox, transformTargetBox, transformHoverHandle, customPivot, startPos, polyPoints, isDrawing, isSelectionDragging, activeTransformMode, cropRect, cropAspectPreset, cropGuideMode, cropHoverHandle, altHoveringPaint, shiftHoveringBrush, spacePanMode, isPanning]);

  useLayoutEffect(() => {
    renderUIRef.current = renderUI;
  });

  useEffect(() => {
    renderUI();
  }, [renderUI]);

  const hasMarchingAnts = Boolean(
    (selectionMask && selectionMask.size > 0) ||
    polyPoints.length > 0 ||
    isSelectionDragging ||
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
  const isMoveTool = tool === 'move';
  const isSelectionMoveOutline =
    isSelectionMovingOutline ||
    (selectionHoverMoveOutline &&
      ['rect-select', 'ellipse-select', 'lasso-select', 'poly-lasso-select', 'magic-wand'].includes(tool));
  const hoveredGuide = hoveredGuideId ? guides.find((g) => g.id === hoveredGuideId) ?? null : null;
  const effectiveGuideDragOrientation = isGuideDragging ? activeGuideDragOrientation : null;
  const guideCursor = effectiveGuideDragOrientation
    ? effectiveGuideDragOrientation === 'vertical'
      ? 'ew-resize'
      : 'ns-resize'
    : hoveredGuide
      ? hoveredGuide.orientation === 'vertical'
        ? 'ew-resize'
        : 'ns-resize'
      : null;

  const effectiveCursor = isPanning
    ? 'grabbing'
    : spacePanMode
      ? 'grab'
      : guideCursor
        ? guideCursor
        : isCropTool
          ? getCropHandleCursor(cropHoverHandle)
          : isMoveTool
            ? getTransformHandleCursor(transformHoverHandle, {
                altDuplicate: altHoveringMove,
                hasTarget: Boolean(transformTargetBox),
              })
            : isSelectionMoveOutline
              ? 'move'
              : altHoveringPaint
                ? 'crosshair'
                : showCursor && useCustomCursor
                  ? 'none'
                  : 'crosshair';
  const showPixelCrosshair =
    showCursor && useCustomCursor && !isPanning && !spacePanMode && !guideCursor && !altHoveringPaint && !isCropTool && !isMoveTool && !isSelectionMoveOutline;
  const cropSummary = cropRect ? summarizeCropChange(cropRect, width, height) : null;
  const cropChanged = cropSummary ? cropSummary.mode !== 'unchanged' : false;
  const backdropCss = useMemo(
    () => getBackdropStyleCss(overlaySettings.backdrop, overlaySettings.checkerSize),
    [overlaySettings.backdrop, overlaySettings.checkerSize]
  );

  return (
    <div 
        ref={containerRef}
        className="w-full h-full flex-1 bg-canvas overflow-hidden relative shadow-inner border-l border-r border-background touch-none"
        style={{ cursor: effectiveCursor }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (e.target instanceof Element && e.target.closest('[data-canvas-ui]')) return;
          const screen = getScreenCoords(e.clientX, e.clientY);
          const coords = getPixelCoords(e.clientX, e.clientY);
          if (
            screen &&
            coords &&
            overlaySettingsRef.current.showGuides &&
            guidesRef.current.length > 0 &&
            (!PAINT_SECONDARY_TOOLS.has(tool) || canInteractWithGuideAt(coords.x, coords.y))
          ) {
            const hit = hitTestGuide(screen.sx, screen.sy, guidesRef.current, panRef.current, zoomRef.current, 6);
            if (hit) {
              guideMenu.open({
                payload: { guide: hit },
                anchor: { x: e.clientX, y: e.clientY },
              });
            }
          }
        }}
        onMouseEnter={(e) => { refreshContainerRect(); mousePosRef.current = { x: e.clientX, y: e.clientY }; setShowCursor(true); }}
        onMouseLeave={() => {
          setShowCursor(false);
          if (!isDrawingRef.current && !panDragRef.current && !guideDragRef.current) {
            cursorPosRef.current = null;
            lastReportedCoordsRef.current = null;
            hoveredGuideIdRef.current = null;
            setHoveredGuideId(null);
            setCursorPixelSample(null);
            scheduleRenderUI();
            if (onMousePosUpdate) onMousePosUpdate(null);
          }
          if (!cropDragRef.current && !transformDragRef.current && !selectionDragRef.current && !isDrawingRef.current && !panDragRef.current && !guideDragRef.current) {
            handlePointerUp();
          }
        }}
        onMouseDown={(e) => {
          if (e.target instanceof Element && e.target.closest('[data-canvas-ui]')) return;
          if (e.button === 1) e.preventDefault();
          handlePointerDown(e.clientX, e.clientY, getModifiers(e), e.button);
        }}
        onMouseMove={(e) => handlePointerMove(e.clientX, e.clientY, getModifiers(e))}
        onMouseUp={handlePointerUp}
        onDoubleClick={(e) => {
          if (e.target instanceof Element && e.target.closest('[data-canvas-ui]')) return;
          if (
            overlaySettingsRef.current.showGuides &&
            !overlaySettingsRef.current.lockGuides &&
            guidesRef.current.length > 0 &&
            onOpenGuideDialog
          ) {
            const screen = getScreenCoords(e.clientX, e.clientY);
            const coords = getPixelCoords(e.clientX, e.clientY);
            if (screen && coords && canInteractWithGuideAt(coords.x, coords.y)) {
              const hit = hitTestGuide(screen.sx, screen.sy, guidesRef.current, panRef.current, zoomRef.current, 6);
              if (hit) {
                onOpenGuideDialog({ mode: 'single', editGuideId: hit.id });
                return;
              }
            }
          }
          if (tool === 'move' && transformTargetBox) {
            const screen = getScreenCoords(e.clientX, e.clientY);
            if (screen) {
              const curPivot =
                customPivotRef.current ?? {
                  x: transformTargetBox.x + transformTargetBox.w / 2,
                  y: transformTargetBox.y + transformTargetBox.h / 2,
                };
              const hit = hitTestTransformHandle(
                screen.sx,
                screen.sy,
                transformTargetBox,
                curPivot,
                panRef.current.x,
                panRef.current.y,
                zoomRef.current
              );
              if (hit === 'pivot') {
                customPivotRef.current = null;
                setCustomPivot(null);
                scheduleRenderUI();
                return;
              }
            }
          }
          if (tool === 'poly-lasso-select' && polyPoints.length > 2) {
            combineSelection(
              getPolygonSelection(polyPoints, width, height),
              polyEffectiveModeRef.current
            );
            setPolyPoints([]);
            polyHoverCloseRef.current = false;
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
          backgroundColor: backdropCss.backgroundColor,
          backgroundImage: backdropCss.backgroundImage,
          backgroundPosition: `${spriteLeft - clipLeft}px ${spriteTop - clipTop}px`,
          backgroundSize: backdropCss.backgroundSize,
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
      {isCropTool && cropRect && cropSummary && (
        <Toolbar
          aria-label="Crop actions"
          data-canvas-ui="crop-bar"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-lg border border-border-strong bg-card/95 px-2 py-1.5 shadow-2xl backdrop-blur-sm"
        >
          <div className="hidden sm:flex items-center gap-1.5 px-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
            <Crop size={12} className="text-primary shrink-0" aria-hidden="true" />
            <span className="font-medium text-foreground">
              {cropRect.w}×{cropRect.h}
            </span>
            {cropSummary.deltaLabel && (
              <span
                className={
                  cropSummary.mode === 'expand'
                    ? 'rounded border border-primary/35 bg-primary/12 px-1 py-0.5 text-[10px] font-medium leading-none text-primary'
                    : cropSummary.mode === 'crop'
                      ? 'rounded border border-warning/35 bg-warning/12 px-1 py-0.5 text-[10px] font-medium leading-none text-warning'
                      : 'rounded border border-border-strong bg-muted/70 px-1 py-0.5 text-[10px] font-medium leading-none text-foreground/85'
                }
              >
                {cropSummary.deltaLabel}
              </span>
            )}
          </div>

          <ToolbarSeparator className="hidden sm:block" />

          <ToolbarGroup aria-label="Crop presets" className="gap-1">
            {onCropFitContent && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <ToolbarButton
                      render={<Button variant="ghost" size="xs" />}
                      onClick={onCropFitContent}
                      className="whitespace-nowrap shrink-0 text-muted-foreground hover:text-foreground"
                    />
                  }
                >
                  <Scissors size={12} aria-hidden="true" />
                  <span>Trim</span>
                </TooltipTrigger>
                <TooltipContent side="top">
                  Fit tightly to non-transparent pixels across all frames
                </TooltipContent>
              </Tooltip>
            )}

            {onCropFitSelection && cropHasSelection && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <ToolbarButton
                      render={<Button variant="ghost" size="xs" />}
                      onClick={onCropFitSelection}
                      className="whitespace-nowrap shrink-0 text-muted-foreground hover:text-foreground"
                    />
                  }
                >
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-[1px] border border-dashed border-current"
                  />
                  <span>Selection</span>
                </TooltipTrigger>
                <TooltipContent side="top">
                  Fit crop rectangle to active selection
                </TooltipContent>
              </Tooltip>
            )}

            {onCropReset && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <ToolbarButton
                      render={<Button variant="ghost" size="xs" />}
                      disabled={!cropChanged}
                      onClick={onCropReset}
                      className="whitespace-nowrap shrink-0 text-muted-foreground hover:text-foreground"
                    />
                  }
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span className="hidden sm:inline">Reset</span>
                </TooltipTrigger>
                <TooltipContent side="top">
                  Reset crop to full canvas ({width}×{height})
                </TooltipContent>
              </Tooltip>
            )}
          </ToolbarGroup>

          <ToolbarSeparator />

          <ToolbarGroup aria-label="Confirm crop" className="gap-1">
            {onCropCancel && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <ToolbarButton
                      render={<Button variant="ghost" size="xs" />}
                      onClick={onCropCancel}
                      className="whitespace-nowrap shrink-0"
                    />
                  }
                >
                  <X size={12} aria-hidden="true" />
                  <span>Cancel</span>
                </TooltipTrigger>
                <TooltipContent side="top">
                  <span>Cancel crop</span>
                  <TooltipShortcut>Esc</TooltipShortcut>
                </TooltipContent>
              </Tooltip>
            )}

            {onCropApply && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <ToolbarButton
                      render={<Button variant="primary" size="xs" />}
                      onClick={handleApplyCropWithAnchor}
                      className="whitespace-nowrap shrink-0"
                    />
                  }
                >
                  <Check size={12} aria-hidden="true" />
                  <span>{cropSummary.actionLabel}</span>
                </TooltipTrigger>
                <TooltipContent side="top">
                  <span>Commit {cropSummary.mode === 'expand' ? 'canvas expansion' : 'crop'}</span>
                  <TooltipShortcut>Enter</TooltipShortcut>
                  <span className="text-muted-foreground">·</span>
                  <TooltipShortcut>Space</TooltipShortcut>
                  <span className="text-muted-foreground">move</span>
                </TooltipContent>
              </Tooltip>
            )}
          </ToolbarGroup>
        </Toolbar>
      )}

      {overlaySettings.showRulers && (
        <CanvasRulers
          projectId={projectId}
          spriteWidth={width}
          spriteHeight={height}
          initialPan={pan}
          initialZoom={localZoom}
          guides={guides}
          showGuides={overlaySettings.showGuides}
          lockGuides={overlaySettings.lockGuides}
          selectionBox={selectionBoundingBox}
          cropRect={isCropTool ? cropRect : null}
          onStartGuideDragFromRuler={startGuideDragFromRuler}
          onQuickAddGuide={handleQuickAddGuide}
          onOpenGuideDialog={(opts) => onOpenGuideDialog?.(opts)}
          onClearAllGuides={() => onUpdateGuides?.([], 'Clear All Guides')}
          onZoomFit={() => requestCanvasFit(projectId)}
          onZoom100={() => requestCanvasZoom(projectId, 1, { centerSprite: true })}
        />
      )}

      <Menu controller={guideMenu}>
        <MenuContent<{ guide: CanvasGuide }> align="start" className="w-52">
          {(menuState) => {
            const g = menuState.payload?.guide;
            if (!g) return null;
            const axisTag = g.orientation === 'vertical' ? 'X' : 'Y';
            const centerPos = Math.round((g.orientation === 'vertical' ? width : height) / 2);
            return (
              <>
                <MenuGroup>
                  <MenuGroupLabel>
                    Guide ({axisTag}: {g.position}px)
                  </MenuGroupLabel>
                  {onOpenGuideDialog && (
                    <MenuItem
                      value="guide-edit"
                      disabled={overlaySettings.lockGuides}
                      onSelect={() => onOpenGuideDialog({ mode: 'single', editGuideId: g.id })}
                    >
                      <MenuItemIcon>
                        <Edit2 size={13} aria-hidden="true" />
                      </MenuItemIcon>
                      <span>Edit Position...</span>
                    </MenuItem>
                  )}
                  <MenuItem
                    value="guide-center"
                    disabled={overlaySettings.lockGuides}
                    onSelect={() => {
                      onUpdateGuides?.(
                        dedupeGuides(
                          guides.map((item) =>
                            item.id === g.id ? { ...item, position: centerPos } : item
                          )
                        ),
                        'Center Guide'
                      );
                    }}
                  >
                    <MenuItemIcon>
                      <LayoutGrid size={13} aria-hidden="true" />
                    </MenuItemIcon>
                    <span>Center ({centerPos}px)</span>
                  </MenuItem>
                  <MenuItem
                    value="guide-flip"
                    disabled={overlaySettings.lockGuides}
                    onSelect={() => {
                      const nextOrient: 'horizontal' | 'vertical' =
                        g.orientation === 'vertical' ? 'horizontal' : 'vertical';
                      onUpdateGuides?.(
                        dedupeGuides(
                          guides.map((item) =>
                            item.id === g.id ? { ...item, orientation: nextOrient } : item
                          )
                        ),
                        'Flip Guide Orientation'
                      );
                    }}
                  >
                    <MenuItemIcon>
                      <ArrowRightLeft size={13} aria-hidden="true" />
                    </MenuItemIcon>
                    <span>
                      Switch to {g.orientation === 'vertical' ? 'Horizontal' : 'Vertical'}
                    </span>
                  </MenuItem>
                </MenuGroup>
                <MenuSeparator />
                <MenuGroup>
                  {onOpenGuideDialog && (
                    <MenuItem
                      value="guide-new"
                      onSelect={() => onOpenGuideDialog({ mode: 'single' })}
                    >
                      <MenuItemIcon>
                        <Plus size={13} aria-hidden="true" />
                      </MenuItemIcon>
                      <span>New Guide...</span>
                    </MenuItem>
                  )}
                  <MenuCheckboxItem
                    value="guide-lock"
                    checked={overlaySettings.lockGuides}
                    onCheckedChange={(checked) =>
                      updateViewportOverlaySettings({ lockGuides: checked })
                    }
                  >
                    <MenuItemIcon>
                      <Lock size={13} aria-hidden="true" />
                    </MenuItemIcon>
                    <span>Lock Guides</span>
                  </MenuCheckboxItem>
                </MenuGroup>
                <MenuSeparator />
                <MenuItem
                  value="guide-delete"
                  destructive
                  disabled={overlaySettings.lockGuides}
                  onSelect={() => {
                    onUpdateGuides?.(
                      guides.filter((item) => item.id !== g.id),
                      'Delete Guide'
                    );
                  }}
                >
                  <MenuItemIcon>
                    <Trash2 size={13} aria-hidden="true" />
                  </MenuItemIcon>
                  <span>Delete Guide</span>
                </MenuItem>
              </>
            );
          }}
        </MenuContent>
      </Menu>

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
