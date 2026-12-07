import React, { useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import { Layer, LayerBlendMode, Frame, PixelGrid, SelectionMode } from '../types';
import {
  ArrowDown,
  ArrowUp,
  BoxSelect,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  GripVertical,
  Layers,
  Lock,
  Move,
  Plus,
  Search,
  Settings,
  Tag,
  Trash2,
  Unlock,
} from './Icons';
import { resolveSelectionBooleanMode } from '../utils/transform';
import { isFileDragEvent, extractDroppedFiles } from '../utils/fileDrop';
import {
  getPackedPalette255,
  pixelToPackedImageData,
  getLayerParentMap,
  isLayerVisible,
  isLayerEffectivelyLocked,
  getGroupChildren,
  isDescendant,
} from '../utils';
import {
  publishLiveLayerOpacity,
  clearLiveLayerOpacity,
} from '../hooks/useLiveStrokeStore';
import { getPendingLayerBitmap } from '../utils/layerBitmapCache';
import { ENTITY_COLOR_TAGS } from '../constants';
import { Input, InputGroup, InputClear } from './ui/input';
import { IconButton } from './ui/button';
import { Toggle } from './ui/toggle';
import { Toolbar } from './ui/toolbar';
import { Tooltip, TooltipTrigger, TooltipContent } from './ui/tooltip';
import {
  Menu,
  MenuTrigger,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuShortcut,
} from './ui/menu';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuSubContent,
} from './ui/context-menu';
import { Popover, PopoverArrow, PopoverContent } from './ui/popover';
import { LayerPropertiesDialog } from './LayerPropertiesDialog';
import { AlphaLockIcon } from './layers/AlphaLockIcon';
import {
  BlendModePicker,
  BLEND_MODE_LABEL_MAP,
  BLEND_MODE_SHORT_MAP,
} from './layers/BlendModePicker';
import { ScrubbyOpacity } from './layers/ScrubbyOpacity';
import { cn } from '../lib/utils';

const THUMB_SIZE = 28;

const computeThumbBox = (width: number, height: number) => {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const scale = Math.min(THUMB_SIZE / safeW, THUMB_SIZE / safeH);
  const dstW = Math.max(1, Math.min(THUMB_SIZE, Math.round(safeW * scale)));
  const dstH = Math.max(1, Math.min(THUMB_SIZE, Math.round(safeH * scale)));
  const dstX = Math.floor((THUMB_SIZE - dstW) / 2);
  const dstY = Math.floor((THUMB_SIZE - dstH) / 2);
  return { dstX, dstY, dstW, dstH };
};

const downsamplePixelsToThumb = (
  pixels: PixelGrid,
  srcW: number,
  srcH: number,
  paletteUint32: Uint32Array,
  target32: Uint32Array,
  dstX: number,
  dstY: number,
  dstW: number,
  dstH: number
) => {
  target32.fill(0);
  const totalSrc = pixels.length;
  for (let ty = 0; ty < dstH; ty++) {
    const sy = Math.min(srcH - 1, Math.floor((ty * srcH) / dstH));
    const srcRow = sy * srcW;
    const dstRow = (dstY + ty) * THUMB_SIZE + dstX;
    for (let tx = 0; tx < dstW; tx++) {
      const sx = Math.min(srcW - 1, Math.floor((tx * srcW) / dstW));
      const srcIdx = srcRow + sx;
      if (srcIdx >= totalSrc) continue;
      const val = pixels[srcIdx];
      if (val !== 0) {
        target32[dstRow + tx] = pixelToPackedImageData(val, paletteUint32);
      }
    }
  }
};

interface LayerThumbnailProps {
  pixels: PixelGrid | undefined;
  palette: string[];
  width: number;
  height: number;
}

const LayerThumbnail: React.FC<LayerThumbnailProps> = ({ pixels, palette, width, height }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const thumbImgDataRef = useRef<{ imageData: ImageData; data32: Uint32Array } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!pixels || width <= 0 || height <= 0) {
      ctx.clearRect(0, 0, THUMB_SIZE, THUMB_SIZE);
      return;
    }

    const { dstX, dstY, dstW, dstH } = computeThumbBox(width, height);
    const pendingBmp = getPendingLayerBitmap(pixels);
    if (pendingBmp) {
      ctx.clearRect(0, 0, THUMB_SIZE, THUMB_SIZE);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(pendingBmp.bitmap, dstX, dstY, dstW, dstH);
      return;
    }

    if (!thumbImgDataRef.current) {
      const imageData = ctx.createImageData(THUMB_SIZE, THUMB_SIZE);
      thumbImgDataRef.current = {
        imageData,
        data32: new Uint32Array(imageData.data.buffer),
      };
    }

    const { imageData, data32 } = thumbImgDataRef.current;
    const paletteUint32 = getPackedPalette255(palette);

    downsamplePixelsToThumb(pixels, width, height, paletteUint32, data32, dstX, dstY, dstW, dstH);
    ctx.putImageData(imageData, 0, 0);
  }, [pixels, palette, width, height]);

  return (
    <div className="checkerboard-alpha relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-border">
      <canvas ref={canvasRef} width={THUMB_SIZE} height={THUMB_SIZE} className="pixelated h-full w-full object-contain" />
    </div>
  );
};

interface GroupThumbnailProps {
  groupId: string;
  layers: Layer[];
  activeFrame: Frame | undefined;
  palette: string[];
  width: number;
  height: number;
  collapsed: boolean;
}

interface GroupChildSnapshot {
  id: string;
  visible: boolean;
  opacity: number;
  pixels: PixelGrid | undefined;
}

const GroupThumbnail: React.FC<GroupThumbnailProps> = ({
  groupId,
  layers,
  activeFrame,
  palette,
  width,
  height,
  collapsed,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgDataRef = useRef<{ imageData: ImageData; data32: Uint32Array } | null>(null);
  const lastDrawnRef = useRef<{
    width: number;
    height: number;
    palette: string[];
    children: GroupChildSnapshot[];
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const children = getGroupChildren(groupId, layers).filter((l) => l.type !== 'group');
    const prev = lastDrawnRef.current;
    if (
      prev &&
      prev.width === width &&
      prev.height === height &&
      prev.palette === palette &&
      prev.children.length === children.length
    ) {
      let unchanged = true;
      for (let i = 0; i < children.length; i++) {
        const c = children[i];
        const pc = prev.children[i];
        const pix = activeFrame?.layerData[c.id];
        if (
          pc.id !== c.id ||
          pc.visible !== c.visible ||
          pc.opacity !== (c.opacity ?? 100) ||
          pc.pixels !== pix
        ) {
          unchanged = false;
          break;
        }
      }
      if (unchanged) return;
    }

    lastDrawnRef.current = {
      width,
      height,
      palette,
      children: children.map((c) => ({
        id: c.id,
        visible: c.visible,
        opacity: c.opacity ?? 100,
        pixels: activeFrame?.layerData[c.id],
      })),
    };

    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, THUMB_SIZE, THUMB_SIZE);
    if (children.length === 0 || !activeFrame || width <= 0 || height <= 0) return;

    if (!layerCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = THUMB_SIZE;
      c.height = THUMB_SIZE;
      layerCanvasRef.current = c;
    }
    const layerCanvas = layerCanvasRef.current;
    const layerCtx = layerCanvas.getContext('2d');
    if (!layerCtx) return;

    if (!imgDataRef.current) {
      const imageData = layerCtx.createImageData(THUMB_SIZE, THUMB_SIZE);
      imgDataRef.current = {
        imageData,
        data32: new Uint32Array(imageData.data.buffer),
      };
    }

    const { imageData, data32 } = imgDataRef.current;
    const paletteUint32 = getPackedPalette255(palette);
    const { dstX, dstY, dstW, dstH } = computeThumbBox(width, height);

    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (!child.visible) continue;
      const pixels = activeFrame.layerData[child.id];
      if (!pixels) continue;

      const opacity = child.opacity != null && !isNaN(child.opacity) ? child.opacity : 100;
      if (opacity <= 0) continue;

      const pendingBmp = getPendingLayerBitmap(pixels);
      if (pendingBmp) {
        ctx.globalAlpha = opacity / 100;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(pendingBmp.bitmap, dstX, dstY, dstW, dstH);
        continue;
      }

      downsamplePixelsToThumb(pixels, width, height, paletteUint32, data32, dstX, dstY, dstW, dstH);
      layerCtx.putImageData(imageData, 0, 0);

      ctx.globalAlpha = opacity / 100;
      ctx.drawImage(layerCanvas, 0, 0);
    }
    ctx.globalAlpha = 1;
  }, [groupId, layers, activeFrame, palette, width, height]);

  return (
    <div className="checkerboard-alpha relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-primary/40">
      <canvas ref={canvasRef} width={THUMB_SIZE} height={THUMB_SIZE} className="pixelated relative z-10 h-full w-full object-contain" />
      <div className="absolute top-0 right-0 z-20 rounded-bl bg-primary/90 p-0.5 text-primary-foreground">
        {collapsed ? <Folder size={8} /> : <FolderOpen size={8} />}
      </div>
    </div>
  );
};

interface LayersPanelProps {
  layers: Layer[];
  activeFrame: Frame | undefined;
  activeLayerId: string;
  selectedLayerIds: string[];
  palette: string[];
  width: number;
  height: number;
  onSelectLayers: (ids: string[], activeId: string) => void;
  onUpdateLayer: (id: string, updates: Partial<Layer>) => void;
  onUpdateLayers?: (ids: string[], updates: Partial<Layer>, customAction?: string) => void;
  onAddLayer: () => void;
  onAddGroupLayer?: () => void;
  onGroupSelectedLayers?: () => void;
  onUngroupSelectedLayers?: () => void;
  onAddLayerToGroup?: (groupId: string) => void;
  onToggleCollapseAllGroups?: (forceCollapse?: boolean) => void;
  onToggleAlphaLock?: (ids?: string[]) => void;
  onSoloLayer?: (id: string) => void;
  onShowAllLayers?: () => void;
  onMergeDown?: (layerId?: string) => void;
  onMergeSelected?: () => void;
  onMergeVisible?: () => void;
  onStampVisible?: () => void;
  onFlattenImage?: () => void;
  onClearLayer?: (layerId?: string) => void;
  onMoveLayerInStack?: (direction: 'up' | 'down' | 'top' | 'bottom') => void;
  onDuplicateLayer: (id: string) => void;
  onDeleteLayer: (id: string) => void;
  onDuplicateSelectedLayers: () => void;
  onDeleteSelectedLayers: () => void;
  onReorderLayers: (
    draggedIds: string | string[],
    targetId: string,
    position: 'before' | 'after' | 'inside' | 'outside' | 'root-bottom'
  ) => void;
  onOpenLayerProperties?: (layer: Layer) => void;
  layerPropertiesState?: { isOpen: boolean; layer: Layer | null };
  onCloseLayerProperties?: () => void;
  onPreviewLayer?: (id: string, updates: Partial<Layer>) => void;
  onRevertLayerPreview?: (id: string, snapshot: Partial<Layer>) => void;
  onSelectLayerPixels?: (layerId: string, mode?: SelectionMode) => void;
  density?: 'compact' | 'touch';
  className?: string;
  onDropImageFiles?: (files: File[]) => void;
}

interface DragState {
  ids: string[];
  primaryId: string;
  overId: string | null;
  position: 'before' | 'after' | 'inside' | 'outside' | 'root-bottom';
}

interface SwipeState {
  kind: 'visible' | 'locked';
  targetValue: boolean;
  touchedIds: Set<string>;
}

interface LayerRowProps {
  layer: Layer;
  pixels: PixelGrid | undefined;
  groupLayers: Layer[] | undefined;
  groupActiveFrame: Frame | undefined;
  palette: string[];
  width: number;
  height: number;
  isActive: boolean;
  isSelected: boolean;
  selectedCount: number;
  isDragging: boolean;
  dragCount: number;
  isDragPrimary: boolean;
  canDrag: boolean;
  dropPosition: DragState['position'] | null;
  effectiveVis: boolean;
  effectiveLocked: boolean;
  displayVisible: boolean;
  displayLocked: boolean;
  isSearchContextOnly: boolean;
  hasHiddenLayers: boolean;
  isEditing: boolean;
  isAnyEditing: boolean;
  editName: string;
  editInputRef: React.RefObject<HTMLInputElement | null>;
  onRegisterRowRef: (id: string, el: HTMLDivElement | null) => void;
  onEditNameChange: (name: string) => void;
  onSaveEditing: () => void;
  onCancelEditing: () => void;
  onDragStart: (e: React.DragEvent, id: string) => void;
  onDragOver: (e: React.DragEvent, layer: Layer) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  onLayerClick: (e: React.MouseEvent, id: string) => void;
  onLayerContextMenu: (layer: Layer) => void;
  onRowPointerEnter: (layer: Layer) => void;
  onStartSwipe: (e: React.PointerEvent, layer: Layer, kind: 'visible' | 'locked') => void;
  onSoloLayer?: (id: string) => void;
  onShowAllLayers?: () => void;
  onToggleAlphaLock?: (ids?: string[]) => void;
  onStartEditing: (layer: Layer) => void;
  onUpdateLayer: (id: string, updates: Partial<Layer>) => void;
  onAddLayerToGroup?: (groupId: string) => void;
  onGroupSelectedLayers?: () => void;
  onUngroupSelectedLayers?: () => void;
  onMergeDown?: (layerId?: string) => void;
  onMergeSelected?: () => void;
  onMergeVisible?: () => void;
  onStampVisible?: () => void;
  onFlattenImage?: () => void;
  onClearLayer?: (layerId?: string) => void;
  onMoveLayerInStack?: (direction: 'up' | 'down' | 'top' | 'bottom') => void;
  onOpenLayerProperties?: (layer: Layer) => void;
  onSelectLayerPixels?: (layerId: string, mode?: SelectionMode) => void;
  onDuplicateLayer: (id: string) => void;
  onDuplicateSelectedLayers: () => void;
  onDeleteLayer: (id: string) => void;
  onDeleteSelectedLayers: () => void;
  isTouch: boolean;
}

const LayerRow: React.FC<LayerRowProps> = ({
  layer,
  pixels,
  groupLayers,
  groupActiveFrame,
  palette,
  width,
  height,
  isActive,
  isSelected,
  selectedCount,
  isDragging,
  dragCount,
  isDragPrimary,
  canDrag,
  dropPosition,
  effectiveVis,
  effectiveLocked,
  displayVisible,
  displayLocked,
  isSearchContextOnly,
  hasHiddenLayers,
  isEditing,
  isAnyEditing,
  editName,
  editInputRef,
  onRegisterRowRef,
  onEditNameChange,
  onSaveEditing,
  onCancelEditing,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onLayerClick,
  onLayerContextMenu,
  onRowPointerEnter,
  onStartSwipe,
  onSoloLayer,
  onShowAllLayers,
  onToggleAlphaLock,
  onStartEditing,
  onUpdateLayer,
  onAddLayerToGroup,
  onGroupSelectedLayers,
  onUngroupSelectedLayers,
  onMergeDown,
  onMergeSelected,
  onMergeVisible,
  onStampVisible,
  onFlattenImage,
  onClearLayer,
  onMoveLayerInStack,
  onOpenLayerProperties,
  onSelectLayerPixels,
  onDuplicateLayer,
  onDuplicateSelectedLayers,
  onDeleteLayer,
  onDeleteSelectedLayers,
  isTouch,
}) => {
  const isGroup = layer.type === 'group';
  const childLevel = layer.childLevel ?? 0;
  const tagObj = layer.colorTag ? ENTITY_COLOR_TAGS.find((t) => t.id === layer.colorTag) : null;
  const isInheritedLock = !displayLocked && effectiveLocked;
  const showBlendBadge = !isGroup && layer.blendMode && layer.blendMode !== 'normal';
  const showOpacityBadge = layer.opacity < 100;
  const multiContext = isSelected && selectedCount > 1;

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <div
            ref={(el) => onRegisterRowRef(layer.id, el)}
            role="treeitem"
            aria-selected={isSelected}
            aria-expanded={isGroup ? !layer.collapsed : undefined}
            aria-level={childLevel + 1}
            draggable={canDrag && !isAnyEditing}
            onDragStart={(e) => canDrag && onDragStart(e, layer.id)}
            onDragOver={(e) => canDrag && onDragOver(e, layer)}
            onDrop={onDrop}
            onDragEnd={onDragEnd}
            onClick={(e) => onLayerClick(e, layer.id)}
            onContextMenu={() => onLayerContextMenu(layer)}
            onPointerEnter={() => onRowPointerEnter(layer)}
            className={cn(
              'group relative flex items-center gap-1.5 rounded-sm border border-transparent pr-1.5 transition-colors',
              isTouch ? 'min-h-[44px] py-1.5' : 'py-1',
              isDragging && 'opacity-35',
              isSearchContextOnly && 'opacity-60',
              isActive
                ? 'border-primary/40 bg-primary/14'
                : isSelected
                  ? 'border-primary/20 bg-primary/8'
                  : 'hover:bg-accent/60',
              dropPosition === 'inside' && 'border-primary bg-primary/15 ring-1 ring-primary/50',
              dropPosition === 'outside' && 'border-l-2 border-l-warning bg-warning/10'
            )}
            style={{
              paddingLeft: `${childLevel * 14 + 4}px`,
            }}
          >
            {/* Color Tag Stripe */}
            {tagObj && (
              <div
                className="pointer-events-none absolute top-0.5 bottom-0.5 left-0 w-[3px] rounded-r-full"
                style={{ backgroundColor: tagObj.hex }}
              />
            )}

            {/* Nesting guide lines */}
            {childLevel > 0 &&
              Array.from({ length: childLevel }).map((_, i) => (
                <div
                  key={i}
                  className="pointer-events-none absolute top-0 bottom-0 w-px bg-border"
                  style={{ left: `${i * 14 + 10}px` }}
                />
              ))}

            {/* Drop indicators */}
            {dropPosition === 'before' && (
              <div className="pointer-events-none absolute -top-0.5 right-0 left-0 z-30 flex h-0.5 items-center rounded-full bg-primary">
                <div className="-ml-1 h-1.5 w-1.5 rounded-full bg-primary" />
              </div>
            )}
            {dropPosition === 'after' && (
              <div className="pointer-events-none absolute right-0 -bottom-0.5 left-0 z-30 flex h-0.5 items-center rounded-full bg-primary">
                <div className="-ml-1 h-1.5 w-1.5 rounded-full bg-primary" />
              </div>
            )}
            {dropPosition === 'outside' && (
              <div className="pointer-events-none absolute -bottom-0.5 left-0 right-0 z-30 flex h-0.5 items-center rounded-full bg-warning">
                <div className="-ml-1 h-1.5 w-1.5 rounded-full bg-warning" />
              </div>
            )}

            {/* Multi-drag badge */}
            {isDragPrimary && dragCount > 1 && (
              <div className="pointer-events-none absolute -top-1.5 right-2 z-40 rounded-full bg-primary px-1.5 py-0.5 font-mono text-[9px] font-semibold text-primary-foreground shadow">
                {dragCount} layers
              </div>
            )}

            {/* Group chevron OR drag handle */}
            {isGroup ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdateLayer(layer.id, { collapsed: !layer.collapsed });
                }}
                aria-label={layer.collapsed ? 'Expand group' : 'Collapse group'}
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {layer.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              </button>
            ) : (
              <span
                className={cn(
                  'shrink-0 text-muted-foreground/35 transition-opacity group-hover:text-muted-foreground/75',
                  canDrag ? 'cursor-grab active:cursor-grabbing' : 'opacity-20'
                )}
                title={canDrag ? 'Drag to reorder' : 'Clear filter to reorder layers'}
              >
                <GripVertical size={11} />
              </span>
            )}

            {/* Thumbnail (Ctrl/Cmd+Click to select layer pixels) */}
            <div
              onClick={(e) => {
                if (!isGroup && (e.ctrlKey || e.metaKey) && onSelectLayerPixels) {
                  e.stopPropagation();
                  const mode = resolveSelectionBooleanMode('replace', e.shiftKey, e.altKey);
                  onSelectLayerPixels(layer.id, mode);
                }
              }}
              className={cn(
                'relative shrink-0',
                !isGroup && onSelectLayerPixels && 'cursor-pointer',
                !effectiveVis && 'opacity-40'
              )}
              title={
                !isGroup && onSelectLayerPixels
                  ? 'Ctrl+Click thumbnail to select layer pixels (+Shift add, +Alt subtract)'
                  : undefined
              }
            >
              {isGroup ? (
                <GroupThumbnail
                  groupId={layer.id}
                  layers={groupLayers ?? []}
                  activeFrame={groupActiveFrame}
                  palette={palette}
                  width={width}
                  height={height}
                  collapsed={!!layer.collapsed}
                />
              ) : (
                <LayerThumbnail pixels={pixels} palette={palette} width={width} height={height} />
              )}
            </div>

            {/* Name + Inline Low-Noise Badges */}
            <div className="flex min-w-0 flex-1 flex-col justify-center">
              <div className="flex min-w-0 items-center gap-1">
                {isEditing ? (
                  <Input
                    ref={editInputRef}
                    value={editName}
                    onChange={(e) => onEditNameChange(e.target.value)}
                    onBlur={onSaveEditing}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') onSaveEditing();
                      if (e.key === 'Escape') onCancelEditing();
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className="h-5 px-1 text-[11px]"
                  />
                ) : (
                  <span
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onStartEditing(layer);
                    }}
                    title={`${layer.name} (Double-click to rename)`}
                    className={cn(
                      'min-w-0 flex-1 truncate text-xs leading-tight',
                      isGroup && 'font-semibold',
                      !effectiveVis
                        ? 'text-muted-foreground/45 line-through decoration-muted-foreground/30'
                        : isActive
                          ? 'font-medium text-foreground'
                          : 'text-foreground/85'
                    )}
                  >
                    {layer.name}
                  </span>
                )}
              </div>

              {/* Compact metadata sub-line ONLY when non-default state exists */}
              {(showBlendBadge || showOpacityBadge || layer.lockAlpha || (layer.lockMovement && !displayLocked)) && (
                <div className="mt-0.5 flex items-center gap-1">
                  {showBlendBadge && (
                    <span
                      title={`Blend Mode: ${BLEND_MODE_LABEL_MAP[layer.blendMode] || layer.blendMode}`}
                      className="rounded-[2px] bg-primary/15 px-1 py-px font-mono text-[9px] font-medium leading-none text-primary"
                    >
                      {BLEND_MODE_SHORT_MAP[layer.blendMode] || layer.blendMode}
                    </span>
                  )}
                  {showOpacityBadge && (
                    <span
                      title={`Opacity: ${layer.opacity}%`}
                      className="font-mono text-[9px] leading-none text-muted-foreground tabular-nums"
                    >
                      {layer.opacity}%
                    </span>
                  )}
                  {!isGroup && layer.lockAlpha && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateLayer(layer.id, { lockAlpha: false });
                      }}
                      title="Alpha Lock active (Click to disable, or press /)"
                      className="inline-flex items-center text-amber-400 hover:text-amber-300"
                    >
                      <AlphaLockIcon size={10} />
                    </button>
                  )}
                  {layer.lockMovement && !displayLocked && (
                    <span
                      title="Movement locked"
                      className="inline-flex items-center text-muted-foreground"
                    >
                      <Move size={9} />
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Right-side compact controls: Lock, Properties, Eye */}
            <div className="flex shrink-0 items-center gap-0.5">
              {/* Lock button (supports swipe drag!) */}
              <button
                type="button"
                onPointerDown={(e) => {
                  if (isInheritedLock) return;
                  onStartSwipe(e, layer, 'locked');
                }}
                onClick={(e) => e.stopPropagation()}
                aria-label={
                  displayLocked
                    ? 'Unlock layer'
                    : isInheritedLock
                      ? 'Locked by parent group'
                      : 'Lock layer'
                }
                title={
                  displayLocked
                    ? 'Locked (Click or drag to swipe lock)'
                    : isInheritedLock
                      ? 'Locked by parent group'
                      : 'Lock layer (Click or drag to swipe lock)'
                }
                className={cn(
                  'flex items-center justify-center rounded-sm transition-all',
                  isTouch ? 'h-8 w-8' : 'h-5 w-5',
                  displayLocked
                    ? 'text-amber-400 opacity-100 hover:bg-amber-400/15'
                    : isInheritedLock
                      ? 'cursor-default text-amber-400/45 opacity-100'
                      : isTouch
                        ? 'text-muted-foreground/45 hover:bg-accent hover:text-foreground'
                        : 'text-muted-foreground/45 opacity-0 group-hover:opacity-100 hover:bg-accent hover:text-foreground'
                )}
              >
                {displayLocked || isInheritedLock ? (
                  <Lock size={isTouch ? 13 : 11} />
                ) : (
                  <Unlock size={isTouch ? 13 : 11} />
                )}
              </button>

              {/* Layer Properties trigger */}
              {onOpenLayerProperties && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenLayerProperties(layer);
                  }}
                  aria-label={`Properties for ${layer.name}`}
                  title="Layer Properties..."
                  className={cn(
                    'flex items-center justify-center rounded-sm text-muted-foreground transition-all hover:bg-accent hover:text-foreground',
                    isTouch
                      ? 'h-8 w-8'
                      : 'h-5 w-5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                  )}
                >
                  <Settings size={isTouch ? 13 : 11} />
                </button>
              )}

              {/* Visibility Eye (Click: toggle, Alt+Click: Solo, Drag: swipe across rows!) */}
              <button
                type="button"
                onPointerDown={(e) => {
                  if (e.button === 0 && e.altKey && onSoloLayer) {
                    e.preventDefault();
                    e.stopPropagation();
                    onSoloLayer(layer.id);
                    return;
                  }
                  onStartSwipe(e, layer, 'visible');
                }}
                onClick={(e) => e.stopPropagation()}
                aria-label={displayVisible ? 'Hide layer' : 'Show layer'}
                title={
                  displayVisible
                    ? 'Visible — Click: Toggle · Alt+Click: Solo · Drag: Swipe'
                    : 'Hidden — Click: Toggle · Alt+Click: Solo · Drag: Swipe'
                }
                className={cn(
                  'flex items-center justify-center rounded-sm transition-colors',
                  isTouch ? 'h-8 w-8' : 'h-5 w-5',
                  !displayVisible
                    ? 'text-muted-foreground/35 hover:bg-accent hover:text-foreground'
                    : !effectiveVis
                      ? 'text-muted-foreground/45 hover:bg-accent hover:text-foreground'
                      : 'text-foreground/75 hover:bg-accent hover:text-foreground'
                )}
              >
                {displayVisible ? (
                  <Eye size={isTouch ? 15 : 13} />
                ) : (
                  <EyeOff size={isTouch ? 15 : 13} />
                )}
              </button>
            </div>
          </div>
        }
      />

      <ContextMenuContent className="min-w-[13.5rem]">
        {isGroup && onAddLayerToGroup && (
          <>
            <ContextMenuItem onSelect={() => onAddLayerToGroup(layer.id)}>
              <Plus size={12} className="text-primary" /> Add Layer Inside
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}

        {onGroupSelectedLayers && (
          <ContextMenuItem onSelect={onGroupSelectedLayers}>
            <FolderPlus size={12} /> {multiContext ? `Group Selected (${selectedCount})` : 'Group Layer'}
            <ContextMenuShortcut>Ctrl+G</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        {(isGroup || layer.parentId) && onUngroupSelectedLayers && (
          <ContextMenuItem onSelect={onUngroupSelectedLayers}>
            <FolderOutput size={12} /> Ungroup
            <ContextMenuShortcut>Ctrl+Shift+G</ContextMenuShortcut>
          </ContextMenuItem>
        )}

        <ContextMenuSeparator />

        {/* Merge & Flatten Operations */}
        {!isGroup && onMergeDown && (
          <ContextMenuItem onSelect={() => onMergeDown(layer.id)}>
            <Layers size={12} /> Merge Down
            <ContextMenuShortcut>Ctrl+M</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        {multiContext && onMergeSelected && (
          <ContextMenuItem onSelect={onMergeSelected}>
            <Layers size={12} /> Merge Selected ({selectedCount})
            <ContextMenuShortcut>Ctrl+Shift+M</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        {onMergeVisible && (
          <ContextMenuItem onSelect={onMergeVisible}>
            <Layers size={12} /> Merge Visible
            <ContextMenuShortcut>Ctrl+Shift+E</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        {onStampVisible && (
          <ContextMenuItem onSelect={onStampVisible}>
            <Copy size={12} /> Stamp Visible to New Layer
            <ContextMenuShortcut>Ctrl+Alt+Shift+E</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        {onFlattenImage && (
          <ContextMenuItem onSelect={onFlattenImage}>
            <Layers size={12} /> Flatten Image
          </ContextMenuItem>
        )}

        <ContextMenuSeparator />

        {/* Visibility & Locks */}
        {onSoloLayer && (
          <ContextMenuItem onSelect={() => onSoloLayer(layer.id)}>
            <Eye size={12} /> Solo / Isolate Layer
            <ContextMenuShortcut>Alt+Eye</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        {hasHiddenLayers && onShowAllLayers && (
          <ContextMenuItem onSelect={onShowAllLayers}>
            <Eye size={12} /> Show All Layers
          </ContextMenuItem>
        )}
        {!isGroup && (
          <ContextMenuItem
            onSelect={() => {
              if (multiContext && onToggleAlphaLock) {
                onToggleAlphaLock();
              } else {
                onUpdateLayer(layer.id, { lockAlpha: !layer.lockAlpha });
              }
            }}
          >
            <AlphaLockIcon size={12} className={layer.lockAlpha ? 'text-amber-400' : undefined} />
            {layer.lockAlpha ? 'Unlock Transparent Pixels' : 'Lock Transparent Pixels'}
            <ContextMenuShortcut>/</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={() => onUpdateLayer(layer.id, { lockMovement: !layer.lockMovement })}>
          <Move size={12} /> {layer.lockMovement ? 'Unlock Movement' : 'Lock Movement'}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => onUpdateLayer(layer.id, { locked: !layer.locked })}>
          {layer.locked ? <Unlock size={12} /> : <Lock size={12} />}
          {layer.locked ? 'Unlock Layer' : 'Lock Layer'}
        </ContextMenuItem>

        <ContextMenuSeparator />

        {/* Arrange Submenu */}
        {onMoveLayerInStack && (
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <ArrowUp size={12} /> Arrange
            </ContextMenuSubTrigger>
            <ContextMenuSubContent>
              <ContextMenuItem onSelect={() => onMoveLayerInStack('top')}>
                Bring to Top
                <ContextMenuShortcut>Ctrl+Shift+]</ContextMenuShortcut>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => onMoveLayerInStack('up')}>
                Move Up
                <ContextMenuShortcut>Ctrl+]</ContextMenuShortcut>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => onMoveLayerInStack('down')}>
                Move Down
                <ContextMenuShortcut>Ctrl+[</ContextMenuShortcut>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => onMoveLayerInStack('bottom')}>
                Send to Bottom
                <ContextMenuShortcut>Ctrl+Shift+[</ContextMenuShortcut>
              </ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}

        {/* Color Tag Submenu */}
        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <Tag size={12} /> Color Tag
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuItem onSelect={() => onUpdateLayer(layer.id, { colorTag: undefined })}>
              <span className="h-2.5 w-2.5 rounded-full border border-border bg-transparent" />
              None
              {!layer.colorTag && <Check size={11} className="ml-auto text-primary" />}
            </ContextMenuItem>
            {ENTITY_COLOR_TAGS.map((tag) => (
              <ContextMenuItem
                key={tag.id}
                onSelect={() => onUpdateLayer(layer.id, { colorTag: tag.id })}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: tag.hex }}
                />
                {tag.label}
                {layer.colorTag === tag.id && <Check size={11} className="ml-auto text-primary" />}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>

        <ContextMenuSeparator />

        {!isGroup && onSelectLayerPixels && (
          <ContextMenuItem onSelect={() => onSelectLayerPixels(layer.id, 'replace')}>
            <BoxSelect size={12} className="text-primary" /> Select Layer Pixels
            <ContextMenuShortcut>Ctrl+Thumb</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        {!isGroup && onClearLayer && (
          <ContextMenuItem
            disabled={effectiveLocked}
            onSelect={() => onClearLayer(layer.id)}
          >
            <Eraser size={12} /> Clear Layer
          </ContextMenuItem>
        )}
        {onOpenLayerProperties && (
          <ContextMenuItem onSelect={() => onOpenLayerProperties(layer)}>
            <Settings size={12} className="text-muted-foreground" /> Layer Properties...
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={() => onStartEditing(layer)}>
          Rename
          <ContextMenuShortcut>F2</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() =>
            multiContext ? onDuplicateSelectedLayers() : onDuplicateLayer(layer.id)
          }
        >
          <Copy size={12} /> {multiContext ? `Duplicate (${selectedCount})` : 'Duplicate'}
          <ContextMenuShortcut>Ctrl+J</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          destructive
          onSelect={() =>
            multiContext ? onDeleteSelectedLayers() : onDeleteLayer(layer.id)
          }
        >
          <Trash2 size={12} /> {multiContext ? `Delete (${selectedCount})` : 'Delete'}
          <ContextMenuShortcut>Del</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
};

export const LayersPanel: React.FC<LayersPanelProps> = ({
  layers,
  activeFrame,
  activeLayerId,
  selectedLayerIds,
  palette,
  width,
  height,
  onSelectLayers,
  onUpdateLayer,
  onUpdateLayers,
  onAddLayer,
  onAddGroupLayer,
  onGroupSelectedLayers,
  onUngroupSelectedLayers,
  onAddLayerToGroup,
  onToggleCollapseAllGroups,
  onToggleAlphaLock,
  onSoloLayer,
  onShowAllLayers,
  onMergeDown,
  onMergeSelected,
  onMergeVisible,
  onStampVisible,
  onFlattenImage,
  onClearLayer,
  onMoveLayerInStack,
  onDuplicateLayer,
  onDeleteLayer,
  onDuplicateSelectedLayers,
  onDeleteSelectedLayers,
  onReorderLayers,
  onOpenLayerProperties,
  layerPropertiesState,
  onCloseLayerProperties,
  onPreviewLayer,
  onRevertLayerPreview,
  onSelectLayerPixels,
  density = 'compact',
  className,
  onDropImageFiles,
}) => {
  const isTouch = density === 'touch';
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [isFileDragOver, setIsFileDragOver] = useState(false);

  const dragStateRef = useRef<DragState | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const selectionAnchorRef = useRef<string>(activeLayerId);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const editInputRef = useRef<HTMLInputElement>(null);

  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Pointer-swipe batch toggle state for Eye and Lock icons
  const swipeRef = useRef<SwipeState | null>(null);
  const [swipeOverrides, setSwipeOverrides] = useState<Record<string, Partial<Layer>> | null>(null);

  const activeLayer = layers.find((l) => l.id === activeLayerId);

  useEffect(() => {
    clearLiveLayerOpacity();
  }, [activeLayerId]);

  useEffect(() => {
    return () => {
      clearLiveLayerOpacity();
    };
  }, []);

  useEffect(() => {
    if (!isFileDragOver) return;
    const clear = () => setIsFileDragOver(false);
    window.addEventListener('drop', clear);
    window.addEventListener('dragend', clear);
    return () => {
      window.removeEventListener('drop', clear);
      window.removeEventListener('dragend', clear);
    };
  }, [isFileDragOver]);

  const applyBatchUpdate = (ids: string[], updates: Partial<Layer>, customAction?: string) => {
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length === 0) return;
    if (onUpdateLayers) {
      onUpdateLayers(uniqueIds, updates, customAction);
    } else {
      uniqueIds.forEach((id) => onUpdateLayer(id, updates));
    }
  };

  // Build hierarchy metadata and filtered visible rows
  const parentMap = useMemo(() => getLayerParentMap(layers), [layers]);
  const layerById = useMemo(() => new Map<string, Layer>(layers.map((l) => [l.id, l])), [layers]);

  const collapsedLayerIds = useMemo(() => {
    const set = new Set<string>();
    for (const layer of layers) {
      let curr: Layer | undefined = layer;
      const visited = new Set<string>();
      while (curr) {
        if (visited.has(curr.id)) break;
        visited.add(curr.id);
        const parent: Layer | undefined =
          parentMap.get(curr.id) || (curr.parentId ? layerById.get(curr.parentId) : undefined);
        if (parent) {
          if (parent.collapsed) {
            set.add(layer.id);
            break;
          }
          curr = parent;
        } else {
          break;
        }
      }
    }
    return set;
  }, [layers, parentMap, layerById]);

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const isFiltering = trimmedQuery.length > 0;

  const { visibleRows, searchDirectMatchIds } = useMemo(() => {
    const rev = layers.slice().reverse();
    if (!isFiltering) {
      return {
        visibleRows: rev.filter((l) => !collapsedLayerIds.has(l.id)),
        searchDirectMatchIds: null as Set<string> | null,
      };
    }

    const directMatches = new Set<string>();
    const ancestorIds = new Set<string>();

    for (const l of rev) {
      const blendLabel = (BLEND_MODE_LABEL_MAP[l.blendMode] || l.blendMode).toLowerCase();
      const tagLabel = l.colorTag
        ? (ENTITY_COLOR_TAGS.find((t) => t.id === l.colorTag)?.label || '').toLowerCase()
        : '';
      const matched =
        l.name.toLowerCase().includes(trimmedQuery) ||
        blendLabel.includes(trimmedQuery) ||
        tagLabel.includes(trimmedQuery) ||
        (trimmedQuery === 'locked' && l.locked) ||
        (trimmedQuery === 'alpha' && Boolean(l.lockAlpha)) ||
        (trimmedQuery === 'hidden' && !l.visible) ||
        (trimmedQuery === 'group' && l.type === 'group');

      if (matched) {
        directMatches.add(l.id);
        let p = parentMap.get(l.id) ?? null;
        while (p) {
          ancestorIds.add(p.id);
          p = parentMap.get(p.id) ?? null;
        }
      }
    }

    return {
      visibleRows: rev.filter((l) => directMatches.has(l.id) || ancestorIds.has(l.id)),
      searchDirectMatchIds: directMatches,
    };
  }, [layers, isFiltering, trimmedQuery, collapsedLayerIds, parentMap]);

  const latestRef = useRef({
    layers,
    visibleRows,
    activeLayerId,
    selectedLayerIds,
    editingId,
    editName,
    parentMap,
    onSelectLayers,
    onUpdateLayer,
    onUpdateLayers,
    onReorderLayers,
    onDeleteSelectedLayers,
    onDeleteLayer,
    onToggleAlphaLock,
  });

  useLayoutEffect(() => {
    latestRef.current = {
      layers,
      visibleRows,
      activeLayerId,
      selectedLayerIds,
      editingId,
      editName,
      parentMap,
      onSelectLayers,
      onUpdateLayer,
      onUpdateLayers,
      onReorderLayers,
      onDeleteSelectedLayers,
      onDeleteLayer,
      onToggleAlphaLock,
    };
  });

  // Commit swipe toggle on global pointerup/pointercancel
  useEffect(() => {
    const commitSwipe = () => {
      const swipe = swipeRef.current;
      if (!swipe) return;
      swipeRef.current = null;
      const ids = Array.from(swipe.touchedIds);
      setSwipeOverrides(null);
      if (ids.length === 0) return;
      const updates: Partial<Layer> =
        swipe.kind === 'visible'
          ? { visible: swipe.targetValue }
          : { locked: swipe.targetValue };
      const label =
        swipe.kind === 'visible'
          ? swipe.targetValue
            ? ids.length > 1
              ? `Show ${ids.length} Layers`
              : 'Show Layer'
            : ids.length > 1
              ? `Hide ${ids.length} Layers`
              : 'Hide Layer'
          : swipe.targetValue
            ? ids.length > 1
              ? `Lock ${ids.length} Layers`
              : 'Lock Layer'
            : ids.length > 1
              ? `Unlock ${ids.length} Layers`
              : 'Unlock Layer';
      const { onUpdateLayers: batchFn, onUpdateLayer: singleFn } = latestRef.current;
      if (batchFn) {
        batchFn(ids, updates, label);
      } else {
        ids.forEach((id) => singleFn(id, updates));
      }
    };

    window.addEventListener('pointerup', commitSwipe);
    window.addEventListener('pointercancel', commitSwipe);
    return () => {
      window.removeEventListener('pointerup', commitSwipe);
      window.removeEventListener('pointercancel', commitSwipe);
    };
  }, []);

  const handleStartSwipe = (
    e: React.PointerEvent,
    layer: Layer,
    kind: 'visible' | 'locked'
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const targetValue = kind === 'visible' ? !layer.visible : !layer.locked;
    swipeRef.current = {
      kind,
      targetValue,
      touchedIds: new Set([layer.id]),
    };
    setSwipeOverrides({ [layer.id]: { [kind]: targetValue } });
  };

  const handleRowPointerEnter = (layer: Layer) => {
    const swipe = swipeRef.current;
    if (!swipe) return;
    if (swipe.touchedIds.has(layer.id)) return;
    swipe.touchedIds.add(layer.id);
    setSwipeOverrides((prev) => ({
      ...(prev ?? {}),
      [layer.id]: { [swipe.kind]: swipe.targetValue },
    }));
  };

  const handlePanelFileDragEnter = (e: React.DragEvent) => {
    if (!onDropImageFiles || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setIsFileDragOver(true);
  };

  const handlePanelFileDragOver = (e: React.DragEvent) => {
    if (!onDropImageFiles || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (!isFileDragOver) setIsFileDragOver(true);
  };

  const handlePanelFileDragLeave = (e: React.DragEvent) => {
    if (!isFileDragOver) return;
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsFileDragOver(false);
    }
  };

  const handlePanelFileDrop = (e: React.DragEvent) => {
    if (!onDropImageFiles || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setIsFileDragOver(false);
    const files = extractDroppedFiles(e);
    if (files.length > 0) {
      onDropImageFiles(files);
    }
  };

  const registerRowRef = (id: string, el: HTMLDivElement | null) => {
    if (el) rowRefs.current.set(id, el);
    else rowRefs.current.delete(id);
  };

  const startEditing = (layer: Layer) => {
    setEditingId(layer.id);
    setEditName(layer.name);
    setTimeout(() => {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    }, 30);
  };

  const saveEditing = () => {
    const { editingId: curEditingId, editName: curEditName, onUpdateLayer: updateFn } =
      latestRef.current;
    if (curEditingId && curEditName.trim()) {
      updateFn(curEditingId, { name: curEditName.trim() });
    }
    setEditingId(null);
  };

  const cancelEditing = () => {
    setEditingId(null);
  };

  const handleLayerClick = (e: React.MouseEvent, id: string) => {
    const {
      visibleRows: curVisible,
      activeLayerId: curActiveId,
      selectedLayerIds: curSelectedIds,
      onSelectLayers: selectFn,
    } = latestRef.current;

    if (e.shiftKey) {
      const visibleIds = curVisible.map((l) => l.id);
      const anchor = visibleIds.includes(selectionAnchorRef.current)
        ? selectionAnchorRef.current
        : curActiveId;
      const startIdx = visibleIds.indexOf(anchor);
      const endIdx = visibleIds.indexOf(id);
      if (startIdx !== -1 && endIdx !== -1) {
        const range = visibleIds.slice(Math.min(startIdx, endIdx), Math.max(startIdx, endIdx) + 1);
        selectFn(range, id);
        return;
      }
      selectFn([id], id);
      selectionAnchorRef.current = id;
      return;
    }

    if (e.ctrlKey || e.metaKey) {
      let nextSelection = [...curSelectedIds];
      let nextActive = id;
      if (nextSelection.includes(id)) {
        if (nextSelection.length > 1) {
          nextSelection = nextSelection.filter((sid) => sid !== id);
          if (id === curActiveId) {
            nextActive = nextSelection[nextSelection.length - 1];
          } else {
            nextActive = curActiveId;
          }
        }
      } else {
        nextSelection.push(id);
      }
      selectionAnchorRef.current = nextActive;
      selectFn(nextSelection, nextActive);
      return;
    }

    selectionAnchorRef.current = id;
    selectFn([id], id);
  };

  const handleLayerContextMenu = (layer: Layer) => {
    const { selectedLayerIds: curSelectedIds, onSelectLayers: selectFn } = latestRef.current;
    if (!curSelectedIds.includes(layer.id)) {
      selectionAnchorRef.current = layer.id;
      selectFn([layer.id], layer.id);
    }
  };

  const handleTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (
      editingId !== null ||
      (target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable))
    ) {
      return;
    }

    const {
      visibleRows: curVisible,
      activeLayerId: curActiveId,
      selectedLayerIds: curSelectedIds,
      parentMap: curParentMap,
      onSelectLayers: selectFn,
      onUpdateLayer: updateFn,
      onDeleteSelectedLayers: deleteMultiFn,
      onDeleteLayer: deleteSingleFn,
      onToggleAlphaLock: toggleAlphaFn,
    } = latestRef.current;

    if (curVisible.length === 0) return;
    const curIdx = curVisible.findIndex((l) => l.id === curActiveId);
    const curLayer = curIdx >= 0 ? curVisible[curIdx] : curVisible[0];

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const delta = e.key === 'ArrowUp' ? -1 : 1;
      const nextIdx = Math.max(0, Math.min(curVisible.length - 1, (curIdx === -1 ? 0 : curIdx) + delta));
      const nextLayer = curVisible[nextIdx];
      if (!nextLayer) return;

      if (e.shiftKey) {
        const visibleIds = curVisible.map((l) => l.id);
        const anchor = visibleIds.includes(selectionAnchorRef.current)
          ? selectionAnchorRef.current
          : curActiveId;
        const aIdx = visibleIds.indexOf(anchor);
        if (aIdx !== -1) {
          const range = visibleIds.slice(Math.min(aIdx, nextIdx), Math.max(aIdx, nextIdx) + 1);
          selectFn(range, nextLayer.id);
        } else {
          selectFn([nextLayer.id], nextLayer.id);
        }
      } else {
        selectionAnchorRef.current = nextLayer.id;
        selectFn([nextLayer.id], nextLayer.id);
      }
      rowRefs.current.get(nextLayer.id)?.scrollIntoView({ block: 'nearest' });
      return;
    }

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (curLayer.type === 'group' && !curLayer.collapsed) {
        updateFn(curLayer.id, { collapsed: true });
      } else {
        const parent = curParentMap.get(curLayer.id);
        if (parent) {
          selectionAnchorRef.current = parent.id;
          selectFn([parent.id], parent.id);
          rowRefs.current.get(parent.id)?.scrollIntoView({ block: 'nearest' });
        }
      }
      return;
    }

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (curLayer.type === 'group') {
        if (curLayer.collapsed) {
          updateFn(curLayer.id, { collapsed: false });
        } else if (curIdx + 1 < curVisible.length) {
          const firstChild = curVisible[curIdx + 1];
          if (curParentMap.get(firstChild.id)?.id === curLayer.id) {
            selectionAnchorRef.current = firstChild.id;
            selectFn([firstChild.id], firstChild.id);
            rowRefs.current.get(firstChild.id)?.scrollIntoView({ block: 'nearest' });
          }
        }
      }
      return;
    }

    if (e.key === 'F2' || e.key === 'Enter') {
      e.preventDefault();
      startEditing(curLayer);
      return;
    }

    if (e.key === ' ') {
      e.preventDefault();
      const targetIds = curSelectedIds.length > 0 ? curSelectedIds : [curLayer.id];
      const nextVis = !curLayer.visible;
      applyBatchUpdate(
        targetIds,
        { visible: nextVis },
        nextVis ? 'Show Layers' : 'Hide Layers'
      );
      return;
    }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (curSelectedIds.length > 1) {
        deleteMultiFn();
      } else {
        deleteSingleFn(curLayer.id);
      }
      return;
    }

    if (e.key === '/') {
      e.preventDefault();
      if (toggleAlphaFn) {
        toggleAlphaFn();
      } else if (curLayer.type !== 'group') {
        updateFn(curLayer.id, { lockAlpha: !curLayer.lockAlpha });
      }
    }
  };

  // Multi-layer Drag & Drop
  const getDropTarget = (
    hoveredLayer: Layer,
    clientY: number,
    clientX: number,
    rect: DOMRect
  ): DragState | null => {
    const ds = dragStateRef.current;
    if (!ds) return null;
    const hoveredId = hoveredLayer.id;
    const curLayers = latestRef.current.layers;

    if (
      ds.ids.includes(hoveredId) ||
      ds.ids.some((dragId) => isDescendant(hoveredId, dragId, curLayers))
    ) {
      return null;
    }

    const rowH = rect.height;
    const relativeY = clientY - rect.top;
    const relativeX = clientX - rect.left;
    const childLevel = hoveredLayer.childLevel ?? 0;

    if (hoveredLayer.parentId && relativeX < Math.max(22, childLevel * 14)) {
      return { ...ds, overId: hoveredId, position: 'outside' };
    }

    if (hoveredLayer.type === 'group') {
      if (relativeY < rowH * 0.25) {
        return { ...ds, overId: hoveredId, position: 'before' };
      } else if (relativeY > rowH * 0.75) {
        return { ...ds, overId: hoveredId, position: 'after' };
      } else {
        return { ...ds, overId: hoveredId, position: 'inside' };
      }
    }

    if (relativeY < rowH * 0.5) {
      return { ...ds, overId: hoveredId, position: 'before' };
    }
    return { ...ds, overId: hoveredId, position: 'after' };
  };

  const handleDragStart = (e: React.DragEvent, id: string) => {
    if (isFiltering) {
      e.preventDefault();
      return;
    }
    e.stopPropagation();
    const { selectedLayerIds: curSelectedIds } = latestRef.current;
    const dragIds = curSelectedIds.includes(id) && curSelectedIds.length > 1 ? [...curSelectedIds] : [id];
    e.dataTransfer.setData('type', 'layer-panel');
    e.dataTransfer.setData('id', id);
    e.dataTransfer.effectAllowed = 'move';
    const newState: DragState = { ids: dragIds, primaryId: id, overId: null, position: 'after' };
    setDragState(newState);
    dragStateRef.current = newState;
  };

  const handleDragOver = (e: React.DragEvent, layer: Layer) => {
    if (!dragStateRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const newState = getDropTarget(layer, e.clientY, e.clientX, rect);
    if (!newState) {
      if (dragStateRef.current.overId !== null) {
        const resetState = { ...dragStateRef.current, overId: null };
        setDragState(resetState);
        dragStateRef.current = resetState;
      }
      return;
    }
    if (
      dragStateRef.current.overId !== newState.overId ||
      dragStateRef.current.position !== newState.position
    ) {
      setDragState(newState);
      dragStateRef.current = newState;
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    const ds = dragStateRef.current;
    if (!ds) return;
    e.preventDefault();
    e.stopPropagation();
    if (ds.overId && !ds.ids.includes(ds.overId)) {
      latestRef.current.onReorderLayers(
        ds.ids.length === 1 ? ds.ids[0] : ds.ids,
        ds.overId,
        ds.position
      );
    }
    setDragState(null);
    dragStateRef.current = null;
  };

  const handleDragEnd = () => {
    setDragState(null);
    dragStateRef.current = null;
  };

  const handleContainerDragOver = (e: React.DragEvent) => {
    if (!dragStateRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    if (dragStateRef.current.overId !== 'root-bottom') {
      const newState: DragState = {
        ...dragStateRef.current,
        overId: 'root-bottom',
        position: 'root-bottom',
      };
      setDragState(newState);
      dragStateRef.current = newState;
    }
  };

  const handleContainerDrop = (e: React.DragEvent) => {
    const ds = dragStateRef.current;
    if (!ds) return;
    e.preventDefault();
    e.stopPropagation();
    if (ds.overId === 'root-bottom' || !ds.overId) {
      latestRef.current.onReorderLayers(
        ds.ids.length === 1 ? ds.ids[0] : ds.ids,
        'root-bottom',
        'root-bottom'
      );
    }
    setDragState(null);
    dragStateRef.current = null;
  };

  // Multi-selection derived metadata for pinned header controls
  const selectedLayerSet = useMemo(() => new Set(selectedLayerIds), [selectedLayerIds]);
  const targetSelectedLayers = useMemo(() => {
    const matched = layers.filter((l) => selectedLayerSet.has(l.id));
    if (matched.length > 0) return matched;
    return activeLayer ? [activeLayer] : [];
  }, [layers, selectedLayerSet, activeLayer]);

  const targetSelectedIds = useMemo(
    () => targetSelectedLayers.map((l) => l.id),
    [targetSelectedLayers]
  );

  const selectedPixelLayers = useMemo(
    () => targetSelectedLayers.filter((l) => l.type !== 'group'),
    [targetSelectedLayers]
  );

  const commonBlendMode: LayerBlendMode | null = useMemo(() => {
    if (targetSelectedLayers.length === 0) return 'normal';
    const first = targetSelectedLayers[0].blendMode || 'normal';
    return targetSelectedLayers.every((l) => (l.blendMode || 'normal') === first) ? first : null;
  }, [targetSelectedLayers]);

  const commonOpacity: number | null = useMemo(() => {
    if (targetSelectedLayers.length === 0) return 100;
    const first = targetSelectedLayers[0].opacity ?? 100;
    return targetSelectedLayers.every((l) => (l.opacity ?? 100) === first) ? first : null;
  }, [targetSelectedLayers]);

  const allSelectedAlphaLocked =
    selectedPixelLayers.length > 0 && selectedPixelLayers.every((l) => Boolean(l.lockAlpha));
  const allSelectedMoveLocked =
    targetSelectedLayers.length > 0 && targetSelectedLayers.every((l) => Boolean(l.lockMovement));
  const allSelectedLocked =
    targetSelectedLayers.length > 0 && targetSelectedLayers.every((l) => Boolean(l.locked));

  const nonGroupLayers = useMemo(() => layers.filter((l) => l.type !== 'group'), [layers]);
  const visibleNonGroupCount = useMemo(
    () => nonGroupLayers.filter((l) => isLayerVisible(l, layers, parentMap)).length,
    [nonGroupLayers, layers, parentMap]
  );
  const hasHiddenLayers = useMemo(() => layers.some((l) => !l.visible), [layers]);
  const isLikelySolo = nonGroupLayers.length > 1 && visibleNonGroupCount === 1;

  const isMultiLayer = selectedLayerIds.length > 1;
  const selectedHasGroup = selectedLayerIds.some(
    (id) => layerById.get(id)?.type === 'group'
  );

  const propsLayer = layerPropertiesState?.layer ?? null;
  const [propsAnchorEl, setPropsAnchorEl] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!layerPropertiesState?.isOpen || !propsLayer) {
      setPropsAnchorEl(null);
      return;
    }
    setPropsAnchorEl(rowRefs.current.get(propsLayer.id) ?? null);
  }, [layerPropertiesState?.isOpen, propsLayer, layers]);

  const isAnyEditing = editingId !== null;
  const hasMergeOps = Boolean(
    onMergeDown || onMergeSelected || onMergeVisible || onStampVisible || onFlattenImage
  );

  return (
    <div
      onDragEnter={handlePanelFileDragEnter}
      onDragOver={handlePanelFileDragOver}
      onDragLeave={handlePanelFileDragLeave}
      onDrop={handlePanelFileDrop}
      className={cn('relative flex flex-col bg-card select-none', className)}
    >
      {/* Top Toolbar Header */}
      <div
        className={cn(
          'flex shrink-0 items-center justify-between border-b border-border bg-background/50 px-2.5',
          isTouch ? 'h-11' : 'h-8'
        )}
      >
        <span className="font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
          {isMultiLayer
            ? `${selectedLayerIds.length}/${layers.length} sel`
            : `${layers.length} ${layers.length === 1 ? 'layer' : 'layers'}`}
        </span>

        <Toolbar aria-label="Layer actions" className="gap-0.5">
          <Tooltip>
            <TooltipTrigger
              render={
                <Toggle
                  pressed={showSearch}
                  onPressedChange={(next) => {
                    if (!next) setSearchQuery('');
                    setShowSearch(next);
                  }}
                  variant="tint"
                  size={isTouch ? 'touch' : 'icon-sm'}
                  aria-label="Filter Layers"
                  className={cn(!isTouch && 'h-6 w-6')}
                />
              }
            >
              <Search size={isTouch ? 15 : 12} />
            </TooltipTrigger>
            <TooltipContent side="top">Filter Layers</TooltipContent>
          </Tooltip>

          {onToggleCollapseAllGroups && layers.some((l) => l.type === 'group') && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    type="button"
                    variant="ghost"
                    size={isTouch ? 'touch' : 'xs'}
                    aria-label="Expand or Collapse All Groups"
                    onClick={() => onToggleCollapseAllGroups()}
                  />
                }
              >
                <ChevronsUpDown size={isTouch ? 15 : 12} />
              </TooltipTrigger>
              <TooltipContent side="top">Expand / Collapse Groups</TooltipContent>
            </Tooltip>
          )}

          {onGroupSelectedLayers && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    type="button"
                    variant="ghost"
                    size={isTouch ? 'touch' : 'xs'}
                    aria-label={isMultiLayer ? 'Group Selected' : 'New Group'}
                    onClick={onGroupSelectedLayers}
                  />
                }
              >
                <FolderPlus size={isTouch ? 15 : 12} />
              </TooltipTrigger>
              <TooltipContent side="top">
                {isMultiLayer ? 'Group Selected (Ctrl+G)' : 'New Group'}
              </TooltipContent>
            </Tooltip>
          )}

          {onUngroupSelectedLayers && selectedHasGroup && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    type="button"
                    variant="ghost"
                    size={isTouch ? 'touch' : 'xs'}
                    aria-label="Ungroup Selected"
                    onClick={onUngroupSelectedLayers}
                  />
                }
              >
                <FolderOutput size={isTouch ? 15 : 12} />
              </TooltipTrigger>
              <TooltipContent side="top">Ungroup Selected (Ctrl+Shift+G)</TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size={isTouch ? 'touch' : 'xs'}
                  aria-label="Duplicate Selected Layer"
                  onClick={() =>
                    isMultiLayer ? onDuplicateSelectedLayers() : onDuplicateLayer(activeLayerId)
                  }
                />
              }
            >
              <Copy size={isTouch ? 15 : 12} />
            </TooltipTrigger>
            <TooltipContent side="top">Duplicate (Ctrl+J)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size={isTouch ? 'touch' : 'xs'}
                  aria-label="Delete Selected Layer"
                  onClick={() =>
                    isMultiLayer ? onDeleteSelectedLayers() : onDeleteLayer(activeLayerId)
                  }
                  className="hover:bg-destructive/15 hover:text-destructive"
                />
              }
            >
              <Trash2 size={isTouch ? 15 : 12} />
            </TooltipTrigger>
            <TooltipContent side="top">Delete (Del)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size={isTouch ? 'touch' : 'xs'}
                  aria-label="Add New Layer"
                  onClick={onAddLayer}
                  className="text-primary hover:bg-primary/15 hover:text-primary"
                />
              }
            >
              <Plus size={isTouch ? 16 : 14} />
            </TooltipTrigger>
            <TooltipContent side="top">New Layer</TooltipContent>
          </Tooltip>
        </Toolbar>
      </div>

      {/* Pinned Blend Mode, Scrubby Opacity & Lock Strip (Always visible like Photoshop / Affinity) */}
      {activeLayer && (
        <div className="flex shrink-0 flex-col gap-1.5 border-b border-border bg-background/35 px-2 py-1.5">
          {/* Row 1: Blend Mode + Scrubby Opacity */}
          <div className="flex items-center gap-1.5">
            <BlendModePicker
              value={commonBlendMode}
              isTouch={isTouch}
              className="flex-1"
              onPreview={(mode) => {
                publishLiveLayerOpacity({
                  layerId: activeLayer.id,
                  layerIds: targetSelectedIds,
                  blendMode: mode,
                });
              }}
              onClearPreview={() => clearLiveLayerOpacity()}
              onCommit={(mode) => {
                clearLiveLayerOpacity();
                applyBatchUpdate(
                  targetSelectedIds,
                  { blendMode: mode },
                  targetSelectedIds.length > 1
                    ? `Blend Mode (${targetSelectedIds.length} Layers)`
                    : `Blend Mode: ${BLEND_MODE_LABEL_MAP[mode] || mode}`
                );
              }}
            />

            <ScrubbyOpacity
              value={commonOpacity}
              fallbackValue={activeLayer.opacity ?? 100}
              isTouch={isTouch}
              onLivePreview={(val) => {
                publishLiveLayerOpacity({
                  layerId: activeLayer.id,
                  layerIds: targetSelectedIds,
                  opacity: val,
                });
              }}
              onClearPreview={() => clearLiveLayerOpacity()}
              onCommit={(val) => {
                clearLiveLayerOpacity();
                applyBatchUpdate(
                  targetSelectedIds,
                  { opacity: val },
                  targetSelectedIds.length > 1
                    ? `Opacity ${val}% (${targetSelectedIds.length} Layers)`
                    : `Opacity: ${val}%`
                );
              }}
            />
          </div>

          {/* Row 2: Lock Strip + Solo Reset + Stack/Merge Menu */}
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-0.5">
              <span className="mr-0.5 text-[10px] font-medium text-muted-foreground">Lock</span>

              {/* Alpha Lock (Lock Transparent Pixels) */}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      disabled={selectedPixelLayers.length === 0}
                      onClick={() => {
                        if (onToggleAlphaLock) {
                          onToggleAlphaLock(targetSelectedIds);
                        } else {
                          applyBatchUpdate(
                            selectedPixelLayers.map((l) => l.id),
                            { lockAlpha: !allSelectedAlphaLocked },
                            allSelectedAlphaLocked ? 'Unlock Alpha' : 'Lock Alpha'
                          );
                        }
                      }}
                      aria-label="Lock Transparent Pixels"
                      aria-pressed={allSelectedAlphaLocked}
                      className={cn(
                        'flex items-center justify-center rounded-sm border transition-colors disabled:pointer-events-none disabled:opacity-35',
                        isTouch ? 'h-7 w-7' : 'h-5 w-6',
                        allSelectedAlphaLocked
                          ? 'border-amber-400/50 bg-amber-400/18 text-amber-300'
                          : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground'
                      )}
                    />
                  }
                >
                  <AlphaLockIcon size={isTouch ? 13 : 11} />
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  Lock Transparent Pixels (/)
                </TooltipContent>
              </Tooltip>

              {/* Lock Position / Movement */}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      onClick={() => {
                        applyBatchUpdate(
                          targetSelectedIds,
                          { lockMovement: !allSelectedMoveLocked },
                          allSelectedMoveLocked ? 'Unlock Movement' : 'Lock Movement'
                        );
                      }}
                      aria-label="Lock Movement"
                      aria-pressed={allSelectedMoveLocked}
                      className={cn(
                        'flex items-center justify-center rounded-sm border transition-colors',
                        isTouch ? 'h-7 w-7' : 'h-5 w-6',
                        allSelectedMoveLocked
                          ? 'border-primary/50 bg-primary/18 text-primary'
                          : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground'
                      )}
                    />
                  }
                >
                  <Move size={isTouch ? 13 : 11} />
                </TooltipTrigger>
                <TooltipContent side="bottom">Lock Movement / Position</TooltipContent>
              </Tooltip>

              {/* Lock All */}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      onClick={() => {
                        applyBatchUpdate(
                          targetSelectedIds,
                          { locked: !allSelectedLocked },
                          allSelectedLocked ? 'Unlock Layer' : 'Lock Layer'
                        );
                      }}
                      aria-label="Lock Layer"
                      aria-pressed={allSelectedLocked}
                      className={cn(
                        'flex items-center justify-center rounded-sm border transition-colors',
                        isTouch ? 'h-7 w-7' : 'h-5 w-6',
                        allSelectedLocked
                          ? 'border-amber-400/50 bg-amber-400/18 text-amber-300'
                          : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground'
                      )}
                    />
                  }
                >
                  {allSelectedLocked ? (
                    <Lock size={isTouch ? 13 : 11} />
                  ) : (
                    <Unlock size={isTouch ? 13 : 11} />
                  )}
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {allSelectedLocked ? 'Unlock Layer' : 'Lock Layer'}
                </TooltipContent>
              </Tooltip>
            </div>

            <div className="flex items-center gap-1">
              {/* One-click Solo / Show All reset */}
              {hasHiddenLayers && onShowAllLayers && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        onClick={onShowAllLayers}
                        aria-label="Show all layers"
                        className={cn(
                          'flex items-center gap-1 rounded-sm border px-1.5 font-medium transition-colors',
                          isTouch ? 'h-7 text-[11px]' : 'h-5 text-[10px]',
                          isLikelySolo
                            ? 'border-primary/45 bg-primary/15 text-primary hover:bg-primary/25'
                            : 'border-border bg-secondary/50 text-muted-foreground hover:bg-accent hover:text-foreground'
                        )}
                      />
                    }
                  >
                    <Eye size={10} />
                    <span>{isLikelySolo ? 'Solo' : 'All'}</span>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {isLikelySolo
                      ? 'Solo active — click to show all layers'
                      : 'Show all hidden layers'}
                  </TooltipContent>
                </Tooltip>
              )}

              {/* Merge & Stack Operations Menu */}
              {hasMergeOps && (
                <Menu>
                  <MenuTrigger
                    render={
                      <button
                        type="button"
                        aria-label="Merge and stack operations"
                        title="Merge & Stack Operations"
                        className={cn(
                          'flex items-center gap-0.5 rounded-sm border border-border bg-secondary/50 px-1.5 text-muted-foreground transition-colors hover:border-border-strong hover:bg-accent hover:text-foreground',
                          isTouch ? 'h-7 text-[11px]' : 'h-5 text-[10px]'
                        )}
                      />
                    }
                  >
                    <Layers size={10} />
                    <span>Merge</span>
                    <ChevronDown size={9} />
                  </MenuTrigger>
                  <MenuContent align="end" side="bottom" className="min-w-[13.5rem]">
                    {onMergeDown && (
                      <MenuItem
                        disabled={activeLayer.type === 'group'}
                        onSelect={() => onMergeDown()}
                      >
                        Merge Down
                        <MenuShortcut>Ctrl+M</MenuShortcut>
                      </MenuItem>
                    )}
                    {onMergeSelected && (
                      <MenuItem
                        disabled={selectedLayerIds.length < 2}
                        onSelect={onMergeSelected}
                      >
                        Merge Selected ({selectedLayerIds.length})
                        <MenuShortcut>Ctrl+Shift+M</MenuShortcut>
                      </MenuItem>
                    )}
                    {onMergeVisible && (
                      <MenuItem onSelect={onMergeVisible}>
                        Merge Visible
                        <MenuShortcut>Ctrl+Shift+E</MenuShortcut>
                      </MenuItem>
                    )}
                    {onStampVisible && (
                      <MenuItem onSelect={onStampVisible}>
                        Stamp Visible to New Layer
                        <MenuShortcut>Ctrl+Alt+Shift+E</MenuShortcut>
                      </MenuItem>
                    )}
                    {onFlattenImage && (
                      <MenuItem onSelect={onFlattenImage}>Flatten Image</MenuItem>
                    )}
                    {onClearLayer && (
                      <>
                        <MenuSeparator />
                        <MenuItem
                          disabled={
                            activeLayer.type === 'group' ||
                            isLayerEffectivelyLocked(activeLayer, layers, parentMap)
                          }
                          onSelect={() => onClearLayer()}
                        >
                          <Eraser size={12} /> Clear Active Layer
                        </MenuItem>
                      </>
                    )}
                    {onMoveLayerInStack && (
                      <>
                        <MenuSeparator />
                        <MenuItem onSelect={() => onMoveLayerInStack('top')}>
                          <ArrowUp size={12} /> Bring to Top
                          <MenuShortcut>Ctrl+Shift+]</MenuShortcut>
                        </MenuItem>
                        <MenuItem onSelect={() => onMoveLayerInStack('up')}>
                          <ArrowUp size={12} /> Move Up
                          <MenuShortcut>Ctrl+]</MenuShortcut>
                        </MenuItem>
                        <MenuItem onSelect={() => onMoveLayerInStack('down')}>
                          <ArrowDown size={12} /> Move Down
                          <MenuShortcut>Ctrl+[</MenuShortcut>
                        </MenuItem>
                        <MenuItem onSelect={() => onMoveLayerInStack('bottom')}>
                          <ArrowDown size={12} /> Send to Bottom
                          <MenuShortcut>Ctrl+Shift+[</MenuShortcut>
                        </MenuItem>
                      </>
                    )}
                  </MenuContent>
                </Menu>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Search Filter Bar */}
      {showSearch && (
        <div className="border-b border-border bg-background/40 px-2 py-1.5">
          <InputGroup className={cn(isTouch ? 'h-9' : 'h-7')}>
            <Search size={12} className="shrink-0 text-muted-foreground" />
            <Input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearchQuery('');
                  setShowSearch(false);
                }
              }}
              placeholder="Filter name, blend, locked, alpha..."
              autoFocus
              className="h-full border-0 bg-transparent px-0 text-[11px] focus-visible:ring-0"
            />
            {searchQuery && <InputClear onClick={() => setSearchQuery('')} />}
          </InputGroup>
        </div>
      )}

      {/* Single Shared Popover for Layer Properties */}
      <Popover
        open={!!(layerPropertiesState?.isOpen && propsLayer && propsAnchorEl && !isTouch)}
        onOpenChange={(open) => {
          if (!open && onCloseLayerProperties) onCloseLayerProperties();
        }}
      >
        <PopoverContent
          anchor={propsAnchorEl}
          align="center"
          side="left"
          sideOffset={10}
          collisionPadding={16}
          initialFocus="none"
          className="w-auto p-3.5"
        >
          <PopoverArrow />
          {propsLayer && (
            <LayerPropertiesDialog
              isOpen={true}
              onClose={() => onCloseLayerProperties?.()}
              layer={propsLayer}
              onUpdateLayer={onUpdateLayer}
              onPreviewLayer={onPreviewLayer}
              onRevertPreview={onRevertLayerPreview}
              isEmbedded
            />
          )}
        </PopoverContent>
      </Popover>

      {/* Layer Tree List */}
      <ContextMenu>
        <ContextMenuTrigger
          render={
            <div
              role="tree"
              aria-label="Layer stack"
              onDragOver={handleContainerDragOver}
              onDrop={handleContainerDrop}
              onKeyDown={handleTreeKeyDown}
              tabIndex={0}
              className="flex-1 space-y-0.5 overflow-y-auto p-1.5 outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring/40"
            >
              <>
                {visibleRows.length === 0 && isFiltering ? (
                  <div className="flex flex-col items-center justify-center gap-1 py-6 text-center text-[11px] text-muted-foreground">
                    <span>No layers match &ldquo;{searchQuery}&rdquo;</span>
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="text-primary hover:underline"
                    >
                      Clear filter
                    </button>
                  </div>
                ) : (
                  visibleRows.map((layer) => {
                    const override = swipeOverrides?.[layer.id];
                    const displayVisible =
                      override?.visible !== undefined ? override.visible : layer.visible;
                    const displayLocked =
                      override?.locked !== undefined ? override.locked : layer.locked;

                    const isDragging = dragState ? dragState.ids.includes(layer.id) : false;
                    const isDragPrimary = dragState?.primaryId === layer.id;
                    const dropPosition =
                      dragState?.overId === layer.id ? dragState.position : null;
                    const isActive = activeLayerId === layer.id;
                    const isSelected = selectedLayerSet.has(layer.id);
                    const effectiveVis =
                      override?.visible !== undefined
                        ? override.visible
                        : isLayerVisible(layer, layers, parentMap);
                    const effectiveLocked =
                      override?.locked !== undefined
                        ? override.locked
                        : isLayerEffectivelyLocked(layer, layers, parentMap);
                    const isGroup = layer.type === 'group';
                    const isEditing = editingId === layer.id;
                    const isSearchContextOnly = Boolean(
                      searchDirectMatchIds && !searchDirectMatchIds.has(layer.id)
                    );

                    return (
                      <LayerRow
                        key={layer.id}
                        layer={layer}
                        pixels={isGroup ? undefined : activeFrame?.layerData[layer.id]}
                        groupLayers={isGroup ? layers : undefined}
                        groupActiveFrame={isGroup ? activeFrame : undefined}
                        palette={palette}
                        width={width}
                        height={height}
                        isActive={isActive}
                        isSelected={isSelected}
                        selectedCount={selectedLayerIds.length}
                        isDragging={isDragging}
                        dragCount={dragState?.ids.length ?? 0}
                        isDragPrimary={isDragPrimary}
                        canDrag={!isFiltering}
                        dropPosition={dropPosition}
                        effectiveVis={effectiveVis}
                        effectiveLocked={effectiveLocked}
                        displayVisible={displayVisible}
                        displayLocked={displayLocked}
                        isSearchContextOnly={isSearchContextOnly}
                        hasHiddenLayers={hasHiddenLayers}
                        isEditing={isEditing}
                        isAnyEditing={isAnyEditing}
                        editName={isEditing ? editName : ''}
                        editInputRef={editInputRef}
                        onRegisterRowRef={registerRowRef}
                        onEditNameChange={setEditName}
                        onSaveEditing={saveEditing}
                        onCancelEditing={cancelEditing}
                        onDragStart={handleDragStart}
                        onDragOver={handleDragOver}
                        onDrop={handleDrop}
                        onDragEnd={handleDragEnd}
                        onLayerClick={handleLayerClick}
                        onLayerContextMenu={handleLayerContextMenu}
                        onRowPointerEnter={handleRowPointerEnter}
                        onStartSwipe={handleStartSwipe}
                        onSoloLayer={onSoloLayer}
                        onShowAllLayers={onShowAllLayers}
                        onToggleAlphaLock={onToggleAlphaLock}
                        onStartEditing={startEditing}
                        onUpdateLayer={onUpdateLayer}
                        onAddLayerToGroup={onAddLayerToGroup}
                        onGroupSelectedLayers={onGroupSelectedLayers}
                        onUngroupSelectedLayers={onUngroupSelectedLayers}
                        onMergeDown={onMergeDown}
                        onMergeSelected={onMergeSelected}
                        onMergeVisible={onMergeVisible}
                        onStampVisible={onStampVisible}
                        onFlattenImage={onFlattenImage}
                        onClearLayer={onClearLayer}
                        onMoveLayerInStack={onMoveLayerInStack}
                        onOpenLayerProperties={onOpenLayerProperties}
                        onSelectLayerPixels={onSelectLayerPixels}
                        onDuplicateLayer={onDuplicateLayer}
                        onDuplicateSelectedLayers={onDuplicateSelectedLayers}
                        onDeleteLayer={onDeleteLayer}
                        onDeleteSelectedLayers={onDeleteSelectedLayers}
                        isTouch={isTouch}
                      />
                    );
                  })
                )}

                {dragState?.overId === 'root-bottom' && (
                  <div className="relative my-1.5 flex h-0.5 w-full items-center rounded-full bg-primary">
                    <div className="-ml-1 h-1.5 w-1.5 rounded-full bg-primary" />
                  </div>
                )}
              </>
            </div>
          }
        />
        <ContextMenuContent>
          <ContextMenuItem onSelect={onAddLayer}>
            <Plus size={12} className="text-primary" /> New Layer
          </ContextMenuItem>
          {onAddGroupLayer && (
            <ContextMenuItem onSelect={onAddGroupLayer}>
              <FolderPlus size={12} /> New Group
            </ContextMenuItem>
          )}
          {onGroupSelectedLayers && (
            <ContextMenuItem onSelect={onGroupSelectedLayers}>
              <FolderPlus size={12} /> Group Selected
              <ContextMenuShortcut>Ctrl+G</ContextMenuShortcut>
            </ContextMenuItem>
          )}
          {onToggleCollapseAllGroups && layers.some((l) => l.type === 'group') && (
            <ContextMenuItem onSelect={() => onToggleCollapseAllGroups()}>
              <ChevronsUpDown size={12} /> Collapse / Expand All Groups
            </ContextMenuItem>
          )}
          {(onMergeVisible || onStampVisible || onFlattenImage) && <ContextMenuSeparator />}
          {onMergeVisible && (
            <ContextMenuItem onSelect={onMergeVisible}>
              Merge Visible
              <ContextMenuShortcut>Ctrl+Shift+E</ContextMenuShortcut>
            </ContextMenuItem>
          )}
          {onStampVisible && (
            <ContextMenuItem onSelect={onStampVisible}>
              Stamp Visible to New Layer
              <ContextMenuShortcut>Ctrl+Alt+Shift+E</ContextMenuShortcut>
            </ContextMenuItem>
          )}
          {onFlattenImage && (
            <ContextMenuItem onSelect={onFlattenImage}>Flatten Image</ContextMenuItem>
          )}
          {hasHiddenLayers && onShowAllLayers && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onSelect={onShowAllLayers}>
                <Eye size={12} /> Show All Layers
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>

      {isFileDragOver && (
        <div className="pointer-events-none absolute inset-1.5 z-50 flex flex-col items-center justify-center gap-1.5 rounded-md border-2 border-dashed border-primary bg-primary/15 px-3 text-center backdrop-blur-[1px]">
          <Layers size={18} className="text-primary" />
          <span className="text-xs font-semibold text-foreground">
            Drop to add as layers
          </span>
        </div>
      )}
    </div>
  );
};
