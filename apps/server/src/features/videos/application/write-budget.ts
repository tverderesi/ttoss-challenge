export type VideoWriteAction = "submission" | "vote";
export type BudgetRequest = {
  actorKey: string;
  action: VideoWriteAction;
  windowStart: number;
  windowEnd: number;
  limit: number;
};

// Implementations must atomically consume a slot for the entire window.
export type ConsumeBudget = (request: BudgetRequest) => Promise<boolean>;

const policies = {
  submission: { limit: 3, windowMs: 60 * 60_000 },
  vote: { limit: 12, windowMs: 60_000 },
} as const;

export async function reserveWriteBudget(
  consume: ConsumeBudget, action: VideoWriteAction, actorKey: string, now: number,
) {
  if (!actorKey || !Number.isSafeInteger(now) || now < 0) return { status: "unavailable" } as const;
  const { limit, windowMs } = policies[action];
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const windowEnd = windowStart + windowMs;
  try {
    return await consume({ actorKey, action, windowStart, windowEnd, limit })
      ? { status: "allowed" } as const
      : { status: "limited", retryAfterSeconds: Math.ceil((windowEnd - now) / 1000) } as const;
  } catch {
    return { status: "unavailable" } as const;
  }
}
