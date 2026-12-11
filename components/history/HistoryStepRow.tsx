import React from "react";
import type { HistoryEntry, ToolType } from "../../types";
import { HistoryListItem } from "./history-list-react";
import { describeHistoryPatch, formatRelativeTime } from "./historyUtils";
import { Button, IconButton } from "../ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "../ui/context-menu";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { cn } from "../../lib/utils";
import {
  BoxSelect,
  Camera,
  Circle,
  Clock,
  Crop,
  Droplets,
  Eraser,
  FilePlus,
  Film,
  FlipHorizontal,
  GitBranch,
  Hand,
  Lasso,
  Layers,
  Minus,
  Move,
  PaintBucket,
  Palette,
  Pencil,
  Pipette,
  Replace,
  RotateCw,
  Save,
  Scissors,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  Zap,
} from "../Icons";

export function getHistoryActionIcon(action: string, tool?: ToolType): React.ReactNode {
  const lower = action.toLowerCase();
  if (lower.includes("snapshot")) return <Camera size={12} />;
  if (tool === "pencil" || lower.includes("draw") || lower.includes("paint")) return <Pencil size={12} />;
  if (tool === "eraser" || lower.includes("erase")) return <Eraser size={12} />;
  if (tool === "bucket" || lower.includes("fill")) return <PaintBucket size={12} />;
  if (tool === "line" || lower.includes("line")) return <Minus size={12} className="-rotate-45" />;
  if (tool === "rect" || tool === "filled-rect" || lower.includes("rect")) return <Square size={12} />;
  if (tool === "ellipse" || tool === "filled-ellipse" || lower.includes("ellipse") || lower.includes("circle")) {
    return <Circle size={12} />;
  }
  if (tool === "move" || lower.includes("move") || lower.includes("transform") || lower.includes("scale")) {
    return <Move size={12} />;
  }
  if (tool === "eyedropper") return <Pipette size={12} />;
  if (tool === "rect-select" || tool === "ellipse-select" || lower.includes("select")) return <BoxSelect size={12} />;
  if (tool === "lasso-select" || tool === "poly-lasso-select") return <Lasso size={12} />;
  if (tool === "magic-wand") return <Wand2 size={12} />;
  if (tool === "smudge") return <Hand size={12} />;
  if (tool === "blur") return <Droplets size={12} />;
  if (tool === "sharpen") return <Zap size={12} />;
  if (tool === "color-replace" || lower.includes("replace")) return <Replace size={12} />;
  if (lower.includes("outline") || lower.includes("stroke")) return <Sparkles size={12} />;
  if (lower.includes("crop") || lower.includes("trim") || lower.includes("resize")) return <Crop size={12} />;
  if (lower.includes("flip")) return <FlipHorizontal size={12} />;
  if (lower.includes("rotate")) return <RotateCw size={12} />;
  if (lower.includes("cut") || lower.includes("clear")) return <Scissors size={12} />;
  if (lower.includes("layer") || lower.includes("merge") || lower.includes("flatten") || lower.includes("group")) {
    return <Layers size={12} />;
  }
  if (lower.includes("frame") || lower.includes("cel") || lower.includes("tween")) return <Film size={12} />;
  if (lower.includes("palette") || lower.includes("color")) return <Palette size={12} />;
  if (lower.includes("new project") || lower.includes("import") || lower.includes("open") || lower.includes("base")) {
    return <FilePlus size={12} />;
  }
  return <Clock size={12} />;
}

interface HistoryStepRowProps {
  entry: HistoryEntry;
  stepIndex: number;
  listIndex: number;
  totalSteps: number;
  isActive: boolean;
  isFuture: boolean;
  isSaved: boolean;
  touch: boolean;
  itemRef?: (el: HTMLDivElement | null) => void;
  onJumpToHistory: (index: number) => void;
  onCreateSnapshotFromStep: (index: number) => void;
  onSwitchBranch: (forkIndex: number, branchId: string) => void;
  onDeleteBranch: (forkIndex: number, branchId: string) => void;
  onPurgeAfterStep: (index: number) => void;
  onRequestClearHistory: () => void;
}

export const HistoryStepRow: React.FC<HistoryStepRowProps> = ({
  entry,
  stepIndex,
  listIndex,
  totalSteps,
  isActive,
  isFuture,
  isSaved,
  touch,
  itemRef,
  onJumpToHistory,
  onCreateSnapshotFromStep,
  onSwitchBranch,
  onDeleteBranch,
  onPurgeAfterStep,
  onRequestClearHistory,
}) => {
  const branches = entry.branches ?? [];
  const branchCount = branches.length;
  const patchDetail = describeHistoryPatch(entry);
  const canPurgeAfter = stepIndex < totalSteps - 1;
  const rowValue = entry.id ?? `step-${stepIndex}`;

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <HistoryListItem
            ref={itemRef}
            value={rowValue}
            stepIndex={stepIndex}
            listIndex={listIndex}
            action={entry.action}
            active={isActive}
            future={isFuture}
            saved={isSaved}
            branchCount={branchCount}
            className={cn(
              "group/step relative flex w-full items-center gap-1.5 border-b border-border/30 px-2 text-left transition-colors select-none outline-none cursor-pointer",
              touch ? "min-h-11 py-2 text-xs" : "min-h-7 py-1 text-[11px]",
              "focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
              isActive
                ? "bg-primary/16 text-foreground"
                : isFuture
                  ? "text-muted-foreground/55 hover:bg-accent/45 hover:text-muted-foreground"
                  : "text-foreground/85 hover:bg-accent/55 hover:text-foreground"
            )}
          />
        }
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-[2px] bg-primary"
          />
        )}

        <span
          className={cn(
            "w-6 shrink-0 text-right font-mono text-[10px] tabular-nums",
            isActive ? "text-primary font-semibold" : "text-muted-foreground/60"
          )}
        >
          {stepIndex + 1}
        </span>

        <span
          className={cn(
            "shrink-0",
            isActive
              ? "text-primary"
              : isFuture
                ? "text-muted-foreground/45"
                : "text-muted-foreground"
          )}
        >
          {getHistoryActionIcon(entry.action, entry.tool)}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={cn(
                "truncate leading-tight",
                isActive && "font-medium text-foreground",
                isFuture && "italic"
              )}
            >
              {entry.action}
            </span>
          </div>
          {patchDetail && (
            <div className="truncate font-mono text-[9px] tabular-nums text-muted-foreground/65 leading-tight">
              {patchDetail}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {isSaved && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span
                    aria-label={`Step ${stepIndex + 1} matches last saved file`}
                    className="inline-flex h-4 w-4 items-center justify-center text-emerald-400"
                  />
                }
              >
                <Save size={11} />
              </TooltipTrigger>
              <TooltipContent side="left">Last saved state</TooltipContent>
            </Tooltip>
          )}

          {branchCount > 0 && (
            <Menu>
              <MenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label={`Alternate futures at step ${stepIndex + 1} (${branchCount})`}
                    onClick={(e) => e.stopPropagation()}
                    className="h-5 gap-0.5 px-1 font-mono text-[10px] tabular-nums text-amber-400 hover:bg-amber-500/15 hover:text-amber-300"
                  />
                }
              >
                <GitBranch size={10} />
                <span>{branchCount}</span>
              </MenuTrigger>
              <MenuContent align="end" className="w-60">
                <MenuGroup>
                  <MenuGroupLabel>
                    Alternate Futures from Step #{stepIndex + 1}
                  </MenuGroupLabel>
                  {branches.map((branch, bIdx) => (
                    <MenuItem
                      key={branch.id}
                      onSelect={() => onSwitchBranch(stepIndex, branch.id)}
                      className="justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <GitBranch size={11} className="shrink-0 text-amber-400" />
                          <span className="truncate font-medium">
                            {branch.tipAction}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-muted-foreground">
                          {branch.stepCount} {branch.stepCount === 1 ? "step" : "steps"} ·{" "}
                          {formatRelativeTime(branch.createdAt)}
                          {branch.lastSavedOffset != null ? " · Saved" : ""}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                        #{bIdx + 1}
                      </span>
                    </MenuItem>
                  ))}
                </MenuGroup>
                <MenuSeparator />
                {branches.map((branch, bIdx) => (
                  <MenuItem
                    key={`del-${branch.id}`}
                    destructive
                    onSelect={() => onDeleteBranch(stepIndex, branch.id)}
                  >
                    <Trash2 size={11} />
                    <span className="truncate">
                      Discard Branch #{bIdx + 1} ({branch.tipAction})
                    </span>
                  </MenuItem>
                ))}
              </MenuContent>
            </Menu>
          )}

          <IconButton
            size="xs"
            variant="ghost"
            aria-label={`Snapshot step ${stepIndex + 1}: ${entry.action}`}
            onClick={(e) => {
              e.stopPropagation();
              onCreateSnapshotFromStep(stepIndex);
            }}
            className={cn(
              "h-5 w-5 text-muted-foreground hover:text-foreground",
              touch
                ? "opacity-80"
                : "opacity-0 group-hover/step:opacity-100 group-focus-within/step:opacity-100"
            )}
          >
            <Camera size={11} />
          </IconButton>

          <span className="w-8 shrink-0 text-right font-mono text-[9px] tabular-nums text-muted-foreground/60">
            {formatRelativeTime(entry.timestamp)}
          </span>
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent className="w-56">
        <ContextMenuGroup>
          <ContextMenuLabel>
            Step #{stepIndex + 1} · {entry.action}
          </ContextMenuLabel>
          <ContextMenuItem
            disabled={isActive}
            onSelect={() => onJumpToHistory(stepIndex)}
          >
            <Clock size={12} />
            <span>Jump to This State</span>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => onCreateSnapshotFromStep(stepIndex)}>
            <Camera size={12} />
            <span>Create Snapshot from Step #{stepIndex + 1}</span>
          </ContextMenuItem>
        </ContextMenuGroup>

        {branchCount > 0 && (
          <>
            <ContextMenuSeparator />
            <ContextMenuSub>
              <ContextMenuSubTrigger>
                <GitBranch size={12} className="text-amber-400" />
                <span>Switch Alternate Future ({branchCount})</span>
              </ContextMenuSubTrigger>
              <ContextMenuSubContent className="w-56">
                {branches.map((branch, bIdx) => (
                  <ContextMenuItem
                    key={branch.id}
                    onSelect={() => onSwitchBranch(stepIndex, branch.id)}
                  >
                    <GitBranch size={11} className="shrink-0 text-amber-400" />
                    <span className="truncate flex-1">
                      #{bIdx + 1} {branch.tipAction}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                      {branch.stepCount}s
                    </span>
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
          </>
        )}

        <ContextMenuSeparator />
        <ContextMenuItem
          destructive
          disabled={!canPurgeAfter}
          onSelect={() => onPurgeAfterStep(stepIndex)}
        >
          <Scissors size={12} />
          <span>Purge Future Steps After #{stepIndex + 1}</span>
        </ContextMenuItem>
        <ContextMenuItem
          destructive
          disabled={totalSteps <= 1}
          onSelect={onRequestClearHistory}
        >
          <Trash2 size={12} />
          <span>Clear History</span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
};
