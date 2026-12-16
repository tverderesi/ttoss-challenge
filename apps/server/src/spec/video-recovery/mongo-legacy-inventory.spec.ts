import { MongoClient, ObjectId, type Collection, type Document } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { planCanonicalIdBackfill } from "@/features/videos/application/plan-canonical-id-backfill";
import { readLegacyVideoInventory } from "@/features/videos/infrastructure/mongo-legacy-inventory";

describe("bounded legacy inventory against disposable MongoDB", () => {
  let server: MongoMemoryServer | undefined;
  let client: MongoClient | undefined;
  let videos: Collection;
  const id = "A123456789_";
  const link = `https://youtu.be/${id}?fixture=not-in-report`;
  const embed = `https://www.youtube-nocookie.com/embed/${id}`;

  beforeAll(async () => {
    server = await MongoMemoryServer.create({
      binary: { version: "7.0.14" },
      instance: { args: ["--nounixsocket", "--setParameter", "diagnosticDataCollectionEnabled=false"] },
    });
    client = await new MongoClient(server.getUri(), { monitorCommands: true }).connect();
  }, 120_000);

  beforeEach(async () => {
    if (!client) throw new Error("Fixture unavailable");
    videos = await client.db(new ObjectId().toHexString()).createCollection("videos");
  });

  afterAll(async () => {
    await client?.close();
    await server?.stop();
  });

  it("reads only the requested projection and preserves every duplicate and rating", async () => {
    const a = new ObjectId("000000000000000000000001");
    const b = new ObjectId("000000000000000000000002");
    const input = [
      { _id: b, url: link, src: embed, rating: 1250, notes: "do not project" },
      { _id: a, url: link, src: embed, youtubeId: id, rating: 920 },
    ];
    await videos.insertMany(input);
    const commands: { commandName: string; command: Document }[] = [];
    const capture = (event: { commandName: string; command: Document }) => commands.push(event);
    client?.on("commandStarted", capture);
    try {
      const result = await readLegacyVideoInventory(videos, 2);
      expect(result).toMatchObject({
        status: "complete",
        report: {
          duplicateClaims: [{ youtubeId: id, references: [a.toHexString(), b.toHexString()] }],
          rows: [{ rating: 920 }, { rating: 1250 }],
        },
      });
      expect(JSON.stringify(result)).not.toMatch(/not-in-report|do not project/);
      const plan = planCanonicalIdBackfill(result);
      expect(plan).toMatchObject({
        status: "manual-review",
        reviews: [{ reference: a.toHexString(), rating: 920 }, { reference: b.toHexString(), rating: 1250 }],
      });
      expect(plan).not.toHaveProperty("candidates");
    } finally {
      client?.off("commandStarted", capture);
    }
    expect(commands.map(({ commandName }) => commandName)).toEqual(["find"]);
    expect(commands[0].command).toMatchObject({
      find: "videos", projection: { _id: 1, url: 1, src: 1, youtubeId: 1, rating: 1 },
      sort: new Map([["_id", 1]]), maxTimeMS: 5000, limit: 3,
    });
    expect(Object.keys(commands[0].command.projection as Document).sort()).toEqual(["_id", "rating", "src", "url", "youtubeId"]);
    expect(await videos.find().sort({ _id: -1 }).toArray()).toEqual(input);
    expect(await videos.indexes()).toHaveLength(1);
  });

  it("returns no partial report when a further row exceeds the limit", async () => {
    await videos.insertMany([{ url: link, src: embed, rating: 10 }, { url: link, src: embed, rating: 20 }]);
    await expect(readLegacyVideoInventory(videos, 1)).resolves.toEqual({ status: "incomplete", reason: "row-limit" });
  });

  it("returns no partial report for an unsupported reference or failed read", async () => {
    await videos.insertOne({ url: link, src: embed, rating: 10 });
    // The fixture intentionally models legacy rows whose Mongo id is not an ObjectId.
    if (!client) throw new Error("Fixture unavailable");
    await client.db(videos.dbName).collection<{ _id: string }>("videos").insertOne({ _id: "legacy" });
    await expect(readLegacyVideoInventory(videos)).resolves.toEqual({ status: "incomplete", reason: "unsupported-reference" });
    const find = jest.fn(() => { throw new Error("fixture driver detail"); });
    await expect(readLegacyVideoInventory({ collectionName: "videos", find })).resolves.toEqual({
      status: "incomplete", reason: "read-failed",
    });
  });

  it("reports empty data and rejects the wrong collection or invalid limit before reading", async () => {
    await expect(readLegacyVideoInventory(videos)).resolves.toEqual({
      status: "complete", report: { rows: [], duplicateClaims: [] },
    });
    const find = jest.fn();
    await expect(readLegacyVideoInventory({ collectionName: "users", find })).rejects.toThrow(TypeError);
    for (const limit of [0, 1.5, 1_001, NaN]) {
      await expect(readLegacyVideoInventory({ collectionName: "videos", find }, limit)).rejects.toThrow(RangeError);
    }
    expect(find).not.toHaveBeenCalled();
  });
});
