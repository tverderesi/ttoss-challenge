import { reserveAnonymousWriteBudget } from "@/features/videos/application/write-budget";
import { mongoWriteBudget } from "@/features/videos/infrastructure/mongo-write-budget";

function sharedBudgetFixture() {
  const rows = new Map<string, number>();
  const updateOne = jest.fn(async (filter, update) => {
    const current = rows.get(filter._id);
    if (current !== undefined && current >= filter.count.$lt) throw { code: 11000 };
    rows.set(filter._id, (current ?? 0) + update.$inc.count);
    return { upsertedCount: current === undefined ? 1 : 0, modifiedCount: current === undefined ? 0 : 1 };
  });
  return { consume: mongoWriteBudget({ updateOne }), rows, updateOne };
}

describe("anonymous aggregate write budgets", () => {
  it("shares a submission ceiling across independent actor keys without blocking votes", async () => {
    const { consume, rows } = sharedBudgetFixture();
    const results = await Promise.all(Array.from({ length: 32 }, (_, index) =>
      reserveAnonymousWriteBudget(consume, "submission", `actor:${index}`, 1000)));
    expect(results.filter((result) => result.status === "allowed")).toHaveLength(30);
    expect(results.filter((result) => result.status === "limited")).toEqual([
      { status: "limited", retryAfterSeconds: 3599 },
      { status: "limited", retryAfterSeconds: 3599 },
    ]);
    expect([...rows.entries()].filter(([id]) => id.startsWith("global:")).map(([, count]) => count)).toEqual([30]);
    await expect(reserveAnonymousWriteBudget(consume, "vote", "actor:0", 1000))
      .resolves.toEqual({ status: "allowed" });
    await expect(reserveAnonymousWriteBudget(consume, "submission", "actor:0", 3_600_000))
      .resolves.toEqual({ status: "allowed" });
  });

  it("does not spend the global budget on actor-limited requests", async () => {
    const { consume, rows, updateOne } = sharedBudgetFixture();
    for (let attempt = 0; attempt < 4; attempt++) {
      await reserveAnonymousWriteBudget(consume, "submission", "same-actor", 1000);
    }
    expect(updateOne.mock.calls.filter(([filter]) => filter._id.startsWith("global:"))).toHaveLength(3);
    expect([...rows.entries()].find(([id]) => id.startsWith("global:"))?.[1]).toBe(3);
  });

  it("fails closed when the aggregate reservation fails", async () => {
    const consume = jest.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(new Error());
    await expect(reserveAnonymousWriteBudget(consume, "vote", "actor", 1000))
      .resolves.toEqual({ status: "unavailable" });
    expect(consume).toHaveBeenLastCalledWith({
      scope: "aggregate", action: "vote", windowStart: 0, windowEnd: 60_000, limit: 120,
    });
  });
});
