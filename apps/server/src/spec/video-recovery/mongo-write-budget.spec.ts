import { reserveWriteBudget } from "@/features/videos/application/write-budget";
import { mongoWriteBudget } from "@/features/videos/infrastructure/mongo-write-budget";

describe("persistent write budget contract", () => {
  it("reserves slots atomically and denies additional reservations", async () => {
    const counts = new Map<string, number>();
    const updateOne = jest.fn(async (filter, update) => {
      const count = counts.get(filter._id);
      if (count !== undefined && count >= filter.count.$lt) throw { code: 11000 };
      counts.set(filter._id, (count ?? 0) + update.$inc.count);
      return { upsertedCount: count === undefined ? 1 : 0, modifiedCount: count === undefined ? 0 : 1 };
    });
    const consume = mongoWriteBudget({ updateOne });
    const requests = await Promise.all(Array.from({ length: 5 }, () =>
      reserveWriteBudget(consume, "submission", "test-pseudonym", 1000)));
    expect(requests.filter((request) => request.status === "allowed")).toHaveLength(3);
    expect(requests.filter((request) => request.status === "limited")).toHaveLength(2);
    expect(updateOne.mock.calls[0][1].$setOnInsert.expiresAt).toEqual(new Date(3_600_000));
    expect(updateOne.mock.calls[0][0]._id).not.toContain("test-pseudonym");
  });
});
