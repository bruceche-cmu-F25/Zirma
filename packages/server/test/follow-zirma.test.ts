/** The development node follows the trunk (scripts/follow-zirma.ts): a real git repository and its origin in a
 * temporary folder; installing, building, restarting and the node's health are stand-ins. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { followOnce, type FollowDeps, type FollowState } from "../../../scripts/follow-zirma.ts";

function repos() {
  const base = mkdtempSync(join(tmpdir(), "zirma-follow-"));
  const origin = join(base, "origin.git"), checkout = join(base, "checkout"), other = join(base, "other");
  const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  execFileSync("git", ["init", "--bare", "-q", "-b", "zirma", origin]);
  execFileSync("git", ["clone", "-q", origin, other], { stdio: "ignore" });
  for (const repo of [other]) { sh(repo, "config", "user.email", "t@example.com"); sh(repo, "config", "user.name", "T"); }
  const commit = (file: string, text: string) => { writeFileSync(join(other, file), text); sh(other, "add", "-A"); sh(other, "commit", "-q", "-m", file); sh(other, "push", "-q", "origin", "HEAD:zirma"); return sh(other, "rev-parse", "HEAD").trim(); };
  const first = commit("a.txt", "one\n");
  execFileSync("git", ["clone", "-q", "-b", "zirma", origin, checkout], { stdio: "ignore" });
  sh(checkout, "config", "user.email", "t@example.com"); sh(checkout, "config", "user.name", "T");
  return { checkout, commit, first, head: () => sh(checkout, "rev-parse", "HEAD").trim(), sh };
}

/** A stand-in node: `npm install` links node_modules, the interface builds only once they are linked, and a restart
 * brings the node up only on linked node_modules (and when `healthy` says so). */
function deps(repo: string, behave: { healthy?: (n: number) => boolean; npmFails?: string; stale?: boolean; down?: boolean } = {}) {
  let state: FollowState = {};
  const calls: string[] = [];
  let restarts = 0;
  let linked = !behave.stale;
  let up = !behave.down;
  const d: FollowDeps = {
    repo,
    git: (args) => { const done = spawnSync("git", args, { cwd: repo, encoding: "utf8" }); return { ok: done.status === 0, out: `${done.stdout}${done.stderr}` }; },
    npm: (args) => {
      const command = args.join(" ");
      calls.push(`npm ${command}`);
      if (behave.npmFails && command.includes(behave.npmFails)) return { ok: false, out: "" };
      if (args[0] === "install") linked = true;
      return { ok: command !== "run build:ui" || linked, out: "" };
    },
    restart: () => { restarts++; calls.push("restart"); up = linked && (behave.healthy?.(restarts) ?? true); },
    answers: async () => up,
    healthy: async () => up,
    load: () => state,
    save: (next) => { state = next; },
    log: () => {},
  };
  /** Someone brings the node up (or it goes down) outside a look. */
  const setUp = (answers: boolean) => { up = answers; };
  return { d, calls, state: () => state, setUp };
}

const INSTALL = "npm install --no-audit --no-fund";

test("nothing new and the node answers: nothing is done", async () => {
  const { checkout, first } = repos();
  const { d, calls, state } = deps(checkout);
  assert.deepEqual(await followOnce(d), { state: "current", at: first });
  assert.deepEqual(calls, []);
  assert.equal(state().running, first);
});

test("a new commit on zirma: fast-forwarded, packages installed (npm install, never npm ci), the interface built, the node restarted", async () => {
  const { checkout, commit, first, head } = repos();
  const next = commit("b.txt", "two\n");
  const { d, calls, state } = deps(checkout);
  assert.deepEqual(await followOnce(d), { state: "updated", from: first, to: next });
  assert.equal(head(), next);
  assert.deepEqual(calls, [INSTALL, "npm run build:ui", "restart"]);
  assert.equal(state().running, next);
});

test("node_modules behind the checkout, and the new commit changes no package file: installed anyway", async () => {
  const { checkout, commit, first } = repos();
  const next = commit("b.txt", "two\n");
  const { d, calls } = deps(checkout, { stale: true });
  assert.deepEqual(await followOnce(d), { state: "updated", from: first, to: next });
  assert.deepEqual(calls, [INSTALL, "npm run build:ui", "restart"]);
});

test("on the newest commit but the node does not answer (node_modules behind): installed, built and restarted there once", async () => {
  const { checkout, first } = repos();
  const { d, calls, state } = deps(checkout, { stale: true, down: true });
  assert.deepEqual(await followOnce(d), { state: "updated", from: first, to: first });
  assert.deepEqual(calls, [INSTALL, "npm run build:ui", "restart"]);
  assert.equal(state().running, first);
  assert.equal(state().failed, undefined);
  assert.deepEqual(await followOnce(d), { state: "current", at: first }, "the next look finds it answering");
  assert.equal(calls.length, 3);
});

test("on the newest commit, the node does not answer and does not come up: down, and not tried again on that commit", async () => {
  const { checkout, commit, first } = repos();
  const { d, calls, state } = deps(checkout, { down: true, healthy: (restarts) => restarts !== 1 });
  assert.deepEqual(await followOnce(d), { state: "down", at: first, why: "the node did not answer after the restart" });
  assert.equal(state().failed, first);
  assert.equal(state().running, undefined, "the state does not claim the node runs it");
  assert.deepEqual(await followOnce(d), { state: "down", at: first, why: `${first.slice(0, 8)} did not start last time; waiting for a newer commit` });
  assert.deepEqual(calls, [INSTALL, "npm run build:ui", "restart"], "one try per commit, not one every look");
  const fixed = commit("b.txt", "fixed\n");
  assert.deepEqual(await followOnce(d), { state: "updated", from: first, to: fixed }, "a newer commit is tried");
  assert.equal(state().running, fixed);
});

test("a commit that did not start answers after all (fixed by hand): current, and no longer marked failed", async () => {
  const { checkout, first } = repos();
  const { d, state, setUp } = deps(checkout, { down: true, healthy: () => false });
  assert.equal((await followOnce(d)).state, "down");
  assert.equal(state().failed, first);
  setUp(true);
  assert.deepEqual(await followOnce(d), { state: "current", at: first });
  assert.equal(state().running, first);
  assert.equal(state().failed, undefined);
});

test("on the newest commit, the node does not answer, and someone has changes in the checkout: left alone, said so", async () => {
  const { checkout, first } = repos();
  writeFileSync(join(checkout, "a.txt"), "someone is editing\n");
  const { d, calls, state } = deps(checkout, { down: true });
  assert.deepEqual(await followOnce(d), { state: "down", at: first, why: "the checkout has uncommitted changes" });
  assert.deepEqual(calls, []);
  assert.equal(state().failed, undefined, "someone's edits do not mark the commit as failed");
});

test("the new commit does not start: back to the one that ran, and not tried again until a newer one", async () => {
  const { checkout, commit, first, head } = repos();
  const bad = commit("b.txt", "broken\n");
  const { d, calls, state } = deps(checkout, { healthy: (restarts) => restarts !== 1 });
  assert.deepEqual(await followOnce(d), { state: "held", at: first, failed: bad, why: "the node did not answer after the restart" });
  assert.equal(head(), first, "the checkout is back where it ran");
  assert.deepEqual(calls, [INSTALL, "npm run build:ui", "restart", INSTALL, "npm run build:ui", "restart"], "packages are installed on the way back too");
  assert.equal(state().failed, bad);
  assert.equal((await followOnce(d)).state, "skipped", "the same broken commit is not tried again");
  const fixed = commit("c.txt", "fixed\n");
  assert.deepEqual(await followOnce(d), { state: "updated", from: first, to: fixed });
});

test("the interface does not build: nothing is restarted onto it", async () => {
  const { checkout, commit, first, head } = repos();
  commit("b.txt", "two\n");
  const { d } = deps(checkout, { npmFails: "build:ui" });
  const result = await followOnce(d);
  assert.equal(result.state, "held");
  assert.equal(head(), first);
});

test("someone's uncommitted changes, local commits, or another branch: left alone", async () => {
  const { checkout, commit, head, sh } = repos();
  commit("b.txt", "two\n");
  writeFileSync(join(checkout, "a.txt"), "someone is editing\n");
  const before = head();
  const { d, calls } = deps(checkout);
  assert.deepEqual(await followOnce(d), { state: "skipped", why: "the checkout has uncommitted changes" });
  assert.equal(head(), before);
  assert.equal(readFileSync(join(checkout, "a.txt"), "utf8"), "someone is editing\n");
  sh(checkout, "checkout", "-q", "--", "a.txt");
  // An untracked file is not a reason to wait (other tools leave files around).
  writeFileSync(join(checkout, "notes.tmp"), "x\n");
  sh(checkout, "commit", "-q", "--allow-empty", "-m", "local");
  assert.deepEqual(await followOnce(d), { state: "skipped", why: "the checkout has commits that are not on origin/zirma" });
  sh(checkout, "reset", "-q", "--hard", "HEAD~1");
  sh(checkout, "checkout", "-q", "-b", "feat/x");
  assert.deepEqual(await followOnce(d), { state: "skipped", why: "the checkout is on feat/x, not zirma" });
  assert.deepEqual(calls, []);
});
