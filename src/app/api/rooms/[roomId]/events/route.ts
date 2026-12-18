import { handle, type RoomCtx } from "@/lib/api";
import { getLog, subscribeLog } from "@/lib/fiber/rpcLog";
import { requireRoom, subscribeRoom, tick } from "@/lib/rounds/engine";
import { publicState } from "@/lib/rounds/publicState";

// Server-Sent Events: `state` (full public room state on every change), `rpc` (each inspector
// entry as it happens), `rpc-backlog` (the recent log on connect) and `ping` keep-alives.
export async function GET(req: Request, ctx: RoomCtx) {
  return handle(async () => {
    const room = requireRoom((await ctx.params).roomId);
    const encoder = new TextEncoder();
    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let open = true;
        const send = (event: string, data: unknown) => {
          if (!open) return;
          try {
            controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          } catch {
            cleanup();
          }
        };
        send("state", publicState(room));
        send("rpc-backlog", getLog(room.id).slice(-300));

        // Coalesce bursts (a batch of settles/cancels) into one state frame.
        let queued = false;
        const unsubRoom = subscribeRoom(room.id, () => {
          if (room.closed) {
            // Closed (by the host or the idle sweep): send the final state and release everything.
            send("state", publicState(room));
            cleanup();
            return;
          }
          if (queued) return;
          queued = true;
          setTimeout(() => {
            queued = false;
            send("state", publicState(room));
          }, 60);
        });
        const unsubLog = subscribeLog(room.id, (e) => send("rpc", e));
        const ticker = setInterval(() => tick(room), 500);
        const heartbeat = setInterval(() => send("ping", { t: Date.now() }), 15_000);
        cleanup = () => {
          if (!open) return;
          open = false;
          unsubRoom();
          unsubLog();
          clearInterval(ticker);
          clearInterval(heartbeat);
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        };
        req.signal.addEventListener("abort", cleanup);
      },
      cancel() {
        cleanup();
      },
    });
    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      },
    });
  });
}
