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
}

export function verifyReceipt(r: ReceiptLike): VerifyResult {
  const checks: VerifyCheck[] = [];
  const hash = r.payment_hash ?? "";
  const hashOk = isHash256(hash);
  checks.push({ label: "payment_hash is a 32-byte hex value", ok: hashOk });
  if (r.hash_algorithm && r.hash_algorithm !== "sha256") {
    checks.push({ label: "hold invoice used hash_algorithm sha256", ok: false, detail: `got ${r.hash_algorithm}` });
  }
  const settled = r.outcome === "settled" || r.final_status === "Paid";
  const returned = r.outcome === "returned" || r.final_status === "Cancelled";

  if (settled) {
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
    if (r.payer_payment) {
      checks.push({ label: "payer side: get_payment = Success (the held payment reached the host)", ok: r.payer_payment.status === "Success" });
    }
    return { valid: checks.every((c) => c.ok), kind: "winner", computedHash: computed, checks };
  }

  if (returned) {
    // A cancelled hold never revealed a preimage. Its proof is the Cancelled status plus the recorded
    // cancel_invoice call (read back from the node by /api/verify).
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
    return { valid: checks.every((c) => c.ok), kind: "loser", computedHash: null, checks };
  }

  if (r.outcome === "held" || r.final_status === "Received") {
    checks.push({ label: "vote is still held — the round has not resolved yet", ok: true });
    return { valid: hashOk, kind: "pending", computedHash: null, checks };
  }
  checks.push({ label: "receipt has a final outcome", ok: false });
  return { valid: false, kind: "unknown", computedHash: null, checks };
}

/** Check a preimage someone pasted against a payment hash. */
export function checkPreimage(paymentHash: string, preimage: string): VerifyCheck {
  if (!isHash256(preimage)) return { label: "pasted preimage is a 32-byte hex value", ok: false };
  const computed = sha256Hex(preimage);
  return { label: "sha256(pasted preimage) = payment_hash", ok: computed === paymentHash.toLowerCase(), detail: computed };
}
