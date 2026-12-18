"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, saveHostSecret } from "@/lib/clientApi";
import { identity } from "@/lib/identity";
import { GlobalInspector } from "./Inspector";
import { ModeBadge } from "./ModeBadge";

export function Landing() {
  const router = useRouter();
  const [busy, setBusy] = useState<"host" | "judge" | null>(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function create(judge: boolean) {
    setBusy(judge ? "judge" : "host");
    setErr(null);
    try {
      const r = await api.createRoom(judge);
      saveHostSecret(r.roomId, r.hostSecret);
      router.push(`/host/${r.roomId}${judge ? "?judge=1" : ""}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-5 py-10 sm:py-16">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="font-display text-xl font-bold">
          <span className="text-side-a">Aux</span>
          <span className="text-side-b">Duel</span>
        </div>
        <ModeBadge />
      </header>

      <section className="grid items-center gap-10 md:grid-cols-[1.2fr_1fr]">
        <div>
          <h1 className="font-display text-6xl font-extrabold leading-none sm:text-7xl">{identity.name}</h1>
          <p className="mt-4 font-display text-2xl leading-snug sm:text-3xl">{identity.tagline}</p>
          <p className="mt-5 max-w-xl text-lg text-muted">{identity.pitch}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button
              onClick={() => create(false)}
              disabled={!!busy}
              className="rounded-full bg-side-a px-6 py-3 font-semibold text-ink transition hover:brightness-110 disabled:opacity-60"
            >
              {busy === "host" ? "Opening room…" : "Host a duel"}
            </button>
            <form
              className="flex overflow-hidden rounded-full border border-line bg-panel"
              onSubmit={(e) => {
                e.preventDefault();
                const c = code.trim().toUpperCase();
                if (c) router.push(`/r/${c}`);
              }}
            >
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 6))}
                placeholder="ROOM CODE"
                aria-label="Room code"
                className="w-40 bg-transparent px-5 py-3 font-mono tracking-widest outline-none placeholder:text-muted"
              />
              <button className="bg-side-b px-5 font-semibold text-ink hover:brightness-110">Join with code</button>
            </form>
          </div>
          {err && <p className="mt-4 text-sm text-danger">{err}</p>}
        </div>

        <div className="rounded-3xl border border-gold/40 bg-panel p-6 glow-b">
          <div className="text-xs font-bold uppercase tracking-widest text-gold">Judges: try it in under 2 minutes</div>
          <ol className="mt-3 space-y-2 text-sm text-muted">
            <li>1. Start the judge demo: a host screen opens with two songs ready.</li>
            <li>2. Open Guest Tab 1 and Guest Tab 2 (each gets a 500 CKB venue voucher).</li>
            <li>3. Start the round. Back Song A in one tab, Song B in the other.</li>
            <li>4. At t = 0 the winner settles, the loser is refunded. Open the Fiber Inspector.</li>
          </ol>
          <button
            onClick={() => create(true)}
            disabled={!!busy}
            className="mt-5 w-full rounded-full bg-gold px-6 py-3 font-semibold text-ink transition hover:brightness-110 disabled:opacity-60"
          >
            {busy === "judge" ? "Setting up…" : "Start judge demo"}
          </button>
          <p className="mt-3 text-xs text-muted">No install, no wallet. Works in two browser tabs or on two phones.</p>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {[
          ["1 · Two songs", "The DJ queues Song A vs Song B and starts a 30 second duel. Guests scan the QR code."],
          ["2 · Back one with a tap", "Each tap locks a tiny amount in a Fiber hold invoice. The tug-of-war bar moves live."],
          ["3 · Only winners pay", "At zero, winning holds settle to the DJ. Losing holds are cancelled: 100% back, instantly, no fee."],
        ].map(([t, d]) => (
          <div key={t} className="rounded-2xl border border-line bg-panel p-5">
            <div className="font-display text-lg">{t}</div>
            <p className="mt-2 text-sm text-muted">{d}</p>
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-line bg-panel p-6">
        <div className="font-display text-xl">Why this needs Fiber</div>
        <p className="mt-2 text-sm text-muted">
          Every vote is a hold invoice: the money is locked in a payment channel but nobody has it yet. Losers get{" "}
          <code className="font-mono text-mint">cancel_invoice</code>, so their payment fails back for free in well under a second.
          Winners get <code className="font-mono text-gold">settle_invoice</code>, which reveals the preimage: a receipt anyone can
          check. On a base-layer chain each lock and refund would be its own transaction with fees and waits; card holds take days to
          release. A room locks and releases dozens of tiny votes every 30 seconds.
        </p>
      </section>

      <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6 text-xs text-muted">
        <span>{identity.track}</span>
        <span className="flex gap-4">
          <Link href="/verify" className="hover:text-text">
            Verify a receipt
          </Link>
          <span>
            Fiber {identity.fiberVersion} · {identity.network}
          </span>
        </span>
      </footer>
      <GlobalInspector />
    </main>
  );
}
