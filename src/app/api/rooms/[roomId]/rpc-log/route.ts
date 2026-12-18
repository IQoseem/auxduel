import { connection } from "next/server";
import { handle, json, type RoomCtx } from "@/lib/api";
import { getLog } from "@/lib/fiber/rpcLog";
import { requireRoom } from "@/lib/rounds/engine";

// Fiber Protocol Inspector log for a room: every RPC call in order (?since=<seq> for increments).
export async function GET(req: Request, ctx: RoomCtx) {
  await connection();
  return handle(async () => {
    const room = requireRoom((await ctx.params).roomId);
    const since = Number(new URL(req.url).searchParams.get("since") ?? 0) || 0;
    return json({ mode: room.mode, entries: getLog(room.id, since) });
  });
}
