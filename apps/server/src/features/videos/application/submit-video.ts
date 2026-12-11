import { z } from "zod";
import { type YouTubeVideoId } from "../domain/youtube-video";
import { verifySubmission } from "./verify-submission";
import { reserveAnonymousWriteBudget, type ConsumeBudget } from "./write-budget";

const titleSchema = z.string().trim().min(1).max(150).refine((title) =>
  Array.from(title).every((character) => {
    const code = character.charCodeAt(0);
    return code >= 32 && (code < 127 || code > 159);
  }),
);

export type SaveSubmission = (input: {
  id: YouTubeVideoId;
  title: string;
  now: Date;
}) => Promise<"created" | "already-submitted">;

export function submitVideo(
  consume: ConsumeBudget,
  lookup: (id: YouTubeVideoId) => Promise<boolean>,
  save: SaveSubmission,
) {
  return async (
    input: { url: string; title: string },
    actor: { key: string; expiresAt: Date },
    now: Date,
  ) => {
    const time = now.getTime();
    const expiry = actor.expiresAt.getTime();
    if (!/^[a-f0-9]{64}$/.test(actor.key) || !Number.isFinite(time) ||
        !Number.isFinite(expiry) || time >= expiry) {
      return { status: "invalid-actor" } as const;
    }
    const budget = await reserveAnonymousWriteBudget(consume, "submission", actor.key, time);
    if (budget.status !== "allowed") return budget;
    const title = titleSchema.safeParse(input.title);
    if (!title.success) return { status: "invalid-title" } as const;
    const result = await verifySubmission(input.url, lookup);
    if (result.status !== "verified") return result;
    try {
      return { status: await save({ id: result.id, title: title.data, now }) } as const;
    } catch {
      // Do not include raw database errors or identifiers in a caller-visible response.
      return { status: "storage-unavailable" } as const;
    }
  };
}
