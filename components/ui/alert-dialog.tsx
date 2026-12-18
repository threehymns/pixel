import * as React from "react";
import {
  DialogLoadingFallback,
  LazyChunkBoundary,
  lazyWithRetry,
} from "../../utils/lazyLoad";

export interface StudioConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  agentConfirm?: string;
}

export interface ConfirmRequest {
  id: number;
  options: StudioConfirmOptions;
}

interface InternalConfirmRequest extends ConfirmRequest {
  resolve: (confirmed: boolean) => void;
}

const LazyConfirmHostImpl = lazyWithRetry(
  () => import("./alert-dialog-impl"),
  "StudioConfirmHostImpl"
);

let nextConfirmId = 1;
const queue: InternalConfirmRequest[] = [];
let hasActivated = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

/**
 * Opens the studio confirmation alert dialog lazily on first call.
 * Keeps `@ui-sdk/react/alert-dialog` out of the initial entry bundle.
 */
export function studioConfirm(options: StudioConfirmOptions): Promise<boolean> {
  hasActivated = true;
  return new Promise<boolean>((resolve) => {
    queue.push({ id: nextConfirmId++, options, resolve });
    notify();
  });
}

function resolveRequest(id: number, confirmed: boolean) {
  const idx = queue.findIndex((item) => item.id === id);
  if (idx === -1) return;
  const [entry] = queue.splice(idx, 1);
  notify();
  entry.resolve(confirmed);
}

/**
 * Lightweight host mounted at the app root. Renders nothing (and fetches no chunk)
 * until `studioConfirm()` is invoked.
 */
export const StudioConfirmHost: React.FC = () => {
  const [, forceUpdate] = React.useReducer((n: number) => n + 1, 0);

  React.useEffect(() => {
    listeners.add(forceUpdate);
    return () => {
      listeners.delete(forceUpdate);
    };
  }, []);

  const current = queue[0] ?? null;
  const handleResolve = React.useCallback((id: number, confirmed: boolean) => {
    resolveRequest(id, confirmed);
  }, []);

  const handleDismissError = React.useCallback(() => {
    if (queue[0]) {
      resolveRequest(queue[0].id, false);
    }
  }, []);

  if (!hasActivated) {
    return null;
  }

  return (
    <LazyChunkBoundary
      label="Confirmation dialog"
      variant="overlay"
      resetKey={current?.id ?? 0}
      onDismiss={handleDismissError}
      fallback={<DialogLoadingFallback label="Loading confirmation…" />}
    >
      <LazyConfirmHostImpl
        request={current ? { id: current.id, options: current.options } : null}
        onResolve={handleResolve}
      />
    </LazyChunkBoundary>
  );
};
