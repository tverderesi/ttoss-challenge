import { inventoryLegacyVideos } from "@/features/videos/application/inventory-legacy-videos";
import { planCanonicalIdBackfill } from "@/features/videos/application/plan-canonical-id-backfill";

const row = (reference: string, id: string, rating: number) => ({
  reference, rating, url: `https://youtu.be/${id}`, src: `https://www.youtube-nocookie.com/embed/${id}`,
});
const upper = "A123456789_";
const lower = "a123456789_";

describe("canonical ID backfill preview", () => {
  it("proposes only missing IDs, preserving case, references, and the input ratings", () => {
    const records = Object.freeze([
      Object.freeze(row("missing", upper, 1204.25)),
      Object.freeze({ ...row("present", lower, 986), youtubeId: lower }),
    ]);
    const report = inventoryLegacyVideos(records);
    expect(planCanonicalIdBackfill({ status: "complete", report })).toEqual({
      status: "backfill-preview", inspected: 2, candidates: [{ reference: "missing", youtubeId: upper }],
    });
    expect(records[0]).not.toHaveProperty("youtubeId");
    expect(records.map(record => record.rating)).toEqual([1204.25, 986]);
  });

  it("stops the whole plan when aliases or invalid rows require review", () => {
    const conflicted = { ...row("duplicate", upper, 1175), youtubeId: upper };
    const report = inventoryLegacyVideos([
      row("original", upper, 1005), conflicted, row("otherwise-clean", lower, 750),
    ]);
    const plan = planCanonicalIdBackfill({ status: "complete", report });
    expect(plan).toMatchObject({
      status: "manual-review",
      duplicateClaims: [{ youtubeId: upper, references: ["original", "duplicate"] }],
      reviews: [{ reference: "original", rating: 1005 }, { reference: "duplicate", rating: 1175 }],
    });
    expect(plan).not.toHaveProperty("candidates");
  });

  it("blocks even one invalid row without leaking a safe-looking partial plan", () => {
    const report = inventoryLegacyVideos([
      { ...row("invalid", upper, 1005), src: null }, row("otherwise-clean", lower, 750),
    ]);
    const plan = planCanonicalIdBackfill({ status: "complete", report });
    expect(plan).toMatchObject({ status: "manual-review", duplicateClaims: [] });
    expect(plan).not.toHaveProperty("candidates");
  });

  it.each(["row-limit", "unsupported-reference", "read-failed"] as const)(
    "cannot generate a partial plan after %s", reason => {
      expect(planCanonicalIdBackfill({ status: "incomplete", reason })).toEqual({
        status: "incomplete-inventory", reason,
      });
    },
  );

  it("describes a fresh empty fixture without authorizing writes", () => {
    expect(planCanonicalIdBackfill({ status: "complete", report: inventoryLegacyVideos([]) })).toEqual({
      status: "backfill-preview", inspected: 0, candidates: [],
    });
  });
});
