import * as React from "react";
import { lazyWithRetry } from "../../utils/lazyLoad";

type ToastMethod = "show" | "success" | "info" | "warning" | "error" | "loading" | "dismiss";

interface QueuedToast {
  method: ToastMethod;
  args: any[];
}

const LazyToasterImpl = lazyWithRetry(
  () => import("./toast-impl"),
  "StudioToasterImpl"
);

let realToastImpl: Record<string, any> | null = null;
const pendingQueue: QueuedToast[] = [];
let hasActivated = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function enqueueOrDispatch(method: ToastMethod, args: any[]) {
  if (realToastImpl) {
    if (method === "show") {
      return (realToastImpl as unknown as (...a: any[]) => any)(...args);
    }
    return realToastImpl[method]?.(...args);
  }
  hasActivated = true;
  pendingQueue.push({ method, args });
  notify();
  return undefined;
}

function flushQueue(impl: Record<string, any>) {
  realToastImpl = impl;
  while (pendingQueue.length > 0) {
    const item = pendingQueue.shift()!;
    try {
      if (item.method === "show") {
        (impl as unknown as (...a: any[]) => any)(...item.args);
      } else {
        impl[item.method]?.(...item.args);
      }
    } catch {
      // Ignore individual queued toast failures so remaining notifications still display.
    }
  }
}

export interface LazyToastApi {
  (message: any, options?: any): any;
  success: (message: any, options?: any) => any;
  info: (message: any, options?: any) => any;
  warning: (message: any, options?: any) => any;
  error: (message: any, options?: any) => any;
  loading: (message: any, options?: any) => any;
  dismiss: (id?: any) => any;
}

/**
 * Lightweight imperative toast proxy that lazily loads `@ui-sdk/react/toast`
 * on the first notification while preserving call order via a small queue.
 */
export const toast: LazyToastApi = Object.assign(
  (message: any, options?: any) => enqueueOrDispatch("show", [message, options]),
  {
    success: (message: any, options?: any) => enqueueOrDispatch("success", [message, options]),
    info: (message: any, options?: any) => enqueueOrDispatch("info", [message, options]),
    warning: (message: any, options?: any) => enqueueOrDispatch("warning", [message, options]),
    error: (message: any, options?: any) => enqueueOrDispatch("error", [message, options]),
    loading: (message: any, options?: any) => enqueueOrDispatch("loading", [message, options]),
    dismiss: (id?: any) => enqueueOrDispatch("dismiss", [id]),
  }
);

/**
 * Lightweight host mounted at the app root. Renders nothing (and fetches no chunk)
 * until a toast notification is dispatched.
 */
export const StudioToaster: React.FC<{
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
}> = ({ side = "bottom", align = "end" }) => {
  const [, forceUpdate] = React.useReducer((n: number) => n + 1, 0);

  React.useEffect(() => {
    listeners.add(forceUpdate);
    return () => {
      listeners.delete(forceUpdate);
    };
  }, []);

  const handleReady = React.useCallback((impl: any) => {
    flushQueue(impl);
  }, []);

  if (!hasActivated) {
    return null;
  }

  return (
    <ToastChunkErrorBoundary>
      <React.Suspense fallback={null}>
        <LazyToasterImpl side={side} align={align} onReady={handleReady} />
      </React.Suspense>
    </ToastChunkErrorBoundary>
  );
};

class ToastChunkErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  declare props: { children: React.ReactNode };
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
