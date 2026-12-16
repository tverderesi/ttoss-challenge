import type { LegacyInventoryResult } from "./inventory-legacy-videos";
import type { YouTubeVideoId } from "../domain/youtube-video";

type BackfillCandidate = Readonly<{ reference: string; youtubeId: YouTubeVideoId }>;

// Preview only. A complete scan does not establish a live snapshot, verify
// availability, create the unique index, or authorize a migration.
export function planCanonicalIdBackfill(inventory: LegacyInventoryResult) {
  if (inventory.status === "incomplete") {
    return { status: "incomplete-inventory" as const, reason: inventory.reason };
  }
  const { rows, duplicateClaims } = inventory.report;
  const review = rows.filter(row => row.classification === "manual-review");
  if (review.length > 0 || duplicateClaims.length > 0) {
    return { status: "manual-review" as const, reviews: review, duplicateClaims };
  }

  const candidates: BackfillCandidate[] = [];
  for (const row of rows) {
    if (row.classification === "missing-canonical-id" && row.linkAgreement !== null) {
      candidates.push({ reference: row.reference, youtubeId: row.linkAgreement });
    }
  }
  return { status: "backfill-preview" as const, inspected: rows.length, candidates };
}
