import {
  createFocusRecovery,
  createRovingFocus,
  createTypeahead,
  definePrimitive,
  isRTL,
  isTypeaheadKey,
  selects,
} from "@ui-sdk/core";

export interface LayerTreeOptions {
  activeId?: string;
  count: number;
  onSelectLayer?: (
    id: string,
    modifiers: { shift: boolean; ctrlOrMeta: boolean }
  ) => void;
  onExtendSelection?: (fromId: string, toId: string) => void;
  onSelectAll?: () => void;
  onToggleExpand?: (id: string, recursive: boolean) => void;
  onToggleVisibility?: (id: string, solo: boolean) => void;
  onToggleAlphaLock?: (id: string) => void;
  onRenameLayer?: (id: string) => void;
  onDeleteSelected?: () => void;
  onOpenProperties?: (id: string) => void;
  onQuickOpacity?: (digit: string) => void;
}

export interface LayerTreeState {
  focused: string | null;
}

export interface LayerTreeItemProps {
  value: string;
  index: number;
  name: string;
  level: number;
  posInSet: number;
  setSize: number;
  parentId?: string;
  isGroup?: boolean;
  expanded?: boolean;
  active?: boolean;
  selected?: boolean;
  visible?: boolean;
  locked?: boolean;
  alphaLocked?: boolean;
  opacity?: number;
  blendMode?: string;
  editing?: boolean;
}

export interface LayerTreeItemState {
  focused: boolean;
  active: boolean;
  selected: boolean;
  expanded: boolean;
  visible: boolean;
  locked: boolean;
}

export function computeLayerTreeMove(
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

export const layerTree = definePrimitive({
  name: "layer-tree",

  options: {
    activeId: "string",
    count: "number",
    onSelectLayer: "callback",
    onExtendSelection: "callback",
    onSelectAll: "callback",
    onToggleExpand: "callback",
    onToggleVisibility: "callback",
    onToggleAlphaLock: "callback",
    onRenameLayer: "callback",
    onDeleteSelected: "callback",
    onOpenProperties: "callback",
    onQuickOpacity: "callback",
  },

  state: (_options: LayerTreeOptions): LayerTreeState => ({
    focused: null,
  }),

  api(context) {
    const roving = createRovingFocus<LayerTreeState, LayerTreeItemProps>(
      context,
      {
        slot: "item",
        key: "focused",
        remember: true,
        preferred: (item) => Boolean(item.props.active || item.props.selected),
        claims: (_state, item) => item.props.index === 0,
        move(event, { from, items }) {
          if (event.altKey || event.ctrlKey || event.metaKey) return undefined;
          const currentIndex = items.findIndex((item) => item.key === from.key);
          const nextIndex = computeLayerTreeMove(
            event.key,
            currentIndex,
            items.length
          );
          if (nextIndex === undefined) return undefined;
          return items[nextIndex]?.key ?? from.key;
        },
      }
    );

    const recovery = createFocusRecovery<LayerTreeItemProps>({
      fallback(lost) {
        const items = roving.items();
        if (items.length === 0) return null;
        if (lost.props.parentId) {
          const parent = items.find(
            (item) => item.props.value === lost.props.parentId
          );
          if (parent) return parent.el;
        }
        const targetIdx = Math.min(lost.props.index, items.length - 1);
        return items[Math.max(0, targetIdx)]?.el ?? items[0].el;
      },
    });

    const typeahead = createTypeahead();

    function focusLayer(id: string) {
      const target = roving.items().find((item) => item.props.value === id);
      if (target) {
        roving.focus(target.key);
      }
    }

    function selectLayer(id: string) {
      focusLayer(id);
      context.options().onSelectLayer?.(id, { shift: false, ctrlOrMeta: false });
    }

    function toggleExpand(id: string, recursive = false) {
      context.options().onToggleExpand?.(id, recursive);
    }

    function toggleVisibility(id: string, solo = false) {
      context.options().onToggleVisibility?.(id, solo);
    }

    function toggleAlphaLock(id: string) {
      context.options().onToggleAlphaLock?.(id);
    }

    function renameLayer(id: string) {
      context.options().onRenameLayer?.(id);
    }

    function openProperties(id: string) {
      context.options().onOpenProperties?.(id);
    }

    function selectAll() {
      context.options().onSelectAll?.();
    }

    function focusParent(parentId: string | undefined) {
      if (!parentId) return false;
      const parent = roving
        .items()
        .find((item) => item.props.value === parentId);
      if (!parent) return false;
      roving.focus(parent.key);
      context.options().onSelectLayer?.(parent.props.value, {
        shift: false,
        ctrlOrMeta: false,
      });
      return true;
    }

    function focusFirstChild(groupId: string) {
      const child = roving
        .items()
        .find((item) => item.props.parentId === groupId);
      if (!child) return false;
      roving.focus(child.key);
      context.options().onSelectLayer?.(child.props.value, {
        shift: false,
        ctrlOrMeta: false,
      });
      return true;
    }

    function handleTypeaheadKey(key: string, currentKey: string): boolean {
      const items = roving.items();
      if (items.length === 0) return false;
      const currentIdx = items.findIndex((item) => item.key === currentKey);
      const matchIdx = typeahead(
        key,
        items.map((item) => item.props.name),
        currentIdx
      );
      if (matchIdx === -1) return false;
      const matched = items[matchIdx];
      if (!matched) return false;
      roving.focus(matched.key);
      context.options().onSelectLayer?.(matched.props.value, {
        shift: false,
        ctrlOrMeta: false,
      });
      return true;
    }

    return {
      roving,
      recovery,
      typeahead,
      focusLayer,
      selectLayer,
      toggleExpand,
      toggleVisibility,
      toggleAlphaLock,
      renameLayer,
      openProperties,
      selectAll,
      focusParent,
      focusFirstChild,
      handleTypeaheadKey,
      extendSelection(fromId: string, toId: string) {
        context.options().onExtendSelection?.(fromId, toId);
      },
      deleteSelected() {
        context.options().onDeleteSelected?.();
      },
      quickOpacity(digit: string) {
        context.options().onQuickOpacity?.(digit);
      },
      items: () =>
        roving.items().map((item) => ({
          id: item.props.value,
          name: item.props.name,
          index: item.props.index,
          level: item.props.level,
          isGroup: Boolean(item.props.isGroup),
          expanded: Boolean(item.props.expanded),
          active: Boolean(item.props.active),
          selected: Boolean(item.props.selected),
          visible: item.props.visible !== false,
          locked: Boolean(item.props.locked),
          alphaLocked: Boolean(item.props.alphaLocked),
          opacity: item.props.opacity ?? 100,
          blendMode: item.props.blendMode ?? "normal",
        })),
    };
  },

  slots: (slot) => ({
    root: slot({
      role: "tree",
      keys: {
        none: "Treeitems handle roving arrow navigation, group fold/unfold, typeahead, and layer actions.",
      },
      attrs: () => ({
        "aria-multiselectable": "true",
        "aria-orientation": "vertical",
      }),
    }),

    item: slot<LayerTreeItemProps, LayerTreeItemState>({
      role: "treeitem",
      focus: "roving",
      props: {
        value: "string",
        index: "number",
        name: "string",
        level: "number",
        posInSet: "number",
        setSize: "number",
        parentId: "string",
        isGroup: "boolean",
        expanded: "boolean",
        active: "boolean",
        selected: "boolean",
        visible: "boolean",
        locked: "boolean",
        alphaLocked: "boolean",
        opacity: "number",
        blendMode: "string",
        editing: "boolean",
      },
      selects: selects<LayerTreeState, any, LayerTreeItemProps>({
        focused: ({ key }) => [key, null],
      }),
      state: (state, { key, props }) => ({
        focused: state.focused === key,
        active: Boolean(props.active),
        selected: Boolean(props.selected),
        expanded: Boolean(props.expanded),
        visible: props.visible !== false,
        locked: Boolean(props.locked),
      }),
      attrs: (state, part) => ({
        tabindex: part.api.roving.tabIndex(state, part),
        "aria-label": part.props.name,
        "aria-selected": part.props.selected ? "true" : "false",
        "aria-current": part.props.active ? "true" : undefined,
        "aria-level": String(Math.max(1, part.props.level)),
        "aria-posinset": String(Math.max(1, part.props.posInSet)),
        "aria-setsize": String(Math.max(1, part.props.setSize)),
        "aria-expanded": part.props.isGroup
          ? part.props.expanded
            ? "true"
            : "false"
          : undefined,
        "data-focused": state.focused === part.key ? "" : undefined,
        "data-active": part.props.active ? "" : undefined,
        "data-selected": part.props.selected ? "" : undefined,
        "data-expanded":
          part.props.isGroup && part.props.expanded ? "" : undefined,
        "data-group": part.props.isGroup ? "" : undefined,
        "data-hidden": part.props.visible === false ? "" : undefined,
        "data-locked": part.props.locked ? "" : undefined,
      }),
      press: ({ api, el, props }, event) => {
        if (!el || props.editing) return;
        if (event.target instanceof HTMLElement && event.target !== el) return;
        api.focusLayer(props.value);
      },
      on: {
        keydown(event, { el, api, key, props }) {
          if (!el || props.editing) return;
          // Let nested inputs or inline action buttons handle their own keys.
          if (event.target instanceof HTMLElement && event.target !== el) {
            return;
          }

          if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "a") {
            event.preventDefault();
            api.selectAll();
            return;
          }

          const rtl = isRTL(el);
          const expandKey = rtl ? "ArrowLeft" : "ArrowRight";
          const collapseKey = rtl ? "ArrowRight" : "ArrowLeft";

          if (event.key === expandKey && !event.ctrlKey && !event.metaKey) {
            if (props.isGroup) {
              event.preventDefault();
              if (!props.expanded) {
                api.toggleExpand(props.value, event.altKey);
              } else {
                api.focusFirstChild(props.value);
              }
              return;
            }
          }

          if (event.key === collapseKey && !event.ctrlKey && !event.metaKey) {
            if (props.isGroup && props.expanded) {
              event.preventDefault();
              api.toggleExpand(props.value, event.altKey);
              return;
            }
            if (props.parentId) {
              event.preventDefault();
              api.focusParent(props.parentId);
              return;
            }
          }

          const moved = api.roving.keydown(event, el);
          if (moved) {
            const items = api.roving.items();
            const fromItem = items.find((item) => item.key === moved.from);
            const toItem = items.find((item) => item.key === moved.key);
            if (toItem) {
              if (moved.shift && fromItem && moved.from !== moved.key) {
                api.extendSelection(fromItem.props.value, toItem.props.value);
              } else {
                api.selectLayer(toItem.props.value);
              }
            }
            return;
          }

          if (event.key === "F2" && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault();
            api.renameLayer(props.value);
            return;
          }

          if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            if (event.altKey) {
              api.openProperties(props.value);
            } else {
              api.selectLayer(props.value);
            }
            return;
          }

          if (event.key === " " && !event.ctrlKey && !event.metaKey) {
            if (api.typeahead.active() && !event.altKey) {
              if (api.handleTypeaheadKey(event.key, key)) {
                event.preventDefault();
                return;
              }
            }
            event.preventDefault();
            api.toggleVisibility(props.value, event.altKey);
            return;
          }

          if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault();
            api.toggleAlphaLock(props.value);
            return;
          }

          if (
            (event.key === "Delete" || event.key === "Backspace") &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            event.preventDefault();
            api.deleteSelected();
            return;
          }

          if (
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            /^[0-9]$/.test(event.key)
          ) {
            event.preventDefault();
            api.quickOpacity(event.key);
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
      "focusLayer",
      "selectLayer",
      "toggleExpand",
      "toggleVisibility",
      "toggleAlphaLock",
      "renameLayer",
      "openProperties",
      "selectAll",
    ],
    items: (api) => api.items(),
  },
});
