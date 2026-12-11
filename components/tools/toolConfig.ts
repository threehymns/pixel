import type { ProjectState, ToolPresetSnapshot, ToolType } from '../../types';
import { INITIAL_STATE } from '../../constants';

export type ToolGroupId = 'shapes' | 'effects' | 'selections';

export interface ToolMetadata {
  id: ToolType;
  label: string;
  shortLabel: string;
  shortcut: string;
  group: ToolGroupId | null;
  supportsBrushSize: boolean;
  supportsBrushShape: boolean;
  supportsBrushOpacity: boolean;
  defaultBrushSize: number;
  defaultBrushShape: 'square' | 'circle';
  defaultBrushOpacity: number;
}

export const SHAPE_TOOLS: ToolType[] = [
  'rect',
  'filled-rect',
  'ellipse',
  'filled-ellipse',
];

export const EFFECT_TOOLS: ToolType[] = ['blur', 'sharpen'];

export const SELECTION_TOOL_ORDER: ToolType[] = [
  'rect-select',
  'ellipse-select',
  'lasso-select',
  'poly-lasso-select',
  'magic-wand',
];

export const BRUSH_OPTION_TOOLS: ToolType[] = [
  'pencil',
  'eraser',
  'smudge',
  'line',
  'rect',
  'filled-rect',
  'ellipse',
  'filled-ellipse',
  'blur',
  'sharpen',
  'color-replace',
];

export const OPACITY_TOOLS: ToolType[] = [
  'pencil',
  'eraser',
  'line',
  'rect',
  'filled-rect',
  'ellipse',
  'filled-ellipse',
  'bucket',
  'color-replace',
];

export const TOOL_METADATA: Record<ToolType, ToolMetadata> = {
  pencil: {
    id: 'pencil',
    label: 'Pencil',
    shortLabel: 'Pencil',
    shortcut: 'B',
    group: null,
    supportsBrushSize: true,
    supportsBrushShape: true,
    supportsBrushOpacity: true,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  eraser: {
    id: 'eraser',
    label: 'Eraser',
    shortLabel: 'Eraser',
    shortcut: 'E',
    group: null,
    supportsBrushSize: true,
    supportsBrushShape: true,
    supportsBrushOpacity: true,
    defaultBrushSize: 3,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  line: {
    id: 'line',
    label: 'Line',
    shortLabel: 'Line',
    shortcut: 'L',
    group: null,
    supportsBrushSize: true,
    supportsBrushShape: true,
    supportsBrushOpacity: true,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  rect: {
    id: 'rect',
    label: 'Rectangle',
    shortLabel: 'Rect',
    shortcut: 'U',
    group: 'shapes',
    supportsBrushSize: true,
    supportsBrushShape: true,
    supportsBrushOpacity: true,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  'filled-rect': {
    id: 'filled-rect',
    label: 'Filled Rectangle',
    shortLabel: 'Filled Rect',
    shortcut: 'Shift+U',
    group: 'shapes',
    supportsBrushSize: true,
    supportsBrushShape: true,
    supportsBrushOpacity: true,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  ellipse: {
    id: 'ellipse',
    label: 'Ellipse',
    shortLabel: 'Ellipse',
    shortcut: 'O',
    group: 'shapes',
    supportsBrushSize: true,
    supportsBrushShape: true,
    supportsBrushOpacity: true,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  'filled-ellipse': {
    id: 'filled-ellipse',
    label: 'Filled Ellipse',
    shortLabel: 'Filled Ellipse',
    shortcut: 'Shift+O',
    group: 'shapes',
    supportsBrushSize: true,
    supportsBrushShape: true,
    supportsBrushOpacity: true,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  bucket: {
    id: 'bucket',
    label: 'Paint Bucket',
    shortLabel: 'Bucket',
    shortcut: 'G',
    group: null,
    supportsBrushSize: false,
    supportsBrushShape: false,
    supportsBrushOpacity: true,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  eyedropper: {
    id: 'eyedropper',
    label: 'Eyedropper',
    shortLabel: 'Picker',
    shortcut: 'I',
    group: null,
    supportsBrushSize: false,
    supportsBrushShape: false,
    supportsBrushOpacity: false,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  smudge: {
    id: 'smudge',
    label: 'Smudge / Push',
    shortLabel: 'Smudge',
    shortcut: 'S',
    group: null,
    supportsBrushSize: true,
    supportsBrushShape: true,
    supportsBrushOpacity: false,
    defaultBrushSize: 3,
    defaultBrushShape: 'circle',
    defaultBrushOpacity: 100,
  },
  blur: {
    id: 'blur',
    label: 'Blur',
    shortLabel: 'Blur',
    shortcut: 'R',
    group: 'effects',
    supportsBrushSize: true,
    supportsBrushShape: true,
    supportsBrushOpacity: false,
    defaultBrushSize: 3,
    defaultBrushShape: 'circle',
    defaultBrushOpacity: 100,
  },
  sharpen: {
    id: 'sharpen',
    label: 'Sharpen',
    shortLabel: 'Sharpen',
    shortcut: 'Shift+R',
    group: 'effects',
    supportsBrushSize: true,
    supportsBrushShape: true,
    supportsBrushOpacity: false,
    defaultBrushSize: 3,
    defaultBrushShape: 'circle',
    defaultBrushOpacity: 100,
  },
  'color-replace': {
    id: 'color-replace',
    label: 'Color Replace',
    shortLabel: 'Replace',
    shortcut: 'Shift+C',
    group: null,
    supportsBrushSize: true,
    supportsBrushShape: true,
    supportsBrushOpacity: true,
    defaultBrushSize: 4,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  move: {
    id: 'move',
    label: 'Move / Transform',
    shortLabel: 'Move',
    shortcut: 'V',
    group: null,
    supportsBrushSize: false,
    supportsBrushShape: false,
    supportsBrushOpacity: false,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  crop: {
    id: 'crop',
    label: 'Crop',
    shortLabel: 'Crop',
    shortcut: 'C',
    group: null,
    supportsBrushSize: false,
    supportsBrushShape: false,
    supportsBrushOpacity: false,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  'rect-select': {
    id: 'rect-select',
    label: 'Rectangular Marquee',
    shortLabel: 'Rect Select',
    shortcut: 'M',
    group: 'selections',
    supportsBrushSize: false,
    supportsBrushShape: false,
    supportsBrushOpacity: false,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  'ellipse-select': {
    id: 'ellipse-select',
    label: 'Elliptical Marquee',
    shortLabel: 'Ellipse Select',
    shortcut: 'Shift+M',
    group: 'selections',
    supportsBrushSize: false,
    supportsBrushShape: false,
    supportsBrushOpacity: false,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  'lasso-select': {
    id: 'lasso-select',
    label: 'Freehand Lasso',
    shortLabel: 'Lasso',
    shortcut: 'Q',
    group: 'selections',
    supportsBrushSize: false,
    supportsBrushShape: false,
    supportsBrushOpacity: false,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  'poly-lasso-select': {
    id: 'poly-lasso-select',
    label: 'Polygonal Lasso',
    shortLabel: 'Poly Lasso',
    shortcut: 'Shift+Q',
    group: 'selections',
    supportsBrushSize: false,
    supportsBrushShape: false,
    supportsBrushOpacity: false,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
  'magic-wand': {
    id: 'magic-wand',
    label: 'Magic Wand',
    shortLabel: 'Wand',
    shortcut: 'W',
    group: 'selections',
    supportsBrushSize: false,
    supportsBrushShape: false,
    supportsBrushOpacity: false,
    defaultBrushSize: 1,
    defaultBrushShape: 'square',
    defaultBrushOpacity: 100,
  },
};

export function getDefaultToolPreset(tool: ToolType): ToolPresetSnapshot {
  const meta = TOOL_METADATA[tool];
  return {
    brushSize: meta.defaultBrushSize,
    brushShape: meta.defaultBrushShape,
    ...(meta.supportsBrushOpacity ? { brushOpacity: meta.defaultBrushOpacity } : {}),
  };
}

function snapshotFromState(state: ProjectState, tool: ToolType): ToolPresetSnapshot {
  const meta = TOOL_METADATA[tool];
  return {
    brushSize: state.brushSize,
    brushShape: state.brushShape,
    ...(meta.supportsBrushOpacity ? { brushOpacity: state.brushOpacity ?? 100 } : {}),
  };
}

export function reconcileToolSettingsTransition(
  prev: ProjectState,
  next: ProjectState
): ProjectState {
  const prevMeta = TOOL_METADATA[prev.tool];
  const nextMeta = TOOL_METADATA[next.tool];

  const prevTracks = prevMeta.supportsBrushSize || prevMeta.supportsBrushOpacity;
  const nextTracks = nextMeta.supportsBrushSize || nextMeta.supportsBrushOpacity;

  if (prev.tool === next.tool) {
    if (!nextTracks) return next;
    const brushChanged =
      (nextMeta.supportsBrushSize && (prev.brushSize !== next.brushSize || prev.brushShape !== next.brushShape)) ||
      (nextMeta.supportsBrushOpacity && (prev.brushOpacity ?? 100) !== (next.brushOpacity ?? 100));
    if (!brushChanged) return next;
    if (next.toolSettings !== prev.toolSettings) return next;
    return {
      ...next,
      toolSettings: {
        ...(next.toolSettings ?? {}),
        [next.tool]: snapshotFromState(next, next.tool),
      },
    };
  }

  const nextSettings: Partial<Record<ToolType, ToolPresetSnapshot>> = {
    ...(next.toolSettings ?? prev.toolSettings ?? {}),
  };

  if (prevTracks) {
    nextSettings[prev.tool] = snapshotFromState(prev, prev.tool);
  }

  if (next.linkBrushAcrossTools || !nextTracks) {
    if (nextTracks) {
      nextSettings[next.tool] = snapshotFromState(next, next.tool);
    }
    return {
      ...next,
      toolSettings: nextSettings,
    };
  }

  const saved = nextSettings[next.tool];
  const fallback = getDefaultToolPreset(next.tool);
  const callerSetSize = next.brushSize !== prev.brushSize;
  const callerSetShape = next.brushShape !== prev.brushShape;
  const callerSetOpacity =
    (next.brushOpacity ?? 100) !== (prev.brushOpacity ?? 100);

  const resolvedSize = nextMeta.supportsBrushSize
    ? callerSetSize
      ? next.brushSize
      : (saved?.brushSize ?? fallback.brushSize)
    : next.brushSize;
  const resolvedShape = nextMeta.supportsBrushShape
    ? callerSetShape
      ? next.brushShape
      : (saved?.brushShape ?? fallback.brushShape)
    : next.brushShape;
  const resolvedOpacity = nextMeta.supportsBrushOpacity
    ? callerSetOpacity
      ? (next.brushOpacity ?? 100)
      : (saved?.brushOpacity ?? fallback.brushOpacity ?? 100)
    : next.brushOpacity;

  nextSettings[next.tool] = {
    brushSize: resolvedSize,
    brushShape: resolvedShape,
    ...(nextMeta.supportsBrushOpacity ? { brushOpacity: resolvedOpacity ?? 100 } : {}),
  };

  return {
    ...next,
    brushSize: resolvedSize,
    brushShape: resolvedShape,
    ...(nextMeta.supportsBrushOpacity ? { brushOpacity: resolvedOpacity ?? 100 } : {}),
    toolSettings: nextSettings,
  };
}

export function resetActiveToolSettings(state: ProjectState): ProjectState {
  const tool = state.tool;
  const defaults = getDefaultToolPreset(tool);
  const nextSettings: Partial<Record<ToolType, ToolPresetSnapshot>> = {
    ...(state.toolSettings ?? {}),
  };
  delete nextSettings[tool];

  const patch: Partial<ProjectState> = {
    toolSettings: nextSettings,
  };

  const meta = TOOL_METADATA[tool];
  if (meta.supportsBrushSize) {
    patch.brushSize = defaults.brushSize;
    patch.brushShape = defaults.brushShape;
  }
  if (meta.supportsBrushOpacity) {
    patch.brushOpacity = defaults.brushOpacity ?? 100;
  }

  switch (tool) {
    case 'pencil':
      patch.inkType = 'simple';
      patch.pixelPerfect = false;
      patch.symmetry = { x: false, y: false };
      break;
    case 'smudge':
      patch.smudgeMode = 'blend';
      patch.smudgeStrength = 0.7;
      break;
    case 'blur':
    case 'sharpen':
      patch.effectStrength = 0.5;
      break;
    case 'color-replace':
      patch.colorReplaceTolerance = 0;
      break;
    case 'bucket':
      patch.fillContiguous = true;
      patch.fillTolerance = 0;
      patch.fillSampleAllLayers = false;
      break;
    case 'eyedropper':
      patch.eyedropperSampleAllLayers = true;
      break;
    case 'move':
      patch.rotationAlgorithm = 'nearest';
      break;
    case 'magic-wand':
      patch.wandTolerance = 0;
      patch.wandSampleAllLayers = false;
      patch.selectionMode = 'replace';
      break;
    case 'rect-select':
    case 'ellipse-select':
    case 'lasso-select':
    case 'poly-lasso-select':
      patch.selectionMode = 'replace';
      break;
    default:
      break;
  }

  return {
    ...state,
    ...patch,
  };
}

export function resetAllToolSettings(state: ProjectState): ProjectState {
  const activeDefaults = getDefaultToolPreset(state.tool);
  return {
    ...state,
    brushSize: activeDefaults.brushSize,
    brushShape: activeDefaults.brushShape,
    brushOpacity: activeDefaults.brushOpacity ?? 100,
    toolSettings: {},
    linkBrushAcrossTools: false,
    inkType: 'simple',
    shades: [...INITIAL_STATE.shades],
    pixelPerfect: false,
    symmetry: { x: false, y: false },
    smudgeMode: 'blend',
    smudgeStrength: 0.7,
    effectStrength: 0.5,
    colorReplaceTolerance: 0,
    fillContiguous: true,
    fillTolerance: 0,
    fillSampleAllLayers: false,
    eyedropperSampleAllLayers: true,
    wandTolerance: 0,
    wandSampleAllLayers: false,
    selectionMode: 'replace',
    rotationAlgorithm: 'nearest',
  };
}
