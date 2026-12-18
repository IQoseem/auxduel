import { describe, expect, it } from "vitest";
import { createSandboxRoomFiber } from "@/lib/fiber";
import { newPreimage, sha256OfPreimage } from "@/lib/fiber/crypto";
import { getLog } from "@/lib/fiber/rpcLog";
import { FiberRpcError } from "@/lib/fiber/types";
import { ckbHashHex, ckbToShannons, fromHexQuantity, sha256Hex } from "@/lib/hash";

const TEN_CKB = ckbToShannons(10);

function setup(scope: string) {
  const fiber = createSandboxRoomFiber(scope);
  fiber.registerGuest("g1", "NeonLynx", ckbToShannons(500));
  const payer = fiber.payerFor("g1", "NeonLynx");
  return { fiber, host: fiber.host, payer };
}

describe("hold invoice creation", () => {
  it("10 CKB is 0x3b9aca00 shannons", () => {
    expect(`0x${TEN_CKB.toString(16)}`).toBe("0x3b9aca00");
  });

  it("payment_hash === sha256(preimage) (Node crypto and the browser hasher agree)", () => {
    const pre = newPreimage();
    expect(pre).toMatch(/^0x[0-9a-f]{64}$/);
    expect(sha256OfPreimage(pre)).toBe(sha256Hex(pre));
  });

  it("new_invoice with payment_hash + hash_algorithm sha256 -> Open, then Received after payment", async () => {
    const { host, payer, fiber } = setup("t-hold-1");
    const preimage = newPreimage();
    const paymentHash = sha256OfPreimage(preimage);

    const created = await host.newHoldInvoice({
      amountShannons: TEN_CKB,
      paymentHash,
      description: "AuxDuel room T1 round 1: back Song A",
      expirySeconds: 600,
    });
    expect(created.invoice.data.payment_hash).toBe(paymentHash);
    expect(created.invoice.amount).toBe("0x3b9aca00");
    expect(created.invoice.currency).toBe("Fibt");
    expect(created.invoice.data.attrs).toContainEqual({ hash_algorithm: "sha256" });
    expect(created.invoice.data.attrs).toContainEqual({ expiry_time: "0x258" });
    expect((await host.getInvoice(paymentHash)).status).toBe("Open");

    // What actually went over the "wire": a hold invoice, no preimage, sha256.
    const rpc = getLog("t-hold-1").find((e) => e.method === "new_invoice")!;
    const params = (rpc.params as Record<string, unknown>[])[0];
    expect(params).toMatchObject({ amount: "0x3b9aca00", currency: "Fibt", hash_algorithm: "sha256", payment_hash: paymentHash });
    expect(params).not.toHaveProperty("payment_preimage");

    const pay = await payer.sendPayment({ invoice: created.invoice_address }, paymentHash);
    expect(pay.status).toBe("Inflight");
    expect((await host.getInvoice(paymentHash)).status).toBe("Received");

    // Money is locked in the channel, but nobody has it yet.
    const [ch] = (await payer.listChannels()).channels;
    expect(fromHexQuantity(ch.local_balance)).toBe(ckbToShannons(490));
    expect(fromHexQuantity(ch.offered_tlc_balance)).toBe(TEN_CKB);
    expect(fromHexQuantity(ch.remote_balance)).toBe(0n);
    expect(fiber.sandbox!.payerBalance("g1")).toEqual({ local: ckbToShannons(490), offered: TEN_CKB, remote: 0n });
  });

  it("models fnn's hash gotcha: without hash_algorithm the node uses ckb_hash, so a sha256 preimage fails", async () => {
    const { host, payer } = setup("t-hold-2");
    const preimage = newPreimage();
    const sha = sha256OfPreimage(preimage);
    const inv = await host.newInvoiceRaw({ amount: "0x3b9aca00", currency: "Fibt", payment_hash: sha });
    await payer.sendPayment({ invoice: inv.invoice_address });
    await expect(host.settleInvoice(sha, preimage)).rejects.toThrow("Hash mismatch");

    // With ckb_hash as the payment hash, the same preimage settles.
    const pre2 = newPreimage();
    const ckb = ckbHashHex(pre2);
    const inv2 = await host.newInvoiceRaw({ amount: "0x3b9aca00", currency: "Fibt", payment_hash: ckb });
    await payer.sendPayment({ invoice: inv2.invoice_address });
    await expect(host.settleInvoice(ckb, pre2)).resolves.toEqual({});
  });

  it("refuses a currency other than Fibt and duplicate payment hashes", async () => {
    const { host } = setup("t-hold-3");
    const h = sha256OfPreimage(newPreimage());
    await expect(host.newInvoiceRaw({ amount: "0x1", currency: "Fibb", payment_hash: h })).rejects.toThrow(
      "Currency must be Fibt",
    );
    await host.newInvoiceRaw({ amount: "0x1", currency: "Fibt", payment_hash: h, hash_algorithm: "sha256" });
    const dup = host.newInvoiceRaw({ amount: "0x1", currency: "Fibt", payment_hash: h, hash_algorithm: "sha256" });
    await expect(dup).rejects.toBeInstanceOf(FiberRpcError);
    await expect(dup).rejects.toThrow("invoice already exists");
  });
});
