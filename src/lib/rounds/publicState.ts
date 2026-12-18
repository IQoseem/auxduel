import { modeLabel } from "@/lib/fiber";
import type { PublicGuest, PublicRoomState, PublicRound, PublicVote } from "@/lib/publicTypes";
import { tally } from "./tally";
import { TIE_RULE_TEXT } from "./tiebreak";
import type { Guest, Room, Round, Vote } from "./types";

export function publicVote(v: Vote): PublicVote {
  return {
    id: v.id,
    guestId: v.guestId,
    nickname: v.nickname,
    simulated: v.simulated,
    roundNumber: v.roundNumber,
    side: v.side,
    amountShannons: v.amountShannons.toString(),
    paymentHash: v.paymentHash,
    invoiceAddress: v.invoiceAddress,
    status: v.status,
    invoiceStatus: v.invoiceStatus,
    transitions: v.transitions,
    // The preimage stays server-side until settle_invoice has revealed it.
    preimage: v.status === "settled" ? v.preimage : null,
    createdAt: v.createdAt,
    heldAt: v.heldAt ?? null,
    resolvedAt: v.resolvedAt ?? null,
    holdLatencyMs: v.holdLatencyMs ?? null,
    resolveLatencyMs: v.resolveLatencyMs ?? null,
    cancelReason: v.cancelReason ?? null,
    payerPaymentStatus: v.payerPayment?.status ?? null,
    error: v.error ?? null,
  };
}

export function publicRound(r: Round): PublicRound {
  // While open: live totals of held votes. Afterwards: the snapshot taken at t = 0.
  const t = r.totals ?? tally(r.votes);
  return {
    number: r.number,
    songA: r.songA,
    songB: r.songB,
    durationSec: r.durationSec,
    startedAt: r.startedAt,
    endsAt: r.endsAt,
    status: r.status,
    tieDepth: r.tieDepth,
    winBy: r.winBy,
    rematchOf: r.rematchOf ?? null,
    totals: {
      A: { amountShannons: t.A.amountShannons.toString(), voters: t.A.voters },
      B: { amountShannons: t.B.amountShannons.toString(), voters: t.B.voters },
    },
    votes: r.votes.map(publicVote),
    outcome: r.outcome ?? null,
    batch: r.batch
      ? {
          ...r.batch,
          settledShannons: r.batch.settledShannons.toString(),
          refundedShannons: r.batch.refundedShannons.toString(),
        }
      : null,
    error: r.error ?? null,
  };
}

function publicGuest(g: Guest): PublicGuest {
  return {
    id: g.id,
    nickname: g.nickname,
    simulated: g.simulated,
    joinedAt: g.joinedAt,
    availableShannons: g.availableShannons.toString(),
    lockedShannons: g.lockedShannons.toString(),
    spentShannons: g.spentShannons.toString(),
    refundedShannons: g.refundedShannons.toString(),
    payerLabel: g.payerLabel,
  };
}

export function publicState(room: Room): PublicRoomState {
  const rounds = room.rounds;
  const current = rounds[rounds.length - 1];
  return {
    id: room.id,
    mode: room.mode,
    modeLabel: modeLabel(room.mode),
    serverNow: Date.now(),
    version: room.version,
    closed: room.closed,
    judge: room.judge,
    settings: {
      voteAmountShannons: room.settings.voteAmountShannons.toString(),
      roundSeconds: room.settings.roundSeconds,
      rematchSeconds: room.settings.rematchSeconds,
      tieRule: room.settings.tieRule,
      tieRuleText: TIE_RULE_TEXT[room.settings.tieRule],
      winBy: room.settings.winBy,
    },
    guests: [...room.guests.values()].map(publicGuest),
    hostEarningsShannons: room.hostEarningsShannons.toString(),
    round: current ? publicRound(current) : null,
    history: rounds.slice(0, -1).slice(-8).reverse().map(publicRound),
    nowPlaying: room.nowPlaying ?? null,
  };
}
