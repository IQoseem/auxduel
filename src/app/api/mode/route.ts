import { connection } from "next/server";
import { json, handle } from "@/lib/api";
import { getModeStatus } from "@/lib/fiber";

// Current Fiber mode (live / sandbox) and, in live mode, the host node's node_info summary.
export async function GET(req: Request) {
  await connection();
  return handle(async () => {
    const force = new URL(req.url).searchParams.get("refresh") === "1";
    return json(await getModeStatus(force));
  });
}
