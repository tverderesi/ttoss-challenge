import { createHash } from "node:crypto";

export type Ballot = {
  id: string;
  first: string;
  second: string;
  outcome: "WIN" | "LOSE" | "DRAW";
  expiresAt: Date;
};

export type SaveBallot = (ballot: Ballot) => Promise<"recorded" | "already-recorded" | "missing-video">;

const videoId = /^[a-f0-9]{24}$/;
const actorKey = /^[a-f0-9]{64}$/;
// Keep the receipt beyond actor expiry for transactions already in flight.
const receiptGraceMs = 5 * 60_000;

export function recordBallot(save: SaveBallot) {
  return async (input: {
    videoA: string;
    videoB: string;
    winner: string | null;
  }, actor: { key: string; expiresAt: Date }, now: Date) => {
    const { videoA, videoB, winner } = input;
    if (!videoId.test(videoA) || !videoId.test(videoB) || videoA === videoB ||
        (winner !== null && winner !== videoA && winner !== videoB) ||
        !actorKey.test(actor.key) || !Number.isFinite(now.getTime()) ||
        !Number.isFinite(actor.expiresAt.getTime()) || actor.expiresAt <= now) {
      return "invalid-ballot" as const;
    }

    const [first, second] = [videoA, videoB].sort();
    // Exclude the outcome so changing a vote or reversing the pair cannot count again.
    const id = createHash("sha256").update(JSON.stringify([actor.key, first, second])).digest("hex");
    return save({
      id, first, second,
      outcome: winner === null ? "DRAW" : winner === first ? "WIN" : "LOSE",
      expiresAt: new Date(actor.expiresAt.getTime() + receiptGraceMs),
    });
  };
}
