// End-to-end run through the real HTTP API of a running AuxDuel server.
//   1. host creates a room, 4 guests join
//   2. round 1: votes on both sides with mixed amounts, the SERVER TIMER resolves at t = 0,
//      winners settle, losers cancel, every receipt is verified
//   3. round 2: a tie (one guest switches sides first) -> all holds cancelled, instant rematch
//   4. round 3 (rematch): ties again -> host picks the song
// Writes docs/e2e-run-trace.json and docs/e2e-run-trace.md (or *-testnet.* when the server is live).
//
// Usage: npm run e2e                       (server at http://localhost:3000)
//        BASE_URL=http://localhost:3100 E2E_ROUND_SECONDS=30 npm run e2e
import fs from "node:fs";
import path from "node:path";
import { sha256Hex } from "../src/lib/hash";
import type { PublicRoomState, PublicRound, PublicVote } from "../src/lib/publicTypes";
import type { RpcLogEntry } from "../src/lib/fiber/rpcLog";

const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const ROUND_SECONDS = Number(process.env.E2E_ROUND_SECONDS ?? 30);
const t0 = Date.now();

interface Step {
  t_ms: number;
  step: string;
  request: { method: string; path: string; body?: unknown };
  status: number;
  ms: number;
  summary?: string;
}
const steps: Step[] = [];
const failures: string[] = [];

function check(cond: boolean, what: string) {
  console.log(`${cond ? "  ✓" : "  ✗"} ${what}`);
  if (!cond) failures.push(what);
}

async function http<T>(step: string, method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const started = performance.now();
  const res = await fetch(BASE + p, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  const ms = Math.round((performance.now() - started) * 100) / 100;
  steps.push({ t_ms: Date.now() - t0, step, request: { method, path: p, body }, status: res.status, ms, summary: json?.error });
  if (!res.ok) throw new Error(`${step}: HTTP ${res.status} ${json?.error ?? ""}`);
  return json;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForRound(roomId: string, n: number, done: (r: PublicRound) => boolean, maxMs: number) {
  const deadline = Date.now() + maxMs;
  for (;;) {
    const s = await (await fetch(`${BASE}/api/rooms/${roomId}`)).json() as PublicRoomState;
    const r = s.round?.number === n ? s.round : s.history.find((h) => h.number === n);
    if (r && done(r)) return { state: s, round: r };
    if (Date.now() > deadline) throw new Error(`round ${n} did not reach the expected state in ${maxMs} ms`);
    await sleep(250);
  }
}

const ckb = (s: string) => Number(BigInt(s)) / 1e8;
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 100) / 100;
};
const stats = (xs: number[]) => ({
  n: xs.length,
  min: xs.length ? Math.min(...xs) : null,
  median: median(xs),
  max: xs.length ? Math.max(...xs) : null,
});

interface VerifyResponse {
  found: boolean;
  valid: boolean;
  nodeStatus: string | null;
  receipt: { outcome: string; final_status: string; preimage: string | null; payment_hash: string };
}

async function main() {
  console.log(`AuxDuel e2e against ${BASE} (rounds of ${ROUND_SECONDS} s)\n`);
  const mode = await http<{ mode: string; label: string; reason: string }>("mode", "GET", "/api/mode");
  console.log(`mode: ${mode.label} (${mode.reason})`);

  // ---- room + guests
  const created = await http<{ roomId: string; hostSecret: string }>("host creates room", "POST", "/api/rooms", {});
  const roomId = created.roomId;
  const host = { "x-host-secret": created.hostSecret };
  console.log(`room ${roomId}`);
  const names = ["NeonLynx", "BassOwl", "EchoFox", "LunarKudu"];
  const guests: Record<string, { guestId: string; token: string; nickname: string }> = {};
  for (const n of names) {
    guests[n] = await http(`${n} joins`, "POST", `/api/rooms/${roomId}/guests`, { nickname: n });
  }
  check(Object.keys(guests).length === 4, "4 guests joined");

  const vote = (who: string, side: "A" | "B", amountCkb: number) =>
    http<{ vote: PublicVote }>(`${who} backs ${side} with ${amountCkb} CKB`, "POST", `/api/rooms/${roomId}/vote`, {
      guestId: guests[who].guestId,
      token: guests[who].token,
      side,
      amountCkb,
    });

  // ---- round 1: mixed amounts, server timer resolves
  console.log("\nround 1");
  await http("host starts round 1", "POST", `/api/rooms/${roomId}/rounds`, {
    songA: { id: "yt:421w1j87fEM" },
    songB: { id: "yt:XoiOOiuH8iI" },
    durationSec: ROUND_SECONDS,
  }, host);
  const r1votes = await Promise.all([vote("NeonLynx", "A", 10), vote("BassOwl", "A", 20), vote("EchoFox", "B", 15), vote("LunarKudu", "B", 10)]);
  check(r1votes.every((v) => v.vote.status === "held" && v.vote.invoiceStatus === "Received"), "all 4 votes held at Received");
  const { round: r1, state: s1 } = await waitForRound(roomId, 1, (r) => r.status === "resolved", (ROUND_SECONDS + 15) * 1000);
  steps.push({ t_ms: Date.now() - t0, step: "server timer resolved round 1 at t = 0", request: { method: "GET", path: `/api/rooms/${roomId}` }, status: 200, ms: 0 });
  const r1delay = r1.batch ? new Date(r1.batch.at).getTime() - r1.endsAt : null;
  check(r1.outcome?.kind === "winner" && r1.outcome.side === "A", "Song A wins (30 CKB vs 25 CKB)");
  check(r1.batch?.settled === 2 && r1.batch?.cancelled === 2, "2 settled, 2 cancelled");
  check(ckb(s1.hostEarningsShannons) === 30, "host earned 30 CKB");
  const { round: r1read } = await waitForRound(roomId, 1, (r) => r.votes.every((v) => v.payerPaymentStatus), 10_000);
  check(
    r1read.votes.every((v) => v.payerPaymentStatus === (v.side === "A" ? "Success" : "Failed")),
    "payer side (get_payment): winners Success, losers Failed (nothing left their channel)",
  );
  for (const v of r1.votes) {
    const ver = await http<VerifyResponse>(`verify ${v.nickname}'s receipt`, "GET", `/api/verify?payment_hash=${v.paymentHash}`);
    const local = v.preimage ? sha256Hex(v.preimage) === v.paymentHash : null;
    check(ver.valid && (v.side === "A" ? ver.nodeStatus === "Paid" && local === true : ver.nodeStatus === "Cancelled"), `${v.nickname}'s receipt valid (${ver.nodeStatus})`);
  }

  // ---- round 2: tie, with a side switch
  console.log("\nround 2 (tie + side switch)");
  await http("host starts round 2", "POST", `/api/rooms/${roomId}/rounds`, {
    songA: { id: "yt:jipQpjUA_o8" },
    songB: { id: "yt:WcIcVapfqXw" },
    durationSec: ROUND_SECONDS,
  }, host);
  await vote("NeonLynx", "A", 10);
  await vote("EchoFox", "B", 20);
  const first = await vote("LunarKudu", "B", 10);
  const switched = await vote("LunarKudu", "A", 10);
  check(switched.vote.paymentHash !== first.vote.paymentHash, "switching sides created a new hold");
  const { round: r2 } = await waitForRound(roomId, 2, (r) => r.status === "tied", (ROUND_SECONDS + 15) * 1000);
  const firstVote = r2.votes.find((v) => v.id === first.vote.id)!;
  check(firstVote.status === "cancelled" && firstVote.cancelReason === "changed", "the first hold was cancelled when LunarKudu switched");
  check(r2.outcome?.kind === "tie" && r2.outcome.next === "rematch", "20 vs 20 CKB is a tie -> rematch");
  check(r2.votes.filter((v) => v.cancelReason === "tie").length === 3, "all 3 tied holds cancelled, nobody pays");

  // ---- round 3: rematch ties again -> host picks
  console.log("\nround 3 (rematch, ties again, host picks)");
  const { state: s3 } = await waitForRound(roomId, 3, (r) => r.status === "open", 5000);
  check(s3.round?.rematchOf === 2 && s3.round?.durationSec === 20, "rematch is round 3, 20 s, same songs");
  await vote("BassOwl", "A", 10);
  await vote("EchoFox", "B", 10);
  const { round: r3tied } = await waitForRound(roomId, 3, (r) => r.status === "tied", 35_000);
  check(r3tied.outcome?.kind === "tie" && r3tied.outcome.next === "host_pick", "second tie -> host picks");
  await http("host picks Song B", "POST", `/api/rooms/${roomId}/resolve`, { round: 3, pick: "B" }, host);
  const { round: r3, state: sEnd } = await waitForRound(roomId, 3, (r) => r.status === "resolved", 5000);
  check(r3.outcome?.kind === "winner" && r3.outcome.side === "B" && r3.outcome.tieBrokenByHost, "Tie broken by host: Song B plays");
  check(ckb(sEnd.hostEarningsShannons) === 30, "host still earned only round 1's 30 CKB (ties are free)");
  for (const g of sEnd.guests) {
    check(BigInt(g.lockedShannons) === 0n, `${g.nickname} has nothing left locked`);
  }

  // ---- collect the inspector log + measurements
  const { entries } = await http<{ entries: RpcLogEntry[] }>("fetch inspector log", "GET", `/api/rooms/${roomId}/rpc-log`);
  const finalState = (await (await fetch(`${BASE}/api/rooms/${roomId}`)).json()) as PublicRoomState;
  const byNumber = new Map([...(finalState.round ? [finalState.round] : []), ...finalState.history].map((r) => [r.number, r]));
  const rounds = [1, 2, 3].map((n) => byNumber.get(n)!);
  const allVotes = rounds.flatMap((r) => r.votes);
  const rpcLat = (m: string) => entries.filter((e) => e.kind === "rpc" && e.method === m && e.ok).map((e) => e.latencyMs!);
  const measurements = {
    vote_hold_ms: stats(allVotes.filter((v) => v.holdLatencyMs !== null).map((v) => v.holdLatencyMs!)),
    new_invoice_ms: stats(rpcLat("new_invoice")),
    send_payment_ms: stats(rpcLat("send_payment")),
    get_invoice_ms: stats(rpcLat("get_invoice")),
    settle_invoice_ms: stats(rpcLat("settle_invoice")),
    cancel_invoice_ms: stats(rpcLat("cancel_invoice")),
    get_payment_ms: stats(rpcLat("get_payment")),
    batch_ms: rounds.filter((r) => r.batch && r.batch.settled + r.batch.cancelled > 0).map((r) => ({ round: r.number, settled: r.batch!.settled, cancelled: r.batch!.cancelled, total_ms: r.batch!.totalMs })),
    round1_resolved_after_t0_ms: r1delay,
  };
  const callCounts: Record<string, number> = {};
  for (const e of entries) if (e.kind === "rpc") callCounts[e.method!] = (callCounts[e.method!] ?? 0) + 1;

  const live = mode.label.startsWith("Live");
  const trace = {
    app: "AuxDuel",
    generated_at: new Date().toISOString(),
    mode: live ? "live" : "sandbox",
    mode_label: mode.label,
    mode_reason: mode.reason,
    fiber_version: "v0.10.1",
    server: BASE.includes("localhost") || BASE.includes("127.0.0.1") ? "local server" : BASE,
    round_seconds: ROUND_SECONDS,
    result: failures.length ? `FAILED: ${failures.join("; ")}` : "all checks passed",
    room: roomId,
    measurements,
    rpc_call_counts: callCounts,
    rounds: rounds.map((r) => ({
      number: r.number,
      rematch_of: r.rematchOf,
      song_a: `${r.songA.title} — ${r.songA.artist}`,
      song_b: `${r.songB.title} — ${r.songB.artist}`,
      duration_s: r.durationSec,
      totals_ckb: { A: ckb(r.totals.A.amountShannons), B: ckb(r.totals.B.amountShannons) },
      outcome: r.outcome,
      batch: r.batch,
      votes: r.votes.map((v) => ({
        guest: v.nickname,
        side: v.side,
        amount_ckb: ckb(v.amountShannons),
        payment_hash: v.paymentHash,
        transitions: v.transitions,
        final_status: v.invoiceStatus,
        payer_payment: v.payerPaymentStatus,
        outcome: v.status === "settled" ? "settled" : v.status === "cancelled" ? `returned (${v.cancelReason})` : v.status,
        preimage: v.preimage, // only present for settled votes (revealed by settle_invoice)
        hold_latency_ms: v.holdLatencyMs,
        resolve_latency_ms: v.resolveLatencyMs,
      })),
    })),
    steps,
    rpc_log: entries,
  };

  const suffix = live ? "-testnet" : "";
  const docs = path.resolve(process.cwd(), "docs");
  fs.mkdirSync(docs, { recursive: true });
  fs.writeFileSync(path.join(docs, `e2e-run-trace${suffix}.json`), JSON.stringify(trace, null, 2) + "\n");
  fs.writeFileSync(path.join(docs, `e2e-run-trace${suffix}.md`), toMarkdown(trace));
  console.log(`\nwrote docs/e2e-run-trace${suffix}.json and .md`);
  if (failures.length) {
    console.error(`\n${failures.length} check(s) FAILED`);
    process.exit(1);
  }
  console.log("\nall checks passed");
}

function toMarkdown(t: {
  mode_label: string;
  mode_reason: string;
  generated_at: string;
  server: string;
  result: string;
  room: string;
  round_seconds: number;
  measurements: Record<string, unknown>;
  rpc_call_counts: Record<string, number>;
  rounds: {
    number: number;
    rematch_of?: number | null;
    song_a: string;
    song_b: string;
    duration_s: number;
    totals_ckb: { A: number; B: number };
    outcome: unknown;
    batch: PublicRound["batch"];
    votes: { guest: string; side: string; amount_ckb: number; payment_hash: string | null; final_status: string | null; payer_payment: string | null; outcome: string; hold_latency_ms: number | null; resolve_latency_ms: number | null; transitions: { status: string }[] }[];
  }[];
  steps: Step[];
}): string {
  const m = t.measurements as Record<string, { n: number; min: number | null; median: number | null; max: number | null }> & {
    batch_ms: { round: number; settled: number; cancelled: number; total_ms: number }[];
    round1_resolved_after_t0_ms: number | null;
  };
  const row = (k: string, label: string) => {
    const s = m[k];
    return `| ${label} | ${s.n} | ${s.min ?? "—"} | ${s.median ?? "—"} | ${s.max ?? "—"} |`;
  };
  const out: string[] = [];
  out.push(`# AuxDuel end-to-end run trace`);
  out.push("");
  out.push(`> **Mode: ${t.mode_label}**  `);
  out.push(`> ${t.mode_reason}. Generated ${t.generated_at} against a ${t.server} by \`scripts/e2e-round.ts\` (\`npm run e2e\`).  `);
  out.push(`> Result: **${t.result}**. Room \`${t.room}\`, ${t.round_seconds} s rounds. Full machine-readable trace with every RPC call: \`docs/e2e-run-trace.json\`.`);
  out.push("");
  if (!t.mode_label.startsWith("Live")) {
    out.push(
      "These numbers come from the **sandbox** (an in-process state machine with fnn v0.10.1's method names, params, results and error messages, and real SHA-256). They show the app's own overhead, not Fiber network latency. A run against real testnet nodes is written to `docs/e2e-run-trace-testnet.*`.",
    );
    out.push("");
  }
  out.push("## Measured latencies (ms)");
  out.push("");
  out.push("| What | n | min | median | max |");
  out.push("|---|---|---|---|---|");
  out.push(row("vote_hold_ms", "Vote locked (new_invoice → send_payment → get_invoice = Received)"));
  out.push(row("new_invoice_ms", "`new_invoice` (hold, sha256)"));
  out.push(row("send_payment_ms", "`send_payment` (payer)"));
  out.push(row("get_invoice_ms", "`get_invoice`"));
  out.push(row("settle_invoice_ms", "`settle_invoice` (winner)"));
  out.push(row("cancel_invoice_ms", "`cancel_invoice` (loser / tie / switch)"));
  out.push(row("get_payment_ms", "`get_payment` (payer read-back after t = 0)"));
  out.push("");
  for (const b of m.batch_ms) out.push(`- Round ${b.round} batch at t = 0: ${b.settled} settled + ${b.cancelled} cancelled in parallel, **${b.total_ms} ms** total`);
  if (m.round1_resolved_after_t0_ms !== null) out.push(`- Round 1 was resolved by the server timer ${m.round1_resolved_after_t0_ms} ms after t = 0 (batch finished)`);
  out.push("");
  out.push("## RPC calls made");
  out.push("");
  out.push("| Method | Calls |");
  out.push("|---|---|");
  for (const [k, v] of Object.entries(t.rpc_call_counts)) out.push(`| \`${k}\` | ${v} |`);
  out.push("");
  for (const r of t.rounds) {
    const o = r.outcome as { kind: string; side?: string; next?: string; tieBrokenByHost?: boolean };
    const outcome = o.kind === "winner" ? `Song ${o.side} wins${o.tieBrokenByHost ? " (tie broken by host)" : ""}` : `Tie → ${o.next === "rematch" ? "instant rematch" : "host picks"}`;
    out.push(`## Round ${r.number}${r.rematch_of ? ` (rematch of round ${r.rematch_of})` : ""}`);
    out.push("");
    out.push(`A: ${r.song_a} · B: ${r.song_b} · ${r.duration_s} s · totals A ${r.totals_ckb.A} CKB vs B ${r.totals_ckb.B} CKB · **${outcome}**`);
    if (r.batch && r.batch.settled + r.batch.cancelled > 0) out.push(`· batch: ${r.batch.settled} settled, ${r.batch.cancelled} cancelled in ${r.batch.totalMs} ms`);
    out.push("");
    out.push("| Guest | Side | CKB | payment_hash | Invoice transitions | Payer `get_payment` | Outcome | Hold ms | Settle/cancel ms |");
    out.push("|---|---|---|---|---|---|---|---|---|");
    for (const v of r.votes) {
      out.push(
        `| ${v.guest} | ${v.side} | ${v.amount_ckb} | \`${v.payment_hash?.slice(0, 12)}…\` | ${v.transitions.map((x) => x.status).join(" → ")} | ${v.payer_payment ?? "—"} | ${v.outcome} | ${v.hold_latency_ms ?? "—"} | ${v.resolve_latency_ms ?? "—"} |`,
      );
    }
    out.push("");
  }
  out.push("## Steps");
  out.push("");
  out.push("| t (ms) | Step | HTTP | Status | ms |");
  out.push("|---|---|---|---|---|");
  for (const s of t.steps) out.push(`| ${s.t_ms} | ${s.step} | ${s.request.method} \`${s.request.path.split("?")[0]}\` | ${s.status} | ${s.ms} |`);
  out.push("");
  return out.join("\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
