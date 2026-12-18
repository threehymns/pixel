import React, { useEffect, useState } from 'react';
import { Button } from '../components/ui/button';
import { Loader2, AlertTriangle, RefreshCcw } from '../components/Icons';

export type ModuleLoader<T = unknown> = () => Promise<T>;

export interface LazyComponentOptions {
  /** Maximum retry attempts after an initial failed dynamic import. */
  retries?: number;
  /** Base delay in ms before retrying a failed import (scaled linearly per attempt). */
  retryDelayMs?: number;
}

export type LazyExoticWithPreload<T = React.ComponentType<any>> = T & {
  preload: () => Promise<void>;
};

const IS_DEV = Boolean((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV);

const DEFAULT_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = IS_DEV ? 1200 : 350;
const DEV_MAX_CONCURRENT_IMPORTS = 2;
const DEV_IMPORT_SPACING_MS = 60;

let activeDevImports = 0;
const devImportQueue: Array<() => void> = [];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function drainDevImportQueue() {
  while (activeDevImports < DEV_MAX_CONCURRENT_IMPORTS && devImportQueue.length > 0) {
    const startNext = devImportQueue.shift()!;
    startNext();
  }
}

/**
 * In Vite dev mode each lazy module fans out into many unbundled HTTP requests.
 * Pacing concurrent lazy imports prevents triggering proxy 429 rate limits when
 * opening a workspace that mounts several panels at once.
 */
function runWithDevConcurrencyLimit<T>(task: () => Promise<T>): Promise<T> {
  if (!IS_DEV) {
    return task();
  }
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      activeDevImports++;
      task()
        .then(resolve, reject)
        .finally(() => {
          setTimeout(() => {
            activeDevImports = Math.max(0, activeDevImports - 1);
            drainDevImportQueue();
          }, DEV_IMPORT_SPACING_MS);
        });
    };
    if (activeDevImports < DEV_MAX_CONCURRENT_IMPORTS) {
      run();
    } else {
      devImportQueue.push(run);
    }
  });
}

function isNetworkSaveDataEnabled(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (!conn) return false;
  return Boolean(
    conn.saveData || conn.effectiveType === '2g' || conn.effectiveType === 'slow-2g'
  );
}

/**
 * Wraps a dynamic `import()` with jittered exponential backoff on transient failures
 * (including HTTP 429 rate limits). Does not cache rejected promises so subsequent
 * attempts retry cleanly.
 */
export async function importWithRetry<T>(
  loader: ModuleLoader<T>,
  retries = DEFAULT_RETRIES,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await runWithDevConcurrencyLimit(loader);
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        const expDelay = retryDelayMs * Math.pow(2, attempt);
        const jitter = Math.floor(Math.random() * Math.max(120, retryDelayMs * 0.4));
        await sleep(expDelay + jitter);
      }
    }
  }
  throw lastError;
}

/**
 * Creates a `React.lazy` component for a default or named export that:
 * - retries transient chunk load errors,
 * - clears failed in-flight cache entries so Retry / reopening actually re-fetches,
 * - exposes `.preload()` for hover, focus, or idle prefetching.
 */
export function lazyWithRetry<
  M extends Record<string, any>,
  K extends keyof M & string,
>(
  loader: () => Promise<M>,
  exportName: K,
  options?: LazyComponentOptions
): LazyExoticWithPreload<M[K]>;
export function lazyWithRetry<
  M extends { default: any },
>(
  loader: () => Promise<M>,
  exportName?: undefined,
  options?: LazyComponentOptions
): LazyExoticWithPreload<M['default']>;
export function lazyWithRetry(
  loader: () => Promise<Record<string, any>>,
  exportName?: string,
  options?: LazyComponentOptions
): LazyExoticWithPreload<any> {
  const retries = options?.retries ?? DEFAULT_RETRIES;
  const retryDelayMs = options?.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  let cachedPromise: Promise<{ default: any }> | null = null;

  const load = (): Promise<{ default: any }> => {
    if (!cachedPromise) {
      cachedPromise = importWithRetry(loader, retries, retryDelayMs)
        .then((mod) => {
          const component = exportName ? mod[exportName] : mod.default;
          if (!component) {
            throw new Error(
              exportName
                ? `Lazy module did not export "${exportName}".`
                : 'Lazy module did not provide a default export.'
            );
          }
          return { default: component };
        })
        .catch((err) => {
          // Clear cached rejection so React / callers can retry the chunk later.
          cachedPromise = null;
          throw err;
        });
    }
    return cachedPromise;
  };

  const Component = React.lazy(load) as LazyExoticWithPreload<any>;
  Component.preload = () => load().then(() => undefined).catch(() => undefined);
  return Component;
}

/**
 * Gently prefetches lazy component chunks when the main thread is idle.
 * Respects `navigator.connection.saveData` and slow 2G connections.
 * Returns a cancel function suitable for `useEffect` cleanup.
 */
export function scheduleIdlePrefetch(
  loaders: ReadonlyArray<{ preload: () => Promise<void> }>,
  delayMs = 1200
): () => void {
  // Skip background prefetching in dev mode where each lazy module triggers many
  // unbundled HTTP requests that can hit preview proxy rate limits (429).
  if (IS_DEV || typeof window === 'undefined' || loaders.length === 0) {
    return () => {};
  }
  if (isNetworkSaveDataEnabled()) {
    return () => {};
  }

  let cancelled = false;
  let idleId: number | null = null;
  let timerId: number | null = null;

  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  const runNext = (index: number) => {
    if (cancelled || index >= loaders.length) return;
    const execute = () => {
      if (cancelled) return;
      loaders[index]
        .preload()
        .finally(() => {
          if (!cancelled) {
            runNext(index + 1);
          }
        });
    };

    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(execute, { timeout: 2500 });
    } else {
      timerId = window.setTimeout(execute, 180);
    }
  };

  timerId = window.setTimeout(() => runNext(0), delayMs);

  return () => {
    cancelled = true;
    if (timerId !== null) {
      window.clearTimeout(timerId);
    }
    if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
      win.cancelIdleCallback(idleId);
    }
  };
}

/**
 * Delays rendering of a Suspense fallback to prevent loading flashes for fast/cached chunks.
 */
export const DeferredFallback: React.FC<{
  delayMs?: number;
  children: React.ReactNode;
}> = ({ delayMs = 140, children }) => {
  const [visible, setVisible] = useState(delayMs <= 0);

  useEffect(() => {
    if (delayMs <= 0) return;
    const id = window.setTimeout(() => setVisible(true), delayMs);
    return () => window.clearTimeout(id);
  }, [delayMs]);

  return visible ? <>{children}</> : null;
};

/** Minimal spinner placeholder for lazy-loaded dock panels and drawers. */
export const PanelLoadingFallback: React.FC<{
  label?: string;
  delayMs?: number;
}> = ({ label = 'Loading panel…', delayMs = 120 }) => (
  <DeferredFallback delayMs={delayMs}>
    <div
      role="status"
      aria-live="polite"
      className="flex h-full min-h-[120px] w-full flex-1 flex-col items-center justify-center gap-2 bg-card/40 p-4 text-xs text-muted-foreground"
    >
      <Loader2 size={16} className="animate-spin text-muted-foreground" aria-hidden="true" />
      <span>{label}</span>
    </div>
  </DeferredFallback>
);

/** Subtle floating status pill shown only if a lazy dialog takes >150ms to load. */
export const DialogLoadingFallback: React.FC<{ label?: string }> = ({
  label = 'Loading…',
}) => (
  <DeferredFallback delayMs={150}>
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-12 z-[70] flex justify-center px-4"
    >
      <div className="flex items-center gap-2 rounded-md border border-border-strong bg-card/95 px-3 py-1.5 text-xs font-medium text-foreground shadow-lg backdrop-blur-xs">
        <Loader2 size={13} className="animate-spin text-primary" aria-hidden="true" />
        <span>{label}</span>
      </div>
    </div>
  </DeferredFallback>
);

/** Full-viewport studio shell shown briefly while the desktop or mobile layout chunk loads. */
export const AppShellLoadingFallback: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    className="flex h-screen w-full flex-col items-center justify-center gap-3 bg-background text-muted-foreground"
  >
    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden="true">
        <path d="M4 4h4v4H4zm4 4h4v4H8zm4 4h4v4h-4zm4 4h4v4h-4z" />
      </svg>
    </div>
    <div className="flex items-center gap-2 text-xs">
      <Loader2 size={13} className="animate-spin" aria-hidden="true" />
      <span>Loading PixelForge Studio…</span>
    </div>
  </div>
);

interface ErrorBoundaryState {
  error: Error | null;
}

interface LazyChunkErrorBoundaryProps {
  children: React.ReactNode;
  label?: string;
  resetKey?: string | number | boolean;
  onDismiss?: () => void;
  variant?: 'inline' | 'overlay' | 'fullscreen';
}

class LazyChunkErrorBoundary extends React.Component<
  LazyChunkErrorBoundaryProps,
  ErrorBoundaryState
> {
  declare props: LazyChunkErrorBoundaryProps;
  declare setState: (update: Partial<ErrorBoundaryState>) => void;
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidUpdate(prevProps: LazyChunkErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private handleRetry = () => {
    this.setState({ error: null });
  };

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    const { label = 'component', variant = 'inline', onDismiss } = this.props;

    const card = (
      <div
        role="alert"
        className="flex max-w-sm flex-col items-center gap-2.5 rounded-lg border border-border-strong bg-card p-4 text-center shadow-lg"
      >
        <AlertTriangle size={18} className="text-destructive" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-xs font-semibold text-foreground">Failed to load {label}</p>
          <p className="text-[11px] text-muted-foreground">
            Check your connection and retry. Your open work is safe.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="primary" size="xs" onClick={this.handleRetry}>
            <RefreshCcw size={12} aria-hidden="true" />
            <span>Retry</span>
          </Button>
          {variant === 'fullscreen' ? (
            <Button variant="outline" size="xs" onClick={this.handleReload}>
              Reload App
            </Button>
          ) : (
            onDismiss && (
              <Button variant="ghost" size="xs" onClick={onDismiss}>
                Close
              </Button>
            )
          )}
        </div>
      </div>
    );

    if (variant === 'overlay') {
      return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]">
          {card}
        </div>
      );
    }

    if (variant === 'fullscreen') {
      return (
        <div className="flex h-screen w-full items-center justify-center bg-background p-4">
          {card}
        </div>
      );
    }

    return (
      <div className="flex h-full min-h-[120px] w-full flex-1 items-center justify-center p-4">
        {card}
      </div>
    );
  }
}

export interface LazyChunkBoundaryProps extends LazyChunkErrorBoundaryProps {
  fallback?: React.ReactNode;
}

/**
 * Combined `ErrorBoundary` + `Suspense` boundary for lazy-loaded modules.
 * Prevents chunk load failures from crashing the entire editor.
 */
export const LazyChunkBoundary: React.FC<LazyChunkBoundaryProps> = ({
  children,
  fallback = null,
  label,
  resetKey,
  onDismiss,
  variant = 'inline',
}) => (
  <LazyChunkErrorBoundary
    label={label}
    resetKey={resetKey}
    onDismiss={onDismiss}
    variant={variant}
  >
    <React.Suspense fallback={fallback}>{children}</React.Suspense>
  </LazyChunkErrorBoundary>
);
