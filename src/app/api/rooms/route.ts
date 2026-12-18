import { handle, json, readBody } from "@/lib/api";
import { createRoom, type SettingsInput } from "@/lib/rounds/engine";
import { publicState } from "@/lib/rounds/publicState";

// Create a room. Returns the host secret once; the host screen keeps it in localStorage.
export async function POST(req: Request) {
  return handle(async () => {
    const body = await readBody(req);
    const room = await createRoom({
      judge: body.judge === true,
      settings: (body.settings ?? {}) as SettingsInput,
    });
    return json({ roomId: room.id, hostSecret: room.hostSecret, state: publicState(room) }, 201);
  });
}
