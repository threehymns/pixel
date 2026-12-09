import type {
  ExportAreaMode,
  ExportFormat,
  ExportLayerScope,
  ExportResamplingMode,
  GifTimingMode,
  SpriteSheetJsonFormat,
  SpriteSheetLayoutMode,
} from '../../utils/exportUtils';

export interface ExportPresetConfig {
  format: ExportFormat;
  scale: number;
  resampling: ExportResamplingMode;
  areaMode: ExportAreaMode;
  layerScope: ExportLayerScope;
  bgMode: 'transparent' | 'solid';
  bgColor: string;
  quality: number;
  gifTimingMode: GifTimingMode;
  gifFps: number;
  gifSpeed: number;
  gifLoopMode: 'infinite' | 'once' | 'custom';
  gifCustomLoopCount: number;
  sheetLayout: SpriteSheetLayoutMode;
  sheetColumns: number;
  sheetRows: number;
  sheetPadding: number;
  sheetSpacing: number;
  sheetPowerOfTwo: boolean;
  sheetIncludeJson: boolean;
  sheetJsonFormat: SpriteSheetJsonFormat;
}

export interface ExportPreset {
  id: string;
  name: string;
  builtIn?: boolean;
  config: Partial<ExportPresetConfig>;
}

export const BUILT_IN_EXPORT_PRESETS: readonly ExportPreset[] = [
  {
    id: 'builtin-pixel-png-8x',
    name: 'Pixel Art Showcase (PNG 8×)',
    builtIn: true,
    config: {
      format: 'png',
      scale: 8,
      resampling: 'nearest',
      areaMode: 'canvas',
      bgMode: 'transparent',
    },
  },
  {
    id: 'builtin-trimmed-png-4x',
    name: 'Trimmed Sprite Asset (PNG 4×)',
    builtIn: true,
    config: {
      format: 'png',
      scale: 4,
      resampling: 'nearest',
      areaMode: 'trim',
      bgMode: 'transparent',
    },
  },
  {
    id: 'builtin-godot-unity-sheet',
    name: 'Game Engine Atlas (1× Sheet + JSON)',
    builtIn: true,
    config: {
      format: 'spritesheet',
      scale: 1,
      resampling: 'nearest',
      areaMode: 'canvas',
      bgMode: 'transparent',
      sheetLayout: 'packed',
      sheetPadding: 1,
      sheetSpacing: 2,
      sheetPowerOfTwo: true,
      sheetIncludeJson: true,
      sheetJsonFormat: 'hash',
    },
  },
  {
    id: 'builtin-strip-sheet',
    name: 'Horizontal Strip (1× Sheet + Array JSON)',
    builtIn: true,
    config: {
      format: 'spritesheet',
      scale: 1,
      resampling: 'nearest',
      areaMode: 'canvas',
      bgMode: 'transparent',
      sheetLayout: 'horizontal',
      sheetPadding: 0,
      sheetSpacing: 0,
      sheetPowerOfTwo: false,
      sheetIncludeJson: true,
      sheetJsonFormat: 'array',
    },
  },
  {
    id: 'builtin-discord-gif',
    name: 'Animated Loop (GIF 4× Timeline)',
    builtIn: true,
    config: {
      format: 'gif',
      scale: 4,
      resampling: 'nearest',
      bgMode: 'transparent',
      gifTimingMode: 'timeline',
      gifSpeed: 1,
      gifLoopMode: 'infinite',
    },
  },
  {
    id: 'builtin-web-webp',
    name: 'Web Optimized (WebP 2×, 90%)',
    builtIn: true,
    config: {
      format: 'webp',
      scale: 2,
      resampling: 'nearest',
      bgMode: 'transparent',
      quality: 90,
    },
  },
  {
    id: 'builtin-social-jpg',
    name: 'Social Preview (JPEG 4×, Dark Matte)',
    builtIn: true,
    config: {
      format: 'jpeg',
      scale: 4,
      resampling: 'nearest',
      bgMode: 'solid',
      bgColor: '#18181b',
      quality: 92,
    },
  },
];

const CUSTOM_PRESETS_KEY = 'pixelforge_export_presets_v1';

export const loadCustomExportPresets = (): ExportPreset[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ExportPreset =>
        item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        item.config &&
        typeof item.config === 'object'
    );
  } catch {
    return [];
  }
};

export const saveCustomExportPresets = (presets: ExportPreset[]): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // Storage quota or private browsing; ignore silently.
  }
};
