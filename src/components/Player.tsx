"use client";
// YouTube IFrame Player for previews and winner playback, with a built-in fallback player
// (an original AuxDuel loop from public/audio/) when the embed fails or YouTube is blocked.
import { useEffect, useRef, useState } from "react";
import type { Song } from "@/lib/songs";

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
              if (e.data === 1) {
                started = true;
                setNeedsTap(muted ? false : !!e.target.isMuted?.());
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
          if (!muted) setNeedsTap(true);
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
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
      <div ref={host} className="absolute inset-0 [&_iframe]:h-full [&_iframe]:w-full" />
      {needsTap && (
        <button
          className="absolute inset-0 flex items-center justify-center bg-black/60 font-display text-xl"
          onClick={() => {
            player.current?.unMute();
            player.current?.playVideo();
            setNeedsTap(false);
          }}
        >
          🔊 Tap to enable sound
        </button>
      )}
    </div>
  );
}

function FallbackPlayer({ song, variant, sound, reason }: { song: Song; variant: "preview" | "main"; sound: boolean; reason: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);

  useEffect(() => {
    const a = audio.current;
    if (!a || variant !== "main") return;
    a.muted = !sound;
    a.currentTime = 0;
    a.play()
      .then(() => setNeedsTap(!sound))
      .catch(() => setNeedsTap(true));
    return () => a.pause();
  }, [song.id, variant, sound]);

  const label = reason === "original" ? "AuxDuel original loop" : "Built-in fallback track";
  return (
    <div className="relative flex aspect-video w-full flex-col items-center justify-center gap-3 overflow-hidden rounded-xl bg-gradient-to-br from-panel2 to-ink">
      {variant === "main" && (
        <audio
          ref={audio}
          src={song.fallbackAudio}
          loop
          preload="auto"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
      )}
      <div className="flex h-16 items-end gap-1" aria-hidden>
        {Array.from({ length: 18 }).map((_, i) => (
          <span
            key={i}
            className="w-1.5 rounded-full bg-gradient-to-t from-side-a to-side-b"
            style={{
              height: `${20 + ((i * 37) % 70)}%`,
              animation: playing || variant === "preview" ? `pop ${0.4 + ((i * 13) % 7) / 10}s ease-in-out ${i * 0.05}s infinite alternate` : "none",
              opacity: playing || variant === "preview" ? 1 : 0.4,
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
      {variant === "main" && needsTap && (
        <button
          className="absolute inset-0 flex items-center justify-center bg-black/60 font-display text-xl"
          onClick={() => {
            const a = audio.current;
            if (!a) return;
            a.muted = false;
            void a.play();
            setNeedsTap(false);
          }}
        >
          🔊 Tap to enable sound
        </button>
      )}
    </div>
  );
}
