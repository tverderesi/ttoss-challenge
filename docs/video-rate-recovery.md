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

The verifier uses YouTube Data API `videos.list` with a restricted server-side API key. The key, production quota wiring, trusted actor-key issuance, deployment, and live smoke test are not part of this draft.

The staged ballot adapter deduplicates by trusted actor key and unordered video pair, regardless of outcome. It commits the receipt and both rating changes in one transaction. Pre-create the dedicated ballot collection on the same replica set and provision a TTL index on its receipt expiry. The caller must issue a stable key and expiry for the voting window, reject expired keys, and apply the shared vote budget before reaching the adapter. The receipt outlives the window briefly to cover in-flight retries. The adapter is deliberately not mounted on the public schema.

## Canonical submission staging

The unmounted submission flow checks actor expiry and both quotas before calling YouTube. Only after verification does it insert a row with the case-sensitive canonical ID, generated watch/embed URLs, a bounded title, and a fresh rating of 1000. A retry cannot edit the title or reset the rating. Only a match or collision on that exact canonical ID means “already submitted”; other storage errors fail closed. The write is an insert-only upsert using a named index hint, so a missing index stops writes even after startup. The Mongo adapter checks for a full, unique, simple-collation `video_youtube_id_unique` index on `youtubeId` before accepting calls; it never provisions the index.

Existing records predate that field. Keep writes off until a read-only inventory reports distinct canonical IDs, conflicting aliases, and URLs that cannot be verified. Decide what to preserve for conflicts (including ratings and referenced IDs) before any backed-up, explicitly scoped migration. Do not silently pick, merge, delete, or overwrite a legacy row. Verify complete coverage and the unique index separately before launching submissions, and do not run competing legacy writers. Check index metadata with collection-scoped access; provisioning is not part of the runtime credential. No live inventory, migration, or index creation occurred here.

The pure legacy classifier accepts a caller-supplied projection of reference, watch URL, embed URL, stored YouTube ID, and rating. It keeps record references and finite ratings as-is; results contain parsed IDs and findings, not raw URLs. It reports invalid or conflicting identities and groups claims by case-sensitive ID, including conflicting or partial rows that might otherwise hide a duplicate. A consistent row with no stored ID is a backfill candidate only, not approval to write. A manual-review row never selects a winner. Fixture results do not verify YouTube availability, completeness of a real collection, reference integrity, or index readiness. No database reader, CLI, or migration is wired up.

## Anonymous actor staging

The transport must establish the client address before it calls the staged actor issuer. Missing or malformed identity fails closed. Do not mount this behind a proxy until its trusted ingress and forwarding behavior are verified with synthetic traffic. The issuer never reads request headers, and the keys must not be returned to the client or logged.

The issuer normalizes equivalent IP spellings and derives a keyed identifier that expires at the next UTC midnight. Replicas share a deployment-specific random secret of at least 32 bytes; coordinated rotation must preserve continuity for the current window. Quotas and ballot receipts use the derived key, not the raw address. Devices sharing an address share an allowance; a changed address changes the key. This is an abuse-control signal, not an identity or proof that a person voted only once. The window resets by design. Nothing in this slice enables production writes.

## Verify locally

Run `npm test -w apps/server -- --runInBand video-recovery`. The ballot suite starts a disposable MongoDB replica set and tests concurrent and reversed retries, independent votes, expiry, and rollback after an actual rating write failure. The submission suite uses its own disposable MongoDB and covers equivalent URLs, concurrent duplicates, case sensitivity, missing/partial indexes and unrelated unique failures. Neither suite reads `MONGO_URI`. If the test downloader selects an incompatible Linux build, set `MONGOMS_SYSTEM_BINARY` to a verified MongoDB 7.0.14 binary for your distribution.

### Bounded legacy inventory (staged, not mounted)

For a separately authorized, quiescent `videos` collection, the Mongo reader projects only `_id`, `url`, `src`, `youtubeId` and `rating`, ordered by the immutable Mongo identifier. It uses at most 1,001 rows (1,000 plus an overflow sentinel) and a five-second server processing budget. A row-limit hit, unsupported identifier or read failure returns an explicitly incomplete result without a partial duplicate report. Completion means this bounded scan exhausted the cursor, not a point-in-time snapshot or migration approval. No connection opening, writes, indexes or production credentials are part of the reader. Treat any future live rollout, duplicate resolution and trusted ingress verification as separate gates.

The backfill preview accepts the bounded inventory result, never a database
connection. An incomplete scan produces no candidates. A duplicate or invalid
row blocks the whole preview and returns the review set without choosing a
winner. A clean scan proposes only missing canonical IDs for existing
references; it never edits ratings, replaces records, or creates an index.
An empty catalog yields zero candidates, not permission to switch databases.
If a fresh catalog is ever preferred, prepare it separately and keep the old
catalog intact until its retention and the cutover are explicitly decided.
