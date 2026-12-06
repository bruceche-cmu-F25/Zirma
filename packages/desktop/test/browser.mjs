/** What the browser tests (*.e2e.mjs) share: the interface build they load, Chrome, and the home node behind the page,
 * either a real one on a throwaway world or none, with the test playing the requests it cares about. Run the tests
 * after npm run build:ui with Google Chrome installed; ZIRMA_UI_DIR=<folder> loads a build made elsewhere. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createHttpServer, openHome } from "@zirma/server";

/** The interface build the pages load: ZIRMA_UI_DIR, else packages/ui/dist. */
const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));

/** Google Chrome, closed when the test ends. */
export async function chrome(t) {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  return browser;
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
    /** Open the home node with these modules. An engine call fails the test unless `engine` answers it. `base` is its
     * address; `op` runs an operation as the page would and returns its result, failing the test if there is none or
     * it is an error; `server` may be closed mid-test, as a home node that went away. */
    async serve({ modules, engine = { submit: async () => assert.fail("Unexpected engine call") } }) {
      home = openHome({ dataDir, modules, engine });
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
