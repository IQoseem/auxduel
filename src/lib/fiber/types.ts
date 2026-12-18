// JSON shapes of the fnn v0.10.1 RPC methods AuxDuel uses.
// Checked against nervosnetwork/fiber tag v0.10.1:
//   crates/fiber-lib/src/rpc/README.md, crates/fiber-lib/src/rpc/invoice.rs,
//   crates/fiber-json-types/src/invoice.rs, crates/fiber-lib/src/invoice/store.rs
// All u64/u128 quantities are 0x-prefixed hex strings. Amounts are in shannons.
import type { HashAlgorithm, Hex } from "@/lib/hash";

export type { HashAlgorithm, Hex };

export type FiberMode = "live" | "sandbox";
export type Currency = "Fibb" | "Fibt" | "Fibd";
export type CkbInvoiceStatus = "Open" | "Cancelled" | "Expired" | "Received" | "Paid";
export type PaymentStatus = "Created" | "Inflight" | "Success" | "Failed";

export const SANDBOX_LABEL = "Sandbox — simulated Fiber node (fnn v0.10.1 schema)";
export const LIVE_LABEL = "Live — CKB Pudge testnet fnn v0.10.1";

/** jsonrpsee CALL_EXECUTION_FAILED_CODE, used by fnn's rpc_error(). */
export const CALL_EXECUTION_FAILED_CODE = -32000;
export const METHOD_NOT_FOUND_CODE = -32601;
export const INVALID_PARAMS_CODE = -32602;

export interface NodeInfo {
  version: string;
  commit_hash: string;
  /** secp256k1 compressed, hex WITHOUT 0x (v0.10.1 renamed node_id -> pubkey). */
  pubkey: string;
  features: string[];
  node_name: string | null;
  addresses: string[];
  chain_hash: Hex;
  open_channel_auto_accept_min_ckb_funding_amount: Hex;
  auto_accept_channel_ckb_funding_amount: Hex;
  default_funding_lock_script: unknown;
  tlc_expiry_delta: Hex;
  tlc_min_value: Hex;
  tlc_fee_proportional_millionths: Hex;
  channel_count: Hex;
  pending_channel_count: Hex;
  peers_count: Hex;
  udt_cfg_infos: unknown;
}

export interface ChannelState {
  state_name: string;
  state_flags?: unknown;
}

export interface Channel {
  channel_id: Hex;
  is_public: boolean;
  is_acceptor: boolean;
  is_one_way: boolean;
  channel_outpoint: string | null;
  pubkey: string;
  funding_udt_type_script: unknown | null;
  state: ChannelState;
  local_balance: Hex;
  offered_tlc_balance: Hex;
  remote_balance: Hex;
  received_tlc_balance: Hex;
  pending_tlcs: unknown[];
  latest_commitment_transaction_hash: Hex | null;
  created_at: Hex;
  enabled: boolean;
  tlc_expiry_delta: Hex;
  tlc_fee_proportional_millionths: Hex;
  shutdown_transaction_hash: Hex | null;
  failure_detail?: string | null;
}

export interface ListChannelsParams {
  pubkey?: string;
  include_closed?: boolean;
  only_pending?: boolean;
}

/** Externally tagged, snake_case (serde) — e.g. {"description": "..."}, {"expiry_time": "0x258"}. */
export type InvoiceAttribute =
  | { final_htlc_timeout: Hex }
  | { final_htlc_minimum_expiry_delta: Hex }
  | { expiry_time: Hex }
  | { description: string }
  | { fallback_addr: string }
  | { udt_script: string }
  | { payee_public_key: string }
  | { hash_algorithm: HashAlgorithm }
  | { feature: string[] }
  | { payment_secret: string };

export interface CkbInvoice {
  currency: Currency;
  amount: Hex | null;
  signature: string | null;
  data: {
    timestamp: Hex;
    payment_hash: Hex;
    attrs: InvoiceAttribute[];
  };
}

export interface NewInvoiceParams {
  amount: Hex;
  description?: string;
  currency: Currency;
  payment_preimage?: Hex;
  payment_hash?: Hex;
  expiry?: Hex;
  fallback_address?: string;
  final_expiry_delta?: Hex;
  udt_type_script?: unknown;
  hash_algorithm?: HashAlgorithm;
  allow_mpp?: boolean;
  allow_trampoline_routing?: boolean;
}

export interface InvoiceResult {
  invoice_address: string;
  invoice: CkbInvoice;
}

export interface GetInvoiceResult extends InvoiceResult {
  status: CkbInvoiceStatus;
}

export interface InvoiceParams {
  payment_hash: Hex;
}

export interface SettleInvoiceParams {
  payment_hash: Hex;
  payment_preimage: Hex;
}

/** fnn returns an empty object for settle_invoice. */
export type SettleInvoiceResult = Record<string, never>;

export interface SendPaymentParams {
  target_pubkey?: string;
  amount?: Hex;
  payment_hash?: Hex;
  invoice?: string;
  timeout?: Hex;
  max_fee_amount?: Hex;
  dry_run?: boolean;
  [k: string]: unknown;
}

export interface PaymentResult {
  payment_hash: Hex;
  payment_preimage?: Hex | null;
  status: PaymentStatus;
  created_at: Hex;
  last_updated_at: Hex;
  failed_error?: string | null;
  fee: Hex;
  custom_records?: Record<string, string> | null;
  routers: unknown[];
}

export interface GetPaymentParams {
  payment_hash: Hex;
}

/** Error returned by a Fiber node (or the sandbox, which mirrors fnn's messages). */
export class FiberRpcError extends Error {
  constructor(
    public readonly code: number,
    message: string,
    public readonly method: string,
    public readonly data?: unknown,
  ) {
    super(message);
    this.name = "FiberRpcError";
  }
}

/** Transport-level failure (node unreachable, timeout, bad HTTP). Never silently swallowed. */
export class FiberTransportError extends Error {
  constructor(
    message: string,
    public readonly method: string,
  ) {
    super(message);
    this.name = "FiberTransportError";
  }
}
