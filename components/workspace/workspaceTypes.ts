export type DockSlotId = 'left' | 'right' | 'bottom';

export type PaneId =
  | 'file-tree'
  | 'palette'
  | 'layers'
  | 'history'
  | 'timeline'
  | 'preview';

export const DOCK_SLOTS: readonly DockSlotId[] = ['left', 'right', 'bottom'];

export const ALL_PANE_IDS: readonly PaneId[] = [
  'file-tree',
  'palette',
  'layers',
  'history',
  'timeline',
  'preview',
];

export type SplitDirection = 'vertical' | 'horizontal';

export type UiVisibilityMode = 'full' | 'no-docks' | 'canvas-only';

export type DragZonePosition =
  | 'tab-bar'
  | 'body-top'
  | 'body-bottom'
  | 'body-left'
  | 'body-right';

export interface PaneGroup {
  id: string;
  panes: string[];
  activePaneId: string;
}

export interface SlotState {
  groups: PaneGroup[];
  splitDirection: SplitDirection;
  groupSizes?: number[];
  visible: boolean;
  size?: number;
}

export interface WorkspaceLayout {
  left: SlotState;
  right: SlotState;
  bottom: SlotState;
}

export interface FloatingPane {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  shaded?: boolean;
  lastDockSlot?: DockSlotId;
}

export interface DragOverZone {
  slotId: string;
  groupId?: string;
  position: DragZonePosition;
}

export interface WorkspacePreset {
  id: string;
  name: string;
  description: string;
  builtIn?: boolean;
  slots: WorkspaceLayout;
  floatingPanes: FloatingPane[];
}

export interface TabMenuPayload {
  paneId: string;
  slotId: DockSlotId | 'floating';
  groupId?: string;
}

export const SLOT_SIZE_LIMITS: Record<
  DockSlotId,
  { min: number; max: number; defaultSize: number }
> = {
  left: { min: 160, max: 480, defaultSize: 224 },
  right: { min: 180, max: 480, defaultSize: 264 },
  bottom: { min: 120, max: 420, defaultSize: 210 },
};

export const FLOATING_SIZE_LIMITS = {
  minWidth: 200,
  minHeight: 160,
  maxWidth: 760,
  maxHeight: 720,
  defaultWidth: 288,
  defaultHeight: 336,
  headerHeight: 30,
  baseZIndex: 40,
} as const;
