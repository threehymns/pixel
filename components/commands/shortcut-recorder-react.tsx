'use client';

import { createParts } from '@ui-sdk/react/primitive';
import { shortcutRecorder } from './shortcut-recorder';

const {
  Root: ShortcutRecorder,
  Trigger: ShortcutRecorderTrigger,
  Clear: ShortcutRecorderClear,
  Reset: ShortcutRecorderReset,
} = createParts(shortcutRecorder, {
  root: 'div',
  trigger: 'button',
  clear: 'button',
  reset: 'button',
});

export {
  ShortcutRecorder,
  ShortcutRecorderTrigger,
  ShortcutRecorderClear,
  ShortcutRecorderReset,
  shortcutRecorder,
};

export type {
  ShortcutRecorderOptions,
  ShortcutRecorderReason,
  ShortcutRecorderRootState,
  ShortcutRecorderState,
  ShortcutRecorderTriggerState,
} from './shortcut-recorder';
