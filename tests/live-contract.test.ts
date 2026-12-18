import { afterEach, describe, expect, it } from "vitest";
import { getModeStatus } from "@/lib/fiber";
import { FiberClient, pollUntil } from "@/lib/fiber/client";
import { newPreimage, sha256OfPreimage } from "@/lib/fiber/crypto";
import { httpTransport, readLiveConfig } from "@/lib/fiber/live";
import { SandboxNetwork } from "@/lib/fiber/sandbox";
import { FiberRpcError, FiberTransportError, LIVE_LABEL, SANDBOX_LABEL } from "@/lib/fiber/types";
import { ckbToShannons } from "@/lib/hash";

/**
 * A fake fnn HTTP endpoint backed by the sandbox state machine, so the *live* HTTP client code path
 * (JSON-RPC 2.0 envelopes, auth header, error mapping) is tested on every run, without a node.
 */
function fakeFnn(net: SandboxNetwork, seen: { body: Record<string, unknown>; headers: Record<string, string> }[]) {
  return (async (url: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    seen.push({ body, headers: init?.headers as Record<string, string> });
    const nodeKey = new URL(String(url)).pathname.split("/").pop()!;
    try {
      const result = net.handle(nodeKey, body.method, body.params);
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: JSON.parse(JSON.stringify(result)) }));
    } catch (e) {
      const err = e as FiberRpcError;
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, error: { code: err.code, message: err.message } }));
    }
  }) as typeof fetch;
}

describe("live HTTP client contract (against a fake fnn endpoint)", () => {
  const net = new SandboxNetwork("contract");
  net.openPayerChannel("payer1", "Payer", ckbToShannons(500));
  const seen: { body: Record<string, unknown>; headers: Record<string, string> }[] = [];
  const fetchImpl = fakeFnn(net, seen);
  const host = new FiberClient({
    transport: httpTransport({ url: "http://fnn.test:8227/host", token: "biscuit-token", fetchImpl }),
    mode: "live",
    node: "host",
    scope: "t-contract",
  });
  const payer = new FiberClient({
    transport: httpTransport({ url: "http://fnn.test:8227/payer1", fetchImpl }),
    mode: "live",
    node: "payer",
    scope: "t-contract",
  });

  it("sends JSON-RPC 2.0 envelopes with positional params and a Bearer token", async () => {
    await host.nodeInfo();
    await host.listChannels();
    const [ni, lc] = seen.slice(-2);
    expect(ni.body).toMatchObject({ jsonrpc: "2.0", method: "node_info", params: [] });
    expect(typeof ni.body.id).toBe("number");
    expect(lc.body).toMatchObject({ method: "list_channels", params: [{}] });
    expect(ni.headers.authorization).toBe("Bearer biscuit-token");
    expect(ni.headers["content-type"]).toBe("application/json");
  });

  it("hold -> settle and hold -> cancel work end to end through the HTTP client", async () => {
    const pre = newPreimage();
    const hash = sha256OfPreimage(pre);
    const inv = await host.newHoldInvoice({ amountShannons: ckbToShannons(10), paymentHash: hash, description: "c", expirySeconds: 600 });
    const req = seen.at(-1)!.body as { params: Record<string, unknown>[] };
    expect(req.params[0]).toEqual({
      amount: "0x3b9aca00",
      currency: "Fibt",
      description: "c",
      expiry: "0x258",
      payment_hash: hash,
      hash_algorithm: "sha256",
    });
    await payer.sendPayment({ invoice: inv.invoice_address });
    expect((await host.getInvoice(hash)).status).toBe("Received");
    await expect(host.settleInvoice(hash, pre)).resolves.toEqual({});
    expect((await host.getInvoice(hash)).status).toBe("Paid");

    const pre2 = newPreimage();
    const hash2 = sha256OfPreimage(pre2);
    const inv2 = await host.newHoldInvoice({ amountShannons: ckbToShannons(10), paymentHash: hash2, description: "c", expirySeconds: 600 });
    await payer.sendPayment({ invoice: inv2.invoice_address });
    expect((await host.cancelInvoice(hash2)).status).toBe("Cancelled");
  });

  it("maps a JSON-RPC error object to FiberRpcError with fnn's code and message", async () => {
    const err = await host.settleInvoice(sha256OfPreimage(newPreimage()), newPreimage()).catch((e) => e);
    expect(err).toBeInstanceOf(FiberRpcError);
    expect(err.code).toBe(-32000);
    expect(err.message).toBe("Invoice not found");
  });

  it("an unreachable node is a FiberTransportError that names only the host, never the full URL", async () => {
    const dead = new FiberClient({
      transport: httpTransport({ url: "http://127.0.0.1:1/secret-path?token=abc", timeoutMs: 2000 }),
      mode: "live",
      node: "host",
      scope: "t-contract",
    });
    const err = await dead.nodeInfo().catch((e) => e);
    expect(err).toBeInstanceOf(FiberTransportError);
    expect(err.message).toContain("127.0.0.1:1");
    expect(err.message).not.toContain("secret-path");
    expect(err.message).not.toContain("token=abc");
  });
});

describe("mode selection (FIBER_MODE=auto|live|sandbox)", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("auto without FIBER_RPC_URL -> labelled sandbox", async () => {
    delete process.env.FIBER_RPC_URL;
    process.env.FIBER_MODE = "auto";
    const s = await getModeStatus(true);
    expect(s.mode).toBe("sandbox");
    expect(s.label).toBe(SANDBOX_LABEL);
  });

  it("auto with an unreachable node -> sandbox, and says why", async () => {
    process.env.FIBER_MODE = "auto";
    process.env.FIBER_RPC_URL = "http://127.0.0.1:1";
    process.env.FIBER_PAYER_RPC_URLS = "http://127.0.0.1:2";
    const s = await getModeStatus(true);
    expect(s.mode).toBe("sandbox");
    expect(s.reason).toMatch(/did not answer node_info/);
  });

  it("FIBER_MODE=live never falls back: it reports live + unhealthy instead", async () => {
    process.env.FIBER_MODE = "live";
    process.env.FIBER_RPC_URL = "http://127.0.0.1:1";
    const s = await getModeStatus(true);
    expect(s.mode).toBe("live");
    expect(s.label).toBe(LIVE_LABEL);
    expect(s.healthy).toBe(false);
  });

  it("FIBER_MODE=sandbox wins even if a node is configured", async () => {
    process.env.FIBER_MODE = "sandbox";
    process.env.FIBER_RPC_URL = "http://127.0.0.1:1";
    expect((await getModeStatus(true)).mode).toBe("sandbox");
  });
});

// ---- Optional: the same flow against a REAL fnn v0.10.1 node (skipped unless configured).
const live = readLiveConfig();
describe.skipIf(!live || live.payerUrls.length === 0)("real fnn node (FIBER_RPC_URL + FIBER_PAYER_RPC_URLS)", () => {
  const host = live
    ? new FiberClient({ transport: httpTransport({ url: live.hostUrl, token: live.hostToken }), mode: "live", node: "host", scope: "t-real" })
    : (null as unknown as FiberClient);
  const payer = live
    ? new FiberClient({
        transport: httpTransport({ url: live.payerUrls[0], token: live.payerTokens[0] }),
        mode: "live",
        node: "payer",
        scope: "t-real",
      })
    : (null as unknown as FiberClient);
  const ONE_CKB = ckbToShannons(1);

  async function heldOnRealNode() {
    const pre = newPreimage();
    const hash = sha256OfPreimage(pre);
    const inv = await host.newHoldInvoice({ amountShannons: ONE_CKB, paymentHash: hash, description: "AuxDuel live contract test", expirySeconds: 600 });
    await payer.sendPayment({ invoice: inv.invoice_address });
    const got = await pollUntil(() => host.getInvoice(hash), (r) => r.status !== "Open", { timeoutMs: 30_000 });
    expect(got.status).toBe("Received");
    return { pre, hash };
  }

  it("hold -> settle -> Paid", async () => {
    const { pre, hash } = await heldOnRealNode();
    await host.settleInvoice(hash, pre);
    const done = await pollUntil(() => host.getInvoice(hash), (r) => r.status === "Paid", { timeoutMs: 30_000 });
    expect(done.status).toBe("Paid");
  }, 90_000);

  it("hold -> cancel -> Cancelled, payer payment Failed", async () => {
    const { hash } = await heldOnRealNode();
    expect((await host.cancelInvoice(hash)).status).toBe("Cancelled");
    const pay = await pollUntil(() => payer.getPayment(hash), (p) => p.status === "Failed", { timeoutMs: 30_000 });
    expect(pay.status).toBe("Failed");
  }, 90_000);
});
