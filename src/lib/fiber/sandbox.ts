// Zero-Setup Judge Sandbox: a server-side state machine that answers the same JSON-RPC
// method names, params and result shapes as fnn v0.10.1 — clearly labelled as simulated.
//
// What is real here: the cryptography (random 32-byte preimages, SHA-256 / ckb_hash checks,
// "Hash mismatch" on a wrong preimage), the invoice state machine
// (Open -> Received -> Paid | Cancelled, Expired), fnn's error messages for invalid
// transitions, and channel balance bookkeeping (local / offered_tlc / remote).
// What is simulated: there is no peer-to-peer network, no on-chain channel, no signatures.
import { randomBytes } from "node:crypto";
import { fromHexQuantity, hashWith, isHash256, toHexQuantity, type HashAlgorithm, type Hex } from "@/lib/hash";
import {
  CALL_EXECUTION_FAILED_CODE,
  FiberRpcError,
  INVALID_PARAMS_CODE,
  METHOD_NOT_FOUND_CODE,
  type Channel,
  type CkbInvoice,
  type CkbInvoiceStatus,
  type GetInvoiceResult,
  type InvoiceResult,
  type NewInvoiceParams,
  type NodeInfo,
  type PaymentResult,
  type PaymentStatus,
  type SendPaymentParams,
} from "./types";
import type { Transport } from "./client";

const DEFAULT_EXPIRY_SECONDS = 3600;
const ZERO_HASH = `0x${"0".repeat(64)}` as Hex;

interface SandboxInvoice {
  invoice: CkbInvoice;
  address: string;
  status: CkbInvoiceStatus;
  hashAlgorithm: HashAlgorithm;
  /** Only known when the node generated/was given it, or after settle_invoice. Hold invoices: undefined. */
  preimage?: Hex;
  amount: bigint;
  createdAtMs: number;
  expiresAtMs: number;
  /** Which payer channel holds the TLC while status is Received. */
  heldBy?: string;
}

interface SandboxChannel {
  channelId: Hex;
  createdAtMs: number;
  /** Balance on the guest/payer side. */
  payerBalance: bigint;
  /** Balance on the host side. */
  hostBalance: bigint;
  /** TLC amount offered by payer, held by host (hold invoices at Received). */
  inflight: bigint;
}

interface SandboxPayer {
  key: string;
  pubkey: string;
  name: string;
  channel: SandboxChannel;
  payments: Map<string, PaymentResult & { amount: bigint }>;
}

function rpcError(message: string, method: string): FiberRpcError {
  return new FiberRpcError(CALL_EXECUTION_FAILED_CODE, message, method);
}

function fakePubkey(): string {
  // secp256k1 compressed-looking (02/03 prefix + 32 bytes), hex without 0x, like fnn's Pubkey.
  return (Math.random() < 0.5 ? "02" : "03") + randomBytes(32).toString("hex");
}

function nowHex(): Hex {
  return toHexQuantity(Date.now());
}

/** One simulated Fiber "network" per room: a host node plus one payer node per guest. */
export class SandboxNetwork {
  readonly hostPubkey = fakePubkey();
  readonly hostName: string;
  private invoices = new Map<string, SandboxInvoice>();
  private byAddress = new Map<string, string>();
  private payers = new Map<string, SandboxPayer>();

  constructor(readonly label: string) {
    this.hostName = `AuxDuel sandbox host ${label} (simulated)`;
  }

  /** Sandbox-only admin action, the equivalent of an opened + funded channel payer -> host. */
  openPayerChannel(key: string, name: string, fundingShannons: bigint): { pubkey: string; channelId: Hex } {
    const existing = this.payers.get(key);
    if (existing) return { pubkey: existing.pubkey, channelId: existing.channel.channelId };
    const payer: SandboxPayer = {
      key,
      name,
      pubkey: fakePubkey(),
      channel: {
        channelId: `0x${randomBytes(32).toString("hex")}`,
        createdAtMs: Date.now(),
        payerBalance: fundingShannons,
        hostBalance: 0n,
        inflight: 0n,
      },
      payments: new Map(),
    };
    this.payers.set(key, payer);
    return { pubkey: payer.pubkey, channelId: payer.channel.channelId };
  }

  payerBalance(key: string): { local: bigint; offered: bigint; remote: bigint } | null {
    const p = this.payers.get(key);
    if (!p) return null;
    return { local: p.channel.payerBalance, offered: p.channel.inflight, remote: p.channel.hostBalance };
  }

  /** A JSON-RPC transport bound to one simulated node ("host" or a payer key). */
  transport(nodeKey: string): Transport {
    return async (method, params) => {
      // Round-trip through JSON like the wire does, so shapes stay honest.
      const wireParams = JSON.parse(JSON.stringify(params ?? [])) as unknown[];
      const result = this.handle(nodeKey, method, wireParams);
      return JSON.parse(JSON.stringify(result));
    };
  }

  handle(nodeKey: string, method: string, params: unknown[]): unknown {
    const p = (params?.[0] ?? {}) as Record<string, unknown>;
    if (nodeKey === "host") {
      switch (method) {
        case "node_info":
          return this.nodeInfo(this.hostPubkey, this.hostName, this.payers.size);
        case "list_channels":
          return { channels: this.hostChannels(p.pubkey as string | undefined) };
        case "new_invoice":
          return this.newInvoice(p as unknown as NewInvoiceParams);
        case "parse_invoice":
          return { invoice: this.lookupAddress(String(p.invoice), method).invoice };
        case "get_invoice":
          return this.getInvoice(this.hashParam(p, method), method);
        case "cancel_invoice":
          return this.cancelInvoice(this.hashParam(p, method));
        case "settle_invoice":
          return this.settleInvoice(this.hashParam(p, method), this.preimageParam(p, method));
      }
    } else {
      const payer = this.payers.get(nodeKey);
      if (!payer) throw rpcError(`sandbox payer node ${nodeKey} not found`, method);
      switch (method) {
        case "node_info":
          return this.nodeInfo(payer.pubkey, `AuxDuel sandbox payer ${payer.name} (simulated)`, 1);
        case "list_channels":
          return { channels: [this.payerChannel(payer)] };
        case "send_payment":
          return this.sendPayment(payer, p as SendPaymentParams);
        case "get_payment": {
          const pay = payer.payments.get(this.hashParam(p, method));
          if (!pay) throw rpcError("Payment session not found", method);
          return stripAmount(pay);
        }
      }
    }
    throw new FiberRpcError(METHOD_NOT_FOUND_CODE, "Method not found", method);
  }

  // ---------------------------------------------------------------- invoices

  private newInvoice(params: NewInvoiceParams): InvoiceResult {
    const method = "new_invoice";
    if (params.currency !== "Fibt") {
      throw rpcError(`Currency must be Fibt with the chain network`, method);
    }
    if (typeof params.amount !== "string" || !/^0x[0-9a-fA-F]+$/.test(params.amount)) {
      throw new FiberRpcError(INVALID_PARAMS_CODE, "Invalid params: amount must be a 0x-hex u128", method);
    }
    if (params.payment_preimage && params.payment_hash) {
      throw rpcError("Both payment_hash and payment_preimage are set", method);
    }
    const hashAlgorithm: HashAlgorithm = params.hash_algorithm ?? "ckb_hash";
    let preimage: Hex | undefined;
    let paymentHash: Hex;
    if (params.payment_hash) {
      if (!isHash256(params.payment_hash)) {
        throw new FiberRpcError(INVALID_PARAMS_CODE, "Invalid params: payment_hash must be a 32-byte 0x-hex", method);
      }
      paymentHash = params.payment_hash.toLowerCase() as Hex; // hold invoice: preimage unknown to the node
    } else {
      preimage = params.payment_preimage ?? (`0x${randomBytes(32).toString("hex")}` as Hex);
      paymentHash = hashWith(hashAlgorithm, preimage);
    }
    if (this.invoices.has(paymentHash)) throw rpcError("invoice already exists", method);

    const amount = fromHexQuantity(params.amount);
    const expirySeconds = params.expiry ? Number(fromHexQuantity(params.expiry)) : DEFAULT_EXPIRY_SECONDS;
    const createdAtMs = Date.now();
    const attrs: CkbInvoice["data"]["attrs"] = [];
    if (params.description) attrs.push({ description: params.description });
    attrs.push({ expiry_time: toHexQuantity(expirySeconds) });
    attrs.push({ final_htlc_minimum_expiry_delta: toHexQuantity(16 * 60 * 60 * 1000) });
    if (params.hash_algorithm) attrs.push({ hash_algorithm: params.hash_algorithm });
    attrs.push({ payee_public_key: this.hostPubkey });

    const invoice: CkbInvoice = {
      currency: "Fibt",
      amount: toHexQuantity(amount),
      signature: null, // the sandbox does not sign invoices
      data: { timestamp: toHexQuantity(createdAtMs), payment_hash: paymentHash, attrs },
    };
    // Not a real bech32m invoice: the "sandbox" marker makes that obvious to anyone reading it.
    const address = `fibt${amount.toString()}sandbox1${paymentHash.slice(2)}`;
    this.invoices.set(paymentHash, {
      invoice,
      address,
      status: "Open",
      hashAlgorithm,
      preimage,
      amount,
      createdAtMs,
      expiresAtMs: createdAtMs + expirySeconds * 1000,
    });
    this.byAddress.set(address, paymentHash);
    return { invoice_address: address, invoice };
  }

  private effectiveStatus(inv: SandboxInvoice): CkbInvoiceStatus {
    return inv.status === "Open" && Date.now() > inv.expiresAtMs ? "Expired" : inv.status;
  }

  private getInvoice(hash: Hex, method: string): GetInvoiceResult {
    const inv = this.invoices.get(hash);
    if (!inv) throw rpcError("invoice not found", method);
    return { invoice_address: inv.address, invoice: inv.invoice, status: this.effectiveStatus(inv) };
  }

  /** Mirrors fnn NetworkActorState::settle_invoice: hash check first, then status checks. */
  private settleInvoice(hash: Hex, preimage: Hex): Record<string, never> {
    const method = "settle_invoice";
    const inv = this.invoices.get(hash);
    if (!inv) throw rpcError("Invoice not found", method);
    if (hashWith(inv.hashAlgorithm, preimage) !== hash) throw rpcError("Hash mismatch", method);
    const status = this.effectiveStatus(inv);
    switch (status) {
      case "Received":
        break;
      case "Open":
        throw rpcError("Invoice is still open", method);
      case "Cancelled":
        throw rpcError("Invoice is already cancelled", method);
      case "Expired":
        throw rpcError("Invoice is already expired", method);
      case "Paid":
        throw rpcError("Invoice is already paid", method);
    }
    inv.preimage = preimage;
    inv.status = "Paid";
    // The held TLC is fulfilled: the amount moves from payer's offered TLC to the host side.
    const payer = inv.heldBy ? this.payers.get(inv.heldBy) : undefined;
    if (payer) {
      payer.channel.inflight -= inv.amount;
      payer.channel.hostBalance += inv.amount;
      const pay = payer.payments.get(hash);
      if (pay) {
        pay.status = "Success";
        pay.payment_preimage = preimage;
        pay.last_updated_at = nowHex();
      }
    }
    return {};
  }

  /** Mirrors fnn NetworkActorState::cancel_invoice. */
  private cancelInvoice(hash: Hex): GetInvoiceResult {
    const method = "cancel_invoice";
    const inv = this.invoices.get(hash);
    if (!inv) throw rpcError("invoice not found", method);
    const status = this.effectiveStatus(inv);
    if (status === "Paid") throw rpcError("invoice can not be canceled, current status: Paid", method);
    if (status === "Cancelled") throw rpcError("invoice can not be canceled, current status: Cancelled", method);
    if (status === "Received" && inv.preimage) {
      throw rpcError("invoice can not be canceled because payment preimage already exists", method);
    }
    const wasHeld = status === "Received";
    inv.status = "Cancelled";
    if (wasHeld && inv.heldBy) {
      // The held TLC is failed back: the payer gets every shannon back, no fee.
      const payer = this.payers.get(inv.heldBy);
      if (payer) {
        payer.channel.inflight -= inv.amount;
        payer.channel.payerBalance += inv.amount;
        const pay = payer.payments.get(hash);
        if (pay) {
          pay.status = "Failed";
          pay.failed_error = "IncorrectOrUnknownPaymentDetails";
          pay.last_updated_at = nowHex();
        }
      }
    }
    return { invoice_address: inv.address, invoice: inv.invoice, status: inv.status };
  }

  // ---------------------------------------------------------------- payments

  private sendPayment(payer: SandboxPayer, params: SendPaymentParams): PaymentResult {
    const method = "send_payment";
    if (!params.invoice) throw rpcError("sandbox send_payment needs an invoice", method);
    const inv = this.lookupAddress(params.invoice, method);
    const hash = inv.invoice.data.payment_hash;
    if (payer.payments.has(hash)) throw rpcError("Payment session already exists", method);
    const status = this.effectiveStatus(inv);
    if (status !== "Open") {
      throw rpcError(`Send payment error: invoice is ${status.toLowerCase()}`, method);
    }
    const amount = params.amount ? fromHexQuantity(params.amount) : inv.amount;
    if (amount !== inv.amount) throw rpcError("Send payment error: amount does not match invoice", method);
    if (payer.channel.payerBalance < amount) {
      throw rpcError("Send payment error: Failed to build route, insufficient balance", method);
    }
    // TLC offered and accepted by the host. A hold invoice parks at Received (preimage unknown).
    payer.channel.payerBalance -= amount;
    payer.channel.inflight += amount;
    inv.heldBy = payer.key;
    let paymentStatus: PaymentStatus = "Inflight";
    let preimage: Hex | null = null;
    if (inv.preimage) {
      // Regular invoice: the node knows the preimage and settles at once.
      inv.status = "Paid";
      payer.channel.inflight -= amount;
      payer.channel.hostBalance += amount;
      paymentStatus = "Success";
      preimage = inv.preimage;
    } else {
      inv.status = "Received";
    }
    const now = nowHex();
    const pay = {
      payment_hash: hash,
      payment_preimage: preimage,
      status: paymentStatus,
      created_at: now,
      last_updated_at: now,
      failed_error: null,
      fee: "0x0" as Hex, // direct channel to the payee: no routing fee
      custom_records: null,
      routers: [],
      amount,
    };
    payer.payments.set(hash, pay);
    return stripAmount(pay);
  }

  // ---------------------------------------------------------------- channels / info

  private hostChannels(filterPubkey?: string): Channel[] {
    return [...this.payers.values()]
      .filter((p) => !filterPubkey || p.pubkey === filterPubkey)
      .map((p) =>
        this.channelJson(p.channel, {
          pubkey: p.pubkey,
          isAcceptor: true,
          local: p.channel.hostBalance,
          remote: p.channel.payerBalance,
          offered: 0n,
          received: p.channel.inflight,
        }),
      );
  }

  private payerChannel(p: SandboxPayer): Channel {
    return this.channelJson(p.channel, {
      pubkey: this.hostPubkey,
      isAcceptor: false,
      local: p.channel.payerBalance,
      remote: p.channel.hostBalance,
      offered: p.channel.inflight,
      received: 0n,
    });
  }

  private channelJson(
    c: SandboxChannel,
    v: { pubkey: string; isAcceptor: boolean; local: bigint; remote: bigint; offered: bigint; received: bigint },
  ): Channel {
    return {
      channel_id: c.channelId,
      is_public: false,
      is_acceptor: v.isAcceptor,
      is_one_way: false,
      channel_outpoint: null, // no on-chain funding in the sandbox
      pubkey: v.pubkey,
      funding_udt_type_script: null,
      state: { state_name: "ChannelReady" },
      local_balance: toHexQuantity(v.local),
      offered_tlc_balance: toHexQuantity(v.offered),
      remote_balance: toHexQuantity(v.remote),
      received_tlc_balance: toHexQuantity(v.received),
      pending_tlcs: [],
      latest_commitment_transaction_hash: null,
      created_at: toHexQuantity(c.createdAtMs),
      enabled: true,
      tlc_expiry_delta: toHexQuantity(24 * 60 * 60 * 1000),
      tlc_fee_proportional_millionths: toHexQuantity(1000),
      shutdown_transaction_hash: null,
      failure_detail: null,
    };
  }

  private nodeInfo(pubkey: string, name: string, channels: number): NodeInfo {
    return {
      version: "0.10.1-sandbox",
      commit_hash: "sandbox",
      pubkey,
      features: [],
      node_name: name,
      addresses: [],
      chain_hash: ZERO_HASH,
      open_channel_auto_accept_min_ckb_funding_amount: toHexQuantity(500n * 100_000_000n),
      auto_accept_channel_ckb_funding_amount: toHexQuantity(0),
      default_funding_lock_script: null,
      tlc_expiry_delta: toHexQuantity(24 * 60 * 60 * 1000),
      tlc_min_value: toHexQuantity(0),
      tlc_fee_proportional_millionths: toHexQuantity(1000),
      channel_count: toHexQuantity(channels),
      pending_channel_count: toHexQuantity(0),
      peers_count: toHexQuantity(channels),
      udt_cfg_infos: [],
    };
  }

  // ---------------------------------------------------------------- helpers

  private lookupAddress(address: string, method: string): SandboxInvoice {
    const hash = this.byAddress.get(address);
    const inv = hash ? this.invoices.get(hash) : undefined;
    if (!inv) throw rpcError("Failed to parse invoice: unknown invoice for this sandbox network", method);
    return inv;
  }

  private hashParam(p: Record<string, unknown>, method: string): Hex {
    const h = p.payment_hash;
    if (!isHash256(h)) {
      throw new FiberRpcError(INVALID_PARAMS_CODE, "Invalid params: payment_hash must be a 32-byte 0x-hex", method);
    }
    return h.toLowerCase() as Hex;
  }

  private preimageParam(p: Record<string, unknown>, method: string): Hex {
    const h = p.payment_preimage;
    if (!isHash256(h)) {
      throw new FiberRpcError(INVALID_PARAMS_CODE, "Invalid params: payment_preimage must be a 32-byte 0x-hex", method);
    }
    return h.toLowerCase() as Hex;
  }
}

function stripAmount<T extends { amount: bigint }>(p: T): Omit<T, "amount"> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { amount, ...rest } = p;
  return rest;
}
