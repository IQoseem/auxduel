// FiberClient: one typed client for both modes. Only the transport differs:
//   live    -> HTTP JSON-RPC 2.0 to a real fnn v0.10.1 node (live.ts)
//   sandbox -> the in-process simulated node (sandbox.ts), same method names / params / results
// Every call is written to the RPC log that powers the Fiber Protocol Inspector.
import { toHexQuantity, type Hex } from "@/lib/hash";
import { logEntry } from "./rpcLog";
import {
  FiberRpcError,
  FiberTransportError,
  type Channel,
  type Currency,
  type FiberMode,
  type GetInvoiceResult,
  type InvoiceResult,
  type ListChannelsParams,
  type NewInvoiceParams,
  type NodeInfo,
  type PaymentResult,
  type SendPaymentParams,
  type SettleInvoiceResult,
} from "./types";

/** A JSON-RPC 2.0 transport: (method, positional params) -> result, or throws FiberRpcError/FiberTransportError. */
export type Transport = (method: string, params: unknown[]) => Promise<unknown>;

export interface FiberClientOptions {
  transport: Transport;
  mode: FiberMode;
  /** Label shown in the inspector, e.g. "host" or "payer:NeonLynx". */
  node: string;
  /** Log scope: a room id, or "global". */
  scope: string;
  currency?: Currency;
}

export interface NewHoldInvoiceInput {
  amountShannons: bigint;
  paymentHash: Hex;
  description: string;
  expirySeconds: number;
}

export class FiberClient {
  readonly mode: FiberMode;
  readonly node: string;
  readonly scope: string;
  readonly currency: Currency;
  private readonly transport: Transport;

  constructor(opts: FiberClientOptions) {
    this.transport = opts.transport;
    this.mode = opts.mode;
    this.node = opts.node;
    this.scope = opts.scope;
    this.currency = opts.currency ?? "Fibt";
  }

  /** Same client, different inspector label/scope. */
  withLabel(node: string, scope = this.scope): FiberClient {
    return new FiberClient({ transport: this.transport, mode: this.mode, node, scope, currency: this.currency });
  }

  async call<T>(method: string, params: unknown[], meta: { paymentHash?: string } = {}): Promise<T> {
    const started = performance.now();
    const paymentHash =
      meta.paymentHash ?? (params[0] as { payment_hash?: string } | undefined)?.payment_hash ?? undefined;
    try {
      const result = (await this.transport(method, params)) as T;
      const latencyMs = round2(performance.now() - started);
      logEntry(this.scope, {
        mode: this.mode,
        kind: "rpc",
        node: this.node,
        method,
        params,
        result,
        latencyMs,
        ok: true,
        paymentHash: paymentHash ?? extractHash(result),
      });
      return result;
    } catch (err) {
      const latencyMs = round2(performance.now() - started);
      const e =
        err instanceof FiberRpcError
          ? { code: err.code, message: err.message }
          : { code: -1, message: err instanceof Error ? err.message : String(err) };
      logEntry(this.scope, {
        mode: this.mode,
        kind: "rpc",
        node: this.node,
        method,
        // A failed call never reveals a preimage: it only becomes public when settle_invoice succeeds.
        params: hidePreimages(params),
        error: e,
        latencyMs,
        ok: false,
        paymentHash,
      });
      if (err instanceof FiberRpcError || err instanceof FiberTransportError) throw err;
      throw new FiberTransportError(e.message, method);
    }
  }

  nodeInfo() {
    return this.call<NodeInfo>("node_info", []);
  }


  listChannels(params: ListChannelsParams = {}) {
    return this.call<{ channels: Channel[] }>("list_channels", [params]);
  }

  /**
   * Hold invoice: payment_hash only, no preimage, hash_algorithm "sha256".
   * The node cannot settle it by itself; the payment stops at `Received` until we call
   * settle_invoice (winner) or cancel_invoice (loser).
   */
  newHoldInvoice(input: NewHoldInvoiceInput) {
    const params: NewInvoiceParams = {
      amount: toHexQuantity(input.amountShannons),
      currency: this.currency,
      description: input.description,
      expiry: toHexQuantity(input.expirySeconds),
      payment_hash: input.paymentHash,
      hash_algorithm: "sha256",
    };
    return this.call<InvoiceResult>("new_invoice", [params], { paymentHash: input.paymentHash });
  }

  /** Raw new_invoice, used by tests to prove the ckb_hash default gotcha. */
  newInvoiceRaw(params: NewInvoiceParams) {
    return this.call<InvoiceResult>("new_invoice", [params]);
  }

  getInvoice(paymentHash: Hex) {
    return this.call<GetInvoiceResult>("get_invoice", [{ payment_hash: paymentHash }]);
  }

  settleInvoice(paymentHash: Hex, paymentPreimage: Hex) {
    return this.call<SettleInvoiceResult>("settle_invoice", [
      { payment_hash: paymentHash, payment_preimage: paymentPreimage },
    ]);
  }

  cancelInvoice(paymentHash: Hex) {
    return this.call<GetInvoiceResult>("cancel_invoice", [{ payment_hash: paymentHash }]);
  }

  sendPayment(params: SendPaymentParams, paymentHash?: Hex) {
    return this.call<PaymentResult>("send_payment", [params], { paymentHash });
  }

  getPayment(paymentHash: Hex) {
    return this.call<PaymentResult>("get_payment", [{ payment_hash: paymentHash }]);
  }
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function extractHash(result: unknown): string | undefined {
  if (!result || typeof result !== "object") return undefined;
  const r = result as { payment_hash?: string; invoice?: { data?: { payment_hash?: string } } };
  return r.payment_hash ?? r.invoice?.data?.payment_hash;
}

/** Poll until `check` returns a value or the deadline passes. */
export async function pollUntil<T>(
  fn: () => Promise<T>,
  done: (v: T) => boolean,
  { timeoutMs = 15000, intervalMs = 250 }: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last = await fn();
  while (!done(last)) {
    if (Date.now() > deadline) return last;
    await new Promise((r) => setTimeout(r, intervalMs));
    last = await fn();
  }
  return last;
}

export const HIDDEN_PREIMAGE = "(hidden: the call failed, so the preimage was not revealed)";

/** Copy of the params with every payment_preimage replaced, for logging failed calls. */
export function hidePreimages(params: unknown[]): unknown[] {
  return params.map((p) =>
    p && typeof p === "object" && "payment_preimage" in (p as Record<string, unknown>)
      ? { ...(p as Record<string, unknown>), payment_preimage: HIDDEN_PREIMAGE }
      : p,
  );
}
