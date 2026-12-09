import { MongoServerError, ObjectId, type Collection, type MongoClient } from "mongodb";
import { updateEloRating } from "../../../util/updateEloRating";
import type { SaveBallot } from "../application/record-ballot";

type VideoRating = { _id: ObjectId; rating: number; updatedAt?: Date };
export type BallotDocument = { _id: string; expiresAt: Date };
class DuplicateBallot extends Error {}

// Both collections must be pre-created on the same replica set. Use a TTL
// index on expiresAt; the trusted caller must stop accepting an expired key.
export function mongoBallot(
  client: MongoClient,
  ballots: Collection<BallotDocument>,
  videos: Collection<VideoRating>,
): SaveBallot {
  return async ({ id, first, second, outcome, expiresAt }) => {
    const a = new ObjectId(first);
    const b = new ObjectId(second);
    try {
      return await client.withSession((session) => session.withTransaction(async () => {
        if (await ballots.findOne({ _id: id }, { session, projection: { _id: 1 } })) {
          return "already-recorded";
        }
        const pair = await videos.find(
          { _id: { $in: [a, b] } }, { session, projection: { rating: 1 } },
        ).toArray();
        const ratingA = pair.find((video) => video._id.equals(a))?.rating;
        const ratingB = pair.find((video) => video._id.equals(b))?.rating;
        if (pair.length !== 2) return "missing-video";
        if (typeof ratingA !== "number" || !Number.isFinite(ratingA) ||
            typeof ratingB !== "number" || !Number.isFinite(ratingB)) {
          throw new Error("Pair contains an invalid rating");
        }
        const { newRatingA, newRatingB } = updateEloRating(ratingA, ratingB, outcome);
        try {
          await ballots.insertOne({ _id: id, expiresAt }, { session });
        } catch (error) {
          // Only a conflict on the ballot's unique key is an idempotent result.
          if (error instanceof MongoServerError && error.code === 11000 &&
              error.keyValue?._id === id) throw new DuplicateBallot();
          throw error;
        }
        const updatedAt = new Date();
        const result = await videos.bulkWrite([
          { updateOne: { filter: { _id: a }, update: { $set: { rating: newRatingA, updatedAt } } } },
          { updateOne: { filter: { _id: b }, update: { $set: { rating: newRatingB, updatedAt } } } },
        ], { session });
        if (result.matchedCount !== 2) throw new Error("Both ratings must be updated");
        return "recorded";
      }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } }));
    } catch (error) {
      if (error instanceof DuplicateBallot) return "already-recorded";
      throw error;
    }
  };
}
