"use client";
// Guest / crowd screen (phone, portrait): join, voucher balance, back a song with one tap,
// then the result flip: "Paid — your song is playing!" or "Returned — 100% back to you, instantly".
import { useEffect, useMemo, useState } from "react";
import { api, loadGuestRaw, saveGuest, type GuestIdentity } from "@/lib/clientApi";
import { formatCkb, shannonsToCkb, shortHash } from "@/lib/hash";
import type { PublicRound, PublicVote, Side } from "@/lib/publicTypes";
import type { Song } from "@/lib/songs";
import { Wordmark } from "./Brand";
import { Loading, RoomGone } from "./HostScreen";
import { Inspector } from "./Inspector";
import { ModeBadge } from "./ModeBadge";
import { PaymentProof, ResultCard } from "./Receipt";
import { SongArt } from "./SongArt";
import { TugOfWar } from "./TugOfWar";
import { useClientValue } from "./useClientValue";
import { useCountdown, useRoom } from "./useRoom";

const sideText = (s: Side) => (s === "A" ? "text-side-a" : "text-side-b");

// One join request per tab slot, even if React runs the effect twice in development.
const pendingJoins = new Map<string, Promise<GuestIdentity>>();

function slotFromUrl(): string {
  const demo = new URLSearchParams(window.location.search).get("demo");
  return demo ? `demo${demo}` : "main";
}

export function GuestScreen({ roomId }: { roomId: string }) {
  const { state, rpc, error, offset, apply } = useRoom(roomId);
  // Identity is per tab (+ demo slot), so Guest Tab 1 and Guest Tab 2 are two different guests.
  const slot = useClientValue<string | null>(slotFromUrl, null);
  const storedRaw = useClientValue<string | null>(() => loadGuestRaw(roomId, slotFromUrl()), null);
  const stored = useMemo<GuestIdentity | null>(() => (storedRaw ? (JSON.parse(storedRaw) as GuestIdentity) : null), [storedRaw]);
  const [joined, setJoined] = useState<GuestIdentity | null>(null);
  const [nickname, setNickname] = useState("");
  const [joining, setJoining] = useState(false);
  const [stake, setStake] = useState<number | null>(null);
  const [voting, setVoting] = useState<Side | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // A stored identity the server no longer knows (restart / expired room) is ignored.
  const storedKnown = !!(stored && state?.guests.some((g) => g.id === stored.guestId));
  const me = joined ?? (storedKnown ? stored : null);
  const isDemo = !!slot?.startsWith("demo");
  const needsAutoJoin = isDemo && !!state && !me;

  function startJoin(name: string | undefined, s: string): Promise<GuestIdentity> {
    const key = `${roomId}:${s}`;
    let p = pendingJoins.get(key);
    if (!p) {
      p = api.join(roomId, name?.trim() || undefined).then((g) => {
        const id = { guestId: g.guestId, token: g.token, nickname: g.nickname };
        saveGuest(roomId, s, id);
        return id;
      });
      p.finally(() => setTimeout(() => pendingJoins.delete(key), 0)).catch(() => {});
      pendingJoins.set(key, p);
    }
    return p;
  }

  async function join(name?: string) {
    if (!slot) return;
    setJoining(true);
    setErr(null);
    try {
      setJoined(await startJoin(name, slot));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setJoining(false);
    }
  }

  // Judge tabs (?demo=1 / ?demo=2) join instantly, no form.
  useEffect(() => {
    if (!needsAutoJoin || !slot) return;
    let alive = true;
    startJoin(undefined, slot)
      .then((id) => alive && setJoined(id))
      .catch((e) => alive && setErr(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsAutoJoin, slot, roomId]);

  const round = state?.round ?? null;
  const remaining = useCountdown(round?.status === "open" ? round.endsAt : undefined, offset);
  const timeUp = round?.status === "open" && remaining === 0;
  useEffect(() => {
    if (!timeUp || !round) return;
    const t = setTimeout(() => api.resolve(roomId, { round: round.number, trigger: "client" }).catch(() => {}), 1200 + Math.random() * 800);
    return () => clearTimeout(t);
  }, [timeUp, round, roomId]);

  const meGuest = state && me ? state.guests.find((g) => g.id === me.guestId) : undefined;
  const base = state ? shannonsToCkb(state.settings.voteAmountShannons) : 10;
  const stakes = useMemo(() => [...new Set([base, base * 2, base * 5].filter((n) => n <= 50))], [base]);
  const amount = stake && stakes.includes(stake) ? stake : base;

  if (error) return <RoomGone message={error} />;
  if (!state || !slot) return <Loading />;

  if ((me && !meGuest) || needsAutoJoin) return <Loading />;
  if (!me || !meGuest) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 py-8">
        <Header roomId={state.id} mode={state.mode} label={state.modeLabel} />
        <div className="rounded-3xl border border-line bg-panel p-6">
          <div className="font-display text-3xl">Join the duel</div>
          <p className="mt-2 text-sm text-muted">
            You get a <b className="text-text">500 CKB venue voucher</b>. Back the song you want next with a tap. If your song loses,
            every bit comes straight back.
          </p>
          <form
            className="mt-5 flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void join(nickname);
            }}
          >
            <input
              value={nickname}
              onChange={(e) => setNickname(e.target.value.slice(0, 20))}
              placeholder="Your name (or leave blank for a fun one)"
              aria-label="Nickname"
              className="rounded-xl border border-line bg-ink px-4 py-3"
            />
            <button disabled={joining} className="rounded-full bg-side-b px-6 py-3 font-semibold text-ink disabled:opacity-60">
              {joining ? "Joining…" : "Join"}
            </button>
          </form>
          {err && <p className="mt-3 text-sm text-danger">{err}</p>}
        </div>
        <Inspector entries={rpc} />
      </main>
    );
  }

  const myVotes = round ? round.votes.filter((v) => v.guestId === me.guestId) : [];
  const active = [...myVotes].reverse().find((v) => v.status === "held" || v.status === "pending");
  const final = [...myVotes].reverse().find((v) => v.cancelReason !== "changed" && v.status !== "pending");
  const prevTie = round?.rematchOf ? state.history.find((r) => r.number === round.rematchOf) : null;
  const prevTieMine = prevTie?.votes.filter((v) => v.guestId === me.guestId && v.cancelReason === "tie") ?? [];

  async function vote(side: Side) {
    setVoting(side);
    setErr(null);
    try {
      await api.vote(roomId, me!, side, amount);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setVoting(null);
      api.state(roomId).then(apply).catch(() => {});
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 py-5 pb-24">
      <Header roomId={state.id} mode={state.mode} label={state.modeLabel} />
      <div className="rounded-2xl border border-line bg-panel px-4 py-3">
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-muted">Hi {meGuest.nickname}</span>
          <span className="text-xs uppercase tracking-widest text-muted">venue voucher</span>
        </div>
        <div className="font-display text-4xl font-extrabold tabular-nums">{formatCkb(meGuest.availableShannons)}</div>
        <div className="mt-1 flex flex-wrap gap-x-4 text-sm">
          {BigInt(meGuest.lockedShannons) > 0n && <span className="text-side-b">Locked {formatCkb(meGuest.lockedShannons)}</span>}
          <span className="text-gold">Paid {formatCkb(meGuest.spentShannons)}</span>
          <span className="text-mint">Returned {formatCkb(meGuest.refundedShannons)}</span>
        </div>
      </div>

      {err && <div className="rounded-xl border border-danger/50 bg-danger/10 px-4 py-3 text-sm text-danger">{err}</div>}

      {!round && <Waiting text="Waiting for the DJ to start the first duel…" />}

      {round && (round.status === "open" || round.status === "resolving") && (
        <>
          {prevTie && (
            <div className="pop rounded-2xl border border-gold/50 bg-gold/10 px-4 py-3 text-sm">
              <b className="text-gold">Tie!</b>{" "}
              {prevTieMine.length
                ? `Your ${formatCkb(prevTieMine[0].amountShannons)} came straight back. `
                : "Everyone was refunded. "}
              Rematch: back a song again.
            </div>
          )}
          <div className="flex items-end justify-between">
            <div>
              <div className="text-xs font-bold uppercase tracking-[0.2em] text-muted">
                Round {String(round.number).padStart(2, "0")}
                {round.rematchOf ? " · rematch" : ""}
              </div>
              <div className="font-display text-2xl">Back the next track</div>
            </div>
            <div className={`font-display text-5xl font-extrabold tabular-nums ${remaining < 5000 ? "text-danger" : ""}`}>
              {round.status === "resolving" ? 0 : Math.ceil(remaining / 1000)}
              <span className="text-lg text-muted">s</span>
            </div>
          </div>
          <TugOfWar round={round} />
          {round.status === "open" && (
            <div className="flex items-center gap-2 text-sm" role="group" aria-label="Stake">
              <span className="text-muted">Stake</span>
              {stakes.map((s) => (
                <button
                  key={s}
                  onClick={() => setStake(s)}
                  aria-pressed={amount === s}
                  className={`rounded-full px-3 py-1 font-semibold ${amount === s ? "bg-text text-ink" : "bg-panel2 text-muted"}`}
                >
                  {s} CKB
                </button>
              ))}
            </div>
          )}
          {(["A", "B"] as const).map((side) => (
            <BackCard
              key={side}
              side={side}
              song={side === "A" ? round.songA : round.songB}
              amount={amount}
              active={active}
              busy={voting}
              closed={round.status !== "open" || remaining === 0}
              onBack={() => vote(side)}
            />
          ))}
          {active && (
            <div className="rounded-2xl border border-side-b/40 bg-side-b/10 p-4 text-sm" aria-live="polite">
              <div className="text-xs font-bold uppercase tracking-[0.2em] text-side-b">{active.status === "pending" ? "Locking…" : "Locked"}</div>
              <div className="font-display text-2xl">
                {formatCkb(active.amountShannons)} on Song {active.side}: {(active.side === "A" ? round.songA : round.songB).title}
              </div>
              <div className="mt-1 text-sm text-muted">Nobody has your money yet. Win: it pays the DJ. Lose: it comes straight back.</div>
              <PaymentProof>
                <div>
                  <div className="text-muted">payment_hash</div>
                  <div className="break-all">{active.paymentHash ?? "…"}</div>
                </div>
                <div className="text-muted">
                  Fiber hold invoice · status {active.invoiceStatus ?? "…"} ({shortHash(active.paymentHash, 6)})
                </div>
              </PaymentProof>
            </div>
          )}
          {round.status === "resolving" && <Waiting text="t = 0 · settling on Fiber…" />}
        </>
      )}

      {round && (round.status === "resolved" || round.status === "tied") && (
        <Outcome round={round} final={final} />
      )}

      <Inspector entries={rpc} votes={myVotes.concat(state.history.flatMap((r) => r.votes.filter((v) => v.guestId === me.guestId)))} />
    </main>
  );
}

function Header({ roomId, mode, label }: { roomId: string; mode: "live" | "sandbox"; label: string }) {
  return (
    <header className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-2">
        <Wordmark size="sm" />
        <span className="font-mono text-sm text-muted">· {roomId}</span>
      </span>
      <ModeBadge mode={mode} label={label} compact />
    </header>
  );
}

function Waiting({ text }: { text: string }) {
  return <div className="rounded-2xl border border-line bg-panel p-6 text-center text-muted">{text}</div>;
}

function BackCard({
  side,
  song,
  amount,
  active,
  busy,
  closed,
  onBack,
}: {
  side: Side;
  song: Song;
  amount: number;
  active?: PublicVote;
  busy: Side | null;
  closed: boolean;
  onBack: () => void;
}) {
  const mine = active?.side === side;
  const sameStake = mine && shannonsToCkb(active!.amountShannons) === amount;
  const label = mine
    ? sameStake
      ? `Locked ✓ · ${formatCkb(active!.amountShannons)}`
      : `Change to ${amount} CKB`
    : active
      ? `Switch here · ${amount} CKB`
      : `Back · ${amount} CKB`;
  // Two buttons that both read "Back · 10 CKB" would sound identical to a screen reader.
  const which = `Song ${side}: ${song.title}`;
  const ariaLabel = closed
    ? `Voting closed for ${which}`
    : mine
      ? sameStake
        ? `${which} — backed, ${formatCkb(active!.amountShannons)} locked`
        : `Change your stake on ${which} to ${amount} CKB`
      : active
        ? `Switch your vote to ${which} with ${amount} CKB`
        : `Back ${which} with ${amount} CKB`;
  return (
    <div className={`overflow-hidden rounded-2xl border bg-panel ${side === "A" ? "border-side-a/50" : "border-side-b/50"} ${mine ? (side === "A" ? "glow-a" : "glow-b") : ""}`}>
      <div className="flex gap-3 p-3">
        <SongArt song={song} side={side} live={!closed} className="h-16 w-28 shrink-0 rounded-lg" />
        <div className="min-w-0">
          <div className={`font-display text-sm font-bold ${sideText(side)}`}>Song {side}</div>
          <div className="truncate font-display text-lg leading-tight">{song.title}</div>
          <div className="truncate text-xs text-muted">{song.artist}</div>
        </div>
      </div>
      <button
        disabled={closed || !!busy || sameStake}
        onClick={onBack}
        aria-label={busy === side ? `Locking your vote on ${which}` : ariaLabel}
        className={`w-full py-4 font-display text-lg font-bold transition active:scale-[0.99] disabled:opacity-70 ${
          side === "A" ? "bg-side-a text-ink" : "bg-side-b text-ink"
        }`}
      >
        {busy === side ? "Locking…" : closed ? "Voting closed" : label}
      </button>
    </div>
  );
}

function Outcome({ round, final }: { round: PublicRound; final?: PublicVote }) {
  const o = round.outcome;
  if (!o) return null;
  if (o.kind === "tie" && o.next === "closed") {
    return (
      <div className="flex flex-col gap-3">
        <div className="pop rounded-2xl border border-gold/50 bg-gold/10 p-5 text-center">
          <div className="font-display text-3xl text-gold">It&apos;s a tie</div>
          <p className="mt-1 text-sm text-muted">Everyone got their CKB back. The host closed the room.</p>
        </div>
        {final && <ResultCard vote={final} songTitle="" />}
      </div>
    );
  }
  if (o.kind === "tie" && o.next === "host_pick") {
    return (
      <div className="flex flex-col gap-3">
        <div className="pop rounded-2xl border border-gold/50 bg-gold/10 p-5 text-center">
          <div className="font-display text-3xl text-gold">{round.tieDepth ? "Tied again!" : "It's a tie!"}</div>
          <p className="mt-1 text-sm text-muted">Nobody pays for a tie. The host is picking the song.</p>
        </div>
        {final && <ResultCard vote={final} songTitle="" />}
      </div>
    );
  }
  if (o.kind !== "winner") return null;
  const song = o.side === "A" ? round.songA : round.songB;
  return (
    <div className="flex flex-col gap-3">
      <div className={`pop rounded-2xl border bg-panel p-4 text-center ${o.side === "A" ? "border-side-a/50" : "border-side-b/50"}`}>
        <div className="text-xs uppercase tracking-widest text-muted">{o.tieBrokenByHost ? "Tie broken by the DJ" : `Round ${String(round.number).padStart(2, "0")} result`}</div>
        <div className="font-display text-2xl">
          <span className={sideText(o.side)}>Song {o.side}</span> wins: {song.title}
        </div>
        {round.batch && round.batch.settled + round.batch.cancelled > 0 && (
          <div className="mt-1 text-xs text-muted">
            {round.batch.settled} paid · {round.batch.cancelled} returned in {Math.round(round.batch.totalMs)} ms
          </div>
        )}
      </div>
      {final ? (
        <ResultCard vote={final} songTitle={(final.side === "A" ? round.songA : round.songB).title} />
      ) : (
        <Waiting text="You didn't back a song this round. Get ready for the next duel!" />
      )}
      <Waiting text="Waiting for the DJ to start the next duel…" />
    </div>
  );
}
