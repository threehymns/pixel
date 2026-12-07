import {
  createFocusRecovery,
  createRovingFocus,
  definePrimitive,
  isRTL,
  selects,
} from "@ui-sdk/core";

export type SwatchActivateRole = "primary" | "secondary";

export interface PaletteGridOptions {
  columns: number;
  count: number;
  locked?: boolean;
  onActivateSwatch?: (index: number, role: SwatchActivateRole) => void;
  onExtendSelection?: (fromIndex: number, toIndex: number) => void;
  onEditSwatch?: (index: number) => void;
  onDeleteSwatch?: (index: number) => void;
  onMoveSwatch?: (index: number, delta: -1 | 1) => void;
}

export interface PaletteGridState {
  focused: string | null;
}

export interface PaletteGridRowProps {
  rowIndex: number;
}

export interface PaletteGridCellProps {
  value: string;
  index: number;
  color: string;
  label?: string;
  selected?: boolean;
  primary?: boolean;
  secondary?: boolean;
  used?: boolean;
  colIndex: number;
  rowIndex: number;
}

export interface PaletteGridCellState {
  focused: boolean;
  selected: boolean;
  primary: boolean;
  secondary: boolean;
  used: boolean;
}

export function computeFlowingGridMove(
  key: string,
  currentIndex: number,
  count: number,
  columns: number,
  options: { rtl?: boolean; ctrlOrMeta?: boolean } = {}
): number | undefined {
  if (count <= 0 || currentIndex < 0 || currentIndex >= count) return undefined;
  const cols = Math.max(1, Math.floor(columns));
  const rtl = Boolean(options.rtl);
  const ctrlOrMeta = Boolean(options.ctrlOrMeta);
  const lastIndex = count - 1;
  const currentRow = Math.floor(currentIndex / cols);
  const lastRow = Math.floor(lastIndex / cols);

  const forward = rtl ? "ArrowLeft" : "ArrowRight";
  const backward = rtl ? "ArrowRight" : "ArrowLeft";

  switch (key) {
    case forward:
      return Math.min(lastIndex, currentIndex + 1);
    case backward:
      return Math.max(0, currentIndex - 1);
    case "ArrowDown": {
      const next = currentIndex + cols;
      if (next <= lastIndex) return next;
      // Short last row: Down from an overhang column lands on the last swatch.
      return currentRow < lastRow ? lastIndex : currentIndex;
    }
    case "ArrowUp":
      return currentIndex - cols >= 0 ? currentIndex - cols : currentIndex;
    case "Home":
      return ctrlOrMeta ? 0 : currentRow * cols;
    case "End":
      return ctrlOrMeta
        ? lastIndex
        : Math.min(lastIndex, (currentRow + 1) * cols - 1);
    case "PageDown":
      return Math.min(lastIndex, currentIndex + cols * 4);
    case "PageUp":
      return Math.max(0, currentIndex - cols * 4);
    default:
      return undefined;
  }
}

export const paletteGrid = definePrimitive({
  name: "palette-grid",

  options: {
    columns: "number",
    count: "number",
    locked: "boolean",
    onActivateSwatch: "callback",
    onExtendSelection: "callback",
    onEditSwatch: "callback",
    onDeleteSwatch: "callback",
    onMoveSwatch: "callback",
  },

  state: (_options: PaletteGridOptions): PaletteGridState => ({
    focused: null,
  }),

  api(context) {
    const roving = createRovingFocus<PaletteGridState, PaletteGridCellProps>(
      context,
      {
        slot: "cell",
        key: "focused",
        remember: true,
        preferred: (item) => Boolean(item.props.primary || item.props.selected),
        claims: (_state, item) => item.props.index === 0,
        move(event, { from, items, rtl }) {
          if (event.altKey) return undefined;
          const currentIndex = items.findIndex((item) => item.key === from.key);
          const nextIndex = computeFlowingGridMove(
            event.key,
            currentIndex,
            items.length,
            context.options().columns,
            { rtl, ctrlOrMeta: event.ctrlKey || event.metaKey }
          );
          if (nextIndex === undefined) return undefined;
          return items[nextIndex]?.key ?? from.key;
        },
      }
    );

    const recovery = createFocusRecovery<PaletteGridCellProps>({
      fallback(lost) {
        const items = roving.items();
        if (items.length === 0) return null;
        const targetIdx = Math.min(lost.props.index, items.length - 1);
        return items[Math.max(0, targetIdx)]?.el ?? items[0].el;
      },
    });

    function focusSwatch(index: number) {
      const items = roving.items();
      const target = items[index];
      if (target) {
        roving.focus(target.key);
      }
    }

    function selectPrimary(index: number) {
      focusSwatch(index);
      context.options().onActivateSwatch?.(index, "primary");
    }

    function selectSecondary(index: number) {
      focusSwatch(index);
      context.options().onActivateSwatch?.(index, "secondary");
    }

    return {
      roving,
      recovery,
      focusSwatch,
      selectPrimary,
      selectSecondary,
      gridDims() {
        const opts = context.options();
        const cols = Math.max(1, Math.floor(opts.columns || 1));
        const count = Math.max(0, Math.floor(opts.count || 0));
        return { cols, rows: count === 0 ? 0 : Math.ceil(count / cols) };
      },
      extendSelection(fromIndex: number, toIndex: number) {
        context.options().onExtendSelection?.(fromIndex, toIndex);
      },
      activateFromKey(index: number, role: SwatchActivateRole) {
        context.options().onActivateSwatch?.(index, role);
      },
      editFromKey(index: number) {
        context.options().onEditSwatch?.(index);
      },
      deleteFromKey(index: number) {
        if (context.options().locked) return;
        context.options().onDeleteSwatch?.(index);
      },
      moveFromKey(index: number, delta: -1 | 1) {
        if (context.options().locked) return;
        const nextIndex = index + delta;
        const count = context.options().count;
        if (nextIndex < 0 || nextIndex >= count) return;
        context.options().onMoveSwatch?.(index, delta);
        queueMicrotask(() => focusSwatch(nextIndex));
      },
      items: () =>
        roving.items().map((item) => ({
          index: item.props.index,
          color: item.props.color,
          label: item.props.label,
          selected: Boolean(item.props.selected),
          primary: Boolean(item.props.primary),
          secondary: Boolean(item.props.secondary),
        })),
    };
  },

  slots: (slot) => ({
    root: slot({
      role: "grid",
      keys: {
        none: "Gridcells handle 2D roving arrow, Home, End, and swatch actions.",
      },
      attrs: (_state, { api }) => {
        const { cols, rows } = api.gridDims();
        return {
          "aria-multiselectable": "true",
          "aria-colcount": String(cols),
          "aria-rowcount": String(rows),
        };
      },
    }),

    row: slot<PaletteGridRowProps>({
      role: "row",
      props: {
        rowIndex: "number",
      },
      attrs: (_state, { props }) => ({
        "aria-rowindex": String(props.rowIndex + 1),
      }),
    }),

    cell: slot<PaletteGridCellProps, PaletteGridCellState>({
      role: "gridcell",
      focus: "roving",
      props: {
        value: "string",
        index: "number",
        color: "string",
        label: "string",
        selected: "boolean",
        primary: "boolean",
        secondary: "boolean",
        used: "boolean",
        colIndex: "number",
        rowIndex: "number",
      },
      selects: selects<PaletteGridState, any, PaletteGridCellProps>({
        focused: ({ key }) => [key, null],
      }),
      state: (state, { key, props }) => ({
        focused: state.focused === key,
        selected: Boolean(props.selected),
        primary: Boolean(props.primary),
        secondary: Boolean(props.secondary),
        used: Boolean(props.used),
      }),
      attrs: (state, part) => ({
        tabindex: part.api.roving.tabIndex(state, part),
        "aria-selected": part.props.selected ? "true" : "false",
        "aria-colindex": String(part.props.colIndex + 1),
        "aria-rowindex": String(part.props.rowIndex + 1),
        "data-focused": state.focused === part.key ? "" : undefined,
        "data-selected": part.props.selected ? "" : undefined,
        "data-primary": part.props.primary ? "" : undefined,
        "data-secondary": part.props.secondary ? "" : undefined,
        "data-used": part.props.used ? "" : undefined,
      }),
      on: {
        keydown(event, { el, api, props }) {
          if (!el) return;

          if (
            event.altKey &&
            (event.key === "ArrowLeft" || event.key === "ArrowRight")
          ) {
            event.preventDefault();
            const rtl = isRTL(el);
            const delta: -1 | 1 =
              event.key === "ArrowRight" ? (rtl ? -1 : 1) : rtl ? 1 : -1;
            api.moveFromKey(props.index, delta);
            return;
          }

          const moved = api.roving.keydown(event, el);
          if (moved) {
            if (moved.shift && moved.from !== moved.key) {
              const items = api.roving.items();
              const fromItem = items.find((item) => item.key === moved.from);
              const toItem = items.find((item) => item.key === moved.key);
              if (fromItem && toItem) {
                api.extendSelection(fromItem.props.index, toItem.props.index);
              }
            }
            return;
          }

          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            api.activateFromKey(
              props.index,
              event.shiftKey ? "secondary" : "primary"
            );
            return;
          }

          if (
            (event.key === "e" || event.key === "E") &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            event.preventDefault();
            api.editFromKey(props.index);
            return;
          }

          if (
            (event.key === "Delete" || event.key === "Backspace") &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            event.preventDefault();
            api.deleteFromKey(props.index);
          }
        },
      },
      bind(el, part) {
        const unbindRoving = part.api.roving.bind(el, part);
        const unbindRecovery = part.api.recovery.bind(el, part);
        return () => {
          unbindRoving();
          unbindRecovery();
        };
      },
    }),
  }),

  agent: {
    actions: ["focusSwatch", "selectPrimary", "selectSecondary"],
    items: (api) => api.items(),
  },
});
