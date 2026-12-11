import React from 'react';
import { Resizable, ResizableHandle, ResizablePanel } from '../ui/resizable';
import { createMenuController } from '../ui/menu';
import type { WorkspaceLayoutActions } from '../../hooks/useLayout';
import { DockGroup } from './DockGroup';
import { getSlotLabel } from './paneMetadata';
import { DockSlotId, DragOverZone, SlotState, TabMenuPayload } from './workspaceTypes';

export interface DockSlotProps {
  slotId: DockSlotId;
  slot: SlotState;
  layoutVersion: number;
  closedPanes: string[];
  workspaceLocked: boolean;
  hasDraggedPane: boolean;
  isDragOverSlot: boolean;
  dragOverZone: DragOverZone | null;
  tabDropIndicator: { key: string; left: number } | null;
  layoutActions: WorkspaceLayoutActions;
  tabMenu: ReturnType<typeof createMenuController<TabMenuPayload>>;
  onRegisterTabListRef: (key: string, el: HTMLDivElement | null) => void;
  primaryPaneContent: React.ReactNode;
  secondaryPaneContent?: React.ReactNode;
  extraPaneContents?: React.ReactNode[] | null;
}

export const DockSlot: React.FC<DockSlotProps> = ({
  slotId,
  slot,
  layoutVersion,
  closedPanes,
  workspaceLocked,
  hasDraggedPane,
  isDragOverSlot,
  dragOverZone,
  tabDropIndicator,
  layoutActions,
  tabMenu,
  onRegisterTabListRef,
  primaryPaneContent,
  secondaryPaneContent,
  extraPaneContents,
}) => {
  if (!slot || !slot.visible || slot.groups.length === 0) return null;

  const canUnsplit = slot.groups.length > 1;
  const slotLabel = getSlotLabel(slotId);

  if (slot.groups.length === 1) {
    const group = slot.groups[0];
    const hoverPosition =
      isDragOverSlot && dragOverZone?.groupId === group.id ? dragOverZone.position : null;
    const indicatorKey = `${slotId}-${group.id}`;
    const indicatorLeft =
      tabDropIndicator && tabDropIndicator.key === indicatorKey ? tabDropIndicator.left : null;

    return (
      <DockGroup
        slotId={slotId}
        group={group}
        groupIndex={0}
        groupCount={1}
        canUnsplit={canUnsplit}
        closedPanes={closedPanes}
        workspaceLocked={workspaceLocked}
        hasDraggedPane={hasDraggedPane}
        hoverPosition={hoverPosition}
        indicatorLeft={indicatorLeft}
        layoutActions={layoutActions}
        tabMenu={tabMenu}
        onRegisterTabListRef={onRegisterTabListRef}
        paneContent={primaryPaneContent}
      />
    );
  }

  const splitKey = `${slotId}-${slot.splitDirection}-${slot.groups.map((g) => g.id).join(',')}-v${layoutVersion}`;

  return (
    <Resizable
      key={splitKey}
      orientation={slot.splitDirection}
      disabled={workspaceLocked}
      onLayoutCommit={(next) => layoutActions.setSlotGroupSizes(slotId, next)}
      className="h-full w-full"
    >
      {slot.groups.map((group, idx) => {
        const hoverPosition =
          isDragOverSlot && dragOverZone?.groupId === group.id ? dragOverZone.position : null;
        const indicatorKey = `${slotId}-${group.id}`;
        const indicatorLeft =
          tabDropIndicator && tabDropIndicator.key === indicatorKey ? tabDropIndicator.left : null;
        const paneContent =
          idx === 0
            ? primaryPaneContent
            : idx === 1
              ? secondaryPaneContent
              : extraPaneContents?.[idx - 2] ?? null;

        return (
          <React.Fragment key={group.id}>
            {idx > 0 && (
              <ResizableHandle
                aria-label={`Resize ${slotLabel.toLowerCase()} dock split ${idx}`}
              />
            )}
            <ResizablePanel
              id={`${slotId}-${group.id}`}
              defaultSize={slot.groupSizes?.[idx]}
              minSize={15}
            >
              <DockGroup
                slotId={slotId}
                group={group}
                groupIndex={idx}
                groupCount={slot.groups.length}
                canUnsplit={canUnsplit}
                closedPanes={closedPanes}
                workspaceLocked={workspaceLocked}
                hasDraggedPane={hasDraggedPane}
                hoverPosition={hoverPosition}
                indicatorLeft={indicatorLeft}
                layoutActions={layoutActions}
                tabMenu={tabMenu}
                onRegisterTabListRef={onRegisterTabListRef}
                paneContent={paneContent}
              />
            </ResizablePanel>
          </React.Fragment>
        );
      })}
    </Resizable>
  );
};
