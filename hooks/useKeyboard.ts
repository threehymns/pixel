
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Command, ProjectState, Position, SelectionMask } from '../types';
import { SELECTION_TOOLS } from '../constants';

export function useKeyboard(
  commands: Command[], 
  state: ProjectState, 
  updateState: (s: ProjectState) => void,
  projectActions: {
      deleteSelectedLayers: () => void;
      deleteSelectedFrames: () => void;
      handleMovePixels: (sel: SelectionMask | null, offset: Position, options?: { duplicate?: boolean }) => void;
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
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const curState = stateRef.current;
      const curActions = projectActionsRef.current;
      const isInput = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      const key = e.key.toLowerCase();

      // Interactive Crop Tool Keyboard Ergonomics (Enter apply, Escape cancel, Arrows nudge/resize)
      if (curState.tool === 'crop' && !isInput) {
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
        if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
          e.preventDefault();
          const amount = e.shiftKey ? 10 : 1;
          let dx = 0;
          let dy = 0;
          if (key === 'arrowup') dy = -amount;
          if (key === 'arrowdown') dy = amount;
          if (key === 'arrowleft') dx = -amount;
          if (key === 'arrowright') dx = amount;
          curActions.nudgeCrop?.(dx, dy, e.altKey);
          return;
        }
      }
      
      // Batch Delete Support
      if (key === 'delete' || key === 'backspace') {
          if (isInput) return;
          if (curState.selectedLayerIds.length > 1 && (!curState.selection || curState.selection.size === 0)) {
              e.preventDefault();
              curActions.deleteSelectedLayers();
              return;
          }
          if (curState.selectedFrameIndices.length > 1 && (!curState.selection || curState.selection.size === 0)) {
              e.preventDefault();
              curActions.deleteSelectedFrames();
              return;
          }
      }

      // Nudge Support: Move tool nudges selection or full unlocked layer(s) (Alt duplicates),
      // while Selection tools nudge the selection outline mask without moving pixels.
      if (!isInput && !e.ctrlKey && !e.metaKey && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
          const amount = e.shiftKey ? 10 : 1;
          const dx = key === 'arrowleft' ? -amount : key === 'arrowright' ? amount : 0;
          const dy = key === 'arrowup' ? -amount : key === 'arrowdown' ? amount : 0;

          if (curState.tool === 'move') {
              e.preventDefault();
              curActions.handleMovePixels(curState.selection, { x: dx, y: dy }, { duplicate: e.altKey });
              return;
          }
          if (SELECTION_TOOLS.includes(curState.tool) && curState.selection && curState.selection.size > 0) {
              e.preventDefault();
              const translated = curState.selection.translate(dx, dy);
              updateStateRef.current({
                ...curState,
                selection: translated.size > 0 ? translated : null,
              });
              return;
          }
      }

      // Quick numeric layer opacity (1-9 = 10%-90%, 0 = 100%, two rapid digits = exact %) on Move tool
      if (
        curState.tool === 'move' &&
        !isInput &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        /^[0-9]$/.test(e.key)
      ) {
        const targetEl = e.target instanceof HTMLElement ? e.target : null;
        if (!targetEl?.closest('[contenteditable="true"], [role="slider"], [role="spinbutton"], [role="textbox"]')) {
          e.preventDefault();
          curActions.setQuickOpacity?.(e.key);
          return;
        }
      }

      // Escape when idle clears active selection (active drags/poly-lasso call preventDefault first)
      if (key === 'escape' && !isInput && curState.selection && curState.selection.size > 0) {
          e.preventDefault();
          updateStateRef.current({ ...curState, selection: null });
          return;
      }
      
      for (const cmd of commandsRef.current) {
          if (!cmd.keys) continue;
          
          const match = cmd.keys.some(k => {
             const parts = k.split('+').map(p => p.trim().toLowerCase());
             const mainKey = parts[parts.length - 1];
             const reqModifiers = parts.slice(0, parts.length - 1);
             
             if (mainKey !== key) return false;
             
             const hasCtrl = reqModifiers.includes('control') || reqModifiers.includes('ctrl');
             const hasMeta = reqModifiers.includes('meta') || reqModifiers.includes('cmd');
             const hasAlt = reqModifiers.includes('alt');
             const hasShift = reqModifiers.includes('shift');
             
             return (
                 e.ctrlKey === hasCtrl &&
                 e.metaKey === hasMeta &&
                 e.altKey === hasAlt &&
                 e.shiftKey === hasShift
             );
          });

          if (match) {
              if (isInput && !e.ctrlKey && !e.metaKey && e.key !== 'Escape' && !e.key.startsWith('F')) {
                  continue; 
              }
              if (
                key === 'tab' &&
                !e.ctrlKey &&
                !e.metaKey &&
                !e.altKey
              ) {
                const hasOverlayOpen = Boolean(
                  document.querySelector(
                    '[role="dialog"], [role="alertdialog"], [role="menu"], [data-slot="popover-content"][data-open]'
                  )
                );
                if (hasOverlayOpen) {
                  continue;
                }
                if (
                  e.target instanceof HTMLElement &&
                  e.target !== document.body &&
                  e.target !== document.documentElement &&
                  e.target.closest(
                    'input, textarea, select, button, a, summary, [contenteditable="true"], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="slider"], [role="spinbutton"], [role="treeitem"], [role="gridcell"], [role="separator"], [role="checkbox"], [role="switch"], [role="radio"], [tabindex]:not([data-workspace-stage])'
                  )
                ) {
                  continue;
                }
              }
              if (
                key === 'enter' &&
                !e.ctrlKey &&
                !e.metaKey &&
                !e.altKey &&
                e.target instanceof HTMLElement &&
                e.target.closest(
                  'button, a, select, summary, [contenteditable="true"], [role="button"], [role="menuitem"], [role="option"], [role="tab"], [role="gridcell"], [role="treeitem"], [role="dialog"], [role="alertdialog"], [role="menu"]'
                )
              ) {
                continue;
              }
              e.preventDefault();
              cmd.perform();
              return;
          }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);
}
