import { MongoServerError, type Collection, type ObjectId } from "mongodb";
import { youtubeEmbedUrl, youtubeWatchUrl } from "../domain/youtube-video";
import { type SaveSubmission } from "../application/submit-video";

export const canonicalVideoIndex = "video_youtube_id_unique";

export type SubmittedVideo = {
  _id?: ObjectId;
  youtubeId: string;
  title: string;
  url: string;
  src: string;
  rating: number;
  createdAt: Date;
  updatedAt: Date;
};

export async function mongoSubmission(videos: Collection<SubmittedVideo>): Promise<SaveSubmission> {
  // Index provisioning is a separate, explicit maintenance step. The runtime never
  // creates indexes or repairs legacy data, and cannot start on an unprepared collection.
  const index = (await videos.listIndexes().toArray()).find(({ name }) => name === canonicalVideoIndex);
  if (!index || index.unique !== true || index.sparse === true || index.partialFilterExpression ||
      (index.collation && index.collation.locale !== "simple") ||
      Object.keys(index.key).length !== 1 || index.key.youtubeId !== 1) {
    throw new Error("Canonical YouTube identity index is not ready");
  }

  return async ({ id, title, now }) => {
    try {
      const result = await videos.updateOne({ youtubeId: id }, {
        $setOnInsert: {
          youtubeId: id, title, url: youtubeWatchUrl(id), src: youtubeEmbedUrl(id),
          rating: 1000, createdAt: now, updatedAt: now,
        },
      }, {
        upsert: true, hint: canonicalVideoIndex,
        collation: { locale: "simple" }, writeConcern: { w: "majority" },
      });
      if (result.upsertedCount === 1) return "created";
      if (result.matchedCount === 1 && result.modifiedCount === 0) return "already-submitted";
      throw new Error("Unexpected submission write result");
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000 &&
          error.keyPattern?.youtubeId === 1 && Object.keys(error.keyPattern).length === 1 &&
          error.keyValue?.youtubeId === id) return "already-submitted";
      throw error;
    }
  };
}
