// The AuxDuel round engine: rooms, guests, votes-as-hold-invoices and resolution at t = 0.
//
// Flow of one vote:  new_invoice(payment_hash, hash_algorithm "sha256")  ->  payer send_payment
//                    ->  get_invoice == Received  (money locked, nobody has it yet)
// At t = 0, in parallel: settle_invoice(preimage) for the winning side, cancel_invoice for the rest.
// Resolution is idempotent: the timer, the clients and the host can all ask; it runs once.
import { randomBytes, randomUUID } from "node:crypto";
import { createRoomFiber, type RoomFiber } from "@/lib/fiber";
import { pollUntil } from "@/lib/fiber/client";
import { newPreimage, sha256OfPreimage } from "@/lib/fiber/crypto";
import { dropLog, logEntry, logNote } from "@/lib/fiber/rpcLog";
import { globalSingleton } from "@/lib/globalStore";
import { ckbToShannons, formatCkb, sha256Hex, shortHash, type Hex } from "@/lib/hash";
import { cleanNickname, funName } from "@/lib/names";
import type { Song } from "@/lib/songs";
import { tally, winnerOf } from "./tally";
import { nextStepAfterTie } from "./tiebreak";
import {
  UserError,
  type CancelReason,
  type Guest,
  type Room,
  type RoomSettings,
  type Round,
  type Side,
  type TieRule,
  type Vote,
  type WinBy,
} from "./types";

export const VOUCHER_SHANNONS = ckbToShannons(500);
export const MIN_VOTE_SHANNONS = ckbToShannons(1);
export const MAX_VOTE_SHANNONS = ckbToShannons(50);
/** Longer than any round, so holds never expire mid-round. */
export const HOLD_EXPIRY_SECONDS = 600;
export const MAX_GUESTS = 200;
/** Rooms live in memory: cap them so one server can't be filled up. */
export const MAX_ACTIVE_ROOMS = 300;
export const MIN_ROUND_SECONDS = 10;
export const MAX_ROUND_SECONDS = 120;
/** A room nobody is watching is swept after an idle hour; any room after three idle hours. */
const IDLE_UNWATCHED_MS = 60 * 60 * 1000;
const IDLE_ROOM_MS = 3 * 60 * 60 * 1000;
const SWEEP_EVERY_MS = 10 * 60 * 1000;
const PENDING_VOTE_WAIT_MS = 20_000;

export interface EngineConfig {
  /** Server timers resolve rounds at t = 0. Tests switch this off and resolve by hand. */
  autoResolve: boolean;
  /** Override how a room gets its Fiber context (tests). */
  fiberFactory?: (roomId: string) => Promise<RoomFiber>;
}

export const engineConfig: EngineConfig = globalSingleton("engineConfig", () => ({ autoResolve: true }));

interface RoundRuntime {
  pending: Set<Promise<unknown>>;
  resolving?: Promise<Round>;
  timer?: ReturnType<typeof setTimeout>;
}

const state = globalSingleton("engine", () => ({
  rooms: new Map<string, Room>(),
  byPaymentHash: new Map<string, { roomId: string; roundNumber: number; voteId: string }>(),
  listeners: new Map<string, Set<(room: Room) => void>>(),
  runtime: new WeakMap<Round, RoundRuntime>(),
  locks: new Map<string, Promise<void>>(),
  sweeper: null as ReturnType<typeof setInterval> | null,
}));

function runtime(round: Round): RoundRuntime {
  let rt = state.runtime.get(round);
  if (!rt) {
    rt = { pending: new Set() };
    state.runtime.set(round, rt);
  }
  return rt;
}

async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = state.locks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((r) => (release = r));
  const chained = prev.then(() => mine);
  state.locks.set(key, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (state.locks.get(key) === chained) state.locks.delete(key);
  }
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ------------------------------------------------------------------ events

export function subscribeRoom(roomId: string, fn: (room: Room) => void): () => void {
  let set = state.listeners.get(roomId);
  if (!set) {
    set = new Set();
    state.listeners.set(roomId, set);
  }
  set.add(fn);
  return () => set!.delete(fn);
}

function emit(room: Room) {
  room.version++;
  room.lastActivity = Date.now();
  for (const fn of state.listeners.get(room.id) ?? []) {
    try {
      fn(room);
    } catch {
      /* ignore broken listener */
    }
  }
}

// ------------------------------------------------------------------ rooms

const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newRoomId(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    const bytes = randomBytes(4);
    const id = [...bytes].map((b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join("");
    if (!state.rooms.has(id)) return id;
  }
  return randomBytes(3).toString("hex").toUpperCase();
}

export interface SettingsInput {
  voteAmountCkb?: number;
  roundSeconds?: number;
  tieRule?: TieRule;
  winBy?: WinBy;
}

function applySettings(base: RoomSettings, input: SettingsInput = {}): RoomSettings {
  const s = { ...base };
  if (input.voteAmountCkb !== undefined) {
    const v = Number(input.voteAmountCkb);
    if (!Number.isFinite(v) || v < 1 || v > 50) throw new UserError("Vote amount must be 1–50 CKB");
    s.voteAmountShannons = ckbToShannons(Math.round(v));
  }
  if (input.roundSeconds !== undefined) {
    const r = Math.round(Number(input.roundSeconds));
    if (!Number.isFinite(r) || r < MIN_ROUND_SECONDS || r > MAX_ROUND_SECONDS) {
      throw new UserError(`Round length must be ${MIN_ROUND_SECONDS}–${MAX_ROUND_SECONDS} seconds`);
    }
    s.roundSeconds = r;
  }
  if (input.tieRule !== undefined) {
    if (input.tieRule !== "rematch" && input.tieRule !== "host_pick") throw new UserError("Unknown tie rule");
    s.tieRule = input.tieRule;
  }
  if (input.winBy !== undefined) {
    if (input.winBy !== "amount" && input.winBy !== "voters") throw new UserError("Unknown win rule");
    s.winBy = input.winBy;
  }
  return s;
}

export const DEFAULT_SETTINGS: RoomSettings = {
  voteAmountShannons: ckbToShannons(10),
  roundSeconds: 30,
  rematchSeconds: 20,
  tieRule: "rematch",
  winBy: "amount",
};

export async function createRoom(opts: { judge?: boolean; settings?: SettingsInput } = {}): Promise<Room> {
  ensureSweeper();
  await sweepIdleRooms();
  if (activeRoomCount() >= MAX_ACTIVE_ROOMS) {
    throw new UserError(`This server is at its limit of ${MAX_ACTIVE_ROOMS} active rooms. Try again in a few minutes.`, 503);
  }
  const settings = applySettings(DEFAULT_SETTINGS, opts.settings);
  const id = newRoomId();
  const fiber = await (engineConfig.fiberFactory ?? createRoomFiber)(id);
  // Show the node in the inspector straight away. In live mode a dead node is an error, not a fallback.
  try {
    await fiber.host.nodeInfo();
  } catch (e) {
    if (fiber.mode === "live") throw new UserError(`Live fnn node did not answer node_info: ${errMsg(e)}`, 502);
  }
  const now = Date.now();
  const room: Room = {
    id,
    hostSecret: randomBytes(16).toString("hex"),
    createdAt: now,
    lastActivity: now,
    mode: fiber.mode,
    settings,
    guests: new Map(),
    rounds: [],
    hostEarningsShannons: 0n,
    fiber,
    version: 0,
    closed: false,
    judge: !!opts.judge,
  };
  state.rooms.set(id, room);
  return room;
}

export function getRoom(id: string): Room | undefined {
  return state.rooms.get(id.toUpperCase());
}

export function requireRoom(id: string): Room {
  const room = getRoom(id);
  if (!room) {
    throw new UserError(
      `Room ${id.toUpperCase()} not found. Rooms live in this server's memory, so it may have expired or the server restarted.`,
      404,
    );
  }
  if (room.closed) throw new UserError(`Room ${room.id} was closed by the host`, 410);
  return room;
}

export function requireHost(room: Room, secret: string | null | undefined) {
  if (!secret || secret !== room.hostSecret) throw new UserError("Only the host can do that", 403);
}

export function updateSettings(room: Room, input: SettingsInput) {
  room.settings = applySettings(room.settings, input);
  emit(room);
  return room.settings;
}

export function currentRound(room: Room): Round | undefined {
  return room.rounds[room.rounds.length - 1];
}

/** Host abandons the room: every open hold is cancelled so no guest money stays locked. */
export async function closeRoom(room: Room, reason = "Host closed the room") {
  if (room.closed) return;
  // From here on no vote, round or rematch can start.
  room.closing = true;
  // Let a resolution that is already running finish its settle/cancel batch first.
  await Promise.allSettled(room.rounds.map((r) => state.runtime.get(r)?.resolving).filter(Boolean));
  const round = currentRound(room);
  if (round) {
    const rt = runtime(round);
    if (rt.timer) clearTimeout(rt.timer);
    await Promise.allSettled([...rt.pending]);
    const held = round.votes.filter((v) => v.status === "held");
    if (held.length) {
      await Promise.all(held.map((v) => cancelVote(room, v, "abandoned")));
      logNote(room.id, room.mode, `${reason}: cancelled ${held.length} open hold(s), everyone refunded`);
    }
    if (round.status === "open" || round.status === "resolving") {
      round.status = "resolved";
      round.error = reason;
    }
  }
  room.closed = true;
  emit(room);
}

function activeRoomCount(): number {
  let n = 0;
  for (const room of state.rooms.values()) if (!room.closed) n++;
  return n;
}

function watchers(roomId: string): number {
  return state.listeners.get(roomId)?.size ?? 0;
}

/** Sweep on a timer as well as on room creation, so idle rooms go even when nobody creates new ones. */
function ensureSweeper() {
  if (state.sweeper) return;
  state.sweeper = setInterval(() => void sweepIdleRooms().catch(() => {}), SWEEP_EVERY_MS);
  state.sweeper.unref?.();
}

/**
 * Close and forget idle rooms: unwatched for an hour, or idle for three hours, or closed for 10 minutes.
 * Everything the room owns goes with it: its RPC log, its payment-hash index entries and its listeners.
 */
export async function sweepIdleRooms(now = Date.now()): Promise<number> {
  let swept = 0;
  for (const room of [...state.rooms.values()]) {
    const idle = now - room.lastActivity;
    const expired = room.closed
      ? idle > SWEEP_EVERY_MS
      : idle > IDLE_ROOM_MS || (idle > IDLE_UNWATCHED_MS && watchers(room.id) === 0);
    if (!expired) continue;
    if (!room.closed) await closeRoom(room, "Room expired after being idle").catch(() => {});
    forgetRoom(room);
    swept++;
  }
  return swept;
}

function forgetRoom(room: Room) {
  state.rooms.delete(room.id);
  for (const round of room.rounds) {
    for (const v of round.votes) if (v.paymentHash) state.byPaymentHash.delete(v.paymentHash);
  }
  state.listeners.delete(room.id);
  dropLog(room.id);
}

// ------------------------------------------------------------------ guests

export function joinRoom(room: Room, nicknameInput?: unknown, opts: { simulated?: boolean } = {}): Guest {
  if (room.guests.size >= MAX_GUESTS) throw new UserError("This room is full", 409);
  let nickname = cleanNickname(nicknameInput) ?? funName();
  const taken = new Set([...room.guests.values()].map((g) => g.nickname.toLowerCase()));
  if (taken.has(nickname.toLowerCase())) {
    let i = 2;
    while (taken.has(`${nickname}${i}`.toLowerCase())) i++;
    nickname = `${nickname}${i}`;
  }
  const guest: Guest = {
    id: randomUUID().slice(0, 8),
    token: randomBytes(16).toString("hex"),
    nickname,
    simulated: !!opts.simulated,
    joinedAt: Date.now(),
    voucherShannons: VOUCHER_SHANNONS,
    availableShannons: VOUCHER_SHANNONS,
    lockedShannons: 0n,
    spentShannons: 0n,
    refundedShannons: 0n,
    payerLabel: "",
  };
  guest.payerLabel = room.fiber.registerGuest(guest.id, guest.nickname, VOUCHER_SHANNONS).payerLabel;
  room.guests.set(guest.id, guest);
  logNote(
    room.id,
    room.mode,
    `${nickname}${guest.simulated ? " (demo crowd, simulated guest)" : ""} joined with a 500 CKB venue voucher · ` +
      (room.mode === "sandbox" ? "simulated channel guest⇄host opened" : `votes paid by ${guest.payerLabel}`),
  );
  emit(room);
  return guest;
}

export function requireGuest(room: Room, guestId: unknown, token: unknown): Guest {
  const guest = typeof guestId === "string" ? room.guests.get(guestId) : undefined;
  if (!guest || guest.token !== token) throw new UserError("Unknown guest — join the room again", 403);
  return guest;
}

// ------------------------------------------------------------------ rounds

export function startRound(room: Room, input: { songA: Song; songB: Song; durationSec?: number }): Round {
  const cur = currentRound(room);
  if (cur && (cur.status === "open" || cur.status === "resolving")) {
    throw new UserError("A round is already running", 409);
  }
  if (room.closing) throw new UserError("This room is closing", 410);
  const durationSec = input.durationSec ?? room.settings.roundSeconds;
  if (!Number.isFinite(durationSec) || durationSec < MIN_ROUND_SECONDS || durationSec > MAX_ROUND_SECONDS) {
    throw new UserError(`Round length must be ${MIN_ROUND_SECONDS}–${MAX_ROUND_SECONDS} seconds`);
  }
  if (input.songA.id === input.songB.id) throw new UserError("Pick two different songs");
  return openRound(room, { songA: input.songA, songB: input.songB, durationSec, tieDepth: 0, winBy: room.settings.winBy });
}

const WIN_RULE_TEXT: Record<WinBy, string> = { amount: "most CKB backed wins", voters: "most backers wins" };

function openRound(
  room: Room,
  r: { songA: Song; songB: Song; durationSec: number; tieDepth: 0 | 1; rematchOf?: number; winBy: WinBy },
): Round {
  const now = Date.now();
  const round: Round = {
    number: room.rounds.length + 1,
    songA: r.songA,
    songB: r.songB,
    durationSec: r.durationSec,
    startedAt: now,
    endsAt: now + r.durationSec * 1000,
    status: "open",
    votes: [],
    tieDepth: r.tieDepth,
    rematchOf: r.rematchOf,
    winBy: r.winBy,
  };
  room.rounds.push(round);
  logNote(
    room.id,
    room.mode,
    `Round ${round.number}${r.rematchOf ? ` (rematch of round ${r.rematchOf})` : ""} started: ` +
      `A "${round.songA.title}" vs B "${round.songB.title}" · ${round.durationSec} s · vote ${formatCkb(room.settings.voteAmountShannons)} · ${WIN_RULE_TEXT[round.winBy]}`,
  );
  scheduleResolve(room, round);
  emit(room);
  return round;
}

function scheduleResolve(room: Room, round: Round) {
  if (!engineConfig.autoResolve) return;
  const rt = runtime(round);
  rt.timer = setTimeout(
    () => {
      resolveRound(room, round.number, "timer").catch((e) =>
        logNote(room.id, room.mode, `Auto-resolve failed: ${errMsg(e)}`, { ok: false }),
      );
    },
    Math.max(0, round.endsAt - Date.now()) + 25,
  );
  rt.timer.unref?.();
}

/** Lazy safety net for hosts where timers may not fire (serverless): any read past endsAt resolves. */
export function tick(room: Room) {
  const round = currentRound(room);
  if (round && round.status === "open" && Date.now() >= round.endsAt) {
    resolveRound(room, round.number, "timer").catch(() => {});
  }
}

// ------------------------------------------------------------------ votes

export interface CastVoteInput {
  side: Side;
  amountShannons?: bigint;
}

export async function castVote(room: Room, guest: Guest, input: CastVoteInput): Promise<Vote> {
  if (input.side !== "A" && input.side !== "B") throw new UserError("Side must be A or B");
  return withLock(`vote:${room.id}:${guest.id}`, async () => {
    if (room.closing) throw new UserError("This room is closing", 410);
    const round = currentRound(room);
    if (!round || round.status !== "open" || Date.now() >= round.endsAt) {
      throw new UserError("Voting is closed for this round", 409);
    }
    const amount = input.amountShannons ?? room.settings.voteAmountShannons;
    if (amount < MIN_VOTE_SHANNONS || amount > MAX_VOTE_SHANNONS) {
      throw new UserError("A vote must be 1–50 CKB");
    }
    const rt = runtime(round);
    const work = (async () => {
      const existing = round.votes.find((v) => v.guestId === guest.id && v.status === "held");
      if (existing && existing.side === input.side && existing.amountShannons === amount) return existing;
      // Check the new stake is affordable BEFORE touching the old hold (whose amount comes back on
      // cancel), so an unaffordable switch never wipes a vote the guest already has.
      const spendable = guest.availableShannons + (existing ? existing.amountShannons : 0n);
      if (spendable < amount) {
        throw new UserError(
          `Not enough voucher balance for ${formatCkb(amount)} (${formatCkb(guest.availableShannons)} free` +
            `${existing ? ` + ${formatCkb(existing.amountShannons)} in your current vote` : ""})` +
            `${existing ? ". Your current vote stays as it is." : ""}`,
          402,
        );
      }
      if (existing) {
        // One vote per guest per round: switching cancels the old hold first. Only if that cancel
        // really succeeded do we create the new hold, so a guest can never end up with two.
        const cancelled = await cancelVote(room, existing, "changed", { keepOnFailure: true });
        emit(room);
        if (cancelled !== "cancelled") {
          throw new UserError("Couldn't release your current vote on Fiber, so it stays as it is. Please try again.", 502);
        }
      }
      return holdVote(room, round, guest, input.side, amount);
    })();
    rt.pending.add(work);
    try {
      return await work;
    } finally {
      rt.pending.delete(work);
    }
  });
}

async function holdVote(room: Room, round: Round, guest: Guest, side: Side, amount: bigint): Promise<Vote> {
  const preimage = newPreimage();
  const paymentHash = sha256OfPreimage(preimage);
  const vote: Vote = {
    id: randomUUID().slice(0, 12),
    guestId: guest.id,
    nickname: guest.nickname,
    simulated: guest.simulated,
    roundNumber: round.number,
    side,
    amountShannons: amount,
    paymentHash,
    preimage,
    invoiceAddress: null,
    status: "pending",
    invoiceStatus: null,
    transitions: [],
    createdAt: Date.now(),
    mode: room.mode,
  };
  round.votes.push(vote);
  state.byPaymentHash.set(paymentHash, { roomId: room.id, roundNumber: round.number, voteId: vote.id });
  logNote(
    room.id,
    room.mode,
    `${guest.nickname} backs Song ${side} with ${formatCkb(amount)}: fresh 32-byte preimage generated, ` +
      `payment_hash = sha256(preimage) = ${shortHash(paymentHash)} (preimage hidden until settle)`,
    { paymentHash },
  );
  // Reserve the voucher before paying, so a guest can never lock more than they hold.
  guest.availableShannons -= amount;
  guest.lockedShannons += amount;
  emit(room);

  const t0 = performance.now();
  const side_ = side === "A" ? round.songA : round.songB;
  let invoiceCreated = false;
  try {
    const inv = await room.fiber.host.newHoldInvoice({
      amountShannons: amount,
      paymentHash,
      description: `AuxDuel room ${room.id} round ${round.number}: back Song ${side} (${side_.title})`.slice(0, 120),
      expirySeconds: HOLD_EXPIRY_SECONDS,
    });
    invoiceCreated = true;
    vote.invoiceAddress = inv.invoice_address;
    mark(vote, "Open");

    const payer = room.fiber.payerFor(guest.id, guest.nickname);
    const pay = await payer.sendPayment({ invoice: inv.invoice_address }, paymentHash);
    if (pay.status === "Failed") throw new Error(pay.failed_error ?? "payment failed");
    // The payer's payment is now Inflight (a payment status, shown in the Inspector's RPC log);
    // the invoice itself moves Open -> Received once the HTLC is held at the host node.

    const got = await pollUntil(
      () => room.fiber.host.getInvoice(paymentHash),
      (r) => r.status !== "Open",
      { timeoutMs: 15_000, intervalMs: 200 },
    );
    if (got.status !== "Received") throw new Error(`hold not received (invoice status ${got.status})`);
    vote.status = "held";
    vote.invoiceStatus = "Received";
    vote.heldAt = Date.now();
    vote.holdLatencyMs = Math.round((performance.now() - t0) * 100) / 100;
    mark(vote, "Received");
    if (round.status === "resolved" || round.status === "tied") {
      // Arrived after t = 0 was already settled (only possible on a very slow live node): refund it.
      await cancelVote(room, vote, "late");
    }
    emit(room);
    return vote;
  } catch (e) {
    vote.status = "failed";
    vote.error = errMsg(e);
    guest.availableShannons += amount;
    guest.lockedShannons -= amount;
    if (invoiceCreated) {
      await room.fiber.host.cancelInvoice(paymentHash).catch(() => {});
      vote.invoiceStatus = "Cancelled";
      vote.cancelReason = "payment_failed";
    }
    emit(room);
    throw new UserError(`Could not lock your vote on Fiber: ${vote.error}`, 502);
  }
}

function mark(vote: Vote, status: Vote["transitions"][number]["status"]) {
  vote.transitions.push({ status, at: new Date().toISOString() });
  vote.invoiceStatus = status;
}

async function settleVote(room: Room, vote: Vote): Promise<"settled" | "failed"> {
  const t0 = performance.now();
  try {
    await room.fiber.host.settleInvoice(vote.paymentHash!, vote.preimage!);
    vote.resolveLatencyMs = Math.round((performance.now() - t0) * 100) / 100;
    vote.status = "settled";
    vote.resolvedAt = Date.now();
    // The sandbox settles synchronously. A real fnn node stores the preimage and fulfils the held
    // TLC a moment later, so live mode confirms Paid with get_invoice afterwards.
    const status = room.mode === "sandbox" ? "Paid" : "Received";
    mark(vote, status);
    vote.settleProof = { rpc: "settle_invoice", status, at: new Date().toISOString() };
    const guest = room.guests.get(vote.guestId);
    if (guest) {
      guest.lockedShannons -= vote.amountShannons;
      guest.spentShannons += vote.amountShannons;
    }
    room.hostEarningsShannons += vote.amountShannons;
    const ok = sha256Hex(vote.preimage!) === vote.paymentHash;
    logEntry(room.id, {
      mode: room.mode,
      kind: "verify",
      paymentHash: vote.paymentHash!,
      ok,
      text: `preimage revealed ${shortHash(vote.preimage)} · verified: sha256(preimage) = payment_hash ${ok ? "✓" : "✗"}`,
    });
    return "settled";
  } catch (e) {
    vote.error = `settle_invoice failed: ${errMsg(e)}`;
    vote.status = "failed";
    return "failed";
  }
}

async function cancelVote(
  room: Room,
  vote: Vote,
  reason: CancelReason,
  opts: { keepOnFailure?: boolean } = {},
): Promise<"cancelled" | "failed"> {
  const t0 = performance.now();
  try {
    const res = await room.fiber.host.cancelInvoice(vote.paymentHash!);
    vote.resolveLatencyMs = Math.round((performance.now() - t0) * 100) / 100;
    vote.status = "cancelled";
    vote.cancelReason = reason;
    vote.resolvedAt = Date.now();
    mark(vote, res.status);
    vote.cancelProof = { rpc: "cancel_invoice", status: res.status, at: new Date().toISOString() };
    const guest = room.guests.get(vote.guestId);
    if (guest) {
      guest.lockedShannons -= vote.amountShannons;
      guest.availableShannons += vote.amountShannons;
      guest.refundedShannons += vote.amountShannons;
    }
    return "cancelled";
  } catch (e) {
    if (opts.keepOnFailure) {
      // The hold is still in place on the node: leave the vote exactly as it was.
      logNote(room.id, room.mode, `${vote.nickname}: cancel_invoice failed (${errMsg(e)}), current vote kept`, {
        ok: false,
        paymentHash: vote.paymentHash ?? undefined,
      });
      return "failed";
    }
    vote.error = `cancel_invoice failed: ${errMsg(e)}`;
    vote.status = "failed";
    return "failed";
  }
}

// ------------------------------------------------------------------ resolution

export type ResolveTrigger = "timer" | "client" | "host";

export async function resolveRound(room: Room, roundNumber: number | undefined, trigger: ResolveTrigger): Promise<Round> {
  const round = roundNumber ? room.rounds.find((r) => r.number === roundNumber) : currentRound(room);
  if (!round) throw new UserError("No such round", 404);
  const rt = runtime(round);
  // Idempotent: one resolution per round, whoever asks first. No await before this line.
  if (rt.resolving) return rt.resolving;
  if (round.status !== "open") return round;
  if (trigger === "client" && Date.now() < round.endsAt - 300) {
    throw new UserError("The round is still running", 409);
  }
  rt.resolving = doResolve(room, round, trigger);
  return rt.resolving;
}

async function doResolve(room: Room, round: Round, trigger: ResolveTrigger): Promise<Round> {
  const rt = runtime(round);
  if (rt.timer) clearTimeout(rt.timer);
  round.status = "resolving";
  if (trigger === "host" && Date.now() < round.endsAt) round.endsAt = Date.now();
  emit(room);

  // Votes already on their way finish (or fail) before we count.
  await Promise.race([
    Promise.allSettled([...rt.pending]),
    new Promise((r) => setTimeout(r, PENDING_VOTE_WAIT_MS)),
  ]);

  const held = round.votes.filter((v) => v.status === "held");
  const totals = tally(held);
  round.totals = totals;
  const winner = winnerOf(totals, round.winBy);
  logNote(
    room.id,
    room.mode,
    `t = 0 (${trigger}) · Song A ${formatCkb(totals.A.amountShannons)} from ${totals.A.voters} · ` +
      `Song B ${formatCkb(totals.B.amountShannons)} from ${totals.B.voters} · ` +
      (winner ? `Song ${winner} wins` : "tie"),
  );

  const t0 = performance.now();
  let results: ("settled" | "cancelled" | "failed")[];
  if (winner) {
    results = await Promise.all(
      held.map((v) => (v.side === winner ? settleVote(room, v) : cancelVote(room, v, "lost"))),
    );
  } else {
    results = await Promise.all(held.map((v) => cancelVote(room, v, "tie")));
  }
  const totalMs = Math.round((performance.now() - t0) * 100) / 100;
  const settledVotes = held.filter((v) => v.status === "settled");
  const cancelledVotes = held.filter((v) => v.status === "cancelled");
  round.batch = {
    settled: results.filter((r) => r === "settled").length,
    cancelled: results.filter((r) => r === "cancelled").length,
    failed: results.filter((r) => r === "failed").length,
    totalMs,
    at: new Date().toISOString(),
    settledShannons: settledVotes.reduce((s, v) => s + v.amountShannons, 0n),
    refundedShannons: cancelledVotes.reduce((s, v) => s + v.amountShannons, 0n),
  };
  logEntry(room.id, {
    mode: room.mode,
    kind: "batch",
    ok: round.batch.failed === 0,
    latencyMs: totalMs,
    text:
      `Batch at t = 0: ${round.batch.settled} settled, ${round.batch.cancelled} cancelled` +
      `${round.batch.failed ? `, ${round.batch.failed} FAILED` : ""}, total ${totalMs} ms`,
  });
  if (round.batch.failed) {
    const firstErr = held.find((v) => v.status === "failed")?.error;
    round.error = `${round.batch.failed} Fiber call(s) failed: ${firstErr}`;
  }

  if (winner) {
    round.outcome = { kind: "winner", side: winner, decidedBy: "crowd", tieBrokenByHost: false };
    round.status = "resolved";
    room.nowPlaying = {
      song: winner === "A" ? round.songA : round.songB,
      roundNumber: round.number,
      side: winner,
      decidedBy: "crowd",
      since: Date.now(),
    };
  } else {
    round.status = "tied";
    const next = nextStepAfterTie(round.tieDepth, room.settings.tieRule);
    if (room.closing || room.closed) {
      round.outcome = { kind: "tie", next: "closed" };
      logNote(room.id, room.mode, "Tie: every hold cancelled, nobody pays. The room is closing, so no rematch.");
    } else if (next === "rematch") {
      const rematch = openRound(room, {
        songA: round.songA,
        songB: round.songB,
        durationSec: room.settings.rematchSeconds,
        tieDepth: 1,
        rematchOf: round.number,
        winBy: round.winBy,
      });
      round.outcome = { kind: "tie", next: "rematch", rematchRound: rematch.number };
      logNote(room.id, room.mode, `Tie: every hold cancelled, nobody pays. Instant rematch: round ${rematch.number}`);
    } else {
      round.outcome = { kind: "tie", next: "host_pick" };
      logNote(room.id, room.mode, `Tie${round.tieDepth ? " again" : ""}: every hold cancelled, nobody pays. Host picks the song.`);
    }
  }
  emit(room);
  if (room.mode === "live" && settledVotes.length) void confirmPaid(room, settledVotes);
  void confirmFromNodes(room, [...settledVotes, ...cancelledVotes]);
  return round;
}

/**
 * After the batch (not counted in its time): read both ends back from the nodes. The payer's payment
 * is Success for a settled vote and Failed for a cancelled one (the held HTLC failed back, so nothing
 * left the guest's channel), and the host's list_channels shows no HTLC of this round still held.
 */
async function confirmFromNodes(room: Room, votes: Vote[]) {
  if (!votes.length) return;
  const live = room.mode === "live";
  await Promise.all(
    votes.map(async (v) => {
      try {
        const payer = room.fiber.payerFor(v.guestId, v.nickname);
        const p = await pollUntil(
          () => payer.getPayment(v.paymentHash!),
          (x) => x.status === "Success" || x.status === "Failed",
          { timeoutMs: live ? 20_000 : 1_000, intervalMs: live ? 400 : 50 },
        );
        v.payerPayment = { rpc: "get_payment", status: p.status, at: new Date().toISOString() };
        const want = v.status === "settled" ? "Success" : "Failed";
        if (p.status !== want) {
          logNote(room.id, room.mode, `${v.nickname}: payer payment is ${p.status}, expected ${want}`, { ok: false });
        }
      } catch {
        // The failed call is already in the Inspector log; the receipt just omits the payer read-back.
      }
    }),
  );
  await room.fiber.host.listChannels().catch(() => {});
  emit(room);
}

/** Live mode: read the final invoice status back from the node until Paid. */
async function confirmPaid(room: Room, votes: Vote[]) {
  await Promise.all(
    votes.map(async (v) => {
      try {
        const r = await pollUntil(
          () => room.fiber.host.getInvoice(v.paymentHash!),
          (x) => x.status === "Paid",
          { timeoutMs: 15_000, intervalMs: 300 },
        );
        if (r.status === "Paid") {
          mark(v, "Paid");
          if (v.settleProof) v.settleProof.status = "Paid";
        }
      } catch {
        /* the inspector already shows the failed call */
      }
    }),
  );
  emit(room);
}

export function hostPick(room: Room, roundNumber: number | undefined, side: Side): Round {
  if (side !== "A" && side !== "B") throw new UserError("Side must be A or B");
  const round = roundNumber ? room.rounds.find((r) => r.number === roundNumber) : currentRound(room);
  if (!round || round.status !== "tied" || round.outcome?.kind !== "tie" || round.outcome.next !== "host_pick") {
    throw new UserError("There is no tie waiting for the host", 409);
  }
  round.outcome = { kind: "winner", side, decidedBy: "host", tieBrokenByHost: true };
  round.status = "resolved";
  room.nowPlaying = {
    song: side === "A" ? round.songA : round.songB,
    roundNumber: round.number,
    side,
    decidedBy: "host",
    since: Date.now(),
  };
  logNote(room.id, room.mode, `Tie broken by host: Song ${side} plays. Nobody was charged for the tie.`);
  emit(room);
  return round;
}

// ------------------------------------------------------------------ demo crowd

/**
 * Adds simulated guests who vote at random (labelled "demo crowd" everywhere). In sandbox mode their
 * payments are simulated; in live mode they are paid by the demo payer nodes like any other vote.
 */
export function addDemoCrowd(room: Room, count: number, staggerMs = 350): { scheduled: number } {
  const round = currentRound(room);
  if (!round || round.status !== "open") throw new UserError("Start a round first", 409);
  const n = Math.max(1, Math.min(12, Math.round(count)));
  const base = room.settings.voteAmountShannons;
  for (let i = 0; i < n; i++) {
    const guest = joinRoom(room, undefined, { simulated: true });
    const side: Side = Math.random() < 0.5 ? "A" : "B";
    const mult = [1n, 1n, 1n, 2n][Math.floor(Math.random() * 4)];
    const amount = base * mult > MAX_VOTE_SHANNONS ? base : base * mult;
    const go = () =>
      castVote(room, guest, { side, amountShannons: amount }).catch((e) =>
        logNote(room.id, room.mode, `Demo crowd vote by ${guest.nickname} not placed: ${errMsg(e)}`, { ok: false }),
      );
    if (staggerMs > 0) setTimeout(go, i * staggerMs).unref?.();
    else void go();
  }
  return { scheduled: n };
}

// ------------------------------------------------------------------ lookups

export function findVoteByHash(paymentHash: string): { room: Room; round: Round; vote: Vote } | null {
  const ref = state.byPaymentHash.get(paymentHash.toLowerCase());
  if (!ref) return null;
  const room = state.rooms.get(ref.roomId);
  const round = room?.rounds.find((r) => r.number === ref.roundNumber);
  const vote = round?.votes.find((v) => v.id === ref.voteId);
  return room && round && vote ? { room, round, vote } : null;
}

export function _resetForTests() {
  for (const room of state.rooms.values()) dropLog(room.id);
  state.rooms.clear();
  state.byPaymentHash.clear();
  state.listeners.clear();
  state.locks.clear();
}

export type { Hex };
