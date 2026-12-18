"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatCkb, sha256Hex } from "@/lib/hash";
import type { PublicVote } from "@/lib/publicTypes";

/** A collapsed "Payment proof" row: the cryptographic details are one tap away, not in the way. */
export function PaymentProof({ children, defaultOpen = false }: { children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="no-marker group mt-3 rounded-xl border border-line bg-ink/40" open={defaultOpen}>
      <summary className="flex cursor-pointer select-none items-center justify-between px-3 py-2 text-sm text-muted hover:text-text">
        <span>🔒 Payment proof</span>
        <span className="text-xs transition group-open:rotate-180" aria-hidden>
          ▾
        </span>
      </summary>
      <div className="space-y-2 border-t border-line px-3 py-3 font-mono text-[11px] leading-snug">{children}</div>
    </details>
  );
}

/** The result flip a guest sees: Paid (their song is playing) or Returned (100% back), with a receipt. */
export function ResultCard({ vote, songTitle }: { vote: PublicVote; songTitle: string }) {
  const paid = vote.status === "settled";
  const returned = vote.status === "cancelled";
  const check = paid && vote.preimage && vote.paymentHash ? sha256Hex(vote.preimage) === vote.paymentHash : null;
  const tone = paid ? "text-gold" : returned ? "text-mint" : "text-danger";
  return (
    <div
      key={vote.id + vote.status}
      className={`flip-in rounded-2xl border p-5 ${paid ? "border-gold/60 bg-gold/10" : returned ? "border-mint/60 bg-mint/10" : "border-danger/60 bg-danger/10"}`}
    >
      <div className={`text-xs font-bold uppercase tracking-[0.2em] ${tone}`}>
        {paid ? "Paid" : returned ? (vote.cancelReason === "tie" ? "Returned · tie" : "Returned") : "Problem"}
      </div>
      <div className={`font-display text-5xl font-extrabold tabular-nums ${tone}`}>{formatCkb(vote.amountShannons)}</div>
      <div className="mt-1 font-display text-xl leading-tight">
        {paid
          ? "Paid — your song is playing!"
          : returned
            ? vote.cancelReason === "tie"
              ? "Tie — 100% back to you, instantly"
              : "Returned — 100% back to you, instantly"
            : "Something went wrong with this vote"}
      </div>
      <div className="mt-1 text-sm text-muted">
        {paid
          ? `Went to the DJ for “${songTitle}”.`
          : returned
            ? "Nothing left your voucher. No fee."
            : vote.error}
      </div>
      {check !== null && (
        <div className={`mt-2 text-xs ${check ? "text-mint" : "text-danger"}`}>{check ? "✓ Proof checked in your browser" : "✗ Proof didn't check out"}</div>
      )}
      <PaymentProof>
        <div>
          <div className="text-muted">payment_hash</div>
          <div className="break-all">{vote.paymentHash}</div>
        </div>
        {paid && (
          <>
            <div>
              <div className="text-muted">preimage (revealed by settle_invoice)</div>
              <div className="break-all text-gold">{vote.preimage}</div>
            </div>
            <div className={check ? "text-mint" : "text-danger"}>sha256(preimage) = payment_hash {check ? "✓" : "✗"}</div>
          </>
        )}
        {returned && (
          <div>
            <div className="text-muted">cancellation</div>
            <div>
              cancel_invoice → <span className="text-mint">Cancelled</span>
              {vote.resolveLatencyMs !== null && ` in ${vote.resolveLatencyMs} ms`} · no preimage was ever revealed
            </div>
          </div>
        )}
        <div className="text-muted">invoice: {vote.transitions.map((t) => t.status).join(" → ")}</div>
        {vote.payerPaymentStatus && (
          <div className="text-muted">
            your side (get_payment): {vote.payerPaymentStatus}
            {vote.payerPaymentStatus === "Failed" ? " — the held payment failed back" : ""}
          </div>
        )}
        {vote.paymentHash && (
          <div className="flex flex-wrap gap-2 pt-1 font-sans text-xs">
            <Link href={`/verify?payment_hash=${vote.paymentHash}`} className="rounded-full bg-panel2 px-3 py-1.5 hover:bg-line" target="_blank">
              Verify this receipt
            </Link>
            <a href={`/api/receipts/${vote.paymentHash}?download=1`} className="rounded-full bg-panel2 px-3 py-1.5 hover:bg-line">
              Download receipt
            </a>
          </div>
        )}
      </PaymentProof>
    </div>
  );
}
