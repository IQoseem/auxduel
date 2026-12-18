// Server-only randomness + SHA-256 using Node's crypto module.
import { createHash, randomBytes } from "node:crypto";
import type { Hex } from "@/lib/hash";

/** A fresh random 32-byte preimage, 0x-hex. */
export function newPreimage(): Hex {
  return `0x${randomBytes(32).toString("hex")}`;
}

/** payment_hash = SHA-256(preimage), computed with Node crypto. */
export function sha256OfPreimage(preimage: Hex): Hex {
  return `0x${createHash("sha256").update(Buffer.from(preimage.slice(2), "hex")).digest("hex")}`;
}

export function randomHex(bytes: number): Hex {
  return `0x${randomBytes(bytes).toString("hex")}`;
}
