import {
  createChange,
  createReorder,
  definePrimitive,
  type ReorderDraft,
  type ReorderReason,
} from '@ui-sdk/core';

export interface DocTabOrderOptions {
  value?: string[];
  defaultValue?: string[];
  disabled?: boolean;
  onValueChange?: (value: string[], details: { reason: ReorderReason; event?: Event }) => void;
}

export interface DocTabOrderState {
  value: string[];
  draft: ReorderDraft | null;
  disabled: boolean;
}

export interface DocTabOrderRootState {
  order: string[];
  reordering: boolean;
  grabbed: string | null;
  disabled: boolean;
}

export interface DocTabOrderItemProps {
  value: string;
  label?: string;
  disabled?: boolean;
}

export interface DocTabOrderItemState {
  grabbed: boolean;
  dragging: boolean;
}

export const docTabOrder = definePrimitive({
  name: 'doc-tab-order',

  options: {
    value: 'list',
    defaultValue: 'list',
    disabled: 'boolean',
    onValueChange: 'callback',
  },

  state: (options: DocTabOrderOptions): DocTabOrderState => ({
    value: options.value ?? options.defaultValue ?? [],
    draft: null,
    disabled: Boolean(options.disabled),
  }),

  sync: (options: DocTabOrderOptions) => ({
    disabled: Boolean(options.disabled),
    ...(options.value === undefined ? {} : { value: options.value }),
  }),

  api(context) {
    const change = createChange<DocTabOrderOptions, DocTabOrderState>(context);

    const reorder = createReorder<DocTabOrderState, DocTabOrderItemProps>(context, {
      slot: 'item',
      key: 'value',
      draft: 'draft',
      orientation: () => 'horizontal',
      disabled: (item) => Boolean(context.options().disabled) || Boolean(item.props.disabled),
      set: (value, details) => change('value', value, details),
    });

    return {
      reorder,
      move: (key: string, index: number) => {
        if (context.options().disabled) return false;
        return reorder.move(key, index);
      },
      order: () => reorder.order(context.store.get()),
      cancel: () => reorder.cancel(),
    };
  },

  slots: (slot) => ({
    root: slot<{}, DocTabOrderRootState>({
      role: 'none',
      state: (state, { api }) => ({
        order: api.reorder.order(state),
        reordering: state.draft !== null,
        grabbed: state.draft?.key ?? null,
        disabled: state.disabled,
      }),
      attrs: (state) => ({
        'data-reordering': state.draft ? '' : undefined,
        'data-disabled': state.disabled ? '' : undefined,
      }),
    }),

    item: slot<DocTabOrderItemProps, DocTabOrderItemState>({
      role: 'none',
      props: {
        value: 'string',
        label: 'string',
        disabled: 'boolean',
      },
      state: (state, { api, key }) => ({
        grabbed: api.reorder.moving(state, key),
        dragging: api.reorder.dragging(state, key),
      }),
      attrs: (state, part) => ({
        'data-doc-tab': part.key,
        'data-grabbed': part.api.reorder.moving(state, part.key) ? '' : undefined,
        'data-dragging': part.api.reorder.dragging(state, part.key) ? '' : undefined,
      }),
      on: {
        pointerdown(event, { api, key, props }) {
          if (event.button !== 0 || props.disabled) return;
          const target = event.target as HTMLElement | null;
          if (target?.closest('[data-tab-action], input')) return;
          api.reorder.pointerdown(event, key);
        },
      },
      bind(el, part) {
        return part.api.reorder.bind(el, part);
      },
    }),
  }),

  agent: {
    actions: ['move', 'cancel'],
  },
});
