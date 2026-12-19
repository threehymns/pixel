export type PreviewBackdrop = 'checker' | 'dark' | 'mid' | 'light';
export type PreviewZoomMode = 'fit' | '0.5' | '1' | '2' | '4' | '8';

export interface ExportStudioPreferences {
  backdrop: PreviewBackdrop;
  zoomMode: PreviewZoomMode;
  showSheetGrid: boolean;
  showPixelGrid: boolean;
  simulateGifAlpha: boolean;
  compareSplit: boolean;
  closeAfterExport: boolean;
  showJsonPreview: boolean;
}

export const DEFAULT_EXPORT_PREFERENCES: ExportStudioPreferences = {
  backdrop: 'checker',
  zoomMode: 'fit',
  showSheetGrid: true,
  showPixelGrid: false,
  simulateGifAlpha: true,
  compareSplit: false,
  closeAfterExport: false,
  showJsonPreview: false,
};

const STORAGE_KEY = 'pixelforge_export_prefs_v1';

const VALID_BACKDROPS = new Set<PreviewBackdrop>(['checker', 'dark', 'mid', 'light']);
const VALID_ZOOM_MODES = new Set<PreviewZoomMode>(['fit', '0.5', '1', '2', '4', '8']);

export const loadExportPreferences = (): ExportStudioPreferences => {
  if (typeof window === 'undefined') return DEFAULT_EXPORT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_EXPORT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<Record<keyof ExportStudioPreferences, unknown>>;
    return {
      backdrop:
        typeof parsed.backdrop === 'string' && VALID_BACKDROPS.has(parsed.backdrop as PreviewBackdrop)
          ? (parsed.backdrop as PreviewBackdrop)
          : DEFAULT_EXPORT_PREFERENCES.backdrop,
      zoomMode:
        typeof parsed.zoomMode === 'string' && VALID_ZOOM_MODES.has(parsed.zoomMode as PreviewZoomMode)
          ? (parsed.zoomMode as PreviewZoomMode)
          : DEFAULT_EXPORT_PREFERENCES.zoomMode,
      showSheetGrid:
        typeof parsed.showSheetGrid === 'boolean'
          ? parsed.showSheetGrid
          : DEFAULT_EXPORT_PREFERENCES.showSheetGrid,
      showPixelGrid:
        typeof parsed.showPixelGrid === 'boolean'
          ? parsed.showPixelGrid
          : DEFAULT_EXPORT_PREFERENCES.showPixelGrid,
      simulateGifAlpha:
        typeof parsed.simulateGifAlpha === 'boolean'
          ? parsed.simulateGifAlpha
          : DEFAULT_EXPORT_PREFERENCES.simulateGifAlpha,
      compareSplit:
        typeof parsed.compareSplit === 'boolean'
          ? parsed.compareSplit
          : DEFAULT_EXPORT_PREFERENCES.compareSplit,
      closeAfterExport:
        typeof parsed.closeAfterExport === 'boolean'
          ? parsed.closeAfterExport
          : DEFAULT_EXPORT_PREFERENCES.closeAfterExport,
      showJsonPreview:
        typeof parsed.showJsonPreview === 'boolean'
          ? parsed.showJsonPreview
          : DEFAULT_EXPORT_PREFERENCES.showJsonPreview,
    };
  } catch {
    return DEFAULT_EXPORT_PREFERENCES;
  }
};

export const saveExportPreferences = (prefs: ExportStudioPreferences): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private browsing failures.
  }
};
