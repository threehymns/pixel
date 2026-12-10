import React, { useRef } from 'react';
import { Frame, Layer, SelectionMode } from '../../types';
import { ENTITY_COLOR_TAGS, resolveEntityColorHex } from '../../constants';
import { cn } from '../../lib/utils';
import { resolveSelectionBooleanMode } from '../../utils/transform';
import {
  ArrowDown,
  ArrowUp,
  BoxSelect,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit2,
  Eraser,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  Layers as LayersIcon,
  Lock,
  Move,
  Plus,
  Settings,
  Tag,
  Trash2,
  Unlock,
} from '../Icons';
import { IconButton } from '../ui/button';
import { Input } from '../ui/input';
import { Toggle } from '../ui/toggle';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '../ui/context-menu';
import { AlphaLockIcon } from './AlphaLockIcon';
import { LayerTreeItem } from './layer-tree-react';
import { GroupCompositeThumbnail, PixelLayerThumbnail } from './LayerThumbnails';
import {
  getBlendModeShortLabel,
  ThumbnailBounds,
  ThumbnailSize,
  TreeItemHierarchyMeta,
} from './layerUtils';

export type DropPosition = 'before' | 'after' | 'inside' | 'outside';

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
  selectedLayerIds: string[];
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
  canDelete: boolean;
  onRowRef: (id: string, el: HTMLDivElement | null) => void;
  onRowClick: (e: React.MouseEvent, layer: Layer) => void;
  onToggleGroupCollapse: (groupId: string, recursive: boolean) => void;
  onStartRename: (layer: Layer) => void;
  onEditNameChange: (val: string) => void;
  onCommitRename: (stepDelta?: -1 | 0 | 1) => void;
  onCancelRename: () => void;
  onStartSwipe: (e: React.PointerEvent, layer: Layer, field: 'visible' | 'locked') => void;
  onKeyboardToggleField: (layer: Layer, field: 'visible' | 'locked', altKey?: boolean) => void;
  onSoloLayer: (id: string) => void;
  onSelectLayerPixels?: (layerId: string, mode: SelectionMode) => void;
  onOpenProperties?: (layer: Layer) => void;
  onBatchUpdate: (ids: string[], updates: Partial<Layer>, action?: string) => void;
  onAddLayer: () => void;
  onAddLayerToGroup: (groupId: string) => void;
  onGroupSelected: () => void;
  onUngroupSelected: () => void;
  onDuplicateLayer: (id: string) => void;
  onDuplicateSelected: () => void;
  onDeleteLayer: (id: string) => void;
  onDeleteSelected: () => void;
  onToggleAlphaLock: (ids?: string[]) => void;
  onMergeDown: (id?: string) => void;
  onMergeSelected: () => void;
  onMergeVisible: () => void;
  onStampVisible: () => void;
  onFlattenImage: () => void;
  onClearLayer: (id?: string) => void;
  onMoveLayerInStack: (dir: 'up' | 'down' | 'top' | 'bottom') => void;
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
  selectedLayerIds,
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
  canDelete,
  onRowRef,
  onRowClick,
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
  onBatchUpdate,
  onAddLayer,
  onAddLayerToGroup,
  onGroupSelected,
  onUngroupSelected,
  onDuplicateLayer,
  onDuplicateSelected,
  onDeleteLayer,
  onDeleteSelected,
  onToggleAlphaLock,
  onMergeDown,
  onMergeSelected,
  onMergeVisible,
  onStampVisible,
  onFlattenImage,
  onClearLayer,
  onMoveLayerInStack,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}) => {
  const pointerHandledRef = useRef(false);
  const isGroup = layer.type === 'group';
  const isCollapsed = Boolean(layer.collapsed);
  const colorHex = resolveEntityColorHex(layer.colorTag);
  const depth = Math.max(0, meta.level - 1);

  const batchTargetIds =
    isSelected && selectedLayerIds.length > 1 ? selectedLayerIds : [layer.id];
  const batchCount = batchTargetIds.length;
  const batchSuffix = batchCount > 1 ? ` (${batchCount})` : '';

  const targetLayers = layers.filter((l) => batchTargetIds.includes(l.id));
  const allTargetsLocked = targetLayers.length > 0 && targetLayers.every((l) => l.locked);
  const allTargetsMoveLocked = targetLayers.length > 0 && targetLayers.every((l) => l.lockMovement);
  const allTargetsVisible = targetLayers.length > 0 && targetLayers.every((l) => l.visible);
  const hasPixelTarget = targetLayers.some((l) => l.type !== 'group');
  const allPixelTargetsAlphaLocked =
    hasPixelTarget &&
    targetLayers.filter((l) => l.type !== 'group').every((l) => l.lockAlpha);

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

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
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
          />
        }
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
            className={cn(
              'pointer-events-none absolute -top-[1px] left-1 right-1 z-20 h-[2px] rounded-full',
              isCopyDrop ? 'bg-emerald-500' : 'bg-primary'
            )}
          />
        )}
        {(dropPosition === 'after' || dropPosition === 'outside') && (
          <div
            aria-hidden="true"
            style={{
              left: dropPosition === 'outside' ? '6px' : `${8 + depth * 14}px`,
            }}
            className={cn(
              'pointer-events-none absolute -bottom-[1px] right-1 z-20 h-[2px] rounded-full',
              isCopyDrop ? 'bg-emerald-500' : 'bg-primary'
            )}
          />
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
          <IconButton
            variant="ghost"
            size="xs"
            aria-label={isCollapsed ? `Expand group ${layer.name}` : `Collapse group ${layer.name}`}
            title="Click to fold · Alt+Click to fold/unfold all nested groups"
            onClick={(e) => {
              e.stopPropagation();
              onToggleGroupCollapse(layer.id, e.altKey);
            }}
            className={cn('h-5 w-4 shrink-0 text-muted-foreground hover:text-foreground', isTouch && 'h-7 w-6')}
          >
            {isCollapsed ? (
              <ChevronRight className="w-3 h-3" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3 h-3" aria-hidden="true" />
            )}
          </IconButton>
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
              onBlur={() => onCommitRename(0)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onCommitRename(0);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onCancelRename();
                } else if (e.key === 'Tab') {
                  e.preventDefault();
                  onCommitRename(e.shiftKey ? -1 : 1);
                }
              }}
              className="h-5 px-1.5 text-[11px] font-medium bg-background border-primary"
            />
          ) : (
            <>
              <div className="flex items-center gap-1 min-w-0">
                <span
                  className={cn(
                    'truncate text-[11px] leading-tight',
                    isActive ? 'font-semibold text-foreground' : 'font-medium text-foreground/90',
                    isGroup && 'tracking-tight'
                  )}
                  title={`${layer.name} (Double-click or F2 to rename)`}
                >
                  {layer.name}
                </span>
                {isGroup && isCollapsed && groupChildCount > 0 && (
                  <span className="shrink-0 rounded bg-secondary px-1 text-[9px] font-mono tabular-nums text-muted-foreground">
                    {groupChildCount}
                  </span>
                )}
                {isSoloTarget && (
                  <span className="shrink-0 rounded bg-amber-500/20 border border-amber-500/40 px-1 text-[9px] font-semibold uppercase tracking-wide text-amber-400">
                    Solo
                  </span>
                )}
              </div>

              {(layer.blendMode !== 'normal' ||
                layer.opacity < 100 ||
                layer.lockAlpha ||
                layer.lockMovement ||
                layer.isReference) && (
                <div className="flex items-center gap-1 text-[9px] leading-tight text-muted-foreground mt-0.5">
                  {layer.blendMode !== 'normal' && (
                    <span className="truncate font-medium text-primary/90">
                      {getBlendModeShortLabel(layer.blendMode)}
                    </span>
                  )}
                  {layer.opacity < 100 && (
                    <span className="font-mono tabular-nums">{layer.opacity}%</span>
                  )}
                  {layer.lockAlpha && (
                    <span title="Transparent pixels locked" className="text-sky-400 inline-flex items-center">
                      <AlphaLockIcon size={10} />
                    </span>
                  )}
                  {layer.lockMovement && (
                    <span title="Movement locked" className="text-amber-400 inline-flex items-center">
                      <Move className="w-2.5 h-2.5" aria-hidden="true" />
                    </span>
                  )}
                  {layer.isReference && (
                    <span className="rounded bg-secondary px-1 text-[8px] uppercase text-muted-foreground">
                      Ref
                    </span>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Inline Row Controls (Properties, Lock, Visibility) */}
        <div className="flex items-center gap-0.5 shrink-0">
          {onOpenProperties && (
            <IconButton
              variant="ghost"
              size="xs"
              aria-label={`Layer properties for ${layer.name}`}
              title="Layer properties (Alt+Enter)"
              onClick={(e) => {
                e.stopPropagation();
                onOpenProperties(layer);
              }}
              className={cn(
                'h-6 w-6 text-muted-foreground hover:text-foreground transition-opacity',
                isActive
                  ? 'opacity-75 hover:opacity-100'
                  : 'opacity-0 group-hover/row:opacity-80 focus-visible:opacity-100',
                isTouch && 'opacity-80 h-8 w-8'
              )}
            >
              <Settings className="w-3 h-3" aria-hidden="true" />
            </IconButton>
          )}

          <Toggle
            pressed={displayLocked}
            variant="tint"
            size="xs"
            aria-label={displayLocked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
            title={
              effectivelyLocked && !displayLocked
                ? 'Locked by parent group · Click or drag to toggle lock'
                : 'Lock / unlock layer (drag vertically to toggle multiple)'
            }
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              pointerHandledRef.current = true;
              onStartSwipe(e, layer, 'locked');
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (pointerHandledRef.current) {
                pointerHandledRef.current = false;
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
          >
            {displayLocked || effectivelyLocked ? (
              <Lock className="w-3 h-3" aria-hidden="true" />
            ) : (
              <Unlock className="w-3 h-3" aria-hidden="true" />
            )}
          </Toggle>

          <Toggle
            pressed={displayVisible}
            variant="tint"
            size="xs"
            aria-label={displayVisible ? `Hide ${layer.name}` : `Show ${layer.name}`}
            title="Toggle visibility · Alt+Click to Solo · Drag vertically to swipe-toggle"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              pointerHandledRef.current = true;
              if (e.altKey) {
                e.stopPropagation();
                onSoloLayer(layer.id);
                return;
              }
              onStartSwipe(e, layer, 'visible');
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (pointerHandledRef.current) {
                pointerHandledRef.current = false;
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
          >
            {displayVisible ? (
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </Toggle>
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent className="w-56">
        <ContextMenuItem onSelect={() => onStartRename(layer)}>
          <Edit2 className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
          Rename Layer
          <ContextMenuShortcut>F2</ContextMenuShortcut>
        </ContextMenuItem>

        {onOpenProperties && (
          <ContextMenuItem onSelect={() => onOpenProperties(layer)}>
            <Settings className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
            Layer Properties…
            <ContextMenuShortcut>Alt+Enter</ContextMenuShortcut>
          </ContextMenuItem>
        )}

        <ContextMenuSeparator />

        <ContextMenuItem
          onSelect={() => {
            if (batchCount > 1) onDuplicateSelected();
            else onDuplicateLayer(layer.id);
          }}
        >
          <Copy className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
          Duplicate{batchSuffix}
          <ContextMenuShortcut>Ctrl+J</ContextMenuShortcut>
        </ContextMenuItem>

        {isGroup ? (
          <ContextMenuItem onSelect={() => onAddLayerToGroup(layer.id)}>
            <Plus className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
            New Layer Inside Group
          </ContextMenuItem>
        ) : (
          <ContextMenuItem onSelect={onAddLayer}>
            <Plus className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
            New Layer Above
            <ContextMenuShortcut>Shift+N</ContextMenuShortcut>
          </ContextMenuItem>
        )}

        <ContextMenuItem onSelect={onGroupSelected}>
          <FolderPlus className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
          Group Selected{batchSuffix}
          <ContextMenuShortcut>Ctrl+G</ContextMenuShortcut>
        </ContextMenuItem>

        {isGroup && (
          <ContextMenuItem onSelect={onUngroupSelected}>
            <FolderOutput className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
            Ungroup
            <ContextMenuShortcut>Ctrl+Shift+G</ContextMenuShortcut>
          </ContextMenuItem>
        )}

        <ContextMenuSeparator />

        <ContextMenuItem onSelect={() => onSoloLayer(layer.id)}>
          <Eye className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
          {isSoloTarget ? 'Restore Visibility (Unsolo)' : 'Solo Layer'}
          <ContextMenuShortcut>Alt+Click</ContextMenuShortcut>
        </ContextMenuItem>

        <ContextMenuItem
          onSelect={() =>
            onBatchUpdate(
              batchTargetIds,
              { visible: !allTargetsVisible },
              allTargetsVisible ? `Hide${batchSuffix || ' Layer'}` : `Show${batchSuffix || ' Layer'}`
            )
          }
        >
          {allTargetsVisible ? (
            <EyeOff className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
          ) : (
            <Eye className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
          )}
          {allTargetsVisible ? `Hide${batchSuffix}` : `Show${batchSuffix}`}
        </ContextMenuItem>

        {onSelectLayerPixels && (
          <ContextMenuItem onSelect={() => onSelectLayerPixels(layer.id, 'replace')}>
            <BoxSelect className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
            {isGroup ? 'Select Group Pixels' : 'Select Layer Pixels'}
            <ContextMenuShortcut>Ctrl+Click</ContextMenuShortcut>
          </ContextMenuItem>
        )}

        <ContextMenuSeparator />

        {hasPixelTarget && (
          <ContextMenuItem onSelect={() => onToggleAlphaLock(batchTargetIds)}>
            <span className="mr-2 inline-flex items-center text-muted-foreground">
              <AlphaLockIcon size={14} />
            </span>
            {allPixelTargetsAlphaLocked ? `Unlock Alpha${batchSuffix}` : `Lock Transparent Pixels${batchSuffix}`}
            <ContextMenuShortcut>/</ContextMenuShortcut>
          </ContextMenuItem>
        )}

        <ContextMenuItem
          onSelect={() =>
            onBatchUpdate(
              batchTargetIds,
              { lockMovement: !allTargetsMoveLocked },
              !allTargetsMoveLocked ? `Lock Movement${batchSuffix}` : `Unlock Movement${batchSuffix}`
            )
          }
        >
          <Move className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
          {allTargetsMoveLocked ? `Unlock Movement${batchSuffix}` : `Lock Movement${batchSuffix}`}
        </ContextMenuItem>

        <ContextMenuItem
          onSelect={() =>
            onBatchUpdate(
              batchTargetIds,
              { locked: !allTargetsLocked },
              !allTargetsLocked ? `Lock Layer${batchSuffix}` : `Unlock Layer${batchSuffix}`
            )
          }
        >
          {allTargetsLocked ? (
            <Unlock className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
          ) : (
            <Lock className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
          )}
          {allTargetsLocked ? `Unlock${batchSuffix}` : `Lock${batchSuffix}`}
        </ContextMenuItem>

        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <Tag className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
            Color Tag{batchSuffix}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-40">
            <ContextMenuItem
              onSelect={() =>
                onBatchUpdate(batchTargetIds, { colorTag: undefined }, `Clear Color Tag${batchSuffix}`)
              }
            >
              <span className="w-3 h-3 rounded-full border border-border mr-2 inline-block" />
              None
              {!layer.colorTag && <Check className="w-3 h-3 ml-auto text-primary" aria-hidden="true" />}
            </ContextMenuItem>
            <ContextMenuSeparator />
            {ENTITY_COLOR_TAGS.map((tag) => {
              const activeTag = layer.colorTag === tag.id || layer.colorTag === tag.hex;
              return (
                <ContextMenuItem
                  key={tag.id}
                  onSelect={() =>
                    onBatchUpdate(batchTargetIds, { colorTag: tag.id }, `Tag ${tag.label}${batchSuffix}`)
                  }
                >
                  <span
                    className="w-3 h-3 rounded-full mr-2 inline-block shrink-0"
                    style={{ backgroundColor: tag.hex }}
                  />
                  {tag.label}
                  {activeTag && <Check className="w-3 h-3 ml-auto text-primary" aria-hidden="true" />}
                </ContextMenuItem>
              );
            })}
          </ContextMenuSubContent>
        </ContextMenuSub>

        <ContextMenuSeparator />

        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <LayersIcon className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
            Merge & Stack
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-52">
            <ContextMenuItem onSelect={() => onMergeDown(layer.id)}>
              {isGroup ? 'Merge Group' : 'Merge Down'}
              <ContextMenuShortcut>Ctrl+M</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem
              disabled={selectedLayerIds.length < 2 && !isGroup}
              onSelect={onMergeSelected}
            >
              Merge Selected
              <ContextMenuShortcut>Ctrl+Shift+M</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem onSelect={onMergeVisible}>
              Merge Visible
              <ContextMenuShortcut>Ctrl+Shift+E</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem onSelect={onStampVisible}>
              Stamp Visible
              <ContextMenuShortcut>Ctrl+Alt+Shift+E</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem onSelect={onFlattenImage}>Flatten Image</ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={() => onMoveLayerInStack('top')}>
              <ArrowUp className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
              Bring to Top
              <ContextMenuShortcut>Ctrl+Shift+]</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => onMoveLayerInStack('bottom')}>
              <ArrowDown className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
              Send to Bottom
              <ContextMenuShortcut>Ctrl+Shift+[</ContextMenuShortcut>
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>

        {hasPixelTarget && (
          <ContextMenuItem onSelect={() => onClearLayer(batchCount === 1 ? layer.id : undefined)}>
            <Eraser className="w-3.5 h-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
            Clear Pixels{batchSuffix}
          </ContextMenuItem>
        )}

        <ContextMenuSeparator />

        <ContextMenuItem
          disabled={!canDelete}
          onSelect={() => {
            if (batchCount > 1) onDeleteSelected();
            else onDeleteLayer(layer.id);
          }}
          className="text-destructive focus:text-destructive"
        >
          <Trash2 className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
          Delete{batchSuffix}
          <ContextMenuShortcut>Del</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
};
