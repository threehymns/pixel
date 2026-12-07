import { useSyncExternalStore } from "react";
import { normalizeHex } from "../utils/paletteUtils";

const STORAGE_KEY = "pixelforge:recent-colors";
const MAX_RECENT = 16;

let listeners = new Set<() => void>();
let cachedRecent: string[] = loadInitialRecent();

function loadInitialRecent(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (typeof item !== "string") continue;
      const hex = normalizeHex(item);
      if (hex && !seen.has(hex)) {
        seen.add(hex);
        out.push(hex);
      }
      if (out.length >= MAX_RECENT) break;
    }
    return out;
  } catch {
    return [];
  }
}

function emit() {
  for (const listener of listeners) listener();
}

export function recordRecentColor(color: string): void {
  const hex = normalizeHex(color);
  if (!hex) return;
  if (cachedRecent[0] === hex) return;
  cachedRecent = [hex, ...cachedRecent.filter((c) => c !== hex)].slice(
    0,
    MAX_RECENT
  );
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedRecent));
    } catch {
      // Ignore quota/private-mode storage failures.
    }
  }
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): string[] {
  return cachedRecent;
}

export function useRecentColors(): string[] {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
