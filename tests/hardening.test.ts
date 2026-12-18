import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { HIDDEN_PREIMAGE } from "@/lib/fiber/client";
import { newPreimage, sha256OfPreimage } from "@/lib/fiber/crypto";
import { getLog, hasLog } from "@/lib/fiber/rpcLog";
import { ckbToShannons } from "@/lib/hash";
import {
  _resetForTests,
  castVote,
  closeRoom,
  findVoteByHash,
  getRoom,
  joinRoom,
  MAX_ACTIVE_ROOMS,
  resolveRound,
  startRound,
  subscribeRoom,
  sweepIdleRooms,
  updateSettings,
} from "@/lib/rounds/engine";
import { UserError } from "@/lib/rounds/types";
import { OFFLINE_CANCEL_HEADLINE, verifyReceipt } from "@/lib/verify";
import { newRoom, sandboxEngine, SONG_A, SONG_B } from "./helpers";

beforeAll(sandboxEngine);
afterEach(() => vi.restoreAllMocks());
const ckb = ckbToShannons;

async function userError(p: Promise<unknown>): Promise<UserError> {
  const e = await p.then(
    () => null,
    (err) => err,
  );
  expect(e).toBeInstanceOf(UserError);
  return e as UserError;
}

describe("switching sides is safe", () => {
  it("an unaffordable switch is refused BEFORE the old hold is touched", async () => {
    const room = await newRoom();
    const g = joinRoom(room, "Ada");
    startRound(room, { songA: SONG_A, songB: SONG_B });
    const first = await castVote(room, g, { side: "A", amountShannons: ckb(10) });
    // Say Ada spent most of her voucher in earlier rounds: 5 CKB free + 10 CKB in this vote < 20 CKB.
    g.availableShannons = ckb(5);
    const err = await userError(castVote(room, g, { side: "B", amountShannons: ckb(20) }));
    expect(err.status).toBe(402);
    expect(err.message).toMatch(/current vote stays/);
    expect(first.status).toBe("held");
    expect((await room.fiber.host.getInvoice(first.paymentHash!)).status).toBe("Received");
    expect(room.rounds[0].votes).toHaveLength(1);
    expect(g.lockedShannons).toBe(ckb(10));
    expect(getLog(room.id).filter((e) => e.method === "cancel_invoice")).toHaveLength(0);
  });

  it("if cancelling the old hold fails, no second hold is created and the old vote stays", async () => {
    const room = await newRoom();
    const g = joinRoom(room, "Bisi");
    startRound(room, { songA: SONG_A, songB: SONG_B });
    const first = await castVote(room, g, { side: "A", amountShannons: ckb(10) });
    vi.spyOn(room.fiber.host, "cancelInvoice").mockRejectedValueOnce(new Error("node unreachable"));
    const err = await userError(castVote(room, g, { side: "B", amountShannons: ckb(10) }));
    expect(err.status).toBe(502);
    expect(first.status).toBe("held");
    expect(first.error).toBeUndefined();
    expect(room.rounds[0].votes).toHaveLength(1);
    expect(getLog(room.id).filter((e) => e.method === "new_invoice")).toHaveLength(1);
    expect(g.lockedShannons).toBe(ckb(10));
    expect(g.availableShannons).toBe(ckb(490));
    // And once the node answers again, the switch works.
    const second = await castVote(room, g, { side: "B", amountShannons: ckb(10) });
    expect(first.status).toBe("cancelled");
    expect(second.status).toBe("held");
  });
});

describe("a failed settle never leaks the preimage", () => {
  it("the RPC log hides payment_preimage on a failed settle_invoice", async () => {
    const room = await newRoom();
    const pre = newPreimage();
    const hash = sha256OfPreimage(pre);
    await room.fiber.host.newHoldInvoice({ amountShannons: ckb(10), paymentHash: hash, description: "t", expirySeconds: 600 });
    // Nobody paid it, so the node refuses ("Invoice is still open"), with the REAL preimage in the request.
    await expect(room.fiber.host.settleInvoice(hash, pre)).rejects.toThrow("Invoice is still open");
    const failed = getLog(room.id).find((e) => e.method === "settle_invoice")!;
    expect(failed.ok).toBe(false);
    expect((failed.params as { payment_preimage: string }[])[0].payment_preimage).toBe(HIDDEN_PREIMAGE);
    expect(JSON.stringify(getLog(room.id))).not.toContain(pre.slice(2));
  });
});

describe("rooms: cap, idle sweep and closing", () => {
  it(`caps active rooms at ${MAX_ACTIVE_ROOMS}`, async () => {
    _resetForTests();
    for (let i = 0; i < MAX_ACTIVE_ROOMS; i++) await newRoom();
    const err = await userError(newRoom());
    expect(err.status).toBe(503);
    _resetForTests();
  });

  it("an idle room is swept with its RPC log, payment-hash index and listeners", async () => {
    const room = await newRoom();
    const g = joinRoom(room, "Chidi");
    startRound(room, { songA: SONG_A, songB: SONG_B });
    const v = await castVote(room, g, { side: "A" });
    const seen: boolean[] = [];
    subscribeRoom(room.id, (r) => seen.push(r.closed));
    expect(findVoteByHash(v.paymentHash!)).not.toBeNull();
    expect(hasLog(room.id)).toBe(true);

    // Nobody touched it for 4 hours.
    await sweepIdleRooms(Date.now() + 4 * 60 * 60 * 1000);
    expect(getRoom(room.id)).toBeUndefined();
    expect(findVoteByHash(v.paymentHash!)).toBeNull();
    expect(hasLog(room.id)).toBe(false);
    // Listeners heard the close (so SSE streams shut) and the held vote was refunded first.
    expect(seen.at(-1)).toBe(true);
    expect(v.status).toBe("cancelled");
    expect(v.cancelReason).toBe("abandoned");
  });

  it("closeRoom waits for a resolution already in flight instead of cutting it short", async () => {
    const room = await newRoom();
    const a = joinRoom(room, "Dayo");
    const b = joinRoom(room, "Efe");
    startRound(room, { songA: SONG_A, songB: SONG_B });
    await castVote(room, a, { side: "A", amountShannons: ckb(20) });
    await castVote(room, b, { side: "B", amountShannons: ckb(10) });
    const resolving = resolveRound(room, 1, "host");
    await closeRoom(room);
    const round = await resolving;
    expect(round.outcome).toMatchObject({ kind: "winner", side: "A" });
    expect(round.batch).toMatchObject({ settled: 1, cancelled: 1, failed: 0 });
    expect(round.votes.map((v) => v.cancelReason ?? v.status).sort()).toEqual(["lost", "settled"]);
    expect(room.closed).toBe(true);
  });

  it("a tie resolved while the room closes does not open a rematch", async () => {
    const room = await newRoom();
    const a = joinRoom(room, "Femi");
    const b = joinRoom(room, "Gbemi");
    startRound(room, { songA: SONG_A, songB: SONG_B });
    await castVote(room, a, { side: "A" });
    await castVote(room, b, { side: "B" });
    const resolving = resolveRound(room, 1, "host");
    await closeRoom(room);
    await resolving;
    expect(room.rounds).toHaveLength(1);
    expect(room.rounds[0].outcome).toEqual({ kind: "tie", next: "closed" });
    expect(room.rounds[0].votes.every((v) => v.status === "cancelled")).toBe(true);
    await expect(castVote(room, a, { side: "A" })).rejects.toThrow(/closing/);
  });
});

describe("round rules", () => {
  it("the win rule is locked when the round starts; a settings change applies to the next round", async () => {
    const room = await newRoom({ winBy: "amount" });
    const [x, y, z] = ["Ife", "Jide", "Kemi"].map((n) => joinRoom(room, n));
    startRound(room, { songA: SONG_A, songB: SONG_B });
    updateSettings(room, { winBy: "voters" }); // mid-round
    await castVote(room, x, { side: "A", amountShannons: ckb(30) }); // A: 30 CKB from 1 backer
    await castVote(room, y, { side: "B", amountShannons: ckb(10) }); // B: 20 CKB from 2 backers
    await castVote(room, z, { side: "B", amountShannons: ckb(10) });
    const r1 = await resolveRound(room, 1, "host");
    expect(r1.winBy).toBe("amount");
    expect(r1.outcome).toMatchObject({ kind: "winner", side: "A" });
    const r2 = startRound(room, { songA: SONG_A, songB: SONG_B });
    expect(r2.winBy).toBe("voters");
  });

  it("round length is 10–120 s everywhere", async () => {
    const room = await newRoom();
    expect(() => startRound(room, { songA: SONG_A, songB: SONG_B, durationSec: 5 })).toThrow("10–120");
    expect(() => startRound(room, { songA: SONG_A, songB: SONG_B, durationSec: 121 })).toThrow("10–120");
    expect(() => updateSettings(room, { roundSeconds: 9 })).toThrow("10–120");
    expect(startRound(room, { songA: SONG_A, songB: SONG_B, durationSec: 10 }).durationSec).toBe(10);
  });
});

describe("offline receipt verifier rejects contradictions", () => {
  const hash = sha256OfPreimage(newPreimage());
  const pre = newPreimage();
  const winner = { payment_hash: sha256OfPreimage(pre), hash_algorithm: "sha256", outcome: "settled", final_status: "Paid", preimage: pre };
  const loser = {
    payment_hash: hash,
    hash_algorithm: "sha256",
    outcome: "returned",
    final_status: "Cancelled",
    preimage: null,
    cancel_proof: { rpc: "cancel_invoice", status: "Cancelled", at: new Date().toISOString() },
  };

  it("a settled receipt must be Paid", () => {
    expect(verifyReceipt(winner).valid).toBe(true);
    expect(verifyReceipt({ ...winner, final_status: "Cancelled" }).valid).toBe(false);
    expect(verifyReceipt({ ...winner, final_status: "Received" }).valid).toBe(false);
  });

  it("a returned receipt must be Cancelled, and never carry a preimage", () => {
    expect(verifyReceipt(loser).valid).toBe(true);
    expect(verifyReceipt({ ...loser, final_status: "Paid" }).valid).toBe(false);
    expect(verifyReceipt({ ...loser, preimage: pre }).valid).toBe(false);
  });

  it("offline, a cancellation is only structurally consistent and says the node must confirm it", () => {
    const r = verifyReceipt(loser);
    expect(r.needsNode).toBe(true);
    expect(r.headline).toBe(OFFLINE_CANCEL_HEADLINE);
    expect(OFFLINE_CANCEL_HEADLINE).toBe("Structurally consistent — node verification required");
    expect(verifyReceipt(winner).needsNode).toBe(false);
  });
});
