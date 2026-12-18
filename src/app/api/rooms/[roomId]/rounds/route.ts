import { handle, hostSecretOf, json, readBody, type RoomCtx } from "@/lib/api";
import { requireHost, requireRoom, startRound } from "@/lib/rounds/engine";
import { publicState } from "@/lib/rounds/publicState";
import { UserError } from "@/lib/rounds/types";
import { sanitizeSong } from "@/lib/songs";

// Host: queue Song A vs Song B and start the countdown.
export async function POST(req: Request, ctx: RoomCtx) {
  return handle(async () => {
    const room = requireRoom((await ctx.params).roomId);
    requireHost(room, hostSecretOf(req));
    const body = await readBody(req);
    const songA = sanitizeSong(body.songA, "A");
    const songB = sanitizeSong(body.songB, "B");
    if (!songA || !songB) throw new UserError("Pick a song for both slots (built-in or a YouTube link)");
    const durationSec = body.durationSec === undefined ? undefined : Number(body.durationSec);
    const round = startRound(room, { songA, songB, durationSec });
    return json({ round: round.number, state: publicState(room) }, 201);
  });
}
