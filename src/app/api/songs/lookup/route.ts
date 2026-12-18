import { connection } from "next/server";
import { handle, json } from "@/lib/api";
import { UserError } from "@/lib/rounds/types";
import { parseYouTubeId } from "@/lib/songs";

// Host pastes a YouTube link: read the title via YouTube's oEmbed endpoint, which also tells us
// whether the owner allows embedding (401/403 = embedding disabled). If YouTube can't be reached,
// we still accept the id and the player falls back to a built-in track if the embed fails.
export async function GET(req: Request) {
  await connection();
  return handle(async () => {
    const input = new URL(req.url).searchParams.get("url") ?? "";
    const youtubeId = parseYouTubeId(input);
    if (!youtubeId) throw new UserError("That doesn't look like a YouTube link");
    const watch = `https://www.youtube.com/watch?v=${youtubeId}`;
    try {
      const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, {
        signal: AbortSignal.timeout(4000),
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) {
        return json({ youtubeId, embeddable: false, error: "The owner of this video does not allow embedding" });
      }
      if (res.status === 404 || res.status === 400) {
        return json({ youtubeId, embeddable: false, error: "Video not found or private" });
      }
      const data = (await res.json()) as { title?: string; author_name?: string };
      return json({ youtubeId, embeddable: true, title: data.title ?? `YouTube ${youtubeId}`, artist: data.author_name ?? "" });
    } catch {
      return json({
        youtubeId,
        embeddable: null,
        title: `YouTube ${youtubeId}`,
        artist: "",
        warning: "Could not reach YouTube to check this video; the built-in fallback will play if the embed fails",
      });
    }
  });
}
