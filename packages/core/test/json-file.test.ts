import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readJsonFile } from "../src/json-file.ts";
import { fileStore } from "../src/secrets.ts";

test("a missing file is a first start; a readable one is its value", () => {
  const dir = mkdtempSync(join(tmpdir(), "zirma-json-"));
  const path = join(dir, "state.json");
  assert.equal(readJsonFile(path), undefined);
  writeFileSync(path, '{"a":1}');
  assert.deepEqual(readJsonFile(path), { a: 1 });
});

test("an unreadable file is moved aside, not written over by the next save", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zirma-json-"));
  const path = join(dir, "secrets.json");
  writeFileSync(path, '{"google":"tok');
  const secrets = fileStore(path);
  assert.equal(await secrets.get("google"), undefined);
  await secrets.set("models", "{}");
  const aside = readdirSync(dir).filter((name) => name.startsWith("secrets.json.unreadable-"));
  assert.equal(aside.length, 1);
  assert.equal(readFileSync(join(dir, aside[0]!), "utf8"), '{"google":"tok');
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { models: "{}" });
});
