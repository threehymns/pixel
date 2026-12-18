import { useEffect, useState, useSyncExternalStore } from 'react';
import { ariaKeyshortcuts, formatShortcut } from '@ui-sdk/react/shortcuts';
import { ToolType } from '../../types';

export type KeymapPresetId = 'default' | 'photoshop' | 'aseprite';

export interface KeymapPresetMeta {
  id: KeymapPresetId;
  name: string;
  description: string;
}

export const KEYMAP_PRESETS: readonly KeymapPresetMeta[] = [
  {
    id: 'default',
    name: 'PixelForge Default',
    description: 'Balanced pixel-art and desktop photo shortcuts.',
  },
  {
    id: 'photoshop',
    name: 'Photoshop / Affinity',
    description: 'L for Lasso, Mod+E Merge Down, Mod+Shift+N New Layer, Mod+Shift+Z Redo.',
  },
  {
    id: 'aseprite',
    name: 'Aseprite',
    description: 'F3 Onion Skin, Shift+T Tiled Mode, Alt+B Duplicate Frame, Mod+\' Grid.',
  },
];

export const KEYMAP_PRESET_OVERRIDES: Record<KeymapPresetId, Record<string, string[]>> = {
  default: {},
  photoshop: {
    'file.new': ['mod+alt+n'],
    'file.close': ['mod+alt+w'],
    'file.exportGif': ['mod+alt+shift+s'],
    'edit.redo': ['mod+shift+z', 'mod+y'],
    'layer.new': ['mod+shift+n'],
    'layer.mergeDown': ['mod+e'],
    'sprite.resize': ['mod+alt+c'],
    'sprite.scale': ['mod+alt+i'],
    'tool.select.lasso': ['l'],
    'tool.line': ['shift+l'],
    'view.grid': ["mod+'"],
    'view.tileGrid': ["mod+alt+'"],
  },
  aseprite: {
    'frame.duplicate': ['alt+b'],
    'view.onion': ['f3'],
    'view.tiled': ['shift+t'],
    'view.grid': ["mod+'"],
    'view.tileGrid': ["mod+alt+'"],
    'edit.redo': ['mod+shift+z', 'mod+y'],
  },
};

export interface KeymapSnapshot {
  preset: KeymapPresetId;
  overrides: Record<string, string[]>;
}

const KEYMAP_STORAGE_KEY = 'pixelforge:keymap:v1';
const RECENT_COMMANDS_STORAGE_KEY = 'pixelforge:recent-commands:v1';
const MAX_RECENT_COMMANDS = 8;

const SHIFTED_KEY_TO_BASE: Record<string, string> = {
  '{': '[',
  '}': ']',
  '+': '=',
  '_': '-',
  ':': ';',
  '"': "'",
  '<': ',',
  '>': '.',
  '?': '/',
  '~': '`',
  '!': '1',
  '@': '2',
  '#': '3',
  '$': '4',
  '%': '5',
  '^': '6',
  '&': '7',
  '*': '8',
  '(': '9',
  ')': '0',
};

const CODE_TO_KEY: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Space: 'space',
  Enter: 'enter',
  NumpadEnter: 'enter',
  Escape: 'escape',
  Tab: 'tab',
  Backspace: 'backspace',
  Delete: 'delete',
  ArrowUp: 'arrowup',
  ArrowDown: 'arrowdown',
  ArrowLeft: 'arrowleft',
  ArrowRight: 'arrowright',
  Home: 'home',
  End: 'end',
  PageUp: 'pageup',
  PageDown: 'pagedown',
};

const MODIFIER_KEYS = new Set([
  'control',
  'ctrl',
  'meta',
  'cmd',
  'command',
  'alt',
  'option',
  'shift',
  'altgraph',
  'os',
  'super',
]);

export function detectIsMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
      ?.platform ??
    navigator.platform ??
    navigator.userAgent ??
    '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

// Keep SSR and first client render consistent before reading navigator platform.
export function useIsMac(): boolean {
  const [isMac, setIsMac] = useState(false);
  useEffect(() => {
    setIsMac(detectIsMac());
  }, []);
  return isMac;
}

export function normalizeMainKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return '';
  if (trimmed === ' ') return 'space';
  if (trimmed in SHIFTED_KEY_TO_BASE) {
    return SHIFTED_KEY_TO_BASE[trimmed];
  }
  const lower = trimmed.toLowerCase();
  if (lower === 'esc') return 'escape';
  if (lower === 'del') return 'delete';
  if (lower === 'spacebar') return 'space';
  if (lower === 'plus') return '=';
  return lower;
}

export function normalizeChord(raw: string): string {
  const input = raw.trim();
  if (!input) return '';

  const parts: string[] = [];
  let buffer = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '+' && buffer.length > 0) {
      parts.push(buffer);
      buffer = '';
    } else {
      buffer += ch;
    }
  }
  if (buffer.length > 0) {
    parts.push(buffer);
  }
  if (parts.length === 0) return '';

  const mainRaw = parts[parts.length - 1];
  const modParts = parts.slice(0, -1).map((p) => p.trim().toLowerCase());

  let hasMod = false;
  let hasCtrl = false;
  let hasMeta = false;
  let hasAlt = false;
  let hasShift = false;

  for (const mod of modParts) {
    if (mod === 'mod') hasMod = true;
    else if (mod === 'ctrl' || mod === 'control') hasCtrl = true;
    else if (mod === 'meta' || mod === 'cmd' || mod === 'command') hasMeta = true;
    else if (mod === 'alt' || mod === 'option') hasAlt = true;
    else if (mod === 'shift') hasShift = true;
  }

  const mainKey = normalizeMainKey(mainRaw);
  if (!mainKey || MODIFIER_KEYS.has(mainKey)) return '';

  const ordered: string[] = [];
  if (hasMod) ordered.push('mod');
  if (hasCtrl && !hasMod) ordered.push('ctrl');
  if (hasMeta && !hasMod) ordered.push('meta');
  if (hasAlt) ordered.push('alt');
  if (hasShift) ordered.push('shift');
  ordered.push(mainKey);
  return ordered.join('+');
}

function keyFromCode(code: string | undefined): string | null {
  if (!code) return null;
  if (code in CODE_TO_KEY) return CODE_TO_KEY[code];
  if (code.startsWith('Key') && code.length === 4) {
    return code[3].toLowerCase();
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code[5];
  }
  if (/^F([1-9]|1[0-2])$/.test(code)) {
    return code.toLowerCase();
  }
  return null;
}

// On macOS, Option+<letter> yields composed characters (e.g. Option+T -> '†', Option+N -> 'Dead'),
// and non-Latin layouts yield non-ASCII keys; fall back to physical KeyboardEvent.code.
export function resolveEventMainKey(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'altKey' | 'shiftKey'>
): string {
  const rawKey = e.key ?? '';
  const lower = rawKey.toLowerCase();
  if (MODIFIER_KEYS.has(lower)) return '';

  const codeKey = keyFromCode(e.code);

  if (e.altKey && codeKey) {
    return codeKey;
  }

  if (
    rawKey === 'Dead' ||
    rawKey === 'Unidentified' ||
    rawKey === 'Process' ||
    (rawKey.length === 1 && rawKey.charCodeAt(0) > 127)
  ) {
    return codeKey ?? '';
  }

  if (e.shiftKey && rawKey in SHIFTED_KEY_TO_BASE) {
    return SHIFTED_KEY_TO_BASE[rawKey];
  }

  const normalized = normalizeMainKey(rawKey);
  if (normalized) return normalized;
  return codeKey ?? '';
}

export function chordFromKeyboardEvent(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'keyCode'>,
  isMac = detectIsMac()
): string | null {
  if (e.isComposing || e.keyCode === 229) return null;
  const mainKey = resolveEventMainKey(e);
  if (!mainKey || MODIFIER_KEYS.has(mainKey)) return null;

  const mods: string[] = [];
  if (isMac) {
    if (e.metaKey) mods.push('mod');
    if (e.ctrlKey) mods.push('ctrl');
  } else {
    if (e.ctrlKey) mods.push('mod');
    if (e.metaKey) mods.push('meta');
  }
  if (e.altKey) mods.push('alt');
  if (e.shiftKey) mods.push('shift');

  mods.push(mainKey);
  return mods.join('+');
}

export interface ParsedChord {
  mod: boolean;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

export function parseChord(raw: string): ParsedChord | null {
  const normalized = normalizeChord(raw);
  if (!normalized) return null;
  const parts = normalized.split('+');
  const key = parts[parts.length - 1];
  const mods = parts.slice(0, -1);
  return {
    mod: mods.includes('mod'),
    ctrl: mods.includes('ctrl'),
    meta: mods.includes('meta'),
    alt: mods.includes('alt'),
    shift: mods.includes('shift'),
    key,
  };
}

export function matchesKeyboardEvent(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'keyCode'>,
  chords: readonly string[],
  isMac = detectIsMac()
): boolean {
  if (e.isComposing || e.keyCode === 229) return false;
  const eventKey = resolveEventMainKey(e);
  if (!eventKey) return false;

  for (const raw of chords) {
    const parsed = parseChord(raw);
    if (!parsed) continue;
    if (parsed.key !== eventKey) continue;

    const reqCtrl = parsed.ctrl || (parsed.mod && !isMac);
    const reqMeta = parsed.meta || (parsed.mod && isMac);

    if (
      e.ctrlKey === reqCtrl &&
      e.metaKey === reqMeta &&
      e.altKey === parsed.alt &&
      e.shiftKey === parsed.shift
    ) {
      return true;
    }
  }
  return false;
}

const SPECIAL_KEY_LABELS: Record<string, string> = {
  backspace: 'Bksp',
  delete: 'Del',
  escape: 'Esc',
  enter: 'Enter',
  tab: 'Tab',
  space: 'Space',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  '=': '+',
};

export function formatChordForDisplay(chord: string | undefined | null, isMac = false): string {
  if (!chord) return '';
  const parsed = parseChord(chord);
  if (!parsed) return chord;

  if (parsed.key in SPECIAL_KEY_LABELS) {
    const tokens: string[] = [];
    if (isMac) {
      if (parsed.ctrl) tokens.push('⌃');
      if (parsed.alt) tokens.push('⌥');
      if (parsed.shift) tokens.push('⇧');
      if (parsed.mod || parsed.meta) tokens.push('⌘');
      tokens.push(SPECIAL_KEY_LABELS[parsed.key]);
      return `\u2066${tokens.join('')}\u2069`;
    }
    if (parsed.mod || parsed.ctrl) tokens.push('Ctrl');
    if (parsed.meta) tokens.push('Meta');
    if (parsed.alt) tokens.push('Alt');
    if (parsed.shift) tokens.push('Shift');
    tokens.push(SPECIAL_KEY_LABELS[parsed.key]);
    return `\u2066${tokens.join('+')}\u2069`;
  }

  return formatShortcut(normalizeChord(chord), isMac);
}

export function chordToAriaKeyshortcuts(
  chord: string | undefined | null,
  isMac = false
): string | undefined {
  if (!chord) return undefined;
  const normalized = normalizeChord(chord);
  if (!normalized) return undefined;
  return ariaKeyshortcuts(normalized, isMac) || undefined;
}

export function resolveCommandChords(
  commandId: string,
  defaultChords: readonly string[] | undefined,
  snapshot: KeymapSnapshot
): string[] {
  if (commandId in snapshot.overrides) {
    return snapshot.overrides[commandId];
  }
  const presetOverrides = KEYMAP_PRESET_OVERRIDES[snapshot.preset];
  if (presetOverrides && commandId in presetOverrides) {
    return presetOverrides[commandId];
  }
  return defaultChords ? defaultChords.map(normalizeChord).filter(Boolean) : [];
}

export function findShortcutConflicts(
  entries: readonly { id: string; chords: readonly string[] }[]
): Map<string, string[]> {
  const byChord = new Map<string, string[]>();
  for (const entry of entries) {
    const seen = new Set<string>();
    for (const raw of entry.chords) {
      const normalized = normalizeChord(raw);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      const list = byChord.get(normalized);
      if (list) {
        list.push(entry.id);
      } else {
        byChord.set(normalized, [entry.id]);
      }
    }
  }
  const conflicts = new Map<string, string[]>();
  for (const [chord, ids] of byChord.entries()) {
    if (ids.length > 1) {
      conflicts.set(chord, ids);
    }
  }
  return conflicts;
}

export function exportKeymapJson(snapshot: KeymapSnapshot): string {
  return JSON.stringify(
    {
      schema: 'pixelforge-keymap',
      version: 1,
      preset: snapshot.preset,
      overrides: snapshot.overrides,
    },
    null,
    2
  );
}

export function parseImportedKeymapJson(rawJson: string): KeymapSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON file.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Keymap file must contain a JSON object.');
  }
  const record = parsed as Record<string, unknown>;
  const presetRaw = record.preset;
  const preset: KeymapPresetId =
    presetRaw === 'photoshop' || presetRaw === 'aseprite' || presetRaw === 'default'
      ? presetRaw
      : 'default';

  const overrides: Record<string, string[]> = {};
  if (record.overrides && typeof record.overrides === 'object') {
    for (const [cmdId, value] of Object.entries(record.overrides as Record<string, unknown>)) {
      if (typeof cmdId !== 'string' || !Array.isArray(value)) continue;
      const cleaned = value
        .filter((v): v is string => typeof v === 'string')
        .map(normalizeChord)
        .filter(Boolean);
      overrides[cmdId] = cleaned;
    }
  }
  return { preset, overrides };
}

const DEFAULT_KEYMAP_SNAPSHOT: KeymapSnapshot = {
  preset: 'default',
  overrides: {},
};

function readKeymapFromStorage(): KeymapSnapshot {
  if (typeof window === 'undefined') return DEFAULT_KEYMAP_SNAPSHOT;
  try {
    const raw = window.localStorage.getItem(KEYMAP_STORAGE_KEY);
    if (!raw) return DEFAULT_KEYMAP_SNAPSHOT;
    return parseImportedKeymapJson(raw);
  } catch {
    return DEFAULT_KEYMAP_SNAPSHOT;
  }
}

let keymapState: KeymapSnapshot = readKeymapFromStorage();
const keymapListeners = new Set<() => void>();

function persistAndEmitKeymap(next: KeymapSnapshot) {
  keymapState = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(KEYMAP_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }
  keymapListeners.forEach((listener) => listener());
}

export function getKeymapSnapshot(): KeymapSnapshot {
  return keymapState;
}

export function subscribeKeymap(listener: () => void): () => void {
  keymapListeners.add(listener);
  return () => {
    keymapListeners.delete(listener);
  };
}

export function useKeymapSnapshot(): KeymapSnapshot {
  return useSyncExternalStore(subscribeKeymap, getKeymapSnapshot, () => DEFAULT_KEYMAP_SNAPSHOT);
}

export function setKeymapPreset(preset: KeymapPresetId) {
  persistAndEmitKeymap({
    preset,
    overrides: keymapState.overrides,
  });
}

export function setCommandShortcut(commandId: string, chords: string[]) {
  const normalized = Array.from(new Set(chords.map(normalizeChord).filter(Boolean)));
  persistAndEmitKeymap({
    ...keymapState,
    overrides: {
      ...keymapState.overrides,
      [commandId]: normalized,
    },
  });
}

export function clearCommandShortcut(commandId: string) {
  persistAndEmitKeymap({
    ...keymapState,
    overrides: {
      ...keymapState.overrides,
      [commandId]: [],
    },
  });
}

export function resetCommandShortcut(commandId: string) {
  if (!(commandId in keymapState.overrides)) return;
  const nextOverrides = { ...keymapState.overrides };
  delete nextOverrides[commandId];
  persistAndEmitKeymap({
    ...keymapState,
    overrides: nextOverrides,
  });
}

export function swapCommandShortcuts(
  commandId: string,
  newChord: string,
  conflictingCommandId: string,
  previousChords: readonly string[]
) {
  const normalizedNew = normalizeChord(newChord);
  if (!normalizedNew) return;
  const normalizedPrev = Array.from(new Set(previousChords.map(normalizeChord).filter(Boolean)));
  persistAndEmitKeymap({
    ...keymapState,
    overrides: {
      ...keymapState.overrides,
      [commandId]: [normalizedNew],
      [conflictingCommandId]: normalizedPrev,
    },
  });
}

export function replaceConflictingShortcut(
  commandId: string,
  newChord: string,
  conflictingCommandIds: readonly string[]
) {
  const normalizedNew = normalizeChord(newChord);
  if (!normalizedNew) return;
  const nextOverrides = { ...keymapState.overrides };
  for (const otherId of conflictingCommandIds) {
    if (otherId !== commandId) {
      nextOverrides[otherId] = [];
    }
  }
  nextOverrides[commandId] = [normalizedNew];
  persistAndEmitKeymap({
    ...keymapState,
    overrides: nextOverrides,
  });
}

export function importKeymapSnapshot(snapshot: KeymapSnapshot) {
  persistAndEmitKeymap(snapshot);
}

export function resetAllShortcuts(resetPreset = false) {
  persistAndEmitKeymap({
    preset: resetPreset ? 'default' : keymapState.preset,
    overrides: {},
  });
}

const NON_REPEATABLE_COMMANDS = new Set([
  'app.commandPalette',
  'app.keyboardShortcuts',
  'app.repeatLastCommand',
  'app.focusMenubar',
]);

const EMPTY_RECENT: string[] = [];

function readRecentCommandsFromStorage(): string[] {
  if (typeof window === 'undefined') return EMPTY_RECENT;
  try {
    const raw = window.localStorage.getItem(RECENT_COMMANDS_STORAGE_KEY);
    if (!raw) return EMPTY_RECENT;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_RECENT;
    return parsed.filter((v): v is string => typeof v === 'string').slice(0, MAX_RECENT_COMMANDS);
  } catch {
    return EMPTY_RECENT;
  }
}

let recentCommandsState: string[] = readRecentCommandsFromStorage();
const recentCommandsListeners = new Set<() => void>();

function emitRecentCommands(next: string[]) {
  recentCommandsState = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_COMMANDS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }
  recentCommandsListeners.forEach((l) => l());
}

export function recordCommandExecution(commandId: string) {
  if (!commandId || NON_REPEATABLE_COMMANDS.has(commandId)) return;
  const next = [commandId, ...recentCommandsState.filter((id) => id !== commandId)].slice(
    0,
    MAX_RECENT_COMMANDS
  );
  emitRecentCommands(next);
}

export function getRecentCommandIds(): string[] {
  return recentCommandsState;
}

export function getLastExecutedCommandId(): string | null {
  return recentCommandsState[0] ?? null;
}

export function clearRecentCommands() {
  emitRecentCommands([]);
}

export function useRecentCommandIds(): string[] {
  return useSyncExternalStore(
    (listener) => {
      recentCommandsListeners.add(listener);
      return () => {
        recentCommandsListeners.delete(listener);
      };
    },
    getRecentCommandIds,
    () => EMPTY_RECENT
  );
}

export const SPRING_LOAD_HOLD_MS = 220;

export interface SpringLoadSession {
  code: string;
  commandId: string;
  previousTool: ToolType;
  activeTool: ToolType;
  startedAt: number;
}

export interface SpringLoadedStatus {
  activeTool: ToolType;
  previousTool: ToolType;
}

let springLoadedStatus: SpringLoadedStatus | null = null;
const springLoadedListeners = new Set<() => void>();

export function setSpringLoadedStatus(next: SpringLoadedStatus | null) {
  if (
    springLoadedStatus?.activeTool === next?.activeTool &&
    springLoadedStatus?.previousTool === next?.previousTool
  ) {
    return;
  }
  springLoadedStatus = next;
  springLoadedListeners.forEach((l) => l());
}

export function getSpringLoadedStatus(): SpringLoadedStatus | null {
  return springLoadedStatus;
}

export function useSpringLoadedStatus(): SpringLoadedStatus | null {
  return useSyncExternalStore(
    (listener) => {
      springLoadedListeners.add(listener);
      return () => {
        springLoadedListeners.delete(listener);
      };
    },
    getSpringLoadedStatus,
    () => null
  );
}

export function createSpringLoadedMachine(holdThresholdMs = SPRING_LOAD_HOLD_MS) {
  let session: SpringLoadSession | null = null;

  return {
    getSession(): SpringLoadSession | null {
      return session;
    },
    begin(
      code: string,
      commandId: string,
      previousTool: ToolType,
      activeTool: ToolType,
      now = Date.now()
    ): SpringLoadSession | null {
      if (!code || previousTool === activeTool) {
        session = null;
        return null;
      }
      session = { code, commandId, previousTool, activeTool, startedAt: now };
      return session;
    },
    end(
      code: string,
      now = Date.now()
    ): { shouldRevert: boolean; revertTo: ToolType | null } {
      if (!session || session.code !== code) {
        return { shouldRevert: false, revertTo: null };
      }
      const elapsed = now - session.startedAt;
      const revertTo = session.previousTool;
      session = null;
      if (elapsed >= holdThresholdMs) {
        return { shouldRevert: true, revertTo };
      }
      return { shouldRevert: false, revertTo: null };
    },
    cancel(now = Date.now()): { shouldRevert: boolean; revertTo: ToolType | null } {
      if (!session) return { shouldRevert: false, revertTo: null };
      const elapsed = now - session.startedAt;
      const revertTo = session.previousTool;
      session = null;
      if (elapsed >= holdThresholdMs) {
        return { shouldRevert: true, revertTo };
      }
      return { shouldRevert: false, revertTo: null };
    },
  };
}
