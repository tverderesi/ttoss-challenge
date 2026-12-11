import { z } from "zod";

export const videoIdSchema = z.string().regex(/^[A-Za-z0-9_-]{11}$/).brand<"YouTubeVideoId">();
export type YouTubeVideoId = z.infer<typeof videoIdSchema>;

const youtubeHosts = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);
const embedHosts = new Set(["youtube-nocookie.com", "www.youtube-nocookie.com"]);

export function youtubeVideoId(input: string): YouTubeVideoId | null {
  if (input.length > 2048) return null;
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const segments = url.pathname.split("/");
    let candidate: string | undefined;
    if (url.hostname === "youtu.be" && segments.length === 2) {
      candidate = segments[1];
    } else if (youtubeHosts.has(url.hostname) && url.pathname === "/watch") {
      const values = url.searchParams.getAll("v");
      if (values.length === 1) candidate = values[0];
    } else if (segments.length === 3 && (
      (youtubeHosts.has(url.hostname) && ["embed", "shorts", "live"].includes(segments[1])) ||
      (embedHosts.has(url.hostname) && segments[1] === "embed")
    )) {
      candidate = segments[2];
    }
    const parsed = videoIdSchema.safeParse(candidate);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export const youtubeWatchUrl = (id: YouTubeVideoId) => `https://www.youtube.com/watch?v=${id}`;
export const youtubeEmbedUrl = (id: YouTubeVideoId) => `https://www.youtube-nocookie.com/embed/${id}`;
