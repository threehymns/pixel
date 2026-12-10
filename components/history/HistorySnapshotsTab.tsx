import React, { useState } from "react";
import type { HistorySnapshot } from "../../types";
import { formatRelativeTime } from "./historyUtils";
import { Button, IconButton } from "../ui/button";
import { ModalShell } from "../ui/dialog";
import { Field, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { Toggle } from "../ui/toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { studioConfirm } from "../ui/alert-dialog";
import { cn } from "../../lib/utils";
import {
  Camera,
  Edit2,
  Eye,
  RotateCcw,
  Trash2,
} from "../Icons";

interface HistorySnapshotsTabProps {
  snapshots: HistorySnapshot[];
  comparingSnapshotId: string | null;
  currentActionLabel: string;
  touch: boolean;
  onCreateSnapshot: (options?: { name?: string; note?: string }) => void;
  onRestoreSnapshot: (snapshotId: string) => void;
  onPreviewSnapshot: (snapshotId: string | null) => void;
  onRenameSnapshot: (snapshotId: string, name: string, note?: string) => void;
  onDeleteSnapshot: (snapshotId: string) => void;
}

export const HistorySnapshotsTab: React.FC<HistorySnapshotsTabProps> = ({
  snapshots,
  comparingSnapshotId,
  currentActionLabel,
  touch,
  onCreateSnapshot,
  onRestoreSnapshot,
  onPreviewSnapshot,
  onRenameSnapshot,
  onDeleteSnapshot,
}) => {
  const [dialogMode, setDialogMode] = useState<
    | { kind: "closed" }
    | { kind: "create" }
    | { kind: "rename"; snapshot: HistorySnapshot }
  >({ kind: "closed" });
  const [draftName, setDraftName] = useState("");
  const [draftNote, setDraftNote] = useState("");

  const openCreateDialog = () => {
    setDraftName(`Snapshot ${snapshots.length + 1}`);
    setDraftNote("");
    setDialogMode({ kind: "create" });
  };

  const openRenameDialog = (snapshot: HistorySnapshot) => {
    setDraftName(snapshot.name);
    setDraftNote(snapshot.note ?? "");
    setDialogMode({ kind: "rename", snapshot });
  };

  const closeDialog = () => setDialogMode({ kind: "closed" });

  const handleSubmitDialog = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) return;
    if (dialogMode.kind === "create") {
      onCreateSnapshot({ name: trimmed, note: draftNote.trim() || undefined });
    } else if (dialogMode.kind === "rename") {
      onRenameSnapshot(dialogMode.snapshot.id, trimmed, draftNote.trim());
    }
    closeDialog();
  };

  const handleDelete = async (snapshot: HistorySnapshot) => {
    const confirmed = await studioConfirm({
      title: `Delete "${snapshot.name}"?`,
      description:
        "This removes the saved checkpoint permanently. Your undo history steps remain untouched.",
      confirmLabel: "Delete Snapshot",
      destructive: true,
      agentConfirm: `Delete history snapshot ${snapshot.name}`,
    });
    if (confirmed) {
      onDeleteSnapshot(snapshot.id);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/20 px-2.5 py-2">
        <Button
          variant="primary"
          size={touch ? "touch" : "sm"}
          onClick={openCreateDialog}
          className="flex-1 whitespace-nowrap"
        >
          <Camera size={12} />
          <span>New Snapshot...</span>
        </Button>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="secondary"
                size={touch ? "touch" : "sm"}
                aria-label="Quick capture snapshot"
                onClick={() => onCreateSnapshot()}
                className="shrink-0 whitespace-nowrap"
              />
            }
          >
            Quick
          </TooltipTrigger>
          <TooltipContent side="bottom">
            Capture "{currentActionLabel}" immediately
          </TooltipContent>
        </Tooltip>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        {snapshots.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center">
            <Camera size={18} className="text-muted-foreground/50" />
            <p className="text-xs font-medium text-foreground/85">
              No snapshots yet
            </p>
            <p className="max-w-[210px] text-[11px] leading-relaxed text-muted-foreground">
              Save named checkpoints to A/B compare ideas or roll back non-destructively at any time.
            </p>
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-border/40">
            {[...snapshots].reverse().map((snap) => {
              const isComparing = comparingSnapshotId === snap.id;
              return (
                <div
                  key={snap.id}
                  data-comparing={isComparing ? "" : undefined}
                  className={cn(
                    "flex flex-col gap-2 p-2.5 transition-colors",
                    isComparing
                      ? "bg-primary/14 ring-1 ring-inset ring-primary/40"
                      : "hover:bg-accent/35"
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded border border-border bg-secondary/70"
                      style={{
                        backgroundImage:
                          "linear-gradient(45deg, rgba(255,255,255,0.06) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.06) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.06) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.06) 75%)",
                        backgroundSize: "8px 8px",
                        backgroundPosition: "0 0, 0 4px, 4px -4px, -4px 0px",
                      }}
                    >
                      {snap.thumbnailDataUrl ? (
                        <img
                          src={snap.thumbnailDataUrl}
                          alt={snap.name}
                          className="h-full w-full object-contain [image-rendering:pixelated]"
                        />
                      ) : (
                        <Camera size={14} className="text-muted-foreground/60" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-medium text-foreground">
                          {snap.name}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                          {formatRelativeTime(snap.createdAt)}
                        </span>
                      </div>
                      {snap.note && (
                        <p className="mt-0.5 line-clamp-2 text-[10px] text-muted-foreground">
                          {snap.note}
                        </p>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] tabular-nums text-muted-foreground/80">
                        <span>
                          {snap.width}×{snap.height}
                        </span>
                        <span>{snap.layerCount}L</span>
                        <span>{snap.frameCount}F</span>
                        <span className="truncate max-w-[110px]">
                          {snap.sourceAction}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <Toggle
                      variant="tint"
                      size={touch ? "touch" : "xs"}
                      pressed={isComparing}
                      onPressedChange={(pressed) =>
                        onPreviewSnapshot(pressed ? snap.id : null)
                      }
                      aria-label={`Compare snapshot ${snap.name} on canvas`}
                      className="flex-1 whitespace-nowrap"
                    >
                      <Eye size={11} />
                      <span>{isComparing ? "Comparing" : "Compare"}</span>
                    </Toggle>

                    <Button
                      variant="secondary"
                      size={touch ? "touch" : "xs"}
                      aria-label={`Restore snapshot ${snap.name}`}
                      onClick={() => onRestoreSnapshot(snap.id)}
                      className="flex-1 whitespace-nowrap"
                    >
                      <RotateCcw size={11} />
                      <span>Restore</span>
                    </Button>

                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <IconButton
                            size={touch ? "touch" : "xs"}
                            variant="ghost"
                            aria-label={`Rename snapshot ${snap.name}`}
                            onClick={() => openRenameDialog(snap)}
                          />
                        }
                      >
                        <Edit2 size={11} />
                      </TooltipTrigger>
                      <TooltipContent side="top">Rename</TooltipContent>
                    </Tooltip>

                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <IconButton
                            size={touch ? "touch" : "xs"}
                            variant="ghost"
                            aria-label={`Delete snapshot ${snap.name}`}
                            onClick={() => handleDelete(snap)}
                            className="hover:text-destructive"
                          />
                        }
                      >
                        <Trash2 size={11} />
                      </TooltipTrigger>
                      <TooltipContent side="top">Delete</TooltipContent>
                    </Tooltip>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </ScrollArea>

      <ModalShell
        open={dialogMode.kind !== "closed"}
        onClose={closeDialog}
        title={
          dialogMode.kind === "rename" ? "Rename Snapshot" : "Create Snapshot"
        }
        subtitle={
          dialogMode.kind === "rename"
            ? "Update this checkpoint label or note"
            : `Capture "${currentActionLabel}" as a named checkpoint`
        }
        maxWidthClassName="max-w-xs"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={closeDialog}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!draftName.trim()}
              onClick={handleSubmitDialog}
            >
              {dialogMode.kind === "rename" ? "Save Name" : "Create Snapshot"}
            </Button>
          </>
        }
      >
        <form onSubmit={handleSubmitDialog} className="flex flex-col gap-3">
          <Field>
            <FieldLabel>Snapshot name</FieldLabel>
            <Input
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder="e.g. Before shading pass"
              autoFocus
            />
          </Field>
          <Field>
            <FieldLabel>Note (optional)</FieldLabel>
            <Input
              value={draftNote}
              onChange={(e) => setDraftNote(e.target.value)}
              placeholder="Palette or lighting notes"
            />
          </Field>
        </form>
      </ModalShell>
    </div>
  );
};
