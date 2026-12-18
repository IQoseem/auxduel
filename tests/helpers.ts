import { createSandboxRoomFiber } from "@/lib/fiber";
import { engineConfig, createRoom } from "@/lib/rounds/engine";
import { SUGGESTED_SONGS } from "@/lib/songs";

export function sandboxEngine() {
  engineConfig.autoResolve = false;
  engineConfig.fiberFactory = async (id) => createSandboxRoomFiber(id);
}

export const SONG_A = SUGGESTED_SONGS[0];
export const SONG_B = SUGGESTED_SONGS[1];

export async function newRoom(settings = {}) {
  sandboxEngine();
  return createRoom({ settings });
}
