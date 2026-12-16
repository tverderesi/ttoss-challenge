import { youtubeVideoId, type YouTubeVideoId } from "../domain/youtube-video";

type VideoLookup = (id: YouTubeVideoId) => Promise<boolean>;

export async function verifySubmission(input: string, lookup: VideoLookup) {
  const id = youtubeVideoId(input);
  if (!id) return { status: "invalid-link" } as const;
  try {
    return await lookup(id) ? { status: "verified", id } as const : { status: "unavailable-video" } as const;
  } catch {
    return { status: "provider-unavailable" } as const;
  }
}
