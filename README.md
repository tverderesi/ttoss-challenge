# ttoss-challenge

This is my solution to the ttoss-challenge.

## Solution

_Upcoming_

## Building and running the package

**Ensure you have a mongo server installing and running. You can either use it installed in your local system, using MongoDB Atlas, or via Docker.**

1. Copy the client environment example to `apps/client/.env.production` and fill in its settings. For a local server development run, use `apps/server/.env.development`.
2. For a server production run, supply `MONGO_URI` and the listening port as runtime environment variables. Server production startup does not load an environment file. Use non-production data for local tests.
3. Navigate to `apps/server` (i.e. `cd apps/server`) in your terminal. Run `npm run build`. Wait for it to finish.
4. Navigate to `apps/client` (i.e. `cd ../client`) in your terminal. Run `npm run build`. Wait for it to finish.
5. Ensure that the `serve` package is installed globally. If it isn't, install it by using `npm i serve -g`.
6. navigate to the root of the project (i.e. `cd ../..`) and run `turbo start`. The server and package should be running.

## Render server

- Supply the app’s dedicated MongoDB URI as the Render service’s `MONGO_URI` environment variable. Never commit that value. Use the intended existing database, not an empty replacement.
- The repository pins a supported Node.js 22 LTS patch. If Render has an explicit `NODE_VERSION` override, make it match the pinned version before the new build.
- Render supplies `PORT`. Configure the HTTP health check at `/healthz` after deploying this version. The server will only start listening after MongoDB connects and GraphQL initializes.
- Production does not seed records or create collections or indexes on startup. For browse-only recovery, the runtime identity needs only read access to the existing videos collection, never account access or write permissions. Configure that identity separately before attempting a hosted recovery.
- To reset and reseed local development data, run development mode with `RESEED_DB=true` and a disposable local database. Production and tests ignore this flag.

### Production access policy

This production build exposes video browsing and rankings only. There is no
authenticated server-side session in this version, so account operations,
uploads, and voting are unavailable in production. The development/test
schema retains local workflows, but no schema returns a password value.
