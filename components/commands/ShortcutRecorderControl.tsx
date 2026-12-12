import React from 'react';
import { RotateCcw, X } from '../Icons';
import { formatChordForDisplay } from './keymap';
import {
  ShortcutRecorder,
  ShortcutRecorderClear,
  ShortcutRecorderReset,
  ShortcutRecorderTrigger,
  type ShortcutRecorderReason,
} from './shortcut-recorder-react';
import { cn } from '../../lib/utils';

export interface ShortcutRecorderControlProps {
  value: string | null;
  defaultBinding: string | null;
  commandLabel: string;
  conflictLabel?: string | null;
  isMac: boolean;
  disabled?: boolean;
  onValueChange: (
    next: string | null,
    details: { reason: ShortcutRecorderReason; event?: Event }
  ) => void;
  onRecordingChange?: (recording: boolean) => void;
}

export const ShortcutRecorderControl: React.FC<ShortcutRecorderControlProps> = ({
  value,
  defaultBinding,
  commandLabel,
  conflictLabel,
  isMac,
  disabled,
  onValueChange,
  onRecordingChange,
}) => {
  const formatted = value ? formatChordForDisplay(value, isMac) : '';

  return (
    <ShortcutRecorder
      value={value}
      defaultBinding={defaultBinding}
      commandLabel={commandLabel}
      conflictLabel={conflictLabel ?? undefined}
      isMac={isMac}
      disabled={disabled}
      onValueChange={onValueChange}
      onRecordingChange={onRecordingChange}
      className="inline-flex items-center gap-1"
    >
      <ShortcutRecorderTrigger
        className={cn(
          'inline-flex h-7 min-w-[7.25rem] items-center justify-center rounded border px-2 font-mono text-[11px] transition-colors outline-none',
          'border-border bg-background text-foreground hover:border-border-strong',
          'focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/40',
          'data-[empty]:font-sans data-[empty]:text-muted-foreground/70 data-[empty]:italic',
          'data-[customized]:border-primary/50 data-[customized]:bg-primary/10 data-[customized]:text-primary',
          'data-[conflict]:border-destructive/70 data-[conflict]:bg-destructive/10 data-[conflict]:text-destructive',
          'data-[recording]:border-primary data-[recording]:bg-primary/20 data-[recording]:text-primary data-[recording]:ring-2 data-[recording]:ring-primary/35 data-[recording]:font-sans data-[recording]:not-italic',
          'data-[disabled]:pointer-events-none data-[disabled]:opacity-40'
        )}
      >
        {(state) =>
          state.recording ? (
            <span className="animate-pulse">Press keys…</span>
          ) : formatted ? (
            <kbd className="font-mono tracking-tight">{formatted}</kbd>
          ) : (
            <span>Unbound</span>
          )
        }
      </ShortcutRecorderTrigger>

      <ShortcutRecorderClear
        title="Unbind shortcut"
        className={cn(
          'inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors',
          'hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          'data-[disabled]:pointer-events-none data-[disabled]:opacity-25'
        )}
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </ShortcutRecorderClear>

      <ShortcutRecorderReset
        title="Reset to default shortcut"
        className={cn(
          'inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors',
          'hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          'data-[disabled]:pointer-events-none data-[disabled]:opacity-25'
        )}
      >
        <RotateCcw className="h-3 w-3" aria-hidden="true" />
      </ShortcutRecorderReset>
    </ShortcutRecorder>
  );
};
