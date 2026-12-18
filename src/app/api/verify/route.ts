import { connection } from "next/server";
import { handle, json } from "@/lib/api";
import { logEntry } from "@/lib/fiber/rpcLog";
import { isHash256, shortHash, type Hex } from "@/lib/hash";
import { buildReceipt } from "@/lib/receipts";
import { findVoteByHash } from "@/lib/rounds/engine";
import { UserError } from "@/lib/rounds/types";
import { checkPreimage, verifyReceipt, type VerifyCheck } from "@/lib/verify";

// Receipt verifier: looks up the vote, reads the invoice status back from the (live or sandbox)
// node with get_invoice, and runs the same checks the browser re-runs locally.
export async function GET(req: Request) {
  await connection();
  return handle(async () => {
    const q = new URL(req.url).searchParams;
    const paymentHash = (q.get("payment_hash") ?? "").trim().toLowerCase();
    const pasted = (q.get("preimage") ?? "").trim().toLowerCase();
    if (!isHash256(paymentHash)) throw new UserError("payment_hash must be 0x followed by 64 hex characters");
    const pastedCheck: VerifyCheck | null = pasted ? checkPreimage(paymentHash, pasted) : null;

    const found = findVoteByHash(paymentHash);
    if (!found) {
      return json({
        found: false,
        paymentHash,
        pastedCheck,
        message:
          "No AuxDuel vote with this payment_hash on this server. Rooms live in memory, so receipts from an expired room can still be checked offline with the preimage.",
      });
    }
    const { room, round, vote } = found;
    const receipt = buildReceipt(room, round, vote);
    let nodeStatus: string | null = null;
    let nodeError: string | null = null;
    try {
      nodeStatus = (await room.fiber.host.withLabel("host (verifier)", "global").getInvoice(paymentHash as Hex)).status;
    } catch (e) {
      nodeError = e instanceof Error ? e.message : String(e);
    }
    const result = verifyReceipt(receipt);
    const nodeCheck: VerifyCheck = {
      label: `${room.mode === "live" ? "fnn node" : "sandbox node"} get_invoice status matches the receipt`,
      ok: !!nodeStatus && nodeStatus === receipt.final_status,
      detail: nodeStatus ?? nodeError ?? undefined,
    };
    const valid = result.valid && nodeCheck.ok && (pastedCheck ? pastedCheck.ok : true);
    logEntry("global", {
      mode: room.mode,
      kind: "verify",
      paymentHash,
      ok: valid,
      text: `Verified receipt ${shortHash(paymentHash)} (room ${room.id}, round ${round.number}): ${result.kind} · ${valid ? "valid ✓" : "NOT valid ✗"}`,
    });
    return json({ found: true, mode: room.mode, receipt, nodeStatus, result, nodeCheck, pastedCheck, valid });
  });
}
