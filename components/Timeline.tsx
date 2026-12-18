import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Frame, FrameTag, Layer } from "../types";
import { getLayerParentMap, isDescendant } from "../utils";
import { isImageFile } from "../utils/fileDrop";
import {
  buildPlaybackSequence,
  buildTimelineLayout,
  celKey,
  computeCelRangeSelection,
  findActiveTagForFrame,
  getFrameDurationMs,
} from "../utils/timelineUtils";
import { Tag } from "./Icons";
import { ENTITY_COLOR_TAGS, TIMELINE_PLAYBACK_TOGGLE_EVENT } from "../constants";
export { TIMELINE_PLAYBACK_TOGGLE_EVENT };
import { LazyChunkBoundary, PanelLoadingFallback, lazyWithRetry } from "../utils/lazyLoad";

const TAG_PRESET_COLORS = ENTITY_COLOR_TAGS.map((t) => t.hex);
const AnimationTagPopover = lazyWithRetry(
  () => import("./AnimationTagPopover"),
  "AnimationTagPopover"
);
import { Popover, PopoverContent } from "./ui/popover";
import { Resizable, ResizableHandle, ResizablePanel } from "./ui/resizable";
import { TimelineDopeSheet, TrackTag } from "./timeline/TimelineDopeSheet";
import {
  LayerDragState,
  TimelineLayerSidebar,
} from "./timeline/TimelineLayerSidebar";
import { TimelineTransportBar } from "./timeline/TimelineTransportBar";
import { TimelineCelCoord } from "./timeline/timeline-grid-react";

interface TimelineProps {
  frames: Frame[];
  layers: Layer[];
  activeFrameIndex: number;
  selectedFrameIndices?: number[];
  activeLayerId: string;
  selectedLayerIds?: string[];
  onSelectFrame?: (index: number) => void;
  onSelectFrames?: (indices: number[], activeIndex: number, layerId?: string) => void;
  onAddFrame: () => void;
  onInsertFrame: (index: number) => void;
  onDuplicateFrame: () => void;
  onDuplicateSelectedFrames?: () => void;
  onDeleteFrame: () => void;
  onDeleteSelectedFrames?: () => void;
  onTweenFrames?: () => void;
  onSetFrameDuration?: (index: number, duration: number) => void;
  onSetFramesDuration?: (indices: number[], duration: number) => void;
  tags?: FrameTag[];
  onAddTag?: (name: string, from: number, to: number, color?: string) => void;
  onSaveTag?: (tag: FrameTag) => void;
  onDeleteTag?: (tagId: string) => void;
  activeTagPopover?: { isOpen: boolean; tag: FrameTag | null; isNew: boolean };
  onOpenTagProperties?: (tag?: FrameTag) => void;
  onOpenTagPopover?: (tag?: FrameTag) => void;
  onCloseTagPopover?: () => void;
  onPreviewTag?: (previewTag: FrameTag) => void;
  onRevertTagPreview?: (snapshotTag: FrameTag | null) => void;
  onSelectLayer: (id: string) => void;
  onSelectLayers?: (ids: string[], activeId: string) => void;
  onAddLayer: () => void;
  onAddGroupLayer?: () => void;
  onAddLayersFromFiles?: (files: File[], targetGroupId?: string | null) => void;
  onDropImageFiles?: (files: File[], targetGroupId?: string | null) => void;
  onUpdateLayer?: (id: string, updates: Partial<Layer>) => void;
  onToggleLayerVisibility: (id: string) => void;
  onToggleLayerLock: (id: string) => void;
  onSoloLayer?: (id: string) => void;
  onShowAllLayers?: () => void;
  onToggleAlphaLock?: (id: string) => void;
  onDuplicateLayer?: (id: string) => void;
  onDeleteLayer?: (id: string) => void;
  onOpenLayerProperties?: (id: string) => void;
  onReorderLayers?: (
    fromIndex: number,
    toIndex: number,
    targetParentId?: string | null
  ) => void;
  onReorderFrames?: (fromIndex: number, toIndex: number) => void;
  onReorderFrameBlock?: (indicesToMove: number[], targetGapIndex: number) => void;
  onReverseFrames?: () => void;
  onClearCels?: (cels: TimelineCelCoord[]) => void;
  onTransferCels?: (
    sources: TimelineCelCoord[],
    deltaRow: number,
    deltaFrame: number,
    visibleLayerIds: string[],
    mode: "move" | "copy"
  ) => void;
  onDuplicateCelToNext?: (layerId: string, frameIndex: number) => void;
  onCopyCels?: (
    cels: TimelineCelCoord[],
    visibleLayerIds: string[],
    cut?: boolean
  ) => void;
  onPasteCels?: (
    targetLayerId: string,
    targetFrameIndex: number,
    visibleLayerIds: string[]
  ) => void;
  hasCelClipboard?: boolean;
  onionSkin?: boolean;
  onToggleOnionSkin?: () => void;
  density?: "compact" | "touch";
}

interface ResizingTagState {
  primaryId: string;
  mode: "move" | "resize-left" | "resize-right";
  startX: number;
  initialStates: Record<string, { from: number; to: number }>;
  currentStates: Record<string, { from: number; to: number }>;
  hasMoved: boolean;
}

function calculateTagTracks(
  tags: FrameTag[],
  resizing: ResizingTagState | null
): { trackTags: TrackTag[]; maxTracks: number } {
  const mapped = tags.map((tag) => {
    const live = resizing?.currentStates[tag.id];
    return {
      ...tag,
      displayFrom: live ? live.from : tag.from,
      displayTo: live ? live.to : tag.to,
    };
  });

  mapped.sort(
    (a, b) =>
      a.displayFrom - b.displayFrom ||
      b.displayTo - b.displayFrom - (a.displayTo - a.displayFrom)
  );

  const trackEnds: number[] = [];
  const trackTags: TrackTag[] = [];

  for (const tag of mapped) {
    let assigned = -1;
    for (let t = 0; t < trackEnds.length; t++) {
      if (trackEnds[t] < tag.displayFrom) {
        assigned = t;
        trackEnds[t] = tag.displayTo;
        break;
      }
    }
    if (assigned === -1) {
      assigned = trackEnds.length;
      trackEnds.push(tag.displayTo);
    }
    trackTags.push({ ...tag, trackIndex: assigned });
  }

  return { trackTags, maxTracks: Math.max(1, trackEnds.length) };
}

export const Timeline: React.FC<TimelineProps> = ({
  frames,
  layers,
  activeFrameIndex,
  selectedFrameIndices: propSelectedFrameIndices,
  activeLayerId,
  selectedLayerIds: propSelectedLayerIds,
  onSelectFrame,
  onSelectFrames,
  onAddFrame,
  onInsertFrame,
  onDuplicateFrame,
  onDuplicateSelectedFrames,
  onDeleteFrame,
  onDeleteSelectedFrames,
  onTweenFrames,
  onSetFrameDuration,
  onSetFramesDuration,
  tags,
  onSaveTag,
  onDeleteTag,
  activeTagPopover,
  onOpenTagProperties,
  onOpenTagPopover,
  onCloseTagPopover,
  onPreviewTag,
  onRevertTagPreview,
  onSelectLayer,
  onSelectLayers,
  onAddLayer,
  onAddGroupLayer,
  onAddLayersFromFiles,
  onDropImageFiles,
  onUpdateLayer,
  onToggleLayerVisibility,
  onToggleLayerLock,
  onSoloLayer,
  onShowAllLayers,
  onToggleAlphaLock,
  onDuplicateLayer,
  onDeleteLayer,
  onOpenLayerProperties,
  onReorderLayers,
  onReorderFrames,
  onReorderFrameBlock,
  onReverseFrames,
  onClearCels,
  onTransferCels,
  onDuplicateCelToNext,
  onCopyCels,
  onPasteCels,
  hasCelClipboard = false,
  onionSkin,
  onToggleOnionSkin,
  density = "compact",
}) => {
  const isTouch = density === "touch";
  const frameWidth = isTouch ? 48 : 44;
  const collapsedTagWidth = 38;
  const rulerHeight = isTouch ? 50 : 44;
  const rowHeight = isTouch ? 40 : 32;

  const selectSingleFrame = (idx: number) => {
    if (onSelectFrame) {
      onSelectFrame(idx);
    } else if (onSelectFrames) {
      onSelectFrames([idx], idx);
    }
  };
  const dropImageFilesHandler = onAddLayersFromFiles ?? onDropImageFiles;
  const openTagEditorHandler = onOpenTagProperties ?? onOpenTagPopover;

  const selectedFrameIndices = propSelectedFrameIndices ?? [activeFrameIndex];
  const selectedLayerIds = propSelectedLayerIds ?? [activeLayerId];
  const selectedFrameSet = useMemo(
    () => new Set(selectedFrameIndices),
    [selectedFrameIndices]
  );
  const selectedLayerSet = useMemo(
    () => new Set(selectedLayerIds),
    [selectedLayerIds]
  );

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [loopActiveTag, setLoopActiveTag] = useState(false);
  const playbackStepRef = useRef(0);

  const [durationPopoverOpen, setDurationPopoverOpen] = useState(false);
  const [durationTargetFrame, setDurationTargetFrame] = useState(activeFrameIndex);

  const [collapsedTagIds, setCollapsedTagIds] = useState<Set<string>>(new Set());
  const [selectedTagIds, setSelectedTagIds] = useState<Set<string>>(new Set());
  const [resizingTagState, setResizingTagState] = useState<ResizingTagState | null>(null);

  const [celAnchor, setCelAnchor] = useState<TimelineCelCoord>({
    layerId: activeLayerId,
    frameIndex: activeFrameIndex,
  });
  const [selectedCels, setSelectedCels] = useState<TimelineCelCoord[]>([
    { layerId: activeLayerId, frameIndex: activeFrameIndex },
  ]);

  const [layerDragState, setLayerDragState] = useState<LayerDragState | null>(null);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const fileDragCounterRef = useRef(0);

  const [internalTagPopover, setInternalTagPopover] = useState<{
    isOpen: boolean;
    tag: FrameTag;
    isNew: boolean;
  } | null>(null);

  const tagButtonRef = useRef<HTMLButtonElement | null>(null);
  const tagRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const layersScrollRef = useRef<HTMLDivElement | null>(null);
  const framesScrollRef = useRef<HTMLDivElement | null>(null);
  const isSyncingScrollRef = useRef(false);

  const allTags = tags ?? [];
  const activeTag = useMemo(
    () => findActiveTagForFrame(allTags, activeFrameIndex),
    [allTags, activeFrameIndex]
  );

  const visibleLayers = useMemo(() => {
    const parentMap = getLayerParentMap(layers);
    const layerById = new Map<string, Layer>(layers.map((l) => [l.id, l]));
    const hidden = new Set<string>();
    for (const layer of layers) {
      let curr: Layer | undefined = layer;
      const visited = new Set<string>();
      while (curr) {
        if (visited.has(curr.id)) break;
        visited.add(curr.id);
        const parent: Layer | undefined =
          parentMap.get(curr.id) ??
          (curr.parentId ? layerById.get(curr.parentId) : undefined);
        if (!parent) break;
        if (parent.collapsed) {
          hidden.add(layer.id);
          break;
        }
        curr = parent;
      }
    }
    return layers.slice().reverse().filter((l) => !hidden.has(l.id));
  }, [layers]);

  const visibleLayerIds = useMemo(
    () => visibleLayers.map((l) => l.id),
    [visibleLayers]
  );

  const selectedCelKeys = useMemo(() => {
    const set = new Set<string>();
    for (const c of selectedCels) {
      set.add(celKey(c.layerId, c.frameIndex));
    }
    if (set.size === 0) {
      set.add(celKey(activeLayerId, activeFrameIndex));
    }
    return set;
  }, [selectedCels, activeLayerId, activeFrameIndex]);

  useEffect(() => {
    if (!durationPopoverOpen) {
      setDurationTargetFrame(activeFrameIndex);
    }
  }, [activeFrameIndex, durationPopoverOpen]);

  useEffect(() => {
    if (frames.length <= 1 && isPlaying) {
      setIsPlaying(false);
    }
  }, [frames.length, isPlaying]);

  useEffect(() => {
    const onToggleEvent = () => {
      if (frames.length > 1) {
        setIsPlaying((prev) => !prev);
      }
    };
    window.addEventListener(TIMELINE_PLAYBACK_TOGGLE_EVENT, onToggleEvent);
    return () => {
      window.removeEventListener(TIMELINE_PLAYBACK_TOGGLE_EVENT, onToggleEvent);
    };
  }, [frames.length]);

  const playbackSequence = useMemo(
    () =>
      buildPlaybackSequence(
        frames.length,
        loopActiveTag ? activeTag : null
      ),
    [frames.length, loopActiveTag, activeTag]
  );

  useEffect(() => {
    if (!isPlaying || playbackSequence.length <= 1) return;

    const currentPos = playbackSequence.indexOf(activeFrameIndex);
    const stepPos =
      currentPos !== -1
        ? currentPos
        : playbackStepRef.current % playbackSequence.length;
    const currentFrameIdx = playbackSequence[stepPos];
    const baseMs = getFrameDurationMs(frames[currentFrameIdx]);
    const delayMs = Math.max(16, Math.round(baseMs / Math.max(0.25, playbackSpeed)));

    const timer = window.setTimeout(() => {
      const nextStep = (stepPos + 1) % playbackSequence.length;
      playbackStepRef.current = nextStep;
      selectSingleFrame(playbackSequence[nextStep]);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    isPlaying,
    playbackSequence,
    activeFrameIndex,
    frames,
    playbackSpeed,
    onSelectFrame,
    onSelectFrames,
  ]);

  useEffect(() => {
    if (!resizingTagState) return;

    const handleMouseMove = (e: MouseEvent) => {
      const deltaFrames = Math.round((e.clientX - resizingTagState.startX) / frameWidth);
      setResizingTagState((prev) => {
        if (!prev) return null;
        const nextStates: Record<string, { from: number; to: number }> = {};
        let moved = prev.hasMoved || Math.abs(e.clientX - prev.startX) > 4;

        const initialEntries = Object.entries(prev.initialStates) as Array<
          [string, { from: number; to: number }]
        >;
        for (const [id, init] of initialEntries) {
          let from = init.from;
          let to = init.to;
          if (prev.mode === "move") {
            const span = init.to - init.from;
            from = Math.max(0, Math.min(frames.length - 1 - span, init.from + deltaFrames));
            to = from + span;
          } else if (prev.mode === "resize-left") {
            from = Math.max(0, Math.min(init.to, init.from + deltaFrames));
          } else {
            to = Math.max(init.from, Math.min(frames.length - 1, init.to + deltaFrames));
          }
          if (from !== init.from || to !== init.to) moved = true;
          nextStates[id] = { from, to };
        }

        return { ...prev, currentStates: nextStates, hasMoved: moved };
      });
    };

    const handleMouseUp = () => {
      if (resizingTagState.hasMoved && onSaveTag) {
        const currentEntries = Object.entries(resizingTagState.currentStates) as Array<
          [string, { from: number; to: number }]
        >;
        for (const [id, range] of currentEntries) {
          const original = allTags.find((t) => t.id === id);
          if (original && (original.from !== range.from || original.to !== range.to)) {
            onSaveTag({ ...original, from: range.from, to: range.to });
          }
        }
      }
      setResizingTagState(null);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [resizingTagState, frameWidth, frames.length, allTags, onSaveTag]);

  const { trackTags, maxTracks } = useMemo(
    () => calculateTagTracks(allTags, resizingTagState),
    [allTags, resizingTagState]
  );

  const layout = useMemo(
    () =>
      buildTimelineLayout(
        frames.length,
        allTags,
        collapsedTagIds,
        frameWidth,
        collapsedTagWidth
      ),
    [frames.length, allTags, collapsedTagIds, frameWidth]
  );

  const tagStripHeight = allTags.length > 0 ? Math.max(26, maxTracks * 24 + 6) : 0;
  const totalHeaderHeight = tagStripHeight + rulerHeight;

  const tagPopover =
    activeTagPopover !== undefined
      ? activeTagPopover.isOpen && activeTagPopover.tag
        ? {
            isOpen: true,
            tag: activeTagPopover.tag,
            isNew: activeTagPopover.isNew,
          }
        : null
      : internalTagPopover;

  const activeEditingTag = tagPopover?.isOpen ? tagPopover.tag : null;
  const [tagPopoverAnchor, setTagPopoverAnchor] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!activeEditingTag) {
      setTagPopoverAnchor(null);
      return;
    }
    setTagPopoverAnchor(
      tagRefs.current.get(activeEditingTag.id) ?? tagButtonRef.current ?? null
    );
  }, [activeEditingTag, tags]);

  const handleOpenTagEditor = (existingTag?: FrameTag) => {
    if (openTagEditorHandler) {
      openTagEditorHandler(existingTag);
      return;
    }
    if (existingTag) {
      setInternalTagPopover({ isOpen: true, tag: { ...existingTag }, isNew: false });
      return;
    }
    const sorted = [...selectedFrameIndices].sort((a, b) => a - b);
    const from = sorted[0] ?? activeFrameIndex;
    const to = sorted[sorted.length - 1] ?? activeFrameIndex;
    setInternalTagPopover({
      isOpen: true,
      isNew: true,
      tag: {
        id: `tag-${Date.now()}`,
        name: `Tag ${allTags.length + 1}`,
        from,
        to,
        color: TAG_PRESET_COLORS[allTags.length % TAG_PRESET_COLORS.length],
        direction: "forward",
      },
    });
  };

  const handleCloseTagEditor = () => {
    if (onCloseTagPopover) {
      onCloseTagPopover();
    } else {
      setInternalTagPopover(null);
    }
  };

  const handleLayersScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (isSyncingScrollRef.current) return;
    isSyncingScrollRef.current = true;
    if (framesScrollRef.current) {
      framesScrollRef.current.scrollTop = e.currentTarget.scrollTop;
    }
    requestAnimationFrame(() => {
      isSyncingScrollRef.current = false;
    });
  };

  const handleFramesScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (isSyncingScrollRef.current) return;
    isSyncingScrollRef.current = true;
    if (layersScrollRef.current) {
      layersScrollRef.current.scrollTop = e.currentTarget.scrollTop;
    }
    requestAnimationFrame(() => {
      isSyncingScrollRef.current = false;
    });
  };

  const handleSelectFrame = (
    index: number,
    mods: { shiftKey?: boolean; ctrlOrMeta?: boolean }
  ) => {
    setIsPlaying(false);
    if (mods.shiftKey && onSelectFrames) {
      const start = Math.min(activeFrameIndex, index);
      const end = Math.max(activeFrameIndex, index);
      const range: number[] = [];
      for (let i = start; i <= end; i++) range.push(i);
      onSelectFrames(range, index);
      setSelectedCels(range.map((f) => ({ layerId: activeLayerId, frameIndex: f })));
    } else if (mods.ctrlOrMeta && onSelectFrames) {
      const next = selectedFrameSet.has(index)
        ? selectedFrameIndices.filter((i) => i !== index)
        : [...selectedFrameIndices, index].sort((a, b) => a - b);
      const safeNext = next.length > 0 ? next : [index];
      onSelectFrames(safeNext, index);
      setSelectedCels(safeNext.map((f) => ({ layerId: activeLayerId, frameIndex: f })));
    } else {
      selectSingleFrame(index);
      setCelAnchor({ layerId: activeLayerId, frameIndex: index });
      setSelectedCels([{ layerId: activeLayerId, frameIndex: index }]);
    }
  };

  const handleScrubFrame = (index: number) => {
    setIsPlaying(false);
    if (index !== activeFrameIndex) {
      selectSingleFrame(index);
    }
  };

  const applyCelSelection = (
    nextLayerIds: string[],
    nextFrameIndices: number[],
    focusLayerId: string,
    focusFrameIndex: number
  ) => {
    const cels: TimelineCelCoord[] = [];
    for (const lid of nextLayerIds) {
      for (const fIdx of nextFrameIndices) {
        cels.push({ layerId: lid, frameIndex: fIdx });
      }
    }
    setSelectedCels(cels);
    if (onSelectLayers) {
      onSelectLayers(nextLayerIds, focusLayerId);
    } else {
      onSelectLayer(focusLayerId);
    }
    if (onSelectFrames) {
      onSelectFrames(nextFrameIndices, focusFrameIndex);
    } else {
      selectSingleFrame(focusFrameIndex);
    }
  };

  const handleClickCel = (
    layerId: string,
    frameIndex: number,
    mods: { shiftKey: boolean; ctrlOrMeta: boolean }
  ) => {
    setIsPlaying(false);
    if (mods.shiftKey) {
      const range = computeCelRangeSelection(visibleLayerIds, celAnchor, {
        layerId,
        frameIndex,
      });
      applyCelSelection(range.layerIds, range.frameIndices, layerId, frameIndex);
      return;
    }

    if (mods.ctrlOrMeta) {
      const key = celKey(layerId, frameIndex);
      const exists = selectedCelKeys.has(key);
      const nextCels = exists
        ? selectedCels.filter((c) => celKey(c.layerId, c.frameIndex) !== key)
        : [...selectedCels, { layerId, frameIndex }];
      const safeCels =
        nextCels.length > 0 ? nextCels : [{ layerId, frameIndex }];
      setSelectedCels(safeCels);
      const nextFrames = Array.from(
        new Set<number>(safeCels.map((c) => c.frameIndex))
      ).sort((a, b) => a - b);
      const nextLayers = Array.from(
        new Set<string>(safeCels.map((c) => c.layerId))
      );
      if (onSelectLayers) onSelectLayers(nextLayers, layerId);
      else onSelectLayer(layerId);
      if (onSelectFrames) onSelectFrames(nextFrames, frameIndex);
      else selectSingleFrame(frameIndex);
      return;
    }

    setCelAnchor({ layerId, frameIndex });
    applyCelSelection([layerId], [frameIndex], layerId, frameIndex);
  };

  const handleActivateCelFromKey = (
    layerId: string,
    frameIndex: number,
    shiftKey: boolean
  ) => {
    handleClickCel(layerId, frameIndex, { shiftKey, ctrlOrMeta: false });
  };

  const handleExtendCelSelection = (
    _from: TimelineCelCoord,
    to: TimelineCelCoord
  ) => {
    const range = computeCelRangeSelection(visibleLayerIds, celAnchor, to);
    applyCelSelection(range.layerIds, range.frameIndices, to.layerId, to.frameIndex);
  };

  const handleReorderFrameDelta = (frameIndex: number, delta: -1 | 1) => {
    const targetIdx = frameIndex + delta;
    if (targetIdx < 0 || targetIdx >= frames.length) return;
    if (onReorderFrames) {
      onReorderFrames(frameIndex, targetIdx);
    } else if (onReorderFrameBlock) {
      const gap = delta > 0 ? targetIdx + 1 : targetIdx;
      onReorderFrameBlock([frameIndex], gap);
    }
  };

  const handleReorderFrameBlock = (indicesToMove: number[], targetGap: number) => {
    if (onReorderFrameBlock) {
      onReorderFrameBlock(indicesToMove, targetGap);
    } else if (onReorderFrames && indicesToMove.length === 1) {
      const from = indicesToMove[0];
      const to = targetGap > from ? targetGap - 1 : targetGap;
      onReorderFrames(from, Math.max(0, Math.min(frames.length - 1, to)));
    }
  };

  const handleDuplicateFrameAction = () => {
    if (selectedFrameIndices.length > 1 && onDuplicateSelectedFrames) {
      onDuplicateSelectedFrames();
    } else {
      onDuplicateFrame();
    }
  };

  const handleDeleteFramesAction = () => {
    if (selectedFrameIndices.length > 1 && onDeleteSelectedFrames) {
      onDeleteSelectedFrames();
    } else {
      onDeleteFrame();
    }
  };

  const handleDuplicateFrameAt = (index: number) => {
    if (selectedFrameSet.has(index) && selectedFrameIndices.length > 1 && onDuplicateSelectedFrames) {
      onDuplicateSelectedFrames();
    } else {
      selectSingleFrame(index);
      onDuplicateFrame();
    }
  };

  const handleDeleteFrameAt = (index: number) => {
    if (selectedFrameSet.has(index) && selectedFrameIndices.length > 1 && onDeleteSelectedFrames) {
      onDeleteSelectedFrames();
    } else {
      selectSingleFrame(index);
      onDeleteFrame();
    }
  };

  const handleTagMouseDown = (
    e: React.MouseEvent,
    tag: FrameTag,
    mode: "move" | "resize-left" | "resize-right"
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    let targets: FrameTag[] = [tag];
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      const next = new Set(selectedTagIds);
      if (next.has(tag.id)) next.delete(tag.id);
      else next.add(tag.id);
      setSelectedTagIds(next);
      targets = allTags.filter((t) => next.has(t.id));
    } else if (selectedTagIds.has(tag.id)) {
      targets = allTags.filter((t) => selectedTagIds.has(t.id));
    } else {
      setSelectedTagIds(new Set([tag.id]));
    }

    const initialStates: Record<string, { from: number; to: number }> = {};
    for (const t of targets) {
      initialStates[t.id] = { from: t.from, to: t.to };
    }

    setResizingTagState({
      primaryId: tag.id,
      mode,
      startX: e.clientX,
      initialStates,
      currentStates: { ...initialStates },
      hasMoved: false,
    });
  };

  const handleTagClick = (tag: FrameTag) => {
    setIsPlaying(false);
    const range: number[] = [];
    for (let f = tag.from; f <= tag.to && f < frames.length; f++) {
      range.push(f);
    }
    if (range.length > 0 && onSelectFrames) {
      onSelectFrames(range, range[0]);
    } else if (range.length > 0) {
      selectSingleFrame(range[0]);
    }
  };

  const handleToggleCollapseTag = (tagId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setCollapsedTagIds((prev) => {
      const next = new Set(prev);
      if (next.has(tagId)) next.delete(tagId);
      else next.add(tagId);
      return next;
    });
  };

  const handleLoopTag = (tag: FrameTag) => {
    setLoopActiveTag(true);
    selectSingleFrame(Math.max(0, Math.min(frames.length - 1, tag.from)));
    if (tag.to > tag.from) {
      setIsPlaying(true);
    }
  };

  const handleLayerDragStart = (e: React.DragEvent, id: string) => {
    setLayerDragState({ id, overId: null, position: null });
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", `layer:${id}`);
  };

  const handleLayerDragOver = (e: React.DragEvent, targetLayer: Layer) => {
    if (!layerDragState || layerDragState.id === targetLayer.id) return;
    if (isDescendant(layerDragState.id, targetLayer.id, layers)) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    const position: "top" | "bottom" | "inside" =
      targetLayer.type === "group" && relY > 0.25 && relY < 0.75
        ? "inside"
        : relY < 0.5
          ? "top"
          : "bottom";
    setLayerDragState((prev) =>
      prev ? { ...prev, overId: targetLayer.id, position } : null
    );
  };

  const handleLayerDrop = (e: React.DragEvent, targetLayer: Layer) => {
    if (!layerDragState || !onReorderLayers) return;
    e.preventDefault();
    e.stopPropagation();
    const fromIdx = layers.findIndex((l) => l.id === layerDragState.id);
    const targetIdx = layers.findIndex((l) => l.id === targetLayer.id);
    if (fromIdx === -1 || targetIdx === -1 || fromIdx === targetIdx) {
      setLayerDragState(null);
      return;
    }

    const pos = layerDragState.position;
    if (pos === "inside" && targetLayer.type === "group") {
      onReorderLayers(fromIdx, targetIdx, targetLayer.id);
    } else if (pos === "top") {
      const toIdx = fromIdx < targetIdx ? targetIdx : targetIdx + 1;
      onReorderLayers(fromIdx, Math.min(layers.length - 1, toIdx), targetLayer.parentId ?? null);
    } else {
      const toIdx = fromIdx < targetIdx ? targetIdx - 1 : targetIdx;
      onReorderLayers(fromIdx, Math.max(0, toIdx), targetLayer.parentId ?? null);
    }
    setLayerDragState(null);
  };

  const handleLayerContainerDragOver = (e: React.DragEvent) => {
    if (!layerDragState) return;
    e.preventDefault();
    setLayerDragState((prev) =>
      prev ? { ...prev, overId: "root-bottom", position: "bottom" } : null
    );
  };

  const handleLayerContainerDrop = (e: React.DragEvent) => {
    if (!layerDragState || !onReorderLayers) return;
    e.preventDefault();
    const fromIdx = layers.findIndex((l) => l.id === layerDragState.id);
    if (fromIdx !== -1) {
      onReorderLayers(fromIdx, 0, null);
    }
    setLayerDragState(null);
  };

  const handleFileDragEnter = (e: React.DragEvent) => {
    if (!dropImageFilesHandler || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    fileDragCounterRef.current += 1;
    setIsFileDragOver(true);
  };

  const handleFileDragOver = (e: React.DragEvent) => {
    if (!dropImageFilesHandler || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleFileDragLeave = (e: React.DragEvent) => {
    if (!dropImageFilesHandler || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    fileDragCounterRef.current = Math.max(0, fileDragCounterRef.current - 1);
    if (fileDragCounterRef.current === 0) setIsFileDragOver(false);
  };

  const handleFileDrop = (e: React.DragEvent) => {
    if (!dropImageFilesHandler || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    fileDragCounterRef.current = 0;
    setIsFileDragOver(false);
    const files = Array.from(e.dataTransfer.files).filter(isImageFile);
    if (files.length > 0) dropImageFilesHandler(files, null);
  };

  const resizingValues: Array<{ from: number; to: number }> = resizingTagState
    ? (Object.values(resizingTagState.currentStates) as Array<{
        from: number;
        to: number;
      }>)
    : [];
  const firstResizing = resizingValues[0];

  return (
    <div className="flex h-full w-full flex-col bg-card text-sm select-none">
      {resizingTagState?.hasMoved && firstResizing && (
        <div className="pointer-events-none fixed top-12 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-border-strong bg-popover px-3 py-1.5 text-xs font-medium text-popover-foreground shadow-2xl">
          <Tag size={13} className="text-primary" />
          <span>
            {resizingValues.length > 1
              ? `${resizingTagState.mode === "move" ? "Moving" : "Resizing"} ${resizingValues.length} Tags`
              : `Frame ${firstResizing.from + 1} – ${firstResizing.to + 1} (${firstResizing.to - firstResizing.from + 1}f)`}
          </span>
        </div>
      )}

      {tagPopover?.isOpen && onSaveTag && (
        <Popover
          open={tagPopover.isOpen}
          anchor={tagPopoverAnchor}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) handleCloseTagEditor();
          }}
        >
          <PopoverContent
            side="top"
            align="center"
            sideOffset={10}
            className="w-[336px] max-w-[calc(100vw-24px)] p-0"
          >
            <LazyChunkBoundary
              label="Tag editor"
              fallback={<PanelLoadingFallback label="Loading tag editor…" delayMs={80} />}
            >
              <AnimationTagPopover
                isOpen={tagPopover.isOpen}
                tag={tagPopover.tag}
                isNew={tagPopover.isNew}
                totalFrames={frames.length}
                frames={frames}
                onSave={(updatedTag) => {
                  onSaveTag(updatedTag);
                  handleCloseTagEditor();
                }}
                onDelete={(tagId) => {
                  onDeleteTag?.(tagId);
                  handleCloseTagEditor();
                }}
                onClose={handleCloseTagEditor}
                onPreviewTag={onPreviewTag}
                onRevertPreview={onRevertTagPreview}
                showArrow
              />
            </LazyChunkBoundary>
          </PopoverContent>
        </Popover>
      )}

      <TimelineTransportBar
        frames={frames}
        activeFrameIndex={activeFrameIndex}
        selectedFrameIndices={selectedFrameIndices}
        activeTag={activeTag}
        isPlaying={isPlaying}
        onTogglePlay={() => setIsPlaying((prev) => !prev)}
        onGoFirst={() => {
          setIsPlaying(false);
          selectSingleFrame(0);
        }}
        onGoPrev={() => {
          setIsPlaying(false);
          selectSingleFrame((activeFrameIndex - 1 + frames.length) % frames.length);
        }}
        onGoNext={() => {
          setIsPlaying(false);
          selectSingleFrame((activeFrameIndex + 1) % frames.length);
        }}
        onGoLast={() => {
          setIsPlaying(false);
          selectSingleFrame(frames.length - 1);
        }}
        playbackSpeed={playbackSpeed}
        onPlaybackSpeedChange={setPlaybackSpeed}
        loopActiveTag={loopActiveTag}
        onLoopActiveTagChange={setLoopActiveTag}
        onionSkin={onionSkin}
        onToggleOnionSkin={onToggleOnionSkin}
        durationPopoverOpen={durationPopoverOpen}
        durationTargetFrame={durationTargetFrame}
        onDurationPopoverOpenChange={setDurationPopoverOpen}
        onSetFrameDuration={(idx, ms) => onSetFrameDuration?.(idx, ms)}
        onSetFramesDuration={onSetFramesDuration}
        onAddFrame={onAddFrame}
        onDuplicateFrame={handleDuplicateFrameAction}
        onDeleteFrames={handleDeleteFramesAction}
        onReverseFrames={onReverseFrames}
        onTweenFrames={onTweenFrames}
        onCreateTag={() => handleOpenTagEditor(undefined)}
        tagButtonRef={tagButtonRef}
        isTouch={isTouch}
      />

      <div className="min-h-0 flex-1 overflow-hidden bg-canvas">
        <Resizable
          orientation="horizontal"
          autoSaveId={isTouch ? "timeline-split-touch" : "timeline-split-desktop"}
        >
          <ResizablePanel
            id="timeline-layers-pane"
            defaultSize={isTouch ? "156px" : "216px"}
            minSize="132px"
            maxSize="380px"
          >
            <TimelineLayerSidebar
              layers={layers}
              visibleLayers={visibleLayers}
              activeLayerId={activeLayerId}
              selectedLayerSet={selectedLayerSet}
              headerHeight={totalHeaderHeight}
              rowHeight={rowHeight}
              isTouch={isTouch}
              scrollRef={layersScrollRef}
              onScroll={handleLayersScroll}
              layerDragState={layerDragState}
              onLayerDragStart={handleLayerDragStart}
              onLayerDragOver={handleLayerDragOver}
              onLayerDrop={handleLayerDrop}
              onLayerDragEnd={() => setLayerDragState(null)}
              onContainerDragOver={handleLayerContainerDragOver}
              onContainerDrop={handleLayerContainerDrop}
              isFileDragOver={isFileDragOver}
              onFileDragEnter={handleFileDragEnter}
              onFileDragOver={handleFileDragOver}
              onFileDragLeave={handleFileDragLeave}
              onFileDrop={handleFileDrop}
              onSelectLayer={onSelectLayer}
              onAddLayer={onAddLayer}
              onAddGroupLayer={onAddGroupLayer}
              onUpdateLayer={onUpdateLayer}
              onToggleLayerVisibility={onToggleLayerVisibility}
              onToggleLayerLock={onToggleLayerLock}
              onSoloLayer={onSoloLayer}
              onShowAllLayers={onShowAllLayers}
              onToggleAlphaLock={onToggleAlphaLock}
              onDuplicateLayer={onDuplicateLayer}
              onDeleteLayer={onDeleteLayer}
              onOpenLayerProperties={onOpenLayerProperties}
            />
          </ResizablePanel>

          <ResizableHandle aria-label="Resize timeline layer list" />

          <ResizablePanel id="timeline-dopesheet-pane" minSize="220px">
            <TimelineDopeSheet
              frames={frames}
              layers={layers}
              visibleLayers={visibleLayers}
              activeFrameIndex={activeFrameIndex}
              activeLayerId={activeLayerId}
              selectedFrameIndices={selectedFrameIndices}
              selectedFrameSet={selectedFrameSet}
              selectedCelKeys={selectedCelKeys}
              selectedCels={selectedCels}
              hasCelClipboard={hasCelClipboard}
              columns={layout.columns}
              frameXMap={layout.frameXMap}
              insertSlots={layout.insertSlots}
              totalWidth={layout.totalWidth}
              trackTags={trackTags}
              tagStripHeight={tagStripHeight}
              rulerHeight={rulerHeight}
              rowHeight={rowHeight}
              frameWidth={frameWidth}
              collapsedTagIds={collapsedTagIds}
              selectedTagIds={selectedTagIds}
              activeTagId={activeTag?.id ?? null}
              activeEditingTagId={activeEditingTag?.id ?? null}
              scrollRef={framesScrollRef}
              onScroll={handleFramesScroll}
              onSelectFrame={handleSelectFrame}
              onScrubFrame={handleScrubFrame}
              onActivateCel={handleActivateCelFromKey}
              onClickCel={handleClickCel}
              onExtendCelSelection={handleExtendCelSelection}
              onAddFrame={onAddFrame}
              onInsertFrame={onInsertFrame}
              onDuplicateFrameAt={handleDuplicateFrameAt}
              onDeleteFrameAt={handleDeleteFrameAt}
              onReorderFrameBlock={handleReorderFrameBlock}
              onReorderFrameDelta={handleReorderFrameDelta}
              onReverseFrames={onReverseFrames}
              onOpenDurationEditor={(idx) => {
                setDurationTargetFrame(idx);
                setDurationPopoverOpen(true);
              }}
              onClearCels={(cels) => onClearCels?.(cels)}
              onTransferCels={(sources, deltaRow, deltaFrame, mode) =>
                onTransferCels?.(sources, deltaRow, deltaFrame, visibleLayerIds, mode)
              }
              onDuplicateCelToNext={(lid, fIdx) =>
                onDuplicateCelToNext?.(lid, fIdx)
              }
              onCopyCels={(cels, cut) =>
                onCopyCels?.(cels, visibleLayerIds, cut)
              }
              onPasteCels={(lid, fIdx) =>
                onPasteCels?.(lid, fIdx, visibleLayerIds)
              }
              onCreateTagFromSelection={() => handleOpenTagEditor(undefined)}
              onRegisterTagRef={(id, el) => {
                if (el) tagRefs.current.set(id, el);
                else tagRefs.current.delete(id);
              }}
              onTagMouseDown={handleTagMouseDown}
              onTagClick={handleTagClick}
              onOpenTagPopover={(tag) => handleOpenTagEditor(tag)}
              onToggleCollapseTag={handleToggleCollapseTag}
              onLoopTag={handleLoopTag}
              onDeleteTag={onDeleteTag}
              onClearTagSelection={() => setSelectedTagIds(new Set())}
            />
          </ResizablePanel>
        </Resizable>
      </div>
    </div>
  );
};
