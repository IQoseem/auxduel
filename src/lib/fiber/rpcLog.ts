// The Fiber Protocol Inspector's data source: every RPC call, in order, per room.
import { globalSingleton } from "@/lib/globalStore";
import type { FiberMode } from "./types";

export type RpcLogKind = "rpc" | "note" | "batch" | "verify";

export interface RpcLogEntry {
  seq: number;
  at: string; // ISO timestamp
  scope: string; // room id or "global"
  mode: FiberMode;
  kind: RpcLogKind;
  node?: string; // "host", "payer:NeonLynx", "demo-payer-1 (for NeonLynx)"
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
  latencyMs?: number;
  paymentHash?: string;
  /** For notes/batches/verification lines. */
  text?: string;
  ok?: boolean;
}

type Listener = (e: RpcLogEntry) => void;
interface Scope {
  seq: number;
  entries: RpcLogEntry[];
  listeners: Set<Listener>;
}

const MAX_ENTRIES = 800;
const scopes = globalSingleton("rpcLogScopes", () => new Map<string, Scope>());

function scopeOf(name: string): Scope {
  let s = scopes.get(name);
  if (!s) {
    s = { seq: 0, entries: [], listeners: new Set() };
    scopes.set(name, s);
  }
  return s;
}

function snapshot<T>(v: T): T {
  if (v === undefined) return v;
  return JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? `0x${x.toString(16)}` : x)));
}

export function logEntry(scope: string, e: Omit<RpcLogEntry, "seq" | "at" | "scope"> & { at?: string }): RpcLogEntry {
  const s = scopeOf(scope);
  const entry: RpcLogEntry = {
    ...e,
    params: snapshot(e.params),
    result: snapshot(e.result),
    seq: ++s.seq,
    at: e.at ?? new Date().toISOString(),
    scope,
  };
  s.entries.push(entry);
  if (s.entries.length > MAX_ENTRIES) s.entries.splice(0, s.entries.length - MAX_ENTRIES);
  for (const fn of s.listeners) {
    try {
      fn(entry);
    } catch {
      /* a broken listener must not break the RPC path */
    }
  }
  return entry;
}

export function logNote(scope: string, mode: FiberMode, text: string, extra: Partial<RpcLogEntry> = {}) {
  return logEntry(scope, { mode, kind: "note", text, ...extra });
}

export function getLog(scope: string, sinceSeq = 0): RpcLogEntry[] {
  return scopeOf(scope).entries.filter((e) => e.seq > sinceSeq);
}

/** Forget a scope completely (entries and listeners), e.g. when an idle room is swept. */
export function dropLog(scope: string) {
  const s = scopes.get(scope);
  if (!s) return;
  s.listeners.clear();
  s.entries.length = 0;
  scopes.delete(scope);
}

export function hasLog(scope: string): boolean {
  return scopes.has(scope);
}

export function subscribeLog(scope: string, fn: Listener): () => void {
  const s = scopeOf(scope);
  s.listeners.add(fn);
  return () => s.listeners.delete(fn);
}
