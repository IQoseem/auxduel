"use client";
import Link from "next/link";
import { formatCkb, sha256Hex } from "@/lib/hash";
import type { PublicVote } from "@/lib/publicTypes";

/** The result flip a guest sees: Settled (song playing) or Returned (100% refunded), with a receipt. */
export function ResultCard({ vote, songTitle }: { vote: PublicVote; songTitle: string }) {
  const settled = vote.status === "settled";
  const returned = vote.status === "cancelled";
  const check = settled && vote.preimage && vote.paymentHash ? sha256Hex(vote.preimage) === vote.paymentHash : null;
  return (
    <div
      key={vote.id + vote.status}
      className={`flip-in rounded-2xl border p-5 ${settled ? "border-gold/60 bg-gold/10" : returned ? "border-mint/60 bg-mint/10" : "border-danger/60 bg-danger/10"}`}
    >
      <div className={`font-display text-2xl leading-tight ${settled ? "text-gold" : returned ? "text-mint" : "text-danger"}`}>
        {settled
          ? "Settled — Your song is playing!"
          : returned
            ? vote.cancelReason === "tie"
              ? "Tie — 100% refunded instantly!"
              : "Returned — 100% refunded instantly!"
            : "Something went wrong with this vote"}
      </div>
      <div className="mt-1 text-sm text-muted">
        {settled
          ? `${formatCkb(vote.amountShannons)} paid to the DJ for “${songTitle}”.`
          : returned
            ? `Your ${formatCkb(vote.amountShannons)} came straight back. No fee.`
            : vote.error}
      </div>
      <dl className="mt-4 space-y-2 font-mono text-[11px] leading-snug">
        <div>
          <dt className="text-muted">payment_hash</dt>
          <dd className="break-all">{vote.paymentHash}</dd>
        </div>
        {settled && (
          <>
            <div>
              <dt className="text-muted">preimage (revealed by settle_invoice)</dt>
              <dd className="break-all text-gold">{vote.preimage}</dd>
            </div>
            <div className={check ? "text-mint" : "text-danger"}>sha256(preimage) = payment_hash {check ? "✓" : "✗"} (checked in your browser)</div>
          </>
        )}
        {returned && (
          <div>
            <dt className="text-muted">cancellation proof</dt>
            <dd>
              cancel_invoice → <span className="text-mint">Cancelled</span>
              {vote.resolveLatencyMs !== null && ` in ${vote.resolveLatencyMs} ms`} · balance restored
            </dd>
          </div>
        )}
        <div className="text-muted">
          invoice: {vote.transitions.map((t) => t.status).join(" → ")}
        </div>
        {vote.payerPaymentStatus && (
          <div className="text-muted">
            your side (get_payment): {vote.payerPaymentStatus}
            {vote.payerPaymentStatus === "Failed" ? " — the held payment failed back, nothing left your balance" : ""}
          </div>
        )}
      </dl>
      {vote.paymentHash && (
        <div className="mt-4 flex flex-wrap gap-2 text-sm">
          <Link href={`/verify?payment_hash=${vote.paymentHash}`} className="rounded-full bg-panel2 px-4 py-2 hover:bg-line" target="_blank">
            Verify this receipt
          </Link>
          <a href={`/api/receipts/${vote.paymentHash}?download=1`} className="rounded-full bg-panel2 px-4 py-2 hover:bg-line">
            Download receipt JSON
          </a>
        </div>
      )}
    </div>
  );
}
