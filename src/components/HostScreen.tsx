"use client";
// Host / DJ big screen. The battle stage is front and center: round header, big countdown, Song A and
// Song B cards with original artwork, live share + stake + backers, the tug-of-war bar and a
// JOIN THE DUEL footer with the room code and QR. Setup lives in a collapsible DJ controls drawer.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, appOrigin, hostSecretFor } from "@/lib/clientApi";
import { formatCkb, shannonsToCkb, shortHash } from "@/lib/hash";
import type { PublicRoomState, PublicRound, PublicVote, Side } from "@/lib/publicTypes";
import { customYouTubeSong, findSong, SUGGESTED_DUELS, SUGGESTED_SONGS, type Song } from "@/lib/songs";
import { Wordmark } from "./Brand";
import { Inspector } from "./Inspector";
import { ModeBadge } from "./ModeBadge";
import { Player, SoundCheck } from "./Player";
import { QR } from "./QR";
import { SongArt } from "./SongArt";
import { shares, TugOfWar, WIN_RULE_LABEL } from "./TugOfWar";
import { useClientValue } from "./useClientValue";
import { useCountdown, useRoom } from "./useRoom";

const sideText = (s: Side) => (s === "A" ? "text-side-a" : "text-side-b");
const two = (n: number) => String(n).padStart(2, "0");
const MIN_ROUND = 10;
const MAX_ROUND = 120;

export function HostScreen({ roomId }: { roomId: string }) {
  const { state, rpc, error, offset, streaming, apply } = useRoom(roomId);
  const secret = useClientValue(() => hostSecretFor(roomId), null);
  const judge = useClientValue(() => new URLSearchParams(window.location.search).get("judge") === "1", false);
  const joinUrl = useClientValue(() => `${appOrigin()}/r/${roomId.toUpperCase()}`, "");
  const [sound, setSound] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  // The next duel being set up (shown on the stage before round 1, and as "Up next" after each result).
  const [pickA, setPickA] = useState<Song>(() => findSong(SUGGESTED_DUELS[0].a)!);
  const [pickB, setPickB] = useState<Song>(() => findSong(SUGGESTED_DUELS[0].b)!);
  const [duration, setDuration] = useState(30);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);

  const round = state?.round ?? null;
  const remaining = useCountdown(round?.status === "open" ? round.endsAt : undefined, offset);

  // Safety net: if the server timer didn't fire (e.g. serverless), ask once the clock is up. Idempotent.
  const timeUp = round?.status === "open" && remaining === 0;
  useEffect(() => {
    if (!timeUp || !round) return;
    const t = setTimeout(() => api.resolve(roomId, { round: round.number, trigger: "client" }).catch(() => {}), 700);
    return () => clearTimeout(t);
  }, [timeUp, round, roomId]);

  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    setActionErr(null);
    try {
      return await fn();
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const allVotes = useMemo(
    () => (state ? [...state.history].reverse().flatMap((r) => r.votes).concat(round?.votes ?? []) : []),
    [state, round],
  );

  if (error) return <RoomGone message={error} />;
  if (!state) return <Loading />;

  const isHost = !!secret;
  const lastResolved =
    round && (round.status === "resolved" || (round.status === "tied" && round.outcome?.kind === "tie" && round.outcome.next !== "rematch"))
      ? round
      : null;
  const live = round && (round.status === "open" || round.status === "resolving") ? round : null;
  const canStart = isHost && !state.closed && (!round || round.status === "resolved");
  const nextNumber = (round?.number ?? 0) + 1;

  const openDrawer = () => {
    setDrawerOpen(true);
    setTimeout(() => drawerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };
  const start = () =>
    run("start", async () => {
      setSound(true); // this click is the user gesture that lets the winner play with sound later
      apply((await api.startRound(roomId, secret!, pickA, pickB, duration)).state);
    });

  const guestTabs = (
    <div className={`rounded-2xl border p-4 ${judge ? "border-gold/60 bg-gold/5" : "border-line bg-panel"}`}>
      <div className="text-xs font-bold uppercase tracking-widest text-gold">{judge ? "Judge demo" : "Test with guest tabs"}</div>
      <p className="mt-1 text-sm text-muted">Each tab joins as its own guest with a 500 CKB venue voucher.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {[1, 2].map((n) => (
          <button
            key={n}
            onClick={() => window.open(`/r/${state.id}?demo=${n}`, `auxduel-guest-${state.id}-${n}`)}
            className="rounded-full bg-panel2 px-3 py-2 text-sm font-semibold hover:bg-line"
          >
            Open Guest Tab {n}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <main className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-5 p-4 pb-24 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Wordmark />
        <div className="flex flex-wrap items-center gap-3">
          <span className={`text-xs ${streaming ? "text-mint" : "text-muted"}`}>{streaming ? "● live updates" : "○ reconnecting…"}</span>
          <ModeBadge mode={state.mode} label={state.modeLabel} />
        </div>
      </header>
      {judge && guestTabs}
      {state.closed && (
        <div className="rounded-xl border border-mint/50 bg-mint/10 px-4 py-3 text-sm">
          <b className="text-mint">This room is closed.</b> Every vote still held was returned to its guest.
        </div>
      )}
      {actionErr && <div className="rounded-xl border border-danger/50 bg-danger/10 px-4 py-3 text-sm text-danger">{actionErr}</div>}
      {round?.error && <div className="rounded-xl border border-danger/50 bg-danger/10 px-4 py-3 text-sm text-danger">Fiber error: {round.error}</div>}

      {/* ------------------------------------------------ battle stage */}
      <section className="rounded-[28px] border border-line bg-panel/50 p-4 sm:p-6" aria-label="Battle stage">
        {live && (
          <BattleStage
            round={live}
            remaining={remaining}
            previousTie={live.rematchOf ? state.history.find((r) => r.number === live.rematchOf) ?? null : null}
            isHost={isHost}
            busy={busy}
            onDemoCrowd={() => run("crowd", () => api.demoCrowd(roomId, secret!, 5))}
            onEndNow={() => run("end", async () => apply(await api.resolve(roomId, { round: live.number, trigger: "host" }, secret)))}
          />
        )}
        {lastResolved && (
          <ResultPanel
            round={lastResolved}
            state={state}
            sound={sound}
            onSound={() => setSound(true)}
            isHost={isHost}
            onPick={(side) => run("pick", async () => apply(await api.resolve(roomId, { round: lastResolved.number, pick: side }, secret)))}
          />
        )}
        {!round && isHost && !state.closed && (
          <ReadyStage
            a={pickA}
            b={pickB}
            duration={duration}
            busy={!!busy}
            onStart={start}
            onChangeSongs={openDrawer}
            onSound={() => setSound(true)}
          />
        )}
        {!round && (!isHost || state.closed) && (
          <div className="py-16 text-center">
            <div className="text-sm font-bold tracking-[0.3em] text-muted">ROUND 01 · CHOOSE THE NEXT TRACK</div>
            <div className="mt-3 font-display text-3xl">{state.closed ? "The room is closed." : "Waiting for the DJ to start the first duel…"}</div>
          </div>
        )}
        {round && canStart && lastResolved?.outcome?.kind === "winner" && (
          <NextUp a={pickA} b={pickB} duration={duration} number={nextNumber} busy={!!busy} onStart={start} onChangeSongs={openDrawer} />
        )}
        <JoinFooter state={state} joinUrl={joinUrl} />
      </section>

      {round && <VoteFeed votes={round.votes} />}

      {/* ------------------------------------------------ DJ controls drawer */}
      {isHost ? (
        <div ref={drawerRef} className="scroll-mt-4 rounded-2xl border border-line bg-panel">
          <button
            onClick={() => setDrawerOpen((o) => !o)}
            aria-expanded={drawerOpen}
            aria-controls="dj-controls"
            className="flex w-full items-center justify-between px-5 py-4 text-left"
          >
            <span>
              <span className="font-display text-lg">🎛 DJ controls</span>
              <span className="ml-3 text-sm text-muted">songs · round length · settings · guest tabs · history</span>
            </span>
            <span className={`text-muted transition ${drawerOpen ? "rotate-180" : ""}`} aria-hidden>
              ▾
            </span>
          </button>
          {drawerOpen && (
            <div id="dj-controls" className="grid gap-5 border-t border-line p-5 lg:grid-cols-[1fr_340px]">
              <div className="flex min-w-0 flex-col gap-4">
                <DuelSetup
                  a={pickA}
                  b={pickB}
                  setA={setPickA}
                  setB={setPickB}
                  duration={duration}
                  setDuration={setDuration}
                  canStart={canStart}
                  busy={!!busy}
                  number={nextNumber}
                  onStart={start}
                />
                <SoundCheck onUnlocked={() => setSound(true)} />
              </div>
              <div className="flex flex-col gap-4">
                {!judge && guestTabs}
                <Settings state={state} secret={secret!} onState={apply} roundLive={!!live} />
                {state.history.length > 0 && <History rounds={state.history} />}
                {!state.closed && (
                  <button
                    disabled={!!busy}
                    onClick={() => {
                      if (window.confirm("Close this room? Every vote still held is returned to its guest.")) {
                        void run("close", async () => {
                          await api.closeRoom(roomId, secret!);
                          apply(await api.state(roomId));
                        });
                      }
                    }}
                    className="rounded-full border border-danger/50 px-4 py-2 text-sm text-danger hover:bg-danger/10 disabled:opacity-50"
                  >
                    Close room and return every held vote
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-line bg-panel p-4 text-sm text-muted">
          View only: this browser didn&apos;t create room {state.id}, so DJ controls are hidden.
        </div>
      )}
      <Inspector entries={rpc} votes={allVotes} />
    </main>
  );
}

// ------------------------------------------------------------------ stage pieces

function RoundHeader({ number, rematch, sub }: { number: number; rematch?: boolean; sub?: string }) {
  return (
    <div className="text-center">
      <h1 className="text-sm font-bold tracking-[0.3em] text-muted sm:text-base">
        ROUND {two(number)} · {rematch ? "REMATCH · " : ""}CHOOSE THE NEXT TRACK
      </h1>
      {sub && <div className="mt-1 text-sm text-muted">{sub}</div>}
    </div>
  );
}

function DuelCard({
  side,
  song,
  live,
  pct,
  amountShannons,
  voters,
  leading,
  winBy,
}: {
  side: Side;
  song: Song;
  live: boolean;
  pct?: number;
  amountShannons?: string;
  voters?: number;
  leading?: boolean;
  winBy?: "amount" | "voters";
}) {
  const a = side === "A";
  return (
    <div className={`overflow-hidden rounded-3xl border bg-panel ${a ? "border-side-a/50 glow-a" : "border-side-b/50 glow-b"}`}>
      <div className="relative aspect-[16/10]">
        <SongArt song={song} side={side} live={live} className="absolute inset-0 h-full w-full" />
        <span className={`absolute left-3 top-3 rounded-full bg-ink/85 px-3 py-1 font-display text-sm font-extrabold tracking-widest ${sideText(side)}`}>
          SONG {side}
        </span>
        {leading && <span className="pop absolute right-3 top-3 rounded-full bg-gold px-3 py-1 text-xs font-extrabold tracking-widest text-ink">LEADING</span>}
      </div>
      <div className="p-4">
        <div className="truncate font-display text-2xl leading-tight sm:text-3xl">{song.title}</div>
        <div className="truncate text-sm text-muted">
          {song.artist} · {song.genre}
        </div>
        {pct !== undefined && (
          <div className="mt-3 flex items-end justify-between gap-3">
            <div className={`font-display text-6xl font-extrabold tabular-nums leading-none ${sideText(side)}`}>
              {pct.toFixed(0)}
              <span className="text-3xl">%</span>
            </div>
            <div className="text-right">
              <div className={`tabular-nums ${winBy === "amount" ? "text-xl font-bold" : "text-sm text-muted"}`}>{formatCkb(amountShannons ?? "0")}</div>
              <div className={`tabular-nums ${winBy === "voters" ? "text-xl font-bold" : "text-sm text-muted"}`}>
                {voters} backer{voters === 1 ? "" : "s"}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function BattleStage({
  round,
  remaining,
  previousTie,
  isHost,
  busy,
  onDemoCrowd,
  onEndNow,
}: {
  round: PublicRound;
  remaining: number;
  previousTie: PublicRound | null;
  isHost: boolean;
  busy: string | null;
  onDemoCrowd: () => void;
  onEndNow: () => void;
}) {
  const secs = Math.ceil(remaining / 1000);
  const resolving = round.status === "resolving";
  const { pctA, pctB, empty } = shares(round);
  return (
    <div className="flex flex-col gap-5">
      {previousTie && (
        <div className="pop rounded-2xl border border-gold/50 bg-gold/10 px-5 py-3 text-center">
          <span className="font-display text-xl text-gold">Tie in round {two(previousTie.number)}: everyone got their CKB back. Rematch!</span>
          <span className="ml-2 text-sm text-muted">Same two songs, {round.durationSec} s. Tie again and the host picks.</span>
        </div>
      )}
      <RoundHeader number={round.number} rematch={!!round.rematchOf} />
      <div className="grid items-center gap-5 lg:grid-cols-[1fr_auto_1fr]">
        <DuelCard side="A" song={round.songA} live={!resolving} pct={pctA} amountShannons={round.totals.A.amountShannons} voters={round.totals.A.voters} leading={!empty && pctA > 50} winBy={round.winBy} />
        <div className="order-first flex flex-col items-center gap-1 lg:order-none">
          <div
            className={`font-display text-8xl font-extrabold tabular-nums leading-none sm:text-9xl ${secs <= 5 && !resolving ? "text-danger" : "text-text"}`}
            role="timer"
            aria-live="off"
            aria-label={`${resolving ? 0 : secs} seconds left`}
          >
            {resolving ? "0" : secs}
          </div>
          <div className="text-xs font-bold uppercase tracking-[0.3em] text-muted">seconds left</div>
          <div className="mt-2 rounded-full border border-gold/50 px-4 py-1 font-display text-2xl font-extrabold text-gold">VS</div>
        </div>
        <DuelCard side="B" song={round.songB} live={!resolving} pct={pctB} amountShannons={round.totals.B.amountShannons} voters={round.totals.B.voters} leading={!empty && pctB > 50} winBy={round.winBy} />
      </div>
      <TugOfWar round={round} big />
      {resolving && (
        <div className="pop rounded-2xl border border-gold/50 bg-gold/10 p-4 text-center font-display text-xl text-gold">
          Time! Paying the winning side and returning the rest on Fiber…
        </div>
      )}
      {isHost && !resolving && (
        <div className="flex flex-wrap justify-center gap-3">
          <button onClick={onDemoCrowd} disabled={!!busy} className="rounded-full border border-line bg-panel px-4 py-2 text-sm hover:bg-panel2">
            + Add demo crowd (5 simulated guests)
          </button>
          <button onClick={onEndNow} disabled={!!busy} className="rounded-full border border-line bg-panel px-4 py-2 text-sm hover:bg-panel2">
            End round now
          </button>
        </div>
      )}
    </div>
  );
}

function ReadyStage({
  a,
  b,
  duration,
  busy,
  onStart,
  onChangeSongs,
  onSound,
}: {
  a: Song;
  b: Song;
  duration: number;
  busy: boolean;
  onStart: () => void;
  onChangeSongs: () => void;
  onSound: () => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      <RoundHeader number={1} sub="Ready when you are: guests can join now." />
      <div className="grid items-center gap-5 lg:grid-cols-[1fr_auto_1fr]">
        <DuelCard side="A" song={a} live={false} />
        <div className="order-first flex flex-col items-center gap-1 lg:order-none">
          <div className="font-display text-8xl font-extrabold tabular-nums leading-none text-text/90 sm:text-9xl">{duration}</div>
          <div className="text-xs font-bold uppercase tracking-[0.3em] text-muted">second round</div>
          <div className="mt-2 rounded-full border border-gold/50 px-4 py-1 font-display text-2xl font-extrabold text-gold">VS</div>
        </div>
        <DuelCard side="B" song={b} live={false} />
      </div>
      <SoundCheck onUnlocked={onSound} />
      <div className="flex flex-wrap items-center justify-center gap-3">
        <button onClick={onChangeSongs} className="rounded-full border border-line bg-panel px-5 py-3 text-sm font-semibold hover:bg-panel2">
          Change songs or length
        </button>
        <button
          disabled={busy || a.id === b.id}
          onClick={onStart}
          className="pulse-ring rounded-full bg-gold px-10 py-4 font-display text-xl font-extrabold text-ink hover:brightness-110 disabled:opacity-50"
        >
          Start round 01
        </button>
      </div>
    </div>
  );
}

function NextUp({
  a,
  b,
  duration,
  number,
  busy,
  onStart,
  onChangeSongs,
}: {
  a: Song;
  b: Song;
  duration: number;
  number: number;
  busy: boolean;
  onStart: () => void;
  onChangeSongs: () => void;
}) {
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-ink/50 px-4 py-3">
      <span className="text-xs font-bold uppercase tracking-[0.2em] text-muted">Up next</span>
      <span className="min-w-0 flex-1 truncate">
        <b className="text-side-a">{a.title}</b> <span className="text-muted">vs</span> <b className="text-side-b">{b.title}</b>{" "}
        <span className="text-muted">· {duration} s</span>
      </span>
      <button onClick={onChangeSongs} className="rounded-full border border-line px-4 py-2 text-sm hover:bg-panel2">
        Change
      </button>
      <button
        disabled={busy || a.id === b.id}
        onClick={onStart}
        className="rounded-full bg-gold px-6 py-2 font-display font-extrabold text-ink hover:brightness-110 disabled:opacity-50"
      >
        Start round {two(number)}
      </button>
    </div>
  );
}

function JoinFooter({ state, joinUrl }: { state: PublicRoomState; joinUrl: string }) {
  const realGuests = state.guests.filter((g) => !g.simulated).length;
  const demoGuests = state.guests.length - realGuests;
  return (
    <div className="mt-6 grid items-center gap-5 rounded-2xl border border-gold/30 bg-ink/70 p-4 sm:grid-cols-[auto_1fr] lg:grid-cols-[auto_1fr_auto]">
      <div className="justify-self-center">{joinUrl && <QR value={joinUrl} size={156} />}</div>
      <div className="min-w-0 text-center sm:text-left">
        <div className="text-sm font-extrabold tracking-[0.35em] text-gold">JOIN THE DUEL</div>
        <div className="font-mono text-5xl font-bold tracking-[0.2em] sm:text-6xl">{state.id}</div>
        <button
          className="mt-1 max-w-full truncate text-sm text-muted underline-offset-4 hover:text-text hover:underline"
          onClick={() => navigator.clipboard?.writeText(joinUrl)}
          title="Copy room link"
        >
          Scan, or open {joinUrl.replace(/^https?:\/\//, "")} ⧉
        </button>
        <div className="mt-1 font-display text-xl text-gold">Only the winning side pays.</div>
        {joinUrl.includes("localhost") && (
          <p className="mt-1 text-xs text-gold">
            Phones can&apos;t open localhost. Use your computer&apos;s network address or set NEXT_PUBLIC_APP_URL.
          </p>
        )}
      </div>
      <div className="flex justify-center gap-6 text-center sm:col-span-2 lg:col-span-1 lg:flex-col lg:gap-3 lg:text-right">
        <div>
          <div className="font-display text-4xl font-extrabold tabular-nums">{realGuests}</div>
          <div className="text-xs uppercase tracking-widest text-muted">
            guest{realGuests === 1 ? "" : "s"} in{demoGuests > 0 ? ` + ${demoGuests} demo` : ""}
          </div>
        </div>
        <div>
          <div className="font-display text-2xl font-bold tabular-nums text-gold">{formatCkb(state.hostEarningsShannons)}</div>
          <div className="text-xs uppercase tracking-widest text-muted">DJ earned</div>
        </div>
      </div>
    </div>
  );
}

function statusPill(v: PublicVote) {
  const [text, cls] =
    v.status === "pending"
      ? ["Locking…", "bg-side-b/15 text-side-b"]
      : v.status === "held"
        ? ["Locked", "bg-side-b/15 text-side-b"]
        : v.status === "settled"
          ? ["Paid", "bg-gold/15 text-gold"]
          : v.status === "cancelled"
            ? ["Returned", "bg-mint/15 text-mint"]
            : ["Failed", "bg-danger/15 text-danger"];
  return (
    <span className="flex items-center gap-2">
      {v.invoiceStatus && <span className="font-mono text-[11px] text-muted">{v.invoiceStatus}</span>}
      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${cls}`}>{text}</span>
    </span>
  );
}

function VoteFeed({ votes }: { votes: PublicVote[] }) {
  const shown = [...votes].reverse().filter((v) => v.cancelReason !== "changed").slice(0, 14);
  return (
    <div className="rounded-2xl border border-line bg-panel">
      <div className="border-b border-line px-4 py-2 text-xs uppercase tracking-widest text-muted">Live votes · each one a Fiber hold invoice</div>
      {shown.length === 0 ? (
        <div className="px-4 py-6 text-center text-sm text-muted">No votes yet. Guests tap “Back”.</div>
      ) : (
        <ul className="divide-y divide-line/60">
          {shown.map((v) => (
            <li key={v.id} className="pop flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
              <span className={`font-display font-extrabold ${sideText(v.side)}`}>{v.side}</span>
              <span className="font-semibold">{v.nickname}</span>
              {v.simulated && <span className="rounded bg-panel2 px-1.5 text-[10px] text-muted">demo crowd · simulated</span>}
              <span className="tabular-nums">{formatCkb(v.amountShannons)}</span>
              <span className="font-mono text-xs text-muted">{shortHash(v.paymentHash)}</span>
              <span className="ml-auto">{statusPill(v)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ result

function ResultPanel({
  round,
  state,
  sound,
  onSound,
  isHost,
  onPick,
}: {
  round: PublicRound;
  state: PublicRoomState;
  sound: boolean;
  onSound: () => void;
  isHost: boolean;
  onPick: (side: Side) => void;
}) {
  const b = round.batch;
  const batchLine =
    b && b.settled + b.cancelled + b.failed > 0
      ? `${b.settled} paid · ${b.cancelled} returned${b.failed ? ` · ${b.failed} failed` : ""} in ${Math.round(b.totalMs)} ms`
      : null;

  if (round.outcome?.kind === "tie") {
    const closed = round.outcome.next === "closed";
    return (
      <div className="pop py-4 text-center">
        <RoundHeader number={round.number} />
        <div className="mt-3 font-display text-5xl font-extrabold text-gold">{round.tieDepth ? "Tied again!" : "It's a tie!"}</div>
        <p className="mt-2 text-muted">
          Every vote was returned: nobody pays for a tie.{batchLine && ` (${batchLine})`}
        </p>
        <div className="mx-auto mt-4 max-w-3xl">
          <TugOfWar round={round} />
        </div>
        {closed ? (
          <p className="mt-4 text-muted">The room closed, so there is no rematch.</p>
        ) : isHost ? (
          <>
            <div className="mt-6 font-display text-xl">DJ, pick the song that plays:</div>
            <div className="mx-auto mt-3 grid max-w-3xl gap-3 sm:grid-cols-2">
              {(["A", "B"] as const).map((side) => {
                const song = side === "A" ? round.songA : round.songB;
                return (
                  <button
                    key={side}
                    onClick={() => onPick(side)}
                    aria-label={`Play Song ${side}: ${song.title}`}
                    className={`flex items-center gap-3 rounded-2xl border bg-panel2 p-3 text-left hover:bg-line ${side === "A" ? "border-side-a/50" : "border-side-b/50"}`}
                  >
                    <SongArt song={song} side={side} className="h-14 w-24 shrink-0 rounded-lg" />
                    <span className="min-w-0">
                      <span className={`font-display text-sm font-extrabold ${sideText(side)}`}>SONG {side}</span>
                      <span className="block truncate font-display text-xl">{song.title}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <p className="mt-4 text-muted">Waiting for the DJ to pick…</p>
        )}
      </div>
    );
  }
  if (round.outcome?.kind !== "winner") return null;
  const side = round.outcome.side;
  const song = side === "A" ? round.songA : round.songB;
  const nowPlaying = state.nowPlaying?.roundNumber === round.number;
  return (
    <div className="flip-in flex flex-col gap-5">
      <div className="text-center text-sm font-bold tracking-[0.3em] text-muted">
        ROUND {two(round.number)} · {round.outcome.tieBrokenByHost ? "TIE BROKEN BY THE DJ" : "THE CROWD PICKED"}
      </div>
      <div className="grid items-center gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="glow-gold relative overflow-hidden rounded-3xl border border-gold/60">
          <SongArt song={song} side={side} live={nowPlaying} className="aspect-[16/10] w-full" />
          <span className="absolute left-3 top-3 rounded-full bg-gold px-3 py-1 text-xs font-extrabold tracking-[0.2em] text-ink">WINNER</span>
        </div>
        <div className="min-w-0">
          <div className={`font-display text-lg font-extrabold tracking-widest ${sideText(side)}`}>SONG {side} WINS</div>
          <div className="font-display text-4xl leading-tight sm:text-5xl">{song.title}</div>
          <div className="text-muted">{song.artist}</div>
          {batchLine && (
            <div className="mt-4 rounded-2xl bg-panel2 px-4 py-3">
              <div className="font-display text-2xl text-gold">{batchLine}</div>
              <div className="text-xs text-muted">
                settle_invoice ×{b!.settled} + cancel_invoice ×{b!.cancelled} · DJ earned {formatCkb(b!.settledShannons)} · returned{" "}
                {formatCkb(b!.refundedShannons)} · rule: {WIN_RULE_LABEL[round.winBy]}
              </div>
            </div>
          )}
          {!round.outcome.tieBrokenByHost && (
            <div className="mt-4">
              <TugOfWar round={round} />
            </div>
          )}
        </div>
      </div>
      {nowPlaying && (
        <div>
          {!sound && (
            <div className="mb-2 flex justify-end">
              <button onClick={onSound} className="rounded-full bg-gold px-3 py-1 text-sm font-semibold text-ink">
                🔊 Enable sound
              </button>
            </div>
          )}
          <Player key={`${round.number}-${song.id}`} song={song} variant="main" sound={sound} />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ DJ controls

function DuelSetup({
  a,
  b,
  setA,
  setB,
  duration,
  setDuration,
  canStart,
  busy,
  number,
  onStart,
}: {
  a: Song;
  b: Song;
  setA: (s: Song) => void;
  setB: (s: Song) => void;
  duration: number;
  setDuration: (n: number) => void;
  canStart: boolean;
  busy: boolean;
  number: number;
  onStart: () => void;
}) {
  return (
    <div className="rounded-2xl border border-line bg-panel2/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="font-display text-xl">Round {two(number)} songs</div>
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_DUELS.map((d) => (
            <button
              key={d.label}
              onClick={() => {
                setA(findSong(d.a)!);
                setB(findSong(d.b)!);
              }}
              className="rounded-full border border-line px-3 py-1 text-xs text-muted hover:border-text hover:text-text"
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <SlotPicker side="A" song={a} onChange={setA} />
        <SlotPicker side="B" song={b} onChange={setB} />
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <label className="flex flex-1 items-center gap-3 text-sm">
          <span className="whitespace-nowrap text-muted">
            Round length ({MIN_ROUND}–{MAX_ROUND} s)
          </span>
          <input
            type="range"
            min={MIN_ROUND}
            max={MAX_ROUND}
            step={5}
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
            className="min-w-24 flex-1 accent-[#FFD166]"
          />
          <span className="w-14 text-right font-display text-xl tabular-nums">{duration} s</span>
        </label>
        {canStart && (
          <button
            disabled={busy || a.id === b.id}
            onClick={onStart}
            className="rounded-full bg-gold px-8 py-3 font-display text-lg font-extrabold text-ink hover:brightness-110 disabled:opacity-50"
          >
            Start round {two(number)}
          </button>
        )}
      </div>
      {a.id === b.id && <p className="mt-2 text-sm text-danger">Pick two different songs.</p>}
      {!canStart && <p className="mt-2 text-xs text-muted">Changes here are used for the next round.</p>}
    </div>
  );
}

function SlotPicker({ side, song, onChange }: { side: Side; song: Song; onChange: (s: Song) => void }) {
  const [link, setLink] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  async function applyLink() {
    setLooking(true);
    setMsg(null);
    try {
      const r = await api.lookupSong(link);
      if (r.embeddable === false) {
        setMsg(r.error ?? "This video can't be embedded");
        return;
      }
      onChange(customYouTubeSong(r.youtubeId, r.title ?? `YouTube ${r.youtubeId}`, r.artist ?? "", side));
      setMsg(r.warning ?? null);
      setLink("");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setLooking(false);
    }
  }
  return (
    <div className={`rounded-2xl border bg-panel2 p-4 ${side === "A" ? "border-side-a/40" : "border-side-b/40"}`}>
      <div className="flex items-baseline gap-2">
        <span className={`font-display text-3xl font-extrabold ${sideText(side)}`}>{side}</span>
        <div className="min-w-0">
          <div className="truncate font-display text-lg">{song.title}</div>
          <div className="truncate text-xs text-muted">
            {song.artist} · {song.youtubeId ? "YouTube" : "built-in original"}
          </div>
        </div>
      </div>
      <select
        aria-label={`Song ${side}`}
        value={SUGGESTED_SONGS.some((s) => s.id === song.id) ? song.id : ""}
        onChange={(e) => {
          const s = findSong(e.target.value);
          if (s) onChange(s);
        }}
        className="mt-3 w-full rounded-lg border border-line bg-ink px-3 py-2 text-sm"
      >
        {!SUGGESTED_SONGS.some((s) => s.id === song.id) && <option value="">{song.title} (pasted link)</option>}
        {SUGGESTED_SONGS.map((s) => (
          <option key={s.id} value={s.id}>
            {s.title} — {s.artist}
          </option>
        ))}
      </select>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (link.trim()) void applyLink();
        }}
      >
        <input
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="…or paste a YouTube link"
          aria-label={`YouTube link for Song ${side}`}
          className="min-w-0 flex-1 rounded-lg border border-line bg-ink px-3 py-2 text-sm"
        />
        <button disabled={looking || !link.trim()} className="rounded-lg bg-panel px-3 text-sm disabled:opacity-50">
          {looking ? "…" : "Use"}
        </button>
      </form>
      {msg && <p className="mt-1 text-xs text-gold">{msg}</p>}
    </div>
  );
}

function Settings({
  state,
  secret,
  onState,
  roundLive,
}: {
  state: PublicRoomState;
  secret: string;
  onState: (s: PublicRoomState) => void;
  roundLive: boolean;
}) {
  const [amount, setAmount] = useState(String(shannonsToCkb(state.settings.voteAmountShannons)));
  const [err, setErr] = useState<string | null>(null);
  const save = async (patch: Record<string, unknown>) => {
    setErr(null);
    try {
      onState(await api.settings(state.id, secret, patch));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="rounded-2xl border border-line bg-panel2/40 p-4">
      <div className="text-xs uppercase tracking-widest text-muted">Room settings</div>
      <div className="mt-3 space-y-3 text-sm">
        <label className="flex items-center justify-between gap-2">
          <span>Vote amount (CKB)</span>
          <input
            type="number"
            min={1}
            max={50}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            onBlur={() => save({ voteAmountCkb: Number(amount) })}
            className="w-20 rounded-lg border border-line bg-ink px-2 py-1 text-right"
          />
        </label>
        <label className="flex items-center justify-between gap-2">
          <span>Tie rule</span>
          <select
            value={state.settings.tieRule}
            onChange={(e) => save({ tieRule: e.target.value })}
            className="rounded-lg border border-line bg-ink px-2 py-1"
          >
            <option value="rematch">Rematch, then host picks</option>
            <option value="host_pick">Host picks on first tie</option>
          </select>
        </label>
        <label className="flex items-center justify-between gap-2">
          <span>Winner</span>
          <select value={state.settings.winBy} onChange={(e) => save({ winBy: e.target.value })} className="rounded-lg border border-line bg-ink px-2 py-1">
            <option value="amount">Most CKB backed</option>
            <option value="voters">Most backers</option>
          </select>
        </label>
        <p className="text-xs text-muted">{state.settings.tieRuleText}</p>
        {roundLive && <p className="text-xs text-gold">The round on stage keeps the rules it started with. Changes apply from the next round.</p>}
        {err && <p className="text-xs text-danger">{err}</p>}
      </div>
    </div>
  );
}

function History({ rounds }: { rounds: PublicRound[] }) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-4">
      <div className="text-xs uppercase tracking-widest text-muted">Earlier rounds</div>
      <ul className="mt-2 space-y-1 text-sm">
        {rounds.map((r) => (
          <li key={r.number} className="flex justify-between gap-2">
            <span>
              R{r.number}{" "}
              {r.outcome?.kind === "winner" ? (
                <span className={sideText(r.outcome.side)}>
                  {r.outcome.side} won{r.outcome.tieBrokenByHost ? " (host)" : ""}
                </span>
              ) : (
                <span className="text-gold">tie</span>
              )}
            </span>
            <span className="text-muted">
              {r.batch ? `${r.batch.settled}✓ ${r.batch.cancelled}↩ · ${Math.round(r.batch.totalMs)} ms` : "—"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Loading() {
  return <div className="flex flex-1 items-center justify-center p-10 text-muted">Connecting to the room…</div>;
}

export function RoomGone({ message }: { message: string }) {
  return (
    <div className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-4 p-10 text-center">
      <div className="font-display text-3xl">Room unavailable</div>
      <p className="text-muted">{message}</p>
      <Link href="/" className="rounded-full bg-text px-5 py-2 font-semibold text-ink">
        Back to AuxDuel
      </Link>
    </div>
  );
}
