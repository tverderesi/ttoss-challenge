# Video Rate recovery

## Rollout

1. Restore existing rankings behind the browse-only GraphQL schema. The deployed schema has no mutation, user, or node query. Startup must not seed or initialize collections. Keep preview deployments disabled.
2. Re-open anonymous submissions and votes only after the guards below work end to end. Do not mount the legacy mutation schema on the public path.

## State machines and invariants

- **Browse:** starting → ready after the database connection and query schema are ready. Startup failure stays unavailable; it must not reconnect with broad permissions or seed. Rankings are limited to 20 results per request and a deterministic rating/ID sort.
- **Submit:** received → budget reserved → canonical YouTube ID validated → YouTube verifies public, processed and embeddable → create once for the canonical ID. Invalid links, throttling, duplicate IDs, denied videos or provider failure never write video records. Do not request the submitted URL. Do not trust submitted iframe HTML or rating.
- **Vote:** received → budget reserved → valid pair and outcome → unique ballot for an unordered pair and a short-lived pseudonymous voter → update both ratings and store the ballot in one transaction. Retries must not count the same vote twice. A data-store failure never falls through to an unguarded vote.
- **Rate limits:** separate submission and vote velocity limits. The policy is in application code; the staged Mongo counter supports per-actor and aggregate quotas; production wiring and a trustworthy pseudonymous client key are prerequisites for writes. The initial aggregate caps are 30 submissions per hour and 120 votes per minute; enforce the per-actor cap first. A global denial or store outage cannot authorize a write and can spend an actor slot. Do not store raw client addresses or trust unverified forwarded headers. Limits reduce abuse; they do not prove unique human voters.
- **Permissions:** the browse credential reads videos only. The later writer may insert/update videos and its dedicated guard collections only. No user-collection access or public delete. Never copy secrets into source, build logs, or browser code.

## Contract

The public GraphQL endpoint exposes only `videos` and `videoCount` in this stage. Example: `{ videos(first: 10, sort: { field: "rating", order: "desc" }) { edges { node { id title rating url } } } }`. Existing Relay artifacts keep the compatibility input type names. Non-ranking sort/filter options are not supported by the browse-only schema. URL fields are nullable; legacy rows with unrecognized URLs are still visible but have no outbound link. Public write operations remain unavailable even though the legacy development SDL still contains them.

The verifier uses YouTube Data API `videos.list` with a restricted server-side API key. The key, production quota wiring, idempotency, deployment, and live smoke test are not part of this draft.
