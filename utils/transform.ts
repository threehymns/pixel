import { Position, SelectionMode } from '../types';
import type { SelectionBounds } from './selectionMask';

export type TransformScaleHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export type TransformRotateHandle =
  | 'rotate'
  | 'rotate-nw'
  | 'rotate-ne'
  | 'rotate-se'
  | 'rotate-sw';

export type TransformHandle =
  | TransformScaleHandle
  | TransformRotateHandle
  | 'pivot'
  | 'move'
  | null;

export interface ScaleTransformResult extends SelectionBounds {
  flipX: boolean;
  flipY: boolean;
}

export interface ConstrainedDelta {
  dx: number;
  dy: number;
  axis: 'h' | 'v' | 'diag-pos' | 'diag-neg' | null;
}

export interface MarqueeRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Fixed screen-pixel stem above top-center for the lollipop rotation handle */
export const ROTATE_STEM_SCREEN_PX = 24;

/** Inline crisp rotate cursor (Photoshop/Aseprite style curved double arrow) */
const ROTATE_CURSOR_SVG = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">` +
    `<path d="M7.5 8.5A6.5 6.5 0 0 1 16.5 8.5" fill="none" stroke="#000" stroke-width="3.2" stroke-linecap="round"/>` +
    `<path d="M5.5 6.5L7.5 10.5L10.5 7.5Z" fill="#000"/>` +
    `<path d="M18.5 6.5L16.5 10.5L13.5 7.5Z" fill="#000"/>` +
    `<path d="M7.5 8.5A6.5 6.5 0 0 1 16.5 8.5" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>` +
    `<path d="M6.2 7.1L7.5 9.8L9.8 7.7Z" fill="#fff"/>` +
    `<path d="M17.8 7.1L16.5 9.8L14.2 7.7Z" fill="#fff"/>` +
    `</svg>`
);
export const ROTATE_CURSOR = `url("data:image/svg+xml,${ROTATE_CURSOR_SVG}") 12 12, grab`;

export function isScaleHandle(handle: TransformHandle): handle is TransformScaleHandle {
  return (
    handle === 'nw' ||
    handle === 'n' ||
    handle === 'ne' ||
    handle === 'e' ||
    handle === 'se' ||
    handle === 's' ||
    handle === 'sw' ||
    handle === 'w'
  );
}

export function isRotateHandle(handle: TransformHandle): handle is TransformRotateHandle {
  return (
    handle === 'rotate' ||
    handle === 'rotate-nw' ||
    handle === 'rotate-ne' ||
    handle === 'rotate-se' ||
    handle === 'rotate-sw'
  );
}

/**
 * Screen-space hit-testing for transform handles, rotation zones, pivot, and interior.
 * Keeps handles uniformly grabbable from 0.1x (4K photo) to 64x (8x8 sprite) and on touch.
 */
export function hitTestTransformHandle(
  screenX: number,
  screenY: number,
  box: SelectionBounds,
  pivot: Position | null,
  panX: number,
  panY: number,
  zoom: number,
  isTouch: boolean = false
): TransformHandle {
  const left = panX + box.x * zoom;
  const top = panY + box.y * zoom;
  const right = panX + (box.x + box.w) * zoom;
  const bottom = panY + (box.y + box.h) * zoom;
  const midX = (left + right) / 2;
  const midY = (top + bottom) / 2;
  const boxW = right - left;
  const boxH = bottom - top;

  const cornerR = isTouch ? 18 : 10;
  const edgeR = isTouch ? 15 : 8;
  const rotateHandleR = isTouch ? 18 : 11;
  const pivotR = isTouch ? 15 : 8;

  // 1. Rotation lollipop handle above top-center
  const rotX = midX;
  const rotY = top - ROTATE_STEM_SCREEN_PX;
  if (Math.hypot(screenX - rotX, screenY - rotY) <= rotateHandleR) {
    return 'rotate';
  }

  // 2. Corner scale handles (pick nearest)
  const corners: { handle: TransformScaleHandle; x: number; y: number }[] = [
    { handle: 'nw', x: left, y: top },
    { handle: 'ne', x: right, y: top },
    { handle: 'se', x: right, y: bottom },
    { handle: 'sw', x: left, y: bottom },
  ];
  let bestCorner: TransformScaleHandle | null = null;
  let bestCornerDist = cornerR;
  for (const c of corners) {
    const d = Math.hypot(screenX - c.x, screenY - c.y);
    if (d <= bestCornerDist) {
      bestCornerDist = d;
      bestCorner = c.handle;
    }
  }
  if (bestCorner) return bestCorner;

  // 3. Edge midpoint scale handles (only when box is large enough on screen to not collide with corners)
  if (boxW >= 22) {
    if (Math.hypot(screenX - midX, screenY - top) <= edgeR) return 'n';
    if (Math.hypot(screenX - midX, screenY - bottom) <= edgeR) return 's';
  }
  if (boxH >= 22) {
    if (Math.hypot(screenX - left, screenY - midY) <= edgeR) return 'w';
    if (Math.hypot(screenX - right, screenY - midY) <= edgeR) return 'e';
  }

  // 4. Pivot reticle (test only when box is large enough or pivot was moved off-center)
  if (pivot) {
    const px = panX + pivot.x * zoom;
    const py = panY + pivot.y * zoom;
    const isOffCenter =
      Math.abs(pivot.x - (box.x + box.w / 2)) > 0.25 ||
      Math.abs(pivot.y - (box.y + box.h / 2)) > 0.25;
    if ((boxW >= 32 && boxH >= 32) || isOffCenter) {
      if (Math.hypot(screenX - px, screenY - py) <= pivotR) {
        return 'pivot';
      }
    }
  }

  // 5. Interior -> Move
  const insideBox = screenX >= left && screenX <= right && screenY >= top && screenY <= bottom;
  if (insideBox) {
    return 'move';
  }

  // 6. Outside-corner rotation zones (standard in Photoshop, Affinity, Aseprite)
  const outerRotMax = cornerR + (isTouch ? 24 : 18);
  const outerCorners: { handle: TransformRotateHandle; x: number; y: number }[] = [
    { handle: 'rotate-nw', x: left, y: top },
    { handle: 'rotate-ne', x: right, y: top },
    { handle: 'rotate-se', x: right, y: bottom },
    { handle: 'rotate-sw', x: left, y: bottom },
  ];
  let bestOuterRot: TransformRotateHandle | null = null;
  let bestOuterDist = outerRotMax;
  for (const c of outerCorners) {
    const d = Math.hypot(screenX - c.x, screenY - c.y);
    if (d > cornerR && d <= bestOuterDist) {
      bestOuterDist = d;
      bestOuterRot = c.handle;
    }
  }
  if (bestOuterRot) return bestOuterRot;

  return null;
}

export function getTransformHandleCursor(
  handle: TransformHandle,
  options?: { altDuplicate?: boolean; hasTarget?: boolean }
): string {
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
    case 'rotate':
    case 'rotate-nw':
    case 'rotate-ne':
    case 'rotate-se':
    case 'rotate-sw':
      return ROTATE_CURSOR;
    case 'pivot':
      return 'crosshair';
    case 'move':
      return options?.altDuplicate ? 'copy' : 'move';
    default:
      if (options?.hasTarget) {
        return options?.altDuplicate ? 'copy' : 'move';
      }
      return 'default';
  }
}

/**
 * Computes exact integer-snapped bounding box for a scale handle drag.
 * - Opposite edge/corner stays strictly anchored (zero drift with Shift aspect lock).
 * - Alt scales symmetrically from the center.
 * - Dragging past the opposite edge cleanly flips (flipX / flipY) instead of shifting the box.
 */
export function applyScaleDrag(
  initialBox: SelectionBounds,
  handle: TransformScaleHandle,
  dx: number,
  dy: number,
  options: { lockAspect: boolean; symmetric: boolean }
): ScaleTransformResult {
  const { lockAspect, symmetric } = options;
  const initW = Math.max(1, initialBox.w);
  const initH = Math.max(1, initialBox.h);
  const left = initialBox.x;
  const right = initialBox.x + initW;
  const top = initialBox.y;
  const bottom = initialBox.y + initH;
  const cx = initialBox.x + initW / 2;
  const cy = initialBox.y + initH / 2;

  const hasW = handle.includes('w');
  const hasE = handle.includes('e');
  const hasN = handle.includes('n');
  const hasS = handle.includes('s');
  const hasX = hasW || hasE;
  const hasY = hasN || hasS;

  let signedW = initW;
  let signedH = initH;

  if (symmetric) {
    if (hasW) signedW = initW - 2 * dx;
    else if (hasE) signedW = initW + 2 * dx;
    if (hasN) signedH = initH - 2 * dy;
    else if (hasS) signedH = initH + 2 * dy;
  } else {
    if (hasW) signedW = right - (left + dx);
    else if (hasE) signedW = right + dx - left;
    if (hasN) signedH = bottom - (top + dy);
    else if (hasS) signedH = bottom + dy - top;
  }

  const flipX = hasX && signedW < 0;
  const flipY = hasY && signedH < 0;
  let rawW = hasX ? Math.max(1, Math.abs(signedW)) : initW;
  let rawH = hasY ? Math.max(1, Math.abs(signedH)) : initH;

  if (lockAspect) {
    const ratio = initW / initH;
    if (hasX && hasY) {
      const sx = rawW / initW;
      const sy = rawH / initH;
      if (Math.abs(sx - 1) >= Math.abs(sy - 1)) {
        rawH = Math.max(1, rawW / ratio);
      } else {
        rawW = Math.max(1, rawH * ratio);
      }
    } else if (hasX) {
      rawH = Math.max(1, rawW / ratio);
    } else if (hasY) {
      rawW = Math.max(1, rawH * ratio);
    }
  }

  const w = Math.max(1, Math.round(rawW));
  const h = Math.max(1, Math.round(rawH));

  let x: number;
  if (symmetric || !hasX) {
    x = Math.round(cx - w / 2);
  } else if (hasW) {
    x = flipX ? right : right - w;
  } else {
    x = flipX ? left - w : left;
  }

  let y: number;
  if (symmetric || !hasY) {
    y = Math.round(cy - h / 2);
  } else if (hasN) {
    y = flipY ? bottom : bottom - h;
  } else {
    y = flipY ? top - h : top;
  }

  return { x, y, w, h, flipX, flipY };
}

/**
 * Constrains a move offset to horizontal, vertical, or 45° diagonal axes when Shift is held.
 */
export function constrainMoveDelta(
  dx: number,
  dy: number,
  constrain: boolean
): ConstrainedDelta {
  const rx = Math.round(dx);
  const ry = Math.round(dy);
  if (!constrain || (rx === 0 && ry === 0)) {
    return { dx: rx, dy: ry, axis: null };
  }

  const angle = Math.atan2(ry, rx);
  const octant = Math.round(angle / (Math.PI / 4));
  const normalizedOctant = ((octant % 8) + 8) % 8;

  if (normalizedOctant === 0 || normalizedOctant === 4) {
    return { dx: rx, dy: 0, axis: 'h' };
  }
  if (normalizedOctant === 2 || normalizedOctant === 6) {
    return { dx: 0, dy: ry, axis: 'v' };
  }

  const mag = Math.round((Math.abs(rx) + Math.abs(ry)) / 2);
  const sx = rx >= 0 ? 1 : -1;
  const sy = ry >= 0 ? 1 : -1;
  return {
    dx: sx * mag,
    dy: sy * mag,
    axis: sx === sy ? 'diag-pos' : 'diag-neg',
  };
}

/**
 * Computes relative rotation angle in radians from continuous float canvas coordinates,
 * avoiding initial jump-on-grab and supporting 15° Shift snapping.
 */
export function computeRotationAngle(
  floatX: number,
  floatY: number,
  pivot: Position,
  startPointerAngle: number,
  snap15: boolean
): { angleRad: number; angleDeg: number } {
  const currentAngle = Math.atan2(floatY - pivot.y, floatX - pivot.x);
  let delta = currentAngle - startPointerAngle;
  // Normalize to (-PI, PI]
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta <= -Math.PI) delta += Math.PI * 2;

  if (snap15) {
    const step = Math.PI / 12; // 15 degrees
    delta = Math.round(delta / step) * step;
  }

  let deg = (delta * 180) / Math.PI;
  if (Math.abs(deg) < 0.05) deg = 0;
  return { angleRad: delta, angleDeg: Math.round(deg * 10) / 10 };
}

/**
 * Resolves the effective selection boolean mode from modifier keys on pointer-down,
 * matching Photoshop, Affinity, and Aseprite conventions:
 * - Shift + Alt -> Intersect
 * - Shift       -> Add (Union)
 * - Alt         -> Subtract
 * - None        -> Toolbar baseMode
 */
export function resolveSelectionBooleanMode(
  baseMode: SelectionMode,
  shiftKey: boolean,
  altKey: boolean
): SelectionMode {
  if (shiftKey && altKey) return 'intersect';
  if (shiftKey) return 'add';
  if (altKey) return 'subtract';
  return baseMode;
}

/**
 * Computes exact marquee selection bounds with Shift (1:1 square/circle),
 * Alt (draw from center), Space-drag translation, and canvas clamping.
 * Used identically for live preview and final selection rasterization.
 */
export function computeMarqueeRect(
  start: Position,
  current: Position,
  options: {
    square: boolean;
    fromCenter: boolean;
    width: number;
    height: number;
    offsetX?: number;
    offsetY?: number;
  }
): MarqueeRect | null {
  const ox = options.offsetX ?? 0;
  const oy = options.offsetY ?? 0;
  const sx = start.x + ox;
  const sy = start.y + oy;
  let ex = current.x + ox;
  let ey = current.y + oy;

  let dx = ex - sx;
  let dy = ey - sy;

  if (options.square) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx >= 0 ? 1 : -1) * side;
    dy = (dy >= 0 ? 1 : -1) * side;
    ex = sx + dx;
    ey = sy + dy;
  }

  let rawX0: number;
  let rawY0: number;
  let rawX1: number;
  let rawY1: number;

  if (options.fromCenter) {
    const rx = Math.abs(dx);
    const ry = Math.abs(dy);
    rawX0 = sx - rx;
    rawX1 = sx + rx;
    rawY0 = sy - ry;
    rawY1 = sy + ry;
  } else {
    rawX0 = Math.min(sx, ex);
    rawX1 = Math.max(sx, ex);
    rawY0 = Math.min(sy, ey);
    rawY1 = Math.max(sy, ey);
  }

  const x0 = Math.max(0, Math.min(options.width - 1, Math.round(rawX0)));
  const x1 = Math.max(0, Math.min(options.width - 1, Math.round(rawX1)));
  const y0 = Math.max(0, Math.min(options.height - 1, Math.round(rawY0)));
  const y1 = Math.max(0, Math.min(options.height - 1, Math.round(rawY1)));

  // Completely off-canvas marquee produces empty selection
  if (rawX1 < 0 || rawX0 >= options.width || rawY1 < 0 || rawY0 >= options.height) {
    return null;
  }

  return {
    x0,
    y0,
    x1,
    y1,
    x: x0,
    y: y0,
    w: x1 - x0 + 1,
    h: y1 - y0 + 1,
  };
}

/**
 * Snaps a polygonal lasso vertex to 45° increments relative to the previous anchor point.
 */
export function snapPolyPoint45(anchor: Position, target: Position): Position {
  const dx = target.x - anchor.x;
  const dy = target.y - anchor.y;
  if (dx === 0 && dy === 0) return target;
  const dist = Math.hypot(dx, dy);
  const snappedAngle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: Math.round(anchor.x + Math.cos(snappedAngle) * dist),
    y: Math.round(anchor.y + Math.sin(snappedAngle) * dist),
  };
}
