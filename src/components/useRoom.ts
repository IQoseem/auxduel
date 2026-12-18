"use client";
// Live room state: Server-Sent Events first, short polling (700 ms) if the stream drops.
import { useCallback, useEffect, useRef, useState } from "react";
import type { RpcLogEntry } from "@/lib/fiber/rpcLog";
import type { PublicRoomState } from "@/lib/publicTypes";

export interface RoomFeed {
  state: PublicRoomState | null;
  rpc: RpcLogEntry[];
  error: string | null;
  /** serverNow - Date.now(), so countdowns match the server clock. */
  offset: number;
  streaming: boolean;
  apply: (s: PublicRoomState) => void;
}

export function useRoom(roomId: string): RoomFeed {
  const [state, setState] = useState<PublicRoomState | null>(null);
  const [rpc, setRpc] = useState<RpcLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [streaming, setStreaming] = useState(false);
  const lastSeq = useRef(0);

  const apply = useCallback((s: PublicRoomState) => {
    setOffset(s.serverNow - Date.now());
    setState((prev) => (!prev || prev.id !== s.id || s.version >= prev.version ? s : prev));
  }, []);

  // Pure updater (React may run it twice in development): de-duplicate against prev itself.
  const addRpc = useCallback((entries: RpcLogEntry[], replace = false) => {
    setRpc((prev) => {
      const base = replace ? [] : prev;
      const last = base.length ? base[base.length - 1].seq : 0;
      const fresh = entries.filter((e) => e.seq > last);
      if (!fresh.length && !replace) return prev;
      return [...base, ...fresh].slice(-500);
    });
  }, []);

  // Polling asks only for entries newer than what we already have.
  useEffect(() => {
    lastSeq.current = rpc.length ? rpc[rpc.length - 1].seq : 0;
  }, [rpc]);

  useEffect(() => {
    let closed = false;
    let poll: ReturnType<typeof setInterval> | null = null;

    const pollOnce = async () => {
      try {
        const [sRes, lRes] = await Promise.all([
          fetch(`/api/rooms/${roomId}`, { cache: "no-store" }),
          fetch(`/api/rooms/${roomId}/rpc-log?since=${lastSeq.current}`, { cache: "no-store" }),
        ]);
        if (sRes.status === 404 || sRes.status === 410) {
          const b = await sRes.json().catch(() => ({}));
          setError(b.error ?? "Room not found");
          es.close();
          if (poll) clearInterval(poll);
          return;
        }
        if (sRes.ok) apply(await sRes.json());
        if (lRes.ok) addRpc(((await lRes.json()) as { entries: RpcLogEntry[] }).entries);
      } catch {
        /* network blip: keep trying */
      }
    };

    const es = new EventSource(`/api/rooms/${roomId}/events`);
    es.addEventListener("state", (e) => apply(JSON.parse((e as MessageEvent).data)));
    es.addEventListener("rpc-backlog", (e) => addRpc(JSON.parse((e as MessageEvent).data), true));
    es.addEventListener("rpc", (e) => addRpc([JSON.parse((e as MessageEvent).data)]));
    es.onopen = () => {
      setStreaming(true);
      if (poll) {
        clearInterval(poll);
        poll = null;
      }
    };
    es.onerror = () => {
      if (closed) return;
      setStreaming(false);
      void pollOnce();
      if (!poll) poll = setInterval(pollOnce, 700);
    };
    return () => {
      closed = true;
      es.close();
      if (poll) clearInterval(poll);
    };
  }, [roomId, apply, addRpc]);

  return { state, rpc, error, offset, streaming, apply };
}

/** Milliseconds left in the round, ticking every 100 ms, on the server's clock. */
export function useCountdown(endsAt: number | undefined, offset: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);
  if (!endsAt) return 0;
  return Math.max(0, endsAt - (now + offset));
}
