import { ColorMode } from '../../types';
import { ENDESGA_64_PALETTE } from '../../constants';
import { clampCanvasDim } from '../../utils/documentSizing';

export type DocumentPresetGroup = 'Sprites' | 'Tiles' | 'Retro' | 'Displays' | 'Custom';
export type NewDocumentBgMode = 'transparent' | 'white' | 'black' | 'custom';

export interface DocumentPreset {
  id: string;
  label: string;
  width: number;
  height: number;
  group: DocumentPresetGroup;
  colorMode?: ColorMode;
  gridSize?: number;
  pixelRatio?: { width: number; height: number };
  custom?: boolean;
}

export interface NewProjectDraftSettings {
  width: number;
  height: number;
  colorMode: ColorMode;
  paletteId: string;
  bgMode: NewDocumentBgMode;
  bgCustomHex: string;
  pixelRatioWidth: number;
  pixelRatioHeight: number;
  gridSize: number;
  aspectLocked: boolean;
}

export const BUILT_IN_DOCUMENT_PRESETS: readonly DocumentPreset[] = [
  { id: 'sprite-16', label: 'Micro Sprite', width: 16, height: 16, group: 'Sprites', gridSize: 8 },
  { id: 'sprite-32', label: 'Standard Sprite', width: 32, height: 32, group: 'Sprites', gridSize: 16 },
  { id: 'sprite-48', label: 'RPG Character', width: 48, height: 48, group: 'Sprites', gridSize: 16 },
  { id: 'sprite-64', label: 'Hero Portrait', width: 64, height: 64, group: 'Sprites', gridSize: 16 },
  { id: 'sprite-128', label: 'Large Boss / Icon', width: 128, height: 128, group: 'Sprites', gridSize: 32 },
  { id: 'tile-16', label: '16px Tile Sheet', width: 128, height: 128, group: 'Tiles', gridSize: 16 },
  { id: 'tile-32', label: '32px Tile Sheet', width: 256, height: 256, group: 'Tiles', gridSize: 32 },
  { id: 'retro-pico8', label: 'PICO-8 Cart', width: 128, height: 128, group: 'Retro', colorMode: 'indexed', gridSize: 8 },
  { id: 'retro-gb', label: 'Game Boy', width: 160, height: 144, group: 'Retro', colorMode: 'indexed', gridSize: 8 },
  { id: 'retro-gba', label: 'GBA Screen', width: 240, height: 160, group: 'Retro', colorMode: 'indexed', gridSize: 16 },
  { id: 'retro-nes', label: 'NES / SNES', width: 256, height: 224, group: 'Retro', colorMode: 'indexed', gridSize: 16 },
  { id: 'display-pixelhd', label: 'Pixel HD (16:9)', width: 320, height: 180, group: 'Displays', colorMode: 'rgba', gridSize: 16 },
  { id: 'display-wide', label: 'HD Pixel (640×360)', width: 640, height: 360, group: 'Displays', colorMode: 'rgba', gridSize: 32 },
  { id: 'display-tex512', label: '512px Texture', width: 512, height: 512, group: 'Displays', colorMode: 'rgba', gridSize: 32 },
];

export const DEFAULT_NEW_PROJECT_SETTINGS: NewProjectDraftSettings = {
  width: 32,
  height: 32,
  colorMode: 'indexed',
  paletteId: ENDESGA_64_PALETTE.id,
  bgMode: 'transparent',
  bgCustomHex: '#1e1e24',
  pixelRatioWidth: 1,
  pixelRatioHeight: 1,
  gridSize: 16,
  aspectLocked: false,
};

const CUSTOM_PRESETS_KEY = 'pixelforge:custom-doc-presets:v1';
const LAST_NEW_PROJECT_KEY = 'pixelforge:last-new-project:v1';

export function loadCustomDocumentPresets(): DocumentPreset[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.id === 'string' && typeof item.label === 'string')
      .map((item) => ({
        id: item.id,
        label: item.label.trim().slice(0, 40) || 'Custom Preset',
        width: clampCanvasDim(Number(item.width), 32),
        height: clampCanvasDim(Number(item.height), 32),
        group: 'Custom' as const,
        colorMode: item.colorMode === 'rgba' ? 'rgba' : 'indexed',
        gridSize: Number.isFinite(Number(item.gridSize)) ? Math.max(0, Math.min(256, Math.round(Number(item.gridSize)))) : 16,
        pixelRatio:
          item.pixelRatio && Number(item.pixelRatio.width) >= 1 && Number(item.pixelRatio.height) >= 1
            ? { width: Math.min(10, Math.round(Number(item.pixelRatio.width))), height: Math.min(10, Math.round(Number(item.pixelRatio.height))) }
            : { width: 1, height: 1 },
        custom: true,
      }));
  } catch {
    return [];
  }
}

export function saveCustomDocumentPresets(presets: DocumentPreset[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota errors in private browsing modes.
  }
}

export function loadLastNewProjectSettings(): NewProjectDraftSettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_NEW_PROJECT_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(LAST_NEW_PROJECT_KEY);
    if (!raw) return { ...DEFAULT_NEW_PROJECT_SETTINGS };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_NEW_PROJECT_SETTINGS };
    return {
      width: clampCanvasDim(Number(parsed.width), DEFAULT_NEW_PROJECT_SETTINGS.width),
      height: clampCanvasDim(Number(parsed.height), DEFAULT_NEW_PROJECT_SETTINGS.height),
      colorMode: parsed.colorMode === 'rgba' ? 'rgba' : 'indexed',
      paletteId: typeof parsed.paletteId === 'string' ? parsed.paletteId : DEFAULT_NEW_PROJECT_SETTINGS.paletteId,
      bgMode:
        parsed.bgMode === 'white' || parsed.bgMode === 'black' || parsed.bgMode === 'custom'
          ? parsed.bgMode
          : 'transparent',
      bgCustomHex:
        typeof parsed.bgCustomHex === 'string' && parsed.bgCustomHex.startsWith('#')
          ? parsed.bgCustomHex
          : DEFAULT_NEW_PROJECT_SETTINGS.bgCustomHex,
      pixelRatioWidth: Math.max(1, Math.min(10, Math.round(Number(parsed.pixelRatioWidth) || 1))),
      pixelRatioHeight: Math.max(1, Math.min(10, Math.round(Number(parsed.pixelRatioHeight) || 1))),
      gridSize: Math.max(0, Math.min(256, Math.round(Number(parsed.gridSize ?? 16)))),
      aspectLocked: Boolean(parsed.aspectLocked),
    };
  } catch {
    return { ...DEFAULT_NEW_PROJECT_SETTINGS };
  }
}

export function saveLastNewProjectSettings(settings: NewProjectDraftSettings): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LAST_NEW_PROJECT_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors in private browsing modes.
  }
}

export function resolveNewDocumentBackgroundHex(
  bgMode: NewDocumentBgMode,
  customHex: string
): string | null {
  switch (bgMode) {
    case 'white':
      return '#ffffff';
    case 'black':
      return '#000000';
    case 'custom':
      return customHex || '#1e1e24';
    case 'transparent':
    default:
      return null;
  }
}
