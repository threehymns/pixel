import {
  bindDrag,
  createChange,
  definePrimitive,
  isRTL,
  type ChangeDetails,
  type ChangeSource,
} from "@ui-sdk/core";

export interface NavigatorPoint {
  x: number;
  y: number;
}

export type NavigatorChangeReason =
  | "drag"
  | "keyboard"
  | "imperative"
  | "reset";

export interface NavigatorViewportOptions {
  value?: NavigatorPoint;
  defaultValue?: NavigatorPoint;
  disabled?: boolean;
  boxVisible?: boolean;
  step?: number;
  largeStep?: number;
  onValueChange?: (
    value: NavigatorPoint,
    details: ChangeDetails<NavigatorChangeReason>
  ) => void;
  onValueCommit?: (
    value: NavigatorPoint,
    details: { reason: NavigatorChangeReason; source: ChangeSource; event?: Event }
  ) => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onResetZoom?: () => void;
}

export interface NavigatorViewportState {
  value: NavigatorPoint;
  dragging: boolean;
  disabled: boolean;
  boxVisible: boolean;
}

export interface NavigatorViewportSurfaceState {
  dragging: boolean;
  disabled: boolean;
  boxVisible: boolean;
  x: number;
  y: number;
}

export interface NavigatorViewportBoxState {
  visible: boolean;
  dragging: boolean;
}

const DEFAULT_POINT: NavigatorPoint = { x: 0.5, y: 0.5 };

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0.5;
  return Math.max(0, Math.min(1, n));
}

function clampPoint(p: NavigatorPoint): NavigatorPoint {
  return { x: clamp01(p.x), y: clamp01(p.y) };
}

function isSamePoint(a: NavigatorPoint, b: NavigatorPoint): boolean {
  return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
}

export const navigatorViewport = definePrimitive({
  name: "navigator-viewport",

  options: {
    value: "value",
    defaultValue: "value",
    disabled: "boolean",
    boxVisible: "boolean",
    step: "number",
    largeStep: "number",
    onValueChange: "callback",
    onValueCommit: "callback",
    onZoomIn: "callback",
    onZoomOut: "callback",
    onResetZoom: "callback",
  },

  state: (options: NavigatorViewportOptions): NavigatorViewportState => ({
    value: clampPoint(options.value ?? options.defaultValue ?? DEFAULT_POINT),
    dragging: false,
    disabled: Boolean(options.disabled),
    boxVisible: Boolean(options.boxVisible),
  }),

  sync: (options: NavigatorViewportOptions) => ({
    disabled: Boolean(options.disabled),
    boxVisible: Boolean(options.boxVisible),
    ...(options.value === undefined ? {} : { value: clampPoint(options.value) }),
  }),

  api(context) {
    const change = createChange<NavigatorViewportOptions, NavigatorViewportState>(
      context
    );
    let stopDrag: (() => void) | undefined;
    context.onDestroy(() => {
      stopDrag?.();
      stopDrag = undefined;
    });

    function emitCommit(
      value: NavigatorPoint,
      reason: NavigatorChangeReason,
      event?: Event
    ) {
      const source: ChangeSource =
        reason === "drag"
          ? "mouse"
          : reason === "keyboard"
            ? "keyboard"
            : "programmatic";
      context.options().onValueCommit?.(value, {
        reason,
        source,
        event,
      });
    }

    function setCenter(
      next: NavigatorPoint,
      reason: NavigatorChangeReason,
      event?: Event,
      commit = true
    ): boolean {
      if (context.store.get().disabled) return false;
      const clamped = clampPoint(next);
      const current = context.store.get().value;
      if (isSamePoint(current, clamped)) {
        if (commit) emitCommit(clamped, reason, event);
        return false;
      }
      const accepted = change("value", clamped, { reason, event });
      if (accepted && commit) {
        emitCommit(clamped, reason, event);
      }
      return accepted;
    }

    function panTo(x: number, y: number): boolean {
      return setCenter({ x, y }, "imperative", undefined, true);
    }

    function panBy(dx: number, dy: number): boolean {
      const cur = context.store.get().value;
      return setCenter({ x: cur.x + dx, y: cur.y + dy }, "imperative", undefined, true);
    }

    function center(): boolean {
      return setCenter(DEFAULT_POINT, "reset", undefined, true);
    }

    function zoomIn(): void {
      if (context.store.get().disabled) return;
      context.options().onZoomIn?.();
    }

    function zoomOut(): void {
      if (context.store.get().disabled) return;
      context.options().onZoomOut?.();
    }

    function resetZoom(): void {
      if (context.store.get().disabled) return;
      context.options().onResetZoom?.();
    }

    function pointFromPointer(el: HTMLElement, clientX: number, clientY: number): NavigatorPoint {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return context.store.get().value;
      }
      return clampPoint({
        x: (clientX - rect.left) / rect.width,
        y: (clientY - rect.top) / rect.height,
      });
    }

    function startPointerPan(event: PointerEvent, el: HTMLElement) {
      if (context.store.get().disabled) return;
      if (event.button !== 0) return;

      stopDrag?.();
      const startValue = context.store.get().value;
      const initialPoint = pointFromPointer(el, event.clientX, event.clientY);

      context.store.set({ dragging: true });
      setCenter(initialPoint, "drag", event, false);

      stopDrag = bindDrag(el, event, {
        threshold: 0,
        cancelOnEscape: true,
        onMove: ({ x, y, event: moveEvent }) => {
          const next = pointFromPointer(el, x, y);
          setCenter(next, "drag", moveEvent, false);
        },
        onEnd: (endEvent, canceled) => {
          context.store.set({ dragging: false });
          stopDrag = undefined;
          if (canceled) {
            setCenter(startValue, "reset", endEvent, true);
          } else {
            emitCommit(context.store.get().value, "drag", endEvent);
          }
        },
      });
    }

    function handleKeyDown(event: KeyboardEvent, el: HTMLElement) {
      if (context.store.get().disabled) return;

      const baseStep = context.options().step ?? 0.05;
      const bigStep = context.options().largeStep ?? 0.15;
      const delta = event.shiftKey ? bigStep : event.altKey ? baseStep / 2 : baseStep;
      const rtl = isRTL(el);
      const cur = context.store.get().value;

      switch (event.key) {
        case "ArrowLeft":
          event.preventDefault();
          setCenter({ x: cur.x + (rtl ? delta : -delta), y: cur.y }, "keyboard", event, true);
          return;
        case "ArrowRight":
          event.preventDefault();
          setCenter({ x: cur.x + (rtl ? -delta : delta), y: cur.y }, "keyboard", event, true);
          return;
        case "ArrowUp":
          event.preventDefault();
          setCenter({ x: cur.x, y: cur.y - delta }, "keyboard", event, true);
          return;
        case "ArrowDown":
          event.preventDefault();
          setCenter({ x: cur.x, y: cur.y + delta }, "keyboard", event, true);
          return;
        case "Home":
        case "0":
          event.preventDefault();
          setCenter(DEFAULT_POINT, "reset", event, true);
          return;
        case "+":
        case "=":
          event.preventDefault();
          zoomIn();
          return;
        case "-":
        case "_":
          event.preventDefault();
          zoomOut();
          return;
        default:
          return;
      }
    }

    return {
      panTo,
      panBy,
      center,
      zoomIn,
      zoomOut,
      resetZoom,
      startPointerPan,
      handleKeyDown,
    };
  },

  slots: (slot) => ({
    root: slot<{}, NavigatorViewportState>({
      state: (state) => state,
      attrs: (state) => ({
        "data-dragging": state.dragging ? "" : undefined,
        "data-disabled": state.disabled ? "" : undefined,
        "data-box-visible": state.boxVisible ? "" : undefined,
      }),
    }),

    surface: slot<{}, NavigatorViewportSurfaceState>({
      role: "application",
      focus: "tab-stop",
      keys: ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home"],
      state: (state) => ({
        dragging: state.dragging,
        disabled: state.disabled,
        boxVisible: state.boxVisible,
        x: state.value.x,
        y: state.value.y,
      }),
      attrs: (state) => ({
        tabindex: state.disabled ? "-1" : "0",
        "aria-roledescription": "canvas navigator",
        "aria-disabled": state.disabled ? "true" : undefined,
        "data-dragging": state.dragging ? "" : undefined,
        "data-disabled": state.disabled ? "" : undefined,
        "data-box-visible": state.boxVisible ? "" : undefined,
      }),
      on: {
        pointerdown(event, { el, api }) {
          if (!el) return;
          api.startPointerPan(event, el);
        },
        keydown(event, { el, api }) {
          if (!el) return;
          api.handleKeyDown(event, el);
        },
        dblclick(event, { api }) {
          event.preventDefault();
          api.center();
        },
      },
    }),

    box: slot<{}, NavigatorViewportBoxState>({
      state: (state) => ({
        visible: state.boxVisible,
        dragging: state.dragging,
      }),
      attrs: (state) => ({
        "aria-hidden": "true",
        "data-visible": state.boxVisible ? "" : undefined,
        "data-dragging": state.dragging ? "" : undefined,
      }),
    }),
  }),

  agent: {
    actions: ["panTo", "panBy", "center", "zoomIn", "zoomOut", "resetZoom"],
  },
});
