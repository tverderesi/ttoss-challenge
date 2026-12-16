const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: wait } = require("node:timers/promises");
const { MongoClient } = require("mongodb");

// These are synthetic local-only fixture credentials, not application secrets.
assert.equal(process.env.GITHUB_ACTIONS, "true", "Only run this fixture in its isolated CI job");
const root = new MongoClient("mongodb://fixture-root:fixture-root-password@127.0.0.1:27017/admin", {
  serverSelectionTimeoutMS: 10000,
});
const fixtureUri = "mongodb://fixture-app:fixture-app-password@127.0.0.1:27017/test?authSource=admin";
const port = "19201";
const base = "http://127.0.0.1:" + port;

async function run() {
  let child;
  try {
    await root.connect();
    const admin = root.db("admin");
    const db = root.db("test");
    await db.createCollection("users");
    await db.createCollection("videos");
    await db.collection("users").createIndex({ username: 1 }, { unique: true });
    const videos = db.collection("videos");
    await videos.insertMany([
      { title: "Fixture lower", rating: 1000, url: "about:blank", src: "about:blank" },
      { title: "Fixture higher", rating: 1020, url: "about:blank", src: "about:blank" },
    ]);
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
    const capability = await fetch(base + "/capabilities", { signal: AbortSignal.timeout(5000) });
    assert.equal(capability.status, 200);
    assert.deepEqual(await capability.json(), { videoWritesEnabled: false });
    const gql = async query => {
      const response = await fetch(base + "/graphql", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query }),
        signal: AbortSignal.timeout(5000),
      });
      return { status: response.status, body: await response.json() };
    };
    assert.deepEqual(await gql('{ videoCount videos(first: 2, sort: { field: "rating", order: "desc" }) { edges { node { title } } } }'), {
      status: 200,
      body: {
        data: { videoCount: 2, videos: { edges: [
          { node: { title: "Fixture higher" } },
          { node: { title: "Fixture lower" } },
        ] } },
      },
    });
    for (const [query, explanation] of [
      ["{ users { id } }", /Cannot query field "users"/],
      ["mutation { __typename }", /not configured to execute mutation/],
    ]) {
      const denied = await gql(query);
      assert.ok([200, 400].includes(denied.status));
      assert.equal(denied.body.data ?? null, null);
      assert.match(denied.body.errors?.[0]?.message ?? "", explanation);
    }
    assert.equal(await db.collection("users").countDocuments(), 0);
    assert.equal(await videos.countDocuments(), 2);
    console.log("Compiled server verified: videos-only read role, rankings, denied account/write operations, and no seeding.");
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
