import React from 'react';
import { IconButton } from '../ui/button';
import { Toolbar, ToolbarButton, ToolbarSeparator } from '../ui/toolbar';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { ChevronLeft, ChevronRight, ChevronUp } from '../Icons';
import { cn } from '../../lib/utils';
import type { WorkspaceLayoutActions } from '../../hooks/useLayout';
import { PANE_METADATA, getPaneTitle, getSlotLabel } from './paneMetadata';
import { DockSlotId, SlotState } from './workspaceTypes';

export interface CollapsedDockRailProps {
  slotId: DockSlotId;
  slot: SlotState;
  workspaceLocked: boolean;
  hasDraggedPane: boolean;
  isDragOverSlot: boolean;
  layoutActions: WorkspaceLayoutActions;
}

export const CollapsedDockRail: React.FC<CollapsedDockRailProps> = ({
  slotId,
  slot,
  workspaceLocked,
  hasDraggedPane,
  isDragOverSlot,
  layoutActions,
}) => {
  const panes = slot.groups.flatMap((g) => g.panes);
  if (panes.length === 0 && !hasDraggedPane) return null;

  const isHorizontal = slotId === 'bottom';
  const slotLabel = getSlotLabel(slotId);
  const expandIcon =
    slotId === 'left' ? (
      <ChevronRight size={13} aria-hidden="true" />
    ) : slotId === 'right' ? (
      <ChevronLeft size={13} aria-hidden="true" />
    ) : (
      <ChevronUp size={13} aria-hidden="true" />
    );

  return (
    <Toolbar
      orientation={isHorizontal ? 'horizontal' : 'vertical'}
      aria-label={`Collapsed ${slotLabel.toLowerCase()} dock`}
      data-slot="collapsed-dock-rail"
      data-dock-slot={slotId}
      data-drag-over={isDragOverSlot ? '' : undefined}
      onDragOver={(e) => {
        if (workspaceLocked || !hasDraggedPane) return;
        e.preventDefault();
        e.stopPropagation();
        layoutActions.handleDragOver(e, slotId);
      }}
      onDragLeave={(e) => {
        if (!hasDraggedPane) return;
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          layoutActions.clearDragOverState();
        }
      }}
      onDrop={(e) => {
        if (workspaceLocked || !hasDraggedPane) return;
        e.preventDefault();
        e.stopPropagation();
        layoutActions.handleDrop(e, slotId);
      }}
      className={cn(
        'shrink-0 bg-card/90 text-muted-foreground transition-colors',
        isHorizontal
          ? 'flex h-7 w-full items-center gap-1 border-t border-border px-1.5'
          : 'flex h-full w-8 flex-col items-center gap-1 py-1.5',
        slotId === 'left' && 'border-r border-border',
        slotId === 'right' && 'border-l border-border',
        isDragOverSlot && 'bg-primary/15 ring-2 ring-inset ring-primary'
      )}
    >
      {panes.length > 0 && (
        <Tooltip>
          <TooltipTrigger
            render={
              <IconButton
                size="xs"
                variant="ghost"
                aria-label={`Expand ${slotLabel.toLowerCase()} dock`}
                onClick={() => layoutActions.setSlotVisibility(slotId, true)}
                className="h-6 w-6"
              />
            }
          >
            {expandIcon}
          </TooltipTrigger>
          <TooltipContent side={isHorizontal ? 'top' : slotId === 'left' ? 'right' : 'left'}>
            Expand {slotLabel} Dock
          </TooltipContent>
        </Tooltip>
      )}

      {panes.length > 0 && (
        <ToolbarSeparator className={isHorizontal ? 'mx-0.5 h-3.5 w-px' : 'my-0.5 h-px w-4 mx-0'} />
      )}

      {panes.map((paneId) => {
        const meta = PANE_METADATA[paneId];
        const title = getPaneTitle(paneId);
        return (
          <Tooltip key={paneId}>
            <TooltipTrigger
              render={
                <ToolbarButton
                  aria-label={`Open ${title} panel`}
                  onClick={() => layoutActions.focusOrOpenPane(paneId)}
                  className={cn(
                    isHorizontal
                      ? 'h-5 gap-1.5 rounded-sm px-2 text-[11px]'
                      : 'h-6 w-6 rounded-sm p-0'
                  )}
                />
              }
            >
              {meta?.renderIcon(13)}
              {isHorizontal && <span className="truncate">{title}</span>}
            </TooltipTrigger>
            <TooltipContent side={isHorizontal ? 'top' : slotId === 'left' ? 'right' : 'left'}>
              Open {title}
            </TooltipContent>
          </Tooltip>
        );
      })}

      {panes.length === 0 && hasDraggedPane && (
        <span className="px-1.5 text-[10px] font-medium text-primary">
          {isHorizontal ? `Drop to dock in ${slotLabel}` : '+'}
        </span>
      )}
    </Toolbar>
  );
};
