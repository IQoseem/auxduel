import { handle, hostSecretOf, json, readBody, type RoomCtx } from "@/lib/api";
import { hostPick, requireHost, requireRoom, resolveRound } from "@/lib/rounds/engine";
import { publicState } from "@/lib/rounds/publicState";

// Resolve at t = 0. The server timer normally does this; clients may also ask once the clock is up
// (idempotent). The host can end a round early, or pick the song after a tie ({ pick: "A" | "B" }).
export async function POST(req: Request, ctx: RoomCtx) {
  return handle(async () => {
    const room = requireRoom((await ctx.params).roomId);
    const body = await readBody(req);
    const roundNumber = body.round === undefined ? undefined : Number(body.round);
    if (body.pick === "A" || body.pick === "B") {
      requireHost(room, hostSecretOf(req));
      hostPick(room, roundNumber, body.pick);
    } else if (body.trigger === "host") {
      requireHost(room, hostSecretOf(req));
      await resolveRound(room, roundNumber, "host");
    } else {
      await resolveRound(room, roundNumber, "client");
    }
    return json(publicState(room));
  });
}
