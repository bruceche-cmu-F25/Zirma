import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { dirLocks } from "../src/dir-lock.ts";

const place = (t: { after(fn: () => void): void }) => {
  const dir = mkdtempSync(join(tmpdir(), "zirma-dir-lock-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "models.lock");
};
const busy = () => new Error("busy");

test("two processes take turns: the second runs once the first has let go", async (t) => {
  const path = place(t);
  // Two lock sets over the same directory stand in for the home node and a worker.
  const home = dirLocks({ busy }), worker = dirLocks({ busy });
  const order: string[] = [];
  let release!: () => void;
  const first = home.locked(path, async () => { order.push("home in"); await new Promise<void>((done) => { release = done; }); order.push("home out"); });
  await new Promise((done) => setTimeout(done, 20));
  const second = worker.locked(path, async () => { order.push("worker in"); });
  await new Promise((done) => setTimeout(done, 100));
  assert.deepEqual(order, ["home in"], "the worker waits while the home node holds the lock");
  release();
  await Promise.all([first, second]);
  assert.deepEqual(order, ["home in", "home out", "worker in"]);
  assert.equal(existsSync(path), false, "let go after the last one");
});

test("calls in one process take turns without waiting on their own lock", async (t) => {
  const path = place(t);
  const locks = dirLocks({ busy, waitMs: 200 });
  const order: number[] = [];
  await Promise.all([1, 2, 3].map((n) => locks.locked(path, async () => { order.push(n); await new Promise((done) => setTimeout(done, 10)); })));
  assert.deepEqual(order, [1, 2, 3]);
});

test("one that fails lets go, and the next still runs", async (t) => {
  const path = place(t);
  const locks = dirLocks({ busy });
  await assert.rejects(locks.locked(path, async () => { throw new Error("refresh failed"); }), /refresh failed/);
  assert.equal(existsSync(path), false);
  assert.equal(await locks.locked(path, async () => "next"), "next");
});

test("a lock left by a process that died is taken once it is stale; a live one gives up with the caller's error", async (t) => {
  const path = place(t);
  mkdirSync(path);
  const old = (Date.now() - 60_000) / 1000;
  utimesSync(path, old, old);
  assert.equal(await dirLocks({ busy }).locked(path, async () => "taken"), "taken");

  mkdirSync(path);
  await assert.rejects(dirLocks({ busy, waitMs: 100 }).locked(path, async () => "never"), /busy/);
  assert.equal(existsSync(path), true, "another's lock is not removed");
});
