import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// api.ts names this window when it is first read; a test has none (as in client.test.ts).
(globalThis as { window?: unknown }).window ??= {};
const { ApiError } = await import("../src/api.ts");
const { failureKind, quietly } = await import("../src/failure.ts");

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
/** A failed request let go without a word (docs/design/errors.md §4.6). */
const SILENT = /\.catch\(\s*\(\)\s*=>\s*(\{\s*\}|null|undefined)\s*\)/g;


const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? sources(path) : /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [path] : [];
});

test("no failed request is let go without a word, except through quietly(work, why)", () => {
  const found: string[] = [];
  for (const path of sources(SRC)) {
    const count = readFileSync(path, "utf8").match(SILENT)?.length ?? 0;
    if (count) found.push(`${relative(SRC, path).split("\\").join("/")} (${count})`);
  }
  assert.deepEqual(found, [], "A request's failure is swallowed. Tell it (errors.md §4.1: useTell, or ReadFailed where a page would be empty) or use quietly(work, why).");
});

test("a failure's kind: not reached, said no, or anything else", () => {
  assert.equal(failureKind(new ApiError(0, "Can't reach the Zirma home node")), "offline");
  assert.equal(failureKind(new ApiError(409, "exists", "exists")), "refused");
  assert.equal(failureKind(new ApiError(404, "Not found")), "refused");
  assert.equal(failureKind(new ApiError(500, "Request failed (500)")), "broken");
  assert.equal(failureKind(new TypeError("x is undefined")), "broken");
  assert.equal(failureKind("nope"), "broken");
});

test("quietly settles either way and never fails, so what follows it still runs", async () => {
  assert.equal(await quietly(Promise.reject(new Error("no")), "best-effort"), undefined);
  assert.equal(await quietly(Promise.resolve(42), "receipt"), undefined);
  let after = false;
  await quietly(Promise.reject(new Error("no")), "best-effort").then(() => { after = true; });
  assert.ok(after);
});
