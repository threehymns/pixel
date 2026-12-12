import { useEffect, useLayoutEffect, useRef } from 'react';
import { Command, ProjectState, Position, SelectionMask } from '../types';
import { SELECTION_TOOLS } from '../constants';
import {
  SPRING_LOAD_HOLD_MS,
  createSpringLoadedMachine,
  detectIsMac,
  matchesKeyboardEvent,
  setSpringLoadedStatus,
} from '../components/commands/keymap';

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

const INTERACTIVE_WIDGET_SELECTOR =
  'select, button, a, summary, [role="slider"], [role="spinbutton"], [role="listbox"], [role="option"], [role="tree"], [role="treeitem"], [role="grid"], [role="gridcell"], [role="tab"], [role="tablist"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="combobox"], [role="radio"], [role="radiogroup"], [role="checkbox"], [role="switch"], [role="separator"]';

const TAB_BLOCKING_TARGET_SELECTOR =
  'input, textarea, select, button, a, summary, [contenteditable="true"], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="slider"], [role="spinbutton"], [role="treeitem"], [role="gridcell"], [role="separator"], [role="checkbox"], [role="switch"], [role="radio"], [tabindex]:not([data-workspace-stage])';

const ENTER_BLOCKING_TARGET_SELECTOR =
  'button, a, select, summary, [contenteditable="true"], [role="button"], [role="menuitem"], [role="option"], [role="tab"], [role="gridcell"], [role="treeitem"], [role="dialog"], [role="alertdialog"], [role="menu"]';

const OVERLAY_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [data-slot="popover-content"][data-open], [data-slot="select-content"][data-open], [data-slot="menu-content"][data-open], [data-shortcut-recorder-active]';

export function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as HTMLElement;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  if (el.isContentEditable) return true;
  if (typeof el.closest === 'function') {
    if (
      el.closest(
        '[contenteditable="true"], [contenteditable=""], [role="textbox"], [role="searchbox"]'
      )
    ) {
      return true;
    }
  }
  return false;
}

export function isInteractiveWidgetTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as HTMLElement;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    if (NON_TEXT_INPUT_TYPES.has(type)) return true;
  }
  if (typeof el.closest === 'function') {
    return Boolean(el.closest(INTERACTIVE_WIDGET_SELECTOR));
  }
  return false;
}

export function hasOpenOverlay(doc: Document | null | undefined): boolean {
  if (!doc || typeof doc.querySelector !== 'function') return false;
  return Boolean(doc.querySelector(OVERLAY_SELECTOR));
}

export function useKeyboard(
  commands: Command[],
  state: ProjectState,
  updateState: (s: ProjectState) => void,
  projectActions: {
    deleteSelectedLayers: () => void;
    deleteSelectedFrames: () => void;
    handleMovePixels: (
      sel: SelectionMask | null,
      offset: Position,
      options?: { duplicate?: boolean }
    ) => void;
    applyCrop?: () => void;
    cancelCrop?: () => void;
    nudgeCrop?: (dx: number, dy: number, resize?: boolean) => void;
    setQuickOpacity?: (digit: string) => void;
  }
) {
  const commandsRef = useRef(commands);
  const stateRef = useRef(state);
  const updateStateRef = useRef(updateState);
  const projectActionsRef = useRef(projectActions);

  useLayoutEffect(() => {
    commandsRef.current = commands;
    stateRef.current = state;
    updateStateRef.current = updateState;
    projectActionsRef.current = projectActions;
  });

  useEffect(() => {
    const isMac = detectIsMac();
    const springMachine = createSpringLoadedMachine(SPRING_LOAD_HOLD_MS);
    let springHintTimer: ReturnType<typeof setTimeout> | null = null;

    const clearSpringHint = () => {
      if (springHintTimer !== null) {
        clearTimeout(springHintTimer);
        springHintTimer = null;
      }
      setSpringLoadedStatus(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (document.querySelector('[data-shortcut-recorder-active]')) return;

      // Pause canvas and studio shortcuts while any modal dialog, menu, or popover is open.
      if (hasOpenOverlay(document)) return;

      const curState = stateRef.current;
      const curActions = projectActionsRef.current;
      const isTextTarget = isTextEditingTarget(e.target);
      const isWidgetTarget = isInteractiveWidgetTarget(e.target);
      const key = e.key.toLowerCase();

      if (curState.tool === 'crop' && !isTextTarget && !isWidgetTarget) {
        if (key === 'enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          curActions.applyCrop?.();
          return;
        }
        if (key === 'escape') {
          e.preventDefault();
          curActions.cancelCrop?.();
          return;
        }
        if (
          key === 'arrowup' ||
          key === 'arrowdown' ||
          key === 'arrowleft' ||
          key === 'arrowright'
        ) {
          e.preventDefault();
          const amount = e.shiftKey ? 10 : 1;
          const dx = key === 'arrowleft' ? -amount : key === 'arrowright' ? amount : 0;
          const dy = key === 'arrowup' ? -amount : key === 'arrowdown' ? amount : 0;
          curActions.nudgeCrop?.(dx, dy, e.altKey);
          return;
        }
      }

      if (key === 'delete' || key === 'backspace') {
        if (isTextTarget || isWidgetTarget) return;
        if (
          curState.selectedLayerIds.length > 1 &&
          (!curState.selection || curState.selection.size === 0)
        ) {
          e.preventDefault();
          curActions.deleteSelectedLayers();
          return;
        }
        if (
          curState.selectedFrameIndices.length > 1 &&
          (!curState.selection || curState.selection.size === 0)
        ) {
          e.preventDefault();
          curActions.deleteSelectedFrames();
          return;
        }
      }

      if (
        !isTextTarget &&
        !isWidgetTarget &&
        !e.ctrlKey &&
        !e.metaKey &&
        (key === 'arrowup' ||
          key === 'arrowdown' ||
          key === 'arrowleft' ||
          key === 'arrowright')
      ) {
        const amount = e.shiftKey ? 10 : 1;
        const dx = key === 'arrowleft' ? -amount : key === 'arrowright' ? amount : 0;
        const dy = key === 'arrowup' ? -amount : key === 'arrowdown' ? amount : 0;

        if (curState.tool === 'move') {
          e.preventDefault();
          curActions.handleMovePixels(curState.selection, { x: dx, y: dy }, { duplicate: e.altKey });
          return;
        }
        if (
          SELECTION_TOOLS.includes(curState.tool) &&
          curState.selection &&
          curState.selection.size > 0
        ) {
          e.preventDefault();
          const translated = curState.selection.translate(dx, dy);
          updateStateRef.current({
            ...curState,
            selection: translated.size > 0 ? translated : null,
          });
          return;
        }
      }

      if (
        curState.tool === 'move' &&
        !isTextTarget &&
        !isWidgetTarget &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        /^[0-9]$/.test(e.key)
      ) {
        e.preventDefault();
        curActions.setQuickOpacity?.(e.key);
        return;
      }

      if (
        key === 'escape' &&
        !isTextTarget &&
        curState.selection &&
        curState.selection.size > 0
      ) {
        e.preventDefault();
        updateStateRef.current({ ...curState, selection: null });
        return;
      }

      // If user is currently holding a spring-loaded tool key and OS emits key repeat, swallow repeat cleanly.
      const activeSpring = springMachine.getSession();
      if (e.repeat && activeSpring && activeSpring.code === e.code) {
        e.preventDefault();
        return;
      }

      for (const cmd of commandsRef.current) {
        if (!cmd.keys || cmd.keys.length === 0) continue;
        if (!matchesKeyboardEvent(e, cmd.keys, isMac)) continue;

        const hasModifier = e.ctrlKey || e.metaKey || e.altKey;
        if (isTextTarget && !e.ctrlKey && !e.metaKey && key !== 'escape' && !/^f([1-9]|1[0-2])$/.test(key)) {
          continue;
        }

        if (key === 'tab' && !hasModifier) {
          if (
            e.target instanceof HTMLElement &&
            e.target !== document.body &&
            e.target !== document.documentElement &&
            e.target.closest(TAB_BLOCKING_TARGET_SELECTOR)
          ) {
            continue;
          }
        }

        if (key === 'enter' && !hasModifier) {
          if (
            e.target instanceof HTMLElement &&
            e.target.closest(ENTER_BLOCKING_TARGET_SELECTOR)
          ) {
            continue;
          }
        }

        if (
          (key === 'delete' || key === 'backspace') &&
          !hasModifier &&
          (isTextTarget || isWidgetTarget)
        ) {
          continue;
        }

        if (cmd.disabled) {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
          }
          return;
        }

        e.preventDefault();

        if (cmd.springLoadTool && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const prevTool = curState.tool;
          const targetTool = cmd.springLoadTool;
          clearSpringHint();
          const started = springMachine.begin(e.code, cmd.id, prevTool, targetTool);
          if (started) {
            springHintTimer = setTimeout(() => {
              if (springMachine.getSession()?.code === e.code) {
                setSpringLoadedStatus({
                  activeTool: targetTool,
                  previousTool: prevTool,
                });
              }
            }, SPRING_LOAD_HOLD_MS);
          }
        }

        cmd.perform();
        return;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const session = springMachine.getSession();
      if (!session || session.code !== e.code) return;
      clearSpringHint();
      const { shouldRevert, revertTo } = springMachine.end(e.code);
      if (shouldRevert && revertTo) {
        const cur = stateRef.current;
        if (cur.tool !== revertTo) {
          updateStateRef.current({ ...cur, tool: revertTo });
        }
      }
    };

    const handleBlur = () => {
      if (!springMachine.getSession()) return;
      clearSpringHint();
      const { shouldRevert, revertTo } = springMachine.cancel();
      if (shouldRevert && revertTo) {
        const cur = stateRef.current;
        if (cur.tool !== revertTo) {
          updateStateRef.current({ ...cur, tool: revertTo });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      clearSpringHint();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);
}
