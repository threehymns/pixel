import { useSyncExternalStore } from 'react';
import { Position } from '../types';

export interface CanvasViewportSnapshot {
  projectId: string;
  pan: Position;
  zoom: number;
  containerWidth: number;
  containerHeight: number;
  spriteWidth: number;
  spriteHeight: number;
}

export type CanvasViewportCommand =
  | { type: 'center-on'; projectId: string; spriteX: number; spriteY: number; commit?: boolean }
  | {
      type: 'set-zoom';
      projectId: string;
      zoom: number;
      centerSprite?: boolean;
      commit?: boolean;
    }
  | { type: 'fit'; projectId: string }
  | {
      type: 'fit-rect';
      projectId: string;
      rect: { x: number; y: number; w: number; h: number };
    };

type ViewportListener = () => void;
type CommandListener = (command: CanvasViewportCommand) => void;

let currentViewport: CanvasViewportSnapshot | null = null;
const viewportListeners = new Set<ViewportListener>();
const commandListeners = new Set<CommandListener>();

const emitViewport = () => {
  viewportListeners.forEach((listener) => listener());
};

export const publishCanvasViewport = (next: CanvasViewportSnapshot | null) => {
  if (
    currentViewport === next ||
    (currentViewport !== null &&
      next !== null &&
      currentViewport.projectId === next.projectId &&
      currentViewport.pan.x === next.pan.x &&
      currentViewport.pan.y === next.pan.y &&
      currentViewport.zoom === next.zoom &&
      currentViewport.containerWidth === next.containerWidth &&
      currentViewport.containerHeight === next.containerHeight &&
      currentViewport.spriteWidth === next.spriteWidth &&
      currentViewport.spriteHeight === next.spriteHeight)
  ) {
    return;
  }
  currentViewport = next;
  emitViewport();
};

export const getCanvasViewport = (): CanvasViewportSnapshot | null => currentViewport;

export const subscribeCanvasViewport = (listener: ViewportListener) => {
  viewportListeners.add(listener);
  return () => {
    viewportListeners.delete(listener);
  };
};

export const useCanvasViewport = (): CanvasViewportSnapshot | null =>
  useSyncExternalStore(subscribeCanvasViewport, getCanvasViewport, getCanvasViewport);

export const subscribeCanvasViewportCommand = (listener: CommandListener) => {
  commandListeners.add(listener);
  return () => {
    commandListeners.delete(listener);
  };
};

export const dispatchCanvasViewportCommand = (command: CanvasViewportCommand) => {
  commandListeners.forEach((listener) => listener(command));
};

export const requestCanvasCenterOn = (
  projectId: string,
  spriteX: number,
  spriteY: number,
  options?: { commit?: boolean }
) => {
  dispatchCanvasViewportCommand({
    type: 'center-on',
    projectId,
    spriteX,
    spriteY,
    commit: options?.commit,
  });
};

export const requestCanvasZoom = (
  projectId: string,
  zoom: number,
  options?: { centerSprite?: boolean; commit?: boolean }
) => {
  dispatchCanvasViewportCommand({
    type: 'set-zoom',
    projectId,
    zoom,
    ...(options?.centerSprite !== undefined ? { centerSprite: options.centerSprite } : {}),
    commit: options?.commit,
  });
};

export const requestCanvasFit = (projectId: string) => {
  dispatchCanvasViewportCommand({
    type: 'fit',
    projectId,
  });
};

export const requestCanvasFitRect = (
  projectId: string,
  rect: { x: number; y: number; w: number; h: number }
) => {
  dispatchCanvasViewportCommand({
    type: 'fit-rect',
    projectId,
    rect,
  });
};
