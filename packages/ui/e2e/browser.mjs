/** What the browser tests (*.e2e.mjs) share: the interface build they load, Chrome, and the home node behind the page,
 * either a real one on a throwaway world or none, with the test playing the requests it cares about. Run the tests
 * after npm run build:ui with Google Chrome installed; ZIRMA_UI_DIR=<folder> loads a build made elsewhere.
 * ZIRMA_E2E_FAILURES=<folder> keeps a picture of every page a failing test had open (CI sets it and keeps the folder). */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createHttpServer, openHome } from "@zirma/server";

/** The interface build the pages load: ZIRMA_UI_DIR, else packages/ui/dist. */
const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../dist", import.meta.url));

/** Where a failing test leaves what its pages looked like; unset, nothing is kept. */
const failures = process.env.ZIRMA_E2E_FAILURES;

/** Google Chrome, closed when the test ends. A test that failed first leaves a picture of each page it had open, and
 * what failed with their addresses, in ZIRMA_E2E_FAILURES: a test that fails now and then on a slow CI runner and not
 * here (notes-connect, notes-put) can then be looked at as it was. */
export async function chrome(t) {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(async () => {
    if (failures && !t.passed) await keepFailure(t, browser).catch((error) => console.error(`[e2e] keeping the failure: ${error}`));
    await browser.close();
  });
  return browser;
}

async function keepFailure(t, browser) {
  mkdirSync(failures, { recursive: true });
  // The file and the test, and when: a file run again after failing keeps both tries.
  const stem = `${basename(process.argv[1] ?? "test", ".e2e.mjs")}--${t.name}`.replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(0, 120) + `--${Date.now()}`;
  const pages = browser.contexts().flatMap((context) => context.pages());
  const lines = [`${t.fullName ?? t.name}`, "", String(t.error?.stack ?? t.error ?? "failed"), ""];
  for (const [index, page] of pages.entries()) {
    lines.push(`page ${index + 1}: ${page.url()}`);
    await page.screenshot({ path: join(failures, `${stem}--${index + 1}.png`), timeout: 5000 }).catch((error) => lines.push(`  no picture: ${error.message.split("\n")[0]}`));
  }
  writeFileSync(join(failures, `${stem}.txt`), `${lines.join("\n")}\n`);
}

/** Waits for the animations running now to end: those of the whole page, or of what a locator finds and everything in
 * it. One cancelled on the way counts as ended, though its `finished` rejects: the Code page's field of characters
 * fades between two canvases every 250 ms, and a fade turned round before its end is cancelled. For the same reason
 * animations that start meanwhile are not waited for (that field never stops), nor is one that never ends. */
export function settled(target) {
  return target.evaluate((root) => Promise.allSettled((root ?? document).getAnimations({ subtree: true })
    .filter((one) => one.effect?.getComputedTiming().endTime !== Infinity)
    .map((one) => one.finished)).then(() => undefined));
}

/** Switches between Chinese and English on a desktop by ⌘K's command, from any page, without moving the pointer. Its
 * words are in both languages, so one search finds it in either. */
export async function switchLanguageByKeys(page) {
  await page.keyboard.press("ControlOrMeta+k");
  await page.locator(".palette input").fill("Switch to");
  await page.locator(".palette [data-kind=command]").first().dispatchEvent("click");
  await page.locator(".palette").waitFor({ state: "detached" });
}

/** A throwaway world for a real home node. `dataDir` is its folder, for modules that keep files in it; `serve` opens
 * the node on it and serves the interface on a free port. When the test ends, what was passed to `onEnd` runs first
 * (to let go of a stand-in model still holding a run), then the server and the node close and the folder goes. */
export function throwawayWorld(t, name) {
  const dataDir = mkdtempSync(join(tmpdir(), `zirma-${name}-test-`));
  const ends = [];
  let home = null, server = null;
  t.after(async () => {
    for (const end of ends) await end();
    if (server) {
      server.closeAllConnections();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
    }
    home?.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  return {
    dataDir,
    onEnd(end) { ends.push(end); },
    /** Open the home node with these modules. An engine call fails the test unless `engine` answers it. `services`: the
     * outside services the node has (a stand-in Google), none unless given. `base` is its
     * address; `op` runs an operation as the page would and returns its result, failing the test if there is none or
     * it is an error; `server` may be closed mid-test, as a home node that went away. */
    async serve({ modules, engine = { submit: async () => assert.fail("Unexpected engine call") }, services }) {
      home = openHome({ dataDir, modules, engine, ...(services ? { services } : {}) });
      server = createHttpServer(home, { port: 0, uiDir });
      await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
      const base = `http://127.0.0.1:${server.address().port}`;
      let sent = 0;
      const op = async (operation, input) => {
        const response = await fetch(`${base}/api/ops/${operation}`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requestId: `seed-${++sent}`, input }),
        });
        const answer = (await response.json()).result;
        assert.ok(answer && !answer.error, `${operation}: ${JSON.stringify(answer)}`);
        return answer;
      };
      return { home, base, op, server };
    },
  };
}

/** The page with no home node behind it: the interface comes from the build and the node's requests get what an idle
 * node on this computer says (this device, not locked, no events, nothing else). `state` answers /api/state; it is
 * read at each request, so a test may change it, or it may be a function of the request. A test plays the requests it
 * cares about by routing them itself after this, handing the rest on with `route.fallback()`. Open the page at any
 * origin, such as https://zirma.test/. */
export async function withoutNode(target, state) {
  await target.route("**/*", (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === "/api/state") return route.fulfill({ json: typeof state === "function" ? state(request) : state });
    if (pathname === "/api/remote") return route.fulfill({ json: { local: true } });
    if (pathname === "/api/device/web-lock") return route.fulfill({ json: { enabled: false, locked: false, expiresAt: null } });
    if (pathname === "/api/events") return route.fulfill({ status: 204 });
    if (pathname.startsWith("/api/")) return route.fulfill({ json: {} });
    return route.fulfill({ path: join(uiDir, pathname.slice(1) || "index.html") });
  });
}
