"use client";
// YouTube IFrame Player for previews and winner playback, with a built-in fallback player
// (an original AuxDuel loop from public/audio/) when the embed fails or YouTube is blocked.
import { useEffect, useRef, useState } from "react";
import { FALLBACK_TRACKS, type Song } from "@/lib/songs";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytLoader: Promise<any> | null = null;

function loadYouTubeApi(timeoutMs = 7000): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!ytLoader) {
    ytLoader = new Promise((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        resolve(window.YT);
      };
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.async = true;
      s.onerror = () => {
        ytLoader = null;
        reject(new Error("YouTube API blocked"));
      };
      document.head.appendChild(s);
    });
  }
  return Promise.race([
    ytLoader,
    new Promise((_, rej) => setTimeout(() => rej(new Error("YouTube API timeout")), timeoutMs)),
  ]);
}

type Playback = "loading" | "playing" | "paused" | "blocked" | "error";

/** Status line for the main player: only says "Now playing" once the browser really is playing. */
function PlaybackStatus({ state, onRetry, detail }: { state: Playback; onRetry: () => void; detail?: string | null }) {
  if (state === "playing") {
    return (
      <div className="flex items-center gap-2 text-sm font-semibold tracking-widest text-gold">
        <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-gold" /> NOW PLAYING
      </div>
    );
  }
  if (state === "error") {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-danger">Couldn&apos;t play this track{detail ? ` (${detail})` : ""}.</span>
        <button onClick={onRetry} className="rounded-full bg-gold px-3 py-1 font-semibold text-ink">
          Retry
        </button>
      </div>
    );
  }
  if (state === "blocked") return <div className="text-sm text-muted">Ready: your browser needs one tap to play sound.</div>;
  if (state === "paused") return <div className="text-sm text-muted">Paused</div>;
  return <div className="text-sm text-muted">Loading the track…</div>;
}

/** Render with key={song.id} so a new song starts with fresh player state. */
export function Player({
  song,
  variant,
  sound,
}: {
  song: Song;
  /** preview: muted, looping, no controls. main: winner playback with sound. */
  variant: "preview" | "main";
  sound: boolean;
}) {
  const [fallback, setFallback] = useState<string | null>(song.youtubeId ? null : "original");
  const [needsTap, setNeedsTap] = useState(false);
  const [state, setState] = useState<Playback>("loading");
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<any>(null);
  const muted = variant === "preview" || !sound;

  useEffect(() => {
    if (!song.youtubeId || fallback) return;
    let cancelled = false;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    loadYouTubeApi()
      .then((YT) => {
        if (cancelled || !host.current) return;
        const el = document.createElement("div");
        host.current.innerHTML = "";
        host.current.appendChild(el);
        let started = false;
        player.current = new YT.Player(el, {
          videoId: song.youtubeId,
          width: "100%",
          height: "100%",
          playerVars: {
            autoplay: 1,
            mute: muted ? 1 : 0,
            controls: variant === "main" ? 1 : 0,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            loop: variant === "preview" ? 1 : 0,
            playlist: song.youtubeId,
            start: variant === "preview" ? 30 : 0,
          },
          events: {
            onReady: (e: any) => {
              if (muted) e.target.mute();
              e.target.playVideo();
            },
            onStateChange: (e: any) => {
              if (cancelled) return;
              // 1 = playing, 2 = paused, 0 = ended
              if (e.data === 1) {
                started = true;
                const silent = !muted && !!e.target.isMuted?.();
                setNeedsTap(silent);
                setState(silent ? "blocked" : "playing");
              } else if (e.data === 2 || e.data === 0) {
                setState("paused");
              }
            },
            onError: () => !cancelled && setFallback("embed-error"),
          },
        });
        // Browsers block autoplay with sound until the page was tapped: retry muted + offer a button.
        watchdog = setTimeout(() => {
          if (cancelled || started) return;
          try {
            player.current?.mute();
            player.current?.playVideo();
          } catch {
            /* ignore */
          }
          if (!muted) {
            setNeedsTap(true);
            setState("blocked");
          }
        }, 3500);
      })
      .catch(() => !cancelled && setFallback("youtube-unavailable"));
    return () => {
      cancelled = true;
      if (watchdog) clearTimeout(watchdog);
      try {
        player.current?.destroy();
      } catch {
        /* ignore */
      }
      player.current = null;
    };
  }, [song.youtubeId, fallback, muted, variant]);

  if (fallback) {
    return <FallbackPlayer song={song} variant={variant} sound={sound} reason={fallback} />;
  }
  const unmute = () => {
    player.current?.unMute();
    player.current?.playVideo();
    setNeedsTap(false);
  };
  return (
    <div className="space-y-2">
      {variant === "main" && <PlaybackStatus state={state} onRetry={unmute} />}
      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
        <div ref={host} className="absolute inset-0 [&_iframe]:h-full [&_iframe]:w-full" />
        {needsTap && (
          <button className="absolute inset-0 flex items-center justify-center bg-black/60 font-display text-xl" onClick={unmute}>
            🔊 Tap to play with sound
          </button>
        )}
      </div>
    </div>
  );
}

function describeMediaError(a: HTMLAudioElement | null, e?: unknown): string {
  const code = a?.error?.code;
  if (code === 4) return "the browser can't decode this file";
  if (code === 2) return "network error";
  if (code === 3) return "decode error";
  if (e instanceof DOMException) return e.name;
  return "unknown error";
}

function FallbackPlayer({ song, variant, sound, reason }: { song: Song; variant: "preview" | "main"; sound: boolean; reason: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [state, setState] = useState<Playback>("loading");
  const [detail, setDetail] = useState<string | null>(null);

  /** play() returns a promise: a rejection means sound is blocked (needs a tap) or the file failed. */
  async function attempt(a: HTMLAudioElement, fromTap: boolean, isAlive: () => boolean = () => true) {
    if (fromTap) a.muted = false;
    try {
      await a.play();
      // "playing" itself is set by the element's playing event, not here.
    } catch (e) {
      if (!isAlive()) return;
      const name = e instanceof DOMException ? e.name : "";
      if (name === "AbortError") return; // superseded by a newer load/pause: not a failure
      if (name === "NotAllowedError") {
        setState("blocked");
        return;
      }
      setState("error");
      setDetail(describeMediaError(a, e));
    }
  }

  useEffect(() => {
    const a = audio.current;
    if (!a || variant !== "main") return;
    let alive = true;
    a.muted = !sound;
    a.currentTime = 0;
    void attempt(a, false, () => alive);
    return () => {
      alive = false;
      a.pause();
    };
  }, [song.id, variant, sound]);

  const retry = () => {
    const a = audio.current;
    if (!a) return;
    setState("loading");
    setDetail(null);
    if (a.error) a.load(); // a failed element needs a fresh load before it can play
    void attempt(a, true);
  };

  const live = variant === "preview" || state === "playing";
  const label = reason === "original" ? "AuxDuel original loop" : "Built-in fallback track";
  return (
    <div className="space-y-2">
      {variant === "main" && <PlaybackStatus state={state} onRetry={retry} detail={detail} />}
      <div className="relative flex aspect-video w-full flex-col items-center justify-center gap-3 overflow-hidden rounded-xl bg-gradient-to-br from-panel2 to-ink">
        {variant === "main" && (
          <audio
            ref={audio}
            src={song.fallbackAudio}
            loop
            preload="auto"
            onPlaying={() => {
              setState(audio.current?.muted ? "blocked" : "playing");
              setDetail(null);
            }}
            onPause={() => setState((s) => (s === "error" ? s : "paused"))}
            onError={() => {
              setState("error");
              setDetail(describeMediaError(audio.current));
            }}
          />
        )}
        <div className="flex h-16 items-end gap-1" aria-hidden>
          {Array.from({ length: 18 }).map((_, i) => (
            <span
              key={i}
              className="w-1.5 rounded-full bg-gradient-to-t from-side-a to-side-b"
              style={{
                height: `${20 + ((i * 37) % 70)}%`,
                animation: live ? `pop ${0.4 + ((i * 13) % 7) / 10}s ease-in-out ${i * 0.05}s infinite alternate` : "none",
                opacity: live ? 1 : 0.4,
              }}
            />
          ))}
        </div>
        <div className="px-4 text-center">
          <div className="font-display text-lg">{reason === "original" ? song.title : song.fallbackTitle}</div>
          <div className="mt-1 inline-block rounded-full border border-gold/40 px-2 py-0.5 text-[11px] text-gold">{label}</div>
          {reason !== "original" && (
            <div className="mt-1 text-[11px] text-muted">
              YouTube {reason === "embed-error" ? "embed failed" : "unavailable"} for “{song.title}”
            </div>
          )}
        </div>
        {variant === "main" && state === "blocked" && (
          <button className="absolute inset-0 flex items-center justify-center bg-black/60 font-display text-xl" onClick={retry}>
            🔊 Tap to play with sound
          </button>
        )}
      </div>
    </div>
  );
}

/** Load one audio file far enough to know the browser can decode it. Resolves "unknown" on timeout. */
function probeAudio(src: string, timeoutMs = 8000): Promise<"ok" | "unknown"> {
  return new Promise((resolve, reject) => {
    const a = new Audio();
    a.preload = "auto";
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(t);
      fn();
    };
    const t = setTimeout(() => finish(() => resolve("unknown")), timeoutMs);
    a.addEventListener("loadedmetadata", () => finish(() => resolve("ok")), { once: true });
    a.addEventListener("error", () => finish(() => reject(new Error(describeMediaError(a)))), { once: true });
    a.src = src;
    a.load();
  });
}

/**
 * Sound check for the host before the first round: confirms the built-in tracks load and decode, and a
 * "Test sound" tap both checks the speakers and lets the browser play the winner with sound later.
 */
export function SoundCheck({ onUnlocked }: { onUnlocked?: () => void } = {}) {
  const [state, setState] = useState<"checking" | "ready" | "unknown" | "failed">("checking");
  const [detail, setDetail] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    Promise.all(Object.values(FALLBACK_TRACKS).map((t) => probeAudio(t.src)))
      .then((r) => alive && setState(r.every((x) => x === "ok") ? "ready" : "unknown"))
      .catch((e) => {
        if (!alive) return;
        setState("failed");
        setDetail(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [attempt]);

  async function testSound() {
    setTesting(true);
    const a = new Audio(FALLBACK_TRACKS.lagos.src);
    a.volume = 0.7;
    try {
      await a.play();
      setState("ready");
      setDetail(null);
      onUnlocked?.(); // this tap also lets the winning song play with sound later
      setTimeout(() => {
        a.pause();
        setTesting(false);
      }, 1500);
    } catch (e) {
      setTesting(false);
      setState("failed");
      setDetail(describeMediaError(a, e));
    }
  }

  const text = {
    checking: "Checking the built-in tracks…",
    ready: "Audio ready: built-in tracks load and play",
    unknown: "Tracks not loaded yet: tap Test sound once",
    failed: `Audio problem${detail ? `: ${detail}` : ""}`,
  }[state];
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel2/60 px-4 py-3 text-sm">
      <span className={state === "ready" ? "text-mint" : state === "failed" ? "text-danger" : "text-muted"}>
        {state === "ready" ? "✓ " : state === "failed" ? "✗ " : ""}
        {text}
      </span>
      <span className="ml-auto flex gap-2">
        {state === "failed" && (
          <button onClick={() => setAttempt((n) => n + 1)} className="rounded-full bg-panel px-3 py-1.5 hover:bg-line">
            Retry
          </button>
        )}
        <button onClick={testSound} disabled={testing} className="rounded-full bg-panel px-3 py-1.5 hover:bg-line disabled:opacity-50">
          {testing ? "Playing…" : "🔊 Test sound"}
        </button>
      </span>
    </div>
  );
}
