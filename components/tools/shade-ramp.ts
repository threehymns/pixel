import {
  createChange,
  createFocusRecovery,
  createReorder,
  createRovingFocus,
  definePrimitive,
  selects,
  type ReorderDraft,
  type ReorderReason,
} from "@ui-sdk/core";

export interface ShadeRampOptions {
  value?: string[];
  defaultValue?: string[];
  activeColor?: string;
  disabled?: boolean;
  onValueChange?: (value: string[], details: { reason: ReorderReason; event?: Event }) => void;
  onSelectColor?: (color: string) => void;
  onSelectSecondaryColor?: (color: string) => void;
  onRemoveColor?: (color: string) => void;
}

export interface ShadeRampState {
  value: string[];
  focused: string | null;
  draft: ReorderDraft | null;
  disabled: boolean;
}

export interface ShadeRampRootState {
  order: string[];
  reordering: boolean;
  grabbed: string | null;
  disabled: boolean;
}

export interface ShadeRampItemProps {
  value: string;
  index: number;
  setSize: number;
  active?: boolean;
  label?: string;
}

export interface ShadeRampItemState {
  focused: boolean;
  active: boolean;
  grabbed: boolean;
  dragging: boolean;
}

export const shadeRamp = definePrimitive({
  name: "shade-ramp",

  options: {
    value: "list",
    defaultValue: "list",
    activeColor: "string",
    disabled: "boolean",
    onValueChange: "callback",
    onSelectColor: "callback",
    onSelectSecondaryColor: "callback",
    onRemoveColor: "callback",
  },

  state: (options: ShadeRampOptions): ShadeRampState => ({
    value: options.value ?? options.defaultValue ?? [],
    focused: null,
    draft: null,
    disabled: Boolean(options.disabled),
  }),

  sync: (options: ShadeRampOptions) => ({
    disabled: Boolean(options.disabled),
    ...(options.value === undefined ? {} : { value: options.value }),
  }),

  api(context) {
    const change = createChange<ShadeRampOptions, ShadeRampState>(context);

    const roving = createRovingFocus<ShadeRampState, ShadeRampItemProps>(context, {
      slot: "item",
      key: "focused",
      orientation: () => "horizontal",
      loop: () => false,
      remember: true,
      preferred: (item) => Boolean(item.props.active),
      claims: (_state, item) => item.props.index === 0,
    });

    const recovery = createFocusRecovery<ShadeRampItemProps>({
      fallback(lost) {
        const items = roving.items();
        if (items.length === 0) return null;
        const targetIdx = Math.min(lost.props.index, items.length - 1);
        return items[Math.max(0, targetIdx)]?.el ?? items[0].el;
      },
    });

    const reorder = createReorder<ShadeRampState, ShadeRampItemProps>(context, {
      slot: "item",
      key: "value",
      draft: "draft",
      orientation: () => "horizontal",
      disabled: () => Boolean(context.options().disabled),
      set: (value, details) => change("value", value, details),
      label: (key) => `Shade ${key.toUpperCase()}`,
    });

    function select(color: string) {
      if (context.options().disabled) return;
      context.options().onSelectColor?.(color);
    }

    function selectSecondary(color: string) {
      if (context.options().disabled) return;
      context.options().onSelectSecondaryColor?.(color);
    }

    function remove(color: string) {
      if (context.options().disabled) return;
      context.options().onRemoveColor?.(color);
    }

    function move(color: string, index: number): boolean {
      if (context.options().disabled) return false;
      return reorder.move(color, index);
    }

    function grab(color: string): boolean {
      if (context.options().disabled) return false;
      return reorder.grab(color);
    }

    function drop() {
      reorder.drop();
    }

    function cancel() {
      reorder.cancel();
    }

    function isDisabled(): boolean {
      return context.store.get().disabled;
    }

    return {
      roving,
      recovery,
      reorder,
      select,
      selectSecondary,
      remove,
      move,
      grab,
      drop,
      cancel,
      isDisabled,
      items: () => {
        const state = context.store.get();
        const active = context.options().activeColor?.toLowerCase();
        return reorder.order(state).map((color, index) => ({
          value: color,
          index,
          active: active === color.toLowerCase(),
          grabbed: reorder.moving(state, color),
        }));
      },
    };
  },

  slots: (slot) => ({
    root: slot<{}, ShadeRampRootState>({
      role: "listbox",
      keys: {
        none: "Option items manage horizontal roving focus and reorder keys.",
      },
      state: (state, { api }) => {
        const order = api.reorder.order(state);
        return {
          order,
          reordering: state.draft !== null,
          grabbed: state.draft?.key ?? null,
          disabled: state.disabled,
        };
      },
      attrs: (state) => ({
        "aria-orientation": "horizontal",
        "aria-roledescription": "shading ramp",
        "aria-disabled": state.disabled ? "true" : undefined,
        "data-reordering": state.draft ? "" : undefined,
        "data-disabled": state.disabled ? "" : undefined,
      }),
    }),

    item: slot<ShadeRampItemProps, ShadeRampItemState>({
      role: "option",
      focus: "roving",
      props: {
        value: "string",
        index: "number",
        setSize: "number",
        active: "boolean",
        label: "string",
      },
      selects: selects<ShadeRampState, any, ShadeRampItemProps>({
        focused: ({ key }) => [key, null],
      }),
      state: (state, { api, key, props }) => ({
        focused: state.focused === key,
        active: Boolean(props.active),
        grabbed: api.reorder.moving(state, key),
        dragging: api.reorder.dragging(state, key),
      }),
      attrs: (state, part) => {
        const grabbed = part.api.reorder.moving(state, part.key);
        const dragging = part.api.reorder.dragging(state, part.key);
        return {
          tabindex: part.api.roving.tabIndex(state, part),
          "aria-selected": part.props.active ? "true" : "false",
          "aria-label":
            part.props.label ??
            `Shade ${part.props.index + 1} of ${part.props.setSize}: ${part.props.value.toUpperCase()}`,
          "aria-roledescription": "reorderable swatch",
          "aria-posinset": String(part.props.index + 1),
          "aria-setsize": String(Math.max(1, part.props.setSize)),
          "data-focused": state.focused === part.key ? "" : undefined,
          "data-active": part.props.active ? "" : undefined,
          "data-grabbed": grabbed ? "" : undefined,
          "data-dragging": dragging ? "" : undefined,
        };
      },
      press: ({ api, props }, event) => {
        const altKey = "altKey" in event && Boolean((event as MouseEvent | KeyboardEvent).altKey);
        if (altKey) {
          api.selectSecondary(props.value);
        } else {
          api.select(props.value);
        }
      },
      on: {
        keydown(event, { el, api, key, props }) {
          if (!el) return;
          if (api.reorder.keydown(event, key)) return;

          if (
            (event.key === "Delete" || event.key === "Backspace") &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            event.preventDefault();
            api.remove(props.value);
            return;
          }

          api.roving.keydown(event, el);
        },
        pointerdown(event, { api, key }) {
          if (event.button !== 0) return;
          api.reorder.pointerdown(event, key);
        },
        contextmenu(event, { api, props }) {
          event.preventDefault();
          api.selectSecondary(props.value);
        },
      },
      bind(el, part) {
        const unbindRoving = part.api.roving.bind(el, part);
        const unbindRecovery = part.api.recovery.bind(el, part);
        const unbindReorder = part.api.reorder.bind(el, part);
        return () => {
          unbindReorder();
          unbindRecovery();
          unbindRoving();
        };
      },
    }),
  }),

  agent: {
    actions: ["move", "select", "selectSecondary", "remove", "grab", "drop", "cancel"],
    items: (api) => api.items(),
  },
});
