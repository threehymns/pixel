import React from "react";
import type { HistorySettings } from "../../types";
import {
  formatHistoryBytes,
  HISTORY_LIMIT_OPTIONS,
  MAX_HISTORY_BYTES,
} from "./historyUtils";
import { Button, IconButton } from "../ui/button";
import {
  Meter,
  MeterIndicator,
  MeterLabel,
  MeterTrack,
  MeterValue,
} from "../ui/meter";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "../ui/popover";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "../ui/segmented-control";
import { Separator } from "../ui/separator";
import { Switch } from "../ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { Save, Scissors, Settings, Trash2 } from "../Icons";

interface HistorySettingsPopoverProps {
  settings: HistorySettings;
  historyBytes: number;
  stepCount: number;
  redoCount: number;
  branchCount: number;
  canJumpToSaved: boolean;
  touch: boolean;
  onUpdateSettings: (patch: Partial<HistorySettings>) => void;
  onJumpToLastSaved: () => void;
  onRequestPurgeFuture: () => void;
  onRequestClearHistory: () => void;
}

export const HistorySettingsPopover: React.FC<HistorySettingsPopoverProps> = ({
  settings,
  historyBytes,
  stepCount,
  redoCount,
  branchCount,
  canJumpToSaved,
  touch,
  onUpdateSettings,
  onJumpToLastSaved,
  onRequestPurgeFuture,
  onRequestClearHistory,
}) => {
  const limitValue = String(settings.maxEntries);

  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <IconButton
                  size={touch ? "touch" : "xs"}
                  variant="ghost"
                  aria-label="History settings"
                />
              }
            />
          }
        >
          <Settings size={13} />
        </TooltipTrigger>
        <TooltipContent side="bottom">History settings & memory</TooltipContent>
      </Tooltip>

      <PopoverContent align="end" className="w-72 p-3">
        <div className="mb-2.5">
          <PopoverTitle>History Settings</PopoverTitle>
          <PopoverDescription className="mt-0.5">
            Configure undo depth, branching, and memory usage.
          </PopoverDescription>
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-foreground">
                Keep alternate futures
              </div>
              <p className="text-[10px] leading-snug text-muted-foreground">
                Archive undone steps as branches when editing from an earlier step.
              </p>
            </div>
            <Switch
              aria-label="Keep alternate futures"
              checked={settings.branchingEnabled}
              onCheckedChange={(checked) =>
                onUpdateSettings({ branchingEnabled: checked })
              }
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">Undo step limit</span>
              <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                {stepCount} / {settings.maxEntries}
              </span>
            </div>
            <SegmentedControl
              aria-label="Undo step limit"
              value={
                HISTORY_LIMIT_OPTIONS.includes(settings.maxEntries as 50 | 100 | 250 | 500)
                  ? limitValue
                  : "250"
              }
              onValueChange={(val) =>
                onUpdateSettings({ maxEntries: Number(val) })
              }
            >
              <SegmentedControlIndicator />
              {HISTORY_LIMIT_OPTIONS.map((opt) => (
                <SegmentedControlItem
                  key={opt}
                  value={String(opt)}
                  className="font-mono text-[11px] tabular-nums px-1.5"
                >
                  {opt}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          </div>

          <Meter
            value={Math.min(historyBytes, MAX_HISTORY_BYTES)}
            min={0}
            max={MAX_HISTORY_BYTES}
            low={MAX_HISTORY_BYTES * 0.6}
            high={MAX_HISTORY_BYTES * 0.85}
            optimum={0}
          >
            <div className="flex items-center justify-between gap-2">
              <MeterLabel>History memory</MeterLabel>
              <MeterValue>
                {formatHistoryBytes(historyBytes)} / 512 MB
              </MeterValue>
            </div>
            <MeterTrack>
              <MeterIndicator />
            </MeterTrack>
          </Meter>

          {branchCount > 0 && (
            <div className="text-[10px] font-mono tabular-nums text-amber-400/90">
              {branchCount} alternate {branchCount === 1 ? "future" : "futures"} archived in stack
            </div>
          )}

          <Separator />

          <div className="flex flex-col gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={!canJumpToSaved}
              onClick={onJumpToLastSaved}
              className="w-full justify-start"
            >
              <Save size={12} />
              <span>Jump to Last Saved State</span>
            </Button>

            <Button
              variant="secondary"
              size="sm"
              disabled={redoCount === 0}
              onClick={onRequestPurgeFuture}
              className="w-full justify-start"
            >
              <Scissors size={12} />
              <span>Purge {redoCount} Undone Step{redoCount === 1 ? "" : "s"}</span>
            </Button>

            <Button
              variant="destructive"
              size="sm"
              disabled={stepCount <= 1}
              onClick={onRequestClearHistory}
              className="w-full justify-start"
            >
              <Trash2 size={12} />
              <span>Clear History Stack</span>
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};
