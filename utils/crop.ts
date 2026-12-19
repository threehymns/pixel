import { CanvasGuide, CropAspectPreset, CropRect, Frame, Layer } from '../types';
import { MAX_CANVAS_DIM, MIN_CANVAS_DIM } from '../constants';
import { EMPTY_PIXEL, getLayerParentMap, isLayerVisible } from '../utils';
import { resolveHydratedPixelGrid } from './layerBitmapCache';

export type CropHandle =
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | 'move'
  | 'new';

export type CropSnapKind = 'canvas' | 'content' | 'guide' | 'center';

export interface CropSnapGuide {
  axis: 'x' | 'y';
  pos: number;
  kind: CropSnapKind;
}

export interface CropChangeSummary {
  mode: 'unchanged' | 'crop' | 'expand' | 'mixed';
  deltaW: number;
  deltaH: number;
  expandsCanvas: boolean;
  cropsCanvas: boolean;
  actionLabel: string;
  deltaLabel: string | null;
}

export const CROP_ASPECT_PRESETS: readonly { value: CropAspectPreset; label: string }[] = [
  { value: 'free', label: 'Free' },
  { value: '1:1', label: '1:1' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: 'original', label: 'Original' },
];

export function clampCropRect(rect: CropRect): CropRect {
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    w: Math.max(MIN_CANVAS_DIM, Math.min(MAX_CANVAS_DIM, Math.round(rect.w))),
    h: Math.max(MIN_CANVAS_DIM, Math.min(MAX_CANVAS_DIM, Math.round(rect.h))),
  };
}

export function isSameCropRect(a: CropRect | null, b: CropRect | null): boolean {
  if (!a || !b) return a === b;
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

export function isFullCanvasCrop(rect: CropRect, width: number, height: number): boolean {
  return rect.x === 0 && rect.y === 0 && rect.w === width && rect.h === height;
}

export function getAspectRatioValue(
  preset: CropAspectPreset,
  canvasWidth: number,
  canvasHeight: number
): number | null {
  switch (preset) {
    case '1:1':
      return 1;
    case '4:3':
      return 4 / 3;
    case '3:4':
      return 3 / 4;
    case '16:9':
      return 16 / 9;
    case '9:16':
      return 9 / 16;
    case 'original':
      return canvasWidth / Math.max(1, canvasHeight);
    case 'free':
    default:
      return null;
  }
}

export function fitRectToAspectRatio(
  rect: CropRect,
  ratio: number,
  canvasWidth: number,
  canvasHeight: number
): CropRect {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const currentRatio = rect.w / Math.max(1, rect.h);

  let nextW = rect.w;
  let nextH = rect.h;
  if (currentRatio > ratio) {
    nextW = Math.max(1, Math.round(rect.h * ratio));
  } else {
    nextH = Math.max(1, Math.round(rect.w / ratio));
  }

  let nextX = Math.round(cx - nextW / 2);
  let nextY = Math.round(cy - nextH / 2);

  // Gently keep inside canvas if original rect was inside canvas
  if (rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= canvasWidth && rect.y + rect.h <= canvasHeight) {
    nextX = Math.max(0, Math.min(canvasWidth - nextW, nextX));
    nextY = Math.max(0, Math.min(canvasHeight - nextH, nextY));
  }

  return clampCropRect({ x: nextX, y: nextY, w: nextW, h: nextH });
}

export function getCropHandleCursor(handle: CropHandle | null): string {
  switch (handle) {
    case 'nw':
    case 'se':
      return 'nwse-resize';
    case 'ne':
    case 'sw':
      return 'nesw-resize';
    case 'n':
    case 's':
      return 'ns-resize';
    case 'e':
    case 'w':
      return 'ew-resize';
    case 'move':
      return 'move';
    case 'new':
    default:
      return 'crosshair';
  }
}

/**
 * Screen-space hit-testing for crop handles & interior so handles remain effortlessly
 * grabbable at any zoom level (0.1x to 64x) and on touch devices.
 */
export function hitTestCropHandle(
  screenX: number,
  screenY: number,
  rect: CropRect,
  panX: number,
  panY: number,
  zoom: number,
  isTouch: boolean = false
): CropHandle {
  const left = panX + rect.x * zoom;
  const top = panY + rect.y * zoom;
  const right = panX + (rect.x + rect.w) * zoom;
  const bottom = panY + (rect.y + rect.h) * zoom;
  const midX = (left + right) / 2;
  const midY = (top + bottom) / 2;

  const cornerR = isTouch ? 20 : 12;
  const edgeR = isTouch ? 16 : 9;

  const corners: { handle: CropHandle; x: number; y: number }[] = [
    { handle: 'nw', x: left, y: top },
    { handle: 'ne', x: right, y: top },
    { handle: 'se', x: right, y: bottom },
    { handle: 'sw', x: left, y: bottom },
  ];

  let bestCorner: CropHandle | null = null;
  let bestCornerDist = cornerR;
  for (const c of corners) {
    const d = Math.hypot(screenX - c.x, screenY - c.y);
    if (d <= bestCornerDist) {
      bestCornerDist = d;
      bestCorner = c.handle;
    }
  }
  if (bestCorner) return bestCorner;

  // Edge hit tests (along the full edge segment, excluding corner zones already checked)
  const boxW = right - left;
  const boxH = bottom - top;
  const canTestEdges = boxW >= 18 || boxH >= 18;

  if (canTestEdges) {
    if (boxW >= 18 && screenX >= left && screenX <= right) {
      if (Math.abs(screenY - top) <= edgeR) return 'n';
      if (Math.abs(screenY - bottom) <= edgeR) return 's';
    }
    if (boxH >= 18 && screenY >= top && screenY <= bottom) {
      if (Math.abs(screenX - left) <= edgeR) return 'w';
      if (Math.abs(screenX - right) <= edgeR) return 'e';
    }

    // Also allow grabbing edge midpoints when box is moderately sized
    const edges: { handle: CropHandle; x: number; y: number }[] = [
      { handle: 'n', x: midX, y: top },
      { handle: 's', x: midX, y: bottom },
      { handle: 'w', x: left, y: midY },
      { handle: 'e', x: right, y: midY },
    ];
    for (const e of edges) {
      if (Math.hypot(screenX - e.x, screenY - e.y) <= edgeR) {
        return e.handle;
      }
    }
  }

  // Interior -> Move crop frame
  if (screenX >= left && screenX <= right && screenY >= top && screenY <= bottom) {
    return 'move';
  }

  // Outside -> Sweep new crop box
  return 'new';
}

export interface SnapTarget {
  pos: number;
  kind: CropSnapKind;
}

export interface SnapTargets {
  x: SnapTarget[];
  y: SnapTarget[];
}

export interface BuildCropSnapTargetsOptions {
  guides?: readonly CanvasGuide[];
  includeCenter?: boolean;
}

const SNAP_KIND_PRIORITY: Record<CropSnapKind, number> = {
  center: 0,
  canvas: 1,
  guide: 2,
  content: 3,
};

function pushUniqueSnapTarget(list: SnapTarget[], pos: number, kind: CropSnapKind): void {
  const rounded = Math.round(pos);
  const existingIdx = list.findIndex((t) => t.pos === rounded);
  if (existingIdx === -1) {
    list.push({ pos: rounded, kind });
    return;
  }
  if (SNAP_KIND_PRIORITY[kind] > SNAP_KIND_PRIORITY[list[existingIdx].kind]) {
    list[existingIdx] = { pos: rounded, kind };
  }
}

export function buildCropSnapTargets(
  canvasWidth: number,
  canvasHeight: number,
  contentBounds: CropRect | null,
  options?: BuildCropSnapTargetsOptions
): SnapTargets {
  const x: SnapTarget[] = [];
  const y: SnapTarget[] = [];

  pushUniqueSnapTarget(x, 0, 'canvas');
  pushUniqueSnapTarget(x, canvasWidth, 'canvas');
  pushUniqueSnapTarget(y, 0, 'canvas');
  pushUniqueSnapTarget(y, canvasHeight, 'canvas');

  if (options?.includeCenter) {
    pushUniqueSnapTarget(x, canvasWidth / 2, 'center');
    pushUniqueSnapTarget(y, canvasHeight / 2, 'center');
  }

  if (contentBounds) {
    pushUniqueSnapTarget(x, contentBounds.x, 'content');
    pushUniqueSnapTarget(x, contentBounds.x + contentBounds.w, 'content');
    pushUniqueSnapTarget(y, contentBounds.y, 'content');
    pushUniqueSnapTarget(y, contentBounds.y + contentBounds.h, 'content');
  }

  if (options?.guides) {
    for (const g of options.guides) {
      if (g.orientation === 'vertical') {
        pushUniqueSnapTarget(x, g.position, 'guide');
      } else {
        pushUniqueSnapTarget(y, g.position, 'guide');
      }
    }
  }

  return { x, y };
}

export function snapCropCoord(
  val: number,
  targets: SnapTarget[],
  thresholdPx: number
): { value: number; snapped: SnapTarget | null } {
  let best: SnapTarget | null = null;
  let bestDist = thresholdPx;
  for (const t of targets) {
    const d = Math.abs(val - t.pos);
    if (d < bestDist || (d === bestDist && best && SNAP_KIND_PRIORITY[t.kind] > SNAP_KIND_PRIORITY[best.kind])) {
      bestDist = d;
      best = t;
    } else if (d <= bestDist && !best) {
      bestDist = d;
      best = t;
    }
  }
  return best ? { value: best.pos, snapped: best } : { value: val, snapped: null };
}

function formatSignedDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return `−${Math.abs(delta)}`;
  return '0';
}

export function summarizeCropChange(
  rect: CropRect,
  canvasWidth: number,
  canvasHeight: number
): CropChangeSummary {
  const deltaW = rect.w - canvasWidth;
  const deltaH = rect.h - canvasHeight;
  const expandsCanvas =
    rect.x < 0 ||
    rect.y < 0 ||
    rect.x + rect.w > canvasWidth ||
    rect.y + rect.h > canvasHeight;
  const cropsCanvas =
    rect.x > 0 ||
    rect.y > 0 ||
    rect.x + rect.w < canvasWidth ||
    rect.y + rect.h < canvasHeight;

  if (!expandsCanvas && !cropsCanvas) {
    return {
      mode: 'unchanged',
      deltaW: 0,
      deltaH: 0,
      expandsCanvas: false,
      cropsCanvas: false,
      actionLabel: 'Done',
      deltaLabel: null,
    };
  }

  const deltaLabel =
    deltaW === 0 && deltaH === 0
      ? 'Shift'
      : `${formatSignedDelta(deltaW)}×${formatSignedDelta(deltaH)}`;

  if (expandsCanvas && cropsCanvas) {
    return {
      mode: 'mixed',
      deltaW,
      deltaH,
      expandsCanvas,
      cropsCanvas,
      actionLabel: 'Apply',
      deltaLabel,
    };
  }
  if (expandsCanvas) {
    return {
      mode: 'expand',
      deltaW,
      deltaH,
      expandsCanvas,
      cropsCanvas,
      actionLabel: 'Expand',
      deltaLabel,
    };
  }
  return {
    mode: 'crop',
    deltaW,
    deltaH,
    expandsCanvas,
    cropsCanvas,
    actionLabel: 'Crop',
    deltaLabel,
  };
}

export interface ResizeCropOptions {
  handle: CropHandle;
  dx: number;
  dy: number;
  aspectRatio: number | null; // Explicit locked ratio (from preset or Shift)
  symmetric: boolean; // Alt key: resize around center
  constrainAxis: boolean; // Shift while moving: lock X or Y axis
  snapTargets: SnapTargets | null;
  snapThreshold: number; // in sprite pixels
}

export function applyCropDrag(
  initial: CropRect,
  options: ResizeCropOptions
): { rect: CropRect; guides: CropSnapGuide[] } {
  const { handle, dx, dy, aspectRatio, symmetric, constrainAxis, snapTargets, snapThreshold } = options;
  const guides: CropSnapGuide[] = [];

  if (handle === 'move') {
    let mdx = dx;
    let mdy = dy;
    if (constrainAxis) {
      if (Math.abs(mdx) >= Math.abs(mdy)) mdy = 0;
      else mdx = 0;
    }
    let nx = initial.x + mdx;
    let ny = initial.y + mdy;

    if (snapTargets && snapThreshold > 0) {
      const leftSnap = snapCropCoord(nx, snapTargets.x, snapThreshold);
      const rightSnap = snapCropCoord(nx + initial.w, snapTargets.x, snapThreshold);
      if (leftSnap.snapped && (!rightSnap.snapped || Math.abs(nx - leftSnap.value) <= Math.abs(nx + initial.w - rightSnap.value))) {
        nx = leftSnap.value;
        guides.push({ axis: 'x', pos: leftSnap.snapped.pos, kind: leftSnap.snapped.kind });
      } else if (rightSnap.snapped) {
        nx = rightSnap.value - initial.w;
        guides.push({ axis: 'x', pos: rightSnap.snapped.pos, kind: rightSnap.snapped.kind });
      }

      const topSnap = snapCropCoord(ny, snapTargets.y, snapThreshold);
      const bottomSnap = snapCropCoord(ny + initial.h, snapTargets.y, snapThreshold);
      if (topSnap.snapped && (!bottomSnap.snapped || Math.abs(ny - topSnap.value) <= Math.abs(ny + initial.h - bottomSnap.value))) {
        ny = topSnap.value;
        guides.push({ axis: 'y', pos: topSnap.snapped.pos, kind: topSnap.snapped.kind });
      } else if (bottomSnap.snapped) {
        ny = bottomSnap.value - initial.h;
        guides.push({ axis: 'y', pos: bottomSnap.snapped.pos, kind: bottomSnap.snapped.kind });
      }
    }

    return {
      rect: clampCropRect({ x: nx, y: ny, w: initial.w, h: initial.h }),
      guides,
    };
  }

  let left = initial.x;
  let top = initial.y;
  let right = initial.x + initial.w;
  let bottom = initial.y + initial.h;

  const movesLeft = handle === 'nw' || handle === 'w' || handle === 'sw';
  const movesRight = handle === 'ne' || handle === 'e' || handle === 'se';
  const movesTop = handle === 'nw' || handle === 'n' || handle === 'ne';
  const movesBottom = handle === 'sw' || handle === 's' || handle === 'se';

  if (movesLeft) {
    left += dx;
    if (symmetric) right -= dx;
  } else if (movesRight) {
    right += dx;
    if (symmetric) left -= dx;
  }

  if (movesTop) {
    top += dy;
    if (symmetric) bottom -= dy;
  } else if (movesBottom) {
    bottom += dy;
    if (symmetric) top -= dy;
  }

  // Snap moving edges when not fighting aspect ratio lock
  if (snapTargets && snapThreshold > 0 && !symmetric) {
    if (movesLeft) {
      const s = snapCropCoord(left, snapTargets.x, snapThreshold);
      if (s.snapped) {
        left = s.value;
        guides.push({ axis: 'x', pos: s.snapped.pos, kind: s.snapped.kind });
      }
    }
    if (movesRight) {
      const s = snapCropCoord(right, snapTargets.x, snapThreshold);
      if (s.snapped) {
        right = s.value;
        guides.push({ axis: 'x', pos: s.snapped.pos, kind: s.snapped.kind });
      }
    }
    if (movesTop) {
      const s = snapCropCoord(top, snapTargets.y, snapThreshold);
      if (s.snapped) {
        top = s.value;
        guides.push({ axis: 'y', pos: s.snapped.pos, kind: s.snapped.kind });
      }
    }
    if (movesBottom) {
      const s = snapCropCoord(bottom, snapTargets.y, snapThreshold);
      if (s.snapped) {
        bottom = s.value;
        guides.push({ axis: 'y', pos: s.snapped.pos, kind: s.snapped.kind });
      }
    }
  }

  // Prevent inverted edges
  if (right - left < MIN_CANVAS_DIM) {
    if (movesLeft && !movesRight) left = right - MIN_CANVAS_DIM;
    else right = left + MIN_CANVAS_DIM;
  }
  if (bottom - top < MIN_CANVAS_DIM) {
    if (movesTop && !movesBottom) top = bottom - MIN_CANVAS_DIM;
    else bottom = top + MIN_CANVAS_DIM;
  }

  let w = right - left;
  let h = bottom - top;

  // Enforce locked aspect ratio
  if (aspectRatio !== null && aspectRatio > 0) {
    if ((movesLeft || movesRight) && !(movesTop || movesBottom)) {
      const targetH = Math.max(MIN_CANVAS_DIM, Math.round(w / aspectRatio));
      const cy = (top + bottom) / 2;
      top = Math.round(cy - targetH / 2);
      bottom = top + targetH;
      h = targetH;
    } else if ((movesTop || movesBottom) && !(movesLeft || movesRight)) {
      const targetW = Math.max(MIN_CANVAS_DIM, Math.round(h * aspectRatio));
      const cx = (left + right) / 2;
      left = Math.round(cx - targetW / 2);
      right = left + targetW;
      w = targetW;
    } else {
      // Corner drag: match dominant delta axis
      if (w / Math.max(1, h) > aspectRatio) {
        h = Math.max(MIN_CANVAS_DIM, Math.round(w / aspectRatio));
      } else {
        w = Math.max(MIN_CANVAS_DIM, Math.round(h * aspectRatio));
      }
      if (symmetric) {
        const cx = initial.x + initial.w / 2;
        const cy = initial.y + initial.h / 2;
        left = Math.round(cx - w / 2);
        top = Math.round(cy - h / 2);
      } else {
        if (movesLeft) left = right - w;
        if (movesTop) top = bottom - h;
      }
    }
  }

  return {
    rect: clampCropRect({ x: left, y: top, w, h }),
    guides,
  };
}

/**
 * Finds the tightest bounding box enclosing all non-transparent pixels across
 * visible layers (either across all frames or only the active frame).
 */
export function getProjectContentBounds(
  frames: Frame[],
  layers: Layer[],
  width: number,
  height: number,
  options?: { scope?: 'all-frames' | 'current-frame'; activeFrameIndex?: number; includeHidden?: boolean }
): CropRect | null {
  const scope = options?.scope ?? 'all-frames';
  const activeIdx = options?.activeFrameIndex ?? 0;
  const includeHidden = options?.includeHidden ?? false;

  const parentMap = getLayerParentMap(layers);
  const targetLayerIds: string[] = [];
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (l.type === 'group') continue;
    if (!includeHidden && !isLayerVisible(l, layers, parentMap)) continue;
    targetLayerIds.push(l.id);
  }
  if (targetLayerIds.length === 0) return null;

  const startFrame = scope === 'current-frame' ? activeIdx : 0;
  const endFrame = scope === 'current-frame' ? Math.min(frames.length - 1, activeIdx) : frames.length - 1;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let fi = startFrame; fi <= endFrame; fi++) {
    const frame = frames[fi];
    if (!frame) continue;
    for (let li = 0; li < targetLayerIds.length; li++) {
      const raw = frame.layerData[targetLayerIds[li]];
      if (!raw) continue;
      const pixels = resolveHydratedPixelGrid(raw);
      if (!pixels || pixels.length === 0) continue;

      for (let y = 0; y < height; y++) {
        const rowOff = y * width;
        // Fast-path: if row is already inside [minY..maxY] and minX===0 && maxX===width-1, skip
        if (y >= minY && y <= maxY && minX === 0 && maxX === width - 1) continue;

        let rowHasPixel = false;
        let rowMinX = width;
        let rowMaxX = -1;

        for (let x = 0; x < width; x++) {
          if (pixels[rowOff + x] !== EMPTY_PIXEL) {
            if (!rowHasPixel) {
              rowMinX = x;
              rowHasPixel = true;
            }
            rowMaxX = x;
          }
        }

        if (rowHasPixel) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (rowMinX < minX) minX = rowMinX;
          if (rowMaxX > maxX) maxX = rowMaxX;
        }
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;

  return {
    x: minX,
    y: minY,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
  };
}
