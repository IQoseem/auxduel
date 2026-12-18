"use client";
import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};

/**
 * Read a browser-only value (localStorage, sessionStorage, location) without a hydration mismatch:
 * the server render and the first client render use `serverValue`, then React switches to `get()`.
 * `get` must return a primitive (or a stable reference).
 */
export function useClientValue<T>(get: () => T, serverValue: T): T {
  return useSyncExternalStore(noopSubscribe, get, () => serverValue);
}
