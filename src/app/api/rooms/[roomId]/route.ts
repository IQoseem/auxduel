import { connection } from "next/server";
import { handle, hostSecretOf, json, readBody, type RoomCtx } from "@/lib/api";
import { closeRoom, requireHost, requireRoom, tick, updateSettings, type SettingsInput } from "@/lib/rounds/engine";
import { publicState } from "@/lib/rounds/publicState";

// Room state (public: no secrets, no unrevealed preimages).
export async function GET(_req: Request, ctx: RoomCtx) {
  await connection();
  return handle(async () => {
    const room = requireRoom((await ctx.params).roomId);
    tick(room);
    return json(publicState(room));
  });
}

// Host: change settings (vote amount, round length, tie rule, win rule).
export async function PATCH(req: Request, ctx: RoomCtx) {
  return handle(async () => {
    const room = requireRoom((await ctx.params).roomId);
    requireHost(room, hostSecretOf(req));
    updateSettings(room, (await readBody(req)) as SettingsInput);
    return json(publicState(room));
  });
}

// Host: close the room. Every open hold is cancelled so no guest money stays locked.
export async function DELETE(req: Request, ctx: RoomCtx) {
  return handle(async () => {
    const room = requireRoom((await ctx.params).roomId);
    requireHost(room, hostSecretOf(req));
    await closeRoom(room);
    return json({ closed: true });
  });
}
