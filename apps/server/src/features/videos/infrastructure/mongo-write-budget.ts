import { createHash } from "node:crypto";
import type { ConsumeBudget } from "../application/write-budget";

export type WriteBudgetDocument = { _id: string; count: number; expiresAt: Date };
type BudgetCollection = {
  updateOne: (
    filter: { _id: string; count: { $lt: number } },
    update: { $inc: { count: 1 }; $setOnInsert: { expiresAt: Date } },
    options: { upsert: true },
  ) => Promise<{ modifiedCount: number; upsertedCount: number }>;
};

// Requires the default unique _id index and a TTL index on expiresAt.
// Reserve one slot using a single conditional write; no read/modify/write race.
export function mongoWriteBudget(collection: BudgetCollection): ConsumeBudget {
  return async (request) => {
    const { action, windowStart, windowEnd, limit } = request;
    // Keep actor identities and the shared counter in separate key spaces.
    const key = request.scope === "aggregate"
      ? ["aggregate", action, windowStart]
      : [request.actorKey, action, windowStart];
    const id = createHash("sha256").update(JSON.stringify(key)).digest("hex");
    const counterId = request.scope === "aggregate" ? `global:${id}` : id;
    try {
      const result = await collection.updateOne(
        { _id: counterId, count: { $lt: limit } },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(windowEnd) } },
        { upsert: true },
      );
      return result.modifiedCount === 1 || result.upsertedCount === 1;
    } catch (error) {
      // Another worker may have just inserted the counter document or the existing one is full.
      if (typeof error !== "object" || error === null || !("code" in error) || error.code !== 11000) throw error;
      try {
        const retry = await collection.updateOne(
          { _id: counterId, count: { $lt: limit } },
          { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(windowEnd) } },
          { upsert: true },
        );
        return retry.modifiedCount === 1 || retry.upsertedCount === 1;
      } catch (retryError) {
        if (typeof retryError === "object" && retryError !== null &&
            "code" in retryError && retryError.code === 11000) return false;
        throw retryError;
      }
    }
  };
}
