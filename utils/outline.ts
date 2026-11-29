import { PixelGrid, PixelValue, ProjectState, ColorMode, Layer, Frame, SelectionMask } from '../types';
import {
  EMPTY_PIXEL,
  clonePixelGrid,
  createPixelGrid,
  encodeIndexedPixel,
  findNearestPaletteIndex,
  getPackedColor,
  hexToRgb,
  pixelToHex,
} from './pixelBuffer';
import { SelectionMask as SelectionMaskClass } from './selectionMask';

export type OutlinePlacement = 'outside' | 'inside' | 'both';
export type OutlineShapePreset = 'square' | 'circle' | 'horizontal' | 'vertical' | 'custom';

export interface OutlineMatrix {
  nw: boolean; // North-West (-1, -1)
  n: boolean;  // North      ( 0, -1)
  ne: boolean; // North-East ( 1, -1)
  w: boolean;  // West       (-1,  0)
  e: boolean;  // East       ( 1,  0)
  sw: boolean; // South-West (-1,  1)
  s: boolean;  // South      ( 0,  1)
  se: boolean; // South-East ( 1,  1)
}

export interface OutlineOptions {
  placement: OutlinePlacement;
  matrix: OutlineMatrix;
  thickness: number; // 1 to 10
  outlineColor: string; // Hex color
  bgMode: 'transparent' | 'color';
  bgColor?: string; // Optional background hex color to outline against
  scope: 'canvas' | 'selection';
  targetLayer: 'active' | 'new';
  targetFrames: 'current' | 'all';
}

export const DEFAULT_OUTLINE_MATRIX: OutlineMatrix = {
  nw: false,
  n: true,
  ne: false,
  w: true,
  e: true,
  sw: false,
  s: true,
  se: false
};

export const MATRIX_PRESETS: Record<OutlineShapePreset, OutlineMatrix> = {
  circle: {
    nw: false,
    n: true,
    ne: false,
    w: true,
    e: true,
    sw: false,
    s: true,
    se: false
  },
  square: {
    nw: true,
    n: true,
    ne: true,
    w: true,
    e: true,
    sw: true,
    s: true,
    se: true
  },
  horizontal: {
    nw: false,
    n: false,
    ne: false,
    w: true,
    e: true,
    sw: false,
    s: false,
    se: false
  },
  vertical: {
    nw: false,
    n: true,
    ne: false,
    w: false,
    e: false,
    sw: false,
    s: true,
    se: false
  },
  custom: {
    nw: false,
    n: true,
    ne: false,
    w: true,
    e: true,
    sw: false,
    s: true,
    se: false
  }
};

/**
 * Generates kernel directional steps based on the 3x3 matrix.
 */
export const getMatrixOffsets = (matrix: OutlineMatrix): [number, number][] => {
  const offsets: [number, number][] = [];
  if (matrix.nw) offsets.push([-1, -1]);
  if (matrix.n) offsets.push([0, -1]);
  if (matrix.ne) offsets.push([1, -1]);
  if (matrix.w) offsets.push([-1, 0]);
  if (matrix.e) offsets.push([1, 0]);
  if (matrix.sw) offsets.push([-1, 1]);
  if (matrix.s) offsets.push([0, 1]);
  if (matrix.se) offsets.push([1, 1]);
  return offsets;
};

/**
 * Resolves a color string to a PixelValue compatible with the project's colorMode.
 */
export const resolveOutlinePixelValue = (
  colorHex: string,
  colorMode: ColorMode,
  palette: string[]
): PixelValue => {
  if (colorMode === 'rgba') return getPackedColor(colorHex, 255);
  const lowerHex = colorHex.toLowerCase();
  const idx = palette.findIndex(c => c.toLowerCase() === lowerHex);
  if (idx !== -1) return encodeIndexedPixel(idx);

  const [r, g, b] = hexToRgb(colorHex);
  return encodeIndexedPixel(findNearestPaletteIndex(r, g, b, palette));
};

export type OutlineOutputMode = 'combined' | 'outline-only' | 'both';

/**
 * Applies pixel-perfect outline morphology to a single layer's PixelGrid using an
 * O(W*H) multi-source BFS frontier queue (instead of scanning all W*H pixels on every
 * thickness step) and allocates only the requested output buffer(s).
 */
export const processOutlineGrid = (
  sourceGrid: PixelGrid,
  width: number,
  height: number,
  options: OutlineOptions,
  colorMode: ColorMode,
  palette: string[],
  selection: SelectionMask | null,
  outputMode: OutlineOutputMode = 'both'
): {
  resultPixels: PixelGrid;
  outlineOnlyPixels: PixelGrid;
  outlineMask: SelectionMask | null;
  dirtyRect: { x: number; y: number; w: number; h: number } | null;
} => {
  const total = width * height;
  const needCombined = outputMode === 'combined' || outputMode === 'both';
  const needOutlineOnly = outputMode === 'outline-only' || outputMode === 'both';

  const offsets = getMatrixOffsets(options.matrix);
  if (offsets.length === 0) {
    return {
      resultPixels: needCombined ? clonePixelGrid(sourceGrid) : sourceGrid,
      outlineOnlyPixels: needOutlineOnly ? createPixelGrid(total) : new Uint32Array(0),
      outlineMask: null,
      dirtyRect: null,
    };
  }

  const numOffsets = offsets.length;
  const offX = new Int8Array(numOffsets);
  const offY = new Int8Array(numOffsets);
  for (let k = 0; k < numOffsets; k++) {
    offX[k] = offsets[k][0];
    offY[k] = offsets[k][1];
  }

  const resolvedOutlineVal = resolveOutlinePixelValue(options.outlineColor, colorMode, palette);
  const targetBgHex = options.bgMode === 'color' && options.bgColor ? options.bgColor.toLowerCase() : null;
  const targetBgRgb = targetBgHex ? (getPackedColor(targetBgHex, 255) & 0x00ffffff) : -1;
  const useSelection = Boolean(options.scope === 'selection' && selection && selection.size > 0);

  // Build single-pass classification bitmap:
  // bit 0 (1): isBackground
  // bit 1 (2): isForeground (non-background & within selection if scoped)
  const flags = new Uint8Array(total);
  let fgMinX = width;
  let fgMinY = height;
  let fgMaxX = -1;
  let fgMaxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const val = sourceGrid[idx];
      let bg = val === EMPTY_PIXEL;
      if (!bg && targetBgHex) {
        if ((val >>> 24) !== 0) {
          bg = (val & 0x00ffffff) === targetBgRgb;
        } else {
          const hex = pixelToHex(val, palette);
          bg = hex ? hex.toLowerCase() === targetBgHex : true;
        }
      }
      if (bg) {
        flags[idx] = 1;
      } else if (!useSelection || selection!.has(idx)) {
        flags[idx] = 2;
        if (x < fgMinX) fgMinX = x;
        if (x > fgMaxX) fgMaxX = x;
        if (y < fgMinY) fgMinY = y;
        if (y > fgMaxY) fgMaxY = y;
      }
    }
  }

  if (fgMaxX < fgMinX || fgMaxY < fgMinY) {
    return {
      resultPixels: needCombined ? clonePixelGrid(sourceGrid) : sourceGrid,
      outlineOnlyPixels: needOutlineOnly ? createPixelGrid(total) : new Uint32Array(0),
      outlineMask: null,
      dirtyRect: null,
    };
  }

  const resultPixels: PixelGrid = needCombined ? clonePixelGrid(sourceGrid) : sourceGrid;
  const outlineOnlyPixels: PixelGrid = needOutlineOnly ? createPixelGrid(total) : new Uint32Array(0);
  const thickness = Math.max(1, options.thickness | 0);
  const needSelectionExpansion = Boolean(selection && selection.size > 0);
  const outlineMask = needSelectionExpansion ? SelectionMaskClass.empty(width, height) : null;

  let dirtyMinX = width;
  let dirtyMinY = height;
  let dirtyMaxX = -1;
  let dirtyMaxY = -1;

  const paintOutlinePixel = (idx: number, x: number, y: number) => {
    if (needCombined) resultPixels[idx] = resolvedOutlineVal;
    if (needOutlineOnly) outlineOnlyPixels[idx] = resolvedOutlineVal;
    if (outlineMask) outlineMask.add(idx);
    if (x < dirtyMinX) dirtyMinX = x;
    if (x > dirtyMaxX) dirtyMaxX = x;
    if (y < dirtyMinY) dirtyMinY = y;
    if (y > dirtyMaxY) dirtyMaxY = y;
  };

  // --- OUTSIDE OUTLINE (Multi-Source BFS Frontier) ---
  // Original semantics: pixel (x,y) becomes outside outline at step s if isBackground(x,y)
  // and neighbor (x - dx, y - dy) was in previous frontier -> equivalently, expanding FROM
  // frontier pixel (fx, fy) reaches (fx + dx, fy + dy)!
  if (options.placement === 'outside' || options.placement === 'both') {
    const visited = new Uint8Array(total);
    let frontier = new Int32Array(Math.min(total, Math.max(1024, (fgMaxX - fgMinX + fgMaxY - fgMinY + 4) * 4)));
    let frontierLen = 0;

    const pushFrontier = (arr: Int32Array, len: number, val: number): [Int32Array, number] => {
      if (len >= arr.length) {
        const grown = new Int32Array(Math.min(total, arr.length * 2));
        grown.set(arr);
        arr = grown;
      }
      arr[len] = val;
      return [arr, len + 1];
    };

    // Step 1: seed directly from foreground boundary pixels expanding into background neighbors
    for (let y = fgMinY; y <= fgMaxY; y++) {
      const rowOff = y * width;
      for (let x = fgMinX; x <= fgMaxX; x++) {
        const idx = rowOff + x;
        if ((flags[idx] & 2) === 0) continue;

        for (let k = 0; k < numOffsets; k++) {
          const nx = x + offX[k];
          const ny = y + offY[k];
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
            const nIdx = ny * width + nx;
            if ((flags[nIdx] & 1) !== 0 && visited[nIdx] === 0) {
              visited[nIdx] = 1;
              paintOutlinePixel(nIdx, nx, ny);
              if (thickness > 1) {
                [frontier, frontierLen] = pushFrontier(frontier, frontierLen, nIdx);
              }
            }
          }
        }
      }
    }

    // Steps 2..thickness: expand only the thin frontier ring
    if (thickness > 1 && frontierLen > 0) {
      let nextFrontier = new Int32Array(Math.max(1024, frontierLen * 2));
      for (let step = 1; step < thickness && frontierLen > 0; step++) {
        let nextLen = 0;
        for (let i = 0; i < frontierLen; i++) {
          const curIdx = frontier[i];
          const cx = curIdx % width;
          const cy = (curIdx / width) | 0;
          for (let k = 0; k < numOffsets; k++) {
            const nx = cx + offX[k];
            const ny = cy + offY[k];
            if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
              const nIdx = ny * width + nx;
              if ((flags[nIdx] & 1) !== 0 && visited[nIdx] === 0) {
                visited[nIdx] = 1;
                paintOutlinePixel(nIdx, nx, ny);
                if (step + 1 < thickness) {
                  [nextFrontier, nextLen] = pushFrontier(nextFrontier, nextLen, nIdx);
                }
              }
            }
          }
        }
        const tmp = frontier;
        frontier = nextFrontier;
        nextFrontier = tmp;
        frontierLen = nextLen;
      }
    }
  }

  // --- INSIDE OUTLINE (Multi-Source Inward Erosion BFS) ---
  // Original semantics: foreground pixel (x,y) erodes at step s if any neighbor (x + dx, y + dy)
  // is out-of-bounds or not in remaining foreground -> equivalently, once a pixel (ex, ey) is
  // eroded at step s, its foreground neighbor (ex - dx, ey - dy) erodes at step s + 1!
  if (options.placement === 'inside' || options.placement === 'both') {
    const eroded = new Uint8Array(total);
    let frontier = new Int32Array(Math.min(total, Math.max(1024, (fgMaxX - fgMinX + fgMaxY - fgMinY + 4) * 4)));
    let frontierLen = 0;

    const pushFrontier = (arr: Int32Array, len: number, val: number): [Int32Array, number] => {
      if (len >= arr.length) {
        const grown = new Int32Array(Math.min(total, arr.length * 2));
        grown.set(arr);
        arr = grown;
      }
      arr[len] = val;
      return [arr, len + 1];
    };

    // Step 1: find initial interior border pixels adjacent to non-foreground or canvas edge
    for (let y = fgMinY; y <= fgMaxY; y++) {
      const rowOff = y * width;
      for (let x = fgMinX; x <= fgMaxX; x++) {
        const idx = rowOff + x;
        if ((flags[idx] & 2) === 0) continue;

        let isBorder = false;
        for (let k = 0; k < numOffsets; k++) {
          const nx = x + offX[k];
          const ny = y + offY[k];
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
            isBorder = true;
            break;
          }
          if ((flags[ny * width + nx] & 2) === 0) {
            isBorder = true;
            break;
          }
        }

        if (isBorder) {
          eroded[idx] = 1;
          paintOutlinePixel(idx, x, y);
          if (thickness > 1) {
            [frontier, frontierLen] = pushFrontier(frontier, frontierLen, idx);
          }
        }
      }
    }

    // Steps 2..thickness: peel inward strictly along the eroded frontier
    if (thickness > 1 && frontierLen > 0) {
      let nextFrontier = new Int32Array(Math.max(1024, frontierLen * 2));
      for (let step = 1; step < thickness && frontierLen > 0; step++) {
        let nextLen = 0;
        for (let i = 0; i < frontierLen; i++) {
          const curIdx = frontier[i];
          const cx = curIdx % width;
          const cy = (curIdx / width) | 0;
          for (let k = 0; k < numOffsets; k++) {
            const nx = cx - offX[k];
            const ny = cy - offY[k];
            if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
              const nIdx = ny * width + nx;
              if ((flags[nIdx] & 2) !== 0 && eroded[nIdx] === 0) {
                eroded[nIdx] = 1;
                paintOutlinePixel(nIdx, nx, ny);
                if (step + 1 < thickness) {
                  [nextFrontier, nextLen] = pushFrontier(nextFrontier, nextLen, nIdx);
                }
              }
            }
          }
        }
        const tmp = frontier;
        frontier = nextFrontier;
        nextFrontier = tmp;
        frontierLen = nextLen;
      }
    }
  }

  const dirtyRect =
    dirtyMaxX >= dirtyMinX && dirtyMaxY >= dirtyMinY
      ? { x: dirtyMinX, y: dirtyMinY, w: dirtyMaxX - dirtyMinX + 1, h: dirtyMaxY - dirtyMinY + 1 }
      : null;

  return { resultPixels, outlineOnlyPixels, outlineMask, dirtyRect };
};

/**
 * Applies outline effect across the entire ProjectState according to options.
 * Handles active layer vs new layer, and current frame vs all frames.
 */
export const applyOutlineEffect = (
  state: ProjectState,
  options: OutlineOptions
): {
  newState: ProjectState;
  actionSummary: string;
} => {
  const { width, height, activeLayerId, activeFrameIndex, frames, layers, colorMode, palette, selection } = state;
  const activeLayer = layers.find(l => l.id === activeLayerId);
  const activeLayerName = activeLayer?.name || 'Layer';

  const newLayers = [...layers];
  let newActiveLayerId = activeLayerId;
  let targetLayerId = activeLayerId;

  if (options.targetLayer === 'new') {
    const newId = `layer-outline-${Date.now()}`;
    const baseName = `${activeLayerName} Outline`;
    let name = baseName;
    let counter = 1;
    while (newLayers.some(l => l.name === name)) {
      name = `${baseName} ${counter++}`;
    }

    const activeIdx = layers.findIndex(l => l.id === activeLayerId);
    const insertIdx = options.placement === 'outside' ? Math.max(0, activeIdx) : activeIdx + 1;

    const newLayer: Layer = {
      id: newId,
      name,
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'normal',
      childLevel: activeLayer?.childLevel ?? 0,
      parentId: activeLayer?.parentId ?? null
    };

    newLayers.splice(insertIdx, 0, newLayer);
    targetLayerId = newId;
    newActiveLayerId = newId;
  }

  const framesToProcess = options.targetFrames === 'all'
    ? frames.map((_, i) => i)
    : [activeFrameIndex];

  let expandedSelection: SelectionMask | null = selection ? selection.clone() : null;
  const outputMode: OutlineOutputMode = options.targetLayer === 'new' ? 'outline-only' : 'combined';

  const newFrames: Frame[] = frames.map((frame, fIdx) => {
    if (!framesToProcess.includes(fIdx)) {
      // Leave newly created outline layer sparse on non-processed frames
      return frame;
    }

    const sourceGrid = frame.layerData[activeLayerId];
    if (!sourceGrid) return frame;

    const { resultPixels, outlineOnlyPixels, outlineMask } = processOutlineGrid(
      sourceGrid,
      width,
      height,
      options,
      colorMode,
      palette,
      selection,
      outputMode
    );

    if (expandedSelection && outlineMask && outlineMask.size > 0) {
      expandedSelection = expandedSelection.union(outlineMask);
    }

    const newLayerData = { ...frame.layerData };
    if (options.targetLayer === 'new') {
      newLayerData[targetLayerId] = outlineOnlyPixels;
    } else {
      newLayerData[activeLayerId] = resultPixels;
    }

    return {
      ...frame,
      layerData: newLayerData
    };
  });

  const newSelection = expandedSelection && expandedSelection.size > 0 ? expandedSelection : null;

  const placementLabel = options.placement.charAt(0).toUpperCase() + options.placement.slice(1);
  const actionSummary = `Outline (${placementLabel}, ${options.thickness}px)`;

  return {
    newState: {
      ...state,
      layers: newLayers,
      frames: newFrames,
      activeLayerId: newActiveLayerId,
      selectedLayerIds: [newActiveLayerId],
      selection: newSelection
    },
    actionSummary
  };
};
