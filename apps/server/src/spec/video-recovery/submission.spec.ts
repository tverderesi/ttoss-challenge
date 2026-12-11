import { MongoClient, ObjectId, type Collection } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { submitVideo } from "@/features/videos/application/submit-video";
import { canonicalVideoIndex, mongoSubmission, type SubmittedVideo } from "@/features/videos/infrastructure/mongo-submission";

const now = new Date("2026-01-01T23:04:00Z");
const actor = { key: "a".repeat(64), expiresAt: new Date("2026-01-02T00:00:00Z") };
const fixture = { url: "https://youtu.be/A123456789_", title: "Example" };

describe("guarded submissions against disposable MongoDB", () => {
  let server: MongoMemoryServer | undefined;
  let client: MongoClient | undefined;
  let videos: Collection<SubmittedVideo>;
  const consume = jest.fn(async () => true);
  const lookup = jest.fn(async () => true);

  beforeAll(async () => {
    server = await MongoMemoryServer.create({
      binary: { version: "7.0.14" },
      instance: { args: ["--nounixsocket", "--setParameter", "diagnosticDataCollectionEnabled=false"] },
    });
    client = await new MongoClient(server.getUri()).connect();
  }, 120_000);

  beforeEach(async () => {
    if (!client) throw new Error("Fixture unavailable");
    videos = await client.db(new ObjectId().toHexString()).createCollection<SubmittedVideo>("videos");
    consume.mockReset().mockResolvedValue(true);
    lookup.mockReset().mockResolvedValue(true);
  });

  afterAll(async () => {
    await client?.close();
    await server?.stop();
  });

  async function provision() {
    await videos.createIndex({ youtubeId: 1 }, { name: canonicalVideoIndex, unique: true, collation: { locale: "simple" } });
    return submitVideo(consume, lookup, await mongoSubmission(videos));
  }

  it("refuses absent or partial identity indexes and creates none on startup", async () => {
    await expect(mongoSubmission(videos)).rejects.toThrow(/not ready/);
    expect(await videos.indexes()).toHaveLength(1);
    await videos.createIndex({ youtubeId: 1 }, {
      name: canonicalVideoIndex, unique: true, partialFilterExpression: { youtubeId: { $exists: true } },
    });
    await expect(mongoSubmission(videos)).rejects.toThrow(/not ready/);
    expect(await videos.countDocuments()).toBe(0);
  });

  it("fails closed when the identity index disappears after startup", async () => {
    const submit = await provision();
    await videos.dropIndex(canonicalVideoIndex);
    await expect(submit(fixture, actor, now)).resolves.toEqual({ status: "storage-unavailable" });
    expect(await videos.countDocuments()).toBe(0);
  });

  it("stores one canonical video for concurrent alternate URLs without mutating it on retry", async () => {
    const submit = await provision();
    const requests = [
      fixture,
      { url: "https://www.youtube.com/watch?v=A123456789_&t=3", title: "Second title" },
      { url: "https://www.youtube-nocookie.com/embed/A123456789_", title: "Third title", rating: 9999, src: "ignored" },
    ];
    expect((await Promise.all(requests.map((input) => submit(input, actor, now))))
      .map(({ status }) => status).sort()).toEqual(["already-submitted", "already-submitted", "created"]);
    expect(await videos.countDocuments()).toBe(1);
    const first = await videos.findOne({ youtubeId: "A123456789_" });
    expect(first).toMatchObject({
      _id: expect.any(ObjectId), youtubeId: "A123456789_", rating: 1000,
      url: "https://www.youtube.com/watch?v=A123456789_",
      src: "https://www.youtube-nocookie.com/embed/A123456789_",
      createdAt: now, updatedAt: now,
    });
    await expect(submit({ ...fixture, title: "Do not replace" }, actor, new Date(now.getTime() + 60_000)))
      .resolves.toEqual({ status: "already-submitted" });
    expect(await videos.findOne({ youtubeId: "A123456789_" })).toEqual(first);

    await expect(submit({ ...fixture, url: "https://youtu.be/a123456789_" }, actor, now))
      .resolves.toEqual({ status: "created" });
    expect(await videos.countDocuments()).toBe(2);
  });

  it("never persists throttled, expired, invalid, denied or unverified submissions", async () => {
    const submit = await provision();
    await expect(submit(fixture, { ...actor, expiresAt: now }, now)).resolves.toEqual({ status: "invalid-actor" });
    expect(consume).not.toHaveBeenCalled();
    consume.mockResolvedValueOnce(false);
    await expect(submit(fixture, actor, now)).resolves.toMatchObject({ status: "limited" });
    consume.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error("budget unavailable"));
    await expect(submit(fixture, actor, now)).resolves.toEqual({ status: "unavailable" });
    await expect(submit({ ...fixture, title: "\n" }, actor, now)).resolves.toEqual({ status: "invalid-title" });
    await expect(submit({ ...fixture, url: "https://example.invalid" }, actor, now)).resolves.toEqual({ status: "invalid-link" });
    expect(lookup).not.toHaveBeenCalled();
    lookup.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("provider unavailable"));
    await expect(submit(fixture, actor, now)).resolves.toEqual({ status: "unavailable-video" });
    await expect(submit(fixture, actor, now)).resolves.toEqual({ status: "provider-unavailable" });
    expect(await videos.countDocuments()).toBe(0);
  });

  it("does not mistake an unrelated unique constraint for an already-submitted video", async () => {
    const submit = await provision();
    await videos.createIndex({ title: 1 }, { unique: true });
    await expect(submit(fixture, actor, now)).resolves.toEqual({ status: "created" });
    await expect(submit({ ...fixture, url: "https://youtu.be/B123456789_" }, actor, now))
      .resolves.toEqual({ status: "storage-unavailable" });
    expect(await videos.countDocuments()).toBe(1);
  });
});
