import { beforeAll, describe, expect, it } from "vitest";
import { ckbToShannons, sha256Hex } from "@/lib/hash";
import { buildReceipt } from "@/lib/receipts";
import { castVote, findVoteByHash, joinRoom, resolveRound, startRound } from "@/lib/rounds/engine";
import { checkPreimage, verifyReceipt } from "@/lib/verify";
import { newRoom, sandboxEngine, SONG_A, SONG_B } from "./helpers";

beforeAll(sandboxEngine);

async function receipts() {
  const room = await newRoom();
  const w1 = joinRoom(room, "NeonLynx");
  const w2 = joinRoom(room, "BassOwl");
  const l1 = joinRoom(room, "EchoFox");
  startRound(room, { songA: SONG_A, songB: SONG_B });
  const vw = await castVote(room, w1, { side: "A" });
  await castVote(room, w2, { side: "A" });
  const vl = await castVote(room, l1, { side: "B", amountShannons: ckbToShannons(15) });
  await resolveRound(room, 1, "host");
  const round = room.rounds[0];
  return { winner: buildReceipt(room, round, vw), loser: buildReceipt(room, round, vl), room };
}

describe("receipt verifier", () => {
  it("accepts a valid winner receipt: Paid, revealed preimage, sha256(preimage) = payment_hash", async () => {
    const { winner } = await receipts();
    expect(winner).toMatchObject({
      app: "AuxDuel",
      mode: "sandbox",
      outcome: "settled",
      final_status: "Paid",
      hash_algorithm: "sha256",
      amount_shannons: "0x3b9aca00",
    });
    const r = verifyReceipt(winner);
    expect(r.valid).toBe(true);
    expect(r.kind).toBe("winner");
    expect(r.computedHash).toBe(winner.payment_hash);
    expect(sha256Hex(winner.preimage!)).toBe(winner.payment_hash);
  });

  it("accepts a valid loser receipt: Cancelled, no preimage, recorded cancel_invoice", async () => {
    const { loser } = await receipts();
    expect(loser).toMatchObject({ outcome: "returned", final_status: "Cancelled", preimage: null });
    expect(loser.cancel_proof).toMatchObject({ rpc: "cancel_invoice", status: "Cancelled" });
    const r = verifyReceipt(loser);
    expect(r.valid).toBe(true);
    expect(r.kind).toBe("loser");
  });

  it("rejects a tampered preimage and a loser receipt that claims a preimage", async () => {
    const { winner, loser } = await receipts();
    const last = winner.preimage!.slice(-1) === "0" ? "1" : "0";
    const tampered = { ...winner, preimage: (winner.preimage!.slice(0, -1) + last) as `0x${string}` };
    expect(verifyReceipt(tampered).valid).toBe(false);
    expect(verifyReceipt({ ...loser, preimage: winner.preimage }).valid).toBe(false);
    expect(verifyReceipt({ ...winner, payment_hash: loser.payment_hash }).valid).toBe(false);
    expect(checkPreimage(winner.payment_hash!, tampered.preimage).ok).toBe(false);
    expect(checkPreimage(winner.payment_hash!, winner.preimage!).ok).toBe(true);
  });

  it("receipts are looked up by payment_hash", async () => {
    const { winner, room } = await receipts();
    const found = findVoteByHash(winner.payment_hash!);
    expect(found?.room.id).toBe(room.id);
    expect(found?.vote.status).toBe("settled");
  });

  it("uses the payer-side get_payment read-back when present, and rejects a contradicting one", async () => {
    const { winner, loser, room } = await receipts();
    await new Promise((r) => setTimeout(r, 50));
    const round = room.rounds[0];
    const w = buildReceipt(room, round, round.votes.find((v) => v.paymentHash === winner.payment_hash)!);
    const l = buildReceipt(room, round, round.votes.find((v) => v.paymentHash === loser.payment_hash)!);
    expect(w.payer_payment?.status).toBe("Success");
    expect(l.payer_payment?.status).toBe("Failed");
    expect(verifyReceipt(w).valid).toBe(true);
    expect(verifyReceipt(l).valid).toBe(true);
    expect(verifyReceipt({ ...l, payer_payment: { rpc: "get_payment", status: "Success", at: l.payer_payment!.at } }).valid).toBe(false);
  });
});
