import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { checkServer, partAttrs, partState } from '@ui-sdk/core/testing';
import type { Command } from '../../types';
import {
  chordFromKeyboardEvent,
  chordToAriaKeyshortcuts,
  clearCommandShortcut,
  clearRecentCommands,
  createSpringLoadedMachine,
  exportKeymapJson,
  findShortcutConflicts,
  formatChordForDisplay,
  getKeymapSnapshot,
  getLastExecutedCommandId,
  getRecentCommandIds,
  matchesKeyboardEvent,
  normalizeChord,
  parseImportedKeymapJson,
  recordCommandExecution,
  replaceConflictingShortcut,
  resetAllShortcuts,
  resetCommandShortcut,
  resolveCommandChords,
  setCommandShortcut,
  setKeymapPreset,
  swapCommandShortcuts,
} from './keymap';
import { shortcutRecorder } from './shortcut-recorder';
import { ShortcutRecorderControl } from './ShortcutRecorderControl';
import { KeyboardShortcutsDialog } from './KeyboardShortcutsDialog';
import { CommandPalette } from '../CommandPalette';
import { Menubar } from '../Menubar';
import {
  hasOpenOverlay,
  isInteractiveWidgetTarget,
  isTextEditingTarget,
} from '../../hooks/useKeyboard';

(globalThis as Record<string, unknown>).__UI_SDK_STRICT__ = true;

function makeKeyEvent(
  overrides: Partial<
    Pick<
      KeyboardEvent,
      'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'keyCode'
    >
  >
) {
  return {
    key: '',
    code: '',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    keyCode: 0,
    ...overrides,
  };
}

function makeSampleCommands(): Command[] {
  return [
    {
      id: 'file.save',
      label: 'Save Project',
      category: 'File',
      canonicalShortcut: 'mod+s',
      hotkey: 'Ctrl+S',
      keys: ['mod+s'],
      defaultKeys: ['mod+s'],
      keywords: ['write', 'store'],
      perform: () => {},
    },
    {
      id: 'edit.undo',
      label: 'Undo',
      category: 'Edit',
      canonicalShortcut: 'mod+z',
      hotkey: 'Ctrl+Z',
      keys: ['mod+z'],
      defaultKeys: ['mod+z'],
      perform: () => {},
    },
    {
      id: 'edit.redo',
      label: 'Redo',
      category: 'Edit',
      canonicalShortcut: 'mod+y',
      hotkey: 'Ctrl+Y',
      keys: ['mod+y', 'mod+shift+z'],
      defaultKeys: ['mod+y', 'mod+shift+z'],
      perform: () => {},
    },
    {
      id: 'tool.pencil',
      label: 'Pencil Tool',
      category: 'Tools',
      canonicalShortcut: 'b',
      hotkey: 'B',
      keys: ['b'],
      defaultKeys: ['b'],
      springLoadTool: 'pencil',
      perform: () => {},
    },
    {
      id: 'tool.eraser',
      label: 'Eraser Tool',
      category: 'Tools',
      canonicalShortcut: 'e',
      hotkey: 'E',
      keys: ['e'],
      defaultKeys: ['e'],
      springLoadTool: 'eraser',
      perform: () => {},
    },
    {
      id: 'view.grid',
      label: 'Pixel Grid',
      category: 'View',
      canonicalShortcut: 'shift+g',
      hotkey: 'Shift+G',
      keys: ['shift+g'],
      defaultKeys: ['shift+g'],
      checked: true,
      perform: () => {},
    },
    {
      id: 'app.keyboardShortcuts',
      label: 'Keyboard Shortcuts...',
      category: 'Edit',
      canonicalShortcut: 'mod+/',
      hotkey: 'Ctrl+/',
      keys: ['mod+/'],
      defaultKeys: ['mod+/'],
      perform: () => {},
    },
    {
      id: 'app.commandPalette',
      label: 'Command Palette',
      category: 'View',
      canonicalShortcut: 'mod+k',
      hotkey: 'Ctrl+K',
      keys: ['mod+k', 'f1'],
      defaultKeys: ['mod+k', 'f1'],
      perform: () => {},
    },
  ];
}

test('keymap matching handles macOS Option composed keys, non-Latin layouts, Shift+symbols, and IME guard', () => {
  // macOS Option+T produces '†' with physical code KeyT
  assert.equal(
    matchesKeyboardEvent(
      makeKeyEvent({ key: '†', code: 'KeyT', altKey: true }),
      ['alt+t'],
      true
    ),
    true
  );

  // macOS Option+N produces 'Dead' with physical code KeyN
  assert.equal(
    matchesKeyboardEvent(
      makeKeyEvent({ key: 'Dead', code: 'KeyN', altKey: true }),
      ['alt+n'],
      true
    ),
    true
  );

  // Non-Latin Cyrillic layout pressing Ctrl+Z (e.key === 'я', e.code === 'KeyZ')
  assert.equal(
    matchesKeyboardEvent(
      makeKeyEvent({ key: 'я', code: 'KeyZ', ctrlKey: true }),
      ['mod+z'],
      false
    ),
    true
  );

  // Shift+BracketRight produces '}'
  assert.equal(
    matchesKeyboardEvent(
      makeKeyEvent({ key: '}', code: 'BracketRight', shiftKey: true, metaKey: true }),
      ['mod+shift+]'],
      true
    ),
    true
  );

  // mod matches Meta on Mac, Ctrl on non-Mac
  assert.equal(
    matchesKeyboardEvent(makeKeyEvent({ key: 's', code: 'KeyS', metaKey: true }), ['mod+s'], true),
    true
  );
  assert.equal(
    matchesKeyboardEvent(makeKeyEvent({ key: 's', code: 'KeyS', ctrlKey: true }), ['mod+s'], true),
    false
  );
  assert.equal(
    matchesKeyboardEvent(makeKeyEvent({ key: 's', code: 'KeyS', ctrlKey: true }), ['mod+s'], false),
    true
  );

  // IME composition must never match
  assert.equal(
    matchesKeyboardEvent(
      makeKeyEvent({ key: 'b', code: 'KeyB', isComposing: true }),
      ['b'],
      false
    ),
    false
  );
  assert.equal(
    matchesKeyboardEvent(
      makeKeyEvent({ key: 'b', code: 'KeyB', keyCode: 229 }),
      ['b'],
      false
    ),
    false
  );

  // chordFromKeyboardEvent ignores bare modifiers and normalizes chords
  assert.equal(chordFromKeyboardEvent(makeKeyEvent({ key: 'Shift', shiftKey: true }), false), null);
  assert.equal(
    chordFromKeyboardEvent(
      makeKeyEvent({ key: '†', code: 'KeyT', altKey: true }),
      true
    ),
    'alt+t'
  );
  assert.equal(normalizeChord('Control+Shift+Z'), 'ctrl+shift+z');
  assert.equal(normalizeChord('mod+Shift+}'), 'mod+shift+]');
});

test('formatChordForDisplay and ariaKeyshortcuts produce platform-aware labels', () => {
  assert.equal(formatChordForDisplay('mod+s', false), '\u2066Ctrl+S\u2069');
  assert.equal(formatChordForDisplay('mod+s', true), '\u2066⌘S\u2069');
  assert.equal(formatChordForDisplay('alt+t', true), '\u2066⌥T\u2069');
  assert.equal(formatChordForDisplay('delete', false), '\u2066Del\u2069');
  assert.equal(chordToAriaKeyshortcuts('mod+s', false), 'Control+S');
  assert.equal(chordToAriaKeyshortcuts('mod+s', true), 'Meta+S');
});

test('keymap presets, conflict detection, swap/replace, and JSON import/export work cleanly', () => {
  resetAllShortcuts(true);

  const psSnapshot = { preset: 'photoshop' as const, overrides: {} };
  assert.deepEqual(resolveCommandChords('tool.select.lasso', ['q'], psSnapshot), ['l']);
  assert.deepEqual(resolveCommandChords('layer.mergeDown', ['mod+m'], psSnapshot), ['mod+e']);

  const aseSnapshot = { preset: 'aseprite' as const, overrides: {} };
  assert.deepEqual(resolveCommandChords('view.onion', ['alt+o'], aseSnapshot), ['f3']);
  assert.deepEqual(resolveCommandChords('frame.duplicate', ['alt+d'], aseSnapshot), ['alt+b']);

  setKeymapPreset('default');
  setCommandShortcut('tool.eraser', ['b']);
  const conflicts = findShortcutConflicts([
    { id: 'tool.pencil', chords: resolveCommandChords('tool.pencil', ['b'], getKeymapSnapshot()) },
    { id: 'tool.eraser', chords: resolveCommandChords('tool.eraser', ['e'], getKeymapSnapshot()) },
  ]);
  assert.deepEqual(conflicts.get('b'), ['tool.pencil', 'tool.eraser']);

  swapCommandShortcuts('tool.eraser', 'b', 'tool.pencil', ['e']);
  assert.deepEqual(resolveCommandChords('tool.eraser', ['e'], getKeymapSnapshot()), ['b']);
  assert.deepEqual(resolveCommandChords('tool.pencil', ['b'], getKeymapSnapshot()), ['e']);

  replaceConflictingShortcut('tool.pencil', 'b', ['tool.eraser']);
  assert.deepEqual(resolveCommandChords('tool.pencil', ['b'], getKeymapSnapshot()), ['b']);
  assert.deepEqual(resolveCommandChords('tool.eraser', ['e'], getKeymapSnapshot()), []);

  clearCommandShortcut('tool.pencil');
  assert.deepEqual(resolveCommandChords('tool.pencil', ['b'], getKeymapSnapshot()), []);

  resetCommandShortcut('tool.pencil');
  assert.deepEqual(resolveCommandChords('tool.pencil', ['b'], getKeymapSnapshot()), ['b']);

  const exported = exportKeymapJson(getKeymapSnapshot());
  const parsed = parseImportedKeymapJson(exported);
  assert.equal(parsed.preset, 'default');
  assert.deepEqual(parsed.overrides['tool.eraser'], []);

  assert.throws(() => parseImportedKeymapJson('not-json'), /Invalid JSON/);

  resetAllShortcuts(true);
});

test('spring-loaded tool machine distinguishes quick tap from hold-and-release', () => {
  const machine = createSpringLoadedMachine(220);

  // Pressing active tool is a no-op
  assert.equal(machine.begin('KeyB', 'tool.pencil', 'pencil', 'pencil', 1000), null);

  // Quick tap (< 220ms) stays on new tool
  assert.ok(machine.begin('KeyE', 'tool.eraser', 'pencil', 'eraser', 1000));
  assert.deepEqual(machine.end('KeyE', 1120), { shouldRevert: false, revertTo: null });

  // Hold (>= 220ms) springs back to previous tool
  assert.ok(machine.begin('KeyE', 'tool.eraser', 'pencil', 'eraser', 2000));
  assert.deepEqual(machine.end('KeyE', 2350), { shouldRevert: true, revertTo: 'pencil' });

  // Blur during hold cleanly reverts
  assert.ok(machine.begin('KeyV', 'tool.move', 'pencil', 'move', 3000));
  assert.deepEqual(machine.cancel(3400), { shouldRevert: true, revertTo: 'pencil' });
});

test('recent command store tracks MRU and ignores meta-commands', () => {
  clearRecentCommands();
  recordCommandExecution('app.commandPalette');
  recordCommandExecution('app.repeatLastCommand');
  assert.equal(getLastExecutedCommandId(), null);

  recordCommandExecution('edit.flipH');
  recordCommandExecution('layer.mergeDown');
  recordCommandExecution('edit.flipH');
  assert.deepEqual(getRecentCommandIds(), ['edit.flipH', 'layer.mergeDown']);
  assert.equal(getLastExecutedCommandId(), 'edit.flipH');
  clearRecentCommands();
});

test('keyboard focus target and overlay guards protect inputs, widgets, and open modals', () => {
  assert.equal(isTextEditingTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget), true);
  assert.equal(
    isTextEditingTarget({ tagName: 'INPUT', type: 'text' } as unknown as EventTarget),
    true
  );
  assert.equal(
    isTextEditingTarget({ tagName: 'INPUT', type: 'range' } as unknown as EventTarget),
    false
  );
  assert.equal(
    isTextEditingTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget),
    true
  );

  assert.equal(
    isInteractiveWidgetTarget({ tagName: 'INPUT', type: 'range' } as unknown as EventTarget),
    true
  );
  assert.equal(
    isInteractiveWidgetTarget({
      tagName: 'DIV',
      closest: (sel: string) => (sel.includes('[role="slider"]') ? {} : null),
    } as unknown as EventTarget),
    true
  );

  assert.equal(
    hasOpenOverlay({
      querySelector: (sel: string) => (sel.includes('[role="dialog"]') ? {} : null),
    } as unknown as Document),
    true
  );
  assert.equal(
    hasOpenOverlay({
      querySelector: () => null,
    } as unknown as Document),
    false
  );
});

test('shortcutRecorder primitive supports recording, capture, cancel, clear, reset, disabled, and agent contract', () => {
  const changes: Array<{ value: string | null; reason: string }> = [];
  const recordings: boolean[] = [];

  const instance = shortcutRecorder({
    id: 'test-shortcut-recorder',
    defaultValue: 'mod+s',
    defaultBinding: 'mod+s',
    commandLabel: 'Save Project',
    isMac: false,
    onValueChange: (value, details) => changes.push({ value, reason: details.reason }),
    onRecordingChange: (recording) => recordings.push(recording),
  });

  try {
    assert.equal(instance.get().value, 'mod+s');
    assert.equal(instance.get().customized, false);

    assert.equal(instance.api.startRecording(), true);
    assert.equal(instance.api.isRecording(), true);
    const rootRecordingAttrs = partAttrs(instance.part('root', {}));
    assert.equal(rootRecordingAttrs['data-recording'], '');
    assert.equal(rootRecordingAttrs['data-shortcut-recorder-active'], '');

    assert.equal(instance.api.cancelRecording(), true);
    assert.equal(instance.api.isRecording(), false);
    assert.equal(instance.get().value, 'mod+s');

    assert.equal(instance.api.startRecording(), true);
    assert.equal(instance.api.capture('mod+shift+s'), true);
    assert.equal(instance.get().value, 'mod+shift+s');
    assert.equal(instance.get().customized, true);
    assert.equal(instance.api.isRecording(), false);
    assert.deepEqual(changes.at(-1), { value: 'mod+shift+s', reason: 'capture' });

    const rootCustomizedState = partState(instance.part('root', {})) as {
      customized: boolean;
      empty: boolean;
    };
    assert.equal(rootCustomizedState.customized, true);
    assert.equal(rootCustomizedState.empty, false);

    assert.equal(instance.api.clear(), true);
    assert.equal(instance.get().value, null);
    assert.equal(partAttrs(instance.part('root', {}))['data-empty'], '');

    assert.equal(instance.api.reset(), true);
    assert.equal(instance.get().value, 'mod+s');
    assert.equal(instance.get().customized, false);
    assert.deepEqual(changes.at(-1), { value: 'mod+s', reason: 'reset' });
    assert.deepEqual(recordings, [true, false, true, false]);
  } finally {
    instance.destroy();
  }

  const disabledInstance = shortcutRecorder({
    id: 'test-shortcut-recorder-disabled',
    defaultValue: 'b',
    defaultBinding: 'b',
    commandLabel: 'Pencil',
    disabled: true,
  });
  try {
    assert.equal(disabledInstance.api.startRecording(), false);
    assert.equal(disabledInstance.api.capture('e'), false);
    assert.equal(disabledInstance.api.clear(), false);
    assert.equal(disabledInstance.get().value, 'b');
  } finally {
    disabledInstance.destroy();
  }
});

test('shortcutRecorder passes @ui-sdk/core checkServer contract', () => {
  const html = checkServer(
    shortcutRecorder,
    {
      defaultValue: 'mod+z',
      defaultBinding: 'mod+z',
      commandLabel: 'Undo',
      isMac: false,
    },
    `<root>
      <trigger></trigger>
      <clear></clear>
      <reset></reset>
    </root>`
  );
  assert.ok(html.includes('role="button"'));
  assert.ok(html.includes('aria-pressed="false"'));
  assert.ok(html.includes('Clear shortcut for Undo'));
});

test('ShortcutRecorderControl, Menubar, CommandPalette, and KeyboardShortcutsDialog SSR cleanly', () => {
  const commands = makeSampleCommands();

  const recorderHtml = renderToStaticMarkup(
    React.createElement(ShortcutRecorderControl, {
      value: 'mod+z',
      defaultBinding: 'mod+z',
      commandLabel: 'Undo',
      isMac: false,
      onValueChange: () => {},
    })
  );
  assert.ok(recorderHtml.includes('data-slot="shortcut-recorder"'));
  assert.ok(recorderHtml.includes('Ctrl+Z'));
  assert.ok(recorderHtml.includes('Clear shortcut for Undo'));

  const menubarHtml = renderToStaticMarkup(
    React.createElement(Menubar, { commands })
  );
  assert.ok(menubarHtml.includes('role="menubar"'));
  assert.ok(menubarHtml.includes('Application menu'));
  assert.ok(menubarHtml.includes('File'));
  assert.ok(menubarHtml.includes('Edit'));
  assert.ok(menubarHtml.includes('Sprite'));

  const paletteHtml = renderToStaticMarkup(
    React.createElement(CommandPalette, {
      isOpen: true,
      onClose: () => {},
      commands,
      context: {
        layers: [
          {
            id: 'l1',
            name: 'Background',
            visible: true,
            locked: false,
            opacity: 100,
            blendMode: 'normal',
          },
        ],
        activeLayerId: 'l1',
        onSelectLayer: () => {},
        framesCount: 2,
        activeFrameIndex: 0,
        onSelectFrame: () => {},
        onOpenShortcutsDialog: () => {},
      },
    })
  );
  assert.ok(paletteHtml.includes('Search commands'));
  assert.ok(paletteHtml.includes('Jump to Layer'));
  assert.ok(paletteHtml.includes('Jump to Frame or Tag'));
  assert.ok(paletteHtml.includes('Save Project'));

  const shortcutsHtml = renderToStaticMarkup(
    React.createElement(KeyboardShortcutsDialog, {
      isOpen: true,
      onClose: () => {},
      commands,
    })
  );
  assert.ok(shortcutsHtml.includes('Keyboard Shortcuts'));
  assert.ok(shortcutsHtml.includes('Search commands or shortcuts'));
  assert.ok(shortcutsHtml.includes('Spring-Loaded Tool'));
});
