/** Drives the real Mac app against an isolated development world and checks
 * step 2's acceptance. It opens real windows on this Mac, installs a launchd
 * agent for that world (removed at the end), and makes real model calls
 * through the user's Pi setup.
 *
 *   node packages/desktop/test/desktop.e2e.ts [--keep]
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { _electron as electron, type ElectronApplication, type Page } from "playwright-core";
import type { StateResponse, SubmitRunResponse } from "@zirma/protocol";

// Not 7481: the ingress for other devices is ten above, and 7491 is the development node's own port.
const PORT = 7461;
const dataDir = mkdtempSync(join(process.env.ZIRMA_E2E_TMP ?? tmpdir(), "zirma-desktop-e2e-"));
const label = `zirma.home-node.${createHash("sha256").update(dataDir).digest("hex").slice(0, 8)}`;
const plist = join(homedir(), "Library", "LaunchAgents", `${label}.plist`);
const base = `http://127.0.0.1:${PORT}`;
const appDir = fileURLToPath(new URL("..", import.meta.url));
const electronPath = (await import("electron")).default as unknown as string;
const shots = process.env.ZIRMA_E2E_SHOTS ?? dataDir;

const step = (text: string) => console.log(`\n▸ ${text}`);
const ok = (text: string) => console.log(`  ✓ ${text}`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function state(): Promise<StateResponse> {
  return await (await fetch(`${base}/api/state`)).json() as StateResponse;
}
async function waitFor<T>(what: string, check: () => Promise<T | null | undefined | false>, ms = 60_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await check().catch(() => null);
    if (value) return value;
    if (Date.now() > until) throw new Error(`Timed out waiting for: ${what}`);
    await sleep(300);
  }
}
function world<T>(read: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(join(dataDir, "world.sqlite"), { readOnly: true });
  try { return read(db); } finally { db.close(); }
}
const launchdLoaded = () => {
  try { execFileSync("/bin/launchctl", ["print", `gui/${process.getuid!()}/${label}`], { stdio: "ignore" }); return true; } catch { return false; }
};

async function launch(): Promise<ElectronApplication> {
  return electron.launch({
    executablePath: electronPath,
    args: [appDir],
    env: { ...process.env, ZIRMA_DATA_DIR: dataDir, ZIRMA_PORT: String(PORT), ZIRMA_AWAY_MINUTES: "0.05" } as Record<string, string>,
    timeout: 60_000,
  });
}
async function mainWindow(app: ElectronApplication): Promise<Page> {
  return waitFor("the main window", async () => app.windows().find((page) => page.url() === `${base}/`) ?? null);
}

let app: ElectronApplication | null = null;
try {
  step("First open: the app installs the home node under launchd and starts it");
  app = await launch();
  const main = await mainWindow(app);
  // The app tells the home node how long the Mac has been left untouched, and a result is only said to someone who
  // is here (attention.md). Nobody touches the Mac during this run, so here it always answers: just now.
  await app.evaluate(({ powerMonitor }) => {
    powerMonitor.getSystemIdleTime = () => 0;
    powerMonitor.getSystemIdleState = () => "active";
  });
  assert.ok(launchdLoaded(), "launchd agent loaded");
  assert.ok(existsSync(plist), "plist written");
  ok(`launchd agent ${label} is loaded and answers on :${PORT}`);
  // A new world opens on the first-run walkthrough (ui shell/FirstRun.tsx); this run is about what is behind it.
  await fetch(`${base}/api/settings`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId: crypto.randomUUID(), patch: { firstRunAt: new Date().toISOString() } }) });
  // Somewhere to talk to Zirma is up: the bar under the page, or the panel's own field if it was left open.
  await main.waitForSelector(".ask-form textarea, .composer textarea");
  await main.screenshot({ path: join(shots, "main.png") });
  // No figure on the desktop (status-and-speech.md §3, 2026-12-09): the main window is the app's only window.
  assert.equal(app.windows().length, 1, "one window");
  ok("the main window is up, and it is the only one");

  step("Locking the screen and coming back greets once, as a notification");
  await sleep(500);
  await app.evaluate(({ powerMonitor }) => powerMonitor.emit("lock-screen"));
  await sleep(3500); // longer than ZIRMA_AWAY_MINUTES (3 s)
  await app.evaluate(({ powerMonitor }) => powerMonitor.emit("unlock-screen"));
  await waitFor("the welcome", async () => world((db) => db.prepare("SELECT 1 FROM core_notices WHERE kind = 'welcome' AND state != 'pending'").get()) ?? null, 10_000);
  // A second unlock, a heartbeat: nobody is greeted again.
  await app.evaluate(({ powerMonitor }) => powerMonitor.emit("unlock-screen"));
  await sleep(1500);
  const welcomes = world((db) => db.prepare("SELECT state, claimed_by FROM core_notices WHERE kind = 'welcome'").all());
  assert.equal(welcomes.length, 1, "exactly one welcome");
  assert.ok(["presented", "acknowledged"].includes(String(welcomes[0].state)), `the welcome was shown (${welcomes[0].state})`);
  assert.match(String(welcomes[0].claimed_by), /^mac-/);
  ok("one welcome, presented by this Mac");

  step("A conversation's result is not said: it waits as an unread reply (status-and-speech.md)");
  await app.evaluate(({ BrowserWindow }, port) => BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().endsWith(`:${port}/`))?.hide(), PORT);
  await sleep(800);
  const first = await (await fetch(`${base}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: "e2e-notify", goal: "加一个待办：给自行车打气，做完告诉我。" }) })).json() as SubmitRunResponse;
  await waitFor("the run to finish", async () => (await state()).runs.find((run) => run.id === first.run.id)?.state === "completed", 120_000);
  const after = await state();
  assert.equal(after.notices.some((notice) => notice.payload.runId === first.run.id), false, "no notice for a conversation's result");
  assert.equal(after.conversations.find((conversation) => conversation.id === first.run.conversationId)?.unreadReplyId, first.run.id);
  ok("the run finished, nothing was said, and its conversation shows an unread reply");

  step("Quitting the app does not stop a run in progress");
  const second = await (await fetch(`${base}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: "e2e-quit", goal: "加一个待办：周六去取快递" }) })).json() as SubmitRunResponse;
  await waitFor("the run to start", async () => (await state()).runs.find((run) => run.id === second.run.id)?.state === "running");
  await app.close();
  app = null;
  ok("app quit while the run was running");
  const finished = await waitFor("the run to finish without the app", async () => {
    const run = (await state()).runs.find((candidate) => candidate.id === second.run.id);
    return run && ["completed", "failed"].includes(run.state) ? run : null;
  }, 120_000);
  assert.equal(finished.state, "completed");
  ok(`run completed with the app closed: ${finished.outcome?.reply ?? ""}`);
  const todos = (await state()).modules.todo as { todos: Array<{ title: string }> };
  ok(`todos now: ${todos.todos.map((todo) => todo.title).join(" / ")}`);

  step("Opening the app again finds the running node instead of starting another");
  app = await launch();
  await mainWindow(app);
  const agents = execFileSync("/bin/sh", ["-c", `pgrep -f "cli.ts serve --port ${PORT}" | wc -l`], { encoding: "utf8" }).trim();
  assert.equal(agents, "1", "one home node process");
  ok("one home node, reused");
  await app.close();
  app = null;
  console.log(`\nAll step 2 checks passed. Screenshots: ${shots}`);
} finally {
  await app?.close().catch(() => {});
  if (!process.argv.includes("--keep")) {
    try { execFileSync("/bin/launchctl", ["bootout", `gui/${process.getuid!()}/${label}`], { stdio: "ignore" }); } catch { /* not loaded */ }
    rmSync(plist, { force: true });
    console.log(`Removed the test launchd agent ${label}.`);
  }
}
