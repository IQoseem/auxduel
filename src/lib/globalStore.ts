// Process-wide singletons. Next.js can load a module more than once (dev HMR, separate
// route bundles), so shared server state lives on globalThis.
export function globalSingleton<T>(key: string, init: () => T): T {
  const g = globalThis as unknown as Record<string, unknown>;
  const k = `__auxduel_${key}`;
  if (g[k] === undefined) g[k] = init();
  return g[k] as T;
}
