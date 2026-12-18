import { handle, json, readBody, type RoomCtx } from "@/lib/api";
import { castVote, requireGuest, requireRoom } from "@/lib/rounds/engine";
import { publicVote } from "@/lib/rounds/publicState";
import { UserError } from "@/lib/rounds/types";
import { ckbToShannons } from "@/lib/hash";

// Guest backs a song: hold invoice on the host node + payment from the guest's payer node.
export async function POST(req: Request, ctx: RoomCtx) {
  return handle(async () => {
    const room = requireRoom((await ctx.params).roomId);
    const body = await readBody(req);
    const guest = requireGuest(room, body.guestId, body.token);
    const side = body.side;
    if (side !== "A" && side !== "B") throw new UserError("Side must be A or B");
    let amountShannons: bigint | undefined;
    if (body.amountCkb !== undefined) {
      const n = Number(body.amountCkb);
      if (!Number.isInteger(n) || n < 1 || n > 50) throw new UserError("A vote must be a whole number of CKB, 1–50");
      amountShannons = ckbToShannons(n);
    }
    const vote = await castVote(room, guest, { side, amountShannons });
    return json({
      vote: publicVote(vote),
      balance: {
        availableShannons: guest.availableShannons.toString(),
        lockedShannons: guest.lockedShannons.toString(),
      },
    });
  });
}
