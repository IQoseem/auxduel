"use client";
// Receipt verifier. The server reads the invoice status back from the node; the browser re-runs the
// sha256 check locally so you don't have to trust the server.
import { useEffect, useState } from "react";
import type { Receipt } from "@/lib/receipts";
import { checkPreimage, verifyReceipt, type VerifyCheck, type VerifyResult } from "@/lib/verify";
import { GlobalInspector } from "./Inspector";
import { Wordmark } from "./Brand";
import { ModeBadge } from "./ModeBadge";

interface ServerResult {
  found: boolean;
  mode?: "live" | "sandbox";
  receipt?: Receipt;
  nodeStatus?: string | null;
  result?: VerifyResult;
  nodeCheck?: VerifyCheck;
  pastedCheck?: VerifyCheck | null;
  valid?: boolean;
  message?: string;
  error?: string;
}

function Check({ c }: { c: VerifyCheck }) {
  return (
    <li className={`flex gap-2 ${c.ok ? "text-mint" : "text-danger"}`}>
      <span>{c.ok ? "✓" : "✗"}</span>
      <span>
        {c.label}
        {c.detail && <span className="block break-all font-mono text-[11px] text-muted">{c.detail}</span>}
      </span>
    </li>
  );
}

async function fetchVerify(h: string, p: string): Promise<ServerResult> {
  try {
    const q = new URLSearchParams({ payment_hash: h.trim() });
    if (p.trim()) q.set("preimage", p.trim());
    const r = await fetch(`/api/verify?${q}`, { cache: "no-store" });
    const body = (await r.json()) as ServerResult;
    return r.ok ? body : { found: false, error: body.error ?? `HTTP ${r.status}` };
  } catch (e) {
    return { found: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export function VerifyScreen({ initialHash = "", initialPreimage = "" }: { initialHash?: string; initialPreimage?: string }) {
  const [hash, setHash] = useState(initialHash);
  const [preimage, setPreimage] = useState(initialPreimage);
  const [res, setRes] = useState<ServerResult | null>(null);
  const [busy, setBusy] = useState(!!initialHash);
  const [pasted, setPasted] = useState("");
  const [pastedResult, setPastedResult] = useState<VerifyResult | string | null>(null);
  // The browser re-runs the same checks on the receipt the server returned.
  const local = res?.receipt ? verifyReceipt(res.receipt) : null;

  async function run(h = hash, p = preimage) {
    setBusy(true);
    setRes(null);
    setRes(await fetchVerify(h, p));
    setBusy(false);
  }

  // Opened from a "Verify this receipt" link: check straight away.
  useEffect(() => {
    if (!initialHash) return;
    let alive = true;
    fetchVerify(initialHash, initialPreimage).then((r) => {
      if (!alive) return;
      setRes(r);
      setBusy(false);
    });
    return () => {
      alive = false;
    };
  }, [initialHash, initialPreimage]);

  const r = res?.receipt;
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-5 py-8 pb-24">
      <header className="flex items-center justify-between">
        <span className="flex items-center gap-2">
          <Wordmark />
          <span className="font-display text-xl text-muted">· verify</span>
        </span>
        <ModeBadge compact />
      </header>
      <div>
        <h1 className="font-display text-4xl">Verify a receipt</h1>
        <p className="mt-2 text-sm text-muted">
          Winners: the settle step revealed a preimage, and sha256(preimage) must equal the payment_hash. Losers: a cancelled hold
          never reveals a preimage, so its proof is the invoice status <b>Cancelled</b> read back from the node plus the recorded{" "}
          <code className="font-mono">cancel_invoice</code> call.
        </p>
      </div>
      <form
        className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <label className="text-sm">
          payment_hash
          <input value={hash} onChange={(e) => setHash(e.target.value)} placeholder="0x…" className="mt-1 w-full rounded-lg border border-line bg-ink px-3 py-2 font-mono text-xs" />
        </label>
        <label className="text-sm">
          preimage <span className="text-muted">(optional)</span>
          <input value={preimage} onChange={(e) => setPreimage(e.target.value)} placeholder="0x…" className="mt-1 w-full rounded-lg border border-line bg-ink px-3 py-2 font-mono text-xs" />
        </label>
        <button disabled={busy || !hash.trim()} className="rounded-full bg-gold px-5 py-2.5 font-semibold text-ink disabled:opacity-50">
          {busy ? "Checking…" : "Verify"}
        </button>
      </form>

      {res?.error && <div className="rounded-xl border border-danger/50 bg-danger/10 p-4 text-sm text-danger">{res.error}</div>}
      {res && !res.error && !res.found && (
        <div className="rounded-2xl border border-line bg-panel p-4 text-sm text-muted">
          {res.message}
          {res.pastedCheck && <ul className="mt-2"><Check c={res.pastedCheck} /></ul>}
        </div>
      )}
      {r && res?.result && (
        <div className={`flip-in rounded-2xl border p-5 ${res.valid ? "border-mint/60 bg-mint/5" : "border-danger/60 bg-danger/5"}`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`font-display text-2xl ${res.valid ? "text-mint" : "text-danger"}`}>
              {res.valid ? "Valid receipt ✓" : "Not valid ✗"}
            </span>
            <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${r.mode === "live" ? "bg-mint/15 text-mint" : "bg-gold/15 text-gold"}`}>
              {r.mode === "live" ? "LIVE record" : "SANDBOX record"}
            </span>
          </div>
          <div className="mt-1 text-sm">
            {r.outcome === "settled"
              ? `Paid — ${r.guest} backed Song ${r.side} (“${r.song}”) and it won.`
              : r.outcome === "returned"
                ? `Returned — ${r.guest} backed Song ${r.side} (“${r.song}”): 100% back, no fee${r.cancel_reason === "tie" ? " (tie)" : ""}.`
                : `Status: ${r.outcome}`}
          </div>
          <div className="mt-1 text-xs text-muted">
            Room {r.room} · round {r.round} · node status {res.nodeStatus ?? "unknown"} · resolved in {r.resolve_latency_ms ?? "—"} ms
          </div>
          <ul className="mt-4 space-y-2 text-sm">
            {res.result.checks.map((c, i) => <Check key={i} c={c} />)}
            {res.nodeCheck && <Check c={res.nodeCheck} />}
            {res.pastedCheck && <Check c={res.pastedCheck} />}
            {local && <Check c={{ label: "the same checks re-run in your browser agree", ok: local.valid === res.result.valid }} />}
          </ul>
          <details className="mt-4">
            <summary className="cursor-pointer text-xs text-muted">Receipt JSON</summary>
            <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded bg-ink p-3 font-mono text-[11px] text-muted">
              {JSON.stringify(r, null, 2)}
            </pre>
          </details>
        </div>
      )}

      <details className="rounded-2xl border border-line bg-panel p-4">
        <summary className="cursor-pointer text-sm">Check a downloaded receipt JSON offline (in your browser only)</summary>
        <textarea
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          rows={6}
          placeholder='{"app":"AuxDuel", …}'
          className="mt-3 w-full rounded-lg border border-line bg-ink p-3 font-mono text-xs"
        />
        <button
          className="mt-2 rounded-full bg-panel2 px-4 py-2 text-sm"
          onClick={() => {
            try {
              const parsed = JSON.parse(pasted);
              const v = verifyReceipt(parsed);
              if (parsed.preimage && parsed.payment_hash) v.checks.push(checkPreimage(parsed.payment_hash, parsed.preimage));
              setPastedResult(v);
            } catch {
              setPastedResult("That isn't valid JSON");
            }
          }}
        >
          Check locally
        </button>
        {typeof pastedResult === "string" && <p className="mt-2 text-sm text-danger">{pastedResult}</p>}
        {pastedResult && typeof pastedResult !== "string" && (
          <ul className="mt-3 space-y-2 text-sm">
            {pastedResult.checks.map((c, i) => <Check key={i} c={c} />)}
            <li className={!pastedResult.valid ? "font-semibold text-danger" : pastedResult.needsNode ? "font-semibold text-gold" : "font-semibold text-mint"}>
              {pastedResult.headline}
              {pastedResult.valid && pastedResult.needsNode && (
                <span className="mt-1 block text-xs font-normal text-muted">
                  A cancelled hold reveals no secret, so a receipt alone can&apos;t prove it. Look the payment_hash up above to read its status
                  back from the node.
                </span>
              )}
            </li>
          </ul>
        )}
      </details>
      <GlobalInspector />
    </main>
  );
}
