import { videoIdSchema, youtubeVideoId, type YouTubeVideoId } from "../domain/youtube-video";

/** Projection only. A future caller must supply the existing, immutable record reference. */
type LegacyVideo = Readonly<{
  reference: string;
  url: unknown;
  src: unknown;
  rating?: unknown;
  youtubeId?: unknown;
}>;

type Finding =
  | "invalid-url"
  | "invalid-src"
  | "conflicting-link-ids"
  | "invalid-stored-id"
  | "conflicting-stored-id"
  | "invalid-rating"
  | "duplicate-youtube-id";

const linkId = (value: unknown) => typeof value === "string" ? youtubeVideoId(value) : null;

export function inventoryLegacyVideos(records: readonly LegacyVideo[]) {
  const rows = records.map((record) => {
    const watchId = linkId(record.url);
    const embedId = linkId(record.src);
    const parsedStoredId = videoIdSchema.safeParse(record.youtubeId);
    const storedId = parsedStoredId.success ? parsedStoredId.data : null;
    const linkAgreement = watchId !== null && watchId === embedId ? watchId : null;
    const rating = typeof record.rating === "number" && Number.isFinite(record.rating) ? record.rating : null;
    const findings: Finding[] = [];

    if (watchId === null) findings.push("invalid-url");
    if (embedId === null) findings.push("invalid-src");
    if (watchId !== null && embedId !== null && watchId !== embedId) findings.push("conflicting-link-ids");
    if (record.youtubeId !== undefined && storedId === null) findings.push("invalid-stored-id");
    if (storedId !== null && [watchId, embedId].some((id) => id !== null && storedId !== id)) {
      findings.push("conflicting-stored-id");
    }
    if (rating === null) findings.push("invalid-rating");

    return { reference: record.reference, rating, watchId, embedId, storedId, linkAgreement, findings };
  });

  // Group every valid claim, not just clean rows: a conflict must not hide a
  // possible duplicate of an otherwise clean record. One row counts once per ID.
  type Row = (typeof rows)[number];
  const byClaim = new Map<YouTubeVideoId, Row[]>();
  for (const row of rows) {
    for (const id of new Set([row.watchId, row.embedId, row.storedId])) {
      if (id === null) continue;
      const group = byClaim.get(id);
      if (group) group.push(row);
      else byClaim.set(id, [row]);
    }
  }

  const affected = new Set<Row>();
  const duplicateClaims = [...byClaim].flatMap(([youtubeId, group]) => {
    if (group.length < 2) return [];
    return [{
      youtubeId,
      references: group.map((row) => {
        affected.add(row);
        return row.reference;
      }),
    }];
  });

  return {
    duplicateClaims,
    rows: rows.map((entry) => {
      const { findings, ...row } = entry;
      const allFindings: readonly Finding[] = affected.has(entry)
        ? [...findings, "duplicate-youtube-id"]
        : findings;
      return {
        ...row,
        findings: allFindings,
        classification: allFindings.length > 0
          ? "manual-review" as const
          : row.storedId === null ? "missing-canonical-id" as const : "consistent" as const,
      };
    }),
  };
}

export type LegacyInventoryResult =
  | { status: "complete"; report: ReturnType<typeof inventoryLegacyVideos> }
  | { status: "incomplete"; reason: "row-limit" | "unsupported-reference" | "read-failed" };
