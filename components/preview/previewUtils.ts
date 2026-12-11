import { FrameTag } from '../../types';
import { MIN_ZOOM, MAX_ZOOM } from '../../constants';
import { buildPlaybackSequence, findActiveTagForFrame } from '../../utils/timelineUtils';
import type { CanvasViewportSnapshot } from '../../hooks/useViewportStore';

export type TagDirection = NonNullable<FrameTag['direction']>;

export type PreviewBackdrop =
  | 'checker-dark'
  | 'checker-light'
  | 'dark'
  | 'gray'
  | 'light'
  | 'custom';

export type PreviewScaleMode =
  | 'auto-int'
  | 'fit'
  | '1x'
  | '2x'
  | '3x'
  | '4x'
  | '6x'
  | '8x';

export type PreviewDirectionOverride = 'tag' | TagDirection;

export type PreviewTagFilter = 'follow' | 'all' | string;

export const PREVIEW_SPEED_OPTIONS = [0.25, 0.5, 1, 1.5, 2] as const;
export type PreviewSpeedMultiplier = (typeof PREVIEW_SPEED_OPTIONS)[number];

export const MAIN_ZOOM_PRESETS = [0.5, 1, 2, 4, 8, 16, 32] as const;

export const SCALE_MODE_OPTIONS: ReadonlyArray<{ value: PreviewScaleMode; label: string }> = [
  { value: 'auto-int', label: 'Auto (Integer)' },
  { value: 'fit', label: 'Fit to Pane' },
  { value: '1x', label: '1× (100%)' },
  { value: '2x', label: '2× (200%)' },
  { value: '3x', label: '3× (300%)' },
  { value: '4x', label: '4× (400%)' },
  { value: '6x', label: '6× (600%)' },
  { value: '8x', label: '8× (800%)' },
];

export const BACKDROP_OPTIONS: ReadonlyArray<{ value: PreviewBackdrop; label: string }> = [
  { value: 'checker-dark', label: 'Checker (Dark)' },
  { value: 'checker-light', label: 'Checker (Light)' },
  { value: 'dark', label: 'Matte Dark' },
  { value: 'gray', label: 'Mid Gray' },
  { value: 'light', label: 'Matte White' },
  { value: 'custom', label: 'Custom Color' },
];

export const DIRECTION_OPTIONS: ReadonlyArray<{ value: PreviewDirectionOverride; label: string }> = [
  { value: 'tag', label: 'Tag Default' },
  { value: 'forward', label: 'Forward' },
  { value: 'reverse', label: 'Reverse' },
  { value: 'ping-pong', label: 'Ping-Pong' },
  { value: 'ping-pong-reverse', label: 'Ping-Pong Reverse' },
];

export interface ResolvedPreviewSequence {
  sequence: number[];
  activeTag: FrameTag | null;
  effectiveDirection: TagDirection;
  rangeLabel: string;
}

export function resolvePreviewSequence(
  frameCount: number,
  tags: FrameTag[] | undefined,
  activeFrameIndex: number,
  tagFilter: PreviewTagFilter,
  directionOverride: PreviewDirectionOverride
): ResolvedPreviewSequence {
  const safeCount = Math.max(0, frameCount);
  if (safeCount === 0) {
    return {
      sequence: [],
      activeTag: null,
      effectiveDirection: 'forward',
      rangeLabel: '0 frames',
    };
  }

  let selectedTag: FrameTag | null = null;
  if (tagFilter === 'follow') {
    selectedTag = findActiveTagForFrame(tags, activeFrameIndex);
  } else if (tagFilter !== 'all') {
    selectedTag = tags?.find((t) => t.id === tagFilter) ?? null;
  }

  const effectiveDirection: TagDirection =
    directionOverride === 'tag'
      ? selectedTag?.direction ?? 'forward'
      : directionOverride;

  if (selectedTag) {
    const overriddenTag: FrameTag = {
      ...selectedTag,
      direction: effectiveDirection,
    };
    const sequence = buildPlaybackSequence(safeCount, overriddenTag);
    return {
      sequence,
      activeTag: selectedTag,
      effectiveDirection,
      rangeLabel: `${selectedTag.name} · ${effectiveDirection}`,
    };
  }

  const fullTag: FrameTag = {
    id: '__all__',
    name: 'All Frames',
    from: 0,
    to: safeCount - 1,
    color: '#60a5fa',
    direction: effectiveDirection,
  };
  const sequence = buildPlaybackSequence(safeCount, fullTag);
  return {
    sequence,
    activeTag: null,
    effectiveDirection,
    rangeLabel: `${safeCount} frames · ${effectiveDirection}`,
  };
}

export interface ComputedPreviewScale {
  scale: number;
  isInteger: boolean;
  drawWidth: number;
  drawHeight: number;
  exceedsContainer: boolean;
}

const FIXED_SCALE_MAP: Partial<Record<PreviewScaleMode, number>> = {
  '1x': 1,
  '2x': 2,
  '3x': 3,
  '4x': 4,
  '6x': 6,
  '8x': 8,
};

export function computePreviewScale(
  spriteWidth: number,
  spriteHeight: number,
  containerWidth: number,
  containerHeight: number,
  scaleMode: PreviewScaleMode,
  tiled: boolean = false
): ComputedPreviewScale {
  const sw = Math.max(1, spriteWidth);
  const sh = Math.max(1, spriteHeight);
  const cw = Math.max(16, containerWidth);
  const ch = Math.max(16, containerHeight);
  const tileFactor = tiled ? 3 : 1;
  const effW = sw * tileFactor;
  const effH = sh * tileFactor;

  const fixed = FIXED_SCALE_MAP[scaleMode];
  if (fixed !== undefined) {
    const drawWidth = Math.round(effW * fixed);
    const drawHeight = Math.round(effH * fixed);
    return {
      scale: fixed,
      isInteger: true,
      drawWidth,
      drawHeight,
      exceedsContainer: drawWidth > cw || drawHeight > ch,
    };
  }

  const fitScale = Math.min(cw / effW, ch / effH);

  if (scaleMode === 'auto-int') {
    if (fitScale >= 1) {
      const intScale = Math.max(1, Math.floor(fitScale));
      return {
        scale: intScale,
        isInteger: true,
        drawWidth: effW * intScale,
        drawHeight: effH * intScale,
        exceedsContainer: false,
      };
    }
    const clampedFit = Math.max(0.05, fitScale);
    return {
      scale: clampedFit,
      isInteger: false,
      drawWidth: Math.max(1, Math.round(effW * clampedFit)),
      drawHeight: Math.max(1, Math.round(effH * clampedFit)),
      exceedsContainer: false,
    };
  }

  const clampedFit = Math.max(0.05, fitScale);
  return {
    scale: clampedFit,
    isInteger: Number.isInteger(clampedFit),
    drawWidth: Math.max(1, Math.round(effW * clampedFit)),
    drawHeight: Math.max(1, Math.round(effH * clampedFit)),
    exceedsContainer: false,
  };
}

export interface NavigatorViewportBox {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  centerX: number;
  centerY: number;
  isClipped: boolean;
}

export function computeNavigatorViewportBox(
  viewport: CanvasViewportSnapshot | null,
  spriteWidth: number,
  spriteHeight: number,
  flipX: boolean = false
): NavigatorViewportBox | null {
  if (
    !viewport ||
    viewport.zoom <= 0 ||
    viewport.containerWidth <= 0 ||
    viewport.containerHeight <= 0
  ) {
    return null;
  }

  const sw = Math.max(1, spriteWidth);
  const sh = Math.max(1, spriteHeight);

  const rawLeft = -viewport.pan.x / viewport.zoom;
  const rawTop = -viewport.pan.y / viewport.zoom;
  const rawRight = (viewport.containerWidth - viewport.pan.x) / viewport.zoom;
  const rawBottom = (viewport.containerHeight - viewport.pan.y) / viewport.zoom;

  const isClipped = rawLeft > 0.5 || rawTop > 0.5 || rawRight < sw - 0.5 || rawBottom < sh - 0.5;

  const clampedLeft = Math.max(0, Math.min(sw, rawLeft));
  const clampedTop = Math.max(0, Math.min(sh, rawTop));
  const clampedRight = Math.max(clampedLeft, Math.min(sw, rawRight));
  const clampedBottom = Math.max(clampedTop, Math.min(sh, rawBottom));

  const normLeft = clampedLeft / sw;
  const normRight = clampedRight / sw;
  const displayLeft = flipX ? 1 - normRight : normLeft;
  const displayWidth = Math.max(0, normRight - normLeft);

  const centerSpriteX = (rawLeft + rawRight) / 2;
  const centerSpriteY = (rawTop + rawBottom) / 2;

  return {
    leftPct: displayLeft * 100,
    topPct: (clampedTop / sh) * 100,
    widthPct: displayWidth * 100,
    heightPct: ((clampedBottom - clampedTop) / sh) * 100,
    centerX: Math.max(0, Math.min(1, centerSpriteX / sw)),
    centerY: Math.max(0, Math.min(1, centerSpriteY / sh)),
    isClipped,
  };
}

export function normalizedPointToSpriteCoords(
  normX: number,
  normY: number,
  spriteWidth: number,
  spriteHeight: number,
  flipX: boolean = false
): { x: number; y: number } {
  const clampedX = Math.max(0, Math.min(1, normX));
  const clampedY = Math.max(0, Math.min(1, normY));
  const effectiveX = flipX ? 1 - clampedX : clampedX;
  return {
    x: effectiveX * Math.max(1, spriteWidth),
    y: clampedY * Math.max(1, spriteHeight),
  };
}

export function mainZoomToSlider(zoom: number, min = MIN_ZOOM, max = MAX_ZOOM): number {
  const clamped = Math.max(min, Math.min(max, zoom));
  const logMin = Math.log(min);
  const logMax = Math.log(max);
  if (logMax <= logMin) return 0;
  return Math.round(((Math.log(clamped) - logMin) / (logMax - logMin)) * 100);
}

export function sliderToMainZoom(sliderVal: number, min = MIN_ZOOM, max = MAX_ZOOM): number {
  const t = Math.max(0, Math.min(100, sliderVal)) / 100;
  const raw = Math.exp(Math.log(min) + t * (Math.log(max) - Math.log(min)));
  if (raw >= 2) return Math.round(raw);
  return Math.round(raw * 4) / 4;
}

export function stepScaleMode(current: PreviewScaleMode, delta: 1 | -1): PreviewScaleMode {
  const ordered: PreviewScaleMode[] = ['1x', '2x', '3x', '4x', '6x', '8x'];
  const idx = ordered.indexOf(current);
  if (idx === -1) {
    return delta > 0 ? '2x' : '1x';
  }
  const nextIdx = Math.max(0, Math.min(ordered.length - 1, idx + delta));
  return ordered[nextIdx];
}

export function formatScaleLabel(scaleMode: PreviewScaleMode, computedScale: number): string {
  if (scaleMode === 'auto-int') {
    return computedScale >= 1 ? `Auto ${Math.round(computedScale)}×` : `Auto ${Math.round(computedScale * 100)}%`;
  }
  if (scaleMode === 'fit') {
    return `Fit ${Math.round(computedScale * 100)}%`;
  }
  return scaleMode.toUpperCase();
}
