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
/** A failed request let go without a word (docs/design/errors.md §4.6), a comment in the empty body included: a
 * reason belongs in quietly(work, why), where it is one of a few that are allowed. */
const SILENT = /\.catch\(\s*\(\)\s*=>\s*(\{\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*\}|null|undefined)\s*\)/g;
/** The same, handed to `.then` as what to do on failure: `.then(next, () => {})`. The first argument may hold calls
 * two deep (`(next) => setList(next.items)`). */
const SILENT_THEN = /\.then\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*?,\s*\(\)\s*=>\s*(\{\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*\}|null|undefined)\s*\)/g;
/** A caught failure's own words read out for showing (§4.3, §5): they are the home node's English, and may name a
 * path. Comparing them (`=== "denied"`) is fine. */
const RAW_MESSAGE = /\b(?:reason|error)(?: as Error\))?\.message\b(?!\s*[!=]==)/g;
/** An answer's `error` put on screen as it came (`setError(result.error)`). A module never answers one (it throws
 * `Refused`, refusals.md 3.1); what still carries one (a run's outcome) is said by its code. */
const RAW_ANSWER = /\b(?:set[A-Z]\w*|onError)\(\s*\w+\??\.error\s*\)/g;
/** Where a failure's own words are read on purpose: failure.ts keeps them as the tooltip, and the crash page shows
 * what broke in the interface itself (PR #103). */
const READS_WORDS = new Set(["failure.ts", "shell/Crash.tsx", "shell/crashLine.ts"]);


const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? sources(path) : /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [path] : [];
});

test("no failed request is let go without a word, except through quietly(work, why)", () => {
  const found: string[] = [];
  for (const path of sources(SRC)) {
    const text = readFileSync(path, "utf8");
    const count = (text.match(SILENT)?.length ?? 0) + (text.match(SILENT_THEN)?.length ?? 0);
    if (count) found.push(`${relative(SRC, path).split("\\").join("/")} (${count})`);
  }
  assert.deepEqual(found, [], "A request's failure is swallowed. Tell it (errors.md §4.1: useTell, or ReadFailed where a page would be empty) or use quietly(work, why).");
});

test("no failure is shown in the home node's own words, except as the tooltip failure.ts gives it", () => {
  const found: string[] = [];
  for (const path of sources(SRC)) {
    const name = relative(SRC, path).split("\\").join("/");
    if (READS_WORDS.has(name)) continue;
    const text = readFileSync(path, "utf8");
    const count = (text.match(RAW_MESSAGE)?.length ?? 0) + (text.match(RAW_ANSWER)?.length ?? 0);
    if (count) found.push(`${name} (${count})`);
  }
  assert.deepEqual(found, [], "A failure is shown as it came. Hand the failure itself to useProblem() / said() (shell/Problem.tsx), tell.failed, or failureWhy for a sentence.");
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
