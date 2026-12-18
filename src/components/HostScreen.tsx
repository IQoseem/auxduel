"use client";
// Host / DJ big screen: join QR, song picker, countdown, tug-of-war, live vote feed,
// t = 0 batch result, winner playback, tie handling, settings and earnings.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api, appOrigin, hostSecretFor } from "@/lib/clientApi";
import { formatCkb, shannonsToCkb, shortHash } from "@/lib/hash";
import type { PublicRoomState, PublicRound, PublicVote, Side } from "@/lib/publicTypes";
import { customYouTubeSong, findSong, SUGGESTED_DUELS, SUGGESTED_SONGS, type Song } from "@/lib/songs";
import { Inspector } from "./Inspector";
import { ModeBadge } from "./ModeBadge";
import { Player } from "./Player";
import { QR } from "./QR";
import { TugOfWar } from "./TugOfWar";
import { useClientValue } from "./useClientValue";
import { useCountdown, useRoom } from "./useRoom";

const sideText = (s: Side) => (s === "A" ? "text-side-a" : "text-side-b");

export function HostScreen({ roomId }: { roomId: string }) {
  const { state, rpc, error, offset, streaming, apply } = useRoom(roomId);
  const secret = useClientValue(() => hostSecretFor(roomId), null);
  const judge = useClientValue(() => new URLSearchParams(window.location.search).get("judge") === "1", false);
  const joinUrl = useClientValue(() => `${appOrigin()}/r/${roomId.toUpperCase()}`, "");
  const [sound, setSound] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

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
  const realGuests = state.guests.filter((g) => !g.simulated).length;
  const demoGuests = state.guests.length - realGuests;
  const lastResolved = round && (round.status === "resolved" || (round.status === "tied" && round.outcome?.kind === "tie" && round.outcome.next === "host_pick")) ? round : null;
  const showPicker = isHost && (!round || round.status === "resolved");

  const guestTabs = (
        <div className={`rounded-2xl border p-4 ${judge ? "border-gold/60 bg-gold/5" : "border-line bg-panel"}`}>
          <div className="text-xs font-bold uppercase tracking-widest text-gold">{judge ? "Judge demo" : "Test with guest tabs"}</div>
          <p className="mt-1 text-xs text-muted">Each tab joins as its own guest with a 500 CKB venue voucher.</p>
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
    <main className="mx-auto grid w-full max-w-[1500px] flex-1 gap-6 p-4 pb-24 sm:p-6 lg:grid-cols-[340px_1fr]">
      {/* ------------------------------------------------ room panel */}
      <aside className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <Link href="/" className="font-display text-xl font-bold">
            <span className="text-side-a">Aux</span>
            <span className="text-side-b">Duel</span>
          </Link>
          <span className="text-xs text-muted">{streaming ? "● live updates" : "○ reconnecting…"}</span>
        </div>
        <ModeBadge mode={state.mode} label={state.modeLabel} />
        {judge && guestTabs}
        <div className="rounded-2xl border border-line bg-panel p-4 text-center">
          <div className="text-xs uppercase tracking-widest text-muted">Room code</div>
          <div className="font-mono text-5xl font-bold tracking-[0.2em]">{state.id}</div>
          <div className="mt-3 flex justify-center">{joinUrl && <QR value={joinUrl} size={200} />}</div>
          <div className="mt-2 text-sm text-muted">Scan to join · no app, no wallet</div>
          <button
            className="mt-2 w-full truncate rounded-lg bg-panel2 px-3 py-2 font-mono text-xs hover:bg-line"
            onClick={() => navigator.clipboard?.writeText(joinUrl)}
            title="Copy room link"
          >
            {joinUrl} ⧉
          </button>
          {joinUrl.includes("localhost") && (
            <p className="mt-2 text-[11px] text-gold">
              Phones can&apos;t open localhost. Open this page via your computer&apos;s network address or set NEXT_PUBLIC_APP_URL.
            </p>
          )}
          <div className="mt-3 text-sm">
            <b>{realGuests}</b> guest{realGuests === 1 ? "" : "s"} connected
            {demoGuests > 0 && <span className="text-muted"> + {demoGuests} demo crowd (simulated)</span>}
          </div>
        </div>

        {!judge && guestTabs}

        <div className="rounded-2xl border border-line bg-panel p-4">
          <div className="text-xs uppercase tracking-widest text-muted">Host earnings</div>
          <div className="font-display text-3xl text-gold">{formatCkb(state.hostEarningsShannons)}</div>
          <div className="text-xs text-muted">Sum of settled winning holds. Losing and tied votes cost nothing.</div>
        </div>

        {isHost && <Settings state={state} secret={secret!} onState={apply} />}
        {!isHost && (
          <div className="rounded-2xl border border-line bg-panel p-4 text-sm text-muted">
            View only: this browser didn&apos;t create room {state.id}, so host controls are hidden.
          </div>
        )}
        {state.history.length > 0 && <History rounds={state.history} />}
      </aside>

      {/* ------------------------------------------------ stage */}
      <section className="flex min-w-0 flex-col gap-5">
        {actionErr && <div className="rounded-xl border border-danger/50 bg-danger/10 px-4 py-3 text-sm text-danger">{actionErr}</div>}
        {round?.error && <div className="rounded-xl border border-danger/50 bg-danger/10 px-4 py-3 text-sm text-danger">Fiber error: {round.error}</div>}

        {round && (round.status === "open" || round.status === "resolving") && (
          <LiveDuel
            round={round}
            remaining={remaining}
            previousTie={round.rematchOf ? state.history.find((r) => r.number === round.rematchOf) ?? null : null}
            isHost={isHost}
            busy={busy}
            onDemoCrowd={() => run("crowd", () => api.demoCrowd(roomId, secret!, 5))}
            onEndNow={() => run("end", async () => apply(await api.resolve(roomId, { round: round.number, trigger: "host" }, secret)))}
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

        {showPicker && (
          <SongPicker
            disabled={!!busy}
            hasPrevious={!!round}
            onStart={(a, b, d) =>
              run("start", async () => {
                setSound(true); // this click is the user gesture that lets the winner play with sound later
                apply((await api.startRound(roomId, secret!, a, b, d)).state);
              })
            }
          />
        )}
        {!isHost && !round && <div className="rounded-2xl border border-line bg-panel p-8 text-center text-muted">Waiting for the host to start a duel…</div>}
      </section>
      <Inspector entries={rpc} votes={allVotes} />
    </main>
  );
}

// ------------------------------------------------------------------ live duel

function LiveDuel({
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
  return (
    <div className="flex flex-col gap-5">
      {previousTie && (
        <div className="pop rounded-2xl border border-gold/50 bg-gold/10 px-5 py-3 text-center">
          <span className="font-display text-xl text-gold">TIE in round {previousTie.number} — everyone refunded. Rematch!</span>
          <span className="ml-2 text-sm text-muted">Same two songs, {round.durationSec} s. Tie again and the host picks.</span>
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-sm uppercase tracking-widest text-muted">Round {round.number}{round.rematchOf ? " · rematch" : ""}</div>
          <div className="font-display text-3xl">Which song plays next?</div>
        </div>
        <div
          className={`font-display text-7xl font-extrabold tabular-nums sm:text-8xl ${secs <= 5 && !resolving ? "text-danger" : "text-text"}`}
          aria-live="polite"
        >
          {resolving ? "0" : secs}
          <span className="text-2xl text-muted">s</span>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {(["A", "B"] as const).map((side) => {
          const song = side === "A" ? round.songA : round.songB;
          return (
            <div key={side} className={`rounded-2xl border bg-panel p-3 ${side === "A" ? "border-side-a/40 glow-a" : "border-side-b/40 glow-b"}`}>
              <Player key={song.id} song={song} variant="preview" sound={false} />
              <div className="mt-3 flex items-baseline gap-3 px-1">
                <span className={`font-display text-4xl font-extrabold ${sideText(side)}`}>{side}</span>
                <div className="min-w-0">
                  <div className="truncate font-display text-xl">{song.title}</div>
                  <div className="truncate text-sm text-muted">{song.artist} · {song.genre}</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <TugOfWar round={round} big />
      {resolving && (
        <div className="pop rounded-2xl border border-gold/50 bg-gold/10 p-4 text-center font-display text-xl text-gold">
          t = 0 · settling winners and cancelling losers on Fiber…
        </div>
      )}
      {isHost && !resolving && (
        <div className="flex flex-wrap gap-3">
          <button onClick={onDemoCrowd} disabled={!!busy} className="rounded-full border border-line bg-panel px-4 py-2 text-sm hover:bg-panel2">
            + Add demo crowd (5 simulated guests)
          </button>
          <button onClick={onEndNow} disabled={!!busy} className="rounded-full border border-line bg-panel px-4 py-2 text-sm hover:bg-panel2">
            End round now
          </button>
        </div>
      )}
      <VoteFeed votes={round.votes} />
    </div>
  );
}

function statusPill(v: PublicVote) {
  const s = v.status === "pending" ? "locking…" : v.status === "failed" ? "failed" : v.invoiceStatus ?? v.status;
  const cls =
    v.status === "settled" ? "bg-gold/15 text-gold" : v.status === "cancelled" ? "bg-mint/15 text-mint" : v.status === "failed" ? "bg-danger/15 text-danger" : "bg-side-b/15 text-side-b";
  return <span className={`rounded px-2 py-0.5 font-mono text-[11px] ${cls}`}>{s}</span>;
}

function VoteFeed({ votes }: { votes: PublicVote[] }) {
  const shown = [...votes].reverse().slice(0, 14);
  return (
    <div className="rounded-2xl border border-line bg-panel">
      <div className="border-b border-line px-4 py-2 text-xs uppercase tracking-widest text-muted">Live votes · each one a Fiber hold invoice</div>
      {shown.length === 0 ? (
        <div className="px-4 py-6 text-center text-sm text-muted">No votes yet. Guests tap “Back this song”.</div>
      ) : (
        <ul className="divide-y divide-line/60">
          {shown.map((v) => (
            <li key={v.id} className="pop flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
              <span className={`font-bold ${sideText(v.side)}`}>{v.side}</span>
              <span className="font-semibold">{v.nickname}</span>
              {v.simulated && <span className="rounded bg-panel2 px-1.5 text-[10px] text-muted">demo crowd · simulated</span>}
              <span className="text-muted">{formatCkb(v.amountShannons)}</span>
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
  const batchLine = b && b.settled + b.cancelled + b.failed > 0
    ? `${b.settled} settled · ${b.cancelled} returned${b.failed ? ` · ${b.failed} failed` : ""} in ${Math.round(b.totalMs)} ms`
    : null;

  if (round.outcome?.kind === "tie") {
    return (
      <div className="pop rounded-3xl border border-gold/50 bg-panel p-6 text-center">
        <div className="font-display text-4xl text-gold">{round.tieDepth ? "Tied again!" : "It's a tie!"}</div>
        <p className="mt-2 text-muted">
          Every hold was cancelled: nobody pays for a tie.{batchLine && ` (${batchLine})`}
        </p>
        <TugOfWar round={round} />
        {isHost ? (
          <>
            <div className="mt-5 font-display text-xl">Host, pick the song that plays:</div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {(["A", "B"] as const).map((side) => {
                const song = side === "A" ? round.songA : round.songB;
                return (
                  <button
                    key={side}
                    onClick={() => onPick(side)}
                    className={`rounded-2xl border bg-panel2 p-4 text-left hover:bg-line ${side === "A" ? "border-side-a/50" : "border-side-b/50"}`}
                  >
                    <span className={`font-display text-2xl ${sideText(side)}`}>{side}</span>{" "}
                    <span className="font-display text-xl">{song.title}</span>
                    <div className="text-sm text-muted">{song.artist}</div>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <p className="mt-4 text-muted">Waiting for the host to pick…</p>
        )}
      </div>
    );
  }
  if (round.outcome?.kind !== "winner") return null;
  const side = round.outcome.side;
  const song = side === "A" ? round.songA : round.songB;
  const nowPlaying = state.nowPlaying?.roundNumber === round.number;
  return (
    <div className={`flip-in rounded-3xl border bg-panel p-5 ${side === "A" ? "border-side-a/60 glow-a" : "border-side-b/60 glow-b"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <div className="text-sm uppercase tracking-widest text-muted">
            Round {round.number} · {round.outcome.tieBrokenByHost ? "Tie broken by host" : "The crowd picked"}
          </div>
          <div className="font-display text-4xl">
            <span className={sideText(side)}>Song {side}</span> wins: {song.title}
          </div>
          <div className="text-muted">{song.artist}</div>
        </div>
        {batchLine && (
          <div className="rounded-2xl bg-panel2 px-4 py-3 text-right">
            <div className="font-display text-2xl text-gold">{batchLine}</div>
            <div className="text-xs text-muted">
              settle_invoice ×{b!.settled} + cancel_invoice ×{b!.cancelled} · DJ earned {formatCkb(b!.settledShannons)} · refunded{" "}
              {formatCkb(b!.refundedShannons)}
            </div>
          </div>
        )}
      </div>
      {!round.outcome.tieBrokenByHost && <div className="mt-4"><TugOfWar round={round} /></div>}
      {nowPlaying && (
        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm uppercase tracking-widest text-gold">▶ Now playing</span>
            {!sound && (
              <button onClick={onSound} className="rounded-full bg-gold px-3 py-1 text-sm font-semibold text-ink">
                🔊 Enable sound
              </button>
            )}
          </div>
          <Player key={`${round.number}-${song.id}`} song={song} variant="main" sound={sound} />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ picker / settings / history

function SongPicker({ onStart, disabled, hasPrevious }: { onStart: (a: Song, b: Song, d: number) => void; disabled: boolean; hasPrevious: boolean }) {
  const first = SUGGESTED_DUELS[0];
  const [a, setA] = useState<Song>(findSong(first.a)!);
  const [b, setB] = useState<Song>(findSong(first.b)!);
  const [duration, setDuration] = useState(30);
  return (
    <div className="rounded-3xl border border-line bg-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="font-display text-2xl">{hasPrevious ? "Next duel" : "Set up the first duel"}</div>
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
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <span className="text-sm text-muted">Round length</span>
        {[30, 60].map((d) => (
          <button
            key={d}
            onClick={() => setDuration(d)}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${duration === d ? "bg-text text-ink" : "bg-panel2 text-muted"}`}
          >
            {d} s
          </button>
        ))}
        <button
          disabled={disabled || a.id === b.id}
          onClick={() => onStart(a, b, duration)}
          className="ml-auto rounded-full bg-gold px-8 py-3 font-display text-lg font-bold text-ink hover:brightness-110 disabled:opacity-50"
        >
          Start round
        </button>
      </div>
      {a.id === b.id && <p className="mt-2 text-sm text-danger">Pick two different songs.</p>}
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

function Settings({ state, secret, onState }: { state: PublicRoomState; secret: string; onState: (s: PublicRoomState) => void }) {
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
    <details className="rounded-2xl border border-line bg-panel p-4">
      <summary className="cursor-pointer text-xs uppercase tracking-widest text-muted">Room settings</summary>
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
        {err && <p className="text-xs text-danger">{err}</p>}
      </div>
    </details>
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
