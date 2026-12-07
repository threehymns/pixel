import { LayerBlendMode, PixelGrid, ToolType } from '../types';

export interface DirtyRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface LiveStrokePayload {
  projectId: string;
  frameIndex: number;
  layerId: string;
  pixels: PixelGrid;
  dirtyRect: DirtyRect | null;
  fullRedraw?: boolean;
}

export interface LiveShapePreview {
  projectId: string;
  tool: 'line' | 'rect' | 'filled-rect' | 'ellipse' | 'filled-ellipse';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  colorHex: string;
  opacity?: number; // 0..1
  isShading: boolean;
  /** When true, Canvas draws vector fill overlay (fast path for large filled shapes). */
  renderVectorFill?: boolean;
}

export interface LiveEyedropperPreview {
  projectId: string;
  x: number;
  y: number;
  pickedHex: string | null;
  previousHex: string;
  target: 'primary' | 'secondary';
  alpha: number; // 0..255
}

export interface LastStrokeAnchor {
  projectId: string;
  layerId: string;
  frameIndex: number;
  tool: ToolType;
  x: number;
  y: number;
}

export interface LiveLayerOpacityPreview {
  layerId: string;
  layerIds?: string[];
  opacity?: number;
  blendMode?: LayerBlendMode;
}

type LiveStrokeListener = (payload: LiveStrokePayload | null) => void;
type LiveShapePreviewListener = (preview: LiveShapePreview | null) => void;
type LiveEyedropperListener = (preview: LiveEyedropperPreview | null) => void;
type LiveLayerOpacityListener = (preview: LiveLayerOpacityPreview | null) => void;

let currentLiveStroke: LiveStrokePayload | null = null;
let currentLiveShapePreview: LiveShapePreview | null = null;
let currentLiveEyedropper: LiveEyedropperPreview | null = null;
let currentLastStrokeAnchor: LastStrokeAnchor | null = null;
let currentLiveLayerOpacity: LiveLayerOpacityPreview | null = null;

const listeners = new Set<LiveStrokeListener>();
const shapePreviewListeners = new Set<LiveShapePreviewListener>();
const eyedropperListeners = new Set<LiveEyedropperListener>();
const layerOpacityListeners = new Set<LiveLayerOpacityListener>();

export const publishLiveStroke = (payload: LiveStrokePayload) => {
  currentLiveStroke = payload;
  listeners.forEach((listener) => listener(payload));
};

export const clearLiveStroke = () => {
  if (currentLiveStroke === null) return;
  currentLiveStroke = null;
  listeners.forEach((listener) => listener(null));
};

export const getLiveStroke = (): LiveStrokePayload | null => currentLiveStroke;

export const subscribeLiveStroke = (listener: LiveStrokeListener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const publishLiveShapePreview = (preview: LiveShapePreview) => {
  currentLiveShapePreview = preview;
  shapePreviewListeners.forEach((listener) => listener(preview));
};

export const clearLiveShapePreview = () => {
  if (currentLiveShapePreview === null) return;
  currentLiveShapePreview = null;
  shapePreviewListeners.forEach((listener) => listener(null));
};

export const getLiveShapePreview = (): LiveShapePreview | null => currentLiveShapePreview;

export const subscribeLiveShapePreview = (listener: LiveShapePreviewListener) => {
  shapePreviewListeners.add(listener);
  return () => {
    shapePreviewListeners.delete(listener);
  };
};

export const publishLiveEyedropper = (preview: LiveEyedropperPreview) => {
  currentLiveEyedropper = preview;
  eyedropperListeners.forEach((listener) => listener(preview));
};

export const clearLiveEyedropper = () => {
  if (currentLiveEyedropper === null) return;
  currentLiveEyedropper = null;
  eyedropperListeners.forEach((listener) => listener(null));
};

export const getLiveEyedropper = (): LiveEyedropperPreview | null => currentLiveEyedropper;

export const subscribeLiveEyedropper = (listener: LiveEyedropperListener) => {
  eyedropperListeners.add(listener);
  return () => {
    eyedropperListeners.delete(listener);
  };
};

export const setLastStrokeAnchor = (anchor: LastStrokeAnchor | null) => {
  currentLastStrokeAnchor = anchor;
};

export const getLastStrokeAnchor = (): LastStrokeAnchor | null => currentLastStrokeAnchor;

export const publishLiveLayerOpacity = (preview: LiveLayerOpacityPreview) => {
  currentLiveLayerOpacity = preview;
  layerOpacityListeners.forEach((listener) => listener(preview));
};

export const clearLiveLayerOpacity = () => {
  if (currentLiveLayerOpacity === null) return;
  currentLiveLayerOpacity = null;
  layerOpacityListeners.forEach((listener) => listener(null));
};

export const getLiveLayerOpacity = (): LiveLayerOpacityPreview | null => currentLiveLayerOpacity;

export const subscribeLiveLayerOpacity = (listener: LiveLayerOpacityListener) => {
  layerOpacityListeners.add(listener);
  return () => {
    layerOpacityListeners.delete(listener);
  };
};
