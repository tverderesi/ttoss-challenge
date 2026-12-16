import { inventoryLegacyVideos } from "@/features/videos/application/inventory-legacy-videos";

const upper = "A123456789_";
const lower = "a123456789_";
const watch = (id: string) => `https://youtu.be/${id}`;
const embed = (id: string) => `https://www.youtube-nocookie.com/embed/${id}`;

describe("read-only legacy video inventory", () => {
  it("distinguishes rows missing an identity from consistent rows without changing inputs", () => {
    const records = Object.freeze([
      Object.freeze({ reference: "old-1", url: watch(upper), src: embed(upper), rating: 1204.25 }),
      Object.freeze({ reference: "old-2", url: watch(lower), src: embed(lower), youtubeId: lower, rating: 986 }),
    ]);
    const report = inventoryLegacyVideos(records);
    expect(report.duplicateClaims).toEqual([]);
    expect(report.rows).toMatchObject([
      { reference: "old-1", rating: 1204.25, linkAgreement: upper, findings: [], classification: "missing-canonical-id" },
      { reference: "old-2", rating: 986, linkAgreement: lower, findings: [], classification: "consistent" },
    ]);
    expect(records[0]).not.toHaveProperty("youtubeId");
  });

  it("groups equivalent IDs without selecting a winner and keeps every rating and reference", () => {
    const report = inventoryLegacyVideos([
      { reference: "first", url: watch(upper), src: embed(upper), rating: 1005 },
      { reference: "second", url: `https://www.youtube.com/watch?v=${upper}&t=10`, src: embed(upper), youtubeId: upper, rating: 1175 },
    ]);
    expect(report.duplicateClaims).toEqual([{ youtubeId: upper, references: ["first", "second"] }]);
    expect(report.rows).toMatchObject([
      { reference: "first", rating: 1005, findings: ["duplicate-youtube-id"], classification: "manual-review" },
      { reference: "second", rating: 1175, findings: ["duplicate-youtube-id"], classification: "manual-review" },
    ]);
  });

  it("surfaces overlapping claims from conflicting or partial rows instead of guessing", () => {
    const report = inventoryLegacyVideos([
      { reference: "mismatch", url: watch(upper), src: embed(lower), youtubeId: lower, rating: 720 },
      { reference: "otherwise-clean", url: watch(lower), src: embed(lower), rating: 960 },
      { reference: "partial", url: watch(upper), src: null, rating: 775 },
    ]);
    expect(report.duplicateClaims).toEqual([
      { youtubeId: upper, references: ["mismatch", "partial"] },
      { youtubeId: lower, references: ["mismatch", "otherwise-clean"] },
    ]);
    expect(report.rows[0]).toMatchObject({
      linkAgreement: null, findings: ["conflicting-link-ids", "conflicting-stored-id", "duplicate-youtube-id"],
      classification: "manual-review",
    });
    expect(report.rows[2].findings).toEqual(["invalid-src", "duplicate-youtube-id"]);
  });

  it("flags malformed values and does not include raw links or synthesize a rating", () => {
    const raw = "https://example.com/private?token=fixture";
    const report = inventoryLegacyVideos([
      { reference: "invalid", url: raw, src: ["not-a-url"], youtubeId: "", rating: Infinity },
    ]);
    expect(report.rows[0]).toMatchObject({
      rating: null, linkAgreement: null, storedId: null, classification: "manual-review",
      findings: ["invalid-url", "invalid-src", "invalid-stored-id", "invalid-rating"],
    });
    expect(JSON.stringify(report)).not.toContain(raw);
  });

  it("keeps a conflicting stored ID in review even when both URLs agree", () => {
    const report = inventoryLegacyVideos([
      { reference: "stale-key", url: watch(upper), src: embed(upper), youtubeId: lower, rating: 777 },
    ]);
    expect(report.rows[0]).toMatchObject({
      linkAgreement: upper, storedId: lower, rating: 777,
      findings: ["conflicting-stored-id"], classification: "manual-review",
    });
  });

  it("handles an empty input without claiming migration or index readiness", () => {
    expect(inventoryLegacyVideos([])).toEqual({ rows: [], duplicateClaims: [] });
  });
});
