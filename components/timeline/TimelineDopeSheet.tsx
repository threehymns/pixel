import React, { useRef, useState } from "react";
import { Frame, FrameTag, Layer } from "../../types";
import { getGroupChildren, isLayerEffectivelyLocked } from "../../utils";
import {
  TimelineColumn,
  TimelineInsertSlot,
  celKey,
  getFrameDurationMs,
  resolveDropGapAtX,
  resolveFrameIndexAtX,
} from "../../utils/timelineUtils";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowRightLeft,
  ChevronsLeftRight,
  ChevronsRightLeft,
  Clock,
  Copy,
  Edit2,
  Eraser,
  Plus,
  RefreshCcw,
  Scissors,
  Tag,
  Trash2,
} from "../Icons";
import { IconButton } from "../ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuIcon,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "../ui/context-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import {
  TimelineCelCoord,
  TimelineGrid,
  TimelineGridCell,
  TimelineGridRow,
} from "./timeline-grid-react";
import { cn } from "../../lib/utils";

export interface TrackTag extends FrameTag {
  trackIndex: number;
  displayFrom: number;
  displayTo: number;
}

export interface TimelineDopeSheetProps {
  frames: Frame[];
  layers: Layer[];
  visibleLayers: Layer[];
  activeFrameIndex: number;
  activeLayerId: string;
  selectedFrameIndices: number[];
  selectedFrameSet: Set<number>;
  selectedCelKeys: Set<string>;
  selectedCels: TimelineCelCoord[];
  hasCelClipboard: boolean;
  columns: TimelineColumn[];
  frameXMap: Record<number, { x: number; width: number }>;
  insertSlots: TimelineInsertSlot[];
  totalWidth: number;
  trackTags: TrackTag[];
  tagStripHeight: number;
  rulerHeight: number;
  rowHeight: number;
  frameWidth: number;
  collapsedTagIds: Set<string>;
  selectedTagIds: Set<string>;
  activeTagId: string | null;
  activeEditingTagId: string | null;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  onSelectFrame: (
    frameIndex: number,
    mods: { shiftKey?: boolean; ctrlOrMeta?: boolean }
  ) => void;
  onScrubFrame: (frameIndex: number) => void;
  onActivateCel: (layerId: string, frameIndex: number, shiftKey: boolean) => void;
  onClickCel: (
    layerId: string,
    frameIndex: number,
    mods: { shiftKey: boolean; ctrlOrMeta: boolean }
  ) => void;
  onExtendCelSelection: (from: TimelineCelCoord, to: TimelineCelCoord) => void;
  onAddFrame: () => void;
  onInsertFrame: (index: number) => void;
  onDuplicateFrameAt: (index: number) => void;
  onDeleteFrameAt: (index: number) => void;
  onReorderFrameBlock: (indicesToMove: number[], targetGapIndex: number) => void;
  onReorderFrameDelta: (frameIndex: number, delta: -1 | 1) => void;
  onReverseFrames?: () => void;
  onOpenDurationEditor: (frameIndex: number) => void;
  onClearCels: (cels: TimelineCelCoord[]) => void;
  onTransferCels: (
    sources: TimelineCelCoord[],
    deltaRow: number,
    deltaFrame: number,
    mode: "move" | "copy"
  ) => void;
  onDuplicateCelToNext: (layerId: string, frameIndex: number) => void;
  onCopyCels: (cels: TimelineCelCoord[], cut: boolean) => void;
  onPasteCels: (targetLayerId: string, targetFrameIndex: number) => void;
  onCreateTagFromSelection: (e?: React.MouseEvent<HTMLElement>) => void;
  onRegisterTagRef: (id: string, el: HTMLDivElement | null) => void;
  onTagMouseDown: (
    e: React.MouseEvent,
    tag: FrameTag,
    mode: "move" | "resize-left" | "resize-right"
  ) => void;
  onTagClick: (tag: FrameTag) => void;
  onOpenTagPopover: (tag: FrameTag, e?: React.MouseEvent) => void;
  onToggleCollapseTag: (tagId: string, e?: React.MouseEvent) => void;
  onLoopTag: (tag: FrameTag) => void;
  onDeleteTag?: (tagId: string) => void;
  onClearTagSelection: () => void;
}

function renderDirectionIcon(direction: FrameTag["direction"]) {
  switch (direction) {
    case "reverse":
      return <ArrowLeft size={10} className="shrink-0 opacity-85" />;
    case "ping-pong":
      return <ArrowLeftRight size={10} className="shrink-0 opacity-85" />;
    case "ping-pong-reverse":
      return <ArrowRightLeft size={10} className="shrink-0 opacity-85" />;
    default:
      return <ArrowRight size={10} className="shrink-0 opacity-85" />;
  }
}

export const TimelineDopeSheet: React.FC<TimelineDopeSheetProps> = ({
  frames,
  layers,
  visibleLayers,
  activeFrameIndex,
  activeLayerId,
  selectedFrameIndices,
  selectedFrameSet,
  selectedCelKeys,
  selectedCels,
  hasCelClipboard,
  columns,
  frameXMap,
  insertSlots,
  totalWidth,
  trackTags,
  tagStripHeight,
  rulerHeight,
  rowHeight,
  frameWidth,
  collapsedTagIds,
  selectedTagIds,
  activeTagId,
  activeEditingTagId,
  scrollRef,
  onScroll,
  onSelectFrame,
  onScrubFrame,
  onActivateCel,
  onClickCel,
  onExtendCelSelection,
  onAddFrame,
  onInsertFrame,
  onDuplicateFrameAt,
  onDeleteFrameAt,
  onReorderFrameBlock,
  onReorderFrameDelta,
  onReverseFrames,
  onOpenDurationEditor,
  onClearCels,
  onTransferCels,
  onDuplicateCelToNext,
  onCopyCels,
  onPasteCels,
  onCreateTagFromSelection,
  onRegisterTagRef,
  onTagMouseDown,
  onTagClick,
  onOpenTagPopover,
  onToggleCollapseTag,
  onLoopTag,
  onDeleteTag,
  onClearTagSelection,
}) => {
  const [draggingFrames, setDraggingFrames] = useState<number[] | null>(null);
  const [frameDropGap, setFrameDropGap] = useState<{
    insertIndex: number;
    x: number;
  } | null>(null);

  const [draggingCel, setDraggingCel] = useState<{
    anchorLayerId: string;
    anchorFrameIndex: number;
    sources: TimelineCelCoord[];
  } | null>(null);
  const [celDropTarget, setCelDropTarget] = useState<{
    layerId: string;
    frameIndex: number;
    copy: boolean;
  } | null>(null);

  const [isScrubbing, setIsScrubbing] = useState(false);
  const scrubTrackRef = useRef<HTMLDivElement | null>(null);
  const rulerRowRef = useRef<HTMLDivElement | null>(null);

  const visibleFrameCols = columns.filter(
    (c): c is Extract<TimelineColumn, { type: "frame" }> => c.type === "frame"
  );
  const visibleLayerIndexMap = new Map<string, number>(
    visibleLayers.map((l, idx) => [l.id, idx])
  );

  const playheadPos = frameXMap[activeFrameIndex];
  const playheadCenterX = playheadPos
    ? playheadPos.x + playheadPos.width / 2
    : 0;

  const scrubToClientX = (clientX: number) => {
    const trackEl = scrubTrackRef.current;
    if (!trackEl) return;
    const rect = trackEl.getBoundingClientRect();
    const localX = clientX - rect.left;
    const idx = resolveFrameIndexAtX(columns, localX, frames.length);
    onScrubFrame(idx);
  };

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsScrubbing(true);
    scrubToClientX(e.clientX);
  };

  const handleScrubPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    scrubToClientX(e.clientX);
  };

  const handleScrubPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsScrubbing(false);
  };

  const handleFrameHeaderDragStart = (
    e: React.DragEvent<HTMLDivElement>,
    frameIndex: number
  ) => {
    const indices = selectedFrameSet.has(frameIndex)
      ? [...selectedFrameIndices].sort((a, b) => a - b)
      : [frameIndex];
    setDraggingFrames(indices);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", `frames:${indices.join(",")}`);
  };

  const handleRulerDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!draggingFrames || !rulerRowRef.current) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const rect = rulerRowRef.current.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const gap = resolveDropGapAtX(insertSlots, localX);
    if (gap) setFrameDropGap(gap);
  };

  const handleRulerDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!draggingFrames) return;
    e.preventDefault();
    if (frameDropGap) {
      onReorderFrameBlock(draggingFrames, frameDropGap.insertIndex);
    }
    setDraggingFrames(null);
    setFrameDropGap(null);
  };

  const handleFrameDragEnd = () => {
    setDraggingFrames(null);
    setFrameDropGap(null);
  };

  const handleCelDragStart = (
    e: React.DragEvent<HTMLDivElement>,
    layerId: string,
    frameIndex: number
  ) => {
    const key = celKey(layerId, frameIndex);
    const sources =
      selectedCelKeys.has(key) && selectedCels.length > 0
        ? selectedCels
        : [{ layerId, frameIndex }];
    setDraggingCel({
      anchorLayerId: layerId,
      anchorFrameIndex: frameIndex,
      sources,
    });
    e.dataTransfer.effectAllowed = "copyMove";
    e.dataTransfer.setData("text/plain", `cel:${layerId}:${frameIndex}`);
  };

  const handleCelDragOver = (
    e: React.DragEvent<HTMLDivElement>,
    layerId: string,
    frameIndex: number,
    isGroup: boolean,
    locked: boolean
  ) => {
    if (!draggingCel || isGroup || locked) return;
    e.preventDefault();
    const copy = e.altKey;
    e.dataTransfer.dropEffect = copy ? "copy" : "move";
    setCelDropTarget({ layerId, frameIndex, copy });
  };

  const handleCelDrop = (
    e: React.DragEvent<HTMLDivElement>,
    targetLayerId: string,
    targetFrameIndex: number,
    isGroup: boolean,
    locked: boolean
  ) => {
    if (!draggingCel || isGroup || locked) return;
    e.preventDefault();
    const anchorRow = visibleLayerIndexMap.get(draggingCel.anchorLayerId);
    const targetRow = visibleLayerIndexMap.get(targetLayerId);
    if (anchorRow !== undefined && targetRow !== undefined) {
      const deltaRow = targetRow - anchorRow;
      const deltaFrame = targetFrameIndex - draggingCel.anchorFrameIndex;
      onTransferCels(
        draggingCel.sources,
        deltaRow,
        deltaFrame,
        e.altKey ? "copy" : "move"
      );
    }
    setDraggingCel(null);
    setCelDropTarget(null);
  };

  const handleCelDragEnd = () => {
    setDraggingCel(null);
    setCelDropTarget(null);
  };

  const canDeleteAnyFrame = frames.length > 1;
  const contentWidth = totalWidth + frameWidth;

  return (
    <div
      ref={scrollRef}
      onScroll={onScroll}
      className="relative h-full w-full overflow-auto bg-canvas"
    >
      <div
        className="relative flex flex-col"
        style={{ minWidth: `${contentWidth}px`, width: `${contentWidth}px` }}
      >
        <div
          className="sticky top-0 z-20 flex flex-col border-b border-border bg-card"
          style={{ height: `${tagStripHeight + rulerHeight}px` }}
        >
          {tagStripHeight > 0 && (
            <div
              onClick={onClearTagSelection}
              className="relative border-b border-border bg-background/70"
              style={{
                width: `${contentWidth}px`,
                height: `${tagStripHeight}px`,
              }}
            >
              {trackTags.map((tag) => {
                const startPos = frameXMap[tag.displayFrom] ?? {
                  x: tag.displayFrom * frameWidth,
                  width: frameWidth,
                };
                const endPos = frameXMap[tag.displayTo] ?? {
                  x: tag.displayTo * frameWidth,
                  width: frameWidth,
                };
                const isCollapsed = collapsedTagIds.has(tag.id);
                const isTagSelected = selectedTagIds.has(tag.id);
                const isActiveTag = activeTagId === tag.id;
                const isEditingTag = activeEditingTagId === tag.id;
                const leftX = startPos.x;
                const widthX = isCollapsed
                  ? startPos.width
                  : Math.max(frameWidth, endPos.x + endPos.width - leftX);
                const topY = tag.trackIndex * 24 + 3;

                return (
                  <ContextMenu key={tag.id}>
                    <ContextMenuTrigger
                      render={
                        <div
                          ref={(el) => onRegisterTagRef(tag.id, el)}
                          onMouseDown={(e) => onTagMouseDown(e, tag, "move")}
                          onClick={(e) => {
                            e.stopPropagation();
                            onTagClick(tag);
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            onOpenTagPopover(tag, e);
                          }}
                          data-selected={isTagSelected ? "" : undefined}
                          data-active={isActiveTag ? "" : undefined}
                          data-editing={isEditingTag ? "" : undefined}
                          className={cn(
                            "group absolute flex h-[20px] cursor-grab items-center rounded-sm border px-1 text-[10px] font-semibold text-white shadow-xs transition-shadow active:cursor-grabbing",
                            "data-[selected]:ring-2 data-[selected]:ring-white/90 data-[editing]:ring-2 data-[editing]:ring-primary data-[active]:brightness-110"
                          )}
                          style={{
                            left: `${leftX + 1}px`,
                            top: `${topY}px`,
                            width: `${Math.max(24, widthX - 2)}px`,
                            backgroundColor: tag.color,
                            borderColor: "rgba(255,255,255,0.22)",
                          }}
                        />
                      }
                    >
                      {!isCollapsed && (
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            onTagMouseDown(e, tag, "resize-left");
                          }}
                          className="absolute top-0 bottom-0 left-0 w-1.5 cursor-ew-resize"
                        />
                      )}
                      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
                        {renderDirectionIcon(tag.direction)}
                        <span className="truncate leading-none">{tag.name}</span>
                      </div>
                      <IconButton
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={
                          isCollapsed
                            ? `Expand tag ${tag.name}`
                            : `Collapse tag ${tag.name}`
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleCollapseTag(tag.id, e);
                        }}
                        className="h-4 w-4 shrink-0 text-white/90 hover:bg-black/20 hover:text-white"
                      >
                        {isCollapsed ? (
                          <ChevronsLeftRight size={10} />
                        ) : (
                          <ChevronsRightLeft size={10} />
                        )}
                      </IconButton>
                      {!isCollapsed && (
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            onTagMouseDown(e, tag, "resize-right");
                          }}
                          className="absolute top-0 right-0 bottom-0 w-1.5 cursor-ew-resize"
                        />
                      )}
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      <ContextMenuItem onSelect={() => onOpenTagPopover(tag)}>
                        <ContextMenuIcon>
                          <Edit2 size={12} />
                        </ContextMenuIcon>
                        Tag Properties...
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => onLoopTag(tag)}>
                        <ContextMenuIcon>
                          <RefreshCcw size={12} />
                        </ContextMenuIcon>
                        Play / Loop Tag
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => onToggleCollapseTag(tag.id)}>
                        <ContextMenuIcon>
                          {isCollapsed ? (
                            <ChevronsLeftRight size={12} />
                          ) : (
                            <ChevronsRightLeft size={12} />
                          )}
                        </ContextMenuIcon>
                        {isCollapsed ? "Expand Tag" : "Collapse Tag"}
                      </ContextMenuItem>
                      {onDeleteTag && (
                        <>
                          <ContextMenuSeparator />
                          <ContextMenuItem
                            destructive
                            onSelect={() => onDeleteTag(tag.id)}
                          >
                            <ContextMenuIcon>
                              <Trash2 size={12} />
                            </ContextMenuIcon>
                            Delete Tag
                          </ContextMenuItem>
                        </>
                      )}
                    </ContextMenuContent>
                  </ContextMenu>
                );
              })}
            </div>
          )}

          <div
            ref={scrubTrackRef}
            onPointerDown={handleScrubPointerDown}
            onPointerMove={handleScrubPointerMove}
            onPointerUp={handleScrubPointerUp}
            onPointerCancel={handleScrubPointerUp}
            data-scrubbing={isScrubbing ? "" : undefined}
            aria-label="Timeline playhead scrub track"
            className="relative h-[14px] w-full shrink-0 cursor-ew-resize border-b border-border/70 bg-background/80"
          >
            {columns.map((col) => {
              if (col.type === "collapsed-tag") {
                return (
                  <div
                    key={`scrub-col-${col.tag.id}`}
                    className="pointer-events-none absolute top-0 bottom-0 border-r border-border/50"
                    style={{ left: `${col.x}px`, width: `${col.width}px` }}
                  />
                );
              }
              const isMajor = (col.frameIndex + 1) % 5 === 0 || col.frameIndex === 0;
              return (
                <div
                  key={`scrub-tick-${col.frameIndex}`}
                  className="pointer-events-none absolute top-0 bottom-0 flex items-end justify-center border-r border-border/35"
                  style={{ left: `${col.x}px`, width: `${col.width}px` }}
                >
                  <div
                    className={cn(
                      "w-px bg-muted-foreground/40",
                      isMajor ? "h-2 bg-muted-foreground/70" : "h-1"
                    )}
                  />
                </div>
              );
            })}

            {playheadPos && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 z-10 -translate-x-1/2"
                style={{ left: `${playheadCenterX}px` }}
              >
                <div className="mx-auto h-0 w-0 border-x-[5px] border-t-[7px] border-x-transparent border-t-primary" />
                <div className="mx-auto h-[7px] w-[2px] bg-primary" />
              </div>
            )}
          </div>

          <div
            ref={rulerRowRef}
            onDragOver={handleRulerDragOver}
            onDrop={handleRulerDrop}
            className="relative flex flex-1 items-stretch bg-background/40"
          >
            {insertSlots.map((slot) => (
              <div
                key={`insert-slot-${slot.insertIndex}`}
                className="pointer-events-none absolute top-0 bottom-0 z-30 w-0"
                style={{ left: `${slot.x}px` }}
              >
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <IconButton
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={`Insert empty frame before frame ${slot.insertIndex + 1}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onInsertFrame(slot.insertIndex);
                        }}
                        className="pointer-events-auto absolute top-0.5 left-0 h-4 w-4 -translate-x-1/2 rounded-full bg-primary text-primary-foreground opacity-0 shadow-xs transition-opacity hover:bg-primary hover:opacity-100 focus-visible:opacity-100"
                      />
                    }
                  >
                    <Plus size={10} />
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    Insert Empty Frame at #{slot.insertIndex + 1}
                  </TooltipContent>
                </Tooltip>
              </div>
            ))}

            {frameDropGap && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 z-40 w-[2px] -translate-x-1/2 bg-primary shadow-[0_0_6px_var(--primary)]"
                style={{ left: `${frameDropGap.x}px` }}
              />
            )}

            {columns.map((col) => {
              if (col.type === "collapsed-tag") {
                const count = col.tag.to - col.tag.from + 1;
                return (
                  <Tooltip key={`hdr-collapsed-${col.tag.id}`}>
                    <TooltipTrigger
                      render={
                        <IconButton
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={(e) => onToggleCollapseTag(col.tag.id, e)}
                          aria-label={`Expand collapsed tag ${col.tag.name} (${count} frames)`}
                          className="h-full shrink-0 rounded-none border-r border-border bg-secondary/70 font-mono text-[10px] font-semibold text-primary tabular-nums"
                          style={{ width: `${col.width}px` }}
                        />
                      }
                    >
                      <span>{count}f</span>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      Expand "{col.tag.name}" ({count} frames)
                    </TooltipContent>
                  </Tooltip>
                );
              }

              const idx = col.frameIndex;
              const frame = frames[idx];
              const isCurrent = activeFrameIndex === idx;
              const isSelected = selectedFrameSet.has(idx);
              const isDragged = draggingFrames?.includes(idx) ?? false;
              const durationMs = getFrameDurationMs(frame);
              const hasCustomDuration = frame.duration !== undefined && frame.duration !== 100;

              return (
                <ContextMenu key={frame.id}>
                  <ContextMenuTrigger
                    render={
                      <div
                        draggable
                        onDragStart={(e) => handleFrameHeaderDragStart(e, idx)}
                        onDragEnd={handleFrameDragEnd}
                        onClick={(e) =>
                          onSelectFrame(idx, {
                            shiftKey: e.shiftKey,
                            ctrlOrMeta: e.ctrlKey || e.metaKey,
                          })
                        }
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          onOpenDurationEditor(idx);
                        }}
                        data-active={isCurrent ? "" : undefined}
                        data-selected={isSelected ? "" : undefined}
                        data-dragging={isDragged ? "" : undefined}
                        className={cn(
                          "relative flex shrink-0 cursor-pointer flex-col items-center justify-center border-r border-border px-0.5 leading-none transition-colors select-none",
                          "hover:bg-accent/50 data-[selected]:bg-primary/15 data-[active]:bg-primary/25 data-[dragging]:opacity-40"
                        )}
                        style={{ width: `${col.width}px` }}
                      />
                    }
                  >
                    <span
                      className={cn(
                        "font-mono text-[11px] tabular-nums",
                        isCurrent
                          ? "font-bold text-primary"
                          : isSelected
                            ? "font-semibold text-foreground"
                            : "font-medium text-muted-foreground"
                      )}
                    >
                      {idx + 1}
                    </span>
                    <span
                      className={cn(
                        "mt-0.5 font-mono text-[9px] tabular-nums",
                        hasCustomDuration
                          ? "text-primary font-medium"
                          : "text-muted-foreground/75"
                      )}
                    >
                      {durationMs}ms
                    </span>
                  </ContextMenuTrigger>

                  <ContextMenuContent>
                    <ContextMenuItem onSelect={() => onOpenDurationEditor(idx)}>
                      <ContextMenuIcon>
                        <Clock size={12} />
                      </ContextMenuIcon>
                      Frame Duration ({durationMs}ms)...
                      <ContextMenuShortcut>F2</ContextMenuShortcut>
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem onSelect={() => onInsertFrame(idx)}>
                      <ContextMenuIcon>
                        <Plus size={12} />
                      </ContextMenuIcon>
                      New Empty Frame Before
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => onInsertFrame(idx + 1)}>
                      <ContextMenuIcon>
                        <Plus size={12} />
                      </ContextMenuIcon>
                      New Empty Frame After
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => onDuplicateFrameAt(idx)}>
                      <ContextMenuIcon>
                        <Copy size={12} />
                      </ContextMenuIcon>
                      {selectedFrameSet.has(idx) && selectedFrameIndices.length > 1
                        ? `Duplicate ${selectedFrameIndices.length} Frames`
                        : "Duplicate Frame"}
                    </ContextMenuItem>
                    {onReverseFrames && frames.length > 1 && (
                      <ContextMenuItem onSelect={onReverseFrames}>
                        <ContextMenuIcon>
                          <ArrowLeftRight size={12} />
                        </ContextMenuIcon>
                        {selectedFrameIndices.length > 1
                          ? `Reverse ${selectedFrameIndices.length} Frames`
                          : "Reverse All Frames"}
                      </ContextMenuItem>
                    )}
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      disabled={idx === 0}
                      onSelect={() => onReorderFrameDelta(idx, -1)}
                    >
                      <ContextMenuIcon>
                        <ArrowLeft size={12} />
                      </ContextMenuIcon>
                      Move Frame Left
                      <ContextMenuShortcut>Alt+←</ContextMenuShortcut>
                    </ContextMenuItem>
                    <ContextMenuItem
                      disabled={idx >= frames.length - 1}
                      onSelect={() => onReorderFrameDelta(idx, 1)}
                    >
                      <ContextMenuIcon>
                        <ArrowRight size={12} />
                      </ContextMenuIcon>
                      Move Frame Right
                      <ContextMenuShortcut>Alt+→</ContextMenuShortcut>
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => onCreateTagFromSelection()}>
                      <ContextMenuIcon>
                        <Tag size={12} />
                      </ContextMenuIcon>
                      Create Tag from Selection
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      destructive
                      disabled={
                        !canDeleteAnyFrame ||
                        (selectedFrameSet.has(idx) &&
                          selectedFrameIndices.length >= frames.length)
                      }
                      onSelect={() => onDeleteFrameAt(idx)}
                    >
                      <ContextMenuIcon>
                        <Trash2 size={12} />
                      </ContextMenuIcon>
                      {selectedFrameSet.has(idx) && selectedFrameIndices.length > 1
                        ? `Delete ${selectedFrameIndices.length} Frames`
                        : "Delete Frame"}
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              );
            })}

            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label="Add new empty frame"
                    onClick={onAddFrame}
                    className="h-full shrink-0 rounded-none border-r border-border text-muted-foreground"
                    style={{ width: `${frameWidth}px` }}
                  />
                }
              >
                <Plus size={14} />
              </TooltipTrigger>
              <TooltipContent side="top">Add New Empty Frame</TooltipContent>
            </Tooltip>
          </div>
        </div>

        <div className="relative flex flex-col">
          {playheadPos && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 z-10 w-[2px] -translate-x-1/2 bg-primary/70"
              style={{ left: `${playheadCenterX}px` }}
            />
          )}

          {frameDropGap && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 z-30 w-[2px] -translate-x-1/2 bg-primary"
              style={{ left: `${frameDropGap.x}px` }}
            />
          )}

          <TimelineGrid
            aria-label="Animation cel dope sheet"
            rowCount={visibleLayers.length}
            colCount={visibleFrameCols.length}
            onActivateCel={onActivateCel}
            onExtendCelSelection={onExtendCelSelection}
            onClearCel={(layerId, frameIndex) => {
              const key = celKey(layerId, frameIndex);
              const targets =
                selectedCelKeys.has(key) && selectedCels.length > 0
                  ? selectedCels
                  : [{ layerId, frameIndex }];
              onClearCels(targets);
            }}
            onReorderFrame={onReorderFrameDelta}
            onEditFrameDuration={onOpenDurationEditor}
            className="flex flex-col outline-none"
          >
            {visibleLayers.map((layer, rowIndex) => {
              const isGroup = layer.type === "group";
              const locked = isLayerEffectivelyLocked(layer, layers);
              const groupChildren = isGroup
                ? getGroupChildren(layer.id, layers)
                : [];
              let visibleColIdx = 0;

              return (
                <TimelineGridRow
                  key={layer.id}
                  rowIndex={rowIndex}
                  className={cn(
                    "flex shrink-0 border-b border-border",
                    activeLayerId === layer.id && "bg-primary/[0.04]"
                  )}
                  style={{ height: `${rowHeight}px` }}
                >
                  {columns.map((col) => {
                    if (col.type === "collapsed-tag") {
                      return (
                        <div
                          key={`cel-collapsed-${layer.id}-${col.tag.id}`}
                          onClick={(e) => onToggleCollapseTag(col.tag.id, e)}
                          className="flex h-full shrink-0 cursor-pointer items-center justify-center border-r border-border bg-secondary/40 hover:bg-accent/50"
                          style={{ width: `${col.width}px` }}
                        >
                          <div
                            className="h-3 w-1 rounded-full opacity-70"
                            style={{ backgroundColor: col.tag.color }}
                          />
                        </div>
                      );
                    }

                    const colIndex = visibleColIdx++;
                    const frameIndex = col.frameIndex;
                    const frame = frames[frameIndex];
                    const hasContent = isGroup
                      ? groupChildren.some(
                          (child) =>
                            child.type !== "group" &&
                            Boolean(frame?.layerData[child.id])
                        )
                      : Boolean(frame?.layerData[layer.id]);
                    const key = celKey(layer.id, frameIndex);
                    const isActiveCel =
                      activeLayerId === layer.id &&
                      activeFrameIndex === frameIndex;
                    const isCelSelected = selectedCelKeys.has(key);
                    const isPlayheadCol = activeFrameIndex === frameIndex;
                    const isDropHere =
                      celDropTarget?.layerId === layer.id &&
                      celDropTarget?.frameIndex === frameIndex;
                    const contextTargets =
                      isCelSelected && selectedCels.length > 0
                        ? selectedCels
                        : [{ layerId: layer.id, frameIndex }];

                    return (
                      <ContextMenu key={key}>
                        <ContextMenuTrigger
                          render={
                            <TimelineGridCell
                              value={key}
                              layerId={layer.id}
                              frameIndex={frameIndex}
                              rowIndex={rowIndex}
                              colIndex={colIndex}
                              active={isActiveCel}
                              selected={isCelSelected}
                              hasContent={hasContent}
                              locked={locked}
                              isGroup={isGroup}
                              aria-label={`${layer.name}, Frame ${frameIndex + 1}${hasContent ? ", has content" : ", empty"}${locked ? ", locked" : ""}`}
                              draggable={!isGroup && !locked}
                              onDragStart={(e) =>
                                handleCelDragStart(e, layer.id, frameIndex)
                              }
                              onDragOver={(e) =>
                                handleCelDragOver(
                                  e,
                                  layer.id,
                                  frameIndex,
                                  isGroup,
                                  locked
                                )
                              }
                              onDrop={(e) =>
                                handleCelDrop(
                                  e,
                                  layer.id,
                                  frameIndex,
                                  isGroup,
                                  locked
                                )
                              }
                              onDragEnd={handleCelDragEnd}
                              onClick={(e) =>
                                onClickCel(layer.id, frameIndex, {
                                  shiftKey: e.shiftKey,
                                  ctrlOrMeta: e.ctrlKey || e.metaKey,
                                })
                              }
                              data-playhead={isPlayheadCol ? "" : undefined}
                              data-drop-target={isDropHere ? "" : undefined}
                              className={cn(
                                "relative flex h-full shrink-0 cursor-pointer items-center justify-center border-r border-border transition-colors outline-none",
                                "hover:bg-accent/40 data-[playhead]:bg-primary/[0.06]",
                                "data-[selected]:bg-primary/18 data-[active]:bg-primary/28 data-[active]:ring-1 data-[active]:ring-inset data-[active]:ring-primary",
                                "focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                                "data-[drop-target]:bg-primary/35 data-[drop-target]:ring-2 data-[drop-target]:ring-inset data-[drop-target]:ring-primary"
                              )}
                              style={{ width: `${col.width}px` }}
                            />
                          }
                        >
                          {isGroup ? (
                            <span
                              aria-hidden="true"
                              className={cn(
                                "h-1.5 w-4 rounded-full",
                                hasContent
                                  ? "bg-primary/70"
                                  : "bg-muted-foreground/20"
                              )}
                            />
                          ) : hasContent ? (
                            <span
                              aria-hidden="true"
                              className={cn(
                                "h-2.5 w-2.5 rounded-full transition-transform",
                                isActiveCel
                                  ? "scale-110 bg-primary shadow-xs"
                                  : isCelSelected
                                    ? "bg-primary/90"
                                    : "bg-foreground/75"
                              )}
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              className={cn(
                                "h-2 w-2 rounded-full border transition-colors",
                                isActiveCel
                                  ? "border-primary/80"
                                  : "border-muted-foreground/30"
                              )}
                            />
                          )}

                          {isDropHere && celDropTarget?.copy && (
                            <span className="pointer-events-none absolute top-0.5 right-0.5 rounded-xs bg-primary px-0.5 font-mono text-[8px] font-bold leading-none text-primary-foreground">
                              +
                            </span>
                          )}
                        </ContextMenuTrigger>

                        <ContextMenuContent>
                          {!isGroup && (
                            <>
                              <ContextMenuItem
                                disabled={locked || !hasContent}
                                onSelect={() => onClearCels(contextTargets)}
                              >
                                <ContextMenuIcon>
                                  <Eraser size={12} />
                                </ContextMenuIcon>
                                {contextTargets.length > 1
                                  ? `Clear ${contextTargets.length} Cels`
                                  : "Clear Cel"}
                                <ContextMenuShortcut>Del</ContextMenuShortcut>
                              </ContextMenuItem>
                              <ContextMenuItem
                                disabled={locked}
                                onSelect={() =>
                                  onDuplicateCelToNext(layer.id, frameIndex)
                                }
                              >
                                <ContextMenuIcon>
                                  <Copy size={12} />
                                </ContextMenuIcon>
                                Duplicate Cel to Next Frame
                              </ContextMenuItem>
                              <ContextMenuItem
                                onSelect={() => onCopyCels(contextTargets, false)}
                              >
                                <ContextMenuIcon>
                                  <Copy size={12} />
                                </ContextMenuIcon>
                                {contextTargets.length > 1
                                  ? `Copy ${contextTargets.length} Cels`
                                  : "Copy Cel"}
                              </ContextMenuItem>
                              <ContextMenuItem
                                disabled={locked}
                                onSelect={() => onCopyCels(contextTargets, true)}
                              >
                                <ContextMenuIcon>
                                  <Scissors size={12} />
                                </ContextMenuIcon>
                                {contextTargets.length > 1
                                  ? `Cut ${contextTargets.length} Cels`
                                  : "Cut Cel"}
                              </ContextMenuItem>
                              <ContextMenuItem
                                disabled={locked || !hasCelClipboard}
                                onSelect={() => onPasteCels(layer.id, frameIndex)}
                              >
                                <ContextMenuIcon>
                                  <Plus size={12} />
                                </ContextMenuIcon>
                                Paste Cel(s) Here
                              </ContextMenuItem>
                              <ContextMenuSeparator />
                            </>
                          )}
                          <ContextMenuItem
                            onSelect={() => onOpenDurationEditor(frameIndex)}
                          >
                            <ContextMenuIcon>
                              <Clock size={12} />
                            </ContextMenuIcon>
                            Frame Duration ({getFrameDurationMs(frame)}ms)...
                            <ContextMenuShortcut>F2</ContextMenuShortcut>
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => onInsertFrame(frameIndex)}
                          >
                            <ContextMenuIcon>
                              <Plus size={12} />
                            </ContextMenuIcon>
                            New Empty Frame Before
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => onInsertFrame(frameIndex + 1)}
                          >
                            <ContextMenuIcon>
                              <Plus size={12} />
                            </ContextMenuIcon>
                            New Empty Frame After
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => onDuplicateFrameAt(frameIndex)}
                          >
                            <ContextMenuIcon>
                              <Copy size={12} />
                            </ContextMenuIcon>
                            Duplicate Frame(s)
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => onCreateTagFromSelection()}
                          >
                            <ContextMenuIcon>
                              <Tag size={12} />
                            </ContextMenuIcon>
                            Create Tag from Selection
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem
                            destructive
                            disabled={
                              !canDeleteAnyFrame ||
                              (selectedFrameSet.has(frameIndex) &&
                                selectedFrameIndices.length >= frames.length)
                            }
                            onSelect={() => onDeleteFrameAt(frameIndex)}
                          >
                            <ContextMenuIcon>
                              <Trash2 size={12} />
                            </ContextMenuIcon>
                            Delete Frame(s)
                          </ContextMenuItem>
                        </ContextMenuContent>
                      </ContextMenu>
                    );
                  })}

                  <div
                    className="h-full shrink-0 border-r border-border/50 bg-background/15"
                    style={{ width: `${frameWidth}px` }}
                  />
                </TimelineGridRow>
              );
            })}
          </TimelineGrid>

          <div
            className="h-8 shrink-0 border-b border-border bg-background/20"
            style={{ width: `${contentWidth}px` }}
          />
        </div>
      </div>
    </div>
  );
};
