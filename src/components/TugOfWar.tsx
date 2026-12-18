"use client";
import { formatCkb } from "@/lib/hash";
import type { PublicRound } from "@/lib/publicTypes";

/** Live tug-of-war: share of total amount backed per side, with totals and backer counts. */
export function TugOfWar({ round, big = false }: { round: PublicRound; big?: boolean }) {
  const a = BigInt(round.totals.A.amountShannons);
  const b = BigInt(round.totals.B.amountShannons);
  const total = a + b;
  const pctA = total === 0n ? 50 : Number((a * 10000n) / total) / 100;
  return (
    <div className="w-full">
      <div className={`flex justify-between font-display ${big ? "text-2xl" : "text-base"} mb-2`}>
        <span className="text-side-a">
          A · {formatCkb(a)} <span className="text-muted text-sm">({round.totals.A.voters})</span>
        </span>
        <span className="text-side-b">
          <span className="text-muted text-sm">({round.totals.B.voters})</span> {formatCkb(b)} · B
        </span>
      </div>
      <div
        className={`relative w-full overflow-hidden rounded-full bg-panel2 ${big ? "h-8" : "h-4"}`}
        role="img"
        aria-label={`Song A ${pctA.toFixed(0)} percent, Song B ${(100 - pctA).toFixed(0)} percent`}
      >
        <div
          className="absolute inset-y-0 left-0 bg-gradient-to-r from-side-a/70 to-side-a transition-[width] duration-500 ease-out"
          style={{ width: `${pctA}%` }}
        />
        <div
          className="absolute inset-y-0 right-0 bg-gradient-to-l from-side-b/70 to-side-b transition-[width] duration-500 ease-out"
          style={{ width: `${100 - pctA}%` }}
        />
        <div className="absolute inset-y-0 w-1 -translate-x-1/2 bg-white/90 transition-[left] duration-500" style={{ left: `${pctA}%` }} />
      </div>
    </div>
  );
}
