import { MAX_ZOOM, MIN_ZOOM } from '../../constants';
import type { BackdropStyle, CanvasGuide, CheckerSize, ColorMode, Position } from '../../types';
import type { PixelSample } from '../../hooks/useCursorStore';

export const RULER_THICKNESS = 20;
export const DEFAULT_GUIDE_COLOR = '#22d3ee';

export const ZOOM_STOPS: readonly number[] = [
  0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64,
];

export const INTEGER_ZOOM_STOPS: readonly number[] = [
  0.25, 0.5, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64,
];

export const ZOOM_QUICK_PRESETS: readonly number[] = [1, 2, 4, 8, 16, 32];

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function snapZoomValue(zoom: number, integerSnap: boolean): number {
  const clamped = clampZoom(zoom);
  if (!integerSnap) return Number(clamped.toFixed(2));
  if (clamped >= 1) {
    return Math.min(MAX_ZOOM, Math.max(1, Math.round(clamped)));
  }
  const subStops = [0.25, 0.5, 0.75];
  let best = subStops[0];
  let bestDist = Math.abs(clamped - best);
  for (const stop of subStops) {
    const dist = Math.abs(clamped - stop);
    if (dist < bestDist) {
      best = stop;
      bestDist = dist;
    }
  }
  return best;
}

export function getNextZoomStop(
  currentZoom: number,
  direction: 'in' | 'out',
  integerSnap = false
): number {
  const stops = integerSnap ? INTEGER_ZOOM_STOPS : ZOOM_STOPS;
  const eps = 0.015;
  if (direction === 'in') {
    for (const stop of stops) {
      if (stop > currentZoom * (1 + eps)) {
        return clampZoom(stop);
      }
    }
    return MAX_ZOOM;
  }
  for (let i = stops.length - 1; i >= 0; i--) {
    if (stops[i] < currentZoom * (1 - eps)) {
      return clampZoom(stops[i]);
    }
  }
  return MIN_ZOOM;
}

export function computeFitRectViewport(
  rect: { x: number; y: number; w: number; h: number },
  containerWidth: number,
  containerHeight: number,
  options?: { padding?: number; insetTop?: number; insetLeft?: number; integerSnap?: boolean }
): { pan: Position; zoom: number } {
  const insetLeft = options?.insetLeft ?? 0;
  const insetTop = options?.insetTop ?? 0;
  const padding = options?.padding ?? 48;
  const usableW = Math.max(64, containerWidth - insetLeft);
  const usableH = Math.max(64, containerHeight - insetTop);
  const availW = Math.max(48, usableW - padding);
  const availH = Math.max(48, usableH - padding);

  const rawZoom = Math.min(availW / Math.max(1, rect.w), availH / Math.max(1, rect.h));
  let fittedZoom = clampZoom(Math.floor(rawZoom * 10) / 10);
  if (options?.integerSnap && fittedZoom >= 1) {
    fittedZoom = Math.max(1, Math.min(MAX_ZOOM, Math.floor(rawZoom)));
  }

  const centerX = insetLeft + usableW / 2;
  const centerY = insetTop + usableH / 2;
  const rectCenterX = rect.x + rect.w / 2;
  const rectCenterY = rect.y + rect.h / 2;

  return {
    zoom: fittedZoom,
    pan: {
      x: centerX - rectCenterX * fittedZoom,
      y: centerY - rectCenterY * fittedZoom,
    },
  };
}

export interface RulerTickSpec {
  majorStep: number;
  minorStep: number;
  subdivisions: number;
}

const RULER_STEPS = [
  1, 2, 4, 5, 8, 10, 16, 20, 25, 32, 50, 64, 100, 128, 200, 256, 500, 512, 1000, 1024, 2000, 4000,
];

export function computeRulerStep(zoom: number, minMajorSpacingPx = 56): RulerTickSpec {
  const safeZoom = Math.max(0.05, zoom);
  let majorStep = RULER_STEPS[RULER_STEPS.length - 1];
  for (const step of RULER_STEPS) {
    if (step * safeZoom >= minMajorSpacingPx) {
      majorStep = step;
      break;
    }
  }

  let subdivisions = 4;
  if (majorStep === 1) subdivisions = 1;
  else if (majorStep === 2) subdivisions = 2;
  else if (majorStep === 5 || majorStep === 10 || majorStep === 20 || majorStep === 50 || majorStep === 100 || majorStep === 200 || majorStep === 500 || majorStep === 1000 || majorStep === 2000 || majorStep === 4000) {
    subdivisions = 5;
  } else if (majorStep === 25) {
    subdivisions = 5;
  }

  return {
    majorStep,
    minorStep: majorStep / subdivisions,
    subdivisions,
  };
}

export function snapGuidePosition(
  rawPosition: number,
  orientation: 'horizontal' | 'vertical',
  spriteWidth: number,
  spriteHeight: number,
  options?: {
    shiftHeld?: boolean;
    grid?: { x: number; y: number; width: number; height: number };
    zoom?: number;
  }
): { position: number; snappedTo: string | null } {
  const rounded = Math.round(rawPosition);
  const extent = orientation === 'vertical' ? spriteWidth : spriteHeight;
  const shiftHeld = Boolean(options?.shiftHeld);
  if (!shiftHeld) {
    return { position: rounded, snappedTo: null };
  }

  const threshold = Math.max(1, Math.round(8 / Math.max(0.25, options?.zoom ?? 4)));
  const candidates: Array<{ pos: number; label: string }> = [
    { pos: 0, label: '0' },
    { pos: Math.round(extent / 4), label: '25%' },
    { pos: Math.round(extent / 2), label: 'Center' },
    { pos: Math.round((extent * 3) / 4), label: '75%' },
    { pos: extent, label: `${extent}` },
  ];

  const grid = options?.grid;
  if (grid) {
    const step = orientation === 'vertical' ? grid.width : grid.height;
    const offset = orientation === 'vertical' ? grid.x : grid.y;
    if (step >= 2) {
      const nearestGrid = Math.round((rawPosition - offset) / step) * step + offset;
      candidates.push({ pos: nearestGrid, label: `Grid ${nearestGrid}` });
    }
  }

  let best: { pos: number; label: string } | null = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    const d = Math.abs(rawPosition - c.pos);
    if (d <= threshold && d < bestDist) {
      best = c;
      bestDist = d;
    }
  }

  if (best) {
    return { position: best.pos, snappedTo: best.label };
  }
  return { position: rounded, snappedTo: null };
}

export function hitTestGuide(
  screenX: number,
  screenY: number,
  guides: readonly CanvasGuide[],
  pan: Position,
  zoom: number,
  hitSlopPx = 6
): CanvasGuide | null {
  let closest: CanvasGuide | null = null;
  let minDist = hitSlopPx + 0.001;

  for (const guide of guides) {
    const dist =
      guide.orientation === 'vertical'
        ? Math.abs(screenX - (pan.x + guide.position * zoom))
        : Math.abs(screenY - (pan.y + guide.position * zoom));
    if (dist < minDist) {
      minDist = dist;
      closest = guide;
    }
  }

  return closest;
}

export interface GuideLayoutConfig {
  columns: number;
  rows: number;
  columnGutter: number;
  rowGutter: number;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
  color?: string;
}

export interface GuideLayoutPreset {
  id: string;
  label: string;
  description: string;
  build: (width: number, height: number) => GuideLayoutConfig;
}

export const GUIDE_LAYOUT_PRESETS: readonly GuideLayoutPreset[] = [
  {
    id: 'center-cross',
    label: 'Center Cross',
    description: 'Exact 50% vertical and horizontal midpoint',
    build: () => ({
      columns: 2,
      rows: 2,
      columnGutter: 0,
      rowGutter: 0,
      marginTop: 0,
      marginRight: 0,
      marginBottom: 0,
      marginLeft: 0,
    }),
  },
  {
    id: 'rule-of-thirds',
    label: 'Rule of Thirds',
    description: '3×3 composition grid',
    build: () => ({
      columns: 3,
      rows: 3,
      columnGutter: 0,
      rowGutter: 0,
      marginTop: 0,
      marginRight: 0,
      marginBottom: 0,
      marginLeft: 0,
    }),
  },
  {
    id: 'quad-tiles',
    label: '4×4 Tile Grid',
    description: 'Even 4×4 sprite sheet subdivisions',
    build: () => ({
      columns: 4,
      rows: 4,
      columnGutter: 0,
      rowGutter: 0,
      marginTop: 0,
      marginRight: 0,
      marginBottom: 0,
      marginLeft: 0,
    }),
  },
  {
    id: 'safe-margin',
    label: 'Safe Margin',
    description: 'Inset frame around sprite edges',
    build: (w, h) => {
      const m = Math.max(1, Math.round(Math.min(w, h) * 0.1));
      return {
        columns: 1,
        rows: 1,
        columnGutter: 0,
        rowGutter: 0,
        marginTop: m,
        marginRight: m,
        marginBottom: m,
        marginLeft: m,
      };
    },
  },
];

export function generateGuideLayout(
  config: GuideLayoutConfig,
  spriteWidth: number,
  spriteHeight: number,
  idPrefix = 'guide'
): CanvasGuide[] {
  const color = config.color || DEFAULT_GUIDE_COLOR;
  const vPositions = new Set<number>();
  const hPositions = new Set<number>();

  const mLeft = Math.max(0, Math.round(config.marginLeft));
  const mRight = Math.max(0, Math.round(config.marginRight));
  const mTop = Math.max(0, Math.round(config.marginTop));
  const mBottom = Math.max(0, Math.round(config.marginBottom));

  if (mLeft > 0) vPositions.add(mLeft);
  if (mRight > 0) vPositions.add(spriteWidth - mRight);
  if (mTop > 0) hPositions.add(mTop);
  if (mBottom > 0) hPositions.add(spriteHeight - mBottom);

  const cols = Math.max(0, Math.min(64, Math.round(config.columns)));
  const colGutter = Math.max(0, Math.round(config.columnGutter));
  if (cols >= 2) {
    const innerW = Math.max(1, spriteWidth - mLeft - mRight);
    const totalGutterW = colGutter * (cols - 1);
    const cellW = (innerW - totalGutterW) / cols;
    if (cellW > 0) {
      for (let i = 1; i < cols; i++) {
        const leftEdge = Math.round(mLeft + i * cellW + (i - 1) * colGutter);
        vPositions.add(leftEdge);
        if (colGutter > 0) {
          vPositions.add(leftEdge + colGutter);
        }
      }
    }
  }

  const rows = Math.max(0, Math.min(64, Math.round(config.rows)));
  const rowGutter = Math.max(0, Math.round(config.rowGutter));
  if (rows >= 2) {
    const innerH = Math.max(1, spriteHeight - mTop - mBottom);
    const totalGutterH = rowGutter * (rows - 1);
    const cellH = (innerH - totalGutterH) / rows;
    if (cellH > 0) {
      for (let i = 1; i < rows; i++) {
        const topEdge = Math.round(mTop + i * cellH + (i - 1) * rowGutter);
        hPositions.add(topEdge);
        if (rowGutter > 0) {
          hPositions.add(topEdge + rowGutter);
        }
      }
    }
  }

  const guides: CanvasGuide[] = [];
  let seq = 0;
  for (const pos of Array.from(vPositions).sort((a, b) => a - b)) {
    guides.push({
      id: `${idPrefix}_v_${pos}_${seq++}`,
      orientation: 'vertical',
      position: pos,
      color,
    });
  }
  for (const pos of Array.from(hPositions).sort((a, b) => a - b)) {
    guides.push({
      id: `${idPrefix}_h_${pos}_${seq++}`,
      orientation: 'horizontal',
      position: pos,
      color,
    });
  }
  return guides;
}

export function dedupeGuides(guides: readonly CanvasGuide[]): CanvasGuide[] {
  const seen = new Set<string>();
  const out: CanvasGuide[] = [];
  for (const guide of guides) {
    const key = `${guide.orientation}:${Math.round(guide.position)}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ ...guide, position: Math.round(guide.position) });
    }
  }
  return out;
}

export interface BackdropThemeConfig {
  id: BackdropStyle;
  label: string;
  shortLabel: string;
  colorA: string;
  colorB: string;
  solid?: boolean;
}

export const BACKDROP_THEMES: Record<BackdropStyle, BackdropThemeConfig> = {
  dark: {
    id: 'dark',
    label: 'Dark Checker',
    shortLabel: 'Dark',
    colorA: 'var(--checker-a)',
    colorB: 'var(--checker-b)',
  },
  medium: {
    id: 'medium',
    label: 'Medium Checker',
    shortLabel: 'Med',
    colorA: '#52525b',
    colorB: '#71717a',
  },
  light: {
    id: 'light',
    label: 'Light Checker',
    shortLabel: 'Light',
    colorA: '#d4d4d8',
    colorB: '#f4f4f5',
  },
  white: {
    id: 'white',
    label: 'Solid White',
    shortLabel: 'White',
    colorA: '#ffffff',
    colorB: '#ffffff',
    solid: true,
  },
  black: {
    id: 'black',
    label: 'Solid Black',
    shortLabel: 'Black',
    colorA: '#09090b',
    colorB: '#09090b',
    solid: true,
  },
};

export function getBackdropStyleCss(
  backdrop: BackdropStyle,
  checkerSize: CheckerSize
): { backgroundColor: string; backgroundImage: string; backgroundSize: string } {
  const theme = BACKDROP_THEMES[backdrop] ?? BACKDROP_THEMES.dark;
  if (theme.solid) {
    return {
      backgroundColor: theme.colorA,
      backgroundImage: 'none',
      backgroundSize: `${checkerSize * 2}px ${checkerSize * 2}px`,
    };
  }
  const tile = checkerSize * 2;
  return {
    backgroundColor: theme.colorA,
    backgroundImage: `conic-gradient(${theme.colorA} 90deg, ${theme.colorB} 90deg 180deg, ${theme.colorA} 180deg 270deg, ${theme.colorB} 270deg)`,
    backgroundSize: `${tile}px ${tile}px`,
  };
}

function toHex2(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');
}

export function formatRgbaPixelSample(
  r: number,
  g: number,
  b: number,
  a: number,
  paletteIndex: number | null = null
): PixelSample {
  if (a <= 0) {
    return {
      hex: null,
      r: 0,
      g: 0,
      b: 0,
      a: 0,
      alphaPercent: 0,
      paletteIndex,
      isTransparent: true,
    };
  }
  const hex = `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`.toUpperCase();
  return {
    hex,
    r,
    g,
    b,
    a,
    alphaPercent: Math.round((a / 255) * 100),
    paletteIndex,
    isTransparent: false,
  };
}

export function formatPackedPixelSample(
  packed: number,
  colorMode: ColorMode,
  palette: readonly string[]
): PixelSample {
  if (packed === 0) {
    return formatRgbaPixelSample(0, 0, 0, 0, null);
  }
  const a = (packed >>> 24) & 0xff;
  if (a !== 0) {
    const r = packed & 0xff;
    const g = (packed >>> 8) & 0xff;
    const b = (packed >>> 16) & 0xff;
    const hex = `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`.toLowerCase();
    const paletteIndex =
      colorMode === 'indexed'
        ? palette.findIndex((c) => c.toLowerCase() === hex)
        : null;
    return formatRgbaPixelSample(
      r,
      g,
      b,
      a,
      paletteIndex !== null && paletteIndex >= 0 ? paletteIndex : null
    );
  }
  const idx = packed - 1;
  const hexStr = palette[idx];
  if (!hexStr) {
    return formatRgbaPixelSample(0, 0, 0, 0, idx >= 0 ? idx : null);
  }
  const clean = hexStr.startsWith('#') ? hexStr.slice(1) : hexStr;
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return formatRgbaPixelSample(r, g, b, 255, idx);
}
