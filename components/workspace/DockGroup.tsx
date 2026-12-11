import React from 'react';
import { IconButton } from '../ui/button';
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuTrigger,
  createMenuController,
} from '../ui/menu';
import { Tabs, TabsList, TabsPanel, TabsTab, TabsTabIcon } from '../ui/tabs';
import { Toolbar } from '../ui/toolbar';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { ArrowRightLeft, Lock, Minus, Plus, X } from '../Icons';
import { cn } from '../../lib/utils';
import type { WorkspaceLayoutActions } from '../../hooks/useLayout';
import { PANE_METADATA, getPaneTitle, getSlotLabel } from './paneMetadata';
import {
  DockSlotId,
  DragZonePosition,
  PaneGroup,
  TabMenuPayload,
} from './workspaceTypes';

export interface DockGroupProps {
  slotId: DockSlotId;
  group: PaneGroup;
  groupIndex: number;
  groupCount: number;
  canUnsplit: boolean;
  closedPanes: string[];
  workspaceLocked: boolean;
  hasDraggedPane: boolean;
  hoverPosition: DragZonePosition | null;
  indicatorLeft: number | null;
  layoutActions: WorkspaceLayoutActions;
  tabMenu: ReturnType<typeof createMenuController<TabMenuPayload>>;
  onRegisterTabListRef: (key: string, el: HTMLDivElement | null) => void;
  paneContent: React.ReactNode;
}

export const DockGroup: React.FC<DockGroupProps> = ({
  slotId,
  group,
  groupIndex,
  groupCount,
  canUnsplit,
  closedPanes,
  workspaceLocked,
  hasDraggedPane,
  hoverPosition,
  indicatorLeft,
  layoutActions,
  tabMenu,
  onRegisterTabListRef,
  paneContent,
}) => {
  const slotLabel = getSlotLabel(slotId);
  const groupSuffix = groupCount > 1 ? ` group ${groupIndex + 1}` : '';
  const isBodyTopHover = hoverPosition === 'body-top';
  const isBodyBottomHover = hoverPosition === 'body-bottom';
  const isBodyLeftHover = hoverPosition === 'body-left';
  const isBodyRightHover = hoverPosition === 'body-right';
  const isBodyHover = isBodyTopHover || isBodyBottomHover || isBodyLeftHover || isBodyRightHover;

  return (
    <Tabs
      value={group.activePaneId}
      onValueChange={(next) => {
        if (next) layoutActions.handleSelectTab(slotId, group.id, next);
      }}
      data-slot="dock-group"
      data-dock-slot={slotId}
      data-locked={workspaceLocked ? '' : undefined}
      className={cn(
        'relative flex h-full w-full flex-col overflow-hidden border border-border bg-card select-none',
        isBodyHover && 'ring-2 ring-primary ring-inset'
      )}
      onDragOver={(e) => {
        if (workspaceLocked || !hasDraggedPane) return;
        e.preventDefault();
        e.stopPropagation();

        const rect = e.currentTarget.getBoundingClientRect();
        const relX = e.clientX - rect.left;
        const relY = e.clientY - rect.top;

        let pos: DragZonePosition = 'body-top';
        if (relY > rect.height * 0.75) {
          pos = 'body-bottom';
        } else if (relX > rect.width * 0.75) {
          pos = 'body-right';
        } else if (relX < rect.width * 0.25) {
          pos = 'body-left';
        }
        layoutActions.handleDragOverBody(slotId, group.id, pos);
      }}
      onDragLeave={(e) => {
        if (!hasDraggedPane) return;
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          layoutActions.clearDragOverState();
        }
      }}
      onDrop={(e) => {
        if (workspaceLocked) return;
        e.preventDefault();
        e.stopPropagation();
        layoutActions.handleDrop(e, slotId, group.id);
      }}
    >
      <div
        className="relative flex h-7 shrink-0 items-center justify-between gap-1 overflow-hidden border-b border-border bg-background/60 px-1 select-none"
        onDoubleClick={(e) => {
          if (
            (e.target as HTMLElement).closest(
              'button, [role="tab"], [role="toolbar"]'
            )
          ) {
            return;
          }
          layoutActions.setSlotVisibility(slotId, false);
        }}
      >
        <TabsList
          ref={(el) => onRegisterTabListRef(`${slotId}-${group.id}`, el)}
          aria-label={`${slotLabel} dock${groupSuffix} panels`}
          className="relative flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-x-auto border-b-0 no-scrollbar"
          onDragOver={(e) => {
            if (workspaceLocked || !hasDraggedPane) return;
            e.preventDefault();
            e.stopPropagation();
            layoutActions.handleDragOverTabBar(e, slotId, group.id);
          }}
        >
          {group.panes.map((paneId, index) => {
            const meta = PANE_METADATA[paneId];
            const title = getPaneTitle(paneId);
            const isActive = group.activePaneId === paneId;

            return (
              <div
                key={paneId}
                data-tab-id={paneId}
                draggable={!workspaceLocked}
                onDragStart={(e) => {
                  if (workspaceLocked) {
                    e.preventDefault();
                    return;
                  }
                  layoutActions.handleDragStart(e, paneId, slotId, group.id);
                }}
                onDragOver={(e) => {
                  if (workspaceLocked || !hasDraggedPane) return;
                  layoutActions.handleDragOverTab(e, paneId, slotId, group.id, index);
                }}
                onDragEnd={layoutActions.handleDragEnd}
                onMouseDown={(e) => {
                  if (e.button === 1 && !workspaceLocked) {
                    e.preventDefault();
                    layoutActions.handleClosePane(paneId);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  tabMenu.open({
                    payload: { paneId, slotId, groupId: group.id },
                    anchor: { x: e.clientX, y: e.clientY },
                  });
                }}
                className={cn(
                  'group relative flex h-full shrink-0 items-center border-t-2 border-r border-r-border/60 transition-colors',
                  isActive
                    ? 'border-t-primary bg-card text-foreground'
                    : 'border-t-transparent text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                )}
              >
                <TabsTab
                  value={paneId}
                  onKeyDown={(e) => {
                    if (workspaceLocked || !e.altKey) return;
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      layoutActions.reorderPaneInGroup(slotId, group.id, paneId, -1);
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      layoutActions.reorderPaneInGroup(slotId, group.id, paneId, 1);
                    }
                  }}
                  title={
                    workspaceLocked
                      ? `${title} (Workspace locked)`
                      : `${title} · Drag to dock/float, Alt+Arrows to reorder, Middle-click to close`
                  }
                  className={cn(
                    'flex h-full items-center gap-1.5 rounded-none py-0 pl-2 text-[11px] font-medium focus-visible:ring-inset',
                    workspaceLocked ? 'pr-2' : 'pr-6'
                  )}
                >
                  <TabsTabIcon className="flex items-center text-muted-foreground">
                    {meta?.renderIcon(12)}
                  </TabsTabIcon>
                  <span className="max-w-[96px] truncate">{title}</span>
                </TabsTab>

                {!workspaceLocked && (
                  <IconButton
                    size="xs"
                    variant="ghost"
                    aria-label={`Close ${title} panel`}
                    onClick={(e) => {
                      e.stopPropagation();
                      layoutActions.handleClosePane(paneId);
                    }}
                    className={cn(
                      'absolute right-1 top-1/2 h-4 w-4 -translate-y-1/2 rounded-sm text-muted-foreground/70 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100',
                      isActive ? 'opacity-70 hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
                    )}
                  >
                    <X size={11} aria-hidden="true" />
                  </IconButton>
                )}
              </div>
            );
          })}

          {indicatorLeft !== null && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1 bottom-1 z-30 w-0.5 -translate-x-1/2 rounded-full bg-primary"
              style={{ left: `${indicatorLeft}px` }}
            />
          )}
        </TabsList>

        <Toolbar
          aria-label={`${slotLabel} dock${groupSuffix} actions`}
          className="flex shrink-0 items-center gap-0.5 px-0.5"
        >
          {workspaceLocked && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span
                    aria-hidden="true"
                    className="flex h-5 w-5 items-center justify-center text-muted-foreground/70"
                  />
                }
              >
                <Lock size={10} />
              </TooltipTrigger>
              <TooltipContent side="bottom">Workspace Locked</TooltipContent>
            </Tooltip>
          )}

          {!workspaceLocked && closedPanes.length > 0 && (
            <Menu>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <MenuTrigger
                      render={
                        <IconButton
                          size="xs"
                          variant="ghost"
                          aria-label={`Add panel to ${slotLabel.toLowerCase()} dock${groupSuffix}`}
                          className="h-5 w-5"
                        />
                      }
                    />
                  }
                >
                  <Plus size={12} aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent side="bottom">Add Panel</TooltipContent>
              </Tooltip>
              <MenuContent align="end" className="w-44">
                <MenuGroup>
                  <MenuGroupLabel>Add Panel</MenuGroupLabel>
                  {closedPanes.map((paneId) => (
                    <MenuItem
                      key={paneId}
                      value={paneId}
                      onSelect={() => layoutActions.handleAddPaneToGroup(slotId, group.id, paneId)}
                    >
                      <MenuItemIcon>{PANE_METADATA[paneId]?.renderIcon(13)}</MenuItemIcon>
                      <span>{getPaneTitle(paneId)}</span>
                    </MenuItem>
                  ))}
                </MenuGroup>
              </MenuContent>
            </Menu>
          )}

          {!workspaceLocked && canUnsplit && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    size="xs"
                    variant="ghost"
                    aria-label={`Unsplit ${slotLabel.toLowerCase()} dock`}
                    onClick={() => layoutActions.unsplitSlot(slotId)}
                    className="h-5 w-5"
                  />
                }
              >
                <ArrowRightLeft size={11} aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="bottom">Merge Split Groups</TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  size="xs"
                  variant="ghost"
                  aria-label={`Collapse ${slotLabel.toLowerCase()} dock${groupSuffix}`}
                  onClick={() => layoutActions.setSlotVisibility(slotId, false)}
                  className="h-5 w-5"
                />
              }
            >
              <Minus size={11} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="bottom">Collapse to Icon Rail</TooltipContent>
          </Tooltip>
        </Toolbar>
      </div>

      <TabsPanel
        value={group.activePaneId}
        className="relative min-h-0 flex-1 overflow-hidden bg-card"
      >
        {paneContent}

        {isBodyTopHover && (
          <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-1.5 border-2 border-dashed border-primary/80 bg-primary/10 select-none">
            <span className="rounded-sm border border-primary/40 bg-card px-2.5 py-1 text-xs font-medium text-primary">
              Add as Tab
            </span>
          </div>
        )}

        {isBodyBottomHover && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex h-1/2 flex-col items-center justify-center gap-1.5 border-2 border-dashed border-primary bg-primary/15 select-none">
            <span className="rounded-sm border border-primary/40 bg-card px-2.5 py-1 text-xs font-medium text-primary">
              Split Below
            </span>
          </div>
        )}

        {isBodyRightHover && (
          <div className="pointer-events-none absolute inset-y-0 right-0 z-30 flex w-1/2 flex-col items-center justify-center gap-1.5 border-2 border-dashed border-primary bg-primary/15 select-none">
            <span className="rounded-sm border border-primary/40 bg-card px-2.5 py-1 text-xs font-medium text-primary">
              Split Right
            </span>
          </div>
        )}

        {isBodyLeftHover && (
          <div className="pointer-events-none absolute inset-y-0 left-0 z-30 flex w-1/2 flex-col items-center justify-center gap-1.5 border-2 border-dashed border-primary bg-primary/15 select-none">
            <span className="rounded-sm border border-primary/40 bg-card px-2.5 py-1 text-xs font-medium text-primary">
              Split Left
            </span>
          </div>
        )}
      </TabsPanel>
    </Tabs>
  );
};
