import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { isObjectType, parse, validate, validateSchema } from "graphql";
import { serverSchemaFor } from "../src/graphql/schema/publicVideoSchema";

test("production and unknown modes expose only the four public video reads", () => {
  for (const mode of ["production", undefined, "unknown"]) {
    const schema = serverSchemaFor(mode);
    assert.deepEqual(validateSchema(schema), []);
    assert.deepEqual(Object.keys(schema.getQueryType()!.getFields()).sort(), ["twoRandomVideos", "video", "videoCount", "videos"]);
    assert.equal(schema.getMutationType(), undefined);
    assert.equal(schema.getType("User"), undefined);
  }
});

test("the development/test schema keeps app operations but cannot serialize passwords", () => {
  for (const mode of ["development", "test"]) {
    const schema = serverSchemaFor(mode);
    assert.deepEqual(validateSchema(schema), []);
    assert.ok(schema.getMutationType());
    const user = schema.getType("User");
    assert.ok(isObjectType(user));
    assert.equal(user.getFields().password, undefined);
  }
});

test("the actual Relay browsing, ranking and count query sources validate in production", () => {
  const queries = readFileSync("../client/src/graphql/queries/Videos.ts", "utf8");
  const documents = [...queries.matchAll(/graphql\x60([\s\S]+?)\x60/g)].map(match => match[1]);
  assert.equal(documents.length, 3);
  for (const document of documents) {
    assert.deepEqual(validate(serverSchemaFor("production"), parse(document)), []);
  }
});
