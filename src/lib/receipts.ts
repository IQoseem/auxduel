// Per-vote receipts (downloadable JSON). Winner: settled + revealed preimage. Loser: cancelled + proof.
import { toHexQuantity, type Hex } from "./hash";
import type { Room, Round, Vote } from "./rounds/types";

export interface Receipt {
  app: "AuxDuel";
  mode: "live" | "sandbox";
  room: string;
  round: number;
  guest: string;
  side: "A" | "B";
  song: string;
  amount_shannons: Hex;
  payment_hash: Hex | null;
  hash_algorithm: "sha256";
  outcome: "settled" | "returned" | "held" | "pending" | "failed";
  final_status: string | null;
  preimage: Hex | null;
  cancel_proof: { rpc: "cancel_invoice"; status: string; at: string } | null;
  held_at: string | null;
  resolved_at: string | null;
  resolve_latency_ms: number | null;
  // extras
  settle_proof: { rpc: "settle_invoice"; status: string; at: string } | null;
  /** Payer side, read with get_payment after t = 0: Success = paid the host, Failed = nothing left the guest. */
  payer_payment: { rpc: "get_payment"; status: string; at: string } | null;
  cancel_reason: string | null;
  hold_latency_ms: number | null;
  invoice_address: string | null;
  simulated_guest: boolean;
}

const iso = (ms?: number) => (ms ? new Date(ms).toISOString() : null);

export function outcomeOf(v: Vote): Receipt["outcome"] {
  switch (v.status) {
    case "settled":
      return "settled";
    case "cancelled":
      return "returned";
    case "held":
      return "held";
    case "pending":
      return "pending";
    default:
      return "failed";
  }
}

export function buildReceipt(room: Room, round: Round, v: Vote): Receipt {
  const song = v.side === "A" ? round.songA : round.songB;
  return {
    app: "AuxDuel",
    mode: v.mode,
    room: room.id,
    round: round.number,
    guest: v.nickname,
    side: v.side,
    song: song.artist ? `${song.title} — ${song.artist}` : song.title,
    amount_shannons: toHexQuantity(v.amountShannons),
    payment_hash: v.paymentHash,
    hash_algorithm: "sha256",
    outcome: outcomeOf(v),
    final_status: v.invoiceStatus,
    preimage: v.status === "settled" ? v.preimage : null,
    cancel_proof: v.cancelProof ?? null,
    held_at: iso(v.heldAt),
    resolved_at: iso(v.resolvedAt),
    resolve_latency_ms: v.resolveLatencyMs ?? null,
    settle_proof: v.settleProof ?? null,
    payer_payment: v.payerPayment ?? null,
    cancel_reason: v.cancelReason ?? null,
    hold_latency_ms: v.holdLatencyMs ?? null,
    invoice_address: v.invoiceAddress,
    simulated_guest: v.simulated,
  };
}
