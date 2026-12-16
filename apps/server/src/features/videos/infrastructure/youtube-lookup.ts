import { z } from "zod";
import { type YouTubeVideoId } from "../domain/youtube-video";

const responseSchema = z.object({
  items: z.array(z.object({
    id: z.string(),
    status: z.object({
      privacyStatus: z.string(),
      uploadStatus: z.string(),
      embeddable: z.boolean(),
    }),
  })),
});

export function createYouTubeLookup(apiKey: string, request = fetch) {
  if (!apiKey.trim()) throw new Error("YouTube verification requires an API key");
  return async (id: YouTubeVideoId): Promise<boolean> => {
    const endpoint = new URL("https://www.googleapis.com/youtube/v3/videos");
    endpoint.search = new URLSearchParams({
      part: "status", id, fields: "items(id,status(privacyStatus,uploadStatus,embeddable))",
    }).toString();
    const response = await request(endpoint, {
      headers: { "X-Goog-Api-Key": apiKey },
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw new Error("YouTube lookup unavailable");
    const payload = responseSchema.parse(await response.json());
    return payload.items.some((item) => item.id === id && item.status.privacyStatus === "public" &&
      item.status.uploadStatus === "processed" && item.status.embeddable);
  };
}
