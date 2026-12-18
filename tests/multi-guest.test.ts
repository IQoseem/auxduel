import { beforeAll, describe, expect, it, vi } from "vitest";
import { getLog } from "@/lib/fiber/rpcLog";
import { ckbToShannons } from "@/lib/hash";
import { castVote, joinRoom, resolveRound, startRound, updateSettings } from "@/lib/rounds/engine";
import { newRoom, sandboxEngine, SONG_A, SONG_B } from "./helpers";

beforeAll(sandboxEngine);
const ckb = ckbToShannons;

async function sixGuestRound() {
  const room = await newRoom();
  const plan = [
    ["Ada", "A", 10],
    ["Bisi", "A", 25],
    ["Chidi", "A", 5],
    ["Dayo", "B", 20],
    ["Efe", "B", 10],
    ["Femi", "B", 15],
  ] as const;
  const guests = plan.map(([name]) => joinRoom(room, name));
  startRound(room, { songA: SONG_A, songB: SONG_B });
  await Promise.all(plan.map(([, side, amt], i) => castVote(room, guests[i], { side, amountShannons: ckb(amt) })));
  return { room, guests, plan };
}

describe("multi-guest rounds", () => {
  it("6 guests, mixed amounts: exactly the winning holds settle, losing holds cancel, host earns the winning total", async () => {
    const { room, guests, plan } = await sixGuestRound();
    const round = room.rounds[0];
    expect(round.votes.every((v) => v.status === "held" && v.invoiceStatus === "Received")).toBe(true);

    await resolveRound(room, 1, "host");
    // A = 40 CKB from 3, B = 45 CKB from 3 -> B wins on total amount backed.
    expect(round.totals!.A).toEqual({ amountShannons: ckb(40), voters: 3 });
    expect(round.totals!.B).toEqual({ amountShannons: ckb(45), voters: 3 });
    expect(round.outcome).toEqual({ kind: "winner", side: "B", decidedBy: "crowd", tieBrokenByHost: false });
    expect(round.batch).toMatchObject({ settled: 3, cancelled: 3, failed: 0 });
    expect(room.hostEarningsShannons).toBe(ckb(45));
    expect(room.nowPlaying?.song.id).toBe(SONG_B.id);

    for (const [i, [, side, amt]] of plan.entries()) {
      const v = round.votes.find((x) => x.guestId === guests[i].id)!;
      const node = await room.fiber.host.getInvoice(v.paymentHash!);
      const channel = room.fiber.sandbox!.payerBalance(guests[i].id)!;
      // Vote history holds real invoice statuses only: Open -> Received -> Paid | Cancelled.
      expect(v.transitions.map((t) => t.status)).toEqual(["Open", "Received", side === "B" ? "Paid" : "Cancelled"]);
      if (side === "B") {
        expect(v.status).toBe("settled");
        expect(node.status).toBe("Paid");
        expect(guests[i].spentShannons).toBe(ckb(amt));
        expect(guests[i].availableShannons).toBe(ckb(500 - amt));
        expect(channel).toEqual({ local: ckb(500 - amt), offered: 0n, remote: ckb(amt) });
      } else {
        expect(v.status).toBe("cancelled");
        expect(v.cancelReason).toBe("lost");
        expect(node.status).toBe("Cancelled");
        expect(guests[i].availableShannons).toBe(ckb(500));
        expect(guests[i].refundedShannons).toBe(ckb(amt));
        expect(channel).toEqual({ local: ckb(500), offered: 0n, remote: 0n });
      }
      expect(guests[i].lockedShannons).toBe(0n);
    }

    // After the batch, both ends are read back from the nodes: get_payment on each payer
    // (Success for winners, Failed for refunded losers) and list_channels on the host.
    await vi.waitFor(() => expect(round.votes.every((v) => v.payerPayment)).toBe(true));
    for (const v of round.votes) expect(v.payerPayment!.status).toBe(v.side === "B" ? "Success" : "Failed");
    await vi.waitFor(() => expect(getLog(room.id).some((e) => e.method === "list_channels")).toBe(true));
  });

  it("'most voters' setting can pick a different winner than total amount", async () => {
    const room = await newRoom();
    updateSettings(room, { winBy: "voters" });
    const gs = ["a", "b", "c", "d", "e"].map((n) => joinRoom(room, `Guest-${n}`));
    startRound(room, { songA: SONG_A, songB: SONG_B });
    await castVote(room, gs[0], { side: "A", amountShannons: ckb(5) });
    await castVote(room, gs[1], { side: "A", amountShannons: ckb(5) });
    await castVote(room, gs[2], { side: "A", amountShannons: ckb(5) });
    await castVote(room, gs[3], { side: "B", amountShannons: ckb(50) });
    await castVote(room, gs[4], { side: "B", amountShannons: ckb(50) });
    const r = await resolveRound(room, 1, "host");
    expect(r.outcome).toMatchObject({ kind: "winner", side: "A" });
    expect(room.hostEarningsShannons).toBe(ckb(15));
  });
});

describe("idempotent resolution", () => {
  it("resolving many times (timer + clients + host at once) settles and cancels each hold exactly once", async () => {
    const { room } = await sixGuestRound();
    room.rounds[0].endsAt = Date.now() - 1; // the clock has run out
    const results = await Promise.all([
      resolveRound(room, 1, "timer"),
      resolveRound(room, 1, "client"),
      resolveRound(room, 1, "host"),
      resolveRound(room, 1, "client"),
    ]);
    expect(new Set(results).size).toBe(1);
    await resolveRound(room, 1, "client"); // and once more, after the fact
    const log = getLog(room.id);
    expect(log.filter((e) => e.method === "settle_invoice")).toHaveLength(3);
    expect(log.filter((e) => e.method === "cancel_invoice")).toHaveLength(3);
    expect(log.filter((e) => e.kind === "batch")).toHaveLength(1);
    expect(room.hostEarningsShannons).toBe(ckb(45));
  });

  it("clients cannot end a round early; the host can", async () => {
    const room = await newRoom();
    startRound(room, { songA: SONG_A, songB: SONG_B, durationSec: 60 });
    await expect(resolveRound(room, 1, "client")).rejects.toThrow("still running");
    await expect(resolveRound(room, 1, "host")).resolves.toMatchObject({ status: "tied" });
  });
});

describe("change vote", () => {
  it("switching sides cancels the first hold and creates a new one; same vote again is a no-op", async () => {
    const room = await newRoom();
    const g = joinRoom(room, "Switcher");
    startRound(room, { songA: SONG_A, songB: SONG_B });
    const first = await castVote(room, g, { side: "A" });
    const second = await castVote(room, g, { side: "B" });
    expect(first.status).toBe("cancelled");
    expect(first.cancelReason).toBe("changed");
    expect((await room.fiber.host.getInvoice(first.paymentHash!)).status).toBe("Cancelled");
    expect(second.status).toBe("held");
    expect(second.paymentHash).not.toBe(first.paymentHash);
    expect(g.lockedShannons).toBe(ckb(10));
    expect(g.availableShannons).toBe(ckb(490));

    const again = await castVote(room, g, { side: "B" });
    expect(again.id).toBe(second.id);
    expect(room.rounds[0].votes.filter((v) => v.status === "held")).toHaveLength(1);
  });

  it("double-tap race: two simultaneous taps lock only one vote", async () => {
    const room = await newRoom();
    const g = joinRoom(room);
    startRound(room, { songA: SONG_A, songB: SONG_B });
    const [a, b] = await Promise.all([castVote(room, g, { side: "A" }), castVote(room, g, { side: "A" })]);
    expect(a.id).toBe(b.id);
    expect(g.lockedShannons).toBe(ckb(10));
  });

  it("refuses votes after t = 0 and votes larger than the voucher", async () => {
    const room = await newRoom({ tieRule: "host_pick" }); // 0-0 tie must not open a rematch here
    const g = joinRoom(room);
    startRound(room, { songA: SONG_A, songB: SONG_B });
    g.availableShannons = ckb(3);
    await expect(castVote(room, g, { side: "A" })).rejects.toThrow("Not enough voucher balance");
    await resolveRound(room, 1, "host");
    await expect(castVote(room, g, { side: "A", amountShannons: ckb(1) })).rejects.toThrow("Voting is closed");
  });
});
