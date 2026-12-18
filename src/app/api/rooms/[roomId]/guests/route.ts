import { handle, json, readBody, type RoomCtx } from "@/lib/api";
import { joinRoom, requireRoom } from "@/lib/rounds/engine";

// Guest joins (QR / link). Gets a venue voucher and a private token for voting.
export async function POST(req: Request, ctx: RoomCtx) {
  return handle(async () => {
    const room = requireRoom((await ctx.params).roomId);
    const body = await readBody(req);
    const guest = joinRoom(room, body.nickname);
    return json({ guestId: guest.id, token: guest.token, nickname: guest.nickname, mode: room.mode }, 201);
  });
}
