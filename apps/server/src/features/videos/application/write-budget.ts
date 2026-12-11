export type VideoWriteAction = "submission" | "vote";
export type BudgetRequest = {
  action: VideoWriteAction;
  windowStart: number;
  windowEnd: number;
  limit: number;
} & ({ actorKey: string; scope?: "actor" } | { scope: "aggregate" });

// Implementations must atomically consume a slot for the entire window.
export type ConsumeBudget = (request: BudgetRequest) => Promise<boolean>;

const policies = {
  submission: { limit: 3, windowMs: 60 * 60_000 },
  vote: { limit: 12, windowMs: 60_000 },
} as const;
const aggregateLimits = { submission: 30, vote: 120 } as const;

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

// Spend local capacity before attempting global capacity so one caller cannot
// drain the aggregate counter by repeatedly exceeding their own allowance.
// A global denial can spend a local slot; neither outcome authorizes a write.
export async function reserveAnonymousWriteBudget(
  consume: ConsumeBudget, action: VideoWriteAction, actorKey: string, now: number,
) {
  const local = await reserveWriteBudget(consume, action, actorKey, now);
  if (local.status !== "allowed") return local;
  const { windowMs } = policies[action];
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const windowEnd = windowStart + windowMs;
  try {
    return await consume({ scope: "aggregate", action, windowStart, windowEnd, limit: aggregateLimits[action] })
      ? { status: "allowed" } as const
      : { status: "limited", retryAfterSeconds: Math.ceil((windowEnd - now) / 1000) } as const;
  } catch {
    return { status: "unavailable" } as const;
  }
}
