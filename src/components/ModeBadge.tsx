"use client";
import { useEffect, useState } from "react";

interface ModeInfo {
  mode: "live" | "sandbox";
  label: string;
  healthy?: boolean;
  reason?: string;
}

/** Always-visible honesty badge. Sandbox is never shown as live. */
export function ModeBadge({ mode, label, compact = false }: { mode?: "live" | "sandbox"; label?: string; compact?: boolean }) {
  const given = !!(mode && label);
  const [fetched, setFetched] = useState<ModeInfo | null>(null);
  useEffect(() => {
    if (given) return;
    let alive = true;
    fetch("/api/mode", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: ModeInfo) => alive && setFetched(d))
      .catch(() => alive && setFetched(null));
    return () => {
      alive = false;
    };
  }, [given]);
  const info: ModeInfo | null = given ? { mode: mode!, label: label! } : fetched;

  if (!info) {
    return <span className="inline-flex items-center rounded-full border border-line px-3 py-1 text-xs text-muted">Checking Fiber mode…</span>;
  }
  const live = info.mode === "live";
  const broken = live && info.healthy === false;
  return (
    <span
      title={info.reason ?? info.label}
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
        broken
          ? "border-danger/60 bg-danger/10 text-danger"
          : live
            ? "border-mint/50 bg-mint/10 text-mint"
            : "border-gold/40 bg-gold/10 text-gold"
      }`}
    >
      <span className={`h-2 w-2 rounded-full ${broken ? "bg-danger" : live ? "bg-mint animate-pulse" : "bg-gold"}`} />
      {compact ? (live ? "LIVE · Pudge testnet" : "SANDBOX · simulated") : info.label}
      {broken && " (node unreachable)"}
    </span>
  );
}
