
import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { ProjectState, Frame, Layer, FrameTag, SavedPalette, PixelGrid, HistoryEntry, HistorySettings, HistorySnapshot, PixelHistoryPatch, PixelLayerPatch, ToolType, RecentProject, FileSystemFileHandle, ProjectInstance, ColorMode, PixelValue, Slice, CropRect, SelectionMode, CanvasGuide } from '../types';
import { INITIAL_STATE, DEFAULT_PALETTE, GAMEBOY_PALETTE, ENDESGA_64_PALETTE } from '../constants';
import {
  EMPTY_PIXEL,
  createPixelGrid,
  clonePixelGrid,
  packRGBA,
  encodeIndexedPixel,
  getPackedColor,
  getPackedPalette255,
  pixelToPackedImageData,
  pixelToRgb,
  resolveColorToPixel,
  computeInitialZoom,
  applyRectPatch,
  buildLayerPatch,
  parseASE,
  parseGPL,
  extractColorsFromPNG,
  fileToProjectState,
  renderFrameToCanvas,
  renderSpriteSheet,
  getCoords,
  getIndex,
  hexToRgb,
  findNearestPaletteIndex,
  getSelectionBoundingBox,
  getLayerNonTransparentSelection,
  getLayersContentBounds,
  isDescendant,
  getGroupChildren,
  getLayerParentMap,
  isLayerVisible,
  isLayerEffectivelyLocked,
  compositeLayersToPixelGrid,
  SelectionMask,
  releaseScratchRenderBuffers,
} from '../utils';
import {
  encodeAsepriteAsync,
  convertFramesColorModeAsync,
  applyOutlineEffectAsync,
} from '../utils/asepriteWorkerClient';
import { reconcileToolSettingsTransition } from '../components/tools/toolConfig';
import {
  CanvasResizeOptions,
  RESAMPLE_ALGORITHM_INFO,
  SpriteResampleOptions,
  applyCanvasResizeToState,
  applySpriteResampleToState,
  clampCanvasDim,
} from '../utils/documentSizing';
import {
  computeAdjacentLayerSelection,
  computeQuickOpacity,
  computeStackMoveTarget,
  getBlendModeLabel,
  getNextBlendMode,
  QuickOpacityBuffer,
} from '../components/layers/layerUtils';
import {
  archiveFutureAsBranch,
  captureSnapshotThumbnail,
  createHistoryId,
  deleteHistoryBranchEntry,
  findSavedStateInBranches,
  loadHistorySettings,
  MAX_HISTORY_BYTES,
  nextDefaultSnapshotName,
  normalizeHistorySettings,
  purgeFutureEntries,
  saveHistorySettings,
  switchHistoryBranchEntries,
} from '../components/history/historyUtils';
import {
  buildLayerPatchFromRect,
  createAliasedPixelGridView,
  extractRectPatch,
  isPixelGridBufferShared,
  markFramesBuffersShared,
  markPixelGridContentFromPatch,
  markPixelGridDelta,
  markPixelGridShared,
  prepareCoWGrid,
} from '../utils/pixelBuffer';
import {
  ensureProjectHydrated,
  resolveHydratedPixelGrid,
  scheduleBackgroundProjectHydration,
  releasePendingProjectBitmaps,
} from '../utils/layerBitmapCache';
import { saveRecentProject, getRecentProjects, loadRecentProjectState, clearAllRecents } from '../utils/storage';
import { DEFAULT_OUTLINE_MATRIX } from '../utils/outline';
import { convertLayerColorMode } from '../utils/colorMode';
import { decodeImageFileFittedToCanvas, isImageFile } from '../utils/fileDrop';
import { clampCropRect, getProjectContentBounds } from '../utils/crop';
import { toast } from '../components/ui/toast';
import {
  deduplicatePalette,
  deletePaletteIndices,
  extractPaletteFromSprite,
  getUsedPaletteIndices,
  interpolateColorRamp,
  normalizeHex,
  parseGPLWithNames,
  parseHexPalette,
  remapIndexedFrames,
  reorderPaletteIndices,
  sortPaletteColors,
  type PaletteSortMode,
  type RampInterpolationSpace,
} from '../utils/paletteUtils';
import {
  clampFrameDuration,
  computeFrameBlockReorder,
  remapTagsOnDelete,
  remapTagsOnDuplicate,
  remapTagsOnInsert,
  remapTagsOnReorder,
} from '../utils/timelineUtils';
import {
  getDuplicateTitle,
  getNextUntitledTitle,
  partitionPinnedTabs,
  reorderTabsWithPins,
} from '../components/document/tabStripUtils';

interface PersistedDocSignature {
  title: string;
  width: number;
  height: number;
  colorMode: ColorMode;
  frames: Frame[];
  layers: Layer[];
  palette: string[];
  paletteLibrary: SavedPalette[];
  paletteNames?: Record<number, string>;
  tags?: FrameTag[];
  slices?: Slice[];
  tilesets?: ProjectState['tilesets'];
  externalFiles?: ProjectState['externalFiles'];
  colorProfile?: ProjectState['colorProfile'];
  transparentIndex?: number;
  grid?: ProjectState['grid'];
  guides?: CanvasGuide[];
  pixelRatio?: ProjectState['pixelRatio'];
  userData?: ProjectState['userData'];
}

function makeDocSignature(s: ProjectState): PersistedDocSignature {
  return {
    title: s.title,
    width: s.width,
    height: s.height,
    colorMode: s.colorMode,
    frames: s.frames,
    layers: s.layers,
    palette: s.palette,
    paletteLibrary: s.paletteLibrary,
    paletteNames: s.paletteNames,
    tags: s.tags,
    slices: s.slices,
    tilesets: s.tilesets,
    externalFiles: s.externalFiles,
    colorProfile: s.colorProfile,
    transparentIndex: s.transparentIndex,
    grid: s.grid,
    guides: s.guides,
    pixelRatio: s.pixelRatio,
    userData: s.userData,
  };
}

function isSameDocSignature(a: PersistedDocSignature, b: PersistedDocSignature): boolean {
  return (
    a.title === b.title &&
    a.width === b.width &&
    a.height === b.height &&
    a.colorMode === b.colorMode &&
    a.frames === b.frames &&
    a.layers === b.layers &&
    a.palette === b.palette &&
    a.paletteLibrary === b.paletteLibrary &&
    a.paletteNames === b.paletteNames &&
    a.tags === b.tags &&
    a.slices === b.slices &&
    a.tilesets === b.tilesets &&
    a.externalFiles === b.externalFiles &&
    a.colorProfile === b.colorProfile &&
    a.transparentIndex === b.transparentIndex &&
    a.grid === b.grid &&
    a.guides === b.guides &&
    a.pixelRatio === b.pixelRatio &&
    a.userData === b.userData
  );
}

export type ProjectStateUpdater = ProjectState | ((prev: ProjectState) => ProjectState);

export interface ProjectTabItem {
  id: string;
  title: string;
  isDirty: boolean;
  isPinned?: boolean;
  width?: number;
  height?: number;
  colorMode?: ColorMode;
  frameCount?: number;
  hasFileHandle?: boolean;
}

function deriveProjectTabs(projects: ProjectInstance[], prevTabs?: ProjectTabItem[]): ProjectTabItem[] {
  if (prevTabs && prevTabs.length === projects.length) {
    let same = true;
    for (let i = 0; i < projects.length; i++) {
      const p = projects[i];
      const prev = prevTabs[i];
      const isDirty = p.historyIndex !== p.lastSavedHistoryIndex;
      const isPinned = Boolean(p.pinned);
      const hasFileHandle = Boolean(p.data.fileHandle);
      if (
        prev.id !== p.data.id ||
        prev.title !== p.data.title ||
        prev.isDirty !== isDirty ||
        Boolean(prev.isPinned) !== isPinned ||
        prev.width !== p.data.width ||
        prev.height !== p.data.height ||
        prev.colorMode !== p.data.colorMode ||
        prev.frameCount !== p.data.frames.length ||
        Boolean(prev.hasFileHandle) !== hasFileHandle
      ) {
        same = false;
        break;
      }
    }
    if (same) return prevTabs;
  }
  return projects.map(p => ({
    id: p.data.id,
    title: p.data.title,
    isDirty: p.historyIndex !== p.lastSavedHistoryIndex,
    isPinned: Boolean(p.pinned),
    width: p.data.width,
    height: p.data.height,
    colorMode: p.data.colorMode,
    frameCount: p.data.frames.length,
    hasFileHandle: Boolean(p.data.fileHandle),
  }));
}

// UI fields that should not be affected by Undo/Redo
const UI_FIELDS: (keyof ProjectState)[] = [
    'tool',
    'primaryColor',
    'secondaryColor',
    'brushSize',
    'brushShape',
    'brushOpacity',
    'toolSettings',
    'linkBrushAcrossTools',
    'fillContiguous',
    'fillTolerance',
    'fillSampleAllLayers',
    'eyedropperSampleAllLayers',
    'colorReplaceTolerance',
    'effectStrength',
    'wandTolerance',
    'wandSampleAllLayers',
    'pixelPerfect',
    'zoom',
    'onionSkin',
    'showGrid',
    'selectionMode',
    'activePaletteId',
    'ditheringEnabled',
    'smudgeMode',
    'smudgeStrength'
];

interface PixelPoint {
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
}

const SPATIAL_CELL_SHIFT = 3; // 8x8 cells
const SPATIAL_CELL_SIZE = 1 << SPATIAL_CELL_SHIFT;

/**
 * Builds an exact expanding-ring spatial grid index for fast nearest-neighbor queries.
 * Falls back to a tight linear scan (without Math.pow) for small point clouds.
 */
const createSpatialPointFinder = (list: PixelPoint[]): ((point: { x: number; y: number }) => PixelPoint) => {
  if (list.length <= 64) {
    return (point) => {
      let minDist = Infinity;
      let nearest = list[0];
      const px = point.x;
      const py = point.y;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const dx = px - p.x;
        const dy = py - p.y;
        const dist = dx * dx + dy * dy;
        if (dist < minDist) {
          minDist = dist;
          nearest = p;
          if (dist === 0) break;
        }
      }
      return nearest;
    };
  }

  const grid = new Map<number, PixelPoint[]>();
  let minCx = Infinity;
  let maxCx = -Infinity;
  let minCy = Infinity;
  let maxCy = -Infinity;

  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const cx = p.x >> SPATIAL_CELL_SHIFT;
    const cy = p.y >> SPATIAL_CELL_SHIFT;
    if (cx < minCx) minCx = cx;
    if (cx > maxCx) maxCx = cx;
    if (cy < minCy) minCy = cy;
    if (cy > maxCy) maxCy = cy;
    const key = (cx << 16) ^ (cy & 0xffff);
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(p);
  }

  return (point) => {
    const px = point.x;
    const py = point.y;
    const cx = px >> SPATIAL_CELL_SHIFT;
    const cy = py >> SPATIAL_CELL_SHIFT;

    let minDist = Infinity;
    let nearest = list[0];

    const maxR = Math.max(
      Math.abs(cx - minCx),
      Math.abs(cx - maxCx),
      Math.abs(cy - minCy),
      Math.abs(cy - maxCy)
    );

    const checkCell = (tx: number, ty: number) => {
      const bucket = grid.get((tx << 16) ^ (ty & 0xffff));
      if (!bucket) return;
      for (let i = 0; i < bucket.length; i++) {
        const p = bucket[i];
        const dx = px - p.x;
        const dy = py - p.y;
        const dist = dx * dx + dy * dy;
        if (dist < minDist) {
          minDist = dist;
          nearest = p;
        }
      }
    };

    for (let r = 0; r <= maxR; r++) {
      if (r === 0) {
        if (cx >= minCx && cx <= maxCx && cy >= minCy && cy <= maxCy) {
          checkCell(cx, cy);
        }
      } else {
        const xStart = Math.max(minCx, cx - r);
        const xEnd = Math.min(maxCx, cx + r);

        const topY = cy - r;
        if (topY >= minCy && topY <= maxCy) {
          for (let tx = xStart; tx <= xEnd; tx++) checkCell(tx, topY);
        }
        const botY = cy + r;
        if (botY >= minCy && botY <= maxCy) {
          for (let tx = xStart; tx <= xEnd; tx++) checkCell(tx, botY);
        }
        const leftX = cx - r;
        if (leftX >= minCx && leftX <= maxCx) {
          const innerYStart = Math.max(minCy, cy - r + 1);
          const innerYEnd = Math.min(maxCy, cy + r - 1);
          for (let ty = innerYStart; ty <= innerYEnd; ty++) checkCell(leftX, ty);
        }
        const rightX = cx + r;
        if (rightX >= minCx && rightX <= maxCx) {
          const innerYStart = Math.max(minCy, cy - r + 1);
          const innerYEnd = Math.min(maxCy, cy + r - 1);
          for (let ty = innerYStart; ty <= innerYEnd; ty++) checkCell(rightX, ty);
        }
      }

      if (minDist === 0) break;
      const nextRingMinDist = r * SPATIAL_CELL_SIZE + 1;
      if (minDist <= nextRingMinDist * nextRingMinDist) break;
    }

    return nearest;
  };
};

function getNextLayerName(layers: Layer[], prefix: string): string {
  const existingNames = new Set(layers.map((l) => l.name));
  let n = 1;
  while (existingNames.has(`${prefix} ${n}`)) {
    n++;
  }
  return `${prefix} ${n}`;
}

async function renderActiveFramePngBlob(state: ProjectState): Promise<Blob> {
  const canvas = renderFrameToCanvas(state, state.activeFrameIndex);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    throw new Error('Failed to render PNG');
  }
  return blob;
}

async function loadAndNormalizeProjectFile(
  file: File,
  handle?: FileSystemFileHandle
): Promise<ProjectState> {
  const newState = await fileToProjectState(file);
  newState.id = `project-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  if (handle) {
    newState.fileHandle = handle;
  }

  if (!newState.paletteLibrary || newState.paletteLibrary.length === 0) {
    newState.paletteLibrary = [ENDESGA_64_PALETTE, DEFAULT_PALETTE, GAMEBOY_PALETTE];
    newState.activePaletteId = ENDESGA_64_PALETTE.id;
  }

  if (!newState.selectedLayerIds) newState.selectedLayerIds = [newState.activeLayerId];
  if (!newState.selectedFrameIndices) newState.selectedFrameIndices = [newState.activeFrameIndex];

  return newState;
}

// --- Patch-Based History Helpers ---

function applyPixelHistoryPatch(
  baseState: ProjectState,
  patch: PixelHistoryPatch,
  direction: 'before' | 'after',
  allowInPlace: boolean = false
): ProjectState {
  const frameIdx = patch.frameIndex;
  const targetFrame = baseState.frames[frameIdx];
  if (!targetFrame) return baseState;

  const nextLayerData = { ...targetFrame.layerData };
  const totalPixels = baseState.width * baseState.height;

  for (let i = 0; i < patch.layers.length; i++) {
    const lp = patch.layers[i];
    const existing = resolveHydratedPixelGrid(nextLayerData[lp.layerId]);
    let nextGrid: PixelGrid;
    if (allowInPlace && existing && !isPixelGridBufferShared(existing)) {
      nextGrid = createAliasedPixelGridView(existing);
    } else {
      nextGrid = existing ? clonePixelGrid(existing) : createPixelGrid(totalPixels);
    }
    const data = direction === 'before' ? lp.before : lp.after;
    applyRectPatch(nextGrid, baseState.width, lp.x, lp.y, lp.w, lp.h, data);
    markPixelGridContentFromPatch(nextGrid, existing, data);
    markPixelGridDelta(nextGrid, existing, { x: lp.x, y: lp.y, w: lp.w, h: lp.h });
    nextLayerData[lp.layerId] = nextGrid;
  }

  const nextFrames = baseState.frames.slice();
  nextFrames[frameIdx] = {
    ...targetFrame,
    layerData: nextLayerData,
  };

  let nextSelection = baseState.selection;
  if (direction === 'before' && patch.selectionBefore !== undefined) {
    nextSelection = patch.selectionBefore;
  } else if (direction === 'after' && patch.selectionAfter !== undefined) {
    nextSelection = patch.selectionAfter;
  }

  return {
    ...baseState,
    frames: nextFrames,
    selection: nextSelection,
  };
}

function materializeHistoryState(history: HistoryEntry[], targetIndex: number): ProjectState | null {
  if (targetIndex < 0 || targetIndex >= history.length) return null;

  const targetEntry = history[targetIndex];
  if (targetEntry.kind === 'snapshot' && targetEntry.state) {
    return targetEntry.state;
  }

  let snapIdx = targetIndex;
  while (snapIdx >= 0) {
    const entry = history[snapIdx];
    if (entry.kind === 'snapshot' && entry.state) break;
    snapIdx--;
  }
  if (snapIdx < 0 || !history[snapIdx].state) return null;

  let curState = history[snapIdx].state!;
  for (let i = snapIdx + 1; i <= targetIndex; i++) {
    const entry = history[i];
    if (entry.kind === 'snapshot' && entry.state) {
      curState = entry.state;
    } else if (entry.kind === 'pixel-patch' && entry.patch) {
      curState = applyPixelHistoryPatch(curState, entry.patch, 'after');
    }
  }
  return curState;
}

function estimateHistoryEntryBytes(
  entries: HistoryEntry[],
  seenGrids: Set<PixelGrid>
): number {
  let bytes = 0;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.kind === 'pixel-patch' && entry.patch) {
      for (let j = 0; j < entry.patch.layers.length; j++) {
        const lp = entry.patch.layers[j];
        bytes += lp.before.byteLength + lp.after.byteLength;
      }
      if (entry.patch.selectionBefore) bytes += entry.patch.selectionBefore.byteLength;
      if (entry.patch.selectionAfter) bytes += entry.patch.selectionAfter.byteLength;
    } else if (entry.kind === 'snapshot' && entry.state) {
      if (entry.state.selection) bytes += entry.state.selection.byteLength;
      const frames = entry.state.frames;
      for (let f = 0; f < frames.length; f++) {
        const ld = frames[f].layerData;
        for (const lid in ld) {
          const grid = ld[lid];
          if (grid && !seenGrids.has(grid)) {
            seenGrids.add(grid);
            bytes += grid.byteLength;
          }
        }
      }
    }
    if (entry.branches && entry.branches.length > 0) {
      for (let b = 0; b < entry.branches.length; b++) {
        bytes += estimateHistoryEntryBytes(entry.branches[b].entries, seenGrids);
      }
    }
  }
  return bytes;
}

function estimateHistoryBytes(
  history: HistoryEntry[],
  snapshots?: HistorySnapshot[]
): number {
  const seenGrids = new Set<PixelGrid>();
  let bytes = estimateHistoryEntryBytes(history, seenGrids);
  if (snapshots && snapshots.length > 0) {
    for (let i = 0; i < snapshots.length; i++) {
      const snapState = snapshots[i].state;
      if (snapState.selection) bytes += snapState.selection.byteLength;
      const frames = snapState.frames;
      for (let f = 0; f < frames.length; f++) {
        const ld = frames[f].layerData;
        for (const lid in ld) {
          const grid = ld[lid];
          if (grid && !seenGrids.has(grid)) {
            seenGrids.add(grid);
            bytes += grid.byteLength;
          }
        }
      }
    }
  }
  return bytes;
}

function shiftHistoryBase(history: HistoryEntry[]): void {
  if (history.length <= 1) return;
  const oldBase = history.shift()!;
  const newBase = history[0];
  if (newBase.kind === 'pixel-patch' && newBase.patch && oldBase.state) {
    const materialized = applyPixelHistoryPatch(oldBase.state, newBase.patch, 'after', false);
    markFramesBuffersShared(materialized.frames);
    history[0] = {
      id: newBase.id,
      kind: 'snapshot',
      state: materialized,
      action: newBase.action,
      tool: newBase.tool,
      timestamp: newBase.timestamp,
      branches: newBase.branches,
    };
  }
}

/**
 * Helper to merge current UI state into a historical snapshot.
 * This ensures Undo/Redo doesn't change things like tool, colors, or zoom.
 */
function mergeUIState(snapshot: ProjectState, current: ProjectState): ProjectState {
    const merged = { ...snapshot };
    
    // Preserve UI fields from the current state
    UI_FIELDS.forEach(field => {
        (merged as any)[field] = current[field];
    });

    // Attempt to preserve current selection in timeline if still valid
    const hasLayer = snapshot.layers.some(l => l.id === current.activeLayerId);
    if (hasLayer) {
        merged.activeLayerId = current.activeLayerId;
        merged.selectedLayerIds = current.selectedLayerIds.filter(id => 
            snapshot.layers.some(l => l.id === id)
        );
        if (merged.selectedLayerIds.length === 0) merged.selectedLayerIds = [merged.activeLayerId];
    }

    const hasFrame = snapshot.frames.length > current.activeFrameIndex;
    if (hasFrame) {
        merged.activeFrameIndex = current.activeFrameIndex;
        merged.selectedFrameIndices = current.selectedFrameIndices.filter(i => i < snapshot.frames.length);
        if (merged.selectedFrameIndices.length === 0) merged.selectedFrameIndices = [merged.activeFrameIndex];
    }

    return merged;
}

const EMPTY_HISTORY: HistoryEntry[] = [];
const EMPTY_SNAPSHOTS: HistorySnapshot[] = [];
const FALLBACK_INSTANCE: ProjectInstance = {
  data: INITIAL_STATE,
  history: EMPTY_HISTORY,
  historyIndex: 0,
  lastSavedHistoryIndex: 0,
  snapshots: EMPTY_SNAPSHOTS,
};

export function useProject() {
  const [projectStore, setProjectStore] = useState<{ projects: ProjectInstance[]; tabs: ProjectTabItem[] }>({
    projects: [],
    tabs: [],
  });
  const projects = projectStore.projects;
  const tabs = projectStore.tabs;

  const setProjects = (updater: (prev: ProjectInstance[]) => ProjectInstance[]) => {
    setProjectStore(prevStore => {
      const rawNext = updater(prevStore.projects);
      if (rawNext === prevStore.projects) return prevStore;
      let nextProjects = rawNext;
      if (rawNext.length > 1) {
        const seen = new Set<string>();
        let hasDup = false;
        for (let i = 0; i < rawNext.length; i++) {
          const id = rawNext[i].data.id;
          if (seen.has(id)) {
            hasDup = true;
            break;
          }
          seen.add(id);
        }
        if (hasDup) {
          seen.clear();
          nextProjects = rawNext.filter(p => {
            if (seen.has(p.data.id)) return false;
            seen.add(p.data.id);
            return true;
          });
        }
      }
      return {
        projects: nextProjects,
        tabs: deriveProjectTabs(nextProjects, prevStore.tabs),
      };
    });
  };

  const [activeProjectId, setActiveProjectId] = useState<string>('home');
  const [recentProjects, setRecentProjects] = useState<RecentProject[]>([]);
  const clipboardRef = useRef<{
    width: number;
    height: number;
    originX: number;
    originY: number;
    pixels: Uint32Array;
    mask: Uint8Array;
    colorMode: ColorMode;
    palette: string[];
  } | null>(null);

  // Load recents from IndexedDB on mount
  useEffect(() => {
    let isMounted = true;
    getRecentProjects()
      .then(recents => {
        if (isMounted) {
          const seen = new Set<string>();
          const uniqueRecents = recents.filter(r => {
            if (seen.has(r.id)) return false;
            seen.add(r.id);
            return true;
          });
          setRecentProjects(uniqueRecents);
        }
      })
      .catch(e => {
        console.warn("Failed to load recents from IndexedDB", e);
      });

    // Clean up legacy localStorage item if present
    try {
      localStorage.removeItem('pixel-forge-recents');
    } catch {
      // ignore
    }

    return () => {
      isMounted = false;
    };
  }, []);

  // Track the last persisted (or untouched-import) document snapshot per project ID
  // to avoid redundant auto-saves on open, tab switch, or clean close.
  const persistedDocsRef = useRef<Map<string, PersistedDocSignature>>(new Map());
  const hydrationCancelsRef = useRef<Map<string, () => void>>(new Map());

  useEffect(() => {
    return () => {
      hydrationCancelsRef.current.forEach((cancel) => cancel());
      hydrationCancelsRef.current.clear();
    };
  }, []);

  const addToRecents = (project: ProjectState) => {
    const sig = makeDocSignature(project);
    persistedDocsRef.current.set(project.id, sig);
    // Asynchronously encode to compressed .aseprite binary & store in IndexedDB
    saveRecentProject(project)
      .then(newEntry => {
        setRecentProjects(prev => {
          const filtered = prev.filter(p => p.id !== newEntry.id && p.title !== newEntry.title);
          return [newEntry, ...filtered].slice(0, 10);
        });
      })
      .catch(err => {
        console.warn("Failed to save recent project to IndexedDB:", err);
      });
  };

  const pendingRecentLoadsRef = useRef<Set<string>>(new Set());

  const loadRecentProject = async (recent: RecentProject) => {
    // Check if already open by ID
    const existing = latestRef.current.projects.find(p => p.data.id === recent.id);
    if (existing) {
      setActiveProjectId(existing.data.id);
      return;
    }

    if (pendingRecentLoadsRef.current.has(recent.id)) {
      return;
    }
    pendingRecentLoadsRef.current.add(recent.id);

    const finishLoad = () => {
      pendingRecentLoadsRef.current.delete(recent.id);
    };

    const initialData: ProjectState | null = recent.data || null;
    try {
      let loadedState: ProjectState | null = initialData;
      if (!loadedState) {
        loadedState = await loadRecentProjectState(recent.id);
      }

      if (!loadedState) {
        console.warn("Could not retrieve project data for:", recent.title);
        finishLoad();
        return;
      }

      const newProjectState: ProjectState = { 
        ...loadedState, 
        selection: null, 
        fileHandle: undefined 
      };
      // Already stored in IndexedDB — skip redundant auto-save until edited
      persistedDocsRef.current.set(newProjectState.id, makeDocSignature(newProjectState));
      markFramesBuffersShared(newProjectState.frames);
      
      setProjects(prev => {
        if (prev.some(p => p.data.id === newProjectState.id)) {
          return prev;
        }
        return [...prev, {
          data: newProjectState,
          history: [{ id: createHistoryId('step'), kind: 'snapshot', state: newProjectState, action: 'Open Recent', timestamp: Date.now() }],
          historyIndex: 0,
          lastSavedHistoryIndex: 0,
          snapshots: [],
        }];
      });
      setActiveProjectId(newProjectState.id);
      finishLoad();
    } catch (e) {
      finishLoad();
      console.error("Failed to load recent project", e);
    }
  };

  const clearRecents = () => {
    setRecentProjects([]);
    clearAllRecents().catch(e => console.warn("Failed to clear recents from IndexedDB", e));
  };

  const activeIndex = projects.findIndex(p => p.data.id === activeProjectId);
  const activeInstance = activeIndex >= 0 ? projects[activeIndex] : FALLBACK_INSTANCE;
  const state = activeInstance.data;

  // Keep latest active saveable project and mutable refs synced in useLayoutEffect
  // so all action callbacks remain permanently referentially stable for React Compiler.
  const activeProjectRef = useRef<ProjectState | null>(null);
  const celClipboardRef = useRef<Array<{
    rowOffset: number;
    frameOffset: number;
    pixels: PixelGrid | null;
  }> | null>(null);
  const [hasCelClipboard, setHasCelClipboard] = useState(false);
  const [historySettings, setHistorySettings] = useState<HistorySettings>(() => loadHistorySettings());
  const [comparingSnapshotId, setComparingSnapshotId] = useState<string | null>(null);
  const historySettingsRef = useRef<HistorySettings>(historySettings);
  const comparingSnapshotRef = useRef<string | null>(comparingSnapshotId);
  const latestRef = useRef({
    state,
    activeProjectId,
    projects,
    activeInstance,
  });
  const isSaveableProject =
    activeProjectId !== 'home' &&
    activeIndex >= 0 &&
    Boolean(state?.id) &&
    state.id !== 'default';
  useLayoutEffect(() => {
    activeProjectRef.current = isSaveableProject ? state : null;
    historySettingsRef.current = historySettings;
    comparingSnapshotRef.current = comparingSnapshotId;
    latestRef.current = {
      state,
      activeProjectId,
      projects,
      activeInstance,
    };
  });

  useEffect(() => {
    if (comparingSnapshotRef.current !== null) {
      setComparingSnapshotId(null);
    }
  }, [activeProjectId]);

  // Auto-save active project changes to IndexedDB (adaptive debounce) only when actual document
  // content or metadata differs from the last persisted snapshot.
  useEffect(() => {
    if (!isSaveableProject) return;
    const scheduledProjectId = state.id;
    const curSig = makeDocSignature(state);
    const lastSig = persistedDocsRef.current.get(scheduledProjectId);
    if (lastSig && isSameDocSignature(lastSig, curSig)) {
      return;
    }

    const totalPixels = state.width * state.height;
    const delayMs = totalPixels > 2_000_000 ? 5000 : totalPixels > 500_000 ? 3000 : 1500;

    const timer = setTimeout(() => {
      const latestProject = activeProjectRef.current;
      if (!latestProject || latestProject.id !== scheduledProjectId) return;
      const latestSig = makeDocSignature(latestProject);
      const prevPersisted = persistedDocsRef.current.get(scheduledProjectId);
      if (prevPersisted && isSameDocSignature(prevPersisted, latestSig)) return;

      persistedDocsRef.current.set(scheduledProjectId, latestSig);
      saveRecentProject(latestProject)
        .then(newEntry => {
          setRecentProjects(prev => {
            const filtered = prev.filter(p => p.id !== newEntry.id);
            return [newEntry, ...filtered].slice(0, 10);
          });
        })
        .catch(err => {
          console.warn("Auto-saving recent project to IndexedDB failed:", err);
        });
    }, delayMs);

    return () => clearTimeout(timer);
  }, [
    isSaveableProject,
    activeProjectId,
    state.id,
    state.title,
    state.width,
    state.height,
    state.colorMode,
    state.frames,
    state.layers,
    state.palette,
    state.paletteLibrary,
    state.paletteNames,
    state.tags,
    state.slices,
    state.tilesets,
    state.externalFiles,
    state.colorProfile,
    state.transparentIndex,
    state.grid,
    state.guides,
    state.pixelRatio,
    state.userData,
  ]);

  // Save on window unload/hide so last-second unsaved work is never lost.
  // Skip already-persisted documents and very large canvases (>1MP) during unload.
  useEffect(() => {
    const handleBeforeUnload = () => {
      const currentProject = activeProjectRef.current;
      if (
        currentProject &&
        currentProject.id &&
        currentProject.id !== 'default' &&
        currentProject.width * currentProject.height <= 1_000_000
      ) {
        const curSig = makeDocSignature(currentProject);
        const prevSig = persistedDocsRef.current.get(currentProject.id);
        if (!prevSig || !isSameDocSignature(prevSig, curSig)) {
          persistedDocsRef.current.set(currentProject.id, curSig);
          saveRecentProject(currentProject).catch(() => {});
        }
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
    };
  }, []);

  // Per-project visibility snapshot for Alt+Click layer soloing/un-soloing
  const soloSnapshotRef = useRef<
    Map<string, { targetId: string; prevVisibility: Record<string, boolean> }>
  >(new Map());
  const [soloTargetIds, setSoloTargetIds] = useState<Record<string, string>>({});
  const setProjectSoloTarget = (projectId: string, targetId: string | null) => {
    setSoloTargetIds((prev) => {
      if (targetId === null) {
        if (!(projectId in prev)) return prev;
        const next = { ...prev };
        delete next[projectId];
        return next;
      }
      if (prev[projectId] === targetId) return prev;
      return { ...prev, [projectId]: targetId };
    });
  };
  const layerSelectionAnchorRef = useRef<Map<string, string>>(new Map());
  const quickOpacityBufferRef = useRef<QuickOpacityBuffer | null>(null);

  const createProject = (config?: {
    width: number;
    height: number;
    colorMode: ColorMode;
    title?: string;
    paletteId?: string;
    backgroundColor?: string | null;
    pixelRatio?: { width: number; height: number };
    grid?: { x: number; y: number; width: number; height: number };
  }) => {
    const w = clampCanvasDim(config?.width ?? INITIAL_STATE.width, INITIAL_STATE.width);
    const h = clampCanvasDim(config?.height ?? INITIAL_STATE.height, INITIAL_STATE.height);
    const mode = config?.colorMode ?? INITIAL_STATE.colorMode;
    const title =
      config?.title?.trim() ||
      getNextUntitledTitle(latestRef.current.projects.map(p => p.data.title));
    const chosenPalette = config?.paletteId
      ? INITIAL_STATE.paletteLibrary.find(p => p.id === config.paletteId)
      : undefined;
    const paletteColors = chosenPalette ? chosenPalette.colors : INITIAL_STATE.palette;

    const layerData: Record<string, PixelGrid> = {};
    if (config?.backgroundColor) {
      const fillPixel = resolveColorToPixel(config.backgroundColor, mode, paletteColors);
      if (fillPixel !== EMPTY_PIXEL) {
        const bgGrid = createPixelGrid(w * h);
        bgGrid.fill(fillPixel);
        layerData['layer-1'] = bgGrid;
      }
    }

    const id = `project-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const newProject: ProjectState = {
      ...INITIAL_STATE,
      id,
      title,
      width: w,
      height: h,
      colorMode: mode,
      palette: paletteColors,
      activePaletteId: chosenPalette ? chosenPalette.id : INITIAL_STATE.activePaletteId,
      primaryColor: chosenPalette ? (chosenPalette.colors[chosenPalette.colors.length - 1] || '#ffffff') : INITIAL_STATE.primaryColor,
      secondaryColor: chosenPalette ? (chosenPalette.colors[0] || '#000000') : INITIAL_STATE.secondaryColor,
      layers: [{ id: 'layer-1', name: 'Layer 1', visible: true, locked: false, opacity: 100, blendMode: 'normal', isBackground: Boolean(config?.backgroundColor) || undefined }],
      selectedLayerIds: ['layer-1'],
      frames: [{ id: 'frame-1', layerData }],
      selectedFrameIndices: [0],
      pixelRatio: config?.pixelRatio ?? INITIAL_STATE.pixelRatio,
      grid: config?.grid ?? INITIAL_STATE.grid,
      zoom: computeInitialZoom(w, h, 64),
    };
    
    const initialEntry: HistoryEntry = {
        id: createHistoryId('step'),
        kind: 'snapshot',
        state: newProject,
        action: 'New Project',
        timestamp: Date.now()
    };

    setProjects(prev => [...prev, {
      data: newProject,
      history: [initialEntry],
      historyIndex: 0,
      lastSavedHistoryIndex: 0,
      snapshots: [],
    }]);
    setActiveProjectId(id);
    addToRecents(newProject);
  };

  const loadProjectFromFile = async (file: File, handle?: FileSystemFileHandle): Promise<boolean> => {
    try {
      const newState = await loadAndNormalizeProjectFile(file, handle);

      // For large imports (>2MP, e.g. 4K photos), skip background IndexedDB auto-save
      // until the user actually edits the document.
      if (newState.width * newState.height > 2_000_000) {
        persistedDocsRef.current.set(newState.id, makeDocSignature(newState));
      }
      markFramesBuffersShared(newState.frames);

      setProjects(prev => [...prev, {
        data: newState,
        history: [{ id: createHistoryId('step'), kind: 'snapshot', state: newState, action: 'Import File', timestamp: Date.now() }],
        historyIndex: 0,
        lastSavedHistoryIndex: 0,
        snapshots: [],
      }]);
      setActiveProjectId(newState.id);

      // Register immediate sync-fallback callback AND schedule off-main-thread idle worker
      // hydration (~250ms after open) so 4K photos display immediately via GPU ImageBitmap
      // while avoiding a synchronous 150-400ms GPU->CPU readback freeze on the user's first click.
      const cancelHydration = scheduleBackgroundProjectHydration(newState, (frameIndex, layerId, placeholder, hydrated) => {
        markFramesBuffersShared([{ layerData: { [layerId]: hydrated } }]);
        setProjects(prev => prev.map(p => {
          if (p.data.id !== newState.id) return p;

          let dataChanged = false;
          let nextData = p.data;
          const targetFrame = p.data.frames[frameIndex];
          if (targetFrame && targetFrame.layerData[layerId] === placeholder) {
            const nextFrames = p.data.frames.map((f, idx) =>
              idx !== frameIndex
                ? f
                : { ...f, layerData: { ...f.layerData, [layerId]: hydrated } }
            );
            nextData = { ...p.data, frames: nextFrames };
            dataChanged = true;
          }

          let historyChanged = false;
          const nextHistory = p.history.map(entry => {
            if (entry.kind !== 'snapshot' || !entry.state) return entry;
            const snapFrame = entry.state.frames[frameIndex];
            if (!snapFrame || snapFrame.layerData[layerId] !== placeholder) return entry;
            historyChanged = true;
            const nextSnapFrames = entry.state.frames.map((f, idx) =>
              idx !== frameIndex
                ? f
                : { ...f, layerData: { ...f.layerData, [layerId]: hydrated } }
            );
            return {
              ...entry,
              state: { ...entry.state, frames: nextSnapFrames },
            };
          });

          if (!dataChanged && !historyChanged) return p;

          // Keep persistedDocsRef in sync so background/on-demand hydration never triggers a spurious autosave
          if (dataChanged) {
            const prevPersisted = persistedDocsRef.current.get(newState.id);
            if (prevPersisted && isSameDocSignature(prevPersisted, makeDocSignature(p.data))) {
              persistedDocsRef.current.set(newState.id, makeDocSignature(nextData));
            }
          }

          return {
            ...p,
            data: nextData,
            history: historyChanged ? nextHistory : p.history,
          };
        }));
      });
      hydrationCancelsRef.current.set(newState.id, cancelHydration);

      return true;
    } catch (e) {
      console.error(e);
      return false;
    }
  };

  const updateState = (
      updater: ProjectStateUpdater,
      historyConfig?: { action: string; tool?: ToolType; patch?: PixelHistoryPatch }
  ) => {
    const curActiveId = latestRef.current.activeProjectId;
    if (curActiveId === 'home') return;

    setProjects(prev => prev.map(p => {
      if (p.data.id !== curActiveId) return p;

      const newState = typeof updater === 'function' ? updater(p.data) : updater;
      if (newState === p.data && !historyConfig) return p;

      const reconciledState = reconcileToolSettingsTransition(p.data, newState);
      const cleanSelection = SelectionMask.fromAny(
        reconciledState.selection,
        reconciledState.width,
        reconciledState.height
      );
      const sanitizedState = reconciledState.selection === cleanSelection
        ? reconciledState
        : { ...reconciledState, selection: cleanSelection };

      let newHistory = p.history;
      let newIndex = p.historyIndex;
      let newLastSavedIndex = p.lastSavedHistoryIndex;

      if (historyConfig) {
        if (comparingSnapshotRef.current !== null) {
          setComparingSnapshotId(null);
        }
        const { maxEntries, branchingEnabled } = historySettingsRef.current;

        if (p.historyIndex < p.history.length - 1) {
          if (branchingEnabled) {
            const archived = archiveFutureAsBranch(
              p.history,
              p.historyIndex,
              p.lastSavedHistoryIndex
            );
            newHistory = archived.history;
            newLastSavedIndex = archived.lastSavedHistoryIndex;
          } else {
            newHistory = p.history.slice(0, p.historyIndex + 1);
            if (newLastSavedIndex > p.historyIndex) {
              newLastSavedIndex = -1;
            }
          }
        } else {
          newHistory = p.history.slice(0, p.historyIndex + 1);
        }

        if (historyConfig.patch && historyConfig.patch.layers.length > 0 && newHistory.length > 0) {
          newHistory.push({
            id: createHistoryId('step'),
            kind: 'pixel-patch',
            patch: historyConfig.patch,
            action: historyConfig.action,
            tool: historyConfig.tool,
            timestamp: Date.now(),
          });
        } else {
          markFramesBuffersShared(sanitizedState.frames);
          newHistory.push({
            id: createHistoryId('step'),
            kind: 'snapshot',
            state: sanitizedState,
            action: historyConfig.action,
            tool: historyConfig.tool,
            timestamp: Date.now(),
          });
        }

        while (
          newHistory.length > maxEntries ||
          (newHistory.length > 2 && estimateHistoryBytes(newHistory, p.snapshots) > MAX_HISTORY_BYTES)
        ) {
          shiftHistoryBase(newHistory);
          if (newLastSavedIndex >= 0) {
            newLastSavedIndex--;
          }
        }
        newIndex = newHistory.length - 1;
      }

      return {
        data: sanitizedState,
        history: newHistory,
        historyIndex: newIndex,
        lastSavedHistoryIndex: newLastSavedIndex,
        snapshots: p.snapshots,
      };
    }));
  };

  const markSaved = () => {
      const curActiveId = latestRef.current.activeProjectId;
      setProjects(prev => prev.map(p => {
          if (p.data.id === curActiveId) {
              return { ...p, lastSavedHistoryIndex: p.historyIndex };
          }
          return p;
      }));
  };

  const saveProjectAs = async () => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);

    const isInIframe = window.self !== window.top;

    const performFallbackDownload = async () => {
      const aseBytes = await encodeAsepriteAsync(state);
      const blob = new Blob([aseBytes.buffer as ArrayBuffer], { type: 'image/x-aseprite' });
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      const titleName = (state.title || 'pixel-art').replace(/\s+/g, '_');
      link.download = titleName.toLowerCase().endsWith('.aseprite') || titleName.toLowerCase().endsWith('.ase')
        ? titleName
        : `${titleName}.aseprite`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(href);
    };

    if (isInIframe || typeof (window as any).showSaveFilePicker !== 'function') {
      await performFallbackDownload();
      return;
    }

    const suggestedName = state.title
      ? (state.title.endsWith('.aseprite') ? state.title : `${state.title}.aseprite`)
      : 'pixel-art.aseprite';

    try {
        const options = {
            suggestedName,
            types: [
                {
                    description: 'Aseprite File (*.aseprite, *.ase)',
                    accept: { 'image/x-aseprite': ['.aseprite', '.ase'] }
                },
                {
                    description: 'PNG Image (*.png)',
                    accept: { 'image/png': ['.png'] }
                }
            ]
        };

        // @ts-ignore
        const handle = await window.showSaveFilePicker(options);
        const name = handle.name.toLowerCase();
        
        if (name.endsWith('.png')) {
             const blob = await renderActiveFramePngBlob(state);
             
             const writable = await handle.createWritable();
             await writable.write(blob);
             await writable.close();
             
             const newState = { ...state, title: handle.name, fileHandle: handle };
             updateState(newState, { action: 'Save As PNG' });
             markSaved();
             addToRecents(newState);
        } else {
             const aseBytes = await encodeAsepriteAsync(state);
             const writable = await handle.createWritable();
             await writable.write(aseBytes.buffer as ArrayBuffer);
             await writable.close();

             const newState = { ...state, title: handle.name, fileHandle: handle };
             updateState(newState, { action: 'Save As' });
             markSaved();
             addToRecents(newState);
        }
        
    } catch (e) {
         if ((e as Error).name === 'AbortError') {
             return;
         }
         console.warn("showSaveFilePicker failed or restricted, falling back to standard download", e);
         await performFallbackDownload();
    }
  };

  const markProjectSaved = (projectId: string) => {
    setProjects(prev =>
      prev.map(p =>
        p.data.id === projectId ? { ...p, lastSavedHistoryIndex: p.historyIndex } : p
      )
    );
  };

  const finalizeClosedProjects = (closedList: ProjectInstance[]) => {
    if (closedList.length === 0) return;
    closedList.forEach(proj => {
      const id = proj.data.id;
      if (id !== 'default') {
        const prevSig = persistedDocsRef.current.get(id);
        const curSig = makeDocSignature(proj.data);
        if (!prevSig || !isSameDocSignature(prevSig, curSig)) {
          saveRecentProject(proj.data)
            .then(newEntry => {
              setRecentProjects(prev => {
                const filtered = prev.filter(p => p.id !== newEntry.id);
                return [newEntry, ...filtered].slice(0, 10);
              });
            })
            .catch(console.warn);
        } else {
          releasePendingProjectBitmaps(proj.data);
        }
      }
      const cancelHydration = hydrationCancelsRef.current.get(id);
      if (cancelHydration) {
        cancelHydration();
        hydrationCancelsRef.current.delete(id);
      }
      persistedDocsRef.current.delete(id);
    });
    releaseScratchRenderBuffers();
  };

  const saveProject = async (targetProjectId?: string) => {
    const { activeProjectId, projects } = latestRef.current;
    const resolvedId = targetProjectId ?? activeProjectId;
    if (resolvedId === 'home') return;
    const targetInst = projects.find(p => p.data.id === resolvedId);
    if (!targetInst) return;
    const rawState = targetInst.data;

    if (!rawState.fileHandle) {
      if (resolvedId !== activeProjectId) {
        setActiveProjectId(resolvedId);
        // Perform Save As against the resolved project's state directly so it never saves the previous tab.
        const hydrated = ensureProjectHydrated(rawState);
        const aseBytes = await encodeAsepriteAsync(hydrated);
        const blob = new Blob([aseBytes.buffer as ArrayBuffer], { type: 'image/x-aseprite' });
        const href = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = href;
        const titleName = (hydrated.title || 'pixel-art').replace(/\s+/g, '_');
        link.download =
          titleName.toLowerCase().endsWith('.aseprite') || titleName.toLowerCase().endsWith('.ase')
            ? titleName
            : `${titleName}.aseprite`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(href);
        markProjectSaved(resolvedId);
        toast.success(`Downloaded ${link.download}`);
        return;
      }
      await saveProjectAs();
      return;
    }

    const state = ensureProjectHydrated(rawState);
    addToRecents(state);

    const fileHandle = state.fileHandle!;
    const name = fileHandle.name.toLowerCase();
    const isImageFile = name.endsWith('.png') || name.endsWith('.jpg') || name.endsWith('.jpeg');
    const isProjectFile = name.endsWith('.aseprite') || name.endsWith('.ase') || name.endsWith('.json');

    try {
      if (isImageFile) {
        const blob = await renderActiveFramePngBlob(state);
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        markProjectSaved(resolvedId);
        toast.success(`Saved ${fileHandle.name}`);
        return;
      }

      if (isProjectFile) {
        const aseBytes = await encodeAsepriteAsync(state);
        const writable = await fileHandle.createWritable();
        await writable.write(aseBytes.buffer as ArrayBuffer);
        await writable.close();
        markProjectSaved(resolvedId);
        toast.success(`Saved ${fileHandle.name}`);
        return;
      }
      if (resolvedId === activeProjectId) {
        await saveProjectAs();
      }
    } catch (e) {
      console.error('Save failed', e);
      toast.error('Failed to save project.');
    }
  };

  const closeProject = (id: string) => {
    const { projects, activeProjectId } = latestRef.current;
    const projToClose = projects.find(p => p.data.id === id);
    if (!projToClose) return;
    finalizeClosedProjects([projToClose]);

    let nextActiveId = activeProjectId;
    if (activeProjectId === id) {
      const idx = projects.findIndex(p => p.data.id === id);
      const remaining = projects.filter(p => p.data.id !== id);
      if (remaining.length > 0) {
        const newIdx = Math.max(0, idx - 1);
        nextActiveId = remaining[newIdx].data.id;
      } else {
        nextActiveId = 'home';
      }
    }
    setProjects(prev => prev.filter(p => p.data.id !== id));
    setActiveProjectId(nextActiveId);
  };

  const closeOtherProjects = (keepId: string) => {
    const { projects, activeProjectId } = latestRef.current;
    const toClose = projects.filter(p => p.data.id !== keepId && !p.pinned);
    if (toClose.length === 0) return;
    const toCloseIds = new Set(toClose.map(p => p.data.id));
    finalizeClosedProjects(toClose);
    setProjects(prev => prev.filter(p => !toCloseIds.has(p.data.id)));
    if (toCloseIds.has(activeProjectId) || activeProjectId === 'home') {
      setActiveProjectId(keepId);
    }
  };

  const closeProjectsToRight = (anchorId: string) => {
    const { projects, activeProjectId } = latestRef.current;
    const anchorIdx = projects.findIndex(p => p.data.id === anchorId);
    if (anchorIdx === -1 || anchorIdx >= projects.length - 1) return;
    const toClose = projects.slice(anchorIdx + 1).filter(p => !p.pinned);
    if (toClose.length === 0) return;
    const toCloseIds = new Set(toClose.map(p => p.data.id));
    finalizeClosedProjects(toClose);
    setProjects(prev => prev.filter(p => !toCloseIds.has(p.data.id)));
    if (toCloseIds.has(activeProjectId)) {
      setActiveProjectId(anchorId);
    }
  };

  const closeSavedProjects = () => {
    const { projects, activeProjectId } = latestRef.current;
    const toClose = projects.filter(p => !p.pinned && p.historyIndex === p.lastSavedHistoryIndex);
    if (toClose.length === 0) return;
    const toCloseIds = new Set(toClose.map(p => p.data.id));
    const remaining = projects.filter(p => !toCloseIds.has(p.data.id));
    finalizeClosedProjects(toClose);
    setProjects(prev => prev.filter(p => !toCloseIds.has(p.data.id)));
    if (toCloseIds.has(activeProjectId)) {
      setActiveProjectId(remaining.length > 0 ? remaining[remaining.length - 1].data.id : 'home');
    }
  };

  const closeAllProjects = () => {
    const { projects, activeProjectId } = latestRef.current;
    const toClose = projects.filter(p => !p.pinned);
    if (toClose.length === 0) return;
    const toCloseIds = new Set(toClose.map(p => p.data.id));
    const remaining = projects.filter(p => !toCloseIds.has(p.data.id));
    finalizeClosedProjects(toClose);
    setProjects(prev => prev.filter(p => !toCloseIds.has(p.data.id)));
    if (remaining.length === 0) {
      setActiveProjectId('home');
    } else if (toCloseIds.has(activeProjectId)) {
      setActiveProjectId(remaining[0].data.id);
    }
  };

  const duplicateProject = (sourceId: string) => {
    const { projects } = latestRef.current;
    const sourceIdx = projects.findIndex(p => p.data.id === sourceId);
    if (sourceIdx === -1) return;
    const source = projects[sourceIdx];
    markFramesBuffersShared(source.data.frames);

    const newId = `project-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const nextTitle = getDuplicateTitle(
      source.data.title,
      projects.map(p => p.data.title)
    );
    const clonedData: ProjectState = {
      ...source.data,
      id: newId,
      title: nextTitle,
      fileHandle: undefined,
      frames: source.data.frames.map(f => ({
        ...f,
        layerData: { ...f.layerData },
      })),
      layers: source.data.layers.map(l => ({ ...l })),
      palette: [...source.data.palette],
      tags: source.data.tags ? source.data.tags.map(t => ({ ...t })) : undefined,
      slices: source.data.slices ? source.data.slices.map(s => ({ ...s, keys: s.keys.map(k => ({ ...k })) })) : undefined,
      guides: source.data.guides ? source.data.guides.map(g => ({ ...g })) : undefined,
    };

    const initialEntry: HistoryEntry = {
      id: createHistoryId('step'),
      kind: 'snapshot',
      state: clonedData,
      action: 'Duplicate Document',
      timestamp: Date.now(),
    };

    const clonedInstance: ProjectInstance = {
      data: clonedData,
      history: [initialEntry],
      historyIndex: 0,
      lastSavedHistoryIndex: -1,
      snapshots: [],
      pinned: false,
    };

    setProjects(prev => {
      const idx = prev.findIndex(p => p.data.id === sourceId);
      const next = prev.slice();
      const insertAt = idx === -1 ? next.length : Math.max(next.filter(p => p.pinned).length, idx + 1);
      next.splice(insertAt, 0, clonedInstance);
      return next;
    });
    setActiveProjectId(newId);
    toast.success(`Duplicated as "${nextTitle}"`);
  };

  const renameProject = (id: string, nextTitle: string) => {
    const trimmed = nextTitle.trim();
    if (!trimmed) return;
    setProjects(prev =>
      prev.map(p => {
        if (p.data.id !== id || p.data.title === trimmed) return p;
        return {
          ...p,
          data: {
            ...p.data,
            title: trimmed,
          },
        };
      })
    );
  };

  const togglePinProject = (id: string) => {
    setProjects(prev => {
      const next = prev.map(p =>
        p.data.id === id ? { ...p, pinned: !p.pinned } : p
      );
      return partitionPinnedTabs(
        next.map(p => ({ ...p, id: p.data.id, isPinned: Boolean(p.pinned) }))
      ).map(({ id: _id, isPinned: _isPinned, ...rest }) => rest as ProjectInstance);
    });
  };

  const reorderProjects = (fromId: string, targetIndex: number) => {
    setProjects(prev => {
      const meta = prev.map(p => ({ id: p.data.id, isPinned: Boolean(p.pinned) }));
      const reorderedMeta = reorderTabsWithPins(meta, fromId, targetIndex);
      let changed = false;
      for (let i = 0; i < reorderedMeta.length; i++) {
        if (reorderedMeta[i].id !== meta[i].id) {
          changed = true;
          break;
        }
      }
      if (!changed) return prev;
      const byId = new Map(prev.map(p => [p.data.id, p]));
      return reorderedMeta.map(m => byId.get(m.id)!);
    });
  };

  const switchTab = (direction: 'next' | 'prev') => {
    const { projects, activeProjectId } = latestRef.current;
    if (projects.length === 0) return;
    if (activeProjectId === 'home') {
      setActiveProjectId(
        direction === 'next' ? projects[0].data.id : projects[projects.length - 1].data.id
      );
      return;
    }
    const idx = projects.findIndex(p => p.data.id === activeProjectId);
    if (idx === -1) return;
    let newIdx = direction === 'next' ? idx + 1 : idx - 1;
    if (newIdx >= projects.length) newIdx = 0;
    if (newIdx < 0) newIdx = projects.length - 1;
    setActiveProjectId(projects[newIdx].data.id);
  };

  const switchTabByIndex = (tabIndex: number) => {
    const { projects } = latestRef.current;
    if (projects.length === 0) return;
    const target = tabIndex < 0 ? projects[projects.length - 1] : projects[tabIndex];
    if (target) {
      setActiveProjectId(target.data.id);
    }
  };

  const moveActiveTab = (delta: -1 | 1) => {
    const { projects, activeProjectId } = latestRef.current;
    const idx = projects.findIndex(p => p.data.id === activeProjectId);
    if (idx === -1) return;
    reorderProjects(activeProjectId, idx + delta);
  };

  const undo = () => {
    const curActiveId = latestRef.current.activeProjectId;
    if (curActiveId === 'home') return;
    if (comparingSnapshotRef.current !== null) {
      setComparingSnapshotId(null);
    }
    setProjects(prev => prev.map(p => {
        if (p.data.id !== curActiveId) return p;
        if (p.historyIndex > 0) {
            const newIndex = p.historyIndex - 1;
            const curEntry = p.history[p.historyIndex];
            const prevEntry = p.history[newIndex];

            let nextData: ProjectState | null = null;
            if (prevEntry.kind === 'snapshot' && prevEntry.state) {
              const hydratedSnap = ensureProjectHydrated(prevEntry.state);
              markFramesBuffersShared(hydratedSnap.frames);
              // Attach dirty-rect lineage when undoing a pixel-patch back onto a snapshot so Canvas skips 33 MB upload
              if (curEntry.kind === 'pixel-patch' && curEntry.patch) {
                const fIdx = curEntry.patch.frameIndex;
                const curFrame = p.data.frames[fIdx];
                const snapFrame = hydratedSnap.frames[fIdx];
                if (curFrame && snapFrame) {
                  for (let i = 0; i < curEntry.patch.layers.length; i++) {
                    const lp = curEntry.patch.layers[i];
                    const snapGrid = snapFrame.layerData[lp.layerId];
                    const curGrid = curFrame.layerData[lp.layerId];
                    if (snapGrid && curGrid) {
                      markPixelGridDelta(snapGrid, curGrid, {
                        x: lp.x,
                        y: lp.y,
                        w: lp.w,
                        h: lp.h,
                      });
                    }
                  }
                }
              }
              nextData = mergeUIState(hydratedSnap, p.data);
            } else if (curEntry.kind === 'pixel-patch' && curEntry.patch) {
              nextData = applyPixelHistoryPatch(p.data, curEntry.patch, 'before', true);
            } else {
              const materialized = materializeHistoryState(p.history, newIndex);
              if (materialized) {
                nextData = mergeUIState(materialized, p.data);
              }
            }

            if (!nextData) return p;
            return { 
                ...p, 
                data: nextData, 
                historyIndex: newIndex 
            };
        }
        return p;
    }));
  };

  const redo = () => {
     const curActiveId = latestRef.current.activeProjectId;
     if (curActiveId === 'home') return;
     if (comparingSnapshotRef.current !== null) {
       setComparingSnapshotId(null);
     }
     setProjects(prev => prev.map(p => {
        if (p.data.id !== curActiveId) return p;
        if (p.historyIndex < p.history.length - 1) {
            const newIndex = p.historyIndex + 1;
            const nextEntry = p.history[newIndex];

            let nextData: ProjectState | null = null;
            if (nextEntry.kind === 'snapshot' && nextEntry.state) {
              markFramesBuffersShared(nextEntry.state.frames);
              nextData = mergeUIState(nextEntry.state, p.data);
            } else if (nextEntry.kind === 'pixel-patch' && nextEntry.patch) {
              nextData = applyPixelHistoryPatch(p.data, nextEntry.patch, 'after', true);
            } else {
              const materialized = materializeHistoryState(p.history, newIndex);
              if (materialized) {
                nextData = mergeUIState(materialized, p.data);
              }
            }

            if (!nextData) return p;
            return { 
                ...p, 
                data: nextData, 
                historyIndex: newIndex 
            };
        }
        return p;
    }));
  };

  const jumpToHistory = (index: number) => {
    const curActiveId = latestRef.current.activeProjectId;
    if (curActiveId === 'home') return;
    if (comparingSnapshotRef.current !== null) {
      setComparingSnapshotId(null);
    }
    setProjects(prev => prev.map(p => {
      if (p.data.id !== curActiveId) return p;
      if (index >= 0 && index < p.history.length) {
        if (index === p.historyIndex && comparingSnapshotRef.current === null) return p;

        let nextData: ProjectState | null = null;
        const targetEntry = p.history[index];
        if (targetEntry.kind === 'snapshot' && targetEntry.state) {
          const hydrated = ensureProjectHydrated(targetEntry.state);
          markFramesBuffersShared(hydrated.frames);
          nextData = mergeUIState(hydrated, p.data);
        } else if (index === p.historyIndex - 1 && p.history[p.historyIndex].kind === 'pixel-patch' && p.history[p.historyIndex].patch) {
          nextData = applyPixelHistoryPatch(p.data, p.history[p.historyIndex].patch!, 'before', true);
        } else if (index === p.historyIndex + 1 && targetEntry.kind === 'pixel-patch' && targetEntry.patch) {
          nextData = applyPixelHistoryPatch(p.data, targetEntry.patch, 'after', true);
        } else {
          const materialized = materializeHistoryState(p.history, index);
          if (materialized) {
            nextData = mergeUIState(materialized, p.data);
          }
        }

        if (!nextData) return p;
        return { 
            ...p, 
            data: nextData, 
            historyIndex: index 
        };
      }
      return p;
    }));
  };

  const restoreCurrentHistoryState = () => {
    const curActiveId = latestRef.current.activeProjectId;
    if (curActiveId === 'home') return;
    if (comparingSnapshotRef.current !== null) {
      setComparingSnapshotId(null);
    }
    setProjects(prev => prev.map(p => {
      if (p.data.id !== curActiveId) return p;
      const materialized = materializeHistoryState(p.history, p.historyIndex);
      if (!materialized) return p;
      return {
        ...p,
        data: mergeUIState(materialized, p.data),
      };
    }));
  };

  const createSnapshot = (options?: { name?: string; note?: string; fromHistoryIndex?: number }): HistorySnapshot | null => {
    const { activeProjectId: curActiveId, activeInstance: inst } = latestRef.current;
    if (curActiveId === 'home') return null;

    const targetIndex =
      typeof options?.fromHistoryIndex === 'number'
        ? Math.max(0, Math.min(options.fromHistoryIndex, inst.history.length - 1))
        : inst.historyIndex;

    const rawTarget =
      targetIndex === inst.historyIndex && comparingSnapshotRef.current === null
        ? inst.data
        : materializeHistoryState(inst.history, targetIndex);
    if (!rawTarget) return null;

    const hydrated = ensureProjectHydrated(rawTarget);
    markFramesBuffersShared(hydrated.frames);
    const sourceEntry = inst.history[targetIndex];
    const sourceAction = sourceEntry?.action ?? 'Current State';
    const trimmedName = options?.name?.trim();
    const snapshot: HistorySnapshot = {
      id: createHistoryId('snap'),
      name: trimmedName || nextDefaultSnapshotName(inst.snapshots, sourceAction),
      note: options?.note?.trim() || undefined,
      createdAt: Date.now(),
      width: hydrated.width,
      height: hydrated.height,
      layerCount: hydrated.layers.length,
      frameCount: hydrated.frames.length,
      sourceAction,
      sourceStepIndex: targetIndex,
      thumbnailDataUrl: captureSnapshotThumbnail(hydrated, 96),
      state: hydrated,
    };

    setProjects(prev => prev.map(p => {
      if (p.data.id !== curActiveId) return p;
      return {
        ...p,
        snapshots: [...p.snapshots, snapshot],
      };
    }));
    return snapshot;
  };

  const restoreSnapshot = (snapshotId: string) => {
    const curActiveId = latestRef.current.activeProjectId;
    if (curActiveId === 'home') return;
    if (comparingSnapshotRef.current !== null) {
      setComparingSnapshotId(null);
    }
    setProjects(prev => prev.map(p => {
      if (p.data.id !== curActiveId) return p;
      const snap = p.snapshots.find(s => s.id === snapshotId);
      if (!snap) return p;
      const hydrated = ensureProjectHydrated(snap.state);
      markFramesBuffersShared(hydrated.frames);
      const nextData = mergeUIState(hydrated, p.data);
      const { maxEntries, branchingEnabled } = historySettingsRef.current;

      let newHistory = p.history;
      let newLastSavedIndex = p.lastSavedHistoryIndex;
      if (p.historyIndex < p.history.length - 1) {
        if (branchingEnabled) {
          const archived = archiveFutureAsBranch(p.history, p.historyIndex, p.lastSavedHistoryIndex);
          newHistory = archived.history;
          newLastSavedIndex = archived.lastSavedHistoryIndex;
        } else {
          newHistory = p.history.slice(0, p.historyIndex + 1);
          if (newLastSavedIndex > p.historyIndex) newLastSavedIndex = -1;
        }
      } else {
        newHistory = p.history.slice(0, p.historyIndex + 1);
      }

      newHistory.push({
        id: createHistoryId('step'),
        kind: 'snapshot',
        state: hydrated,
        action: `Restore Snapshot: ${snap.name}`,
        timestamp: Date.now(),
      });

      while (
        newHistory.length > maxEntries ||
        (newHistory.length > 2 && estimateHistoryBytes(newHistory, p.snapshots) > MAX_HISTORY_BYTES)
      ) {
        shiftHistoryBase(newHistory);
        if (newLastSavedIndex >= 0) newLastSavedIndex--;
      }

      return {
        ...p,
        data: nextData,
        history: newHistory,
        historyIndex: newHistory.length - 1,
        lastSavedHistoryIndex: newLastSavedIndex,
      };
    }));
  };

  const previewSnapshot = (snapshotId: string | null) => {
    const curActiveId = latestRef.current.activeProjectId;
    if (curActiveId === 'home') return;
    if (snapshotId === null) {
      restoreCurrentHistoryState();
      return;
    }
    setComparingSnapshotId(snapshotId);
    setProjects(prev => prev.map(p => {
      if (p.data.id !== curActiveId) return p;
      const snap = p.snapshots.find(s => s.id === snapshotId);
      if (!snap) return p;
      const hydrated = ensureProjectHydrated(snap.state);
      markFramesBuffersShared(hydrated.frames);
      return {
        ...p,
        data: mergeUIState(hydrated, p.data),
      };
    }));
  };

  const renameSnapshot = (snapshotId: string, name: string, note?: string) => {
    const curActiveId = latestRef.current.activeProjectId;
    const trimmed = name.trim();
    if (curActiveId === 'home' || !trimmed) return;
    setProjects(prev => prev.map(p => {
      if (p.data.id !== curActiveId) return p;
      return {
        ...p,
        snapshots: p.snapshots.map(s =>
          s.id === snapshotId
            ? { ...s, name: trimmed, note: note !== undefined ? (note.trim() || undefined) : s.note }
            : s
        ),
      };
    }));
  };

  const deleteSnapshot = (snapshotId: string) => {
    const curActiveId = latestRef.current.activeProjectId;
    if (curActiveId === 'home') return;
    const wasComparing = comparingSnapshotRef.current === snapshotId;
    if (wasComparing) {
      setComparingSnapshotId(null);
    }
    setProjects(prev => prev.map(p => {
      if (p.data.id !== curActiveId) return p;
      const nextSnapshots = p.snapshots.filter(s => s.id !== snapshotId);
      if (wasComparing) {
        const materialized = materializeHistoryState(p.history, p.historyIndex);
        return {
          ...p,
          data: materialized ? mergeUIState(materialized, p.data) : p.data,
          snapshots: nextSnapshots,
        };
      }
      return { ...p, snapshots: nextSnapshots };
    }));
  };

  const switchHistoryBranch = (forkIndex: number, branchId: string, jumpOffset?: number) => {
    const curActiveId = latestRef.current.activeProjectId;
    if (curActiveId === 'home') return;
    if (comparingSnapshotRef.current !== null) {
      setComparingSnapshotId(null);
    }
    setProjects(prev => prev.map(p => {
      if (p.data.id !== curActiveId) return p;
      const switched = switchHistoryBranchEntries(
        p.history,
        forkIndex,
        branchId,
        p.lastSavedHistoryIndex
      );
      if (!switched) return p;
      const desiredIndex =
        typeof jumpOffset === 'number'
          ? Math.max(forkIndex + 1, Math.min(forkIndex + 1 + jumpOffset, switched.history.length - 1))
          : switched.targetIndex;
      const materialized = materializeHistoryState(switched.history, desiredIndex);
      if (!materialized) return p;
      markFramesBuffersShared(materialized.frames);
      return {
        ...p,
        data: mergeUIState(materialized, p.data),
        history: switched.history,
        historyIndex: desiredIndex,
        lastSavedHistoryIndex: switched.lastSavedHistoryIndex,
      };
    }));
  };

  const deleteHistoryBranch = (forkIndex: number, branchId: string) => {
    const curActiveId = latestRef.current.activeProjectId;
    if (curActiveId === 'home') return;
    setProjects(prev => prev.map(p => {
      if (p.data.id !== curActiveId) return p;
      const nextHistory = deleteHistoryBranchEntry(p.history, forkIndex, branchId);
      if (nextHistory === p.history) return p;
      return { ...p, history: nextHistory };
    }));
  };

  const purgeFutureHistory = (afterIndex?: number) => {
    const curActiveId = latestRef.current.activeProjectId;
    if (curActiveId === 'home') return;
    if (comparingSnapshotRef.current !== null) {
      setComparingSnapshotId(null);
    }
    setProjects(prev => prev.map(p => {
      if (p.data.id !== curActiveId) return p;
      const cutAt = typeof afterIndex === 'number' ? afterIndex : p.historyIndex;
      if (cutAt >= p.history.length - 1) return p;
      const purged = purgeFutureEntries(p.history, cutAt, p.lastSavedHistoryIndex);
      const nextIndex = Math.min(p.historyIndex, purged.history.length - 1);
      const nextData =
        nextIndex !== p.historyIndex
          ? (() => {
              const mat = materializeHistoryState(purged.history, nextIndex);
              return mat ? mergeUIState(mat, p.data) : p.data;
            })()
          : p.data;
      return {
        ...p,
        data: nextData,
        history: purged.history,
        historyIndex: nextIndex,
        lastSavedHistoryIndex: purged.lastSavedHistoryIndex,
      };
    }));
  };

  const clearHistory = () => {
    const curActiveId = latestRef.current.activeProjectId;
    if (curActiveId === 'home') return;
    if (comparingSnapshotRef.current !== null) {
      setComparingSnapshotId(null);
    }
    setProjects(prev => prev.map(p => {
      if (p.data.id !== curActiveId) return p;
      const materialized = materializeHistoryState(p.history, p.historyIndex) ?? p.data;
      const hydrated = ensureProjectHydrated(materialized);
      markFramesBuffersShared(hydrated.frames);
      const isClean = p.historyIndex === p.lastSavedHistoryIndex;
      const baseEntry: HistoryEntry = {
        id: createHistoryId('step'),
        kind: 'snapshot',
        state: hydrated,
        action: 'History Base',
        timestamp: Date.now(),
      };
      return {
        ...p,
        data: mergeUIState(hydrated, p.data),
        history: [baseEntry],
        historyIndex: 0,
        lastSavedHistoryIndex: isClean ? 0 : -1,
      };
    }));
  };

  const jumpToLastSaved = () => {
    const { activeProjectId: curActiveId, activeInstance: inst } = latestRef.current;
    if (curActiveId === 'home') return;
    if (inst.lastSavedHistoryIndex >= 0 && inst.lastSavedHistoryIndex < inst.history.length) {
      jumpToHistory(inst.lastSavedHistoryIndex);
      return;
    }
    const inBranch = findSavedStateInBranches(inst.history);
    if (inBranch) {
      switchHistoryBranch(inBranch.forkIndex, inBranch.branchId, inBranch.savedOffset);
    }
  };

  const updateHistorySettings = (patch: Partial<HistorySettings>) => {
    const next = normalizeHistorySettings({ ...historySettingsRef.current, ...patch });
    historySettingsRef.current = next;
    saveHistorySettings(next);
    setHistorySettings(next);

    setProjects(prev => prev.map(p => {
      if (p.history.length <= next.maxEntries) return p;
      const trimmed = p.history.slice();
      let nextIndex = p.historyIndex;
      let nextSaved = p.lastSavedHistoryIndex;
      while (trimmed.length > next.maxEntries && nextIndex > 0) {
        shiftHistoryBase(trimmed);
        nextIndex--;
        if (nextSaved >= 0) nextSaved--;
      }
      return {
        ...p,
        history: trimmed,
        historyIndex: nextIndex,
        lastSavedHistoryIndex: nextSaved,
      };
    }));
  };

  const setColorMode = (mode: ColorMode) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home' || rawState.colorMode === mode) return;
    const state = ensureProjectHydrated(rawState);
    const newPalette = [...state.palette];
    const targetProjectId = state.id;

    convertFramesColorModeAsync(
      state.frames,
      state.width,
      state.height,
      mode,
      newPalette,
      state.ditheringEnabled
    ).then((newFrames) => {
      if (latestRef.current.activeProjectId !== targetProjectId) return;
      updateState(
        (cur) => ({ ...cur, colorMode: mode, palette: newPalette, frames: newFrames }),
        { action: `Switch to ${mode.toUpperCase()} mode${state.ditheringEnabled ? ' (Dithered)' : ''}` }
      );
    }).catch((err) => {
      console.error('Color mode conversion failed:', err);
    });
  };

  const addFrame = () => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const inheritedDuration = state.frames[state.activeFrameIndex]?.duration;
    const newFrame: Frame = {
      id: `frame-${Date.now()}`,
      layerData: {},
      ...(inheritedDuration !== undefined ? { duration: inheritedDuration } : {}),
    };
    updateState(
        {
          ...state,
          frames: [...state.frames, newFrame],
          activeFrameIndex: state.frames.length,
          selectedFrameIndices: [state.frames.length],
        },
        { action: 'Add Frame' }
    );
  };

  const duplicateFrame = () => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    const current = state.frames[state.activeFrameIndex];
    if (!current) return;
    const newData: Record<string, PixelGrid> = {};
    Object.keys(current.layerData).forEach(key => {
      const src = current.layerData[key];
      markPixelGridShared(src);
      newData[key] = src;
    });
    const newFrame: Frame = {
      id: `frame-${Date.now()}`,
      layerData: newData,
      ...(current.duration !== undefined ? { duration: current.duration } : {}),
    };
    const insertAt = state.activeFrameIndex + 1;
    const newFrames = [...state.frames];
    newFrames.splice(insertAt, 0, newFrame);
    const nextTags = remapTagsOnDuplicate(state.tags, [state.activeFrameIndex], insertAt);
    updateState(
        {
          ...state,
          frames: newFrames,
          tags: nextTags,
          activeFrameIndex: insertAt,
          selectedFrameIndices: [insertAt],
        },
        { action: 'Duplicate Frame' }
    );
  };

  const duplicateSelectedFrames = () => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    const selected = [...state.selectedFrameIndices].sort((a, b) => a - b);
    if (selected.length === 0) return;

    const newFrames = [...state.frames];
    const insertedIndices: number[] = [];
    const offset = selected[selected.length - 1] + 1;
    selected.forEach((idx, i) => {
        const source = state.frames[idx];
        if (!source) return;
        const newData: Record<string, PixelGrid> = {};
        Object.keys(source.layerData).forEach(key => {
          const src = source.layerData[key];
          markPixelGridShared(src);
          newData[key] = src;
        });
        const newFrame: Frame = {
          id: `frame-${Date.now()}-${i}`,
          layerData: newData,
          ...(source.duration !== undefined ? { duration: source.duration } : {}),
        };
        newFrames.splice(offset + i, 0, newFrame);
        insertedIndices.push(offset + i);
    });

    const nextTags = remapTagsOnDuplicate(state.tags, selected, offset);
    updateState(
        {
          ...state,
          frames: newFrames,
          tags: nextTags,
          activeFrameIndex: insertedIndices[0],
          selectedFrameIndices: insertedIndices,
        },
        { action: `Duplicate ${selected.length} Frames` }
    );
  };

  const deleteFrame = () => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    if (state.frames.length <= 1) return;
    const nextTags = remapTagsOnDelete(state.tags, [state.activeFrameIndex], state.frames.length);
    const nextActive = Math.max(0, state.activeFrameIndex - 1);
    updateState(
        {
          ...state,
          frames: state.frames.filter((_, i) => i !== state.activeFrameIndex),
          tags: nextTags,
          activeFrameIndex: nextActive,
          selectedFrameIndices: [nextActive],
        },
        { action: 'Delete Frame' }
    );
  };

  const deleteSelectedFrames = () => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const selected = state.selectedFrameIndices;
    if (selected.length === 0 || selected.length >= state.frames.length) return;

    const newFrames = state.frames.filter((_, i) => !selected.includes(i));
    let newActiveIndex = state.activeFrameIndex;
    if (selected.includes(newActiveIndex)) {
        const firstSelected = Math.min(...selected);
        newActiveIndex = Math.max(0, firstSelected - 1);
        if (newActiveIndex >= newFrames.length) newActiveIndex = newFrames.length - 1;
    } else {
        newActiveIndex = state.activeFrameIndex - selected.filter(idx => idx < state.activeFrameIndex).length;
    }
    const nextTags = remapTagsOnDelete(state.tags, selected, state.frames.length);

    updateState(
        {
          ...state,
          frames: newFrames,
          tags: nextTags,
          activeFrameIndex: newActiveIndex,
          selectedFrameIndices: [newActiveIndex],
        },
        { action: `Delete ${selected.length} Frames` }
    );
  };

  const insertFrame = (index: number) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const clampedIndex = Math.max(0, Math.min(state.frames.length, index));
    const neighborDuration =
      state.frames[Math.min(clampedIndex, state.frames.length - 1)]?.duration ??
      state.frames[Math.max(0, clampedIndex - 1)]?.duration;
    const newFrame: Frame = {
      id: `frame-${Date.now()}`,
      layerData: {},
      ...(neighborDuration !== undefined ? { duration: neighborDuration } : {}),
    };
    const newFrames = [...state.frames];
    newFrames.splice(clampedIndex, 0, newFrame);
    const nextTags = remapTagsOnInsert(state.tags, clampedIndex, 1);
    updateState(
        {
          ...state,
          frames: newFrames,
          tags: nextTags,
          activeFrameIndex: clampedIndex,
          selectedFrameIndices: [clampedIndex],
        },
        { action: 'Insert Frame' }
    );
  };

  const tweenFrames = () => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    const selected = [...state.selectedFrameIndices].sort((a, b) => a - b);
    if (selected.length < 3) {
      toast.info("Select 3 or more frames to interpolate between the first and last of the selection.");
      return;
    }

    const startIdx = selected[0];
    const endIdx = selected[selected.length - 1];
    const layerId = state.activeLayerId;
    const width = state.width;
    const height = state.height;
    const palette = state.palette;

    const startPixelsArr = state.frames[startIdx].layerData[layerId];
    const endPixelsArr = state.frames[endIdx].layerData[layerId];
    const totalPixels = width * height;

    // Fast typed-array pixelwise crossfade for large images (>250K px, e.g. 4K photos)
    // to prevent allocating 16M+ {x,y,r,g,b} JS objects and OOMing the browser tab.
    if (totalPixels > 250_000) {
      const palPacked = getPackedPalette255(palette);
      const newFrames = [...state.frames];
      for (let i = 1; i < selected.length - 1; i++) {
        const currentFrameIdx = selected[i];
        const t = i / (selected.length - 1);
        const invT = 1 - t;
        const framePixels = createPixelGrid(totalPixels);

        for (let idx = 0; idx < totalPixels; idx++) {
          const sRaw = startPixelsArr ? startPixelsArr[idx] : EMPTY_PIXEL;
          const eRaw = endPixelsArr ? endPixelsArr[idx] : EMPTY_PIXEL;
          if (sRaw === EMPTY_PIXEL && eRaw === EMPTY_PIXEL) continue;

          const sP = sRaw === EMPTY_PIXEL ? 0 : pixelToPackedImageData(sRaw, palPacked);
          const eP = eRaw === EMPTY_PIXEL ? 0 : pixelToPackedImageData(eRaw, palPacked);
          const sa = (sP >>> 24) & 0xff;
          const ea = (eP >>> 24) & 0xff;
          const outA = Math.round(sa * invT + ea * t);
          if (outA <= 0) continue;

          let outR: number;
          let outG: number;
          let outB: number;
          if (sa === 0) {
            outR = eP & 0xff;
            outG = (eP >>> 8) & 0xff;
            outB = (eP >>> 16) & 0xff;
          } else if (ea === 0) {
            outR = sP & 0xff;
            outG = (sP >>> 8) & 0xff;
            outB = (sP >>> 16) & 0xff;
          } else {
            outR = Math.round((sP & 0xff) * invT + (eP & 0xff) * t);
            outG = Math.round(((sP >>> 8) & 0xff) * invT + ((eP >>> 8) & 0xff) * t);
            outB = Math.round(((sP >>> 16) & 0xff) * invT + ((eP >>> 16) & 0xff) * t);
          }

          framePixels[idx] =
            state.colorMode === 'indexed' && palette.length > 0
              ? encodeIndexedPixel(findNearestPaletteIndex(outR, outG, outB, palette))
              : packRGBA(outR, outG, outB, outA);
        }

        newFrames[currentFrameIdx] = {
          ...newFrames[currentFrameIdx],
          layerData: {
            ...newFrames[currentFrameIdx].layerData,
            [layerId]: framePixels,
          },
        };
      }
      updateState({ ...state, frames: newFrames }, { action: 'Interpolate Frames' });
      return;
    }

    // 1. Collect all non-empty pixels from start and end frames (pixel-art spatial morph)
    const startList: PixelPoint[] = [];
    if (startPixelsArr) {
      for (let i = 0; i < startPixelsArr.length; i++) {
        const val = startPixelsArr[i];
        if (val !== EMPTY_PIXEL) {
          const rgb = pixelToRgb(val, palette);
          if (rgb) {
            startList.push({ ...getCoords(i, width), r: rgb[0], g: rgb[1], b: rgb[2] });
          }
        }
      }
    }

    const endList: PixelPoint[] = [];
    if (endPixelsArr) {
      for (let i = 0; i < endPixelsArr.length; i++) {
        const val = endPixelsArr[i];
        if (val !== EMPTY_PIXEL) {
          const rgb = pixelToRgb(val, palette);
          if (rgb) {
            endList.push({ ...getCoords(i, width), r: rgb[0], g: rgb[1], b: rgb[2] });
          }
        }
      }
    }

    // Handle empty frames gracefully
    if (startList.length === 0 && endList.length === 0) return;
    
    // Pairs map for interpolation
    const pairs: { s: PixelPoint, e: PixelPoint }[] = [];

    if (startList.length > 0 && endList.length > 0) {
        const findNearestEnd = createSpatialPointFinder(endList);
        const findNearestStart = createSpatialPointFinder(startList);
        for (const s of startList) pairs.push({ s, e: findNearestEnd(s) });
        for (const e of endList) pairs.push({ s: findNearestStart(e), e });
    }

    const newFrames = [...state.frames];

    // 2. Interpolate intermediate selected frames
    for (let i = 1; i < selected.length - 1; i++) {
        const currentFrameIdx = selected[i];
        const t = i / (selected.length - 1); 

        const framePixels = createPixelGrid(width * height);

        for (const pair of pairs) {
            const { s, e } = pair;

            const curX = Math.round(s.x + (e.x - s.x) * t);
            const curY = Math.round(s.y + (e.y - s.y) * t);

            const curR = s.r + (e.r - s.r) * t;
            const curG = s.g + (e.g - s.g) * t;
            const curB = s.b + (e.b - s.b) * t;

            let curVal: PixelValue;
            if (state.colorMode === 'indexed' && palette.length > 0) {
              const nearestIdx = findNearestPaletteIndex(curR, curG, curB, palette);
              curVal = encodeIndexedPixel(nearestIdx);
            } else if (palette.length > 0) {
              const nearestIdx = findNearestPaletteIndex(curR, curG, curB, palette);
              curVal = getPackedColor(palette[nearestIdx], 255);
            } else {
              curVal = packRGBA(Math.round(curR), Math.round(curG), Math.round(curB), 255);
            }

            if (curX >= 0 && curX < width && curY >= 0 && curY < height) {
                framePixels[getIndex(curX, curY, width)] = curVal;
            }
        }

        newFrames[currentFrameIdx] = {
            ...newFrames[currentFrameIdx],
            layerData: {
                ...newFrames[currentFrameIdx].layerData,
                [layerId]: framePixels
            }
        };
    }

    updateState({ ...state, frames: newFrames }, { action: 'Interpolate Frames' });
  };

  const addLayer = () => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const newId = `layer-${Date.now()}`;
    const newName = getNextLayerName(state.layers, 'Layer');
    const activeL = state.layers.find(l => l.id === state.activeLayerId);
    
    let childLevel = 0;
    let parentId: string | null = null;
    let insertIndex = -1;

    const activeIdx = activeL ? state.layers.findIndex(l => l.id === activeL.id) : -1;

    if (activeL) {
      if (activeL.type === 'group') {
        childLevel = (activeL.childLevel ?? 0) + 1;
        parentId = activeL.id;
        insertIndex = activeIdx;
      } else {
        childLevel = activeL.childLevel ?? 0;
        parentId = activeL.parentId ?? null;
        insertIndex = activeIdx + 1;
      }
    }

    const newLayer: Layer = { id: newId, name: newName, visible: true, locked: false, opacity: 100, blendMode: 'normal', childLevel, parentId };
    const newLayers = [...state.layers];
    if (insertIndex >= 0 && insertIndex <= newLayers.length) {
      newLayers.splice(insertIndex, 0, newLayer);
    } else {
      newLayers.push(newLayer);
    }

    if (activeL && activeL.type === 'group') {
      const gIdx = newLayers.findIndex(l => l.id === activeL.id);
      if (gIdx !== -1) {
        newLayers[gIdx] = { ...newLayers[gIdx], collapsed: false };
      }
    }

    updateState(
        { ...state, layers: newLayers, activeLayerId: newId, selectedLayerIds: [newId] }, 
        { action: 'Add Layer' }
    );
  };

  const addLayersFromFiles = async (
    files: File[]
  ): Promise<{ addedCount: number; failedCount: number; layerNames: string[] }> => {
    const initial = latestRef.current;
    if (initial.activeProjectId === 'home') {
      return { addedCount: 0, failedCount: 0, layerNames: [] };
    }
    const targetProjectId = initial.activeProjectId;
    const imageFiles = files.filter(isImageFile);
    if (imageFiles.length === 0) {
      return { addedCount: 0, failedCount: 0, layerNames: [] };
    }

    let decodeW = initial.state.width;
    let decodeH = initial.state.height;
    const decoded: Array<{ file: File; baseName: string; grid: PixelGrid }> = [];
    let failedCount = 0;

    for (const file of imageFiles) {
      const stripped = file.name.replace(/\.[^/.]+$/, '').trim();
      const baseName = stripped || 'Layer';
      try {
        const grid = await decodeImageFileFittedToCanvas(file, decodeW, decodeH);
        decoded.push({ file, baseName, grid });
      } catch (err) {
        console.error('Failed to decode dropped image layer:', file.name, err);
        failedCount++;
      }
    }

    if (decoded.length === 0) {
      return { addedCount: 0, failedCount, layerNames: [] };
    }

    const current = latestRef.current;
    if (current.activeProjectId !== targetProjectId) {
      return { addedCount: 0, failedCount, layerNames: [] };
    }

    const curState = current.state;
    // If canvas dimensions changed while decoding, re-fit to the latest dimensions
    if (curState.width !== decodeW || curState.height !== decodeH) {
      decodeW = curState.width;
      decodeH = curState.height;
      for (let i = decoded.length - 1; i >= 0; i--) {
        try {
          decoded[i].grid = await decodeImageFileFittedToCanvas(decoded[i].file, decodeW, decodeH);
        } catch (err) {
          console.error('Failed to re-decode image layer after resize:', decoded[i].file.name, err);
          decoded.splice(i, 1);
          failedCount++;
        }
      }
      if (decoded.length === 0 || latestRef.current.activeProjectId !== targetProjectId) {
        return { addedCount: 0, failedCount, layerNames: [] };
      }
    }

    const freshState = latestRef.current.state;
    const activeL = freshState.layers.find((l) => l.id === freshState.activeLayerId);
    const activeIdx = activeL ? freshState.layers.findIndex((l) => l.id === activeL.id) : -1;

    let childLevel = 0;
    let parentId: string | null = null;
    let insertIndex = -1;

    if (activeL) {
      if (activeL.type === 'group') {
        childLevel = (activeL.childLevel ?? 0) + 1;
        parentId = activeL.id;
        insertIndex = activeIdx;
      } else {
        childLevel = activeL.childLevel ?? 0;
        parentId = activeL.parentId ?? null;
        insertIndex = activeIdx + 1;
      }
    }

    const existingNames = new Set(freshState.layers.map((l) => l.name));
    const now = Date.now();
    const addedLayers: Layer[] = [];
    const addedLayerGrids: Record<string, PixelGrid> = {};

    decoded.forEach((item, idx) => {
      let name = item.baseName;
      if (existingNames.has(name)) {
        let suffix = 2;
        while (existingNames.has(`${item.baseName} ${suffix}`)) {
          suffix++;
        }
        name = `${item.baseName} ${suffix}`;
      }
      existingNames.add(name);

      const newId = `layer-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
      const layerGrid =
        freshState.colorMode === 'indexed' && freshState.palette.length > 0
          ? convertLayerColorMode(
              item.grid,
              freshState.width,
              freshState.height,
              'indexed',
              freshState.palette,
              freshState.ditheringEnabled
            )
          : item.grid;

      addedLayers.push({
        id: newId,
        name,
        visible: true,
        locked: false,
        opacity: 100,
        blendMode: 'normal',
        childLevel,
        parentId,
      });
      addedLayerGrids[newId] = layerGrid;
    });

    const newLayers = [...freshState.layers];
    if (insertIndex >= 0 && insertIndex <= newLayers.length) {
      newLayers.splice(insertIndex, 0, ...addedLayers);
    } else {
      newLayers.push(...addedLayers);
    }

    if (activeL && activeL.type === 'group') {
      const gIdx = newLayers.findIndex((l) => l.id === activeL.id);
      if (gIdx !== -1) {
        newLayers[gIdx] = { ...newLayers[gIdx], collapsed: false };
      }
    }

    const newFrames = freshState.frames.map((frame, fIdx) => {
      if (fIdx !== freshState.activeFrameIndex) return frame;
      return {
        ...frame,
        layerData: {
          ...frame.layerData,
          ...addedLayerGrids,
        },
      };
    });

    const addedIds = addedLayers.map((l) => l.id);
    const topAddedId = addedIds[addedIds.length - 1];

    updateState(
      {
        ...freshState,
        layers: newLayers,
        frames: newFrames,
        activeLayerId: topAddedId,
        selectedLayerIds: addedIds,
      },
      {
        action:
          addedLayers.length === 1
            ? `Import Layer: ${addedLayers[0].name}`
            : `Import ${addedLayers.length} Layers`,
      }
    );

    return {
      addedCount: addedLayers.length,
      failedCount,
      layerNames: addedLayers.map((l) => l.name),
    };
  };

  const addGroupLayer = () => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const newId = `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newGroupName = getNextLayerName(state.layers, 'Group');
    const activeL = state.layers.find(l => l.id === state.activeLayerId);
    const parentId = activeL ? (activeL.parentId ?? null) : null;
    const childLevel = activeL ? (activeL.childLevel ?? 0) : 0;
    const newLayer: Layer = {
      id: newId,
      name: newGroupName,
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'normal',
      type: 'group',
      childLevel,
      parentId,
      collapsed: false,
    };
    const newLayers = [...state.layers];
    const idx = state.layers.findIndex(l => l.id === state.activeLayerId);
    if (idx !== -1) newLayers.splice(idx + 1, 0, newLayer);
    else newLayers.push(newLayer);
    updateState(
      { ...state, layers: newLayers, activeLayerId: newId, selectedLayerIds: [newId] },
      { action: 'Add Group' }
    );
  };

  const pickAdjacentSurvivingLayerId = (
    origLayers: Layer[],
    removedIds: Set<string>,
    survivingLayers: Layer[]
  ): string => {
    if (survivingLayers.length === 0) return '';
    let topRemovedIdx = -1;
    for (let i = origLayers.length - 1; i >= 0; i--) {
      if (removedIds.has(origLayers[i].id)) {
        topRemovedIdx = i;
        break;
      }
    }
    if (topRemovedIdx !== -1) {
      // Prefer the nearest layer directly below (standard Photoshop/Affinity/Aseprite behavior)
      for (let i = topRemovedIdx - 1; i >= 0; i--) {
        if (!removedIds.has(origLayers[i].id)) return origLayers[i].id;
      }
      // Otherwise nearest layer above
      for (let i = topRemovedIdx + 1; i < origLayers.length; i++) {
        if (!removedIds.has(origLayers[i].id)) return origLayers[i].id;
      }
    }
    return survivingLayers[survivingLayers.length - 1].id;
  };

  const deleteLayer = (id: string) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const target = state.layers.find(l => l.id === id);
    if (!target) return;

    const descendants = target.type === 'group' ? getGroupChildren(id, state.layers) : [];
    const removedIds = new Set<string>([id, ...descendants.map(d => d.id)]);
    const newLayers = state.layers.filter(l => !removedIds.has(l.id));
    if (newLayers.length === 0) {
      toast.info('Cannot delete the last remaining layer');
      return;
    }

    const newFrames = state.frames.map(f => {
      const newLayerData = { ...f.layerData };
      removedIds.forEach(rid => delete newLayerData[rid]);
      return { ...f, layerData: newLayerData };
    });

    const survivingSelected = state.selectedLayerIds.filter(sid => !removedIds.has(sid));
    let newActiveId = state.activeLayerId;
    if (removedIds.has(newActiveId)) {
      newActiveId =
        survivingSelected.length > 0
          ? survivingSelected[survivingSelected.length - 1]
          : pickAdjacentSurvivingLayerId(state.layers, removedIds, newLayers);
    }
    const nextSelected = survivingSelected.length > 0 ? survivingSelected : [newActiveId];

    updateState(
      { ...state, layers: newLayers, frames: newFrames, activeLayerId: newActiveId, selectedLayerIds: nextSelected },
      { action: target.type === 'group' ? `Delete Group: ${target.name}` : 'Delete Layer' }
    );
  };

  const deleteSelectedLayers = () => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const selected = state.selectedLayerIds.length > 0 ? state.selectedLayerIds : [state.activeLayerId];
    if (selected.length === 0) return;

    const removedIds = new Set<string>();
    selected.forEach(id => {
      removedIds.add(id);
      const layer = state.layers.find(l => l.id === id);
      if (layer?.type === 'group') {
        getGroupChildren(id, state.layers).forEach(d => removedIds.add(d.id));
      }
    });

    const newLayers = state.layers.filter(l => !removedIds.has(l.id));
    if (newLayers.length === 0) {
      toast.info('Cannot delete all layers');
      return;
    }

    const newFrames = state.frames.map(f => {
      const newLayerData = { ...f.layerData };
      removedIds.forEach(rid => delete newLayerData[rid]);
      return { ...f, layerData: newLayerData };
    });

    const newActiveId = removedIds.has(state.activeLayerId)
      ? pickAdjacentSurvivingLayerId(state.layers, removedIds, newLayers)
      : state.activeLayerId;

    updateState(
      { ...state, layers: newLayers, frames: newFrames, activeLayerId: newActiveId, selectedLayerIds: [newActiveId] },
      { action: removedIds.size === 1 ? 'Delete Layer' : `Delete ${removedIds.size} Layers` }
    );
  };

  const duplicateLayerSubtrees = (
    state: ProjectState,
    rootIds: string[]
  ): {
    newLayers: Layer[];
    newFrames: Frame[];
    newRootIds: string[];
  } | null => {
    // Filter out any ID whose ancestor is also in rootIds to avoid double-cloning subtrees
    const rootSet = new Set(rootIds);
    const dedupRoots = rootIds.filter(
      id => !rootIds.some(other => other !== id && isDescendant(id, other, state.layers))
    );
    if (dedupRoots.length === 0) return null;

    // Order roots from bottom to top in stack order
    const orderedRoots = state.layers
      .filter(l => dedupRoots.includes(l.id))
      .map(l => l.id);
    if (orderedRoots.length === 0) return null;

    const newLayers = [...state.layers];
    const newFrames = state.frames.map(f => ({ ...f, layerData: { ...f.layerData } }));
    const newRootIds: string[] = [];
    const now = Date.now();
    let seq = 0;

    // Process from top to bottom so splice offsets don't shift earlier roots' indices
    for (let rIdx = orderedRoots.length - 1; rIdx >= 0; rIdx--) {
      const rootId = orderedRoots[rIdx];
      const rootLayerIndex = newLayers.findIndex(l => l.id === rootId);
      if (rootLayerIndex === -1) continue;

      const rootLayer = newLayers[rootLayerIndex];
      const descendants = rootLayer.type === 'group' ? getGroupChildren(rootId, newLayers) : [];
      const memberIds = new Set<string>([rootId, ...descendants.map(d => d.id)]);
      const block = newLayers.filter(l => memberIds.has(l.id));

      const idMap = new Map<string, string>();
      for (let i = 0; i < block.length; i++) {
        const item = block[i];
        seq += 1;
        const prefix = item.type === 'group' ? 'group' : 'layer';
        idMap.set(item.id, `${prefix}-${now}-${seq}-${Math.random().toString(36).slice(2, 6)}`);
      }

      const clonedBlock: Layer[] = block.map(item => {
        const clonedId = idMap.get(item.id)!;
        const isRoot = item.id === rootId;
        const mappedParent =
          item.parentId && idMap.has(item.parentId) ? idMap.get(item.parentId)! : item.parentId ?? null;
        return {
          ...item,
          id: clonedId,
          name: isRoot ? `${item.name} Copy` : item.name,
          parentId: mappedParent,
        };
      });

      // Insert duplicated block directly above the source root layer
      newLayers.splice(rootLayerIndex + 1, 0, ...clonedBlock);
      const newRootId = idMap.get(rootId)!;
      newRootIds.unshift(newRootId);

      // Copy-on-Write share pixel grids for all cloned non-group layers across frames
      block.forEach(item => {
        if (item.type === 'group') return;
        const clonedId = idMap.get(item.id)!;
        newFrames.forEach(f => {
          const src = f.layerData[item.id];
          if (src) {
            markPixelGridShared(src);
            f.layerData[clonedId] = src;
          }
        });
      });
    }

    if (newRootIds.length === 0 || rootSet.size === 0) return null;
    return { newLayers, newFrames, newRootIds };
  };

  const duplicateLayer = (id: string) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    const result = duplicateLayerSubtrees(state, [id]);
    if (!result) return;
    const topNewId = result.newRootIds[result.newRootIds.length - 1];
    updateState(
      {
        ...state,
        layers: result.newLayers,
        frames: result.newFrames,
        activeLayerId: topNewId,
        selectedLayerIds: result.newRootIds,
      },
      { action: 'Duplicate Layer' }
    );
  };

  const duplicateSelectedLayers = () => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    const selected = state.selectedLayerIds.length > 0 ? state.selectedLayerIds : [state.activeLayerId];
    const result = duplicateLayerSubtrees(state, selected);
    if (!result) return;
    const topNewId = result.newRootIds[result.newRootIds.length - 1];
    updateState(
      {
        ...state,
        layers: result.newLayers,
        frames: result.newFrames,
        activeLayerId: topNewId,
        selectedLayerIds: result.newRootIds,
      },
      {
        action:
          result.newRootIds.length === 1
            ? 'Duplicate Layer'
            : `Duplicate ${result.newRootIds.length} Layers`,
      }
    );
  };

  const describeLayerUpdateAction = (updates: Partial<Layer>, count: number = 1): string => {
    const suffix = count > 1 ? ` (${count} Layers)` : '';
    if (updates.name !== undefined) return `Rename Layer${suffix}`;
    if (updates.opacity !== undefined && Object.keys(updates).length === 1) return `Layer Opacity${suffix}`;
    if (updates.blendMode !== undefined && Object.keys(updates).length === 1) return `Layer Blend Mode${suffix}`;
    if (updates.visible !== undefined && Object.keys(updates).length === 1) return `Toggle Visibility${suffix}`;
    if (updates.locked !== undefined && Object.keys(updates).length === 1) return `Toggle Lock${suffix}`;
    if (updates.lockAlpha !== undefined && Object.keys(updates).length === 1) return `Toggle Alpha Lock${suffix}`;
    if (updates.lockMovement !== undefined && Object.keys(updates).length === 1) return `Toggle Movement Lock${suffix}`;
    if ('colorTag' in updates && Object.keys(updates).length === 1) return `Layer Color Tag${suffix}`;
    return `Layer Properties${suffix}`;
  };

  const updateLayer = (id: string, updates: Partial<Layer>) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const newLayers = state.layers.map(l => (l.id === id ? { ...l, ...updates } : l));
    const keys = Object.keys(updates);
    // Collapsing/expanding a group is UI fold state and should not pollute the undo stack
    if (keys.length === 1 && keys[0] === 'collapsed') {
      updateState({ ...state, layers: newLayers });
      return;
    }
    if ('visible' in updates) {
      if (soloSnapshotRef.current.delete(activeProjectId)) setProjectSoloTarget(activeProjectId, null);
    }
    updateState(
      { ...state, layers: newLayers },
      { action: describeLayerUpdateAction(updates, 1) }
    );
  };

  const updateLayers = (ids: string[], updates: Partial<Layer>, customAction?: string) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home' || ids.length === 0) return;
    const idSet = new Set(ids);
    let anyChanged = false;
    const newLayers = state.layers.map(l => {
      if (!idSet.has(l.id)) return l;
      anyChanged = true;
      return { ...l, ...updates };
    });
    if (!anyChanged) return;
    if ('visible' in updates) {
      if (soloSnapshotRef.current.delete(activeProjectId)) setProjectSoloTarget(activeProjectId, null);
    }
    updateState(
      { ...state, layers: newLayers },
      { action: customAction || describeLayerUpdateAction(updates, ids.length) }
    );
  };

  const toggleAlphaLock = (ids?: string[]) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const targetIds = (ids && ids.length > 0 ? ids : state.selectedLayerIds.length > 0 ? state.selectedLayerIds : [state.activeLayerId])
      .filter(id => {
        const l = state.layers.find(item => item.id === id);
        return l && l.type !== 'group';
      });
    if (targetIds.length === 0) {
      toast.info('Select a pixel layer to toggle Alpha Lock');
      return;
    }
    const allLocked = targetIds.every(id => Boolean(state.layers.find(l => l.id === id)?.lockAlpha));
    const nextVal = !allLocked;
    updateLayers(
      targetIds,
      { lockAlpha: nextVal },
      nextVal ? 'Lock Transparent Pixels' : 'Unlock Transparent Pixels'
    );
  };

  const soloLayer = (id: string) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const target = state.layers.find(l => l.id === id);
    if (!target) return;

    const parentMap = getLayerParentMap(state.layers);
    const keepVisible = new Set<string>([id]);
    let curr: Layer | undefined = target;
    const visited = new Set<string>();
    while (curr) {
      if (visited.has(curr.id)) break;
      visited.add(curr.id);
      const parent = parentMap.get(curr.id);
      if (parent) {
        keepVisible.add(parent.id);
        curr = parent;
      } else {
        break;
      }
    }
    if (target.type === 'group') {
      getGroupChildren(id, state.layers).forEach(d => keepVisible.add(d.id));
    }

    const isCurrentlySoloed = state.layers.every(l =>
      keepVisible.has(l.id) ? l.visible : !l.visible
    );
    const saved = soloSnapshotRef.current.get(activeProjectId);

    if (isCurrentlySoloed && saved && saved.targetId === id) {
      const restoredLayers = state.layers.map(l => ({
        ...l,
        visible: saved.prevVisibility[l.id] ?? true,
      }));
      soloSnapshotRef.current.delete(activeProjectId);
      setProjectSoloTarget(activeProjectId, null);
      updateState({ ...state, layers: restoredLayers }, { action: 'Restore Layer Visibility' });
      return;
    }

    if (isCurrentlySoloed && !saved) {
      const allVisible = state.layers.map(l => ({ ...l, visible: true }));
      updateState({ ...state, layers: allVisible }, { action: 'Show All Layers' });
      return;
    }

    // Preserve original pre-solo visibility if switching solo directly from another soloed layer.
    const prevVisibility: Record<string, boolean> = saved
      ? { ...saved.prevVisibility }
      : {};
    if (!saved) {
      state.layers.forEach(l => {
        prevVisibility[l.id] = l.visible;
      });
    }
    soloSnapshotRef.current.set(activeProjectId, { targetId: id, prevVisibility });
    setProjectSoloTarget(activeProjectId, id);

    const soloedLayers = state.layers.map(l => ({
      ...l,
      visible: keepVisible.has(l.id),
    }));
    updateState({ ...state, layers: soloedLayers }, { action: `Solo Layer: ${target.name}` });
  };

  const restoreSolo = () => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const saved = soloSnapshotRef.current.get(activeProjectId);
    if (!saved) {
      showAllLayers();
      return;
    }
    const restoredLayers = state.layers.map(l => ({
      ...l,
      visible: saved.prevVisibility[l.id] ?? true,
    }));
    soloSnapshotRef.current.delete(activeProjectId);
    setProjectSoloTarget(activeProjectId, null);
    updateState({ ...state, layers: restoredLayers }, { action: 'Restore Layer Visibility' });
  };

  const showAllLayers = () => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    if (state.layers.every(l => l.visible)) return;
    if (soloSnapshotRef.current.delete(activeProjectId)) setProjectSoloTarget(activeProjectId, null);
    const newLayers = state.layers.map(l => (l.visible ? l : { ...l, visible: true }));
    updateState({ ...state, layers: newLayers }, { action: 'Show All Layers' });
  };

  const cycleBlendMode = (delta: 1 | -1) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home' || state.layers.length === 0) return;
    const ids = state.selectedLayerIds.length > 0 ? state.selectedLayerIds : [state.activeLayerId];
    const active = state.layers.find((l) => l.id === state.activeLayerId);
    const currentMode = active?.blendMode ?? 'normal';
    const nextMode = getNextBlendMode(currentMode, delta);
    updateLayers(ids, { blendMode: nextMode }, `Blend Mode: ${getBlendModeLabel(nextMode)}`);
  };

  const setQuickOpacity = (digit: string) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home' || state.layers.length === 0) return;
    const res = computeQuickOpacity(digit, quickOpacityBufferRef.current, Date.now());
    if (!res) return;
    quickOpacityBufferRef.current = res.nextBuffer;
    const ids = state.selectedLayerIds.length > 0 ? state.selectedLayerIds : [state.activeLayerId];
    updateLayers(ids, { opacity: res.opacity }, `Opacity ${res.opacity}%`);
  };

  const groupSelectedLayers = () => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const rawSelected = state.selectedLayerIds.length > 0 ? state.selectedLayerIds : [state.activeLayerId];
    if (rawSelected.length === 0) return;

    // Only keep top-level selected roots (ignore items whose ancestor is also selected)
    const topRootIds = rawSelected.filter(
      id => !rawSelected.some(other => other !== id && isDescendant(id, other, state.layers))
    );
    const topRootSet = new Set(topRootIds);
    const topRoots = state.layers.filter(l => topRootSet.has(l.id));
    if (topRoots.length === 0) return;

    // Collect all moved items (each root + all its descendants) preserving stack order
    const movedIdSet = new Set<string>();
    const rootForDescendant = new Map<string, Layer>();
    topRoots.forEach(root => {
      movedIdSet.add(root.id);
      if (root.type === 'group') {
        getGroupChildren(root.id, state.layers).forEach(desc => {
          movedIdSet.add(desc.id);
          rootForDescendant.set(desc.id, root);
        });
      }
    });

    const indices = topRoots.map(l => state.layers.findIndex(layer => layer.id === l.id));
    const highestIndex = Math.max(...indices);
    const highestLayer = state.layers[highestIndex];

    const groupId = `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const groupName = getNextLayerName(state.layers, 'Group');

    const parentId = highestLayer.parentId ?? null;
    const childLevel = highestLayer.childLevel ?? 0;

    const groupLayer: Layer = {
      id: groupId,
      name: groupName,
      type: 'group',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'normal',
      collapsed: false,
      parentId,
      childLevel,
    };

    const movedLayers = state.layers.filter(l => movedIdSet.has(l.id));
    const nonMovedLayers = state.layers.filter(l => !movedIdSet.has(l.id));

    let insertIndex = nonMovedLayers.length;
    const targetAfter = state.layers.slice(highestIndex + 1).find(l => !movedIdSet.has(l.id));
    if (targetAfter) {
      insertIndex = nonMovedLayers.findIndex(l => l.id === targetAfter.id);
    }

    const updatedChildren = movedLayers.map(l => {
      if (topRootSet.has(l.id)) {
        return {
          ...l,
          parentId: groupId,
          childLevel: childLevel + 1,
        };
      }
      const owningRoot = rootForDescendant.get(l.id);
      const rootOldLevel = owningRoot ? (owningRoot.childLevel ?? 0) : 0;
      const delta = childLevel + 1 - rootOldLevel;
      return {
        ...l,
        childLevel: Math.max(1, (l.childLevel ?? 1) + delta),
      };
    });

    const newLayers = [
      ...nonMovedLayers.slice(0, insertIndex),
      ...updatedChildren,
      groupLayer,
      ...nonMovedLayers.slice(insertIndex),
    ];

    updateState(
      { ...state, layers: newLayers, activeLayerId: groupId, selectedLayerIds: [groupId] },
      { action: `Group ${topRoots.length} Layer(s)` }
    );
  };

  const ungroupSelectedLayers = () => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const selectedIds = state.selectedLayerIds.length > 0 ? state.selectedLayerIds : [state.activeLayerId];
    const groupLayersToUngroup = state.layers.filter(l => l.type === 'group' && selectedIds.includes(l.id));
    if (groupLayersToUngroup.length === 0) return;

    let newLayers = [...state.layers];
    const groupIdsToRemove = new Set<string>(groupLayersToUngroup.map(g => g.id));
    const promotedChildIds: string[] = [];

    // Ungroup each selected group, decrementing childLevel across the ENTIRE subtree
    groupLayersToUngroup.forEach(group => {
      const descendants = new Set(getGroupChildren(group.id, newLayers).map(d => d.id));
      // Resolve nearest surviving ancestor parentId (skip any parent that is also being ungrouped)
      let targetParentId: string | null = group.parentId ?? null;
      while (targetParentId && groupIdsToRemove.has(targetParentId)) {
        const p = newLayers.find(l => l.id === targetParentId);
        targetParentId = p?.parentId ?? null;
      }

      newLayers = newLayers.map(l => {
        if (l.parentId === group.id) {
          if (!groupIdsToRemove.has(l.id)) promotedChildIds.push(l.id);
          return {
            ...l,
            parentId: targetParentId,
            childLevel: Math.max(0, (l.childLevel ?? 1) - 1),
          };
        }
        if (descendants.has(l.id)) {
          return {
            ...l,
            childLevel: Math.max(0, (l.childLevel ?? 1) - 1),
          };
        }
        return l;
      });
    });

    newLayers = newLayers.filter(l => !groupIdsToRemove.has(l.id));
    if (newLayers.length === 0) return;

    const newFrames = state.frames.map(f => {
      const newLayerData = { ...f.layerData };
      groupIdsToRemove.forEach(gid => delete newLayerData[gid]);
      return { ...f, layerData: newLayerData };
    });

    const survivingPromoted = promotedChildIds.filter(id => newLayers.some(l => l.id === id));
    const nextSelected =
      survivingPromoted.length > 0
        ? survivingPromoted
        : [pickAdjacentSurvivingLayerId(state.layers, groupIdsToRemove, newLayers)];
    const activeLayerId = nextSelected[nextSelected.length - 1];

    updateState(
      { ...state, layers: newLayers, frames: newFrames, activeLayerId, selectedLayerIds: nextSelected },
      { action: `Ungroup ${groupIdsToRemove.size} Group(s)` }
    );
  };

  const addLayerToGroup = (groupId: string) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const group = state.layers.find(l => l.id === groupId);
    if (!group) return;

    const newId = `layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newLayerName = getNextLayerName(state.layers, 'Layer');

    const newLayer: Layer = {
      id: newId,
      name: newLayerName,
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'normal',
      childLevel: (group.childLevel ?? 0) + 1,
      parentId: group.id,
    };

    const groupIndex = state.layers.findIndex(l => l.id === groupId);
    const newLayers = [...state.layers];
    newLayers[groupIndex] = { ...newLayers[groupIndex], collapsed: false };
    newLayers.splice(groupIndex, 0, newLayer);

    updateState(
      { ...state, layers: newLayers, activeLayerId: newId, selectedLayerIds: [newId] },
      { action: `Add Layer to ${group.name}` }
    );
  };

  const toggleCollapseAllGroups = (forceCollapse?: boolean) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const groupLayers = state.layers.filter(l => l.type === 'group');
    if (groupLayers.length === 0) return;

    const shouldCollapse =
      forceCollapse !== undefined ? forceCollapse : groupLayers.some(g => !g.collapsed);

    const newLayers = state.layers.map(l =>
      l.type === 'group' ? { ...l, collapsed: shouldCollapse } : l
    );

    // Folding groups is UI view state — do not pollute document undo history
    updateState({ ...state, layers: newLayers });
  };

  const reorderLayers = (
    draggedInput: string | string[],
    tId: string,
    pos: 'before' | 'after' | 'inside' | 'outside' | 'root-bottom',
    options?: { duplicate?: boolean }
  ) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;

    const isDuplicate = Boolean(options?.duplicate);
    let workingState = rawState;
    let effectiveDraggedInput = Array.isArray(draggedInput) ? draggedInput : [draggedInput];

    if (isDuplicate) {
      const hydrated = ensureProjectHydrated(rawState);
      const dup = duplicateLayerSubtrees(hydrated, effectiveDraggedInput);
      if (!dup) return;
      workingState = {
        ...hydrated,
        layers: dup.newLayers,
        frames: dup.newFrames,
        activeLayerId: dup.newRootIds[dup.newRootIds.length - 1],
        selectedLayerIds: dup.newRootIds,
      };
      effectiveDraggedInput = dup.newRootIds;
    }

    const state = workingState;
    const rawDraggedIds = effectiveDraggedInput;
    const draggedRootIds = rawDraggedIds.filter(
      id =>
        state.layers.some(l => l.id === id) &&
        !rawDraggedIds.some(other => other !== id && isDescendant(id, other, state.layers))
    );
    if (draggedRootIds.length === 0) return;

    const draggedRootSet = new Set(draggedRootIds);
    const memberIds = new Set<string>();
    const rootByDescendant = new Map<string, Layer>();

    draggedRootIds.forEach(rootId => {
      const rootLayer = state.layers.find(l => l.id === rootId);
      if (!rootLayer) return;
      memberIds.add(rootId);
      if (rootLayer.type === 'group') {
        getGroupChildren(rootId, state.layers).forEach(desc => {
          memberIds.add(desc.id);
          rootByDescendant.set(desc.id, rootLayer);
        });
      }
    });

    if (tId !== 'root-bottom' && memberIds.has(tId)) return;

    const movedLayers = state.layers.filter(l => memberIds.has(l.id));
    const remainingLayers = state.layers.filter(l => !memberIds.has(l.id));

    let newChildLevel = 0;
    let newParentId: string | null = null;
    let insertIndex = 0;

    if (tId === 'root-bottom' || pos === 'root-bottom') {
      newParentId = null;
      newChildLevel = 0;
      insertIndex = 0;
    } else {
      const targetLayer = state.layers.find(l => l.id === tId);
      if (!targetLayer) return;

      const targetIndexInRemaining = remainingLayers.findIndex(l => l.id === tId);
      if (targetIndexInRemaining === -1) return;

      if (pos === 'inside') {
        if (targetLayer.type === 'group') {
          newParentId = targetLayer.id;
          newChildLevel = (targetLayer.childLevel ?? 0) + 1;
          insertIndex = targetIndexInRemaining;
        } else {
          newParentId = targetLayer.parentId ?? null;
          newChildLevel = targetLayer.childLevel ?? 0;
          insertIndex = targetIndexInRemaining;
        }
      } else if (pos === 'outside') {
        const parentOfTarget = state.layers.find(l => l.id === targetLayer.parentId);
        newParentId = parentOfTarget ? (parentOfTarget.parentId ?? null) : null;
        newChildLevel = parentOfTarget ? (parentOfTarget.childLevel ?? 0) : 0;
        if (parentOfTarget) {
          const parentSubtreeIds = new Set([
            parentOfTarget.id,
            ...getGroupChildren(parentOfTarget.id, remainingLayers).map(l => l.id),
          ]);
          let minParentIdx = targetIndexInRemaining;
          remainingLayers.forEach((l, idx) => {
            if (parentSubtreeIds.has(l.id) && idx < minParentIdx) minParentIdx = idx;
          });
          insertIndex = minParentIdx;
        } else {
          insertIndex = targetIndexInRemaining;
        }
      } else if (pos === 'before') {
        newParentId = targetLayer.parentId ?? null;
        newChildLevel = targetLayer.childLevel ?? 0;
        insertIndex = targetIndexInRemaining + 1;
      } else {
        if (targetLayer.type === 'group') {
          newParentId = targetLayer.parentId ?? null;
          newChildLevel = targetLayer.childLevel ?? 0;

          const targetDescendantIds = new Set([
            targetLayer.id,
            ...getGroupChildren(targetLayer.id, remainingLayers).map(l => l.id),
          ]);
          let minDescendantIdx = targetIndexInRemaining;
          remainingLayers.forEach((l, idx) => {
            if (targetDescendantIds.has(l.id) && idx < minDescendantIdx) {
              minDescendantIdx = idx;
            }
          });
          insertIndex = minDescendantIdx;
        } else {
          newParentId = targetLayer.parentId ?? null;
          newChildLevel = targetLayer.childLevel ?? 0;
          insertIndex = targetIndexInRemaining;
        }
      }
    }

    const updatedMovedLayers = movedLayers.map(l => {
      if (draggedRootSet.has(l.id)) {
        return {
          ...l,
          parentId: newParentId,
          childLevel: newChildLevel,
        };
      }
      const owningRoot = rootByDescendant.get(l.id);
      const oldRootLevel = owningRoot ? (owningRoot.childLevel ?? 0) : 0;
      const deltaLevel = newChildLevel - oldRootLevel;
      return {
        ...l,
        childLevel: Math.max(0, (l.childLevel ?? 0) + deltaLevel),
      };
    });

    const newLayers = [
      ...remainingLayers.slice(0, insertIndex),
      ...updatedMovedLayers,
      ...remainingLayers.slice(insertIndex),
    ];

    if (pos === 'inside' && tId !== 'root-bottom') {
      const gIdx = newLayers.findIndex(l => l.id === tId);
      if (gIdx !== -1 && newLayers[gIdx].type === 'group') {
        newLayers[gIdx] = { ...newLayers[gIdx], collapsed: false };
      }
    }

    const verb = isDuplicate ? 'Duplicate & Move' : 'Reorder';
    const label =
      draggedRootIds.length === 1
        ? `${verb} ${state.layers.find(l => l.id === draggedRootIds[0])?.name ?? 'Layer'}`
        : `${verb} ${draggedRootIds.length} Layers`;

    updateState({ ...state, layers: newLayers }, { action: label });
  };

  const mergeDown = (layerId?: string) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    const targetId = layerId ?? state.activeLayerId;
    const topIdx = state.layers.findIndex(l => l.id === targetId);
    if (topIdx === -1) return;

    const parentMap = getLayerParentMap(state.layers);
    const topLayer = state.layers[topIdx];
    if (topLayer.type === 'group') {
      const descendants = getGroupChildren(topLayer.id, state.layers);
      const groupMembers = [topLayer, ...descendants];
      if (groupMembers.some(l => isLayerEffectivelyLocked(l, state.layers, parentMap))) {
        toast.info('Unlock the group and its layers before merging');
        return;
      }
      const memberIds = new Set(groupMembers.map(l => l.id));
      const pixelMembers = descendants.filter(l => l.type !== 'group');
      const newId = `layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const mergedGroupLayer: Layer = {
        id: newId,
        name: topLayer.name,
        visible: topLayer.visible,
        locked: false,
        opacity: topLayer.opacity,
        blendMode: topLayer.blendMode,
        parentId: topLayer.parentId ?? null,
        childLevel: topLayer.childLevel ?? 0,
        colorTag: topLayer.colorTag,
      };
      const newFrames = state.frames.map(frame => {
        const mergedGrid = compositeLayersToPixelGrid(
          pixelMembers,
          state.layers,
          frame.layerData,
          state.width,
          state.height,
          state.colorMode,
          state.palette,
          true
        );
        const nextLayerData = { ...frame.layerData };
        memberIds.forEach(id => delete nextLayerData[id]);
        nextLayerData[newId] = mergedGrid;
        return { ...frame, layerData: nextLayerData };
      });
      const remaining = state.layers.filter(l => !memberIds.has(l.id));
      const nextAfter = state.layers.slice(topIdx + 1).find(l => !memberIds.has(l.id));
      const insertIdx = nextAfter ? remaining.findIndex(l => l.id === nextAfter.id) : remaining.length;
      const newLayers = [
        ...remaining.slice(0, insertIdx),
        mergedGroupLayer,
        ...remaining.slice(insertIdx),
      ];
      updateState(
        {
          ...state,
          layers: newLayers,
          frames: newFrames,
          activeLayerId: newId,
          selectedLayerIds: [newId],
        },
        { action: `Merge Group: ${topLayer.name}` }
      );
      return;
    }

    if (topIdx <= 0) {
      toast.info('No layer below to merge down into');
      return;
    }
    if (isLayerEffectivelyLocked(topLayer, state.layers, parentMap)) {
      toast.info('Unlock the layer before merging down');
      return;
    }

    // Find the pixel layer directly below in stack order (within same parent or immediate lower sibling)
    let belowIdx = topIdx - 1;
    while (belowIdx >= 0 && state.layers[belowIdx].type === 'group') {
      belowIdx--;
    }
    if (belowIdx < 0) {
      toast.info('No raster layer below to merge down into');
      return;
    }
    const belowLayer = state.layers[belowIdx];
    if (isLayerEffectivelyLocked(belowLayer, state.layers, parentMap)) {
      toast.info(`Target layer "${belowLayer.name}" is locked`);
      return;
    }

    const pair = [belowLayer, topLayer];
    const newFrames = state.frames.map(frame => {
      const mergedGrid = compositeLayersToPixelGrid(
        pair,
        state.layers,
        frame.layerData,
        state.width,
        state.height,
        state.colorMode,
        state.palette,
        false
      );
      const nextLayerData = { ...frame.layerData };
      delete nextLayerData[topLayer.id];
      nextLayerData[belowLayer.id] = mergedGrid;
      return { ...frame, layerData: nextLayerData };
    });

    const newLayers = state.layers
      .filter(l => l.id !== topLayer.id)
      .map(l =>
        l.id === belowLayer.id
          ? { ...l, opacity: 100, blendMode: 'normal' as const }
          : l
      );

    updateState(
      {
        ...state,
        layers: newLayers,
        frames: newFrames,
        activeLayerId: belowLayer.id,
        selectedLayerIds: [belowLayer.id],
      },
      { action: `Merge Down: ${topLayer.name}` }
    );
  };

  const mergeSelectedLayers = () => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    const selected = state.selectedLayerIds.length > 0 ? state.selectedLayerIds : [state.activeLayerId];
    const parentMap = getLayerParentMap(state.layers);

    // Expand any selected groups to include all descendants
    const expandedIds = new Set<string>();
    selected.forEach(id => {
      expandedIds.add(id);
      const layer = state.layers.find(l => l.id === id);
      if (layer?.type === 'group') {
        getGroupChildren(id, state.layers).forEach(d => expandedIds.add(d.id));
      }
    });

    const layersToMerge = state.layers.filter(l => expandedIds.has(l.id));
    const pixelLayers = layersToMerge.filter(l => l.type !== 'group');
    const hasGroup = layersToMerge.some(l => l.type === 'group');
    if (pixelLayers.length < 2 && !hasGroup) {
      toast.info('Select 2 or more layers (or a group) to merge');
      return;
    }
    if (layersToMerge.some(l => isLayerEffectivelyLocked(l, state.layers, parentMap))) {
      toast.info('Unlock all selected layers before merging');
      return;
    }

    const topLayer = layersToMerge[layersToMerge.length - 1];
    const topIdx = state.layers.findIndex(l => l.id === topLayer.id);
    const newId = `layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const mergedLayer: Layer = {
      id: newId,
      name: topLayer.name,
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'normal',
      parentId: topLayer.parentId ?? null,
      childLevel: topLayer.childLevel ?? 0,
      colorTag: topLayer.colorTag,
    };

    const newFrames = state.frames.map(frame => {
      const mergedGrid = compositeLayersToPixelGrid(
        pixelLayers,
        state.layers,
        frame.layerData,
        state.width,
        state.height,
        state.colorMode,
        state.palette,
        false
      );
      const nextLayerData = { ...frame.layerData };
      expandedIds.forEach(id => delete nextLayerData[id]);
      nextLayerData[newId] = mergedGrid;
      return { ...frame, layerData: nextLayerData };
    });

    const remaining = state.layers.filter(l => !expandedIds.has(l.id));
    const nextAfter = state.layers.slice(topIdx + 1).find(l => !expandedIds.has(l.id));
    const insertIdx = nextAfter ? remaining.findIndex(l => l.id === nextAfter.id) : remaining.length;
    const newLayers = [
      ...remaining.slice(0, insertIdx),
      mergedLayer,
      ...remaining.slice(insertIdx),
    ];

    updateState(
      {
        ...state,
        layers: newLayers,
        frames: newFrames,
        activeLayerId: newId,
        selectedLayerIds: [newId],
      },
      { action: `Merge ${layersToMerge.length} Layers` }
    );
  };

  const mergeVisibleLayers = () => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    const parentMap = getLayerParentMap(state.layers);

    const visibleRaster = state.layers.filter(
      l => l.type !== 'group' && isLayerVisible(l, state.layers, parentMap)
    );
    if (visibleRaster.length < 2) {
      toast.info('At least 2 visible layers are needed to merge visible');
      return;
    }

    const removedIds = new Set<string>(visibleRaster.map(l => l.id));
    // Also remove any groups whose descendants were all removed (now empty visible groups)
    state.layers.forEach(l => {
      if (l.type === 'group' && isLayerVisible(l, state.layers, parentMap)) {
        const descendants = getGroupChildren(l.id, state.layers);
        if (descendants.every(d => removedIds.has(d.id) || d.type === 'group')) {
          removedIds.add(l.id);
        }
      }
    });

    const topVisible = visibleRaster[visibleRaster.length - 1];
    const topIdx = state.layers.findIndex(l => l.id === topVisible.id);
    const newId = `layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const mergedLayer: Layer = {
      id: newId,
      name: 'Merged Visible',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'normal',
      parentId: null,
      childLevel: 0,
    };

    const newFrames = state.frames.map(frame => {
      const mergedGrid = compositeLayersToPixelGrid(
        state.layers,
        state.layers,
        frame.layerData,
        state.width,
        state.height,
        state.colorMode,
        state.palette,
        true
      );
      const nextLayerData = { ...frame.layerData };
      removedIds.forEach(id => delete nextLayerData[id]);
      nextLayerData[newId] = mergedGrid;
      return { ...frame, layerData: nextLayerData };
    });

    const remaining = state.layers.filter(l => !removedIds.has(l.id));
    const nextAfter = state.layers.slice(topIdx + 1).find(l => !removedIds.has(l.id));
    const insertIdx = nextAfter ? remaining.findIndex(l => l.id === nextAfter.id) : remaining.length;
    const newLayers = [
      ...remaining.slice(0, insertIdx),
      mergedLayer,
      ...remaining.slice(insertIdx),
    ];

    updateState(
      {
        ...state,
        layers: newLayers,
        frames: newFrames,
        activeLayerId: newId,
        selectedLayerIds: [newId],
      },
      { action: 'Merge Visible Layers' }
    );
  };

  const stampVisibleLayer = () => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    const parentMap = getLayerParentMap(state.layers);
    const visibleRaster = state.layers.filter(
      l => l.type !== 'group' && isLayerVisible(l, state.layers, parentMap)
    );
    if (visibleRaster.length === 0) {
      toast.info('No visible layers to stamp');
      return;
    }

    const newId = `layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const stampLayer: Layer = {
      id: newId,
      name: getNextLayerName(state.layers, 'Stamped'),
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'normal',
      parentId: null,
      childLevel: 0,
    };

    const newFrames = state.frames.map(frame => {
      const stampedGrid = compositeLayersToPixelGrid(
        state.layers,
        state.layers,
        frame.layerData,
        state.width,
        state.height,
        state.colorMode,
        state.palette,
        true
      );
      return {
        ...frame,
        layerData: {
          ...frame.layerData,
          [newId]: stampedGrid,
        },
      };
    });

    updateState(
      {
        ...state,
        layers: [...state.layers, stampLayer],
        frames: newFrames,
        activeLayerId: newId,
        selectedLayerIds: [newId],
      },
      { action: 'Stamp Visible to New Layer' }
    );
  };

  const flattenImage = () => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    if (state.layers.length === 1 && state.layers[0].type !== 'group' && state.layers[0].visible && state.layers[0].opacity === 100 && state.layers[0].blendMode === 'normal') {
      toast.info('Image is already flattened');
      return;
    }

    const newId = `layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const flatLayer: Layer = {
      id: newId,
      name: 'Flattened',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'normal',
      parentId: null,
      childLevel: 0,
    };

    const newFrames = state.frames.map(frame => {
      const flatGrid = compositeLayersToPixelGrid(
        state.layers,
        state.layers,
        frame.layerData,
        state.width,
        state.height,
        state.colorMode,
        state.palette,
        true
      );
      return { ...frame, layerData: { [newId]: flatGrid } };
    });

    if (soloSnapshotRef.current.delete(activeProjectId)) setProjectSoloTarget(activeProjectId, null);
    updateState(
      {
        ...state,
        layers: [flatLayer],
        frames: newFrames,
        activeLayerId: newId,
        selectedLayerIds: [newId],
      },
      { action: 'Flatten Image' }
    );
  };

  const clearLayer = (layerId?: string) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    const parentMap = getLayerParentMap(state.layers);
    const candidates = layerId
      ? [layerId]
      : state.selectedLayerIds.length > 0
        ? state.selectedLayerIds
        : [state.activeLayerId];
    const editableIds = candidates.filter(id => {
      const l = state.layers.find(item => item.id === id);
      return l && l.type !== 'group' && !isLayerEffectivelyLocked(l, state.layers, parentMap);
    });
    if (editableIds.length === 0) {
      toast.info('Select an unlocked pixel layer to clear');
      return;
    }

    const frame = state.frames[state.activeFrameIndex];
    if (!frame) return;
    const totalPixels = state.width * state.height;
    const patches: PixelLayerPatch[] = [];

    const newFrames = state.frames.map((f, idx) => {
      if (idx !== state.activeFrameIndex) return f;
      const nextLayerData = { ...f.layerData };
      editableIds.forEach(id => {
        const basePixels = resolveHydratedPixelGrid(f.layerData[id]);
        if (!basePixels) return;
        const empty = createPixelGrid(totalPixels);
        const patch = buildLayerPatch(id, basePixels, empty, state.width, state.height);
        if (patch) {
          patches.push(patch);
          nextLayerData[id] = empty;
        }
      });
      return { ...f, layerData: nextLayerData };
    });

    if (patches.length === 0) return;

    updateState(
      { ...state, frames: newFrames },
      {
        action: editableIds.length === 1 ? 'Clear Layer' : `Clear ${editableIds.length} Layers`,
        patch: { frameIndex: state.activeFrameIndex, layers: patches },
      }
    );
  };

  const moveLayerInStack = (direction: 'up' | 'down' | 'top' | 'bottom') => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home' || state.layers.length < 2) return;
    const selected = state.selectedLayerIds.length > 0 ? state.selectedLayerIds : [state.activeLayerId];
    const roots = selected.filter(
      id => !selected.some(other => other !== id && isDescendant(id, other, state.layers))
    );
    if (roots.length === 0) return;

    const target = computeStackMoveTarget(state.layers, roots, direction);
    if (!target) return;
    reorderLayers(roots, target.targetId, target.position);
  };

  const selectAdjacentLayer = (direction: 'up' | 'down', extend: boolean = false) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home' || state.layers.length === 0) return;

    const parentMap = getLayerParentMap(state.layers);
    const isCollapsedHidden = (layer: Layer): boolean => {
      let curr: Layer | undefined = layer;
      const visited = new Set<string>();
      while (curr) {
        if (visited.has(curr.id)) break;
        visited.add(curr.id);
        const p = parentMap.get(curr.id);
        if (p) {
          if (p.collapsed) return true;
          curr = p;
        } else {
          break;
        }
      }
      return false;
    };

    const visibleUiIds = state.layers
      .slice()
      .reverse()
      .filter(l => !isCollapsedHidden(l))
      .map(l => l.id);

    const savedAnchor = layerSelectionAnchorRef.current.get(activeProjectId) ?? null;
    const result = computeAdjacentLayerSelection(
      visibleUiIds,
      state.activeLayerId,
      state.selectedLayerIds,
      savedAnchor,
      direction,
      extend
    );
    if (!result) return;
    layerSelectionAnchorRef.current.set(activeProjectId, result.anchorLayerId);

    updateState({
      ...state,
      activeLayerId: result.activeLayerId,
      selectedLayerIds: result.selectedLayerIds,
    });
  };

  const reorderFrames = (from: number, to: number) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    if (from === to || from < 0 || from >= state.frames.length || to < 0 || to >= state.frames.length) return;

    const targetGap = from < to ? to + 1 : to;
    const result = computeFrameBlockReorder(state.frames.length, [from], targetGap);
    if (!result) return;

    const newFrames = result.order.map((oldIdx) => state.frames[oldIdx]);
    const newSelectedIndices = state.selectedFrameIndices.map((idx) => result.oldToNew[idx]);
    const newActive = result.oldToNew[state.activeFrameIndex] ?? to;
    const nextTags = remapTagsOnReorder(state.tags, result.oldToNew, [from]);

    updateState(
        {
          ...state,
          frames: newFrames,
          tags: nextTags,
          activeFrameIndex: newActive,
          selectedFrameIndices: newSelectedIndices,
        },
        { action: 'Reorder Frames' }
    );
  };

  const reorderFrameBlock = (indicesToMove: number[], targetGapIndex: number) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const result = computeFrameBlockReorder(state.frames.length, indicesToMove, targetGapIndex);
    if (!result) return;

    const newFrames = result.order.map((oldIdx) => state.frames[oldIdx]);
    const newActive = result.oldToNew[state.activeFrameIndex] ?? result.movedNewIndices[0] ?? 0;
    const nextTags = remapTagsOnReorder(state.tags, result.oldToNew, indicesToMove);

    updateState(
      {
        ...state,
        frames: newFrames,
        tags: nextTags,
        activeFrameIndex: newActive,
        selectedFrameIndices: result.movedNewIndices,
      },
      { action: indicesToMove.length > 1 ? `Reorder ${indicesToMove.length} Frames` : 'Reorder Frame' }
    );
  };

  const reverseSelectedFrames = () => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    if (state.frames.length < 2) return;

    const sortedSelected = [...state.selectedFrameIndices].sort((a, b) => a - b);
    const targets =
      sortedSelected.length >= 2
        ? sortedSelected
        : state.frames.map((_, i) => i);

    const newFrames = [...state.frames];
    for (let i = 0; i < targets.length; i++) {
      newFrames[targets[i]] = state.frames[targets[targets.length - 1 - i]];
    }

    updateState(
      { ...state, frames: newFrames },
      { action: sortedSelected.length >= 2 ? `Reverse ${targets.length} Frames` : 'Reverse All Frames' }
    );
  };

  const clearCels = (cels: Array<{ layerId: string; frameIndex: number }>) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home' || cels.length === 0) return;
    const state = ensureProjectHydrated(rawState);
    const layerById = new Map(state.layers.map((l) => [l.id, l]));
    const framesByIndex = new Map<number, Set<string>>();

    for (const cel of cels) {
      if (cel.frameIndex < 0 || cel.frameIndex >= state.frames.length) continue;
      const layer = layerById.get(cel.layerId);
      if (!layer || layer.type === 'group' || isLayerEffectivelyLocked(layer, state.layers)) continue;
      if (!state.frames[cel.frameIndex].layerData[cel.layerId]) continue;
      let set = framesByIndex.get(cel.frameIndex);
      if (!set) {
        set = new Set();
        framesByIndex.set(cel.frameIndex, set);
      }
      set.add(cel.layerId);
    }

    if (framesByIndex.size === 0) return;

    const newFrames = state.frames.map((frame, fIdx) => {
      const toClear = framesByIndex.get(fIdx);
      if (!toClear) return frame;
      const nextLayerData = { ...frame.layerData };
      toClear.forEach((lid) => {
        delete nextLayerData[lid];
      });
      return { ...frame, layerData: nextLayerData };
    });

    updateState(
      { ...state, frames: newFrames },
      { action: cels.length > 1 ? `Clear ${cels.length} Cels` : 'Clear Cel' }
    );
  };

  const transferCels = (
    sources: Array<{ layerId: string; frameIndex: number }>,
    deltaRow: number,
    deltaFrame: number,
    visibleLayerIds: string[],
    mode: 'move' | 'copy'
  ) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home' || sources.length === 0) return;
    if (deltaRow === 0 && deltaFrame === 0) return;

    const state = ensureProjectHydrated(rawState);
    const layerById = new Map(state.layers.map((l) => [l.id, l]));
    const rowIndexMap = new Map(visibleLayerIds.map((id, idx) => [id, idx]));

    interface PlannedTransfer {
      srcLayerId: string;
      srcFrame: number;
      dstLayerId: string;
      dstFrame: number;
      pixels: PixelGrid | null;
    }

    const planned: PlannedTransfer[] = [];
    for (const src of sources) {
      const srcRow = rowIndexMap.get(src.layerId);
      if (srcRow === undefined) continue;
      const dstRow = srcRow + deltaRow;
      const dstFrame = src.frameIndex + deltaFrame;
      if (dstRow < 0 || dstRow >= visibleLayerIds.length) continue;
      if (dstFrame < 0 || dstFrame >= state.frames.length) continue;
      const srcLayer = layerById.get(src.layerId);
      const dstLayerId = visibleLayerIds[dstRow];
      const dstLayer = layerById.get(dstLayerId);
      if (!srcLayer || srcLayer.type === 'group') continue;
      if (!dstLayer || dstLayer.type === 'group' || isLayerEffectivelyLocked(dstLayer, state.layers)) continue;
      if (mode === 'move' && isLayerEffectivelyLocked(srcLayer, state.layers)) continue;

      const srcPixels = state.frames[src.frameIndex]?.layerData[src.layerId] ?? null;
      if (srcPixels) markPixelGridShared(srcPixels);
      planned.push({
        srcLayerId: src.layerId,
        srcFrame: src.frameIndex,
        dstLayerId,
        dstFrame,
        pixels: srcPixels,
      });
    }

    if (planned.length === 0) return;

    const newFrames = state.frames.map((frame) => ({
      ...frame,
      layerData: { ...frame.layerData },
    }));

    if (mode === 'move') {
      for (const item of planned) {
        delete newFrames[item.srcFrame].layerData[item.srcLayerId];
      }
    }

    const nextSelectedFrames = new Set<number>();
    const nextSelectedLayers = new Set<string>();
    for (const item of planned) {
      if (item.pixels) {
        newFrames[item.dstFrame].layerData[item.dstLayerId] = item.pixels;
      } else {
        delete newFrames[item.dstFrame].layerData[item.dstLayerId];
      }
      nextSelectedFrames.add(item.dstFrame);
      nextSelectedLayers.add(item.dstLayerId);
    }

    const primary = planned[0];
    updateState(
      {
        ...state,
        frames: newFrames,
        activeFrameIndex: primary.dstFrame,
        activeLayerId: primary.dstLayerId,
        selectedFrameIndices: Array.from(nextSelectedFrames).sort((a, b) => a - b),
        selectedLayerIds: Array.from(nextSelectedLayers),
      },
      {
        action:
          mode === 'copy'
            ? planned.length > 1 ? `Copy ${planned.length} Cels` : 'Copy Cel'
            : planned.length > 1 ? `Move ${planned.length} Cels` : 'Move Cel',
      }
    );
  };

  const duplicateCelToNextFrame = (layerId?: string, frameIndex?: number) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    const targetLayerId = layerId ?? state.activeLayerId;
    const srcFrameIdx = frameIndex ?? state.activeFrameIndex;
    const layer = state.layers.find((l) => l.id === targetLayerId);
    if (!layer || layer.type === 'group' || isLayerEffectivelyLocked(layer, state.layers)) return;
    const srcFrame = state.frames[srcFrameIdx];
    if (!srcFrame) return;

    const srcPixels = srcFrame.layerData[targetLayerId];
    if (srcPixels) markPixelGridShared(srcPixels);

    const nextFrameIdx = srcFrameIdx + 1;
    let newFrames = [...state.frames];
    let nextTags = state.tags;

    if (nextFrameIdx >= newFrames.length) {
      const created: Frame = {
        id: `frame-${Date.now()}`,
        layerData: srcPixels ? { [targetLayerId]: srcPixels } : {},
        ...(srcFrame.duration !== undefined ? { duration: srcFrame.duration } : {}),
      };
      newFrames.push(created);
      nextTags = remapTagsOnDuplicate(state.tags, [srcFrameIdx], nextFrameIdx);
    } else {
      const existingNext = newFrames[nextFrameIdx];
      const nextLayerData = { ...existingNext.layerData };
      if (srcPixels) {
        nextLayerData[targetLayerId] = srcPixels;
      } else {
        delete nextLayerData[targetLayerId];
      }
      newFrames[nextFrameIdx] = { ...existingNext, layerData: nextLayerData };
    }

    updateState(
      {
        ...state,
        frames: newFrames,
        tags: nextTags,
        activeFrameIndex: nextFrameIdx,
        activeLayerId: targetLayerId,
        selectedFrameIndices: [nextFrameIdx],
        selectedLayerIds: [targetLayerId],
      },
      { action: 'Duplicate Cel to Next Frame' }
    );
  };

  const copyCels = (
    cels: Array<{ layerId: string; frameIndex: number }>,
    visibleLayerIds: string[],
    cut = false
  ) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home' || cels.length === 0) return;
    const state = ensureProjectHydrated(rawState);
    const rowIndexMap = new Map(visibleLayerIds.map((id, idx) => [id, idx]));

    const valid = cels
      .map((c) => ({ ...c, row: rowIndexMap.get(c.layerId) ?? -1 }))
      .filter((c) => c.row >= 0 && c.frameIndex >= 0 && c.frameIndex < state.frames.length);
    if (valid.length === 0) return;

    const minRow = Math.min(...valid.map((v) => v.row));
    const minFrame = Math.min(...valid.map((v) => v.frameIndex));

    celClipboardRef.current = valid.map((v) => {
      const pixels = state.frames[v.frameIndex]?.layerData[v.layerId] ?? null;
      return {
        rowOffset: v.row - minRow,
        frameOffset: v.frameIndex - minFrame,
        pixels: pixels ? clonePixelGrid(pixels) : null,
      };
    });
    setHasCelClipboard(true);

    if (cut) {
      clearCels(valid.map(({ layerId, frameIndex }) => ({ layerId, frameIndex })));
    } else {
      toast.info(valid.length > 1 ? `Copied ${valid.length} cels` : 'Copied cel');
    }
  };

  const pasteCels = (
    targetLayerId: string,
    targetFrameIndex: number,
    visibleLayerIds: string[]
  ) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    const clip = celClipboardRef.current;
    if (activeProjectId === 'home' || !clip || clip.length === 0) return;

    const state = ensureProjectHydrated(rawState);
    const baseRow = visibleLayerIds.indexOf(targetLayerId);
    if (baseRow === -1) return;
    const layerById = new Map(state.layers.map((l) => [l.id, l]));

    const newFrames = state.frames.map((frame) => ({
      ...frame,
      layerData: { ...frame.layerData },
    }));
    let pastedCount = 0;

    for (const entry of clip) {
      const dstRow = baseRow + entry.rowOffset;
      const dstFrame = targetFrameIndex + entry.frameOffset;
      if (dstRow < 0 || dstRow >= visibleLayerIds.length) continue;
      if (dstFrame < 0 || dstFrame >= newFrames.length) continue;
      const dstLayerId = visibleLayerIds[dstRow];
      const dstLayer = layerById.get(dstLayerId);
      if (!dstLayer || dstLayer.type === 'group' || isLayerEffectivelyLocked(dstLayer, state.layers)) {
        continue;
      }
      if (entry.pixels) {
        newFrames[dstFrame].layerData[dstLayerId] = clonePixelGrid(entry.pixels);
      } else {
        delete newFrames[dstFrame].layerData[dstLayerId];
      }
      pastedCount++;
    }

    if (pastedCount === 0) return;
    updateState(
      { ...state, frames: newFrames },
      { action: pastedCount > 1 ? `Paste ${pastedCount} Cels` : 'Paste Cel' }
    );
  };

  const syncPaletteInLibrary = (
    library: SavedPalette[],
    activePaletteId: string,
    nextColors: string[]
  ): SavedPalette[] =>
    library.map((p) => (p.id === activePaletteId ? { ...p, colors: nextColors } : p));

  const importPalette = async (file: File) => {
    const { activeProjectId } = latestRef.current;
    if (activeProjectId === 'home') return;
    const lowerName = file.name.toLowerCase();
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'Imported Palette';
    try {
      const readPalette = async (): Promise<{
        colors: string[];
        names?: Record<number, string>;
        displayName: string;
        unsupported?: boolean;
      }> => {
        if (lowerName.endsWith('.ase')) {
          const buffer = await file.arrayBuffer();
          return { colors: await parseASE(buffer), displayName: baseName };
        }
        if (lowerName.endsWith('.gpl')) {
          const text = await file.text();
          const parsed = parseGPLWithNames(text);
          const names = Object.keys(parsed.names).length > 0 ? parsed.names : undefined;
          return {
            colors: parsed.colors,
            names,
            displayName: parsed.name || baseName,
          };
        }
        if (lowerName.endsWith('.hex') || lowerName.endsWith('.txt')) {
          const text = await file.text();
          return { colors: parseHexPalette(text), displayName: baseName };
        }
        if (lowerName.endsWith('.png')) {
          return { colors: await extractColorsFromPNG(file), displayName: baseName };
        }
        return { colors: [], displayName: baseName, unsupported: true };
      };

      const parsedResult = await readPalette();
      if (parsedResult.unsupported) {
        toast.error('Unsupported format. Use .gpl, .hex, .ase, or .png');
        return;
      }
      const { colors, names, displayName } = parsedResult;
      if (colors.length === 0) {
        toast.error('No colors found in palette file.');
        return;
      }
      const newPalette: SavedPalette = {
        id: `pal-${Date.now()}`,
        name: displayName,
        colors,
      };
      updateState(
        (prev) => ({
          ...prev,
          paletteLibrary: [...prev.paletteLibrary, newPalette],
          palette: newPalette.colors,
          paletteNames: names,
          activePaletteId: newPalette.id,
        }),
        { action: `Import Palette: ${displayName}` }
      );
      toast.success(`Imported ${colors.length} colors (${displayName})`);
    } catch (e) {
      console.error(e);
      toast.error('Failed to import palette.');
    }
  };

  const selectPalette = (id: string) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const selected = state.paletteLibrary.find((p) => p.id === id);
    if (!selected || selected.id === state.activePaletteId) return;
    updateState(
      {
        ...state,
        palette: [...selected.colors],
        paletteNames: undefined,
        activePaletteId: selected.id,
      },
      { action: `Select Palette: ${selected.name}` }
    );
  };

  const addPaletteColor = (color: string) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const hex = normalizeHex(color) ?? color;
    const existingIdx = state.palette.findIndex(
      (c) => (normalizeHex(c) ?? c.toLowerCase()) === hex
    );
    if (existingIdx !== -1) {
      toast.info(`${hex.toUpperCase()} is already at swatch #${existingIdx}`);
      return;
    }
    const nextPalette = [...state.palette, hex];
    updateState(
      (prev) => ({
        ...prev,
        palette: nextPalette,
        paletteLibrary: syncPaletteInLibrary(
          prev.paletteLibrary,
          prev.activePaletteId,
          nextPalette
        ),
      }),
      { action: 'Add Palette Color' }
    );
  };

  const previewPaletteColor = (index: number, hex: string) => {
    const { activeProjectId } = latestRef.current;
    if (activeProjectId === 'home') return;
    const normalized = normalizeHex(hex) ?? hex;
    updateState((prev) => {
      if (index < 0 || index >= prev.palette.length) return prev;
      if (prev.palette[index] === normalized) return prev;
      const nextPalette = [...prev.palette];
      nextPalette[index] = normalized;
      return {
        ...prev,
        palette: nextPalette,
        paletteLibrary: syncPaletteInLibrary(
          prev.paletteLibrary,
          prev.activePaletteId,
          nextPalette
        ),
      };
    });
  };

  const revertPalettePreview = (
    snapshotPalette: string[],
    snapshotNames?: Record<number, string>
  ) => {
    const { activeProjectId } = latestRef.current;
    if (activeProjectId === 'home') return;
    updateState((prev) => ({
      ...prev,
      palette: [...snapshotPalette],
      paletteNames: snapshotNames ? { ...snapshotNames } : undefined,
      paletteLibrary: syncPaletteInLibrary(
        prev.paletteLibrary,
        prev.activePaletteId,
        [...snapshotPalette]
      ),
    }));
  };

  const editPaletteColor = (index: number, hex: string, name?: string) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    if (index < 0 || index >= state.palette.length) return;
    const normalized = normalizeHex(hex) ?? hex;
    const nextPalette = [...state.palette];
    nextPalette[index] = normalized;
    const nextNames: Record<number, string> = { ...(state.paletteNames ?? {}) };
    if (name && name.trim()) {
      nextNames[index] = name.trim();
    } else {
      delete nextNames[index];
    }
    const cleanNames = Object.keys(nextNames).length > 0 ? nextNames : undefined;
    updateState(
      (prev) => ({
        ...prev,
        palette: nextPalette,
        paletteNames: cleanNames,
        paletteLibrary: syncPaletteInLibrary(
          prev.paletteLibrary,
          prev.activePaletteId,
          nextPalette
        ),
      }),
      { action: `Edit Swatch #${index}` }
    );
  };

  const insertPaletteColorAt = (index: number, hex: string) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state =
      rawState.colorMode === 'indexed' ? ensureProjectHydrated(rawState) : rawState;
    const normalized = normalizeHex(hex) ?? hex;
    const insertAt = Math.max(0, Math.min(state.palette.length, index));
    const nextPalette = [...state.palette];
    nextPalette.splice(insertAt, 0, normalized);

    let nextNames: Record<number, string> | undefined;
    if (state.paletteNames) {
      const shifted: Record<number, string> = {};
      for (const [k, v] of Object.entries(state.paletteNames)) {
        if (typeof v !== 'string') continue;
        const oldIdx = Number(k);
        shifted[oldIdx >= insertAt ? oldIdx + 1 : oldIdx] = v;
      }
      if (Object.keys(shifted).length > 0) nextNames = shifted;
    }

    let nextFrames = state.frames;
    if (state.colorMode === 'indexed') {
      const remap = state.palette.map((_, i) => (i >= insertAt ? i + 1 : i));
      nextFrames = remapIndexedFrames(state.frames, remap);
    }

    updateState(
      {
        ...state,
        frames: nextFrames,
        palette: nextPalette,
        paletteNames: nextNames,
        paletteLibrary: syncPaletteInLibrary(
          state.paletteLibrary,
          state.activePaletteId,
          nextPalette
        ),
      },
      { action: 'Insert Palette Color' }
    );
  };

  const deletePaletteColors = (indices: number[]) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    if (indices.length === 0) return;
    const state =
      rawState.colorMode === 'indexed' ? ensureProjectHydrated(rawState) : rawState;
    const result = deletePaletteIndices(state.palette, indices, state.paletteNames);
    if (result.deletedCount === 0) {
      toast.info('Palette must keep at least one color');
      return;
    }
    const nextFrames =
      state.colorMode === 'indexed'
        ? remapIndexedFrames(state.frames, result.indexMap)
        : state.frames;
    updateState(
      {
        ...state,
        frames: nextFrames,
        palette: result.palette,
        paletteNames:
          Object.keys(result.paletteNames).length > 0 ? result.paletteNames : undefined,
        paletteLibrary: syncPaletteInLibrary(
          state.paletteLibrary,
          state.activePaletteId,
          result.palette
        ),
      },
      {
        action:
          result.deletedCount === 1
            ? 'Delete Swatch'
            : `Delete ${result.deletedCount} Swatches`,
      }
    );
  };

  const reorderPaletteColors = (fromIndices: number[], targetIndex: number) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state =
      rawState.colorMode === 'indexed' ? ensureProjectHydrated(rawState) : rawState;
    const result = reorderPaletteIndices(
      state.palette,
      fromIndices,
      targetIndex,
      state.paletteNames
    );
    const changed = result.indexMap.some((mapped, idx) => mapped !== idx);
    if (!changed) return;
    const nextFrames =
      state.colorMode === 'indexed'
        ? remapIndexedFrames(state.frames, result.indexMap)
        : state.frames;
    updateState(
      {
        ...state,
        frames: nextFrames,
        palette: result.palette,
        paletteNames:
          Object.keys(result.paletteNames).length > 0 ? result.paletteNames : undefined,
        paletteLibrary: syncPaletteInLibrary(
          state.paletteLibrary,
          state.activePaletteId,
          result.palette
        ),
      },
      { action: 'Reorder Palette' }
    );
  };

  const sortPalette = (mode: PaletteSortMode) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    if (rawState.palette.length <= 1) return;
    const state =
      rawState.colorMode === 'indexed' ? ensureProjectHydrated(rawState) : rawState;
    const result = sortPaletteColors(state.palette, state.paletteNames, mode);
    const changed = result.indexMap.some((mapped, idx) => mapped !== idx);
    if (!changed) {
      toast.info('Palette is already in that order');
      return;
    }
    const nextFrames =
      state.colorMode === 'indexed'
        ? remapIndexedFrames(state.frames, result.indexMap)
        : state.frames;
    const labels: Record<PaletteSortMode, string> = {
      hue: 'Sort Palette by Hue',
      lightness: 'Sort Palette by Lightness',
      chroma: 'Sort Palette by Chroma',
      luminance: 'Sort Palette by Luminance',
      reverse: 'Reverse Palette',
    };
    updateState(
      {
        ...state,
        frames: nextFrames,
        palette: result.palette,
        paletteNames:
          Object.keys(result.paletteNames).length > 0 ? result.paletteNames : undefined,
        paletteLibrary: syncPaletteInLibrary(
          state.paletteLibrary,
          state.activePaletteId,
          result.palette
        ),
      },
      { action: labels[mode] }
    );
  };

  const deduplicateActivePalette = () => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state =
      rawState.colorMode === 'indexed' ? ensureProjectHydrated(rawState) : rawState;
    const result = deduplicatePalette(state.palette, state.paletteNames);
    if (result.removedCount === 0) {
      toast.info('No duplicate colors found');
      return;
    }
    const nextFrames =
      state.colorMode === 'indexed'
        ? remapIndexedFrames(state.frames, result.indexMap)
        : state.frames;
    updateState(
      {
        ...state,
        frames: nextFrames,
        palette: result.palette,
        paletteNames:
          Object.keys(result.paletteNames).length > 0 ? result.paletteNames : undefined,
        paletteLibrary: syncPaletteInLibrary(
          state.paletteLibrary,
          state.activePaletteId,
          result.palette
        ),
      },
      { action: `Deduplicate Palette (-${result.removedCount})` }
    );
    toast.success(`Removed ${result.removedCount} duplicate color${result.removedCount === 1 ? '' : 's'}`);
  };

  const removeUnusedPaletteColors = () => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    const { usedIndices } = getUsedPaletteIndices(
      state.frames,
      state.palette,
      state.colorMode
    );
    if (usedIndices.size === 0) {
      toast.info('No palette colors are currently used on the canvas');
      return;
    }
    const unused: number[] = [];
    for (let i = 0; i < state.palette.length; i++) {
      if (!usedIndices.has(i)) unused.push(i);
    }
    if (unused.length === 0) {
      toast.info('All palette colors are in use');
      return;
    }
    const result = deletePaletteIndices(state.palette, unused, state.paletteNames);
    const nextFrames =
      state.colorMode === 'indexed'
        ? remapIndexedFrames(state.frames, result.indexMap)
        : state.frames;
    updateState(
      {
        ...state,
        frames: nextFrames,
        palette: result.palette,
        paletteNames:
          Object.keys(result.paletteNames).length > 0 ? result.paletteNames : undefined,
        paletteLibrary: syncPaletteInLibrary(
          state.paletteLibrary,
          state.activePaletteId,
          result.palette
        ),
      },
      { action: `Remove ${unused.length} Unused Colors` }
    );
    toast.success(`Removed ${unused.length} unused color${unused.length === 1 ? '' : 's'}`);
  };

  const extractPaletteFromCurrentSprite = () => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const state = ensureProjectHydrated(rawState);
    const extracted = extractPaletteFromSprite(state.frames, state.palette);
    if (extracted.palette.length === 0) {
      toast.info('Sprite has no opaque pixels to extract');
      return;
    }
    const name = `${state.title || 'Sprite'} Palette`;
    const newPalette: SavedPalette = {
      id: `pal-${Date.now()}`,
      name,
      colors: extracted.palette,
    };
    const nextFrames =
      state.colorMode === 'indexed'
        ? remapIndexedFrames(state.frames, extracted.indexMap)
        : state.frames;
    updateState(
      {
        ...state,
        frames: nextFrames,
        paletteLibrary: [...state.paletteLibrary, newPalette],
        palette: newPalette.colors,
        paletteNames: undefined,
        activePaletteId: newPalette.id,
      },
      { action: 'Create Palette from Sprite' }
    );
    toast.success(`Extracted ${extracted.palette.length} colors from sprite`);
  };

  const applyPaletteGradient = (
    fromIndex: number,
    toIndex: number,
    space: RampInterpolationSpace = 'oklch'
  ) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const start = Math.min(fromIndex, toIndex);
    const end = Math.max(fromIndex, toIndex);
    if (start < 0 || end >= state.palette.length || end - start < 2) return;
    const steps = end - start + 1;
    const ramp = interpolateColorRamp(
      state.palette[start],
      state.palette[end],
      steps,
      space
    );
    const nextPalette = [...state.palette];
    for (let i = 0; i < ramp.length; i++) {
      nextPalette[start + i] = ramp[i];
    }
    updateState(
      (prev) => ({
        ...prev,
        palette: nextPalette,
        paletteLibrary: syncPaletteInLibrary(
          prev.paletteLibrary,
          prev.activePaletteId,
          nextPalette
        ),
      }),
      { action: 'Generate Swatch Gradient' }
    );
  };

  const appendPaletteColors = (
    colorsToAdd: string[],
    actionLabel: string = 'Append Palette Colors'
  ) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home' || colorsToAdd.length === 0) return;
    const normalized = colorsToAdd.map((c) => normalizeHex(c) ?? c);
    const nextPalette = [...state.palette, ...normalized];
    updateState(
      (prev) => ({
        ...prev,
        palette: nextPalette,
        paletteLibrary: syncPaletteInLibrary(
          prev.paletteLibrary,
          prev.activePaletteId,
          nextPalette
        ),
      }),
      { action: actionLabel }
    );
  };

  const createNewPalette = (name: string, colors?: string[]) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const initialColors =
      colors && colors.length > 0
        ? Array.from(new Set(colors.map((c) => normalizeHex(c) ?? c)))
        : [normalizeHex(state.primaryColor) ?? '#000000', normalizeHex(state.secondaryColor) ?? '#ffffff'];
    const newPalette: SavedPalette = {
      id: `pal-${Date.now()}`,
      name: name.trim() || `Palette ${state.paletteLibrary.length + 1}`,
      colors: initialColors,
    };
    updateState(
      (prev) => ({
        ...prev,
        paletteLibrary: [...prev.paletteLibrary, newPalette],
        palette: [...newPalette.colors],
        paletteNames: undefined,
        activePaletteId: newPalette.id,
      }),
      { action: `New Palette: ${newPalette.name}` }
    );
  };

  const duplicateActivePalette = () => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const current = state.paletteLibrary.find((p) => p.id === state.activePaletteId);
    const baseName = current?.name || 'Palette';
    const copy: SavedPalette = {
      id: `pal-${Date.now()}`,
      name: `${baseName} Copy`,
      colors: [...state.palette],
    };
    updateState(
      (prev) => ({
        ...prev,
        paletteLibrary: [...prev.paletteLibrary, copy],
        palette: [...copy.colors],
        activePaletteId: copy.id,
      }),
      { action: `Duplicate Palette: ${baseName}` }
    );
  };

  const renameActivePalette = (name: string) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const trimmed = name.trim();
    if (!trimmed) return;
    updateState(
      (prev) => ({
        ...prev,
        paletteLibrary: prev.paletteLibrary.map((p) =>
          p.id === prev.activePaletteId ? { ...p, name: trimmed } : p
        ),
      }),
      { action: `Rename Palette: ${trimmed}` }
    );
  };

  const deleteSavedPalette = (id: string) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    if (state.paletteLibrary.length <= 1) {
      toast.info('Cannot delete the only palette');
      return;
    }
    const target = state.paletteLibrary.find((p) => p.id === id);
    if (!target) return;
    const remaining = state.paletteLibrary.filter((p) => p.id !== id);
    const nextActive =
      id === state.activePaletteId
        ? remaining[0]
        : remaining.find((p) => p.id === state.activePaletteId) ?? remaining[0];
    updateState(
      (prev) => ({
        ...prev,
        paletteLibrary: remaining,
        activePaletteId: nextActive.id,
        palette: [...nextActive.colors],
        paletteNames: id === prev.activePaletteId ? undefined : prev.paletteNames,
      }),
      { action: `Delete Palette: ${target.name}` }
    );
  };

  const resizeCanvas = (
    newWidth: number,
    newHeight: number,
    anchor: string = 'cc',
    options?: CanvasResizeOptions
  ) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const targetW = clampCanvasDim(newWidth, rawState.width);
    const targetH = clampCanvasDim(newHeight, rawState.height);
    const hasOffset =
      (options?.offsetX !== undefined && options.offsetX !== 0) ||
      (options?.offsetY !== undefined && options.offsetY !== 0);
    if (targetW === rawState.width && targetH === rawState.height && !hasOffset) return;

    const state = ensureProjectHydrated(rawState);
    const nextState = applyCanvasResizeToState(state, targetW, targetH, {
      ...options,
      anchor: (options?.anchor ?? anchor) as CanvasResizeOptions['anchor'],
    });

    updateState(nextState, { action: `Resize Canvas to ${targetW}×${targetH}` });
  };

  const resampleSprite = (
    newWidth: number,
    newHeight: number,
    options: SpriteResampleOptions
  ) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const targetW = clampCanvasDim(newWidth, rawState.width);
    const targetH = clampCanvasDim(newHeight, rawState.height);
    if (targetW === rawState.width && targetH === rawState.height) return;

    const state = ensureProjectHydrated(rawState);
    const nextState = applySpriteResampleToState(state, targetW, targetH, options);
    const methodLabel = RESAMPLE_ALGORITHM_INFO[options.algorithm].shortLabel;

    updateState(nextState, {
      action: `Sprite Size ${targetW}×${targetH} (${methodLabel})`,
    });
  };

  const setReferenceImage = (config: ProjectState['referenceImage']) => {
      const { activeProjectId, state } = latestRef.current;
      if (activeProjectId === 'home') return;
      updateState({ ...state, referenceImage: config }, { action: 'Update Reference Image' });
  };

  const setTiled = (tiled: boolean) => {
      const { activeProjectId, state } = latestRef.current;
      if (activeProjectId === 'home') return;
      updateState({ ...state, tiled }, { action: tiled ? 'Enable Tiled Mode' : 'Disable Tiled Mode' });
  };

  const resolveEditableLayerIds = (state: ProjectState, onlyActive: boolean = false): string[] => {
      const candidates = onlyActive
        ? [state.activeLayerId]
        : (state.selectedLayerIds.length > 0 ? state.selectedLayerIds : [state.activeLayerId]);
      const layerMap = new Map(state.layers.map((l) => [l.id, l]));
      const parentMap = getLayerParentMap(state.layers);
      const editable = candidates.filter((id) => {
        const layer = layerMap.get(id);
        return layer && layer.type !== 'group' && !isLayerEffectivelyLocked(layer, state.layers, parentMap);
      });
      if (editable.length === 0) {
        const hasLocked = candidates.some((id) => {
          const l = layerMap.get(id);
          return l ? isLayerEffectivelyLocked(l, state.layers, parentMap) : false;
        });
        toast.info(hasLocked ? 'Selected layer is locked' : 'Select an unlocked pixel layer first');
      }
      return editable;
  };

  const flipPixels = (axis: 'h' | 'v') => {
      const { activeProjectId, state: rawState } = latestRef.current;
      if (activeProjectId === 'home') return;
      const state = ensureProjectHydrated(rawState);
      const { frames, width, height, activeFrameIndex, selection } = state;
      const editableLayerIds = resolveEditableLayerIds(state);
      if (editableLayerIds.length === 0) return;

      const box = selection
          ? getSelectionBoundingBox(selection, width)
          : { x: 0, y: 0, w: width, h: height };
      if (box.w <= 0 || box.h <= 0) return;

      const layerPatches: PixelLayerPatch[] = [];
      const newFrames = frames.map((f, i) => {
          if (i !== activeFrameIndex) return f;
          const newLayerData = { ...f.layerData };
          editableLayerIds.forEach(lId => {
              const basePixels = f.layerData[lId];
              if (!basePixels) return;
              const { grid: updatedPixels, isInPlace } = prepareCoWGrid(basePixels, width * height);
              const beforeRect = isInPlace
                ? extractRectPatch(basePixels, width, box.x, box.y, box.w, box.h)
                : null;

              if (selection) {
                  // Clear original selection pixels
                  selection.forEach(idx => { updatedPixels[idx] = EMPTY_PIXEL; });
              }

              for (let y = 0; y < box.h; y++) {
                  const srcY = box.y + y;
                  const destY = axis === 'v' ? box.y + box.h - 1 - y : srcY;
                  const srcRowOff = srcY * width;
                  const destRowOff = destY * width;
                  const beforeRowOff = y * box.w;
                  for (let x = 0; x < box.w; x++) {
                      const srcX = box.x + x;
                      const destX = axis === 'h' ? box.x + box.w - 1 - x : srcX;

                      const srcIdx = srcRowOff + srcX;
                      const destIdx = destRowOff + destX;

                      if (!selection || selection.has(srcIdx)) {
                          const val = beforeRect ? beforeRect[beforeRowOff + x] : basePixels[srcIdx];
                          if (!selection || val !== EMPTY_PIXEL) {
                              updatedPixels[destIdx] = val;
                          }
                      }
                  }
              }
              newLayerData[lId] = updatedPixels;
              let patch: PixelLayerPatch | null;
              if (beforeRect) {
                const afterRect = extractRectPatch(updatedPixels, width, box.x, box.y, box.w, box.h);
                patch = buildLayerPatchFromRect(
                  lId,
                  box.x,
                  box.y,
                  box.w,
                  box.h,
                  beforeRect,
                  afterRect,
                  updatedPixels,
                  basePixels
                );
              } else {
                patch = buildLayerPatch(lId, basePixels, updatedPixels, width, height, {
                  minX: box.x,
                  minY: box.y,
                  maxX: box.x + box.w - 1,
                  maxY: box.y + box.h - 1,
                });
              }
              if (patch) {
                markPixelGridDelta(updatedPixels, basePixels, { x: patch.x, y: patch.y, w: patch.w, h: patch.h });
                layerPatches.push(patch);
              }
          });
          return { ...f, layerData: newLayerData };
      });

      const newSelection = selection ? selection.flip(axis, box) : null;

      updateState(
          { ...state, frames: newFrames, selection: newSelection },
          {
            action: `Flip ${axis === 'h' ? 'Horizontal' : 'Vertical'}`,
            patch: layerPatches.length > 0 ? {
              frameIndex: activeFrameIndex,
              layers: layerPatches,
              selectionBefore: selection,
              selectionAfter: newSelection,
            } : undefined,
          }
      );
  };

  const centerContent = () => {
      const { activeProjectId, state: rawState } = latestRef.current;
      if (activeProjectId === 'home') return;
      const state = ensureProjectHydrated(rawState);
      const { frames, width, height, activeFrameIndex } = state;
      const editableLayerIds = resolveEditableLayerIds(state);
      if (editableLayerIds.length === 0) return;

      const currentFrame = frames[activeFrameIndex];
      let minX = width, minY = height, maxX = -1, maxY = -1;
      let hasPixels = false;

      editableLayerIds.forEach(lId => {
          const pixels = currentFrame.layerData[lId];
          if (!pixels) return;
          for (let y = 0; y < height; y++) {
              const rowOff = y * width;
              for (let x = 0; x < width; x++) {
                  if (pixels[rowOff + x] !== EMPTY_PIXEL) {
                      if (x < minX) minX = x;
                      if (x > maxX) maxX = x;
                      if (y < minY) minY = y;
                      if (y > maxY) maxY = y;
                      hasPixels = true;
                  }
              }
          }
      });

      if (!hasPixels) return;

      const contentW = maxX - minX + 1;
      const contentH = maxY - minY + 1;
      const targetX = Math.floor((width - contentW) / 2);
      const targetY = Math.floor((height - contentH) / 2);
      const offsetX = targetX - minX;
      const offsetY = targetY - minY;

      if (offsetX === 0 && offsetY === 0) return;

      const patchBounds = {
        minX: Math.max(0, Math.min(minX, targetX)),
        minY: Math.max(0, Math.min(minY, targetY)),
        maxX: Math.min(width - 1, Math.max(maxX, targetX + contentW - 1)),
        maxY: Math.min(height - 1, Math.max(maxY, targetY + contentH - 1)),
      };
      const pbW = patchBounds.maxX - patchBounds.minX + 1;
      const pbH = patchBounds.maxY - patchBounds.minY + 1;
      const layerPatches: PixelLayerPatch[] = [];

      const newFrames = frames.map((f, i) => {
          if (i !== activeFrameIndex) return f;
          const newLayerData = { ...f.layerData };
          editableLayerIds.forEach(lId => {
              const oldPixels = f.layerData[lId];
              if (!oldPixels) return;
              if (!isPixelGridBufferShared(oldPixels)) {
                  const beforeRect = extractRectPatch(oldPixels, width, patchBounds.minX, patchBounds.minY, pbW, pbH);
                  const newPixels = createAliasedPixelGridView(oldPixels);
                  // Clear old content region (outside [minX..maxX, minY..maxY] is already empty)
                  for (let y = minY; y <= maxY; y++) {
                      const rowOff = y * width;
                      newPixels.fill(EMPTY_PIXEL, rowOff + minX, rowOff + maxX + 1);
                  }
                  const srcXRel = minX - patchBounds.minX;
                  for (let y = minY; y <= maxY; y++) {
                      const ny = y + offsetY;
                      if (ny < 0 || ny >= height) continue;
                      const beforeRowOff = (y - patchBounds.minY) * pbW + srcXRel;
                      const dstOff = ny * width + (minX + offsetX);
                      newPixels.set(beforeRect.subarray(beforeRowOff, beforeRowOff + contentW), dstOff);
                  }
                  newLayerData[lId] = newPixels;
                  const afterRect = extractRectPatch(newPixels, width, patchBounds.minX, patchBounds.minY, pbW, pbH);
                  const patch = buildLayerPatchFromRect(
                    lId,
                    patchBounds.minX,
                    patchBounds.minY,
                    pbW,
                    pbH,
                    beforeRect,
                    afterRect,
                    newPixels,
                    oldPixels
                  );
                  if (patch) {
                    markPixelGridDelta(newPixels, oldPixels, { x: patch.x, y: patch.y, w: patch.w, h: patch.h });
                    layerPatches.push(patch);
                  }
              } else {
                  const newPixels = createPixelGrid(width * height);
                  for (let y = minY; y <= maxY; y++) {
                      const ny = y + offsetY;
                      if (ny < 0 || ny >= height) continue;
                      const srcOff = y * width + minX;
                      const dstOff = ny * width + (minX + offsetX);
                      newPixels.set(oldPixels.subarray(srcOff, srcOff + contentW), dstOff);
                  }
                  newLayerData[lId] = newPixels;
                  const patch = buildLayerPatch(lId, oldPixels, newPixels, width, height, patchBounds);
                  if (patch) {
                    markPixelGridDelta(newPixels, oldPixels, { x: patch.x, y: patch.y, w: patch.w, h: patch.h });
                    layerPatches.push(patch);
                  }
              }
          });
          return { ...f, layerData: newLayerData };
      });

      let newSelection = state.selection;
      if (state.selection) {
          const moved = state.selection.translate(offsetX, offsetY);
          newSelection = moved.size > 0 ? moved : null;
      }

      updateState(
          { ...state, frames: newFrames, selection: newSelection },
          {
            action: 'Center Content',
            patch: layerPatches.length > 0 ? {
              frameIndex: activeFrameIndex,
              layers: layerPatches,
              selectionBefore: state.selection,
              selectionAfter: newSelection,
            } : undefined,
          }
      );
  };

  const generateOutline = () => {
      const { activeProjectId, state: rawState } = latestRef.current;
      if (activeProjectId === 'home') return;
      const state = ensureProjectHydrated(rawState);
      const targetProjectId = state.id;
      applyOutlineEffectAsync(state, {
        placement: 'outside',
        matrix: DEFAULT_OUTLINE_MATRIX,
        thickness: 1,
        outlineColor: state.primaryColor || '#000000',
        bgMode: 'transparent',
        scope: state.selection && state.selection.size > 0 ? 'selection' : 'canvas',
        targetLayer: 'active',
        targetFrames: 'current'
      }).then(({ newState, actionSummary }) => {
        if (latestRef.current.activeProjectId !== targetProjectId) return;
        updateState(newState, { action: actionSummary });
      }).catch((err) => {
        console.error('Outline generation failed:', err);
      });
  };

  const strokeSelection = () => {
      const { activeProjectId, state: rawState } = latestRef.current;
      if (activeProjectId === 'home') return;
      const state = ensureProjectHydrated(rawState);
      const { frames, width, height, activeFrameIndex, activeLayerId, selection, primaryColor, colorMode, palette } = state;
      if (!selection || selection.size === 0) return;
      const editableLayerIds = resolveEditableLayerIds(state, true);
      if (editableLayerIds.length === 0) return;

      const strokeColor = resolveColorToPixel(primaryColor, colorMode, palette);
      const box = getSelectionBoundingBox(selection, width);
      if (box.w <= 0 || box.h <= 0) return;
      const layerPatches: PixelLayerPatch[] = [];

      const newFrames = frames.map((f, i) => {
          if (i !== activeFrameIndex) return f;
          const newLayerData = { ...f.layerData };
          const basePixels = f.layerData[activeLayerId];
          const { grid: newPixels, isInPlace } = prepareCoWGrid(basePixels, width * height);
          const beforeRect = isInPlace && basePixels
            ? extractRectPatch(basePixels, width, box.x, box.y, box.w, box.h)
            : null;
          
          selection.forEachCoord((x, y, idx) => {
              const isEdge = x === 0 || x === width - 1 || y === 0 || y === height - 1 ||
                           !selection.has(y * width + (x - 1)) || 
                           !selection.has(y * width + (x + 1)) ||
                           !selection.has((y - 1) * width + x) ||
                           !selection.has((y + 1) * width + x);
              if (isEdge) {
                  newPixels[idx] = strokeColor;
              }
          });
          newLayerData[activeLayerId] = newPixels;
          let patch: PixelLayerPatch | null;
          if (beforeRect) {
            const afterRect = extractRectPatch(newPixels, width, box.x, box.y, box.w, box.h);
            patch = buildLayerPatchFromRect(
              activeLayerId,
              box.x,
              box.y,
              box.w,
              box.h,
              beforeRect,
              afterRect,
              newPixels,
              basePixels
            );
          } else {
            patch = buildLayerPatch(activeLayerId, basePixels, newPixels, width, height, {
              minX: box.x,
              minY: box.y,
              maxX: box.x + box.w - 1,
              maxY: box.y + box.h - 1,
            });
          }
          if (patch) {
            markPixelGridDelta(newPixels, basePixels, { x: patch.x, y: patch.y, w: patch.w, h: patch.h });
            layerPatches.push(patch);
          }
          return { ...f, layerData: newLayerData };
      });

      updateState(
          { ...state, frames: newFrames },
          {
            action: 'Stroke Selection',
            patch: layerPatches.length > 0 ? { frameIndex: activeFrameIndex, layers: layerPatches } : undefined,
          }
      );
  };

  const clearSelection = () => {
      const { activeProjectId, state: rawState } = latestRef.current;
      if (activeProjectId === 'home') return;
      const state = ensureProjectHydrated(rawState);
      const { frames, width, height, activeFrameIndex, selection } = state;
      if (!selection || selection.size === 0) return;
      const editableLayerIds = resolveEditableLayerIds(state);
      if (editableLayerIds.length === 0) return;

      const box = getSelectionBoundingBox(selection, width);
      if (box.w <= 0 || box.h <= 0) return;
      const bounds = { minX: box.x, minY: box.y, maxX: box.x + box.w - 1, maxY: box.y + box.h - 1 };
      const layerPatches: PixelLayerPatch[] = [];

      const newFrames = frames.map((f, i) => {
          if (i !== activeFrameIndex) return f;
          const newLayerData = { ...f.layerData };
          editableLayerIds.forEach(lId => {
              const basePixels = f.layerData[lId];
              if (!basePixels) return;
              const { grid: layerPixels, isInPlace } = prepareCoWGrid(basePixels, width * height);
              const beforeRect = isInPlace
                ? extractRectPatch(basePixels, width, box.x, box.y, box.w, box.h)
                : null;
              selection.forEach(idx => { layerPixels[idx] = EMPTY_PIXEL; });
              newLayerData[lId] = layerPixels;
              let patch: PixelLayerPatch | null;
              if (beforeRect) {
                const afterRect = extractRectPatch(layerPixels, width, box.x, box.y, box.w, box.h);
                patch = buildLayerPatchFromRect(
                  lId,
                  box.x,
                  box.y,
                  box.w,
                  box.h,
                  beforeRect,
                  afterRect,
                  layerPixels,
                  basePixels
                );
              } else {
                patch = buildLayerPatch(lId, basePixels, layerPixels, width, height, bounds);
              }
              if (patch) {
                markPixelGridDelta(layerPixels, basePixels, { x: patch.x, y: patch.y, w: patch.w, h: patch.h });
                layerPatches.push(patch);
              }
          });
          return { ...f, layerData: newLayerData };
      });

      updateState(
          { ...state, frames: newFrames },
          {
            action: `Clear Selection`,
            patch: layerPatches.length > 0 ? { frameIndex: activeFrameIndex, layers: layerPatches } : undefined,
          }
      );
  };

  const copySelection = (): boolean => {
      const { activeProjectId, state: rawState } = latestRef.current;
      if (activeProjectId === 'home') return false;
      const state = ensureProjectHydrated(rawState);
      const { frames, width, height, activeFrameIndex, activeLayerId, selection, colorMode, palette } = state;
      const frame = frames[activeFrameIndex];
      if (!frame) return false;
      const layerPixels = resolveHydratedPixelGrid(frame.layerData[activeLayerId]);
      if (!layerPixels) {
        toast.info('Nothing to copy on active layer');
        return false;
      }

      let copyMask: SelectionMask | null = selection && selection.size > 0 ? selection : null;
      let box = copyMask ? getSelectionBoundingBox(copyMask, width) : getLayersContentBounds(frame.layerData, [activeLayerId], width, height);
      if (!box || box.w <= 0 || box.h <= 0) {
        toast.info('Nothing to copy');
        return false;
      }
      if (!copyMask) {
        copyMask = SelectionMask.fromRect(box.x, box.y, box.w, box.h, width, height);
      }

      const clipPixels = new Uint32Array(box.w * box.h);
      const clipMask = new Uint8Array(box.w * box.h);
      let nonEmptyCount = 0;

      for (let y = box.y; y < box.y + box.h; y++) {
        const rowOff = y * width;
        const localRowOff = (y - box.y) * box.w;
        for (let x = box.x; x < box.x + box.w; x++) {
          if (!copyMask.hasCoord(x, y)) continue;
          const localIdx = localRowOff + (x - box.x);
          clipMask[localIdx] = 1;
          const val = layerPixels[rowOff + x];
          clipPixels[localIdx] = val;
          if (val !== EMPTY_PIXEL) nonEmptyCount++;
        }
      }

      if (nonEmptyCount === 0 && !selection) {
        toast.info('Nothing to copy');
        return false;
      }

      clipboardRef.current = {
        width: box.w,
        height: box.h,
        originX: box.x,
        originY: box.y,
        pixels: clipPixels,
        mask: clipMask,
        colorMode,
        palette: [...palette],
      };
      toast.info(`Copied ${box.w}×${box.h} px`);
      return true;
  };

  const cutSelection = (): boolean => {
      const { activeProjectId, state: rawState } = latestRef.current;
      if (activeProjectId === 'home') return false;
      const state = ensureProjectHydrated(rawState);
      const editableLayerIds = resolveEditableLayerIds(state, true);
      if (editableLayerIds.length === 0) return false;

      if (!copySelection()) return false;
      const clip = clipboardRef.current;
      if (!clip) return false;

      const { frames, width, height, activeFrameIndex, activeLayerId, selection } = state;
      const cutMask = selection && selection.size > 0
        ? selection
        : SelectionMask.fromRect(clip.originX, clip.originY, clip.width, clip.height, width, height);
      const box = getSelectionBoundingBox(cutMask, width);
      if (box.w <= 0 || box.h <= 0) return false;
      const bounds = { minX: box.x, minY: box.y, maxX: box.x + box.w - 1, maxY: box.y + box.h - 1 };
      const layerPatches: PixelLayerPatch[] = [];

      const newFrames = frames.map((f, i) => {
        if (i !== activeFrameIndex) return f;
        const newLayerData = { ...f.layerData };
        const basePixels = f.layerData[activeLayerId];
        if (!basePixels) return f;
        const { grid: layerPixels, isInPlace } = prepareCoWGrid(basePixels, width * height);
        const beforeRect = isInPlace
          ? extractRectPatch(basePixels, width, box.x, box.y, box.w, box.h)
          : null;
        cutMask.forEach((idx) => { layerPixels[idx] = EMPTY_PIXEL; });
        newLayerData[activeLayerId] = layerPixels;

        let patch: PixelLayerPatch | null;
        if (beforeRect) {
          const afterRect = extractRectPatch(layerPixels, width, box.x, box.y, box.w, box.h);
          patch = buildLayerPatchFromRect(
            activeLayerId,
            box.x,
            box.y,
            box.w,
            box.h,
            beforeRect,
            afterRect,
            layerPixels,
            basePixels
          );
        } else {
          patch = buildLayerPatch(activeLayerId, basePixels, layerPixels, width, height, bounds);
        }
        if (patch) {
          markPixelGridDelta(layerPixels, basePixels, { x: patch.x, y: patch.y, w: patch.w, h: patch.h });
          layerPatches.push(patch);
        }
        return { ...f, layerData: newLayerData };
      });

      updateState(
        { ...state, frames: newFrames },
        {
          action: 'Cut Selection',
          patch: layerPatches.length > 0 ? { frameIndex: activeFrameIndex, layers: layerPatches } : undefined,
        }
      );
      return true;
  };

  const pasteSelection = (): boolean => {
      const { activeProjectId, state: rawState } = latestRef.current;
      if (activeProjectId === 'home') return false;
      const clip = clipboardRef.current;
      if (!clip) {
        toast.info('Clipboard is empty');
        return false;
      }
      const state = ensureProjectHydrated(rawState);
      const editableLayerIds = resolveEditableLayerIds(state, true);
      if (editableLayerIds.length === 0) return false;

      const { frames, width, height, activeFrameIndex, activeLayerId, colorMode, palette } = state;

      // Keep original position when inside canvas; otherwise center into the target canvas
      let destX = clip.originX;
      let destY = clip.originY;
      if (destX >= width || destY >= height || destX + clip.width <= 0 || destY + clip.height <= 0) {
        destX = Math.floor((width - clip.width) / 2);
        destY = Math.floor((height - clip.height) / 2);
      }

      const clipMinX = Math.max(0, destX);
      const clipMinY = Math.max(0, destY);
      const clipMaxX = Math.min(width - 1, destX + clip.width - 1);
      const clipMaxY = Math.min(height - 1, destY + clip.height - 1);
      if (clipMaxX < clipMinX || clipMaxY < clipMinY) return false;

      const patchW = clipMaxX - clipMinX + 1;
      const patchH = clipMaxY - clipMinY + 1;
      const bounds = { minX: clipMinX, minY: clipMinY, maxX: clipMaxX, maxY: clipMaxY };
      const nextSelection = SelectionMask.empty(width, height);
      const layerPatches: PixelLayerPatch[] = [];

      const convertClipPixel = (val: PixelValue): PixelValue => {
        if (val === EMPTY_PIXEL) return EMPTY_PIXEL;
        if (clip.colorMode === colorMode) {
          if (colorMode === 'rgba') return val;
          // Indexed -> Indexed: remap via RGB if palettes differ
          const rgb = pixelToRgb(val, clip.palette);
          if (!rgb) return val;
          return encodeIndexedPixel(findNearestPaletteIndex(rgb[0], rgb[1], rgb[2], palette));
        }
        const rgb = pixelToRgb(val, clip.palette);
        if (!rgb) return EMPTY_PIXEL;
        if (colorMode === 'rgba') {
          const alpha = (val >>> 24) !== 0 ? (val >>> 24) & 0xff : 255;
          return packRGBA(rgb[0], rgb[1], rgb[2], alpha);
        }
        return encodeIndexedPixel(findNearestPaletteIndex(rgb[0], rgb[1], rgb[2], palette));
      };

      const newFrames = frames.map((f, i) => {
        if (i !== activeFrameIndex) return f;
        const newLayerData = { ...f.layerData };
        const basePixels = f.layerData[activeLayerId];
        const { grid: layerPixels, isInPlace } = prepareCoWGrid(basePixels, width * height);
        const beforeRect = isInPlace && basePixels
          ? extractRectPatch(basePixels, width, clipMinX, clipMinY, patchW, patchH)
          : null;

        for (let cy = 0; cy < clip.height; cy++) {
          const ty = destY + cy;
          if (ty < 0 || ty >= height) continue;
          const rowOff = ty * width;
          const srcRowOff = cy * clip.width;
          for (let cx = 0; cx < clip.width; cx++) {
            const tx = destX + cx;
            if (tx < 0 || tx >= width) continue;
            const cIdx = srcRowOff + cx;
            if (!clip.mask[cIdx]) continue;
            nextSelection.addCoord(tx, ty);
            const rawVal = clip.pixels[cIdx];
            if (rawVal !== EMPTY_PIXEL) {
              layerPixels[rowOff + tx] = convertClipPixel(rawVal);
            }
          }
        }

        newLayerData[activeLayerId] = layerPixels;
        let patch: PixelLayerPatch | null;
        if (beforeRect) {
          const afterRect = extractRectPatch(layerPixels, width, clipMinX, clipMinY, patchW, patchH);
          patch = buildLayerPatchFromRect(
            activeLayerId,
            clipMinX,
            clipMinY,
            patchW,
            patchH,
            beforeRect,
            afterRect,
            layerPixels,
            basePixels
          );
        } else {
          patch = buildLayerPatch(activeLayerId, basePixels, layerPixels, width, height, bounds);
        }
        if (patch) {
          markPixelGridDelta(layerPixels, basePixels, { x: patch.x, y: patch.y, w: patch.w, h: patch.h });
          layerPatches.push(patch);
        }
        return { ...f, layerData: newLayerData };
      });

      const finalSelection = nextSelection.size > 0 ? nextSelection : null;
      updateState(
        { ...state, frames: newFrames, selection: finalSelection, tool: 'move' },
        {
          action: 'Paste Selection',
          tool: 'move',
          patch: layerPatches.length > 0 ? {
            frameIndex: activeFrameIndex,
            layers: layerPatches,
            selectionBefore: state.selection,
            selectionAfter: finalSelection,
          } : undefined,
        }
      );
      toast.info(`Pasted ${clip.width}×${clip.height} px`);
      return true;
  };

  const expandSelection = (radius: number = 1) => {
      const { activeProjectId, state } = latestRef.current;
      if (activeProjectId === 'home') return;
      if (!state.selection || state.selection.size === 0) return;
      const expanded = state.selection.expand(radius);
      updateState(
        { ...state, selection: expanded.size > 0 ? expanded : null },
        { action: `Expand Selection (${radius}px)` }
      );
  };

  const contractSelection = (radius: number = 1) => {
      const { activeProjectId, state } = latestRef.current;
      if (activeProjectId === 'home') return;
      if (!state.selection || state.selection.size === 0) return;
      const contracted = state.selection.contract(radius);
      updateState(
        { ...state, selection: contracted.size > 0 ? contracted : null },
        { action: `Contract Selection (${radius}px)` }
      );
  };

  const selectLayerPixels = (layerId?: string, mode: SelectionMode = 'replace') => {
      const { activeProjectId, state: rawState } = latestRef.current;
      if (activeProjectId === 'home') return;
      const state = ensureProjectHydrated(rawState);
      const targetId = layerId ?? state.activeLayerId;
      const frame = state.frames[state.activeFrameIndex];
      if (!frame) return;

      const targetLayer = state.layers.find((l) => l.id === targetId);
      let layerMask: SelectionMask;
      if (targetLayer?.type === 'group') {
        const parentMap = getLayerParentMap(state.layers);
        const pixelChildren = getGroupChildren(targetId, state.layers).filter(
          (l) => l.type !== 'group' && isLayerVisible(l, state.layers, parentMap)
        );
        layerMask = new SelectionMask(state.width, state.height);
        for (const child of pixelChildren) {
          const childMask = getLayerNonTransparentSelection(
            frame.layerData[child.id],
            state.width,
            state.height
          );
          if (childMask.size > 0) {
            layerMask = layerMask.size === 0 ? childMask : layerMask.union(childMask);
          }
        }
      } else {
        layerMask = getLayerNonTransparentSelection(frame.layerData[targetId], state.width, state.height);
      }

      let nextSelection: SelectionMask;
      const prev = state.selection;
      if (!prev || prev.size === 0 || mode === 'replace') {
        nextSelection = layerMask;
      } else if (mode === 'add') {
        nextSelection = prev.union(layerMask);
      } else if (mode === 'subtract') {
        nextSelection = prev.subtract(layerMask);
      } else {
        nextSelection = prev.intersect(layerMask);
      }

      const finalSelection = nextSelection.size > 0 ? nextSelection : null;
      updateState(
        { ...state, selection: finalSelection },
        { action: targetLayer?.type === 'group' ? 'Select Group Pixels' : 'Select Layer Pixels' }
      );
  };

  const cropToRect = (
    rawRect: CropRect,
    options?: { action?: string; nextTool?: ToolType }
  ): boolean => {
      const { activeProjectId, state: rawState } = latestRef.current;
      if (activeProjectId === 'home') return false;
      const state = ensureProjectHydrated(rawState);
      const { frames, width, height } = state;
      const box = clampCropRect(rawRect);

      if (box.w <= 0 || box.h <= 0) return false;
      if (box.x === 0 && box.y === 0 && box.w === width && box.h === height) {
        if (options?.nextTool && state.tool !== options.nextTool) {
          updateState({ ...state, tool: options.nextTool });
        }
        return false;
      }

      const newFrames = frames.map(f => {
          const newLayerData: Record<string, PixelGrid> = {};
          Object.keys(f.layerData).forEach(lid => {
              const oldGrid = f.layerData[lid];
              const newGrid = createPixelGrid(box.w * box.h);
              for (let y = 0; y < box.h; y++) {
                  const srcY = box.y + y;
                  if (srcY < 0 || srcY >= height) continue;
                  const srcXStart = Math.max(0, box.x);
                  const srcXEnd = Math.min(width, box.x + box.w);
                  if (srcXEnd <= srcXStart) continue;
                  const dstXStart = srcXStart - box.x;
                  const srcOff = srcY * width + srcXStart;
                  newGrid.set(oldGrid.subarray(srcOff, srcOff + (srcXEnd - srcXStart)), y * box.w + dstXStart);
              }
              newLayerData[lid] = newGrid;
          });
          return { ...f, layerData: newLayerData };
      });

      // Keep slices & reference image aligned with cropped coordinate origin
      const nextSlices = state.slices
        ? state.slices.map(slice => ({
            ...slice,
            keys: slice.keys.map(k => ({
              ...k,
              x: k.x - box.x,
              y: k.y - box.y,
            })),
          }))
        : state.slices;

      const nextGuides = state.guides
        ? state.guides.map((g) => ({
            ...g,
            position: g.position - (g.orientation === 'vertical' ? box.x : box.y),
          }))
        : state.guides;

      const nextReferenceImage = state.referenceImage
        ? {
            ...state.referenceImage,
            x: state.referenceImage.x - box.x,
            y: state.referenceImage.y - box.y,
          }
        : state.referenceImage;

      const nextTool = options?.nextTool ?? state.tool;
      const actionLabel = options?.action || `Crop Canvas (${box.w}×${box.h})`;

      updateState(
          {
            ...state,
            width: box.w,
            height: box.h,
            frames: newFrames,
            slices: nextSlices,
            guides: nextGuides,
            referenceImage: nextReferenceImage,
            selection: null,
            tool: nextTool,
          },
          { action: actionLabel, tool: 'crop' }
      );
      return true;
  };

  const cropCanvas = () => {
      const { activeProjectId, state: rawState } = latestRef.current;
      if (activeProjectId === 'home') return;
      const state = ensureProjectHydrated(rawState);
      const { width, selection } = state;
      if (!selection || selection.size === 0) return;

      const box = getSelectionBoundingBox(selection, width);
      cropToRect(box, { action: `Crop to Selection (${box.w}×${box.h})` });
  };

  const trimTransparentPixels = (
    scope: 'all-frames' | 'current-frame' = 'all-frames'
  ): { status: 'trimmed' | 'empty' | 'already-trimmed'; rect?: CropRect } => {
      const { activeProjectId, state: rawState } = latestRef.current;
      if (activeProjectId === 'home') return { status: 'empty' };
      const state = ensureProjectHydrated(rawState);
      const bounds = getProjectContentBounds(state.frames, state.layers, state.width, state.height, {
        scope,
        activeFrameIndex: state.activeFrameIndex,
      });

      if (!bounds) {
        toast.info('Canvas has no non-transparent pixels to trim.');
        return { status: 'empty' };
      }

      if (bounds.x === 0 && bounds.y === 0 && bounds.w === state.width && bounds.h === state.height) {
        toast.info('Canvas is already tightly cropped to its content.');
        return { status: 'already-trimmed', rect: bounds };
      }

      cropToRect(bounds, { action: `Trim Canvas (${bounds.w}×${bounds.h})` });
      toast.success(`Trimmed canvas to ${bounds.w}×${bounds.h} px`);
      return { status: 'trimmed', rect: bounds };
  };

  const downloadImage = () => {
     const { activeProjectId, state } = latestRef.current;
     if (activeProjectId === 'home') return;
     const canvas = renderFrameToCanvas(state, state.activeFrameIndex);
     const filename = `${state.title}.png`;
     canvas.toBlob((blob) => {
       if (!blob) return;
       const url = URL.createObjectURL(blob);
       const link = document.createElement('a');
       link.download = filename;
       link.href = url;
       link.click();
       setTimeout(() => URL.revokeObjectURL(url), 1000);
     }, 'image/png');
  };

  const downloadSpriteSheet = () => {
     const { activeProjectId, state } = latestRef.current;
     if (activeProjectId === 'home') return;
     const canvas = renderSpriteSheet(state);
     const filename = `${state.title}_spritesheet.png`;
     canvas.toBlob((blob) => {
       if (!blob) return;
       const url = URL.createObjectURL(blob);
       const link = document.createElement('a');
       link.download = filename;
       link.href = url;
       link.click();
       setTimeout(() => URL.revokeObjectURL(url), 1000);
     }, 'image/png');
  };

  const setFrameDuration = (frameIndex: number, duration: number) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const clamped = clampFrameDuration(duration);
    const newFrames = state.frames.map((f, i) => (i === frameIndex ? { ...f, duration: clamped } : f));
    updateState({ ...state, frames: newFrames }, { action: `Set Frame Duration (${clamped}ms)` });
  };

  const setFramesDuration = (frameIndices: number[], duration: number) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home' || frameIndices.length === 0) return;
    const clamped = clampFrameDuration(duration);
    const targetSet = new Set(frameIndices);
    const newFrames = state.frames.map((f, i) => (targetSet.has(i) ? { ...f, duration: clamped } : f));
    updateState(
      { ...state, frames: newFrames },
      {
        action:
          targetSet.size > 1
            ? `Set ${targetSet.size} Frames Duration (${clamped}ms)`
            : `Set Frame Duration (${clamped}ms)`,
      }
    );
  };

  const addTag = (name: string, from: number, to: number, color?: string) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const newTag: FrameTag = {
      id: `tag-${Date.now()}`,
      name,
      from,
      to,
      color: color || '#3b82f6',
      direction: 'forward'
    };
    const newTags = [...(state.tags || []), newTag];
    updateState({ ...state, tags: newTags }, { action: `Add Tag: ${name}` });
  };

  const saveTag = (tag: FrameTag) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const existingTags = state.tags || [];
    const exists = existingTags.some(t => t.id === tag.id);
    const newTags = exists
      ? existingTags.map(t => t.id === tag.id ? tag : t)
      : [...existingTags, tag];
    updateState({ ...state, tags: newTags }, { action: `Save Tag: ${tag.name}` });
  };

  const deleteTag = (tagId: string) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    const newTags = (state.tags || []).filter(t => t.id !== tagId);
    updateState({ ...state, tags: newTags }, { action: 'Delete Tag' });
  };

  const updateSpriteProperties = (props: {
    title?: string;
    pixelRatio?: { width: number; height: number };
    transparentIndex?: number;
    colorMode?: ColorMode;
    grid?: { x: number; y: number; width: number; height: number };
  }) => {
    const { activeProjectId, state: rawState } = latestRef.current;
    if (activeProjectId === 'home') return;
    const nextColorMode = props.colorMode ?? rawState.colorMode;
    if (nextColorMode !== rawState.colorMode) {
      const state = ensureProjectHydrated(rawState);
      const targetProjectId = state.id;
      convertFramesColorModeAsync(
        state.frames,
        state.width,
        state.height,
        nextColorMode,
        state.palette,
        state.ditheringEnabled
      ).then((nextFrames) => {
        if (latestRef.current.activeProjectId !== targetProjectId) return;
        updateState((cur) => ({
          ...cur,
          title: props.title ?? cur.title,
          pixelRatio: props.pixelRatio ?? cur.pixelRatio,
          transparentIndex: props.transparentIndex ?? cur.transparentIndex,
          colorMode: nextColorMode,
          frames: nextFrames,
          grid: props.grid ?? cur.grid,
        }), { action: 'Update Sprite Properties' });
      }).catch((err) => {
        console.error('Color mode conversion failed:', err);
      });
      return;
    }

    updateState({
      ...rawState,
      title: props.title ?? rawState.title,
      pixelRatio: props.pixelRatio ?? rawState.pixelRatio,
      transparentIndex: props.transparentIndex ?? rawState.transparentIndex,
      colorMode: nextColorMode,
      grid: props.grid ?? rawState.grid,
    }, { action: 'Update Sprite Properties' });
  };

  const updateSlices = (slices: Slice[]) => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    updateState({ ...state, slices }, { action: 'Update Slices' });
  };

  const updateGuides = (guides: CanvasGuide[], actionLabel: string = 'Update Guides') => {
    const { activeProjectId, state } = latestRef.current;
    if (activeProjectId === 'home') return;
    updateState({ ...state, guides }, { action: actionLabel });
  };

  const getActiveState = () => latestRef.current.state;
  const getActiveHistoryInfo = () => {
    const inst = latestRef.current.activeInstance;
    return { history: inst.history, historyIndex: inst.historyIndex };
  };

  const actions = {
    setActiveProjectId,
    loadRecentProject,
    clearRecents,
    createProject,
    loadProjectFromFile,
    saveProject,
    saveProjectAs,
    closeProject,
    closeOtherProjects,
    closeProjectsToRight,
    closeSavedProjects,
    closeAllProjects,
    duplicateProject,
    renameProject,
    togglePinProject,
    reorderProjects,
    switchTab,
    switchTabByIndex,
    moveActiveTab,
    updateState,
    undo,
    redo,
    jumpToHistory,
    restoreCurrentHistoryState,
    createSnapshot,
    restoreSnapshot,
    previewSnapshot,
    renameSnapshot,
    deleteSnapshot,
    switchHistoryBranch,
    deleteHistoryBranch,
    purgeFutureHistory,
    clearHistory,
    jumpToLastSaved,
    updateHistorySettings,
    setColorMode,
    getActiveState,
    getActiveHistoryInfo,
    addFrame,
    duplicateFrame,
    duplicateSelectedFrames,
    deleteFrame,
    deleteSelectedFrames,
    insertFrame,
    tweenFrames,
    setFrameDuration,
    setFramesDuration,
    reorderFrameBlock,
    reverseSelectedFrames,
    clearCels,
    transferCels,
    duplicateCelToNextFrame,
    copyCels,
    pasteCels,
    hasCelClipboard,
    addTag,
    saveTag,
    deleteTag,
    updateSpriteProperties,
    updateSlices,
    updateGuides,
    addLayer,
    addLayersFromFiles,
    addGroupLayer,
    groupSelectedLayers,
    ungroupSelectedLayers,
    addLayerToGroup,
    toggleCollapseAllGroups,
    deleteLayer,
    deleteSelectedLayers,
    duplicateLayer,
    duplicateSelectedLayers,
    updateLayer,
    updateLayers,
    toggleAlphaLock,
    soloLayer,
    restoreSolo,
    showAllLayers,
    cycleBlendMode,
    setQuickOpacity,
    mergeDown,
    mergeSelectedLayers,
    mergeVisibleLayers,
    stampVisibleLayer,
    flattenImage,
    clearLayer,
    moveLayerInStack,
    selectAdjacentLayer,
    reorderLayers,
    reorderFrames,
    importPalette,
    selectPalette,
    addPaletteColor,
    previewPaletteColor,
    revertPalettePreview,
    editPaletteColor,
    insertPaletteColorAt,
    deletePaletteColors,
    reorderPaletteColors,
    sortPalette,
    deduplicateActivePalette,
    removeUnusedPaletteColors,
    extractPaletteFromCurrentSprite,
    applyPaletteGradient,
    appendPaletteColors,
    createNewPalette,
    duplicateActivePalette,
    renameActivePalette,
    deleteSavedPalette,
    downloadImage,
    downloadSpriteSheet,
    resizeCanvas,
    resampleSprite,
    setReferenceImage,
    setTiled,
    flipPixels,
    clearSelection,
    copySelection,
    cutSelection,
    pasteSelection,
    expandSelection,
    contractSelection,
    selectLayerPixels,
    cropCanvas,
    cropToRect,
    trimTransparentPixels,
    centerContent,
    generateOutline,
    strokeSelection,
  };

  return {
    actions,
    state,
    projects,
    tabs,
    activeProjectId,
    setActiveProjectId,
    recentProjects,
    loadRecentProject,
    clearRecents,
    createProject,
    loadProjectFromFile,
    saveProject,
    saveProjectAs,
    closeProject,
    closeOtherProjects,
    closeProjectsToRight,
    closeSavedProjects,
    closeAllProjects,
    duplicateProject,
    renameProject,
    togglePinProject,
    reorderProjects,
    switchTab,
    switchTabByIndex,
    moveActiveTab,
    updateState,
    undo,
    redo,
    jumpToHistory,
    restoreCurrentHistoryState,
    createSnapshot,
    restoreSnapshot,
    previewSnapshot,
    renameSnapshot,
    deleteSnapshot,
    switchHistoryBranch,
    deleteHistoryBranch,
    purgeFutureHistory,
    clearHistory,
    jumpToLastSaved,
    updateHistorySettings,
    setColorMode,
    history: activeInstance.history,
    historyIndex: activeInstance.historyIndex,
    lastSavedHistoryIndex: activeInstance.lastSavedHistoryIndex,
    snapshots: activeInstance.snapshots,
    comparingSnapshotId,
    historyBytes: estimateHistoryBytes(activeInstance.history, activeInstance.snapshots),
    historySettings,
    getActiveState,
    getActiveHistoryInfo,
    addFrame,
    duplicateFrame,
    duplicateSelectedFrames,
    deleteFrame,
    deleteSelectedFrames,
    insertFrame,
    tweenFrames,
    setFrameDuration,
    setFramesDuration,
    reorderFrameBlock,
    reverseSelectedFrames,
    clearCels,
    transferCels,
    duplicateCelToNextFrame,
    copyCels,
    pasteCels,
    hasCelClipboard,
    addTag,
    saveTag,
    deleteTag,
    updateSpriteProperties,
    updateSlices,
    updateGuides,
    addLayer,
    addLayersFromFiles,
    addGroupLayer,
    groupSelectedLayers,
    ungroupSelectedLayers,
    addLayerToGroup,
    toggleCollapseAllGroups,
    deleteLayer,
    deleteSelectedLayers,
    duplicateLayer,
    duplicateSelectedLayers,
    updateLayer,
    updateLayers,
    toggleAlphaLock,
    soloLayer,
    restoreSolo,
    soloTargetId: soloTargetIds[activeProjectId] ?? null,
    showAllLayers,
    cycleBlendMode,
    setQuickOpacity,
    mergeDown,
    mergeSelectedLayers,
    mergeVisibleLayers,
    stampVisibleLayer,
    flattenImage,
    clearLayer,
    moveLayerInStack,
    selectAdjacentLayer,
    reorderLayers,
    reorderFrames,
    importPalette,
    selectPalette,
    addPaletteColor,
    previewPaletteColor,
    revertPalettePreview,
    editPaletteColor,
    insertPaletteColorAt,
    deletePaletteColors,
    reorderPaletteColors,
    sortPalette,
    deduplicateActivePalette,
    removeUnusedPaletteColors,
    extractPaletteFromCurrentSprite,
    applyPaletteGradient,
    appendPaletteColors,
    createNewPalette,
    duplicateActivePalette,
    renameActivePalette,
    deleteSavedPalette,
    downloadImage,
    downloadSpriteSheet,
    resizeCanvas,
    resampleSprite,
    setReferenceImage,
    setTiled,
    flipPixels,
    clearSelection,
    copySelection,
    cutSelection,
    pasteSelection,
    expandSelection,
    contractSelection,
    selectLayerPixels,
    cropCanvas,
    cropToRect,
    trimTransparentPixels,
    centerContent,
    generateOutline,
    strokeSelection,
    canUndo: activeInstance.historyIndex > 0,
    canRedo: activeInstance.historyIndex < activeInstance.history.length - 1
  };
}
