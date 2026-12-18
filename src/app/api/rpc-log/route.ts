import { connection } from "next/server";
import { handle, json } from "@/lib/api";
import { getLog } from "@/lib/fiber/rpcLog";

// Global inspector log (mode detection, receipt verification) for screens outside a room.
export async function GET(req: Request) {
  await connection();
  return handle(async () => {
    const since = Number(new URL(req.url).searchParams.get("since") ?? 0) || 0;
    return json({ entries: getLog("global", since) });
  });
}
