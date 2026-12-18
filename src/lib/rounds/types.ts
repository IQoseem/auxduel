import type { RoomFiber } from "@/lib/fiber";
import type { CkbInvoiceStatus, FiberMode, PaymentStatus } from "@/lib/fiber/types";
import type { Hex } from "@/lib/hash";
import type { Song } from "@/lib/songs";

export type Side = "A" | "B";
export type TieRule = "rematch" | "host_pick";
export type WinBy = "amount" | "voters";

export interface RoomSettings {
  voteAmountShannons: bigint;
  roundSeconds: number;
  rematchSeconds: number;
  tieRule: TieRule;
  winBy: WinBy;
}

export interface Guest {
  id: string;
  /** Secret: proves "I am this guest" when voting. Never sent in public state. */
  token: string;
  nickname: string;
  simulated: boolean;
  joinedAt: number;
  voucherShannons: bigint;
  availableShannons: bigint;
  lockedShannons: bigint;
  spentShannons: bigint;
  refundedShannons: bigint;
  payerLabel: string;
}

export type VoteStatus = "pending" | "held" | "settled" | "cancelled" | "failed";
export type CancelReason = "lost" | "tie" | "changed" | "abandoned" | "payment_failed" | "late";

/** Invoice status transitions only (fnn CkbInvoiceStatus), never payment statuses. */
export interface VoteTransition {
  status: CkbInvoiceStatus;
  at: string;
}

export interface Vote {
  id: string;
  guestId: string;
  nickname: string;
  simulated: boolean;
  roundNumber: number;
  side: Side;
  amountShannons: bigint;
  paymentHash: Hex | null;
  /** Server-only secret until settle. Never serialised to clients before settlement. */
  preimage: Hex | null;
  invoiceAddress: string | null;
  status: VoteStatus;
  invoiceStatus: CkbInvoiceStatus | null;
  transitions: VoteTransition[];
  createdAt: number;
  heldAt?: number;
  resolvedAt?: number;
  holdLatencyMs?: number;
  resolveLatencyMs?: number;
  cancelReason?: CancelReason;
  cancelProof?: { rpc: "cancel_invoice"; status: CkbInvoiceStatus; at: string };
  settleProof?: { rpc: "settle_invoice"; status: CkbInvoiceStatus; at: string };
  /** Read back from the payer node after t = 0 with get_payment: Success (settled) or Failed (cancelled, nothing left the guest). */
  payerPayment?: { rpc: "get_payment"; status: PaymentStatus; at: string };
  error?: string;
  mode: FiberMode;
}

export type RoundStatus = "open" | "resolving" | "resolved" | "tied";

export interface Totals {
  A: { amountShannons: bigint; voters: number };
  B: { amountShannons: bigint; voters: number };
}

export type RoundOutcome =
  | { kind: "winner"; side: Side; decidedBy: "crowd" | "host"; tieBrokenByHost: boolean }
  | { kind: "tie"; next: "rematch"; rematchRound: number }
  | { kind: "tie"; next: "host_pick" }
  /** The host closed the room while the round was being resolved: everyone refunded, no rematch. */
  | { kind: "tie"; next: "closed" };

export interface BatchSummary {
  settled: number;
  cancelled: number;
  failed: number;
  totalMs: number;
  at: string;
  settledShannons: bigint;
  refundedShannons: bigint;
}

export interface Round {
  number: number;
  songA: Song;
  songB: Song;
  durationSec: number;
  startedAt: number;
  endsAt: number;
  status: RoundStatus;
  votes: Vote[];
  /** 0 = normal round, 1 = rematch after a tie. */
  tieDepth: 0 | 1;
  /** The win rule is fixed when the round starts; changing room settings only affects the next round. */
  winBy: WinBy;
  rematchOf?: number;
  totals?: Totals;
  outcome?: RoundOutcome;
  batch?: BatchSummary;
  error?: string;
}

export interface NowPlaying {
  song: Song;
  roundNumber: number;
  side: Side;
  decidedBy: "crowd" | "host";
  since: number;
}

export interface Room {
  id: string;
  hostSecret: string;
  createdAt: number;
  lastActivity: number;
  mode: FiberMode;
  settings: RoomSettings;
  guests: Map<string, Guest>;
  rounds: Round[];
  hostEarningsShannons: bigint;
  nowPlaying?: NowPlaying;
  fiber: RoomFiber;
  version: number;
  closed: boolean;
  /** Set as soon as closeRoom starts, so nothing new (votes, rounds, rematches) begins meanwhile. */
  closing?: boolean;
  judge: boolean;
}

export class UserError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = "UserError";
  }
}
