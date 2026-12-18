import type { Side, Totals, Vote, WinBy } from "./types";

/** Totals over votes that are actually held (status held/settled), per side. */
export function tally(votes: Pick<Vote, "side" | "amountShannons" | "status">[]): Totals {
  const t: Totals = { A: { amountShannons: 0n, voters: 0 }, B: { amountShannons: 0n, voters: 0 } };
  for (const v of votes) {
    if (v.status !== "held" && v.status !== "settled") continue;
    t[v.side].amountShannons += v.amountShannons;
    t[v.side].voters += 1;
  }
  return t;
}

/** Winner by total amount backed (default) or by number of backers. null = tie (including 0-0). */
export function winnerOf(t: Totals, winBy: WinBy = "amount"): Side | null {
  const a = winBy === "voters" ? BigInt(t.A.voters) : t.A.amountShannons;
  const b = winBy === "voters" ? BigInt(t.B.voters) : t.B.amountShannons;
  if (a > b) return "A";
  if (b > a) return "B";
  return null;
}
