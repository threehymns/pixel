import {
  createFocusRecovery,
  createRovingFocus,
  createTypeahead,
  definePrimitive,
  isTypeaheadKey,
  selects,
} from "@ui-sdk/core";

export interface HistoryListOptions {
  activeStepIndex: number;
  count: number;
  onJumpToStep?: (stepIndex: number) => void;
  onCreateSnapshotFromStep?: (stepIndex: number) => void;
  onPurgeAfterStep?: (stepIndex: number) => void;
}

export interface HistoryListState {
  focused: string | null;
}

export interface HistoryListItemProps {
  value: string;
  stepIndex: number;
  listIndex: number;
  action: string;
  active?: boolean;
  future?: boolean;
  saved?: boolean;
  branchCount?: number;
}

export interface HistoryListItemState {
  focused: boolean;
  active: boolean;
  future: boolean;
  saved: boolean;
  branched: boolean;
}

export function computeHistoryListMove(
  key: string,
  currentIndex: number,
  count: number,
  pageSize = 6
): number | undefined {
  if (count <= 0 || currentIndex < 0 || currentIndex >= count) return undefined;
  const lastIndex = count - 1;
  switch (key) {
    case "ArrowUp":
      return Math.max(0, currentIndex - 1);
    case "ArrowDown":
      return Math.min(lastIndex, currentIndex + 1);
    case "Home":
      return 0;
    case "End":
      return lastIndex;
    case "PageUp":
      return Math.max(0, currentIndex - pageSize);
    case "PageDown":
      return Math.min(lastIndex, currentIndex + pageSize);
    default:
      return undefined;
  }
}

export const historyList = definePrimitive({
  name: "history-list",

  options: {
    activeStepIndex: "number",
    count: "number",
    onJumpToStep: "callback",
    onCreateSnapshotFromStep: "callback",
    onPurgeAfterStep: "callback",
  },

  state: (_options: HistoryListOptions): HistoryListState => ({
    focused: null,
  }),

  api(context) {
    const roving = createRovingFocus<HistoryListState, HistoryListItemProps>(
      context,
      {
        slot: "item",
        key: "focused",
        remember: true,
        preferred: (item) => Boolean(item.props.active),
        claims: (_state, item) => item.props.listIndex === 0,
        move(event, { from, items }) {
          if (event.altKey || event.ctrlKey || event.metaKey) return undefined;
          const currentIndex = items.findIndex((item) => item.key === from.key);
          const nextIndex = computeHistoryListMove(
            event.key,
            currentIndex,
            items.length
          );
          if (nextIndex === undefined) return undefined;
          return items[nextIndex]?.key ?? from.key;
        },
      }
    );

    const recovery = createFocusRecovery<HistoryListItemProps>({
      fallback(lost) {
        const items = roving.items();
        if (items.length === 0) return null;
        const targetIdx = Math.min(lost.props.listIndex, items.length - 1);
        return items[Math.max(0, targetIdx)]?.el ?? items[0].el;
      },
    });

    const typeahead = createTypeahead();

    function focusStep(stepIndex: number) {
      const target = roving
        .items()
        .find((item) => item.props.stepIndex === stepIndex);
      if (target) {
        roving.focus(target.key);
      }
    }

    function jumpToStep(stepIndex: number) {
      focusStep(stepIndex);
      context.options().onJumpToStep?.(stepIndex);
    }

    function createSnapshotFromStep(stepIndex: number) {
      context.options().onCreateSnapshotFromStep?.(stepIndex);
    }

    function purgeAfterStep(stepIndex: number) {
      context.options().onPurgeAfterStep?.(stepIndex);
    }

    function handleTypeaheadKey(key: string, currentKey: string): boolean {
      const items = roving.items();
      if (items.length === 0) return false;
      const currentIdx = items.findIndex((item) => item.key === currentKey);
      const matchIdx = typeahead(
        key,
        items.map((item) => item.props.action),
        currentIdx
      );
      if (matchIdx === -1) return false;
      const matched = items[matchIdx];
      if (!matched) return false;
      roving.focus(matched.key);
      context.options().onJumpToStep?.(matched.props.stepIndex);
      return true;
    }

    return {
      roving,
      recovery,
      typeahead,
      focusStep,
      jumpToStep,
      createSnapshotFromStep,
      purgeAfterStep,
      handleTypeaheadKey,
      items: () =>
        roving.items().map((item) => ({
          id: item.props.value,
          stepIndex: item.props.stepIndex,
          action: item.props.action,
          active: Boolean(item.props.active),
          future: Boolean(item.props.future),
          saved: Boolean(item.props.saved),
          branchCount: item.props.branchCount ?? 0,
        })),
    };
  },

  slots: (slot) => ({
    root: slot({
      role: "listbox",
      keys: {
        none: "History step options handle roving arrow navigation, typeahead, and jump-to-step.",
      },
      attrs: () => ({
        "aria-orientation": "vertical",
      }),
    }),

    item: slot<HistoryListItemProps, HistoryListItemState>({
      role: "option",
      focus: "roving",
      props: {
        value: "string",
        stepIndex: "number",
        listIndex: "number",
        action: "string",
        active: "boolean",
        future: "boolean",
        saved: "boolean",
        branchCount: "number",
      },
      selects: selects<HistoryListState, any, HistoryListItemProps>({
        focused: ({ key }) => [key, null],
      }),
      state: (state, { key, props }) => ({
        focused: state.focused === key,
        active: Boolean(props.active),
        future: Boolean(props.future),
        saved: Boolean(props.saved),
        branched: (props.branchCount ?? 0) > 0,
      }),
      attrs: (state, part) => {
        const suffixParts: string[] = [];
        if (part.props.saved) suffixParts.push("saved");
        if ((part.props.branchCount ?? 0) > 0) {
          suffixParts.push(`${part.props.branchCount} alternate futures`);
        }
        if (part.props.future) suffixParts.push("undone");
        const suffix = suffixParts.length > 0 ? `, ${suffixParts.join(", ")}` : "";
        return {
          tabindex: part.api.roving.tabIndex(state, part),
          "aria-label": `Step ${part.props.stepIndex + 1}: ${part.props.action}${suffix}`,
          "aria-selected": part.props.active ? "true" : "false",
          "aria-current": part.props.active ? "step" : undefined,
          "data-focused": state.focused === part.key ? "" : undefined,
          "data-active": part.props.active ? "" : undefined,
          "data-future": part.props.future ? "" : undefined,
          "data-saved": part.props.saved ? "" : undefined,
          "data-branched": (part.props.branchCount ?? 0) > 0 ? "" : undefined,
        };
      },
      press: ({ api, el, props }, event) => {
        if (!el) return;
        // Let nested inline branch/action controls handle their own click events.
        if (event.target instanceof HTMLElement && event.target.closest("button,[role='button']")) {
          return;
        }
        api.jumpToStep(props.stepIndex);
      },
      on: {
        keydown(event, { el, api, key, props }) {
          if (!el) return;
          if (event.target instanceof HTMLElement && event.target !== el) {
            return;
          }

          const moved = api.roving.keydown(event, el);
          if (moved) {
            const toItem = api.roving.items().find((item) => item.key === moved.key);
            if (toItem) {
              api.jumpToStep(toItem.props.stepIndex);
            }
            return;
          }

          if (
            (event.key === "Enter" || event.key === " ") &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            if (event.key === " " && api.typeahead.active()) {
              if (api.handleTypeaheadKey(event.key, key)) {
                event.preventDefault();
                return;
              }
            }
            event.preventDefault();
            api.jumpToStep(props.stepIndex);
            return;
          }

          if (
            (event.key === "Delete" || event.key === "Backspace") &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            event.preventDefault();
            api.purgeAfterStep(props.stepIndex);
            return;
          }

          if (isTypeaheadKey(event)) {
            if (api.handleTypeaheadKey(event.key, key)) {
              event.preventDefault();
            }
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
    actions: [
      "focusStep",
      "jumpToStep",
      "createSnapshotFromStep",
      "purgeAfterStep",
    ],
    items: (api) => api.items(),
  },
});
