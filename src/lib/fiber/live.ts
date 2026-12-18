// Live Testnet Mode: JSON-RPC 2.0 over HTTP POST to a real fnn v0.10.1 node on CKB Pudge testnet.
import { FiberRpcError, FiberTransportError } from "./types";
import type { Transport } from "./client";

let nextId = 1;

export interface HttpTransportOptions {
  url: string;
  /** Biscuit token for nodes started with rpc auth; sent as `Authorization: Bearer <token>`. */
  token?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export function httpTransport(opts: HttpTransportOptions): Transport {
  const doFetch = opts.fetchImpl ?? fetch;
  return async (method, params) => {
    const id = nextId++;
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    let res: Response;
    try {
      res = await doFetch(opts.url, {
        method: "POST",
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10000),
        cache: "no-store",
      });
    } catch (err) {
      throw new FiberTransportError(
        `Fiber node unreachable at ${redact(opts.url)}: ${err instanceof Error ? err.message : String(err)}`,
        method,
      );
    }
    const text = await res.text();
    let body: { result?: unknown; error?: { code: number; message: string; data?: unknown } };
    try {
      body = JSON.parse(text);
    } catch {
      throw new FiberTransportError(`Fiber node returned HTTP ${res.status} with a non-JSON body`, method);
    }
    if (body.error) throw new FiberRpcError(body.error.code, body.error.message, method, body.error.data);
    if (!res.ok) throw new FiberTransportError(`Fiber node returned HTTP ${res.status}`, method);
    return body.result;
  };
}

function redact(url: string) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return "<invalid url>";
  }
}

export interface LiveConfig {
  hostUrl: string;
  hostToken?: string;
  payerUrls: string[];
  payerTokens: (string | undefined)[];
}

export function readLiveConfig(env: NodeJS.ProcessEnv = process.env): LiveConfig | null {
  const hostUrl = env.FIBER_RPC_URL?.trim();
  if (!hostUrl) return null;
  const payerUrls = (env.FIBER_PAYER_RPC_URLS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const tokens = (env.FIBER_PAYER_RPC_TOKENS ?? "").split(",").map((s) => s.trim() || undefined);
  return {
    hostUrl,
    hostToken: env.FIBER_RPC_TOKEN?.trim() || undefined,
    payerUrls,
    payerTokens: payerUrls.map((_, i) => tokens[i] ?? tokens[0]),
  };
}
