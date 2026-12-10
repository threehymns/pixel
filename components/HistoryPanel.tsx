import React, { useEffect, useRef, useState } from "react";
import type {
  HistoryEntry,
  HistorySettings,
  HistorySnapshot,
} from "../types";
import { HistoryList } from "./history/history-list-react";
import { HistoryScrubber } from "./history/HistoryScrubber";
import { HistoryStepRow } from "./history/HistoryStepRow";
import { HistorySnapshotsTab } from "./history/HistorySnapshotsTab";
import { HistorySettingsPopover } from "./history/HistorySettingsPopover";
import {
  countTotalBranches,
  DEFAULT_HISTORY_SETTINGS,
  filterHistoryIndices,
  findSavedStateInBranches,
  HistoryCategory,
} from "./history/historyUtils";
import { Button, IconButton } from "./ui/button";
import { Input, InputClear, InputGroup } from "./ui/input";
import { ScrollArea } from "./ui/scroll-area";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "./ui/segmented-control";
import {
  Tabs,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsTab,
} from "./ui/tabs";
import { Toggle } from "./ui/toggle";
import {
  Toolbar,
  ToolbarGroup,
  ToolbarSeparator,
} from "./ui/toolbar";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";
import { studioConfirm } from "./ui/alert-dialog";
import { cn } from "../lib/utils";
import {
  Camera,
  Eye,
  Filter,
  GitBranch,
  Redo,
  RotateCcw,
  Save,
  Search,
  Undo,
  X,
} from "./Icons";

interface HistoryPanelProps {
  history: HistoryEntry[];
  historyIndex: number;
  lastSavedHistoryIndex?: number;
  snapshots?: HistorySnapshot[];
  comparingSnapshotId?: string | null;
  historyBytes?: number;
  historySettings?: HistorySettings;
  onJumpToHistory: (index: number) => void;
  onCreateSnapshot?: (options?: {
    name?: string;
    note?: string;
    fromHistoryIndex?: number;
  }) => void;
  onRestoreSnapshot?: (snapshotId: string) => void;
  onPreviewSnapshot?: (snapshotId: string | null) => void;
  onRenameSnapshot?: (snapshotId: string, name: string, note?: string) => void;
  onDeleteSnapshot?: (snapshotId: string) => void;
  onSwitchHistoryBranch?: (forkIndex: number, branchId: string) => void;
  onDeleteHistoryBranch?: (forkIndex: number, branchId: string) => void;
  onPurgeFutureHistory?: (afterIndex?: number) => void;
  onClearHistory?: () => void;
  onJumpToLastSaved?: () => void;
  onUpdateHistorySettings?: (patch: Partial<HistorySettings>) => void;
  density?: "compact" | "touch";
  className?: string;
}

const NOOP = (..._args: unknown[]) => {};

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  history,
  historyIndex,
  lastSavedHistoryIndex = -1,
  snapshots = [],
  comparingSnapshotId = null,
  historyBytes = 0,
  historySettings = DEFAULT_HISTORY_SETTINGS,
  onJumpToHistory,
  onCreateSnapshot = NOOP,
  onRestoreSnapshot = NOOP,
  onPreviewSnapshot = NOOP,
  onRenameSnapshot = NOOP,
  onDeleteSnapshot = NOOP,
  onSwitchHistoryBranch = NOOP,
  onDeleteHistoryBranch = NOOP,
  onPurgeFutureHistory = NOOP,
  onClearHistory = NOOP,
  onJumpToLastSaved = NOOP,
  onUpdateHistorySettings = NOOP,
  density = "compact",
  className = "",
}) => {
  const isTouch = density === "touch";
  const [activeTab, setActiveTab] = useState<"steps" | "snapshots">("steps");
  const [filterOpen, setFilterOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState<HistoryCategory>("all");
  const activeItemRef = useRef<HTMLDivElement | null>(null);

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;
  const redoCount = Math.max(0, history.length - 1 - historyIndex);
  const totalBranches = countTotalBranches(history);
  const savedInBranch =
    lastSavedHistoryIndex < 0 ? findSavedStateInBranches(history) : null;
  const hasSavedState =
    (lastSavedHistoryIndex >= 0 && lastSavedHistoryIndex < history.length) ||
    savedInBranch !== null;
  const isAtSavedState =
    lastSavedHistoryIndex >= 0 && historyIndex === lastSavedHistoryIndex;
  const canJumpToSaved = hasSavedState && !isAtSavedState;

  const undoActionName = canUndo ? history[historyIndex]?.action : null;
  const redoActionName = canRedo ? history[historyIndex + 1]?.action : null;
  const currentActionLabel = history[historyIndex]?.action ?? "Current State";

  const comparingSnapshot = comparingSnapshotId
    ? snapshots.find((s) => s.id === comparingSnapshotId) ?? null
    : null;

  const isFiltering = searchQuery.trim().length > 0 || category !== "all";
  const visibleIndices = isFiltering
    ? filterHistoryIndices(history, searchQuery, category)
    : history.map((_, idx) => idx);

  useEffect(() => {
    if (activeTab === "steps" && !isFiltering && activeItemRef.current) {
      activeItemRef.current.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
    }
  }, [historyIndex, history.length, activeTab, isFiltering]);

  useEffect(() => {
    if (!comparingSnapshotId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onPreviewSnapshot(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [comparingSnapshotId, onPreviewSnapshot]);

  const handleRequestPurgeAfter = async (afterIndex: number) => {
    const count = history.length - 1 - afterIndex;
    if (count <= 0) return;
    const confirmed = await studioConfirm({
      title: `Purge ${count} future step${count === 1 ? "" : "s"}?`,
      description: `Removes all undone steps after Step #${afterIndex + 1}. Snapshots are not affected.`,
      confirmLabel: "Purge Future Steps",
      destructive: true,
      agentConfirm: `Purge ${count} undone history steps after step ${afterIndex + 1}`,
    });
    if (confirmed) {
      onPurgeFutureHistory(afterIndex);
    }
  };

  const handleRequestClearHistory = async () => {
    if (history.length <= 1) return;
    const confirmed = await studioConfirm({
      title: "Clear history stack?",
      description:
        "Collapses all undo/redo steps and branches into the current state as Step #1. Saved snapshots are preserved.",
      confirmLabel: "Clear History",
      destructive: true,
      agentConfirm: "Clear undo history stack to current state",
    });
    if (confirmed) {
      onClearHistory();
    }
  };

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col bg-card text-card-foreground select-none",
        className
      )}
    >
      <div
        className={cn(
          "flex shrink-0 items-center justify-between gap-1 border-b border-border bg-muted/35 px-2",
          isTouch ? "h-12" : "h-9"
        )}
      >
        <Toolbar aria-label="History controls" className="w-full justify-between">
          <ToolbarGroup>
            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    size={isTouch ? "touch" : "xs"}
                    variant="ghost"
                    aria-label={undoActionName ? `Undo ${undoActionName}` : "Undo"}
                    disabled={!canUndo}
                    onClick={() => canUndo && onJumpToHistory(historyIndex - 1)}
                  />
                }
              >
                <Undo size={13} />
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {undoActionName ? `Undo "${undoActionName}" (Ctrl+Z)` : "Nothing to undo"}
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    size={isTouch ? "touch" : "xs"}
                    variant="ghost"
                    aria-label={redoActionName ? `Redo ${redoActionName}` : "Redo"}
                    disabled={!canRedo}
                    onClick={() => canRedo && onJumpToHistory(historyIndex + 1)}
                  />
                }
              >
                <Redo size={13} />
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {redoActionName ? `Redo "${redoActionName}" (Ctrl+Y)` : "Nothing to redo"}
              </TooltipContent>
            </Tooltip>

            <ToolbarSeparator />

            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    size={isTouch ? "touch" : "xs"}
                    variant="ghost"
                    aria-label="Take quick history snapshot"
                    onClick={() => onCreateSnapshot()}
                  />
                }
              >
                <Camera size={13} />
              </TooltipTrigger>
              <TooltipContent side="bottom">
                Quick snapshot of current state
              </TooltipContent>
            </Tooltip>
          </ToolbarGroup>

          <ToolbarGroup>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Toggle
                    size={isTouch ? "touch" : "icon-sm"}
                    variant="tint"
                    pressed={filterOpen || isFiltering}
                    onPressedChange={(pressed) => {
                      setFilterOpen(pressed);
                      if (!pressed) {
                        setSearchQuery("");
                        setCategory("all");
                      }
                    }}
                    aria-label="Filter history steps"
                    className={!isTouch ? "h-6 w-6" : undefined}
                  />
                }
              >
                <Filter size={12} />
              </TooltipTrigger>
              <TooltipContent side="bottom">Filter & search steps</TooltipContent>
            </Tooltip>

            <HistorySettingsPopover
              settings={historySettings}
              historyBytes={historyBytes}
              stepCount={history.length}
              redoCount={redoCount}
              branchCount={totalBranches}
              canJumpToSaved={canJumpToSaved}
              touch={isTouch}
              onUpdateSettings={onUpdateHistorySettings}
              onJumpToLastSaved={onJumpToLastSaved}
              onRequestPurgeFuture={() => handleRequestPurgeAfter(historyIndex)}
              onRequestClearHistory={handleRequestClearHistory}
            />
          </ToolbarGroup>
        </Toolbar>
      </div>

      {comparingSnapshot && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-between gap-1.5 border-b border-primary/40 bg-primary/15 px-2.5 py-1.5 text-[11px]"
        >
          <div className="flex min-w-0 items-center gap-1.5 text-foreground">
            <Eye size={12} className="shrink-0 text-primary" />
            <span className="truncate font-medium">
              Comparing: {comparingSnapshot.name}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="xs"
              variant="primary"
              aria-label={`Restore compared snapshot ${comparingSnapshot.name}`}
              onClick={() => onRestoreSnapshot(comparingSnapshot.id)}
              className="h-5 px-1.5 text-[10px]"
            >
              <RotateCcw size={10} />
              <span>Restore</span>
            </Button>
            <IconButton
              size="xs"
              variant="ghost"
              aria-label="Exit snapshot comparison"
              onClick={() => onPreviewSnapshot(null)}
              className="h-5 w-5"
            >
              <X size={11} />
            </IconButton>
          </div>
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as "steps" | "snapshots")}
        className="flex min-h-0 flex-1 flex-col"
      >
        <TabsList aria-label="History views" className="shrink-0 bg-muted/20 px-1.5">
          <TabsTab value="steps" className="flex-1 py-1.5 text-[11px]">
            <span>Steps</span>
            <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
              {history.length}
            </span>
          </TabsTab>
          <TabsTab value="snapshots" className="flex-1 py-1.5 text-[11px]">
            <span>Snapshots</span>
            <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
              {snapshots.length}
            </span>
          </TabsTab>
          <TabsIndicator className="h-[2px]" />
        </TabsList>

        <TabsPanel
          value="steps"
          className="flex min-h-0 flex-1 flex-col data-[hidden]:hidden"
        >
          <HistoryScrubber
            history={history}
            historyIndex={historyIndex}
            lastSavedHistoryIndex={lastSavedHistoryIndex}
            onJumpToHistory={onJumpToHistory}
            touch={isTouch}
          />

          {(filterOpen || isFiltering) && (
            <div className="flex shrink-0 flex-col gap-1.5 border-b border-border/70 bg-muted/15 p-2">
              <InputGroup className={isTouch ? "h-9" : "h-7 px-2"}>
                <Search size={12} className="shrink-0 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter actions or #step..."
                  aria-label="Search history steps"
                  className="h-full border-0 bg-transparent px-0 text-[11px] focus-visible:ring-0"
                />
                {searchQuery && (
                  <InputClear
                    aria-label="Clear history search"
                    onClick={() => setSearchQuery("")}
                  />
                )}
              </InputGroup>

              <SegmentedControl<HistoryCategory>
                aria-label="Filter history by category"
                value={category}
                onValueChange={(val) => setCategory(val)}
              >
                <SegmentedControlIndicator />
                <SegmentedControlItem value="all" className="px-1 text-[10px]">
                  All
                </SegmentedControlItem>
                <SegmentedControlItem value="draw" className="px-1 text-[10px]">
                  Draw
                </SegmentedControlItem>
                <SegmentedControlItem value="layers" className="px-1 text-[10px]">
                  Layers
                </SegmentedControlItem>
                <SegmentedControlItem value="frames" className="px-1 text-[10px]">
                  Frames
                </SegmentedControlItem>
                <SegmentedControlItem value="canvas" className="px-1 text-[10px]">
                  Canvas
                </SegmentedControlItem>
              </SegmentedControl>
            </div>
          )}

          <ScrollArea className="min-h-0 flex-1">
            {visibleIndices.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center">
                <p className="text-xs text-muted-foreground">
                  No matching history steps
                </p>
                {isFiltering && (
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      setSearchQuery("");
                      setCategory("all");
                    }}
                  >
                    Reset Filter
                  </Button>
                )}
              </div>
            ) : (
              <HistoryList
                aria-label="History steps"
                activeStepIndex={historyIndex}
                count={visibleIndices.length}
                onJumpToStep={onJumpToHistory}
                onCreateSnapshotFromStep={(stepIdx) =>
                  onCreateSnapshot({ fromHistoryIndex: stepIdx })
                }
                onPurgeAfterStep={(stepIdx) => {
                  void handleRequestPurgeAfter(stepIdx);
                }}
                className="flex flex-col"
              >
                {visibleIndices.map((stepIdx, listIdx) => {
                  const entry = history[stepIdx];
                  const isActive = stepIdx === historyIndex;
                  const isFuture = stepIdx > historyIndex;
                  const isSaved = stepIdx === lastSavedHistoryIndex;
                  return (
                    <HistoryStepRow
                      key={entry.id ?? `step-${stepIdx}-${entry.timestamp}`}
                      entry={entry}
                      stepIndex={stepIdx}
                      listIndex={listIdx}
                      totalSteps={history.length}
                      isActive={isActive}
                      isFuture={isFuture}
                      isSaved={isSaved}
                      touch={isTouch}
                      itemRef={
                        isActive
                          ? (el) => {
                              activeItemRef.current = el;
                            }
                          : undefined
                      }
                      onJumpToHistory={onJumpToHistory}
                      onCreateSnapshotFromStep={(idx) =>
                        onCreateSnapshot({ fromHistoryIndex: idx })
                      }
                      onSwitchBranch={onSwitchHistoryBranch}
                      onDeleteBranch={onDeleteHistoryBranch}
                      onPurgeAfterStep={(idx) => {
                        void handleRequestPurgeAfter(idx);
                      }}
                      onRequestClearHistory={() => {
                        void handleRequestClearHistory();
                      }}
                    />
                  );
                })}
              </HistoryList>
            )}
          </ScrollArea>

          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-muted/25 px-2 py-1 text-[10px]">
            {canJumpToSaved ? (
              <Button
                variant="ghost"
                size="xs"
                aria-label="Jump to last saved history step"
                onClick={onJumpToLastSaved}
                className="h-5 gap-1 px-1.5 text-[10px] text-emerald-400 hover:bg-emerald-500/15 hover:text-emerald-300"
              >
                <Save size={10} />
                <span>Jump to Saved</span>
              </Button>
            ) : isAtSavedState ? (
              <span className="inline-flex items-center gap-1 px-1 font-mono text-emerald-400/90">
                <Save size={10} />
                <span>Clean</span>
              </span>
            ) : (
              <span className="px-1 font-mono text-muted-foreground/75">
                Unsaved
              </span>
            )}

            <div className="flex items-center gap-2 font-mono tabular-nums text-muted-foreground">
              {totalBranches > 0 && (
                <span className="inline-flex items-center gap-0.5 text-amber-400/90">
                  <GitBranch size={10} />
                  <span>{totalBranches}</span>
                </span>
              )}
              <span>
                {historyIndex + 1}/{history.length}
              </span>
            </div>
          </div>
        </TabsPanel>

        <TabsPanel
          value="snapshots"
          className="flex min-h-0 flex-1 flex-col data-[hidden]:hidden"
        >
          <HistorySnapshotsTab
            snapshots={snapshots}
            comparingSnapshotId={comparingSnapshotId}
            currentActionLabel={currentActionLabel}
            touch={isTouch}
            onCreateSnapshot={(opts) => onCreateSnapshot(opts)}
            onRestoreSnapshot={onRestoreSnapshot}
            onPreviewSnapshot={onPreviewSnapshot}
            onRenameSnapshot={onRenameSnapshot}
            onDeleteSnapshot={onDeleteSnapshot}
          />
        </TabsPanel>
      </Tabs>
    </div>
  );
};
