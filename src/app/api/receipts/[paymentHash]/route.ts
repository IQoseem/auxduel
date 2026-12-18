import { connection } from "next/server";
import { handle, json } from "@/lib/api";
import { isHash256 } from "@/lib/hash";
import { buildReceipt } from "@/lib/receipts";
import { findVoteByHash } from "@/lib/rounds/engine";
import { UserError } from "@/lib/rounds/types";

// Downloadable receipt JSON for one vote (?download=1 to save as a file).
export async function GET(req: Request, ctx: { params: Promise<{ paymentHash: string }> }) {
  await connection();
  return handle(async () => {
    const hash = (await ctx.params).paymentHash.toLowerCase();
    if (!isHash256(hash)) throw new UserError("Invalid payment_hash");
    const found = findVoteByHash(hash);
    if (!found) throw new UserError("Receipt not found on this server", 404);
    const receipt = buildReceipt(found.room, found.round, found.vote);
    const download = new URL(req.url).searchParams.get("download") === "1";
    return json(
      receipt,
      200,
      download
        ? {
            "content-disposition": `attachment; filename="auxduel-receipt-${receipt.room}-r${receipt.round}-${hash.slice(2, 10)}.json"`,
          }
        : {},
    );
  });
}
