import {
  createFocusRecovery,
  createRovingFocus,
  definePrimitive,
  isRTL,
  selects,
} from "@ui-sdk/core";

export interface TimelineCelCoord {
  layerId: string;
  frameIndex: number;
}

export interface TimelineGridOptions {
  rowCount: number;
  colCount: number;
  onActivateCel?: (layerId: string, frameIndex: number, shiftKey: boolean) => void;
  onExtendCelSelection?: (from: TimelineCelCoord, to: TimelineCelCoord) => void;
  onClearCel?: (layerId: string, frameIndex: number) => void;
  onReorderFrame?: (frameIndex: number, delta: -1 | 1) => void;
  onEditFrameDuration?: (frameIndex: number) => void;
}

export interface TimelineGridState {
  focused: string | null;
}

export interface TimelineGridRowProps {
  rowIndex: number;
}

export interface TimelineGridCellProps {
  value: string;
  layerId: string;
  frameIndex: number;
  rowIndex: number;
  colIndex: number;
  active?: boolean;
  selected?: boolean;
  hasContent?: boolean;
  locked?: boolean;
  isGroup?: boolean;
}

export interface TimelineGridCellState {
  focused: boolean;
  active: boolean;
  selected: boolean;
  hasContent: boolean;
  locked: boolean;
  isGroup: boolean;
}

export function computeDopeSheetMove(
  key: string,
  currentRow: number,
  currentCol: number,
  rowCount: number,
  colCount: number,
  options: { rtl?: boolean; ctrlOrMeta?: boolean } = {}
): { row: number; col: number } | undefined {
  if (rowCount <= 0 || colCount <= 0) return undefined;
  const maxRow = rowCount - 1;
  const maxCol = colCount - 1;
  const row = Math.max(0, Math.min(maxRow, currentRow));
  const col = Math.max(0, Math.min(maxCol, currentCol));
  const rtl = Boolean(options.rtl);
  const ctrlOrMeta = Boolean(options.ctrlOrMeta);

  const forward = rtl ? "ArrowLeft" : "ArrowRight";
  const backward = rtl ? "ArrowRight" : "ArrowLeft";

  switch (key) {
    case forward:
      return { row, col: Math.min(maxCol, col + 1) };
    case backward:
      return { row, col: Math.max(0, col - 1) };
    case "ArrowDown":
      return { row: Math.min(maxRow, row + 1), col };
    case "ArrowUp":
      return { row: Math.max(0, row - 1), col };
    case "Home":
      return ctrlOrMeta ? { row: 0, col: 0 } : { row, col: 0 };
    case "End":
      return ctrlOrMeta ? { row: maxRow, col: maxCol } : { row, col: maxCol };
    case "PageDown":
      return { row: Math.min(maxRow, row + 4), col };
    case "PageUp":
      return { row: Math.max(0, row - 4), col };
    default:
      return undefined;
  }
}

export const timelineGrid = definePrimitive({
  name: "timeline-grid",

  options: {
    rowCount: "number",
    colCount: "number",
    onActivateCel: "callback",
    onExtendCelSelection: "callback",
    onClearCel: "callback",
    onReorderFrame: "callback",
    onEditFrameDuration: "callback",
  },

  state: (_options: TimelineGridOptions): TimelineGridState => ({
    focused: null,
  }),

  api(context) {
    const roving = createRovingFocus<TimelineGridState, TimelineGridCellProps>(
      context,
      {
        slot: "cell",
        key: "focused",
        remember: true,
        preferred: (item) => Boolean(item.props.active || item.props.selected),
        claims: (_state, item) =>
          item.props.rowIndex === 0 && item.props.colIndex === 0,
        move(event, { from, items, rtl }) {
          if (event.altKey) return undefined;
          const opts = context.options();
          const rowCount = Math.max(
            opts.rowCount || 0,
            items.reduce((m, it) => Math.max(m, it.props.rowIndex + 1), 0)
          );
          const colCount = Math.max(
            opts.colCount || 0,
            items.reduce((m, it) => Math.max(m, it.props.colIndex + 1), 0)
          );
          const next = computeDopeSheetMove(
            event.key,
            from.props.rowIndex,
            from.props.colIndex,
            rowCount,
            colCount,
            { rtl, ctrlOrMeta: event.ctrlKey || event.metaKey }
          );
          if (!next) return undefined;
          const match = items.find(
            (item) =>
              item.props.rowIndex === next.row && item.props.colIndex === next.col
          );
          return match?.key ?? from.key;
        },
      }
    );

    const recovery = createFocusRecovery<TimelineGridCellProps>({
      fallback(lost) {
        const items = roving.items();
        if (items.length === 0) return null;
        let best = items[0];
        let bestDist = Infinity;
        for (const item of items) {
          const dist =
            Math.abs(item.props.rowIndex - lost.props.rowIndex) * 1000 +
            Math.abs(item.props.colIndex - lost.props.colIndex);
          if (dist < bestDist) {
            bestDist = dist;
            best = item;
          }
        }
        return best.el;
      },
    });

    function findCel(layerId: string, frameIndex: number) {
      return roving
        .items()
        .find(
          (item) =>
            item.props.layerId === layerId &&
            item.props.frameIndex === frameIndex
        );
    }

    function focusCel(layerId: string, frameIndex: number) {
      const target = findCel(layerId, frameIndex);
      if (target) {
        roving.focus(target.key);
      }
    }

    function activateCel(layerId: string, frameIndex: number, shiftKey = false) {
      focusCel(layerId, frameIndex);
      context.options().onActivateCel?.(layerId, frameIndex, shiftKey);
    }

    function clearCel(layerId: string, frameIndex: number) {
      const target = findCel(layerId, frameIndex);
      if (target?.props.locked || target?.props.isGroup) return;
      context.options().onClearCel?.(layerId, frameIndex);
    }

    return {
      roving,
      recovery,
      focusCel,
      activateCel,
      clearCel,
      gridDims() {
        const opts = context.options();
        return {
          rows: Math.max(0, Math.floor(opts.rowCount || 0)),
          cols: Math.max(0, Math.floor(opts.colCount || 0)),
        };
      },
      extendSelection(from: TimelineCelCoord, to: TimelineCelCoord) {
        context.options().onExtendCelSelection?.(from, to);
      },
      reorderFrame(frameIndex: number, delta: -1 | 1) {
        context.options().onReorderFrame?.(frameIndex, delta);
      },
      editFrameDuration(frameIndex: number) {
        context.options().onEditFrameDuration?.(frameIndex);
      },
      items: () =>
        roving.items().map((item) => ({
          layerId: item.props.layerId,
          frameIndex: item.props.frameIndex,
          rowIndex: item.props.rowIndex,
          colIndex: item.props.colIndex,
          active: Boolean(item.props.active),
          selected: Boolean(item.props.selected),
          hasContent: Boolean(item.props.hasContent),
          locked: Boolean(item.props.locked),
        })),
    };
  },

  slots: (slot) => ({
    root: slot({
      role: "grid",
      keys: {
        none: "Gridcells handle 2D roving arrow, Home, End, Shift range, and cel actions.",
      },
      attrs: (_state, { api }) => {
        const { rows, cols } = api.gridDims();
        return {
          "aria-multiselectable": "true",
          "aria-rowcount": String(rows),
          "aria-colcount": String(cols),
        };
      },
    }),

    row: slot<TimelineGridRowProps>({
      role: "row",
      props: {
        rowIndex: "number",
      },
      attrs: (_state, { props }) => ({
        "aria-rowindex": String(props.rowIndex + 1),
      }),
    }),

    cell: slot<TimelineGridCellProps, TimelineGridCellState>({
      role: "gridcell",
      focus: "roving",
      props: {
        value: "string",
        layerId: "string",
        frameIndex: "number",
        rowIndex: "number",
        colIndex: "number",
        active: "boolean",
        selected: "boolean",
        hasContent: "boolean",
        locked: "boolean",
        isGroup: "boolean",
      },
      selects: selects<TimelineGridState, any, TimelineGridCellProps>({
        focused: ({ key }) => [key, null],
      }),
      state: (state, { key, props }) => ({
        focused: state.focused === key,
        active: Boolean(props.active),
        selected: Boolean(props.selected),
        hasContent: Boolean(props.hasContent),
        locked: Boolean(props.locked),
        isGroup: Boolean(props.isGroup),
      }),
      attrs: (state, part) => ({
        tabindex: part.api.roving.tabIndex(state, part),
        "aria-selected": part.props.selected ? "true" : "false",
        "aria-current": part.props.active ? "true" : undefined,
        "aria-rowindex": String(part.props.rowIndex + 1),
        "aria-colindex": String(part.props.colIndex + 1),
        "data-focused": state.focused === part.key ? "" : undefined,
        "data-active": part.props.active ? "" : undefined,
        "data-selected": part.props.selected ? "" : undefined,
        "data-has-content": part.props.hasContent ? "" : undefined,
        "data-locked": part.props.locked ? "" : undefined,
        "data-group": part.props.isGroup ? "" : undefined,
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
            api.reorderFrame(props.frameIndex, delta);
            return;
          }

          const moved = api.roving.keydown(event, el);
          if (moved) {
            if (moved.from !== moved.key) {
              const items = api.roving.items();
              const fromItem = items.find((item) => item.key === moved.from);
              const toItem = items.find((item) => item.key === moved.key);
              if (fromItem && toItem) {
                if (moved.shift) {
                  api.extendSelection(
                    {
                      layerId: fromItem.props.layerId,
                      frameIndex: fromItem.props.frameIndex,
                    },
                    {
                      layerId: toItem.props.layerId,
                      frameIndex: toItem.props.frameIndex,
                    }
                  );
                } else {
                  api.activateCel(
                    toItem.props.layerId,
                    toItem.props.frameIndex,
                    false
                  );
                }
              }
            }
            return;
          }

          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            api.activateCel(props.layerId, props.frameIndex, event.shiftKey);
            return;
          }

          if (event.key === "F2") {
            event.preventDefault();
            api.editFrameDuration(props.frameIndex);
            return;
          }

          if (
            (event.key === "Delete" || event.key === "Backspace") &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            event.preventDefault();
            api.clearCel(props.layerId, props.frameIndex);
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
    actions: ["focusCel", "activateCel", "clearCel"],
    items: (api) => api.items(),
  },
});
