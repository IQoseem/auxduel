"use client";
// Fiber Protocol Inspector: every RPC call in order, with mode, params, result/error and latency,
// plus each vote's payment_hash and its invoice status transitions. Readable on a phone.
import { useEffect, useMemo, useState } from "react";
import type { RpcLogEntry } from "@/lib/fiber/rpcLog";
import { formatCkb, sha256Hex, shortHash } from "@/lib/hash";
import type { PublicVote } from "@/lib/publicTypes";

function time(iso: string) {
  const d = new Date(iso);
  return `${d.toLocaleTimeString("en-GB", { hour12: false })}.${String(d.getMilliseconds()).padStart(3, "0")}`;
}

function ModePill({ mode }: { mode: string }) {
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${
        mode === "live" ? "bg-mint/15 text-mint" : "bg-gold/15 text-gold"
      }`}
    >
      {mode === "live" ? "LIVE" : "SANDBOX"}
    </span>
  );
}

function Json({ value }: { value: unknown }) {
  return (
    <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-ink/80 p-2 font-mono text-[11px] leading-snug text-muted">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function Row({ e }: { e: RpcLogEntry }) {
  const [open, setOpen] = useState(false);
  if (e.kind === "note") {
    return (
      <li className="border-b border-line/60 px-3 py-2 text-xs text-muted">
        <span className="font-mono text-[10px] opacity-70">{time(e.at)}</span> <ModePill mode={e.mode} />{" "}
        <span className="italic">{e.text}</span>
      </li>
    );
  }
  if (e.kind === "batch" || e.kind === "verify") {
    return (
      <li
        className={`border-b border-line/60 px-3 py-2 text-xs ${
          e.kind === "batch" ? "bg-gold/10 text-gold font-semibold" : e.ok ? "text-mint" : "text-danger"
        }`}
      >
        <span className="font-mono text-[10px] opacity-70">{time(e.at)}</span> <ModePill mode={e.mode} /> {e.text}
      </li>
    );
  }
  return (
    <li className="border-b border-line/60 px-3 py-2 text-xs">
      <button className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-left" onClick={() => setOpen(!open)}>
        <span className="font-mono text-[10px] text-muted">{time(e.at)}</span>
        <ModePill mode={e.mode} />
        <span className="text-muted">{e.node}</span>
        <span className={`font-mono font-semibold ${e.ok ? "text-text" : "text-danger"}`}>{e.method}</span>
        {e.paymentHash && <span className="font-mono text-[10px] text-muted">{shortHash(e.paymentHash)}</span>}
        <span className="ml-auto font-mono text-[10px] text-muted">{e.latencyMs?.toFixed(2)} ms</span>
        <span className={e.ok ? "text-mint" : "text-danger"}>{e.ok ? "✓" : "✗"}</span>
      </button>
      {!e.ok && e.error && <div className="mt-1 text-danger">error {e.error.code}: {e.error.message}</div>}
      {open && (
        <div className="mt-1">
          <div className="text-[10px] uppercase tracking-wide text-muted">params</div>
          <Json value={e.params} />
          <div className="mt-1 text-[10px] uppercase tracking-wide text-muted">{e.ok ? "result" : "error"}</div>
          <Json value={e.ok ? e.result : e.error} />
        </div>
      )}
    </li>
  );
}

function VoteTrail({ v }: { v: PublicVote }) {
  const verified = v.preimage && v.paymentHash ? sha256Hex(v.preimage) === v.paymentHash : null;
  return (
    <li className="border-b border-line/60 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`font-bold ${v.side === "A" ? "text-side-a" : "text-side-b"}`}>Song {v.side}</span>
        <span>{v.nickname}</span>
        {v.simulated && <span className="rounded bg-panel2 px-1 text-[10px] text-muted">demo crowd · simulated</span>}
        <span className="text-muted">{formatCkb(v.amountShannons)}</span>
        <span className="ml-auto font-mono text-[10px] text-muted">round {v.roundNumber}</span>
      </div>
      <div className="mt-1 font-mono text-[11px] text-muted break-all">payment_hash {v.paymentHash}</div>
      <div className="mt-1 flex flex-wrap items-center gap-1 font-mono text-[11px]">
        {v.transitions.map((t, i) => (
          <span key={i} className="flex items-center gap-1">
            {i > 0 && <span className="text-muted">→</span>}
            <span
              className={
                t.status === "Paid"
                  ? "text-gold"
                  : t.status === "Cancelled"
                    ? "text-mint"
                    : t.status === "Received"
                      ? "text-side-b"
                      : "text-text"
              }
            >
              {t.status}
            </span>
          </span>
        ))}
        {v.status === "failed" && <span className="text-danger">failed: {v.error}</span>}
      </div>
      {v.preimage && (
        <div className="mt-1 font-mono text-[11px] break-all">
          <span className="text-gold">preimage revealed</span> {v.preimage}
          <div className={verified ? "text-mint" : "text-danger"}>
            verified in your browser: sha256(preimage) = payment_hash {verified ? "✓" : "✗"}
          </div>
        </div>
      )}
      {v.status === "cancelled" && (
        <div className="mt-1 text-mint">
          cancel_invoice → Cancelled · {v.cancelReason === "changed" ? "guest switched sides" : "refunded in full, no fee"}
        </div>
      )}
    </li>
  );
}

export function Inspector({ entries, votes, title = "Fiber Inspector" }: { entries: RpcLogEntry[]; votes?: PublicVote[]; title?: string }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"calls" | "votes">("calls");
  const rpcCount = useMemo(() => entries.filter((e) => e.kind === "rpc").length, [entries]);
  const ordered = useMemo(() => [...entries].reverse(), [entries]);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full border border-line bg-panel/95 px-4 py-2.5 text-sm font-semibold shadow-lg backdrop-blur hover:border-side-b"
      >
        <span className="h-2 w-2 rounded-full bg-side-b" /> {title}
        <span className="rounded-full bg-panel2 px-2 text-xs text-muted">{rpcCount}</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={() => setOpen(false)}>
          <aside
            className="flex h-full w-full max-w-xl flex-col border-l border-line bg-panel"
            onClick={(e) => e.stopPropagation()}
            aria-label="Fiber Protocol Inspector"
          >
            <header className="flex items-center gap-3 border-b border-line px-4 py-3">
              <div>
                <div className="font-display text-lg">Fiber Protocol Inspector</div>
                <div className="text-xs text-muted">Every JSON-RPC call in order · newest first · tap a call for params/result</div>
              </div>
              <button className="ml-auto rounded-full px-3 py-1 text-2xl text-muted hover:text-text" onClick={() => setOpen(false)} aria-label="Close inspector">
                ×
              </button>
            </header>
            {votes && (
              <div className="flex gap-1 border-b border-line px-3 py-2 text-sm">
                {(["calls", "votes"] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setTab(t)}
                    className={`rounded-full px-3 py-1 ${tab === t ? "bg-panel2 text-text" : "text-muted"}`}
                  >
                    {t === "calls" ? `RPC calls (${rpcCount})` : `Votes · payment hashes (${votes.length})`}
                  </button>
                ))}
              </div>
            )}
            <ul className="flex-1 overflow-y-auto">
              {tab === "calls" || !votes
                ? ordered.length
                  ? ordered.map((e) => <Row key={`${e.scope}-${e.seq}`} e={e} />)
                  : <li className="p-4 text-sm text-muted">No Fiber calls yet.</li>
                : votes.length
                  ? [...votes].reverse().map((v) => <VoteTrail key={v.id} v={v} />)
                  : <li className="p-4 text-sm text-muted">No votes yet.</li>}
            </ul>
          </aside>
        </div>
      )}
    </>
  );
}

/** Inspector for screens outside a room: shows the global log (mode checks, receipt verification). */
export function GlobalInspector() {
  const [entries, setEntries] = useState<RpcLogEntry[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/rpc-log", { cache: "no-store" })
        .then((r) => r.json())
        .then((d: { entries: RpcLogEntry[] }) => alive && setEntries(d.entries))
        .catch(() => {});
    load();
    const t = setInterval(load, 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  return <Inspector entries={entries} />;
}
