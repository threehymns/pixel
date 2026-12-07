import React, { useEffect, useRef, useState } from "react";
import { Layer } from "../../types";
import { getLayerParentMap, isLayerVisible } from "../../utils";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Edit2,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  FolderPlus,
  Layers,
  Lock,
  Plus,
  Settings,
  Shield,
  Trash2,
  Unlock,
} from "../Icons";
import { Button, IconButton } from "../ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuIcon,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../ui/context-menu";
import { Input } from "../ui/input";
import { Toggle } from "../ui/toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { cn } from "../../lib/utils";

export interface LayerDragState {
  id: string;
  overId: string | null;
  position: "top" | "bottom" | "inside" | null;
}

export interface TimelineLayerSidebarProps {
  layers: Layer[];
  visibleLayers: Layer[];
  activeLayerId: string;
  selectedLayerSet: Set<string>;
  headerHeight: number;
  rowHeight: number;
  isTouch: boolean;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  layerDragState: LayerDragState | null;
  onLayerDragStart: (e: React.DragEvent, id: string) => void;
  onLayerDragOver: (e: React.DragEvent, targetLayer: Layer) => void;
  onLayerDrop: (e: React.DragEvent, targetLayer: Layer) => void;
  onLayerDragEnd: () => void;
  onContainerDragOver: (e: React.DragEvent) => void;
  onContainerDrop: (e: React.DragEvent) => void;
  isFileDragOver: boolean;
  onFileDragEnter: (e: React.DragEvent) => void;
  onFileDragOver: (e: React.DragEvent) => void;
  onFileDragLeave: (e: React.DragEvent) => void;
  onFileDrop: (e: React.DragEvent) => void;
  onSelectLayer: (id: string) => void;
  onAddLayer: () => void;
  onAddGroupLayer?: () => void;
  onUpdateLayer?: (id: string, updates: Partial<Layer>) => void;
  onToggleLayerVisibility: (id: string) => void;
  onToggleLayerLock: (id: string) => void;
  onSoloLayer?: (id: string) => void;
  onShowAllLayers?: () => void;
  onToggleAlphaLock?: (id: string) => void;
  onDuplicateLayer?: (id: string) => void;
  onDeleteLayer?: (id: string) => void;
  onOpenLayerProperties?: (id: string) => void;
}

export const TimelineLayerSidebar: React.FC<TimelineLayerSidebarProps> = ({
  layers,
  visibleLayers,
  activeLayerId,
  selectedLayerSet,
  headerHeight,
  rowHeight,
  isTouch,
  scrollRef,
  onScroll,
  layerDragState,
  onLayerDragStart,
  onLayerDragOver,
  onLayerDrop,
  onLayerDragEnd,
  onContainerDragOver,
  onContainerDrop,
  isFileDragOver,
  onFileDragEnter,
  onFileDragOver,
  onFileDragLeave,
  onFileDrop,
  onSelectLayer,
  onAddLayer,
  onAddGroupLayer,
  onUpdateLayer,
  onToggleLayerVisibility,
  onToggleLayerLock,
  onSoloLayer,
  onShowAllLayers,
  onToggleAlphaLock,
  onDuplicateLayer,
  onDeleteLayer,
  onOpenLayerProperties,
}) => {
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingLayerId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [editingLayerId]);

  const startRename = (layer: Layer) => {
    if (!onUpdateLayer) return;
    setEditingLayerId(layer.id);
    setEditingName(layer.name);
  };

  const commitRename = () => {
    if (!editingLayerId) return;
    const trimmed = editingName.trim();
    if (trimmed && onUpdateLayer) {
      onUpdateLayer(editingLayerId, { name: trimmed });
    }
    setEditingLayerId(null);
  };

  const cancelRename = () => {
    setEditingLayerId(null);
  };

  const parentMap = getLayerParentMap(layers);
  const canDeleteLayers = layers.length > 1;

  return (
    <div
      onDragEnter={onFileDragEnter}
      onDragOver={onFileDragOver}
      onDragLeave={onFileDragLeave}
      onDrop={onFileDrop}
      className="relative flex h-full w-full flex-col bg-card"
    >
      <div
        className="flex shrink-0 items-end justify-between border-b border-border bg-card px-2 pb-1.5"
        style={{ height: `${headerHeight}px` }}
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          <Layers size={12} className="shrink-0" />
          <span className="truncate">Layers</span>
        </div>
        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={onAddLayer}
                  aria-label="New layer"
                />
              }
            >
              <Plus size={12} />
            </TooltipTrigger>
            <TooltipContent side="top">New Layer</TooltipContent>
          </Tooltip>
          {onAddGroupLayer && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={onAddGroupLayer}
                    aria-label="New layer group"
                  />
                }
              >
                <FolderPlus size={12} />
              </TooltipTrigger>
              <TooltipContent side="top">New Layer Group</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
      >
        <div
          onDragOver={onContainerDragOver}
          onDrop={onContainerDrop}
          className="flex flex-col"
        >
          {visibleLayers.map((layer) => {
            const isActive = activeLayerId === layer.id;
            const isSelected = selectedLayerSet.has(layer.id);
            const isDragging = layerDragState?.id === layer.id;
            const dropPosition =
              layerDragState?.overId === layer.id ? layerDragState.position : null;
            const effectiveVis = isLayerVisible(layer, layers, parentMap);
            const isEditing = editingLayerId === layer.id;
            const depth = layer.depth || 0;

            return (
              <ContextMenu key={layer.id}>
                <ContextMenuTrigger
                  render={
                    <div
                      draggable={!isEditing}
                      onDragStart={(e) => onLayerDragStart(e, layer.id)}
                      onDragOver={(e) => onLayerDragOver(e, layer)}
                      onDrop={(e) => onLayerDrop(e, layer)}
                      onDragEnd={onLayerDragEnd}
                      onClick={() => onSelectLayer(layer.id)}
                      onDoubleClick={() => startRename(layer)}
                      data-active={isActive ? "" : undefined}
                      data-selected={isSelected ? "" : undefined}
                      data-dragging={isDragging ? "" : undefined}
                      data-drop-position={dropPosition ?? undefined}
                      className={cn(
                        "group relative flex shrink-0 cursor-pointer items-center justify-between border-b border-border pr-1.5 text-xs transition-colors",
                        "hover:bg-accent/40 data-[selected]:bg-primary/10 data-[active]:bg-primary/15 data-[active]:text-foreground data-[dragging]:opacity-35",
                        "data-[drop-position=inside]:bg-primary/20 data-[drop-position=inside]:ring-1 data-[drop-position=inside]:ring-inset data-[drop-position=inside]:ring-primary"
                      )}
                      style={{
                        height: `${rowHeight}px`,
                        paddingLeft: `${depth * 12 + 8}px`,
                      }}
                    />
                  }
                >
                  {layer.colorTag && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 bottom-0 left-0 w-[3px]"
                      style={{ backgroundColor: layer.colorTag }}
                    />
                  )}

                  {dropPosition === "top" && (
                    <div className="pointer-events-none absolute top-0 right-0 left-0 z-20 h-0.5 bg-primary" />
                  )}
                  {dropPosition === "bottom" && (
                    <div className="pointer-events-none absolute right-0 bottom-0 left-0 z-20 h-0.5 bg-primary" />
                  )}

                  <div className="flex min-w-0 flex-1 items-center gap-1 pr-1">
                    {layer.type === "group" && (
                      <IconButton
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={layer.collapsed ? `Expand ${layer.name}` : `Collapse ${layer.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateLayer?.(layer.id, { collapsed: !layer.collapsed });
                        }}
                        className="h-5 w-5 shrink-0"
                      >
                        {layer.collapsed ? (
                          <ChevronRight size={11} />
                        ) : (
                          <ChevronDown size={11} />
                        )}
                      </IconButton>
                    )}

                    {layer.type === "group" && (
                      <span className="shrink-0 text-primary">
                        {layer.collapsed ? <Folder size={12} /> : <FolderOpen size={12} />}
                      </span>
                    )}

                    {isEditing ? (
                      <Input
                        ref={renameInputRef}
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === "Enter") commitRename();
                          if (e.key === "Escape") cancelRename();
                        }}
                        onBlur={commitRename}
                        aria-label="Rename layer"
                        className="h-6 px-1.5 text-xs"
                      />
                    ) : (
                      <span
                        className={cn(
                          "truncate text-xs",
                          isActive ? "font-semibold text-foreground" : "text-muted-foreground",
                          !effectiveVis && "opacity-50 line-through"
                        )}
                      >
                        {layer.name}
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    {layer.alphaLocked && (
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <span
                              aria-label="Alpha locked"
                              className="flex h-5 w-5 items-center justify-center text-primary/80"
                            />
                          }
                        >
                          <Shield size={10} />
                        </TooltipTrigger>
                        <TooltipContent side="top">Alpha Lock Active</TooltipContent>
                      </Tooltip>
                    )}

                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Toggle
                            pressed={layer.visible}
                            onPressedChange={() => {}}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (e.altKey && onSoloLayer) {
                                onSoloLayer(layer.id);
                              } else {
                                onToggleLayerVisibility(layer.id);
                              }
                            }}
                            variant="tint"
                            size={isTouch ? "xs" : "xs"}
                            aria-label={
                              layer.visible
                                ? `Hide ${layer.name} (Alt+Click to solo)`
                                : `Show ${layer.name} (Alt+Click to solo)`
                            }
                            className={cn(
                              "h-6 w-6 px-0",
                              !layer.visible && "opacity-45",
                              layer.visible &&
                                !effectiveVis &&
                                "text-muted-foreground/50"
                            )}
                          />
                        }
                      >
                        {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        {layer.visible ? "Hide Layer" : "Show Layer"} (Alt+Click to Solo)
                      </TooltipContent>
                    </Tooltip>

                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Toggle
                            pressed={layer.locked}
                            onPressedChange={() => onToggleLayerLock(layer.id)}
                            onClick={(e) => e.stopPropagation()}
                            variant="tint"
                            size="xs"
                            aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
                            className={cn(
                              "h-6 w-6 px-0",
                              !layer.locked && "opacity-40 group-hover:opacity-100"
                            )}
                          />
                        }
                      >
                        {layer.locked ? <Lock size={11} /> : <Unlock size={11} />}
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        {layer.locked ? "Unlock Layer" : "Lock Layer"}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                </ContextMenuTrigger>

                <ContextMenuContent>
                  {onUpdateLayer && (
                    <ContextMenuItem onSelect={() => startRename(layer)}>
                      <ContextMenuIcon>
                        <Edit2 size={12} />
                      </ContextMenuIcon>
                      Rename Layer
                    </ContextMenuItem>
                  )}
                  {onOpenLayerProperties && (
                    <ContextMenuItem onSelect={() => onOpenLayerProperties(layer.id)}>
                      <ContextMenuIcon>
                        <Settings size={12} />
                      </ContextMenuIcon>
                      Layer Properties...
                    </ContextMenuItem>
                  )}
                  <ContextMenuSeparator />
                  <ContextMenuItem onSelect={() => onToggleLayerVisibility(layer.id)}>
                    <ContextMenuIcon>
                      {layer.visible ? <EyeOff size={12} /> : <Eye size={12} />}
                    </ContextMenuIcon>
                    {layer.visible ? "Hide Layer" : "Show Layer"}
                  </ContextMenuItem>
                  {onSoloLayer && (
                    <ContextMenuItem onSelect={() => onSoloLayer(layer.id)}>
                      <ContextMenuIcon>
                        <Eye size={12} />
                      </ContextMenuIcon>
                      Solo Layer
                    </ContextMenuItem>
                  )}
                  {onShowAllLayers && (
                    <ContextMenuItem onSelect={onShowAllLayers}>
                      <ContextMenuIcon>
                        <Layers size={12} />
                      </ContextMenuIcon>
                      Show All Layers
                    </ContextMenuItem>
                  )}
                  <ContextMenuItem onSelect={() => onToggleLayerLock(layer.id)}>
                    <ContextMenuIcon>
                      {layer.locked ? <Unlock size={12} /> : <Lock size={12} />}
                    </ContextMenuIcon>
                    {layer.locked ? "Unlock Layer" : "Lock Layer"}
                  </ContextMenuItem>
                  {onToggleAlphaLock && layer.type !== "group" && (
                    <ContextMenuItem onSelect={() => onToggleAlphaLock(layer.id)}>
                      <ContextMenuIcon>
                        <Shield size={12} />
                      </ContextMenuIcon>
                      {layer.alphaLocked ? "Disable Alpha Lock" : "Enable Alpha Lock"}
                    </ContextMenuItem>
                  )}
                  {(onDuplicateLayer || onDeleteLayer) && <ContextMenuSeparator />}
                  {onDuplicateLayer && (
                    <ContextMenuItem onSelect={() => onDuplicateLayer(layer.id)}>
                      <ContextMenuIcon>
                        <Copy size={12} />
                      </ContextMenuIcon>
                      Duplicate Layer
                    </ContextMenuItem>
                  )}
                  {onDeleteLayer && (
                    <ContextMenuItem
                      destructive
                      disabled={!canDeleteLayers}
                      onSelect={() => onDeleteLayer(layer.id)}
                    >
                      <ContextMenuIcon>
                        <Trash2 size={12} />
                      </ContextMenuIcon>
                      Delete Layer
                    </ContextMenuItem>
                  )}
                </ContextMenuContent>
              </ContextMenu>
            );
          })}

          {layerDragState?.overId === "root-bottom" && (
            <div className="relative my-1 flex h-0.5 w-full shrink-0 items-center bg-primary">
              <div className="-ml-1 h-1.5 w-1.5 rounded-full bg-primary" />
            </div>
          )}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onAddLayer}
            className="h-8 w-full justify-start rounded-none border-b border-border px-2.5 text-[11px] text-muted-foreground"
          >
            <Plus size={12} className="shrink-0" />
            <span>New Layer</span>
          </Button>
        </div>
      </div>

      {isFileDragOver && (
        <div className="pointer-events-none absolute inset-1 z-50 flex flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-primary bg-primary/15 px-2 text-center backdrop-blur-[1px]">
          <Layers size={16} className="text-primary" />
          <span className="text-[11px] font-semibold text-foreground">
            Drop as layers
          </span>
        </div>
      )}
    </div>
  );
};
