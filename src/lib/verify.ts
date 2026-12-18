// Receipt verification, isomorphic: the server uses it in /api/verify and the browser re-runs it
// locally on /verify, so nobody has to trust the server's word for the sha256 check.
import { isHash256, sha256Hex, type Hex } from "./hash";

export interface ReceiptLike {
  app?: string;
  mode?: string;
  payment_hash?: string | null;
  hash_algorithm?: string | null;
  outcome?: string | null;
  final_status?: string | null;
  preimage?: string | null;
  cancel_proof?: { rpc?: string; status?: string; at?: string } | null;
  payer_payment?: { rpc?: string; status?: string; at?: string } | null;
}

export interface VerifyCheck {
  label: string;
  ok: boolean;
  detail?: string;
}

export interface VerifyResult {
  valid: boolean;
  kind: "winner" | "loser" | "pending" | "unknown";
  computedHash: Hex | null;
  checks: VerifyCheck[];
  /**
   * A cancellation reveals no secret, so a receipt alone can't prove it: offline it is only
   * structurally consistent, and the node's get_invoice status is what confirms it.
   */
  needsNode: boolean;
  /** One plain line to show above the checks. */
  headline: string;
}

export const OFFLINE_CANCEL_HEADLINE = "Structurally consistent — node verification required";

const SETTLED_OUTCOMES = new Set(["settled"]);
const RETURNED_OUTCOMES = new Set(["returned", "cancelled"]);

export function verifyReceipt(r: ReceiptLike): VerifyResult {
  const checks: VerifyCheck[] = [];
  const hash = r.payment_hash ?? "";
  const hashOk = isHash256(hash);
  checks.push({ label: "payment_hash is a 32-byte hex value", ok: hashOk });
  if (r.hash_algorithm && r.hash_algorithm !== "sha256") {
    checks.push({ label: "hold invoice used hash_algorithm sha256", ok: false, detail: `got ${r.hash_algorithm}` });
  }
  const outcome = r.outcome ?? null;
  const status = r.final_status ?? null;
  // Decide what the receipt claims. The outcome field wins; the status is only used when it's missing.
  const claimsSettled = outcome ? SETTLED_OUTCOMES.has(outcome) : status === "Paid";
  const claimsReturned = outcome ? RETURNED_OUTCOMES.has(outcome) : status === "Cancelled";

  if (claimsSettled) {
    checks.push({
      label: "settled receipt has invoice status Paid",
      ok: status === "Paid",
      detail: status === "Paid" ? undefined : `status is ${status ?? "missing"}: a settled vote must be Paid`,
    });
    const pre = r.preimage ?? "";
    const preOk = isHash256(pre);
    checks.push({ label: "winner receipt carries the revealed 32-byte preimage", ok: preOk });
    let computed: Hex | null = null;
    if (preOk) {
      computed = sha256Hex(pre);
      checks.push({
        label: "sha256(preimage) = payment_hash",
        ok: hashOk && computed === hash.toLowerCase(),
        detail: computed,
      });
    }
    if (r.cancel_proof) {
      checks.push({ label: "a settled vote has no cancellation record", ok: false, detail: "receipt also claims cancel_invoice" });
    }
    if (r.payer_payment) {
      checks.push({ label: "payer side: get_payment = Success (the held payment reached the host)", ok: r.payer_payment.status === "Success" });
    }
    const valid = checks.every((c) => c.ok);
    return {
      valid,
      kind: "winner",
      computedHash: computed,
      checks,
      needsNode: false,
      headline: valid ? "Valid: sha256(preimage) = payment_hash" : "Not valid",
    };
  }

  if (claimsReturned) {
    checks.push({
      label: "returned receipt has invoice status Cancelled",
      ok: status === "Cancelled",
      detail: status === "Cancelled" ? undefined : `status is ${status ?? "missing"}: a returned vote must be Cancelled`,
    });
    // A cancelled hold never revealed a preimage. Its proof is the Cancelled status plus the recorded
    // cancel_invoice call, read back from the node by /api/verify.
    checks.push({
      label: "no preimage was ever revealed (the hold was cancelled, not settled)",
      ok: !r.preimage,
    });
    checks.push({
      label: "cancel_invoice recorded with status Cancelled",
      ok: r.cancel_proof?.rpc === "cancel_invoice" && r.cancel_proof?.status === "Cancelled",
    });
    if (r.payer_payment) {
      checks.push({ label: "payer side: get_payment = Failed (the hold failed back, nothing left the guest)", ok: r.payer_payment.status === "Failed" });
    }
    const valid = checks.every((c) => c.ok);
    return {
      valid,
      kind: "loser",
      computedHash: null,
      checks,
      needsNode: true,
      headline: valid ? OFFLINE_CANCEL_HEADLINE : "Not valid",
    };
  }

  if (outcome === "held" || (!outcome && status === "Received")) {
    checks.push({ label: "vote is still held — the round has not resolved yet", ok: true });
    return { valid: hashOk, kind: "pending", computedHash: null, checks, needsNode: true, headline: "Still held: the round hasn't ended" };
  }
  checks.push({
    label: "receipt has a final outcome",
    ok: false,
    detail: outcome || status ? `outcome ${outcome ?? "missing"}, status ${status ?? "missing"}` : undefined,
  });
  return { valid: false, kind: "unknown", computedHash: null, checks, needsNode: false, headline: "Not valid" };
}

/** Check a preimage someone pasted against a payment hash. */
export function checkPreimage(paymentHash: string, preimage: string): VerifyCheck {
  if (!isHash256(preimage)) return { label: "pasted preimage is a 32-byte hex value", ok: false };
  const computed = sha256Hex(preimage);
  return { label: "sha256(pasted preimage) = payment_hash", ok: computed === paymentHash.toLowerCase(), detail: computed };
}
