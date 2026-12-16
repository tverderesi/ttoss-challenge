import { createSecretKey } from "node:crypto";
import { issueAnonymousVideoActor } from "@/features/videos/infrastructure/anonymous-actor";
import { recordBallot, type Ballot } from "@/features/videos/application/record-ballot";
import { reserveAnonymousWriteBudget } from "@/features/videos/application/write-budget";

const secret = createSecretKey(Buffer.alloc(32, 1));
const now = new Date("2026-12-10T12:00:00.000Z");
const end = new Date("2026-12-11T00:00:00.000Z");

describe("anonymous actor issuance", () => {
  it("shares a stable key across replicas until the UTC voting window ends", () => {
    const issued = issueAnonymousVideoActor(secret, "192.0.2.10", now);
    expect(issued?.key).toMatch(/^[a-f0-9]{64}$/);
    expect(issued?.expiresAt).toEqual(end);
    expect(issueAnonymousVideoActor(createSecretKey(Buffer.alloc(32, 1)), "192.0.2.10", new Date(+end - 1)))
      .toEqual(issued);
    expect(issueAnonymousVideoActor(secret, "192.0.2.10", end)?.key).not.toBe(issued?.key);
    expect(issueAnonymousVideoActor(secret, "192.0.2.11", now)?.key).not.toBe(issued?.key);
    expect(issueAnonymousVideoActor(createSecretKey(Buffer.alloc(32, 2)), "192.0.2.10", now)?.key)
      .not.toBe(issued?.key);
  });

  it("normalizes equivalent IPv4-mapped addresses and IPv6 spellings", () => {
    const ipv4 = issueAnonymousVideoActor(secret, "192.0.2.10", now);
    expect(issueAnonymousVideoActor(secret, "::ffff:192.0.2.10", now)).toEqual(ipv4);
    expect(issueAnonymousVideoActor(secret, "0:0:0:0:0:FFFF:C000:020A", now)).toEqual(ipv4);
    expect(issueAnonymousVideoActor(secret, "2001:0DB8:0000:0:0:0:0:1", now))
      .toEqual(issueAnonymousVideoActor(secret, "2001:db8::1", now));
  });

  it("fails closed on missing identity, malformed addresses, dates, or short keys", () => {
    for (const input of [undefined, "", "192.0.2.10, 192.0.2.11", "192.0.2.10:80", "fe80::1%eth0", "[::1]"]) {
      expect(issueAnonymousVideoActor(secret, input, now)).toBeNull();
    }
    expect(issueAnonymousVideoActor(createSecretKey(Buffer.alloc(16)), "::1", now)).toBeNull();
    expect(issueAnonymousVideoActor(secret, "::1", new Date(NaN))).toBeNull();
    expect(issueAnonymousVideoActor(secret, "::1", new Date(8.64e15))).toBeNull();
  });

  it("supplies the same opaque key to the quota and ballot for equivalent addresses", async () => {
    const a = "100000000000000000000001";
    const b = "100000000000000000000002";
    const actor = issueAnonymousVideoActor(secret, "192.0.2.10", now)!;
    const mapped = issueAnonymousVideoActor(secret, "::ffff:c000:20a", now)!;
    const consume = jest.fn(async () => true);
    const save = jest.fn(async (_ballot: Ballot) => "recorded" as const);
    const record = recordBallot(save);
    await expect(reserveAnonymousWriteBudget(consume, "vote", actor.key, +now)).resolves.toEqual({ status: "allowed" });
    expect(consume).toHaveBeenNthCalledWith(1, expect.objectContaining({ actorKey: mapped.key }));
    await expect(record({ videoA: a, videoB: b, winner: a }, actor, now)).resolves.toBe("recorded");
    await expect(record({ videoA: b, videoB: a, winner: a }, mapped, now)).resolves.toBe("recorded");
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[0]).toEqual(save.mock.calls[1]);
    await expect(record({ videoA: a, videoB: b, winner: a }, actor, end)).resolves.toBe("invalid-ballot");
    expect(save).toHaveBeenCalledTimes(2);
  });
});
