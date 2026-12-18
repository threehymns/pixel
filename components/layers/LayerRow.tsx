import React, { useRef } from 'react';
import { Frame, Layer, SelectionMode } from '../../types';
import { resolveEntityColorHex } from '../../constants';
import { cn } from '../../lib/utils';
import { resolveSelectionBooleanMode } from '../../utils/transform';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Layers as LayersIcon,
  Lock,
  Move,
  Settings,
  Unlock,
} from '../Icons';
import { IconButton } from '../ui/button';
import { Input } from '../ui/input';
import { Toggle } from '../ui/toggle';
import { TooltipTrigger } from '../ui/tooltip';
import type { TooltipController } from '@ui-sdk/react/tooltip';
import { AlphaLockIcon } from './AlphaLockIcon';
import { LayerTreeItem } from './layer-tree-react';
import { GroupCompositeThumbnail, PixelLayerThumbnail } from './LayerThumbnails';
import {
  getBlendModeShortLabel,
  LayerDropPosition,
  ThumbnailBounds,
  ThumbnailSize,
  TreeItemHierarchyMeta,
} from './layerUtils';

export type DropPosition = LayerDropPosition;

export interface LayerRowProps {
  layer: Layer;
  index: number;
  layers: Layer[];
  activeFrame: Frame | undefined;
  palette: string[];
  width: number;
  height: number;
  meta: TreeItemHierarchyMeta;
  isActive: boolean;
  isSelected: boolean;
  isSoloTarget: boolean;
  isAncestorContext: boolean;
  displayVisible: boolean;
  effectivelyVisible: boolean;
  displayLocked: boolean;
  effectivelyLocked: boolean;
  groupChildCount: number;
  thumbnailSize: ThumbnailSize;
  thumbnailBounds: ThumbnailBounds;
  isTouch: boolean;
  isEditing: boolean;
  editName: string;
  editInputRef: React.RefObject<HTMLInputElement | null>;
  isDragging: boolean;
  dropPosition: DropPosition | null;
  isCopyDrop: boolean;
  tooltipController: TooltipController<string>;
  onRowRef: (id: string, el: HTMLDivElement | null) => void;
  onRowClick: (e: React.MouseEvent, layer: Layer) => void;
  onOpenContextMenu: (e: React.MouseEvent, layer: Layer) => void;
  onToggleGroupCollapse: (groupId: string, recursive: boolean) => void;
  onStartRename: (layer: Layer) => void;
  onEditNameChange: (val: string) => void;
  onCommitRename: (stepDelta?: -1 | 0 | 1, restoreFocus?: boolean) => void;
  onCancelRename: () => void;
  onStartSwipe: (e: React.PointerEvent, layer: Layer, field: 'visible' | 'locked') => void;
  onKeyboardToggleField: (layer: Layer, field: 'visible' | 'locked', altKey?: boolean) => void;
  onSoloLayer: (id: string) => void;
  onSelectLayerPixels?: (layerId: string, mode: SelectionMode) => void;
  onOpenProperties?: (layer: Layer) => void;
  onDragStart: (e: React.DragEvent, layer: Layer) => void;
  onDragOver: (e: React.DragEvent, layer: Layer) => void;
  onDragLeave: (e: React.DragEvent, layer: Layer) => void;
  onDrop: (e: React.DragEvent, layer: Layer) => void;
  onDragEnd: () => void;
}

export const LayerRow: React.FC<LayerRowProps> = ({
  layer,
  index,
  layers,
  activeFrame,
  palette,
  width,
  height,
  meta,
  isActive,
  isSelected,
  isSoloTarget,
  isAncestorContext,
  displayVisible,
  effectivelyVisible,
  displayLocked,
  effectivelyLocked,
  groupChildCount,
  thumbnailSize,
  thumbnailBounds,
  isTouch,
  isEditing,
  editName,
  editInputRef,
  isDragging,
  dropPosition,
  isCopyDrop,
  tooltipController,
  onRowRef,
  onRowClick,
  onOpenContextMenu,
  onToggleGroupCollapse,
  onStartRename,
  onEditNameChange,
  onCommitRename,
  onCancelRename,
  onStartSwipe,
  onKeyboardToggleField,
  onSoloLayer,
  onSelectLayerPixels,
  onOpenProperties,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}) => {
  const lockPointerHandledRef = useRef(false);
  const eyePointerHandledRef = useRef(false);
  const isGroup = layer.type === 'group';
  const isCollapsed = Boolean(layer.collapsed);
  const colorHex = resolveEntityColorHex(layer.colorTag);
  const depth = Math.max(0, meta.level - 1);

  const rowHeightClass =
    thumbnailSize === 'large'
      ? isTouch
        ? 'min-h-[54px]'
        : 'min-h-[48px]'
      : isTouch
        ? 'min-h-[44px]'
        : thumbnailSize === 'none'
          ? 'min-h-[28px]'
          : 'min-h-[36px]';

  const handleThumbSelectPixels = (e: React.MouseEvent) => {
    if (!onSelectLayerPixels) return;
    const mode: SelectionMode = resolveSelectionBooleanMode('replace', e.shiftKey, e.altKey);
    onSelectLayerPixels(layer.id, mode);
  };

  const resetPointerFlagAsync = (ref: React.MutableRefObject<boolean>) => {
    window.setTimeout(() => {
      ref.current = false;
    }, 0);
  };

  return (
    <LayerTreeItem
      ref={(el) => onRowRef(layer.id, el)}
      value={layer.id}
      index={index}
      name={layer.name}
      level={meta.level}
      posInSet={meta.posInSet}
      setSize={meta.setSize}
      parentId={meta.parentId}
      isGroup={isGroup}
      expanded={isGroup ? !isCollapsed : undefined}
      active={isActive}
      selected={isSelected}
      visible={displayVisible}
      locked={effectivelyLocked}
      alphaLocked={Boolean(layer.lockAlpha)}
      opacity={layer.opacity}
      blendMode={layer.blendMode}
      editing={isEditing}
      draggable={!isEditing}
      onDragStart={(e) => onDragStart(e, layer)}
      onDragOver={(e) => onDragOver(e, layer)}
      onDragLeave={(e) => onDragLeave(e, layer)}
      onDrop={(e) => onDrop(e, layer)}
      onDragEnd={onDragEnd}
      onClick={(e) => onRowClick(e, layer)}
      onContextMenu={(e) => onOpenContextMenu(e, layer)}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onStartRename(layer);
      }}
      data-layer-id={layer.id}
      style={{ paddingLeft: `${8 + depth * 14}px` }}
      className={cn(
        'group/row relative flex items-center gap-1.5 pr-1.5 py-1 border-b border-border/35 transition-colors select-none outline-none cursor-default',
        rowHeightClass,
        'focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring',
        isActive
          ? 'bg-primary/18 text-foreground'
          : isSelected
            ? 'bg-primary/10 text-foreground'
            : 'text-foreground/90 hover:bg-accent/55',
        isAncestorContext && 'opacity-65',
        !effectivelyVisible && 'opacity-50',
        isDragging && 'opacity-35',
        dropPosition === 'inside' &&
          (isCopyDrop
            ? 'ring-2 ring-inset ring-emerald-500 bg-emerald-500/12'
            : 'ring-2 ring-inset ring-primary bg-primary/14')
      )}
    >
      {/* Color tag accent bar */}
      {colorHex && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
          style={{ backgroundColor: colorHex }}
        />
      )}

      {/* Active indicator stripe */}
      {isActive && (
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-y-0 w-[2px] bg-primary',
            colorHex ? 'left-[3px]' : 'left-0'
          )}
        />
      )}

      {/* Tree indent connector guides */}
      {depth > 0 &&
        Array.from({ length: depth }).map((_, i) => (
          <span
            key={i}
            aria-hidden="true"
            style={{ left: `${10 + i * 14}px` }}
            className="pointer-events-none absolute inset-y-0 w-px bg-border/60"
          />
        ))}

      {/* Drop insertion indicators */}
      {dropPosition === 'before' && (
        <div
          aria-hidden="true"
          style={{ left: `${8 + depth * 14}px` }}
          className={cn(
            'pointer-events-none absolute -top-[1px] right-1 z-20 h-[2px] rounded-full',
            isCopyDrop ? 'bg-emerald-500' : 'bg-primary'
          )}
        />
      )}
      {(dropPosition === 'after' || dropPosition === 'outside') && (
        <div
          aria-hidden="true"
          style={{
            left:
              dropPosition === 'outside'
                ? `${Math.max(6, 8 + Math.max(0, depth - 1) * 14)}px`
                : `${8 + depth * 14}px`,
          }}
          className={cn(
            'pointer-events-none absolute -bottom-[1px] right-1 z-20 h-[2px] rounded-full',
            isCopyDrop ? 'bg-emerald-500' : 'bg-primary'
          )}
        >
          {dropPosition === 'outside' && (
            <span
              className={cn(
                'absolute -left-1 -top-[3px] h-2 w-2 rounded-full border border-background',
                isCopyDrop ? 'bg-emerald-500' : 'bg-primary'
              )}
            />
          )}
        </div>
      )}
      {dropPosition && isCopyDrop && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2 top-0.5 z-30 rounded bg-emerald-600 px-1 py-0 text-[9px] font-semibold text-white shadow-xs"
        >
          + Copy
        </span>
      )}

      {/* Group fold chevron */}
      {isGroup ? (
        <TooltipTrigger
          controller={tooltipController}
          payload="Click to fold · Alt+Click to fold/unfold nested groups"
          render={
            <IconButton
              variant="ghost"
              size="xs"
              aria-label={isCollapsed ? `Expand group ${layer.name}` : `Collapse group ${layer.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onToggleGroupCollapse(layer.id, e.altKey);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              className={cn(
                'h-5 w-4 shrink-0 text-muted-foreground hover:text-foreground',
                isTouch && 'h-7 w-6'
              )}
            />
          }
        >
          {isCollapsed ? (
            <ChevronRight className="w-3 h-3" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3 h-3" aria-hidden="true" />
          )}
        </TooltipTrigger>
      ) : null}

      {/* Thumbnail or folder icon */}
      {thumbnailSize !== 'none' ? (
        isGroup ? (
          <div className="relative flex items-center shrink-0">
            <GroupCompositeThumbnail
              groupId={layer.id}
              layers={layers}
              activeFrame={activeFrame}
              palette={palette}
              width={width}
              height={height}
              size={thumbnailSize}
              bounds={thumbnailBounds}
              isActive={isActive}
              onSelectPixels={onSelectLayerPixels ? handleThumbSelectPixels : undefined}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-sm bg-background/90 border border-border text-amber-400"
            >
              {isCollapsed ? (
                <Folder className="w-2.5 h-2.5" />
              ) : (
                <FolderOpen className="w-2.5 h-2.5" />
              )}
            </span>
          </div>
        ) : (
          <PixelLayerThumbnail
            pixelGrid={activeFrame?.layerData[layer.id]}
            palette={palette}
            width={width}
            height={height}
            size={thumbnailSize}
            bounds={thumbnailBounds}
            isActive={isActive}
            onSelectPixels={onSelectLayerPixels ? handleThumbSelectPixels : undefined}
          />
        )
      ) : isGroup ? (
        <span className="text-amber-400 shrink-0" aria-hidden="true">
          {isCollapsed ? <Folder className="w-3.5 h-3.5" /> : <FolderOpen className="w-3.5 h-3.5" />}
        </span>
      ) : (
        <LayersIcon className="w-3.5 h-3.5 text-muted-foreground/70 shrink-0" aria-hidden="true" />
      )}

      {/* Layer Name & inline metadata */}
      <div className="min-w-0 flex-1 flex flex-col justify-center">
        {isEditing ? (
          <Input
            ref={editInputRef}
            value={editName}
            onValueChange={onEditNameChange}
            aria-label={`Rename ${layer.name}`}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onBlur={() => onCommitRename(0, false)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                onCommitRename(0, true);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onCancelRename();
              } else if (e.key === 'Tab') {
                e.preventDefault();
                onCommitRename(e.shiftKey ? -1 : 1, true);
              }
            }}
            className="h-5 px-1.5 text-[11px] font-medium bg-background border-primary"
          />
        ) : (
          <>
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={cn(
                  'truncate text-[11px] leading-tight',
                  isActive ? 'font-semibold text-foreground' : 'font-medium text-foreground/90',
                  isGroup && 'tracking-tight'
                )}
              >
                {layer.name}
              </span>
              {isGroup && isCollapsed && groupChildCount > 0 && (
                <span className="shrink-0 text-[9px] font-mono tabular-nums text-muted-foreground">
                  ({groupChildCount})
                </span>
              )}
              {isSoloTarget && (
                <span className="shrink-0 text-[9px] font-semibold uppercase tracking-wide text-amber-400">
                  Solo
                </span>
              )}
            </div>

            {(layer.blendMode !== 'normal' ||
              layer.opacity < 100 ||
              layer.lockAlpha ||
              layer.lockMovement ||
              layer.isReference) && (
              <div className="flex items-center gap-1.5 text-[9px] leading-tight text-muted-foreground mt-0.5">
                {layer.blendMode !== 'normal' && (
                  <span className="truncate font-medium text-primary/90">
                    {getBlendModeShortLabel(layer.blendMode)}
                  </span>
                )}
                {layer.opacity < 100 && (
                  <span className="font-mono tabular-nums">{layer.opacity}%</span>
                )}
                {layer.lockAlpha && (
                  <span className="text-sky-400 inline-flex items-center" aria-label="Alpha locked">
                    <AlphaLockIcon size={10} />
                  </span>
                )}
                {layer.lockMovement && (
                  <span className="text-amber-400 inline-flex items-center" aria-label="Movement locked">
                    <Move className="w-2.5 h-2.5" aria-hidden="true" />
                  </span>
                )}
                {layer.isReference && (
                  <span className="text-[9px] font-medium text-muted-foreground/80">Ref</span>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Inline Row Controls (Properties, Lock, Visibility) */}
      <div className="flex items-center gap-0.5 shrink-0">
        {onOpenProperties && (
          <TooltipTrigger
            controller={tooltipController}
            payload="Layer properties (Alt+Enter)"
            render={
              <IconButton
                variant="ghost"
                size="xs"
                aria-label={`Layer properties for ${layer.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenProperties(layer);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                className={cn(
                  'h-6 w-6 text-muted-foreground hover:text-foreground transition-opacity',
                  isActive
                    ? 'opacity-75 hover:opacity-100'
                    : 'opacity-0 group-hover/row:opacity-80 focus-visible:opacity-100',
                  isTouch && 'opacity-80 h-8 w-8'
                )}
              />
            }
          >
            <Settings className="w-3 h-3" aria-hidden="true" />
          </TooltipTrigger>
        )}

        <TooltipTrigger
          controller={tooltipController}
          payload={
            effectivelyLocked && !displayLocked
              ? 'Locked by parent group · Click or drag to toggle lock'
              : 'Lock / unlock layer (drag vertically to toggle multiple)'
          }
          render={
            <Toggle
              pressed={displayLocked}
              variant="tint"
              size="xs"
              aria-label={displayLocked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                lockPointerHandledRef.current = true;
                onStartSwipe(e, layer, 'locked');
              }}
              onPointerUp={() => resetPointerFlagAsync(lockPointerHandledRef)}
              onPointerCancel={() => {
                lockPointerHandledRef.current = false;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  lockPointerHandledRef.current = false;
                }
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                if (lockPointerHandledRef.current) {
                  lockPointerHandledRef.current = false;
                  return;
                }
                onKeyboardToggleField(layer, 'locked', e.altKey);
              }}
              className={cn(
                'h-6 w-6 p-0',
                isTouch && 'h-8 w-8',
                displayLocked
                  ? 'text-amber-400 bg-amber-500/15 ring-0'
                  : effectivelyLocked
                    ? 'text-amber-400/55 opacity-80'
                    : 'text-muted-foreground/60 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 data-[pressed]:opacity-100',
                isTouch && 'opacity-80'
              )}
            />
          }
        >
          {displayLocked || effectivelyLocked ? (
            <Lock className="w-3 h-3" aria-hidden="true" />
          ) : (
            <Unlock className="w-3 h-3" aria-hidden="true" />
          )}
        </TooltipTrigger>

        <TooltipTrigger
          controller={tooltipController}
          payload="Toggle visibility · Alt+Click to Solo · Drag vertically to swipe-toggle"
          render={
            <Toggle
              pressed={displayVisible}
              variant="tint"
              size="xs"
              aria-label={displayVisible ? `Hide ${layer.name}` : `Show ${layer.name}`}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                eyePointerHandledRef.current = true;
                if (e.altKey) {
                  e.stopPropagation();
                  onSoloLayer(layer.id);
                  return;
                }
                onStartSwipe(e, layer, 'visible');
              }}
              onPointerUp={() => resetPointerFlagAsync(eyePointerHandledRef)}
              onPointerCancel={() => {
                eyePointerHandledRef.current = false;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  eyePointerHandledRef.current = false;
                }
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                if (eyePointerHandledRef.current) {
                  eyePointerHandledRef.current = false;
                  return;
                }
                onKeyboardToggleField(layer, 'visible', e.altKey);
              }}
              className={cn(
                'h-6 w-6 p-0',
                isTouch && 'h-8 w-8',
                displayVisible
                  ? 'text-foreground/85 bg-transparent ring-0 hover:bg-accent'
                  : 'text-muted-foreground/45 bg-transparent ring-0 hover:bg-accent'
              )}
            />
          }
        >
          {displayVisible ? (
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </TooltipTrigger>
      </div>
    </LayerTreeItem>
  );
};
