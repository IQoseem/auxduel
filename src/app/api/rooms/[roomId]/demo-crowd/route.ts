import { handle, hostSecretOf, json, readBody, type RoomCtx } from "@/lib/api";
import { addDemoCrowd, requireHost, requireRoom } from "@/lib/rounds/engine";

// Host: add simulated guests who vote at random (clearly labelled "demo crowd" in the UI).
export async function POST(req: Request, ctx: RoomCtx) {
  return handle(async () => {
    const room = requireRoom((await ctx.params).roomId);
    requireHost(room, hostSecretOf(req));
    const body = await readBody(req);
    return json(addDemoCrowd(room, Number(body.count ?? 5)));
  });
}
