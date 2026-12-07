import { LayerBlendMode, PixelGrid } from '../types';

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
  tool: 'filled-rect' | 'filled-ellipse';
  left: number;
  top: number;
  right: number;
  bottom: number;
  colorHex: string;
  isShading: boolean;
}

export interface LiveLayerOpacityPreview {
  layerId: string;
  layerIds?: string[];
  opacity?: number;
  blendMode?: LayerBlendMode;
}

type LiveStrokeListener = (payload: LiveStrokePayload | null) => void;
type LiveShapePreviewListener = (preview: LiveShapePreview | null) => void;
type LiveLayerOpacityListener = (preview: LiveLayerOpacityPreview | null) => void;

let currentLiveStroke: LiveStrokePayload | null = null;
let currentLiveShapePreview: LiveShapePreview | null = null;
let currentLiveLayerOpacity: LiveLayerOpacityPreview | null = null;
const listeners = new Set<LiveStrokeListener>();
const shapePreviewListeners = new Set<LiveShapePreviewListener>();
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
