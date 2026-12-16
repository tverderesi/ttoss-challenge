import { printSchema } from "graphql";
import { publicBrowseSchema } from "@/graphql/schema/public-browse-schema";
import { verifySubmission } from "@/features/videos/application/verify-submission";
import { reserveWriteBudget } from "@/features/videos/application/write-budget";
import { youtubeEmbedUrl, youtubeVideoId } from "@/features/videos/domain/youtube-video";

const id = "abcDEF012_-";
const watchUrl = `https://www.youtube.com/watch?v=${id}`;

describe("public browse boundary", () => {
  it("exposes the rankings and no write or account fields", () => {
    expect(publicBrowseSchema.getMutationType()).toBeUndefined();
    expect(Object.keys(publicBrowseSchema.getQueryType()!.getFields()).sort()).toEqual(["videoCount", "videos"]);
    expect(printSchema(publicBrowseSchema)).not.toContain("type User");
  });
});

describe("YouTube submission verification", () => {
  it("normalizes common YouTube video link formats", () => {
    for (const link of [watchUrl, `https://youtu.be/${id}`, `https://m.youtube.com/shorts/${id}`]) {
      const parsed = youtubeVideoId(link);
      expect(parsed).toBe(id);
      expect(youtubeEmbedUrl(parsed!)).toBe(`https://www.youtube-nocookie.com/embed/${id}`);
    }
  });

  it("does not contact the provider for links that are not YouTube videos", async () => {
    const lookup = jest.fn(async () => true);
    for (const link of ["https://example.com/video", "https://www.youtube.com/playlist?list=abc", "not a link"]) {
      await expect(verifySubmission(link, lookup)).resolves.toEqual({ status: "invalid-link" });
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("distinguishes verified, unavailable, and provider outage outcomes", async () => {
    await expect(verifySubmission(watchUrl, async () => true)).resolves.toEqual({ status: "verified", id });
    await expect(verifySubmission(watchUrl, async () => false)).resolves.toEqual({ status: "unavailable-video" });
    await expect(verifySubmission(watchUrl, async () => { throw new Error(); })).resolves.toEqual({
      status: "provider-unavailable",
    });
  });
});

describe("anonymous write budget policy", () => {
  it("uses separate submission and voting quotas and reports when to retry", async () => {
    const consume = jest.fn(async () => false);
    await expect(reserveWriteBudget(consume, "vote", "actor", 65_000)).resolves.toEqual({
      status: "limited", retryAfterSeconds: 55,
    });
    expect(consume).toHaveBeenCalledWith({
      action: "vote", actorKey: "actor", limit: 12, windowStart: 60_000, windowEnd: 120_000,
    });
    await reserveWriteBudget(consume, "submission", "actor", 65_000);
    expect(consume).toHaveBeenLastCalledWith({
      action: "submission", actorKey: "actor", limit: 3, windowStart: 0, windowEnd: 3_600_000,
    });
  });

  it("cannot authorize a write if the budget store is unavailable", async () => {
    await expect(reserveWriteBudget(async () => { throw new Error(); }, "vote", "actor", 0)).resolves.toEqual({
      status: "unavailable",
    });
  });
});
