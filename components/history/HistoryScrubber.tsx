import React from "react";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "../ui/slider";
import { cn } from "../../lib/utils";
import type { HistoryEntry } from "../../types";
import { formatRelativeTime } from "./historyUtils";

interface HistoryScrubberProps {
  history: HistoryEntry[];
  historyIndex: number;
  lastSavedHistoryIndex: number;
  onJumpToHistory: (index: number) => void;
  touch?: boolean;
}

export const HistoryScrubber: React.FC<HistoryScrubberProps> = ({
  history,
  historyIndex,
  lastSavedHistoryIndex,
  onJumpToHistory,
  touch = false,
}) => {
  const total = history.length;
  const maxStep = Math.max(1, total - 1);
  const clampedIndex = Math.max(0, Math.min(historyIndex, Math.max(0, total - 1)));
  const disabled = total <= 1;
  const redoCount = Math.max(0, total - 1 - clampedIndex);
  const currentEntry = history[clampedIndex];
  const savedPct =
    total > 1 && lastSavedHistoryIndex >= 0 && lastSavedHistoryIndex < total
      ? (lastSavedHistoryIndex / (total - 1)) * 100
      : null;

  return (
    <div className={cn("border-b border-border/70 bg-muted/20 px-2.5", touch ? "py-2.5" : "py-2")}>
      <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
        <span className="font-mono tabular-nums text-foreground/90 whitespace-nowrap shrink-0">
          Step {total > 0 ? clampedIndex + 1 : 0} / {total}
        </span>
        <span className="truncate text-right text-[10px] font-mono tabular-nums text-muted-foreground">
          {redoCount > 0
            ? `${redoCount} undone`
            : currentEntry
              ? formatRelativeTime(currentEntry.timestamp)
              : "Empty"}
        </span>
      </div>

      <Slider<number>
        value={disabled ? 0 : clampedIndex}
        min={0}
        max={maxStep}
        step={1}
        disabled={disabled}
        onValueChange={(val) => {
          const next = Array.isArray(val) ? val[0] : val;
          if (!disabled && next !== historyIndex) {
            onJumpToHistory(next);
          }
        }}
        className="relative flex w-full items-center"
      >
        <SliderControl className={touch ? "py-2.5" : "py-1"}>
          <SliderTrack className="h-1.5">
            <SliderIndicator />
            {savedPct !== null && (
              <span
                aria-hidden="true"
                title={`Last saved at Step ${lastSavedHistoryIndex + 1}`}
                style={{ left: `${savedPct}%` }}
                className="pointer-events-none absolute top-1/2 h-2.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-400"
              />
            )}
            <SliderThumb
              aria-label="History timeline scrubber"
              className={touch ? "h-4 w-4" : "h-3 w-3"}
            />
          </SliderTrack>
        </SliderControl>
      </Slider>
    </div>
  );
};
