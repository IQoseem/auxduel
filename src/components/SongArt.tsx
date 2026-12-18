import { useId } from "react";
import type { Song } from "@/lib/songs";

/**
 * Original album artwork, drawn in SVG (no photos, no copyrighted images):
 *   vinyl -> a crimson record on a turntable (Lagos Night, and Song A by default)
 *   stage -> a cyan neon stage with a log drum under the lights (Log Drum, and Song B by default)
 * The record spins and the lights pulse only while `live` (and never with reduced motion).
 */
export function SongArt({
  song,
  side,
  live = false,
  className = "",
}: {
  song: Pick<Song, "id" | "title">;
  side: "A" | "B";
  live?: boolean;
  className?: string;
}) {
  const style = song.id === "builtin:lagos-night" ? "vinyl" : song.id === "builtin:log-drum" ? "stage" : side === "A" ? "vinyl" : "stage";
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <div className={`relative overflow-hidden ${live ? "" : "art-still"} ${className}`} aria-hidden="true">
      {style === "vinyl" ? <Vinyl id={uid} title={song.title} /> : <Stage id={uid} />}
    </div>
  );
}

function initials(title: string) {
  const w = title.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] ?? "♪").slice(0, 2)).toUpperCase();
}

function Vinyl({ id, title }: { id: string; title: string }) {
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4A0B24" />
          <stop offset="1" stopColor="#14070E" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="0.55" cy="0.5" r="0.55">
          <stop offset="0" stopColor="#F45B93" stopOpacity="0.45" />
          <stop offset="1" stopColor="#F45B93" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-label`} cx="0.4" cy="0.35" r="0.8">
          <stop offset="0" stopColor="#FF6E9C" />
          <stop offset="1" stopColor="#A3123F" />
        </radialGradient>
      </defs>
      <rect width="320" height="200" fill={`url(#${id}-bg)`} />
      <rect width="320" height="200" fill={`url(#${id}-glow)`} />
      {/* turntable plinth */}
      <rect x="62" y="6" width="236" height="188" rx="14" fill="#1A0D14" stroke="#3B1526" />
      <g className="art-spin">
        <circle cx="172" cy="100" r="86" fill="#0D090C" />
        {[80, 73, 66, 59, 52, 45].map((r) => (
          <circle key={r} cx="172" cy="100" r={r} fill="none" stroke="#2B1620" strokeWidth="1.2" />
        ))}
        {/* light catching the grooves */}
        <path d="M172 100 L230 30 A86 86 0 0 1 252 66 Z" fill="#FFFFFF" opacity="0.07" />
        <path d="M172 100 L114 170 A86 86 0 0 1 92 134 Z" fill="#FFFFFF" opacity="0.05" />
        <circle cx="172" cy="100" r="31" fill={`url(#${id}-label)`} />
        <circle cx="172" cy="100" r="31" fill="none" stroke="#FFD166" strokeOpacity="0.5" strokeWidth="1" />
        <text x="172" y="96" textAnchor="middle" fontSize="13" fontWeight="800" fill="#FFF0F5" fontFamily="ui-sans-serif, system-ui">
          {initials(title)}
        </text>
        <rect x="156" y="106" width="32" height="2" rx="1" fill="#FFF0F5" opacity="0.6" />
        <rect x="162" y="111" width="20" height="2" rx="1" fill="#FFF0F5" opacity="0.4" />
        <circle cx="172" cy="100" r="3" fill="#14070E" />
      </g>
      {/* tonearm */}
      <circle cx="278" cy="30" r="12" fill="#2B2230" stroke="#5A4A5E" />
      <circle cx="278" cy="30" r="4" fill="#C9C2D6" />
      <path d="M278 30 L262 118 L240 136" fill="none" stroke="#C9C2D6" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="229" y="131" width="16" height="9" rx="2" transform="rotate(-38 237 136)" fill="#F5F3FA" />
      {/* speed dot lights */}
      <circle cx="80" cy="176" r="3" fill="#FFD166" />
      <circle cx="92" cy="176" r="3" fill="#F45B93" opacity="0.6" />
    </svg>
  );
}

function Stage({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#06121D" />
          <stop offset="1" stopColor="#0B0E1E" />
        </linearGradient>
        <linearGradient id={`${id}-beam`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#62D8F5" stopOpacity="0.85" />
          <stop offset="1" stopColor="#62D8F5" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-floor`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0E3A4A" />
          <stop offset="1" stopColor="#071520" />
        </linearGradient>
        <filter id={`${id}-neon`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <rect width="320" height="200" fill={`url(#${id}-bg)`} />
      {/* stage lights */}
      <g className="art-beam">
        <path d="M60 0 L20 150 L120 150 Z" fill={`url(#${id}-beam)`} opacity="0.55" />
      </g>
      <g className="art-beam" style={{ animationDelay: "0.6s" }}>
        <path d="M160 0 L115 150 L205 150 Z" fill={`url(#${id}-beam)`} opacity="0.7" />
      </g>
      <g className="art-beam" style={{ animationDelay: "1.2s" }}>
        <path d="M260 0 L200 150 L300 150 Z" fill={`url(#${id}-beam)`} opacity="0.55" />
      </g>
      {[60, 160, 260].map((x) => (
        <rect key={x} x={x - 9} y="0" width="18" height="8" rx="2" fill="#B8F1FF" />
      ))}
      {/* stage floor with perspective lines */}
      <path d="M0 150 L320 150 L320 200 L0 200 Z" fill={`url(#${id}-floor)`} />
      {[-200, -100, 0, 100, 200, 300, 400, 500].map((x) => (
        <line key={x} x1="160" y1="150" x2={x} y2="200" stroke="#62D8F5" strokeOpacity="0.22" />
      ))}
      <line x1="0" y1="150" x2="320" y2="150" stroke="#62D8F5" strokeWidth="2" filter={`url(#${id}-neon)`} />
      {/* the log drum: a slit drum in neon outline */}
      <g filter={`url(#${id}-neon)`}>
        <rect x="98" y="104" width="124" height="44" rx="22" fill="#062432" stroke="#62D8F5" strokeWidth="3" />
        <path d="M120 116 H200 M160 116 V134 M120 134 H200" stroke="#B8F1FF" strokeWidth="3" strokeLinecap="round" />
        <line x1="112" y1="148" x2="104" y2="160" stroke="#62D8F5" strokeWidth="3" strokeLinecap="round" />
        <line x1="208" y1="148" x2="216" y2="160" stroke="#62D8F5" strokeWidth="3" strokeLinecap="round" />
        {/* mallets */}
        <line x1="128" y1="70" x2="146" y2="104" stroke="#FFD166" strokeWidth="3" strokeLinecap="round" />
        <circle cx="126" cy="66" r="6" fill="#FFD166" />
        <line x1="194" y1="74" x2="178" y2="104" stroke="#FFD166" strokeWidth="3" strokeLinecap="round" />
        <circle cx="196" cy="70" r="6" fill="#FFD166" />
      </g>
      {/* level meter on the edge of the stage */}
      {[6, 12, 9, 15, 7, 11].map((h, i) => (
        <rect key={i} x={20 + i * 7} y={186 - h} width="4" height={h} rx="1.5" fill="#62D8F5" opacity="0.8" />
      ))}
    </svg>
  );
}
