import React, { useRef, useState } from 'react';
import { IconButton } from '../ui/button';
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu';
import { Toggle } from '../ui/toggle';
import { Toolbar } from '../ui/toolbar';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import {
  ChevronDown,
  ChevronUp,
  PanelBottom,
  PanelLeft,
  PanelRight,
  RotateCcw,
  X,
} from '../Icons';
import { cn } from '../../lib/utils';
import {
  DOCK_SLOTS,
  DockSlotId,
  FLOATING_SIZE_LIMITS,
  FloatingPane,
} from './workspaceTypes';
import { getSlotLabel } from './paneMetadata';

type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const RESIZE_EDGES: readonly { edge: ResizeEdge; className: string }[] = [
  { edge: 'n', className: 'inset-x-2 -top-1 h-2 cursor-ns-resize' },
  { edge: 's', className: 'inset-x-2 -bottom-1 h-2 cursor-ns-resize' },
  { edge: 'e', className: 'inset-y-2 -right-1 w-2 cursor-ew-resize' },
  { edge: 'w', className: 'inset-y-2 -left-1 w-2 cursor-ew-resize' },
  { edge: 'ne', className: '-top-1 -right-1 h-3 w-3 cursor-nesw-resize' },
  { edge: 'nw', className: '-top-1 -left-1 h-3 w-3 cursor-nwse-resize' },
  { edge: 'se', className: '-right-1 -bottom-1 h-3.5 w-3.5 cursor-nwse-resize' },
  { edge: 'sw', className: '-bottom-1 -left-1 h-3 w-3 cursor-nesw-resize' },
];

export interface FloatingPanelWindowProps {
  pane: FloatingPane;
  title: string;
  icon: React.ReactNode;
  workspaceLocked: boolean;
  stageRef: React.RefObject<HTMLDivElement | null>;
  onFocusPane: (paneId: string) => void;
  onUpdateBounds: (
    paneId: string,
    bounds: Partial<Pick<FloatingPane, 'x' | 'y' | 'width' | 'height'>>,
    containerBounds?: { width: number; height: number }
  ) => void;
  onToggleShade: (paneId: string) => void;
  onResetSize: (paneId: string) => void;
  onDockToSlot: (slotId: DockSlotId, paneId: string) => void;
  onDragStart: (e: React.DragEvent, paneId: string, sourceSlot: string) => void;
  onDragEnd: () => void;
  onClosePane: (paneId: string) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  children: React.ReactNode;
}

export const FloatingPanelWindow: React.FC<FloatingPanelWindowProps> = ({
  pane,
  title,
  icon,
  workspaceLocked,
  stageRef,
  onFocusPane,
  onUpdateBounds,
  onToggleShade,
  onResetSize,
  onDockToSlot,
  onDragStart,
  onDragEnd,
  onClosePane,
  onContextMenu,
  children,
}) => {
  const [interaction, setInteraction] = useState<'idle' | 'dragging' | 'resizing'>('idle');
  const dragOriginRef = useRef({ pointerX: 0, pointerY: 0, x: 0, y: 0 });
  const resizeOriginRef = useRef<{
    edge: ResizeEdge;
    pointerX: number;
    pointerY: number;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  const getStageSize = () => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      return { width: rect.width, height: rect.height };
    }
    return {
      width: typeof window !== 'undefined' ? window.innerWidth : 1200,
      height: typeof window !== 'undefined' ? window.innerHeight - 120 : 720,
    };
  };

  const handleTitlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    onFocusPane(pane.id);
    if (workspaceLocked || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, input, select, textarea, [draggable="true"]')) {
      return;
    }
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOriginRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      x: pane.x,
      y: pane.y,
    };
    setInteraction('dragging');
  };

  const handleTitlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (interaction !== 'dragging') return;
    const dx = e.clientX - dragOriginRef.current.pointerX;
    const dy = e.clientY - dragOriginRef.current.pointerY;
    onUpdateBounds(
      pane.id,
      { x: dragOriginRef.current.x + dx, y: dragOriginRef.current.y + dy },
      getStageSize()
    );
  };

  const handleTitlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (interaction !== 'dragging') return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setInteraction('idle');
  };

  const handleResizePointerDown = (edge: ResizeEdge, e: React.PointerEvent<HTMLDivElement>) => {
    onFocusPane(pane.id);
    if (workspaceLocked || e.button !== 0 || pane.shaded) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeOriginRef.current = {
      edge,
      pointerX: e.clientX,
      pointerY: e.clientY,
      x: pane.x,
      y: pane.y,
      width: pane.width,
      height: pane.height,
    };
    setInteraction('resizing');
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (interaction !== 'resizing' || !resizeOriginRef.current) return;
    const origin = resizeOriginRef.current;
    const dx = e.clientX - origin.pointerX;
    const dy = e.clientY - origin.pointerY;

    let nextX = origin.x;
    let nextY = origin.y;
    let nextW = origin.width;
    let nextH = origin.height;

    if (origin.edge.includes('e')) {
      nextW = Math.max(
        FLOATING_SIZE_LIMITS.minWidth,
        Math.min(FLOATING_SIZE_LIMITS.maxWidth, origin.width + dx)
      );
    }
    if (origin.edge.includes('w')) {
      const clampedW = Math.max(
        FLOATING_SIZE_LIMITS.minWidth,
        Math.min(FLOATING_SIZE_LIMITS.maxWidth, origin.width - dx)
      );
      nextX = origin.x + (origin.width - clampedW);
      nextW = clampedW;
    }
    if (origin.edge.includes('s')) {
      nextH = Math.max(
        FLOATING_SIZE_LIMITS.minHeight,
        Math.min(FLOATING_SIZE_LIMITS.maxHeight, origin.height + dy)
      );
    }
    if (origin.edge.includes('n')) {
      const clampedH = Math.max(
        FLOATING_SIZE_LIMITS.minHeight,
        Math.min(FLOATING_SIZE_LIMITS.maxHeight, origin.height - dy)
      );
      nextY = origin.y + (origin.height - clampedH);
      nextH = clampedH;
    }

    onUpdateBounds(
      pane.id,
      { x: nextX, y: nextY, width: nextW, height: nextH },
      getStageSize()
    );
  };

  const handleResizePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (interaction !== 'resizing') return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    resizeOriginRef.current = null;
    setInteraction('idle');
  };

  const dockIconForSlot = (slotId: DockSlotId) => {
    if (slotId === 'left') return <PanelLeft size={13} aria-hidden="true" />;
    if (slotId === 'right') return <PanelRight size={13} aria-hidden="true" />;
    return <PanelBottom size={13} aria-hidden="true" />;
  };

  return (
    <section
      aria-label={`${title} floating panel`}
      data-slot="floating-panel"
      data-shaded={pane.shaded ? '' : undefined}
      data-dragging={interaction === 'dragging' ? '' : undefined}
      data-resizing={interaction === 'resizing' ? '' : undefined}
      onPointerDown={() => onFocusPane(pane.id)}
      onFocus={() => onFocusPane(pane.id)}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'pointer-events-auto absolute flex flex-col overflow-hidden rounded-lg border border-border-strong bg-card shadow-2xl select-none transition-shadow',
        interaction !== 'idle' && 'ring-1 ring-primary/60'
      )}
      style={{
        left: pane.x,
        top: pane.y,
        width: pane.width,
        height: pane.shaded ? FLOATING_SIZE_LIMITS.headerHeight : pane.height,
        zIndex: pane.zIndex,
      }}
    >
      <div
        onPointerDown={handleTitlePointerDown}
        onPointerMove={handleTitlePointerMove}
        onPointerUp={handleTitlePointerUp}
        onPointerCancel={handleTitlePointerUp}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('button, [role="toolbar"]')) return;
          onToggleShade(pane.id);
        }}
        onContextMenu={onContextMenu}
        className={cn(
          'flex h-[30px] shrink-0 items-center justify-between gap-1 border-b bg-muted px-2',
          pane.shaded ? 'border-b-transparent' : 'border-b-border',
          workspaceLocked ? 'cursor-default' : 'cursor-move active:cursor-grabbing'
        )}
      >
        <div
          draggable={!workspaceLocked}
          onDragStart={(e) => {
            if (workspaceLocked) {
              e.preventDefault();
              return;
            }
            onDragStart(e, pane.id, 'floating');
          }}
          onDragEnd={onDragEnd}
          className={cn(
            'flex min-w-0 items-center gap-1.5 rounded-sm border border-transparent px-1.5 py-0.5 text-[11px] font-medium text-foreground',
            !workspaceLocked && 'cursor-grab hover:border-border hover:bg-accent/60 active:cursor-grabbing'
          )}
          title={
            workspaceLocked
              ? `${title} (Workspace locked)`
              : 'Drag badge into any dock, drag titlebar to move, double-click to shade'
          }
        >
          <span className="shrink-0 text-muted-foreground">{icon}</span>
          <span className="truncate">{title}</span>
        </div>

        <Toolbar
          aria-label={`${title} window actions`}
          className="flex shrink-0 items-center gap-0.5"
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <Toggle
                  size="xs"
                  variant="tint"
                  pressed={Boolean(pane.shaded)}
                  onPressedChange={() => onToggleShade(pane.id)}
                  aria-label={pane.shaded ? `Expand ${title} window` : `Shade ${title} window`}
                  className="h-5 w-5 p-0"
                />
              }
            >
              {pane.shaded ? (
                <ChevronDown size={12} aria-hidden="true" />
              ) : (
                <ChevronUp size={12} aria-hidden="true" />
              )}
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {pane.shaded ? 'Expand Window' : 'Shade Window'}
            </TooltipContent>
          </Tooltip>

          {!workspaceLocked && (
            <Menu>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <MenuTrigger
                      render={
                        <IconButton
                          size="xs"
                          variant="ghost"
                          aria-label={`Dock ${title} panel`}
                          className="h-5 w-5"
                        />
                      }
                    />
                  }
                >
                  {dockIconForSlot(pane.lastDockSlot ?? 'right')}
                </TooltipTrigger>
                <TooltipContent side="bottom">Dock Window...</TooltipContent>
              </Tooltip>
              <MenuContent align="end" className="w-44">
                <MenuGroup>
                  <MenuGroupLabel>Dock {title}</MenuGroupLabel>
                  {DOCK_SLOTS.map((slotId) => (
                    <MenuItem
                      key={slotId}
                      value={`dock-${slotId}`}
                      onSelect={() => onDockToSlot(slotId, pane.id)}
                    >
                      <MenuItemIcon>{dockIconForSlot(slotId)}</MenuItemIcon>
                      <span>Dock to {getSlotLabel(slotId)}</span>
                    </MenuItem>
                  ))}
                </MenuGroup>
                <MenuSeparator />
                <MenuItem value="reset-size" onSelect={() => onResetSize(pane.id)}>
                  <MenuItemIcon>
                    <RotateCcw size={13} aria-hidden="true" />
                  </MenuItemIcon>
                  <span>Reset Window Size</span>
                </MenuItem>
              </MenuContent>
            </Menu>
          )}

          {!workspaceLocked && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    size="xs"
                    variant="ghost"
                    aria-label={`Close ${title} panel`}
                    onClick={() => onClosePane(pane.id)}
                    className="h-5 w-5"
                  />
                }
              >
                <X size={12} aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="bottom">Close Panel</TooltipContent>
            </Tooltip>
          )}
        </Toolbar>
      </div>

      {!pane.shaded && (
        <div className="relative min-h-0 flex-1 overflow-hidden bg-card">{children}</div>
      )}

      {!pane.shaded &&
        !workspaceLocked &&
        RESIZE_EDGES.map(({ edge, className }) => (
          <div
            key={edge}
            aria-hidden="true"
            data-resize-edge={edge}
            onPointerDown={(e) => handleResizePointerDown(edge, e)}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerUp}
            onPointerCancel={handleResizePointerUp}
            className={cn('absolute z-10', className)}
          >
            {edge === 'se' && (
              <span className="pointer-events-none absolute right-1.5 bottom-1.5 h-1.5 w-1.5 border-r-2 border-b-2 border-muted-foreground/50" />
            )}
          </div>
        ))}
    </section>
  );
};
