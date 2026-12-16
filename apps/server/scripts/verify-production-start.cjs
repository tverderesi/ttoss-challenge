const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: wait } = require("node:timers/promises");
const { MongoClient } = require("mongodb");

// These are synthetic local-only fixture credentials, not application secrets.
assert.equal(process.env.GITHUB_ACTIONS, "true", "Only run this fixture in its isolated CI job");
const mongoPort = process.env.FIXTURE_MONGO_PORT ?? "27017";
assert.match(mongoPort, /^\d{1,5}$/);
const root = new MongoClient(`mongodb://fixture-root:fixture-root-password@127.0.0.1:${mongoPort}/admin`, {
  serverSelectionTimeoutMS: 10000,
});
const fixtureUri = `mongodb://fixture-app:fixture-app-password@127.0.0.1:${mongoPort}/test?authSource=admin`;
const port = "19201";
const base = "http://127.0.0.1:" + port;

async function run() {
  let child;
  try {
    await root.connect();
    const admin = root.db("admin");
    const db = root.db("test");
    await db.createCollection("videos");
    await admin.command({
      createRole: "fixture-app-collections",
      privileges: [{ resource: { db: "test", collection: "videos" }, actions: ["find"] }],
      roles: [],
    });
    await admin.command({
      createUser: "fixture-app",
      pwd: "fixture-app-password",
      roles: [{ role: "fixture-app-collections", db: "admin" }],
    });

    child = spawn(process.execPath, ["dist/index.js"], {
      env: { ...process.env, NODE_ENV: "production", PORT: port, MONGO_URI: fixtureUri, RESEED_DB: "true" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", chunk => { output += chunk; });
    child.stderr.on("data", chunk => { output += chunk; });

    let ready;
    for (let attempt = 0; attempt < 60; attempt++) {
      if (child.exitCode !== null || child.signalCode) throw new Error("Fixture server exited: " + output.slice(-1000));
      ready = await fetch(base + "/healthz", { signal: AbortSignal.timeout(500) }).catch(() => null);
      if (ready?.ok) break;
      await wait(250);
    }
    assert.equal(ready?.status, 200, "The compiled server must become ready with the scoped account");
    assert.deepEqual(await ready.json(), { status: "ready" });
    const response = await fetch(base + "/graphql", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "{ videoCount }" }),
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { data: { videoCount: 0 } });
    const denied = await fetch(base + "/graphql", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "mutation { __typename }" }),
      signal: AbortSignal.timeout(5000),
    });
    const result = await denied.json();
    assert.ok(result.errors?.some(({ message }) => message.includes("not configured to execute mutation operation")));
    assert.deepEqual((await db.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name), ["videos"]);
    assert.equal(await db.collection("videos").countDocuments(), 0);
    console.log("Compiled production startup and video reads work with a find-only account; mutations, seeding, and collection creation stay off.");
  } finally {
    if (child && child.exitCode === null && !child.signalCode) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await Promise.race([exited, wait(3000)]);
    }
    await root.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
