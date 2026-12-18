// Small helpers shared by the route handlers.
import { FiberRpcError, FiberTransportError } from "@/lib/fiber/types";
import { UserError } from "@/lib/rounds/types";

export type RoomCtx = { params: Promise<{ roomId: string }> };

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(
    JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
    { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } },
  );
}

export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message }, e.status);
    if (e instanceof FiberRpcError) return json({ error: `Fiber node error (${e.method}): ${e.message}` }, 502);
    if (e instanceof FiberTransportError) return json({ error: e.message }, 502);
    console.error(e);
    return json({ error: "Unexpected server error" }, 500);
  }
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const b = await req.json();
    return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function hostSecretOf(req: Request): string | null {
  return req.headers.get("x-host-secret");
}
