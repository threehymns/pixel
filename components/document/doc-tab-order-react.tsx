"use client";

import { createParts } from '@ui-sdk/react/primitive';
import { docTabOrder } from './doc-tab-order';

const { Root: DocTabOrder, Item: DocTabOrderItem } = createParts(docTabOrder, {
  root: 'div',
  item: 'div',
});

export { DocTabOrder, DocTabOrderItem, docTabOrder };
export type {
  DocTabOrderItemProps,
  DocTabOrderItemState,
  DocTabOrderOptions,
  DocTabOrderRootState,
  DocTabOrderState,
} from './doc-tab-order';
