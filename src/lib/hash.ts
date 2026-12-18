// Isomorphic hashing + hex helpers (server and browser).
// The browser verifier uses these too, so it works even on plain-http LAN addresses
// where WebCrypto (crypto.subtle) is unavailable.
import { sha256 } from "@noble/hashes/sha2.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

export type Hex = `0x${string}`;
export type HashAlgorithm = "ckb_hash" | "sha256";

export const SHANNONS_PER_CKB = 100_000_000n;

export function isHash256(v: unknown): v is Hex {
  return typeof v === "string" && /^0x[0-9a-fA-F]{64}$/.test(v);
}

export function strip0x(h: string): string {
  return h.startsWith("0x") || h.startsWith("0X") ? h.slice(2) : h;
}

export function hexToU8(h: string): Uint8Array {
  return hexToBytes(strip0x(h));
}

export function u8ToHex(b: Uint8Array): Hex {
  return `0x${bytesToHex(b)}`;
}

/** SHA-256 of a 0x-hex byte string, returned as 0x-hex. */
export function sha256Hex(preimage: string): Hex {
  return u8ToHex(sha256(hexToU8(preimage)));
}

const CKB_PERSONALIZATION = utf8ToBytes("ckb-default-hash"); // exactly 16 bytes

/** CKB's default hash: blake2b-256 with personalization "ckb-default-hash" (fnn's `ckb_hash`). */
export function ckbHashHex(preimage: string): Hex {
  return u8ToHex(blake2b(hexToU8(preimage), { dkLen: 32, personalization: CKB_PERSONALIZATION }));
}

export function hashWith(algorithm: HashAlgorithm, preimage: string): Hex {
  return algorithm === "sha256" ? sha256Hex(preimage) : ckbHashHex(preimage);
}

/** fnn encodes u64/u128 as 0x-prefixed hex strings. */
export function toHexQuantity(n: bigint | number): Hex {
  const v = typeof n === "bigint" ? n : BigInt(n);
  if (v < 0n) throw new Error("negative quantity");
  return `0x${v.toString(16)}`;
}

export function fromHexQuantity(h: string | null | undefined): bigint {
  if (!h) return 0n;
  return BigInt(h);
}

export function ckbToShannons(ckb: number): bigint {
  // Votes are whole or decimal CKB; keep it exact for up to 8 decimals.
  const [whole, frac = ""] = String(ckb).split(".");
  return BigInt(whole) * SHANNONS_PER_CKB + BigInt((frac + "00000000").slice(0, 8));
}

export function shannonsToCkb(s: bigint | string): number {
  const v = typeof s === "bigint" ? s : BigInt(s);
  return Number(v) / Number(SHANNONS_PER_CKB);
}

export function formatCkb(s: bigint | string, opts: { unit?: boolean } = {}): string {
  const n = shannonsToCkb(s);
  const txt = Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { maximumFractionDigits: 8 });
  return opts.unit === false ? txt : `${txt} CKB`;
}

export function shortHash(h: string | null | undefined, n = 6): string {
  if (!h) return "—";
  const s = strip0x(h);
  return `0x${s.slice(0, n)}…${s.slice(-4)}`;
}
