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

/** The ones still waiting for the bottom line (E2: your actions) or for an empty page to say so (E3: reads), by file.
 * A count may only go down, and when it does this list goes down with it; E4 leaves it empty. */
const NOT_YET: Record<string, number> = {
  "App.tsx": 1,
  "views/chats/Chats.tsx": 1,
  "conversation/Conversation.tsx": 1,
  "views/dev/Dev.tsx": 3,
  "shell/SourceBar.tsx": 1,
  "views/dev/Terminal.tsx": 1,
  "pages/calendar/useEventCards.ts": 1,
  "pages/goal/Goals.tsx": 1,
  "pages/mail/Reader.tsx": 1,
  "pages/note/Notes.tsx": 17,
  "pages/note/Tidy.tsx": 1,
  "pages/note/addresses.ts": 1,
  "shell/AskBar.tsx": 2,
  "workspace/useConversations.ts": 1,
  "workspace/useTalk.ts": 1,
};

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? sources(path) : /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [path] : [];
});

test("no failed request is let go without a word, except through quietly() and the ones listed as not yet told", () => {
  const found: Record<string, number> = {};
  for (const path of sources(SRC)) {
    const count = readFileSync(path, "utf8").match(SILENT)?.length ?? 0;
    if (count) found[relative(SRC, path).split("\\").join("/")] = count;
  }
  for (const [file, count] of Object.entries(found)) {
    assert.ok(file in NOT_YET, `${file}: a request's failure is swallowed (${count}). Tell it (errors.md §4.1) or use quietly(work, why).`);
    assert.ok(count <= NOT_YET[file]!, `${file}: ${count} swallowed failures, ${NOT_YET[file]} allowed. A new one: tell it, or quietly(work, why).`);
  }
  for (const [file, allowed] of Object.entries(NOT_YET)) {
    assert.equal(found[file] ?? 0, allowed, `${file}: now ${found[file] ?? 0}, listed ${allowed}. Lower NOT_YET to match.`);
  }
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
