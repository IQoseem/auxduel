// What clients receive. Client-safe: no node imports, no secrets. Amounts are decimal shannon strings.
import type { Song } from "./songs";

export type Side = "A" | "B";
export type FiberModeName = "live" | "sandbox";
export type InvoiceStatusName = "Open" | "Cancelled" | "Expired" | "Received" | "Paid";

export interface PublicVote {
  id: string;
  guestId: string;
  nickname: string;
  simulated: boolean;
  roundNumber: number;
  side: Side;
  amountShannons: string;
  paymentHash: string | null;
  invoiceAddress: string | null;
  status: "pending" | "held" | "settled" | "cancelled" | "failed";
  invoiceStatus: InvoiceStatusName | null;
  transitions: { status: string; at: string }[];
  /** Only present once the vote was settled (the preimage is revealed by settle_invoice). */
  preimage: string | null;
  createdAt: number;
  heldAt: number | null;
  resolvedAt: number | null;
  holdLatencyMs: number | null;
  resolveLatencyMs: number | null;
  cancelReason: string | null;
  /** Payer node's view after t = 0 (get_payment): Success when settled, Failed when the hold was cancelled. */
  payerPaymentStatus: string | null;
  error: string | null;
}

export interface SideTotals {
  amountShannons: string;
  voters: number;
}

export type PublicOutcome =
  | { kind: "winner"; side: Side; decidedBy: "crowd" | "host"; tieBrokenByHost: boolean }
  | { kind: "tie"; next: "rematch"; rematchRound: number }
  | { kind: "tie"; next: "host_pick" }
  | { kind: "tie"; next: "closed" };

export interface PublicRound {
  number: number;
  songA: Song;
  songB: Song;
  durationSec: number;
  startedAt: number;
  endsAt: number;
  status: "open" | "resolving" | "resolved" | "tied";
  tieDepth: 0 | 1;
  /** Fixed when the round started. */
  winBy: "amount" | "voters";
  rematchOf: number | null;
  totals: { A: SideTotals; B: SideTotals };
  votes: PublicVote[];
  outcome: PublicOutcome | null;
  batch: {
    settled: number;
    cancelled: number;
    failed: number;
    totalMs: number;
    at: string;
    settledShannons: string;
    refundedShannons: string;
  } | null;
  error: string | null;
}

export interface PublicGuest {
  id: string;
  nickname: string;
  simulated: boolean;
  joinedAt: number;
  availableShannons: string;
  lockedShannons: string;
  spentShannons: string;
  refundedShannons: string;
  payerLabel: string;
}

export interface PublicRoomState {
  id: string;
  mode: FiberModeName;
  modeLabel: string;
  serverNow: number;
  version: number;
  closed: boolean;
  judge: boolean;
  settings: {
    voteAmountShannons: string;
    roundSeconds: number;
    rematchSeconds: number;
    tieRule: "rematch" | "host_pick";
    tieRuleText: string;
    winBy: "amount" | "voters";
  };
  guests: PublicGuest[];
  hostEarningsShannons: string;
  round: PublicRound | null;
  history: PublicRound[];
  nowPlaying: { song: Song; roundNumber: number; side: Side; decidedBy: "crowd" | "host"; since: number } | null;
}
