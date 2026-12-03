import assert from "node:assert/strict";
import test from "node:test";
import { bootServer, readStartupConfig } from "../src/startup";

const mongoUri = "mongodb://localhost:27017/unit-test-fixture";

function fixture(mode: string, reseed = "true") {
  const calls: string[] = [];
  return {
    config: readStartupConfig({ NODE_ENV: mode, MONGO_URI: mongoUri, PORT: "10000", RESEED_DB: reseed }),
    calls,
    steps: {
      async connect(uri: string, options: { autoCreate: boolean; autoIndex: boolean }) {
        calls.push("connect");
        assert.equal(uri, mongoUri);
        assert.deepEqual(options, { autoCreate: mode !== "production", autoIndex: mode !== "production" });
      },
      async reseed() { calls.push("reseed"); },
      async bindGraphQL() { calls.push("graphql"); },
      async listen(port: number) { assert.equal(port, 10000); calls.push("listen"); },
    },
  };
}

test("uses Render PORT before the local override and validates required config", () => {
  assert.equal(readStartupConfig({ NODE_ENV: "production", MONGO_URI: mongoUri, PORT: "10000", EXPRESS_PORT: "4321" }).port, 10000);
  assert.equal(readStartupConfig({ MONGO_URI: mongoUri, EXPRESS_PORT: "4321" }).port, 4321);
  assert.throws(() => readStartupConfig({ NODE_ENV: "production", PORT: "10000" }), /^Error: MONGO_URI is required\.$/);
  assert.throws(() => readStartupConfig({ MONGO_URI: mongoUri, PORT: "65536" }), /port/i);
});

test("production cannot seed or create collections/indexes even if RESEED_DB was set", async () => {
  const { config, calls, steps } = fixture("production");
  await bootServer(config, steps);
  assert.deepEqual(calls, ["connect", "graphql", "listen"]);
});

test("the destructive reset is opt-in and development-only", async () => {
  for (const [mode, optIn, expected] of [
    ["development", "true", ["connect", "reseed", "graphql", "listen"]],
    ["development", "false", ["connect", "graphql", "listen"]],
    ["test", "true", ["connect", "graphql", "listen"]],
  ] as const) {
    const { config, calls, steps } = fixture(mode, optIn);
    await bootServer(config, steps);
    assert.deepEqual(calls, expected);
  }
});

test("database or GraphQL failure never opens a public listener", async () => {
  const { config, calls, steps } = fixture("production");
  await assert.rejects(bootServer(config, { ...steps, async connect() { throw new Error("fixture"); } }), /fixture/);
  assert.deepEqual(calls, []);
  await assert.rejects(bootServer(config, { ...steps, async bindGraphQL() { throw new Error("fixture"); } }), /fixture/);
  assert.deepEqual(calls, ["connect"]);
});
