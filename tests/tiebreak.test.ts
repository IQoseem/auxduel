import { beforeAll, describe, expect, it } from "vitest";
import { ckbToShannons } from "@/lib/hash";
import { castVote, hostPick, joinRoom, resolveRound, startRound, updateSettings } from "@/lib/rounds/engine";
import { nextStepAfterTie } from "@/lib/rounds/tiebreak";
import { newRoom, sandboxEngine, SONG_A, SONG_B } from "./helpers";

beforeAll(sandboxEngine);

describe("tie rule (pure)", () => {
  it("rematch on the first tie, host pick on the second; host_pick setting picks at once", () => {
    expect(nextStepAfterTie(0, "rematch")).toBe("rematch");
    expect(nextStepAfterTie(1, "rematch")).toBe("host_pick");
    expect(nextStepAfterTie(0, "host_pick")).toBe("host_pick");
  });
});

describe("tie rule (engine)", () => {
  it("equal totals -> every hold cancelled, instant 20 s rematch with the same songs", async () => {
    const room = await newRoom();
    const g1 = joinRoom(room, "Ada");
    const g2 = joinRoom(room, "Tunde");
    startRound(room, { songA: SONG_A, songB: SONG_B, durationSec: 30 });
    await castVote(room, g1, { side: "A" });
    await castVote(room, g2, { side: "B" });
    expect(g1.lockedShannons).toBe(ckbToShannons(10));

    const r1 = await resolveRound(room, 1, "host");
    expect(r1.status).toBe("tied");
    expect(r1.outcome).toEqual({ kind: "tie", next: "rematch", rematchRound: 2 });
    expect(r1.votes.every((v) => v.status === "cancelled" && v.cancelReason === "tie")).toBe(true);
    for (const v of r1.votes) {
      expect((await room.fiber.host.getInvoice(v.paymentHash!)).status).toBe("Cancelled");
    }
    // Nobody pays for a tie.
    expect(g1.availableShannons).toBe(ckbToShannons(500));
    expect(g2.availableShannons).toBe(ckbToShannons(500));
    expect(room.hostEarningsShannons).toBe(0n);

    const r2 = room.rounds[1];
    expect(r2).toMatchObject({ number: 2, status: "open", tieDepth: 1, rematchOf: 1, durationSec: 20 });
    expect(r2.songA.id).toBe(SONG_A.id);
    expect(r2.songB.id).toBe(SONG_B.id);
  });

  it("second tie (0-0 counts) -> host picks, shown as 'tie broken by host', nobody charged", async () => {
    const room = await newRoom();
    startRound(room, { songA: SONG_A, songB: SONG_B, durationSec: 30 });
    const r1 = await resolveRound(room, 1, "host"); // 0-0 is a tie
    expect(r1.outcome).toMatchObject({ kind: "tie", next: "rematch" });
    const r2 = await resolveRound(room, 2, "host");
    expect(r2.status).toBe("tied");
    expect(r2.outcome).toEqual({ kind: "tie", next: "host_pick" });
    expect(room.rounds).toHaveLength(2);

    hostPick(room, 2, "B");
    expect(r2.status).toBe("resolved");
    expect(r2.outcome).toEqual({ kind: "winner", side: "B", decidedBy: "host", tieBrokenByHost: true });
    expect(room.nowPlaying?.song.id).toBe(SONG_B.id);
    expect(room.hostEarningsShannons).toBe(0n);
    expect(() => hostPick(room, 2, "A")).toThrow("no tie waiting");
  });

  it("host-pick-first setting: the first tie goes straight to the host, no rematch", async () => {
    const room = await newRoom();
    updateSettings(room, { tieRule: "host_pick" });
    const g1 = joinRoom(room);
    const g2 = joinRoom(room);
    startRound(room, { songA: SONG_A, songB: SONG_B });
    await castVote(room, g1, { side: "A" });
    await castVote(room, g2, { side: "B" });
    const r1 = await resolveRound(room, 1, "host");
    expect(r1.outcome).toEqual({ kind: "tie", next: "host_pick" });
    expect(room.rounds).toHaveLength(1);
    expect(r1.votes.every((v) => v.status === "cancelled")).toBe(true);
    hostPick(room, 1, "A");
    expect(room.nowPlaying?.decidedBy).toBe("host");
  });
});
