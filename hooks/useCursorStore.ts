import { useSyncExternalStore } from 'react';
import { Position } from '../types';

export interface PixelSample {
  hex: string | null;
  r: number;
  g: number;
  b: number;
  a: number;
  alphaPercent: number;
  paletteIndex: number | null;
  isTransparent: boolean;
}

type Listener = () => void;

let currentMousePos: Position | null = null;
let currentDragStartPos: Position | null = null;
let currentLiveZoom: number | null = null;
let currentPixelSample: PixelSample | null = null;

const mouseListeners = new Set<Listener>();
const dragStartListeners = new Set<Listener>();
const zoomListeners = new Set<Listener>();
const pixelSampleListeners = new Set<Listener>();

const emit = (listeners: Set<Listener>) => {
  listeners.forEach((listener) => listener());
};

export const setCursorMousePos = (pos: Position | null) => {
  if (
    currentMousePos === pos ||
    (currentMousePos !== null &&
      pos !== null &&
      currentMousePos.x === pos.x &&
      currentMousePos.y === pos.y)
  ) {
    return;
  }
  currentMousePos = pos;
  emit(mouseListeners);
};

export const setCursorDragStartPos = (pos: Position | null) => {
  if (
    currentDragStartPos === pos ||
    (currentDragStartPos !== null &&
      pos !== null &&
      currentDragStartPos.x === pos.x &&
      currentDragStartPos.y === pos.y)
  ) {
    return;
  }
  currentDragStartPos = pos;
  emit(dragStartListeners);
};

export const setLiveZoom = (zoom: number | null) => {
  if (currentLiveZoom === zoom) return;
  currentLiveZoom = zoom;
  emit(zoomListeners);
};

export const setCursorPixelSample = (sample: PixelSample | null) => {
  if (
    currentPixelSample === sample ||
    (currentPixelSample !== null &&
      sample !== null &&
      currentPixelSample.hex === sample.hex &&
      currentPixelSample.r === sample.r &&
      currentPixelSample.g === sample.g &&
      currentPixelSample.b === sample.b &&
      currentPixelSample.a === sample.a &&
      currentPixelSample.paletteIndex === sample.paletteIndex &&
      currentPixelSample.isTransparent === sample.isTransparent)
  ) {
    return;
  }
  currentPixelSample = sample;
  emit(pixelSampleListeners);
};

export const subscribeCursorMousePos = (listener: Listener) => {
  mouseListeners.add(listener);
  return () => {
    mouseListeners.delete(listener);
  };
};

const subscribeDragStartPos = (listener: Listener) => {
  dragStartListeners.add(listener);
  return () => {
    dragStartListeners.delete(listener);
  };
};

const subscribeLiveZoom = (listener: Listener) => {
  zoomListeners.add(listener);
  return () => {
    zoomListeners.delete(listener);
  };
};

export const subscribeCursorPixelSample = (listener: Listener) => {
  pixelSampleListeners.add(listener);
  return () => {
    pixelSampleListeners.delete(listener);
  };
};

export const getCursorMousePos = () => currentMousePos;
const getDragStartPosSnapshot = () => currentDragStartPos;
const getLiveZoomSnapshot = () => currentLiveZoom;
export const getCursorPixelSample = () => currentPixelSample;

export const useCursorMousePos = (): Position | null =>
  useSyncExternalStore(subscribeCursorMousePos, getCursorMousePos, getCursorMousePos);

export const useCursorDragStartPos = (): Position | null =>
  useSyncExternalStore(subscribeDragStartPos, getDragStartPosSnapshot, getDragStartPosSnapshot);

export const useLiveZoom = (): number | null =>
  useSyncExternalStore(subscribeLiveZoom, getLiveZoomSnapshot, getLiveZoomSnapshot);

export const useCursorPixelSample = (): PixelSample | null =>
  useSyncExternalStore(subscribeCursorPixelSample, getCursorPixelSample, getCursorPixelSample);
