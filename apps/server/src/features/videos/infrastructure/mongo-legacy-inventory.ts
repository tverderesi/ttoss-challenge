import { ObjectId, type Collection } from "mongodb";
import { inventoryLegacyVideos } from "../application/inventory-legacy-videos";

const maxRows = 1_000;
type InventoryReport = ReturnType<typeof inventoryLegacyVideos>;
type InventoryResult =
  | { status: "complete"; report: InventoryReport }
  | { status: "incomplete"; reason: "row-limit" | "unsupported-reference" | "read-failed" };

// This adapter never opens a connection or selects a database. Only a
// separately authorized, quiescent videos collection may be supplied.
export async function readLegacyVideoInventory(
  videos: Pick<Collection, "collectionName" | "find">,
  rowLimit = maxRows,
): Promise<InventoryResult> {
  if (videos.collectionName !== "videos") throw new TypeError("Expected the videos collection");
  if (!Number.isInteger(rowLimit) || rowLimit < 1 || rowLimit > maxRows) {
    throw new RangeError("Invalid inventory row limit");
  }

  const rows: Parameters<typeof inventoryLegacyVideos>[0][number][] = [];
  const shortString = (value: unknown, max: number) =>
    typeof value === "string" && value.length <= max ? value : null;
  try {
    const cursor = videos.find({}, {
      projection: { _id: 1, url: 1, src: 1, youtubeId: 1, rating: 1 },
      sort: { _id: 1 },
      limit: rowLimit + 1,
      batchSize: 20,
      maxTimeMS: 5_000,
    });

    try {
      for await (const row of cursor) {
        if (rows.length === rowLimit) return { status: "incomplete", reason: "row-limit" };
        if (!(row._id instanceof ObjectId)) return { status: "incomplete", reason: "unsupported-reference" };
        rows.push({
          reference: row._id.toHexString(),
          url: shortString(row.url, 2_048),
          src: shortString(row.src, 2_048),
          youtubeId: row.youtubeId === undefined ? undefined : shortString(row.youtubeId, 11),
          rating: typeof row.rating === "number" ? row.rating : null,
        });
      }
      return { status: "complete", report: inventoryLegacyVideos(rows) };
    } finally {
      await cursor.close();
    }
  } catch {
    // No partial reports, raw links or driver details escape this boundary.
    return { status: "incomplete", reason: "read-failed" };
  }
}
