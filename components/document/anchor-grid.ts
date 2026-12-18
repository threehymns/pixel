import {
  createChange,
  createRovingFocus,
  definePrimitive,
  selects,
} from "@ui-sdk/core";
import type { AnchorId } from "../../utils/documentSizing";

export type AnchorGridChangeReason = "cell-press" | "keyboard" | "imperative";

export interface AnchorGridOptions {
  value?: AnchorId;
  defaultValue?: AnchorId;
  disabled?: boolean;
  onValueChange?: (value: AnchorId, details: { reason: AnchorGridChangeReason }) => void;
}

export interface AnchorGridState {
  value: AnchorId;
  focused: string | null;
  disabled: boolean;
}

export interface AnchorGridRootState {
  disabled: boolean;
}

export interface AnchorGridRowProps {
  rowIndex: number;
}

export interface AnchorGridCellProps {
  value: AnchorId;
  label: string;
  rowIndex: number;
  colIndex: number;
  disabled?: boolean;
}

export interface AnchorGridCellState {
  selected: boolean;
  focused: boolean;
  disabled: boolean;
}

const GRID_SIZE = 3;

export function computeAnchorGridMove(
  key: string,
  row: number,
  col: number,
  options: { rtl?: boolean; ctrlOrMeta?: boolean } = {}
): { row: number; col: number } | undefined {
  const rtl = Boolean(options.rtl);
  const ctrlOrMeta = Boolean(options.ctrlOrMeta);
  const forward = rtl ? "ArrowLeft" : "ArrowRight";
  const backward = rtl ? "ArrowRight" : "ArrowLeft";

  switch (key) {
    case forward:
      return { row, col: Math.min(GRID_SIZE - 1, col + 1) };
    case backward:
      return { row, col: Math.max(0, col - 1) };
    case "ArrowDown":
      return { row: Math.min(GRID_SIZE - 1, row + 1), col };
    case "ArrowUp":
      return { row: Math.max(0, row - 1), col };
    case "Home":
      return ctrlOrMeta ? { row: 0, col: 0 } : { row, col: 0 };
    case "End":
      return ctrlOrMeta
        ? { row: GRID_SIZE - 1, col: GRID_SIZE - 1 }
        : { row, col: GRID_SIZE - 1 };
    default:
      return undefined;
  }
}

export const anchorGrid = definePrimitive({
  name: "anchor-grid",

  options: {
    value: "string",
    defaultValue: "string",
    disabled: "boolean",
    onValueChange: "callback",
  },

  state: (options: AnchorGridOptions): AnchorGridState => ({
    value: options.value ?? options.defaultValue ?? "cc",
    focused: null,
    disabled: Boolean(options.disabled),
  }),

  sync: (options: AnchorGridOptions) => ({
    disabled: Boolean(options.disabled),
    ...(options.value === undefined ? {} : { value: options.value }),
  }),

  api(context) {
    const change = createChange<AnchorGridOptions, AnchorGridState>(context);

    const roving = createRovingFocus<AnchorGridState, AnchorGridCellProps>(
      context,
      {
        slot: "cell",
        key: "focused",
        remember: true,
        preferred: (item) => item.props.value === context.store.get().value,
        claims: (state, item) => item.props.value === state.value,
        move(event, { from, items, rtl }) {
          if (event.altKey) return undefined;
          const nextCoords = computeAnchorGridMove(
            event.key,
            from.props.rowIndex,
            from.props.colIndex,
            { rtl, ctrlOrMeta: event.ctrlKey || event.metaKey }
          );
          if (!nextCoords) return undefined;
          const target = items.find(
            (item) =>
              item.props.rowIndex === nextCoords.row &&
              item.props.colIndex === nextCoords.col &&
              !item.props.disabled
          );
          return target?.key ?? from.key;
        },
      }
    );

    function selectAnchor(
      next: AnchorId,
      reason: AnchorGridChangeReason = "imperative",
      event?: Event
    ): boolean {
      if (context.store.get().disabled) return false;
      const items = roving.items();
      const target = items.find((item) => item.props.value === next);
      if (target?.props.disabled) return false;
      if (target) {
        roving.remember(target.key);
      }
      return change("value", next, { reason, event });
    }

    function isDisabled(): boolean {
      return context.store.get().disabled;
    }

    return {
      roving,
      selectAnchor,
      isDisabled,
      getValue: () => context.store.get().value,
      items: () => {
        const current = context.store.get().value;
        return roving.items().map((item) => ({
          value: item.props.value,
          label: item.props.label,
          rowIndex: item.props.rowIndex,
          colIndex: item.props.colIndex,
          selected: item.props.value === current,
        }));
      },
    };
  },

  slots: (slot) => ({
    root: slot<{}, AnchorGridRootState>({
      role: "grid",
      keys: {
        none: "Gridcells handle 2D roving arrows, Home/End, and Space/Enter anchor selection.",
      },
      state: (state) => ({
        disabled: state.disabled,
      }),
      attrs: (state) => ({
        "aria-colcount": String(GRID_SIZE),
        "aria-rowcount": String(GRID_SIZE),
        "aria-disabled": state.disabled ? "true" : undefined,
        "data-disabled": state.disabled ? "" : undefined,
      }),
    }),

    row: slot<AnchorGridRowProps>({
      role: "row",
      props: {
        rowIndex: "number",
      },
      attrs: (_state, { props }) => ({
        "aria-rowindex": String(props.rowIndex + 1),
      }),
    }),

    cell: slot<AnchorGridCellProps, AnchorGridCellState>({
      role: "gridcell",
      focus: "roving",
      props: {
        value: "string",
        label: "string",
        rowIndex: "number",
        colIndex: "number",
        disabled: "boolean",
      },
      selects: selects<AnchorGridState, any, AnchorGridCellProps>({
        value: ({ props }) => [props.value],
        focused: ({ key }) => [key, null],
      }),
      state: (state, { key, props }) => ({
        selected: state.value === props.value,
        focused: state.focused === key,
        disabled: Boolean(state.disabled || props.disabled),
      }),
      attrs: (state, part) => {
        const disabled = Boolean(state.disabled || part.props.disabled);
        const selected = state.value === part.props.value;
        return {
          tabindex: disabled ? "-1" : part.api.roving.tabIndex(state, part),
          "aria-label": part.props.label,
          "aria-selected": selected ? "true" : "false",
          "aria-colindex": String(part.props.colIndex + 1),
          "aria-rowindex": String(part.props.rowIndex + 1),
          "aria-disabled": disabled ? "true" : undefined,
          "data-selected": selected ? "" : undefined,
          "data-focused": state.focused === part.key ? "" : undefined,
          "data-disabled": disabled ? "" : undefined,
        };
      },
      on: {
        click(event, { api, props }) {
          if (api.isDisabled() || props.disabled) return;
          api.selectAnchor(props.value, "cell-press", event);
        },
        keydown(event, { el, api, props }) {
          if (!el || api.isDisabled() || props.disabled) return;
          const moved = api.roving.keydown(event, el);
          if (moved) return;

          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            api.selectAnchor(props.value, "keyboard", event);
          }
        },
      },
      bind(el, part) {
        return part.api.roving.bind(el, part);
      },
    }),
  }),

  agent: {
    actions: ["selectAnchor"],
    closed: true,
    items: (api) => api.items(),
  },
});
