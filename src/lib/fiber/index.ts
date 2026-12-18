// Mode selection (FIBER_MODE=auto|live|sandbox) and the per-room Fiber context.
// auto (default): live if the fnn host node AND at least one demo payer node answer node_info,
// otherwise the labelled sandbox. A room keeps the mode it was created with: if live fails
// mid-round we surface the error, we never silently switch to sandbox.
import { fromHexQuantity } from "@/lib/hash";
import { globalSingleton } from "@/lib/globalStore";
import { FiberClient } from "./client";
import { httpTransport, readLiveConfig, type LiveConfig } from "./live";
import { logNote } from "./rpcLog";
import { SandboxNetwork } from "./sandbox";
import { LIVE_LABEL, SANDBOX_LABEL, type FiberMode } from "./types";

export { FiberClient } from "./client";
export { SANDBOX_LABEL, LIVE_LABEL } from "./types";

export type ConfiguredMode = "auto" | "live" | "sandbox";

export interface NodeSummary {
  pubkey: string;
  version: string;
  nodeName: string | null;
  channelCount: number;
  peersCount: number;
}

export interface ModeStatus {
  mode: FiberMode;
  label: string;
  configured: ConfiguredMode;
  healthy: boolean;
  reason: string;
  host?: NodeSummary;
  payers: { index: number; ok: boolean; pubkey?: string; error?: string }[];
  checkedAt: string;
}

export function configuredMode(env: NodeJS.ProcessEnv = process.env): ConfiguredMode {
  const m = (env.FIBER_MODE ?? "auto").trim().toLowerCase();
  return m === "live" || m === "sandbox" ? m : "auto";
}

export function modeLabel(mode: FiberMode) {
  return mode === "live" ? LIVE_LABEL : SANDBOX_LABEL;
}

const cache = globalSingleton("modeCache", () => ({ status: null as ModeStatus | null, at: 0 }));
const CACHE_MS = 20_000;

function liveHostClient(cfg: LiveConfig, scope: string) {
  return new FiberClient({
    transport: httpTransport({ url: cfg.hostUrl, token: cfg.hostToken }),
    mode: "live",
    node: "host",
    scope,
    currency: (process.env.FIBER_CURRENCY as "Fibt" | "Fibb" | undefined) ?? "Fibt",
  });
}

function livePayerClient(cfg: LiveConfig, index: number, label: string, scope: string) {
  return new FiberClient({
    transport: httpTransport({ url: cfg.payerUrls[index], token: cfg.payerTokens[index] }),
    mode: "live",
    node: label,
    scope,
    currency: (process.env.FIBER_CURRENCY as "Fibt" | "Fibb" | undefined) ?? "Fibt",
  });
}

function summarize(info: Awaited<ReturnType<FiberClient["nodeInfo"]>>): NodeSummary {
  return {
    pubkey: info.pubkey,
    version: info.version,
    nodeName: info.node_name ?? null,
    channelCount: Number(fromHexQuantity(info.channel_count)),
    peersCount: Number(fromHexQuantity(info.peers_count)),
  };
}

export async function getModeStatus(force = false): Promise<ModeStatus> {
  if (!force && cache.status && Date.now() - cache.at < CACHE_MS) return cache.status;
  const status = await detectMode();
  cache.status = status;
  cache.at = Date.now();
  return status;
}

async function detectMode(): Promise<ModeStatus> {
  const configured = configuredMode();
  const checkedAt = new Date().toISOString();
  const sandbox = (reason: string): ModeStatus => ({
    mode: "sandbox",
    label: SANDBOX_LABEL,
    configured,
    healthy: true,
    reason,
    payers: [],
    checkedAt,
  });

  if (configured === "sandbox") return sandbox("FIBER_MODE=sandbox");
  const cfg = readLiveConfig();
  if (!cfg) {
    if (configured === "live") {
      return {
        mode: "live",
        label: LIVE_LABEL,
        configured,
        healthy: false,
        reason: "FIBER_MODE=live but FIBER_RPC_URL is not set",
        payers: [],
        checkedAt,
      };
    }
    return sandbox("No FIBER_RPC_URL set, so no fnn node is connected");
  }

  let host: NodeSummary | undefined;
  let hostError: string | undefined;
  try {
    host = summarize(await liveHostClient(cfg, "global").nodeInfo());
  } catch (e) {
    hostError = e instanceof Error ? e.message : String(e);
  }
  const payers = await Promise.all(
    cfg.payerUrls.map(async (_u, index) => {
      try {
        const info = await livePayerClient(cfg, index, `demo-payer-${index + 1}`, "global").nodeInfo();
        return { index, ok: true, pubkey: info.pubkey };
      } catch (e) {
        return { index, ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    }),
  );
  const payerOk = payers.some((p) => p.ok);
  const healthy = !!host && payerOk;
  const problem = !host
    ? `fnn host node did not answer node_info: ${hostError}`
    : !payerOk
      ? cfg.payerUrls.length === 0
        ? "FIBER_PAYER_RPC_URLS is not set, so no demo payer node can pay guest votes"
        : "No demo payer node answered node_info"
      : "";

  if (healthy || configured === "live") {
    return {
      mode: "live",
      label: LIVE_LABEL,
      configured,
      healthy,
      reason: healthy ? `fnn ${host!.version} answered node_info` : problem,
      host,
      payers,
      checkedAt,
    };
  }
  return { ...sandbox(`auto: ${problem}; using the labelled sandbox`), host, payers };
}

// ------------------------------------------------------------------ per-room context

export interface RoomFiber {
  mode: FiberMode;
  host: FiberClient;
  /** Sandbox only: the simulated network, for balance read-outs. */
  sandbox?: SandboxNetwork;
  /** Prepare the payer for a guest. Sandbox: opens a simulated channel funded with the voucher. */
  registerGuest(guestId: string, nickname: string, voucherShannons: bigint): { payerLabel: string };
  payerFor(guestId: string, nickname: string): FiberClient;
}

export async function createRoomFiber(roomId: string): Promise<RoomFiber> {
  const status = await getModeStatus();
  if (status.mode === "live") {
    if (!status.healthy) throw new Error(`Live mode is configured but not usable: ${status.reason}`);
    return createLiveRoomFiber(roomId);
  }
  return createSandboxRoomFiber(roomId);
}

export function createSandboxRoomFiber(roomId: string): RoomFiber {
  const net = new SandboxNetwork(roomId);
  const host = new FiberClient({ transport: net.transport("host"), mode: "sandbox", node: "host", scope: roomId });
  logNote(roomId, "sandbox", `Simulated host node ready (pubkey ${net.hostPubkey.slice(0, 12)}…). ${SANDBOX_LABEL}`);
  return {
    mode: "sandbox",
    host,
    sandbox: net,
    registerGuest(guestId, nickname, voucherShannons) {
      net.openPayerChannel(guestId, nickname, voucherShannons);
      return { payerLabel: `payer:${nickname}` };
    },
    payerFor(guestId, nickname) {
      return new FiberClient({
        transport: net.transport(guestId),
        mode: "sandbox",
        node: `payer:${nickname}`,
        scope: roomId,
      });
    },
  };
}

function createLiveRoomFiber(roomId: string): RoomFiber {
  const cfg = readLiveConfig()!;
  const host = liveHostClient(cfg, roomId);
  const assignment = new Map<string, number>();
  let next = 0;
  logNote(roomId, "live", `Connected to fnn host node. ${LIVE_LABEL}`);
  const indexFor = (guestId: string) => {
    let i = assignment.get(guestId);
    if (i === undefined) {
      i = next++ % cfg.payerUrls.length;
      assignment.set(guestId, i);
    }
    return i;
  };
  return {
    mode: "live",
    host,
    registerGuest(guestId, nickname) {
      const i = indexFor(guestId);
      return { payerLabel: `demo-payer-${i + 1} (acting for ${nickname})` };
    },
    payerFor(guestId, nickname) {
      const i = indexFor(guestId);
      return livePayerClient(cfg, i, `demo-payer-${i + 1} (acting for ${nickname})`, roomId);
    },
  };
}
