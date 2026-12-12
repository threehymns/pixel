import { announce, createChange, definePrimitive } from '@ui-sdk/core';
import {
  chordFromKeyboardEvent,
  formatChordForDisplay,
  normalizeChord,
} from './keymap';

export type ShortcutRecorderReason =
  | 'capture'
  | 'clear'
  | 'reset'
  | 'programmatic';

export interface ShortcutRecorderOptions {
  value?: string | null;
  defaultValue?: string | null;
  defaultBinding?: string | null;
  commandLabel?: string;
  conflictLabel?: string | null;
  isMac?: boolean;
  disabled?: boolean;
  onValueChange?: (
    value: string | null,
    details: { reason: ShortcutRecorderReason; event?: Event }
  ) => void;
  onRecordingChange?: (recording: boolean) => void;
}

export interface ShortcutRecorderState {
  value: string | null;
  recording: boolean;
  disabled: boolean;
  conflict: boolean;
  customized: boolean;
  commandLabel: string;
  isMac: boolean;
}

export interface ShortcutRecorderRootState {
  value: string | null;
  recording: boolean;
  disabled: boolean;
  conflict: boolean;
  customized: boolean;
  empty: boolean;
}

export interface ShortcutRecorderTriggerState {
  value: string | null;
  recording: boolean;
  disabled: boolean;
  conflict: boolean;
  customized: boolean;
  empty: boolean;
}

function normalizeNullable(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const normalized = normalizeChord(raw);
  return normalized || null;
}

function isCustomized(
  value: string | null,
  defaultBinding: string | null | undefined
): boolean {
  const normVal = normalizeNullable(value);
  const normDef = normalizeNullable(defaultBinding);
  return normVal !== normDef;
}

export const shortcutRecorder = definePrimitive({
  name: 'shortcut-recorder',

  options: {
    value: 'string',
    defaultValue: 'string',
    defaultBinding: 'string',
    commandLabel: 'string',
    conflictLabel: 'string',
    isMac: 'boolean',
    disabled: 'boolean',
    onValueChange: 'callback',
    onRecordingChange: 'callback',
  },

  state: (options: ShortcutRecorderOptions): ShortcutRecorderState => {
    const value = normalizeNullable(options.value ?? options.defaultValue);
    return {
      value,
      recording: false,
      disabled: Boolean(options.disabled),
      conflict: Boolean(options.conflictLabel),
      customized: isCustomized(value, options.defaultBinding),
      commandLabel: options.commandLabel || 'command',
      isMac: Boolean(options.isMac),
    };
  },

  sync: (options: ShortcutRecorderOptions) => {
    const patch: Partial<ShortcutRecorderState> = {
      disabled: Boolean(options.disabled),
      conflict: Boolean(options.conflictLabel),
      commandLabel: options.commandLabel || 'command',
      isMac: Boolean(options.isMac),
    };
    if (options.value !== undefined) {
      const normalized = normalizeNullable(options.value);
      patch.value = normalized;
      patch.customized = isCustomized(normalized, options.defaultBinding);
    }
    return patch;
  },

  api(context) {
    const change = createChange<ShortcutRecorderOptions, ShortcutRecorderState>(context);

    function setRecording(next: boolean) {
      const current = context.store.get();
      if (current.recording === next) return;
      context.store.set({ recording: next });
      context.options().onRecordingChange?.(next);
    }

    function commit(
      next: string | null,
      reason: ShortcutRecorderReason,
      event?: Event
    ): boolean {
      if (context.options().disabled) return false;
      const normalized = normalizeNullable(next);
      const changed = change('value', normalized, { reason, event });
      context.store.set({
        customized: isCustomized(context.store.get().value, context.options().defaultBinding),
      });
      setRecording(false);
      return changed;
    }

    function startRecording(): boolean {
      if (context.options().disabled) return false;
      const state = context.store.get();
      setRecording(true);
      announce(
        `Recording shortcut for ${state.commandLabel}. Press a key combination, Escape to cancel, or Backspace to clear.`
      );
      return true;
    }

    function cancelRecording(): boolean {
      if (!context.store.get().recording) return false;
      setRecording(false);
      announce('Shortcut recording cancelled.');
      return true;
    }

    function capture(chord: string, event?: Event): boolean {
      const normalized = normalizeNullable(chord);
      if (!normalized) return false;
      const state = context.store.get();
      const result = commit(normalized, 'capture', event);
      const formatted = formatChordForDisplay(normalized, state.isMac);
      announce(`Shortcut set to ${formatted}.`);
      return result;
    }

    function clear(event?: Event): boolean {
      if (context.options().disabled) return false;
      const result = commit(null, 'clear', event);
      announce('Shortcut cleared.');
      return result;
    }

    function reset(event?: Event): boolean {
      if (context.options().disabled) return false;
      const state = context.store.get();
      const defaultBinding = normalizeNullable(context.options().defaultBinding);
      const result = commit(defaultBinding, 'reset', event);
      announce(
        defaultBinding
          ? `Shortcut reset to ${formatChordForDisplay(defaultBinding, state.isMac)}.`
          : 'Shortcut reset to unbound.'
      );
      return result;
    }

    return {
      startRecording,
      cancelRecording,
      capture,
      clear,
      reset,
      isRecording: () => context.store.get().recording,
      isDisabled: () => context.store.get().disabled,
      getState: () => context.store.get(),
    };
  },

  slots: (slot) => ({
    root: slot<{}, ShortcutRecorderRootState>({
      keys: {
        none: 'Trigger button handles shortcut recording keys.',
      },
      state: (state) => ({
        value: state.value,
        recording: state.recording,
        disabled: state.disabled,
        conflict: state.conflict,
        customized: state.customized,
        empty: state.value === null,
      }),
      attrs: (state) => ({
        'data-recording': state.recording ? '' : undefined,
        'data-shortcut-recorder-active': state.recording ? '' : undefined,
        'data-conflict': state.conflict ? '' : undefined,
        'data-customized': state.customized ? '' : undefined,
        'data-empty': state.value === null ? '' : undefined,
        'data-disabled': state.disabled ? '' : undefined,
      }),
    }),

    trigger: slot<{}, ShortcutRecorderTriggerState>({
      role: 'button',
      focus: 'native',
      state: (state) => ({
        value: state.value,
        recording: state.recording,
        disabled: state.disabled,
        conflict: state.conflict,
        customized: state.customized,
        empty: state.value === null,
      }),
      attrs: (state) => {
        const formatted = state.value
          ? formatChordForDisplay(state.value, state.isMac)
          : 'Unbound';
        return {
          type: 'button',
          disabled: state.disabled ? '' : undefined,
          'aria-pressed': state.recording ? 'true' : 'false',
          'aria-label': state.recording
            ? `Recording shortcut for ${state.commandLabel}. Press a key combination or Escape to cancel.`
            : `${state.commandLabel} shortcut: ${formatted}. Press Enter to record.`,
          'data-recording': state.recording ? '' : undefined,
          'data-conflict': state.conflict ? '' : undefined,
          'data-customized': state.customized ? '' : undefined,
          'data-empty': state.value === null ? '' : undefined,
          'data-disabled': state.disabled ? '' : undefined,
        };
      },
      press: ({ api }) => {
        const state = api.getState();
        if (state.disabled) return;
        if (state.recording) {
          api.cancelRecording();
        } else {
          api.startRecording();
        }
      },
      on: {
        keydown(event, { api }) {
          const state = api.getState();
          if (state.disabled) return;

          if (!state.recording) {
            if (
              (event.key === 'Backspace' || event.key === 'Delete') &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.altKey &&
              !event.shiftKey &&
              state.value !== null
            ) {
              event.preventDefault();
              api.clear(event);
            }
            return;
          }

          // While recording, stop propagation so enclosing Dialog stays open on Escape.
          event.preventDefault();
          event.stopPropagation();

          if (
            event.key === 'Escape' &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            !event.shiftKey
          ) {
            api.cancelRecording();
            return;
          }

          if (
            (event.key === 'Backspace' || event.key === 'Delete') &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            !event.shiftKey
          ) {
            api.clear(event);
            return;
          }

          const captured = chordFromKeyboardEvent(event, state.isMac);
          if (captured) {
            api.capture(captured, event);
          }
        },
        blur(_event, { api }) {
          if (api.isRecording()) {
            api.cancelRecording();
          }
        },
      },
    }),

    clear: slot({
      role: 'button',
      focus: 'native',
      attrs: (state) => {
        const disabled = state.disabled || state.value === null;
        return {
          type: 'button',
          disabled: disabled ? '' : undefined,
          'aria-label': `Clear shortcut for ${state.commandLabel}`,
          'data-disabled': disabled ? '' : undefined,
        };
      },
      press: ({ api }, event) => {
        const state = api.getState();
        if (state.disabled || state.value === null) return;
        api.clear(event);
      },
    }),

    reset: slot({
      role: 'button',
      focus: 'native',
      attrs: (state) => {
        const disabled = state.disabled || !state.customized;
        return {
          type: 'button',
          disabled: disabled ? '' : undefined,
          'aria-label': `Reset shortcut for ${state.commandLabel} to default`,
          'data-disabled': disabled ? '' : undefined,
        };
      },
      press: ({ api }, event) => {
        const state = api.getState();
        if (state.disabled || !state.customized) return;
        api.reset(event);
      },
    }),
  }),

  agent: {
    actions: ['startRecording', 'cancelRecording', 'capture', 'clear', 'reset'],
  },
});
