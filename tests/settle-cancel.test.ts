import { describe, expect, it } from "vitest";
import { createSandboxRoomFiber } from "@/lib/fiber";
import { newPreimage, sha256OfPreimage } from "@/lib/fiber/crypto";
import { ckbToShannons } from "@/lib/hash";

const TEN = ckbToShannons(10);
const FIVE_HUNDRED = ckbToShannons(500);

async function heldVote(scope: string) {
  const fiber = createSandboxRoomFiber(scope);
  fiber.registerGuest("g1", "NeonLynx", FIVE_HUNDRED);
  const payer = fiber.payerFor("g1", "NeonLynx");
  const preimage = newPreimage();
  const hash = sha256OfPreimage(preimage);
  const inv = await fiber.host.newHoldInvoice({ amountShannons: TEN, paymentHash: hash, description: "t", expirySeconds: 600 });
  await payer.sendPayment({ invoice: inv.invoice_address }, hash);
  return { fiber, host: fiber.host, payer, preimage, hash };
}

describe("winner settlement", () => {
  it("settle_invoice with the correct preimage -> Paid, payer payment Success with the preimage", async () => {
    const { fiber, host, payer, preimage, hash } = await heldVote("t-settle-1");
    await expect(host.settleInvoice(hash, preimage)).resolves.toEqual({});
    expect((await host.getInvoice(hash)).status).toBe("Paid");
    const pay = await payer.getPayment(hash);
    expect(pay.status).toBe("Success");
    expect(pay.payment_preimage).toBe(preimage);
    expect(fiber.sandbox!.payerBalance("g1")).toEqual({ local: ckbToShannons(490), offered: 0n, remote: TEN });
  });

  it("a wrong preimage is rejected with fnn's 'Hash mismatch' and the hold stays Received", async () => {
    const { host, hash } = await heldVote("t-settle-2");
    await expect(host.settleInvoice(hash, newPreimage())).rejects.toThrow("Hash mismatch");
    expect((await host.getInvoice(hash)).status).toBe("Received");
  });

  it("cannot settle an Open invoice or settle twice", async () => {
    const fiber = createSandboxRoomFiber("t-settle-3");
    const pre = newPreimage();
    const hash = sha256OfPreimage(pre);
    await fiber.host.newHoldInvoice({ amountShannons: TEN, paymentHash: hash, description: "t", expirySeconds: 600 });
    await expect(fiber.host.settleInvoice(hash, pre)).rejects.toThrow("Invoice is still open");

    const v = await heldVote("t-settle-4");
    await v.host.settleInvoice(v.hash, v.preimage);
    await expect(v.host.settleInvoice(v.hash, v.preimage)).rejects.toThrow("Invoice is already paid");
  });
});

describe("loser cancellation", () => {
  it("cancel_invoice on Received -> Cancelled, guest balance fully restored, payment Failed", async () => {
    const { fiber, host, payer, hash } = await heldVote("t-cancel-1");
    const res = await host.cancelInvoice(hash);
    expect(res.status).toBe("Cancelled");
    expect((await host.getInvoice(hash)).status).toBe("Cancelled");
    expect(fiber.sandbox!.payerBalance("g1")).toEqual({ local: FIVE_HUNDRED, offered: 0n, remote: 0n });
    expect((await payer.getPayment(hash)).status).toBe("Failed");
  });

  it("cancelling a Paid invoice fails; settling a Cancelled one fails", async () => {
    const a = await heldVote("t-cancel-2");
    await a.host.settleInvoice(a.hash, a.preimage);
    await expect(a.host.cancelInvoice(a.hash)).rejects.toThrow("invoice can not be canceled, current status: Paid");

    const b = await heldVote("t-cancel-3");
    await b.host.cancelInvoice(b.hash);
    await expect(b.host.settleInvoice(b.hash, b.preimage)).rejects.toThrow("Invoice is already cancelled");
    await expect(b.host.cancelInvoice(b.hash)).rejects.toThrow("current status: Cancelled");
  });
});
