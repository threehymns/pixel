import {
  announce,
  createChange,
  createFocusRecovery,
  createRovingFocus,
  definePrimitive,
  isRTL,
  selects,
  type ChangeDetails,
} from "@ui-sdk/core";
import type { CanvasGuide } from "../../types";
import { DEFAULT_GUIDE_COLOR } from "./viewportUtils";

export type CanvasGuidesReason =
  | "add"
  | "move"
  | "nudge"
  | "flip"
  | "remove"
  | "clear"
  | "select"
  | "escape-key"
  | "programmatic";

export interface CanvasGuidesOptions {
  guides?: CanvasGuide[];
  defaultGuides?: CanvasGuide[];
  selectedId?: string | null;
  defaultSelectedId?: string | null;
  locked?: boolean;
  spriteWidth?: number;
  spriteHeight?: number;
  onGuidesChange?: (
    guides: CanvasGuide[],
    details: ChangeDetails<CanvasGuidesReason>
  ) => void;
  onSelectedIdChange?: (
    selectedId: string | null,
    details: ChangeDetails<CanvasGuidesReason>
  ) => void;
  onEditGuide?: (id: string) => void;
}

export interface CanvasGuidesState {
  guides: CanvasGuide[];
  selectedId: string | null;
  focused: string | null;
  locked: boolean;
}

export interface CanvasGuidesRootState {
  count: number;
  selectedId: string | null;
  locked: boolean;
}

export interface CanvasGuideItemProps {
  value: string;
  index: number;
  setSize: number;
  orientation: "horizontal" | "vertical";
  position: number;
  color?: string;
}

export interface CanvasGuideItemState {
  focused: boolean;
  selected: boolean;
  locked: boolean;
  orientation: "horizontal" | "vertical";
  position: number;
}

function clampGuideCoord(position: number, extent: number): number {
  const maxBound = Math.max(1, Math.round(extent)) * 2;
  const minBound = -maxBound;
  return Math.max(minBound, Math.min(maxBound, Math.round(position)));
}

export const canvasGuides = definePrimitive({
  name: "canvas-guides",

  options: {
    guides: "list",
    defaultGuides: "list",
    selectedId: "string",
    defaultSelectedId: "string",
    locked: "boolean",
    spriteWidth: "number",
    spriteHeight: "number",
    onGuidesChange: "callback",
    onSelectedIdChange: "callback",
    onEditGuide: "callback",
  },

  state: (options: CanvasGuidesOptions): CanvasGuidesState => ({
    guides: options.guides ?? options.defaultGuides ?? [],
    selectedId: options.selectedId ?? options.defaultSelectedId ?? null,
    focused: null,
    locked: Boolean(options.locked),
  }),

  sync: (options: CanvasGuidesOptions) => ({
    locked: Boolean(options.locked),
    ...(options.guides === undefined ? {} : { guides: options.guides }),
    ...(options.selectedId === undefined ? {} : { selectedId: options.selectedId }),
  }),

  api(context) {
    const change = createChange<CanvasGuidesOptions, CanvasGuidesState>(context);

    const roving = createRovingFocus<CanvasGuidesState, CanvasGuideItemProps>(
      context,
      {
        slot: "item",
        key: "focused",
        orientation: () => "vertical",
        loop: () => false,
        remember: true,
        preferred: (item) => item.props.value === context.store.get().selectedId,
        claims: (_state, item) => item.props.index === 0,
      }
    );

    const recovery = createFocusRecovery<CanvasGuideItemProps>({
      fallback(lost) {
        const items = roving.items();
        if (items.length === 0) return null;
        const nextIndex = Math.min(lost.props.index, items.length - 1);
        return items[Math.max(0, nextIndex)]?.el ?? items[0].el;
      },
    });

    function extentFor(orientation: "horizontal" | "vertical"): number {
      const opts = context.options();
      return orientation === "vertical"
        ? opts.spriteWidth ?? 512
        : opts.spriteHeight ?? 512;
    }

    function select(id: string | null, event?: Event) {
      const cur = context.store.get().selectedId;
      if (cur === id) return;
      change("selectedId", id, {
        reason: id === null ? "escape-key" : "select",
        event,
      });
    }

    function addGuide(
      orientation: "horizontal" | "vertical",
      position: number,
      color?: string
    ): CanvasGuide | null {
      const state = context.store.get();
      if (state.locked) {
        announce("Guides are locked");
        return null;
      }
      const nextPos = clampGuideCoord(position, extentFor(orientation));
      const created: CanvasGuide = {
        id: `guide_${orientation[0]}_${nextPos}_${Date.now()}_${state.guides.length}`,
        orientation,
        position: nextPos,
        color: color || DEFAULT_GUIDE_COLOR,
      };
      const next = [...state.guides, created];
      change("guides", next, { reason: "add" });
      change("selectedId", created.id, { reason: "add" });
      announce(
        `Added ${orientation} guide at ${nextPos} pixels`
      );
      return created;
    }

    function moveGuide(id: string, position: number, event?: Event): boolean {
      const state = context.store.get();
      if (state.locked) {
        announce("Guides are locked");
        return false;
      }
      const target = state.guides.find((g) => g.id === id);
      if (!target) return false;
      const clamped = clampGuideCoord(position, extentFor(target.orientation));
      if (clamped === target.position) return false;
      const next = state.guides.map((g) =>
        g.id === id ? { ...g, position: clamped } : g
      );
      change("guides", next, { reason: "move", event });
      return true;
    }

    function nudgeGuide(id: string, delta: number, event?: Event): boolean {
      const state = context.store.get();
      if (state.locked) {
        announce("Guides are locked");
        return false;
      }
      const target = state.guides.find((g) => g.id === id);
      if (!target || delta === 0) return false;
      const clamped = clampGuideCoord(
        target.position + delta,
        extentFor(target.orientation)
      );
      if (clamped === target.position) return false;
      const next = state.guides.map((g) =>
        g.id === id ? { ...g, position: clamped } : g
      );
      change("guides", next, { reason: "nudge", event });
      announce(
        `${target.orientation === "vertical" ? "X" : "Y"} ${clamped} pixels`
      );
      return true;
    }

    function flipGuide(id: string, event?: Event): boolean {
      const state = context.store.get();
      if (state.locked) {
        announce("Guides are locked");
        return false;
      }
      const target = state.guides.find((g) => g.id === id);
      if (!target) return false;
      const nextOrientation: "horizontal" | "vertical" =
        target.orientation === "vertical" ? "horizontal" : "vertical";
      const clamped = clampGuideCoord(
        target.position,
        extentFor(nextOrientation)
      );
      const next = state.guides.map((g) =>
        g.id === id
          ? { ...g, orientation: nextOrientation, position: clamped }
          : g
      );
      change("guides", next, { reason: "flip", event });
      announce(`Flipped to ${nextOrientation} guide at ${clamped} pixels`);
      return true;
    }

    function removeGuide(id: string, event?: Event): boolean {
      const state = context.store.get();
      if (state.locked) {
        announce("Guides are locked");
        return false;
      }
      const exists = state.guides.some((g) => g.id === id);
      if (!exists) return false;
      const next = state.guides.filter((g) => g.id !== id);
      change("guides", next, { reason: "remove", event });
      if (state.selectedId === id) {
        change("selectedId", next[0]?.id ?? null, { reason: "remove", event });
      }
      announce("Removed guide");
      return true;
    }

    function clearGuides(event?: Event): boolean {
      const state = context.store.get();
      if (state.locked || state.guides.length === 0) return false;
      change("guides", [], { reason: "clear", event });
      if (state.selectedId !== null) {
        change("selectedId", null, { reason: "clear", event });
      }
      announce("Cleared all guides");
      return true;
    }

    function editGuide(id: string) {
      context.options().onEditGuide?.(id);
    }

    function handleItemKeyDown(
      event: KeyboardEvent,
      el: HTMLElement | null,
      value: string
    ) {
      if (!el) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const rtl = isRTL(el) || el.dir === "rtl";
        const rawDir = event.key === "ArrowRight" ? 1 : -1;
        const dir = rtl ? -rawDir : rawDir;
        const step = event.shiftKey ? 8 : 1;
        nudgeGuide(value, dir * step, event);
        return;
      }

      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        removeGuide(value, event);
        return;
      }

      if (event.key === " ") {
        event.preventDefault();
        select(value, event);
        return;
      }

      if (event.key === "Enter") {
        event.preventDefault();
        select(value, event);
        editGuide(value);
        return;
      }

      if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        flipGuide(value, event);
        return;
      }

      if (event.key === "Escape") {
        if (context.store.get().selectedId !== null) {
          event.preventDefault();
          select(null, event);
        }
        return;
      }

      roving.keydown(event, el);
    }

    return {
      roving,
      recovery,
      select,
      addGuide,
      moveGuide,
      nudgeGuide,
      flipGuide,
      removeGuide,
      clearGuides,
      editGuide,
      handleItemKeyDown,
      items: () => {
        const state = context.store.get();
        return state.guides.map((g) => ({
          value: g.id,
          label: `${g.orientation === "vertical" ? "Vertical X" : "Horizontal Y"} ${g.position}px`,
          orientation: g.orientation,
          position: g.position,
          selected: state.selectedId === g.id,
        }));
      },
    };
  },

  slots: (slot) => ({
    root: slot<{}, CanvasGuidesRootState>({
      role: "listbox",
      keys: {
        none: "Option items manage vertical roving focus, nudging, and deletion.",
      },
      state: (state) => ({
        count: state.guides.length,
        selectedId: state.selectedId,
        locked: state.locked,
      }),
      attrs: (state) => ({
        "aria-orientation": "vertical",
        "aria-roledescription": "canvas guides list",
        "data-locked": state.locked ? "" : undefined,
        "data-empty": state.guides.length === 0 ? "" : undefined,
      }),
    }),

    item: slot<CanvasGuideItemProps, CanvasGuideItemState>({
      role: "option",
      focus: "roving",
      props: {
        value: "string",
        index: "number",
        setSize: "number",
        orientation: "string",
        position: "number",
        color: "string",
      },
      selects: selects<CanvasGuidesState, any, CanvasGuideItemProps>({
        focused: ({ key }) => [key, null],
        selectedId: ({ key }) => [key, null],
      }),
      state: (state, { key, props }) => ({
        focused: state.focused === key,
        selected: state.selectedId === key,
        locked: state.locked,
        orientation: props.orientation,
        position: props.position,
      }),
      attrs: (state, part) => {
        const axis = part.props.orientation === "vertical" ? "Vertical X" : "Horizontal Y";
        return {
          tabindex: part.api.roving.tabIndex(state, part),
          "aria-selected": state.selectedId === part.key ? "true" : "false",
          "aria-disabled": state.locked ? "true" : undefined,
          "aria-label": `${axis} ${part.props.position}px`,
          "aria-posinset": String(part.props.index + 1),
          "aria-setsize": String(Math.max(1, part.props.setSize)),
          "data-focused": state.focused === part.key ? "" : undefined,
          "data-selected": state.selectedId === part.key ? "" : undefined,
          "data-locked": state.locked ? "" : undefined,
          "data-orientation": part.props.orientation,
        };
      },
      press: ({ api, props }, event) => {
        api.select(props.value, event);
      },
      on: {
        keydown(event, { el, api, props }) {
          api.handleItemKeyDown(event, el, props.value);
        },
      },
      bind(el, part) {
        const unbindRoving = part.api.roving.bind(el, part);
        const unbindRecovery = part.api.recovery.bind(el, part);
        return () => {
          unbindRecovery();
          unbindRoving();
        };
      },
    }),
  }),

  agent: {
    actions: [
      "select",
      "addGuide",
      "moveGuide",
      "nudgeGuide",
      "flipGuide",
      "removeGuide",
      "clearGuides",
    ],
    items: (api) => api.items(),
  },
});
