"use client";
// Browser-side API calls + where the host secret / guest identity are kept.
import type { PublicRoomState, PublicVote } from "./publicTypes";
import type { Song } from "./songs";

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
    cache: "no-store",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  return body as T;
}

// ---- host secret: localStorage, so a host can reload the big screen
const hostKey = (roomId: string) => `auxduel:host:${roomId.toUpperCase()}`;
export const hostSecretFor = (roomId: string) =>
  typeof window === "undefined" ? null : window.localStorage.getItem(hostKey(roomId));
export const saveHostSecret = (roomId: string, secret: string) => window.localStorage.setItem(hostKey(roomId), secret);

// ---- guest identity: sessionStorage per tab (+ slot), so two guest tabs in one browser are two guests
export interface GuestIdentity {
  guestId: string;
  token: string;
  nickname: string;
}
const guestKey = (roomId: string, slot: string) => `auxduel:guest:${roomId.toUpperCase()}:${slot}`;
export function saveGuest(roomId: string, slot: string, g: GuestIdentity) {
  window.sessionStorage.setItem(guestKey(roomId, slot), JSON.stringify(g));
}
export function loadGuestRaw(roomId: string, slot: string): string | null {
  try {
    return window.sessionStorage.getItem(guestKey(roomId, slot));
  } catch {
    return null;
  }
}

export const api = {
  createRoom: (judge: boolean) =>
    call<{ roomId: string; hostSecret: string; state: PublicRoomState }>("/api/rooms", {
      method: "POST",
      body: JSON.stringify({ judge }),
    }),
  join: (roomId: string, nickname?: string) =>
    call<GuestIdentity & { mode: string }>(`/api/rooms/${roomId}/guests`, {
      method: "POST",
      body: JSON.stringify({ nickname }),
    }),
  state: (roomId: string) => call<PublicRoomState>(`/api/rooms/${roomId}`),
  startRound: (roomId: string, secret: string, songA: Song, songB: Song, durationSec: number) =>
    call<{ round: number; state: PublicRoomState }>(`/api/rooms/${roomId}/rounds`, {
      method: "POST",
      headers: { "x-host-secret": secret },
      body: JSON.stringify({ songA, songB, durationSec }),
    }),
  settings: (roomId: string, secret: string, s: Record<string, unknown>) =>
    call<PublicRoomState>(`/api/rooms/${roomId}`, {
      method: "PATCH",
      headers: { "x-host-secret": secret },
      body: JSON.stringify(s),
    }),
  vote: (roomId: string, g: GuestIdentity, side: "A" | "B", amountCkb: number) =>
    call<{ vote: PublicVote; balance: { availableShannons: string; lockedShannons: string } }>(
      `/api/rooms/${roomId}/vote`,
      { method: "POST", body: JSON.stringify({ guestId: g.guestId, token: g.token, side, amountCkb }) },
    ),
  resolve: (roomId: string, body: Record<string, unknown>, secret?: string | null) =>
    call<PublicRoomState>(`/api/rooms/${roomId}/resolve`, {
      method: "POST",
      headers: secret ? { "x-host-secret": secret } : {},
      body: JSON.stringify(body),
    }),
  demoCrowd: (roomId: string, secret: string, count: number) =>
    call<{ scheduled: number }>(`/api/rooms/${roomId}/demo-crowd`, {
      method: "POST",
      headers: { "x-host-secret": secret },
      body: JSON.stringify({ count }),
    }),
  closeRoom: (roomId: string, secret: string) =>
    call<{ closed: boolean }>(`/api/rooms/${roomId}`, { method: "DELETE", headers: { "x-host-secret": secret } }),
  lookupSong: (url: string) =>
    call<{ youtubeId: string; embeddable: boolean | null; title?: string; artist?: string; error?: string; warning?: string }>(
      `/api/songs/lookup?url=${encodeURIComponent(url)}`,
    ),
};

export function appOrigin(): string {
  const env = process.env.NEXT_PUBLIC_APP_URL;
  if (env) return env.replace(/\/$/, "");
  return typeof window === "undefined" ? "" : window.location.origin;
}
