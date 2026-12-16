import { MongoClient, ObjectId, type Collection } from "mongodb";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { recordBallot } from "@/features/videos/application/record-ballot";
import { mongoBallot, type BallotDocument } from "@/features/videos/infrastructure/mongo-ballot";

const a = new ObjectId("100000000000000000000001");
const b = new ObjectId("100000000000000000000002");
const vote = { videoA: a.toHexString(), videoB: b.toHexString(), winner: a.toHexString() };
const now = new Date();
const actor = { key: "a".repeat(64), expiresAt: new Date(now.getTime() + 3_600_000) };

describe("guarded voting against a disposable MongoDB replica set", () => {
  let replica: MongoMemoryReplSet | undefined;
  let client: MongoClient | undefined;
  let videos: Collection<{ _id: ObjectId; rating: number }>;
  let ballots: Collection<BallotDocument>;
  let record: ReturnType<typeof recordBallot>;
  beforeAll(async () => {
    replica = await MongoMemoryReplSet.create({
      binary: { version: "7.0.14" },
      replSet: {
        count: 1, storageEngine: "wiredTiger",
        args: ["--nounixsocket", "--setParameter", "diagnosticDataCollectionEnabled=false"],
      },
    });
    client = await new MongoClient(replica.getUri()).connect();
  }, 120_000);

  beforeEach(async () => {
    if (!client) throw new Error("Fixture unavailable");
    const db = client.db(new ObjectId().toHexString());
    videos = await db.createCollection<{ _id: ObjectId; rating: number }>("videos");
    ballots = await db.createCollection<BallotDocument>("ballots");
    await videos.insertMany([{ _id: a, rating: 1000 }, { _id: b, rating: 1000 }]);
    record = recordBallot(mongoBallot(client, ballots, videos));
  });

  afterAll(async () => {
    await client?.close();
    await replica?.stop();
  });

  async function ratings() {
    return (await videos.find().sort({ _id: 1 }).toArray()).map(({ rating }) => rating);
  }

  it("counts concurrent retries and reversed pairs only once", async () => {
    const reversed = { videoA: vote.videoB, videoB: vote.videoA, winner: vote.winner };
    expect((await Promise.all([record(vote, actor, now), record(reversed, actor, now)])).sort())
      .toEqual(["already-recorded", "recorded"]);
    await expect(record({ ...vote, winner: null }, actor, now)).resolves.toBe("already-recorded");
    expect(await ballots.countDocuments()).toBe(1);
    expect(await ratings()).toEqual([1016, 984]);
  });

  it("applies concurrent ballots from different actors to current ratings", async () => {
    await expect(Promise.all([record(vote, actor, now), record(vote, { ...actor, key: "b".repeat(64) }, now)]))
      .resolves.toEqual(["recorded", "recorded"]);
    expect(await ballots.countDocuments()).toBe(2);
    expect(await ratings()).toEqual([1031, 969]);
  });

  it("never saves an unknown pair or expired actor", async () => {
    await expect(record({ ...vote, videoB: "f".repeat(24) }, actor, now)).resolves.toBe("missing-video");
    await expect(record(vote, { ...actor, expiresAt: now }, now)).resolves.toBe("invalid-ballot");
    expect(await ballots.countDocuments()).toBe(0);
    expect(await ratings()).toEqual([1000, 1000]);
  });

  it("rolls back the ballot and first rating when the second rating write fails", async () => {
    await client?.db(videos.dbName).command({
      collMod: videos.collectionName,
      validator: { $or: [{ _id: a }, { rating: { $gte: 1000 } }] },
    });
    await expect(record(vote, actor, now)).rejects.toThrow(/validation/);
    expect(await ballots.countDocuments()).toBe(0);
    expect(await ratings()).toEqual([1000, 1000]);
  });
});
