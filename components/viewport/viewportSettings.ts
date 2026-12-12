import { useSyncExternalStore } from 'react';
import type { BackdropStyle, CheckerSize } from '../../types';

export interface ViewportOverlaySettings {
  showRulers: boolean;
  showGuides: boolean;
  lockGuides: boolean;
  snapToGuides: boolean;
  showTileGrid: boolean;
  showSlices: boolean;
  integerZoomSnap: boolean;
  backdrop: BackdropStyle;
  checkerSize: CheckerSize;
}

const STORAGE_KEY = 'pixelforge:viewport-overlays:v1';

export const DEFAULT_VIEWPORT_SETTINGS: ViewportOverlaySettings = {
  showRulers: true,
  showGuides: true,
  lockGuides: false,
  snapToGuides: true,
  showTileGrid: false,
  showSlices: false,
  integerZoomSnap: false,
  backdrop: 'dark',
  checkerSize: 16,
};

const VALID_BACKDROPS = new Set<BackdropStyle>(['dark', 'medium', 'light', 'white', 'black']);
const VALID_CHECKER_SIZES = new Set<CheckerSize>([8, 16, 32]);

function readInitialSettings(): ViewportOverlaySettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_VIEWPORT_SETTINGS;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_VIEWPORT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ViewportOverlaySettings>;
    return {
      showRulers:
        typeof parsed.showRulers === 'boolean'
          ? parsed.showRulers
          : DEFAULT_VIEWPORT_SETTINGS.showRulers,
      showGuides:
        typeof parsed.showGuides === 'boolean'
          ? parsed.showGuides
          : DEFAULT_VIEWPORT_SETTINGS.showGuides,
      lockGuides:
        typeof parsed.lockGuides === 'boolean'
          ? parsed.lockGuides
          : DEFAULT_VIEWPORT_SETTINGS.lockGuides,
      snapToGuides:
        typeof parsed.snapToGuides === 'boolean'
          ? parsed.snapToGuides
          : DEFAULT_VIEWPORT_SETTINGS.snapToGuides,
      showTileGrid:
        typeof parsed.showTileGrid === 'boolean'
          ? parsed.showTileGrid
          : DEFAULT_VIEWPORT_SETTINGS.showTileGrid,
      showSlices:
        typeof parsed.showSlices === 'boolean'
          ? parsed.showSlices
          : DEFAULT_VIEWPORT_SETTINGS.showSlices,
      integerZoomSnap:
        typeof parsed.integerZoomSnap === 'boolean'
          ? parsed.integerZoomSnap
          : DEFAULT_VIEWPORT_SETTINGS.integerZoomSnap,
      backdrop:
        parsed.backdrop && VALID_BACKDROPS.has(parsed.backdrop)
          ? parsed.backdrop
          : DEFAULT_VIEWPORT_SETTINGS.backdrop,
      checkerSize:
        parsed.checkerSize && VALID_CHECKER_SIZES.has(parsed.checkerSize)
          ? parsed.checkerSize
          : DEFAULT_VIEWPORT_SETTINGS.checkerSize,
    };
  } catch {
    return DEFAULT_VIEWPORT_SETTINGS;
  }
}

let currentSettings: ViewportOverlaySettings = readInitialSettings();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

function persist(next: ViewportOverlaySettings) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function getViewportOverlaySettings(): ViewportOverlaySettings {
  return currentSettings;
}

export function updateViewportOverlaySettings(
  patch:
    | Partial<ViewportOverlaySettings>
    | ((prev: ViewportOverlaySettings) => ViewportOverlaySettings)
): ViewportOverlaySettings {
  const next =
    typeof patch === 'function' ? patch(currentSettings) : { ...currentSettings, ...patch };
  if (
    next.showRulers === currentSettings.showRulers &&
    next.showGuides === currentSettings.showGuides &&
    next.lockGuides === currentSettings.lockGuides &&
    next.snapToGuides === currentSettings.snapToGuides &&
    next.showTileGrid === currentSettings.showTileGrid &&
    next.showSlices === currentSettings.showSlices &&
    next.integerZoomSnap === currentSettings.integerZoomSnap &&
    next.backdrop === currentSettings.backdrop &&
    next.checkerSize === currentSettings.checkerSize
  ) {
    return currentSettings;
  }
  currentSettings = next;
  persist(next);
  emit();
  return currentSettings;
}

export function resetViewportOverlaySettings(): ViewportOverlaySettings {
  return updateViewportOverlaySettings(DEFAULT_VIEWPORT_SETTINGS);
}

export function subscribeViewportOverlaySettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useViewportOverlaySettings(): ViewportOverlaySettings {
  return useSyncExternalStore(
    subscribeViewportOverlaySettings,
    getViewportOverlaySettings,
    () => DEFAULT_VIEWPORT_SETTINGS
  );
}
