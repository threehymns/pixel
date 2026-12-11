import React from 'react';
import {
  Clock,
  FolderOpen,
  Layers,
  Palette as PaletteIcon,
  Play,
  PlaySquare,
} from '../Icons';
import { DockSlotId } from './workspaceTypes';

export interface PaneMetadataEntry {
  id: string;
  title: string;
  shortLabel: string;
  defaultSlot: DockSlotId;
  shortcut?: string;
  renderIcon: (size?: number) => React.ReactNode;
}

export const PANE_METADATA: Record<string, PaneMetadataEntry> = {
  'file-tree': {
    id: 'file-tree',
    title: 'Files',
    shortLabel: 'Files',
    defaultSlot: 'left',
    shortcut: 'Ctrl+B',
    renderIcon: (size = 13) => <FolderOpen size={size} aria-hidden="true" />,
  },
  palette: {
    id: 'palette',
    title: 'Palette',
    shortLabel: 'Palette',
    defaultSlot: 'left',
    renderIcon: (size = 13) => <PaletteIcon size={size} aria-hidden="true" />,
  },
  layers: {
    id: 'layers',
    title: 'Layers',
    shortLabel: 'Layers',
    defaultSlot: 'right',
    renderIcon: (size = 13) => <Layers size={size} aria-hidden="true" />,
  },
  history: {
    id: 'history',
    title: 'History',
    shortLabel: 'History',
    defaultSlot: 'right',
    renderIcon: (size = 13) => <Clock size={size} aria-hidden="true" />,
  },
  timeline: {
    id: 'timeline',
    title: 'Timeline',
    shortLabel: 'Timeline',
    defaultSlot: 'bottom',
    renderIcon: (size = 13) => <PlaySquare size={size} aria-hidden="true" />,
  },
  preview: {
    id: 'preview',
    title: 'Preview',
    shortLabel: 'Preview',
    defaultSlot: 'bottom',
    renderIcon: (size = 13) => <Play size={size} aria-hidden="true" />,
  },
};

export function getPaneTitle(paneId: string): string {
  return PANE_METADATA[paneId]?.title ?? paneId;
}

export function getSlotLabel(slotId: DockSlotId): string {
  switch (slotId) {
    case 'left':
      return 'Left';
    case 'right':
      return 'Right';
    case 'bottom':
      return 'Bottom';
  }
}
