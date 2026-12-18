"use client";
import { formatCkb } from "@/lib/hash";
import type { PublicRound } from "@/lib/publicTypes";

export const WIN_RULE_LABEL = { amount: "Most CKB backed wins", voters: "Most backers wins" } as const;

/** Each side's share of whatever the round's own win rule counts: CKB backed, or number of backers. */
export function shares(round: Pick<PublicRound, "totals" | "winBy">) {
  const byVoters = round.winBy === "voters";
  const a = byVoters ? BigInt(round.totals.A.voters) : BigInt(round.totals.A.amountShannons);
  const b = byVoters ? BigInt(round.totals.B.voters) : BigInt(round.totals.B.amountShannons);
  const total = a + b;
  const pctA = total === 0n ? 50 : Number((a * 10000n) / total) / 100;
  return { pctA, pctB: 100 - pctA, empty: total === 0n };
}

const backers = (n: number) => `${n} backer${n === 1 ? "" : "s"}`;

/** Live tug-of-war. The bar follows the active rule; both numbers are always shown. */
export function TugOfWar({ round, big = false }: { round: PublicRound; big?: boolean }) {
  const { pctA, pctB, empty } = shares(round);
  const byVoters = round.winBy === "voters";
  const line = (side: "A" | "B") => {
    const t = round.totals[side];
    return byVoters ? `${backers(t.voters)} · ${formatCkb(t.amountShannons)}` : `${formatCkb(t.amountShannons)} · ${backers(t.voters)}`;
  };
  return (
    <div className="w-full">
      <div className={`mb-2 flex items-baseline justify-between gap-3 whitespace-nowrap ${big ? "text-lg" : "text-sm"}`}>
        <span className="font-semibold text-side-a">{line("A")}</span>
        {big && <span className="hidden text-xs uppercase tracking-widest text-muted sm:inline">{WIN_RULE_LABEL[round.winBy]}</span>}
        <span className="text-right font-semibold text-side-b">{line("B")}</span>
      </div>
      <div
        className={`relative w-full overflow-hidden rounded-full bg-panel2 ${big ? "h-9" : "h-4"}`}
        role="img"
        aria-label={`${WIN_RULE_LABEL[round.winBy]}: Song A ${pctA.toFixed(0)} percent, Song B ${pctB.toFixed(0)} percent of the ${byVoters ? "backers" : "CKB backed"}`}
      >
        <div
          className="absolute inset-y-0 left-0 bg-gradient-to-r from-side-a/60 to-side-a transition-[width] duration-500 ease-out"
          style={{ width: `${pctA}%`, opacity: empty ? 0.45 : 1 }}
        />
        <div
          className="absolute inset-y-0 right-0 bg-gradient-to-l from-side-b/60 to-side-b transition-[width] duration-500 ease-out"
          style={{ width: `${pctB}%`, opacity: empty ? 0.45 : 1 }}
        />
        <div className="absolute inset-y-0 w-1.5 -translate-x-1/2 bg-white shadow-[0_0_12px_white] transition-[left] duration-500" style={{ left: `${pctA}%` }} />
        {big && (
          <>
            <span className="absolute inset-y-0 left-3 flex items-center font-display text-base font-extrabold text-ink">{pctA.toFixed(0)}%</span>
            <span className="absolute inset-y-0 right-3 flex items-center font-display text-base font-extrabold text-ink">{pctB.toFixed(0)}%</span>
          </>
        )}
      </div>
      <div className={`mt-1 text-center text-[11px] uppercase tracking-widest text-muted ${big ? "sm:hidden" : ""}`}>{WIN_RULE_LABEL[round.winBy]}</div>
    </div>
  );
}
