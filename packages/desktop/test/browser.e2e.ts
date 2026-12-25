/** Tries the browser panes (src/browser.ts) in a real Electron, against sites made up here: what they rest on is how
 * Chromium behaves (two views side by side, a page's history put back, a pop-up that answers its opener, cookies that
 * outlive the app). Each case is its own Electron run on a throwaway folder; nothing of Zirma's is started, no real
 * site is reached: every *.test name leads to this machine. Run it by itself: its windows need the keyboard, and on a
 * busy machine a page answers too late to be closed or typed in.
 *
 *   node packages/desktop/test/browser.e2e.ts
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

type Case = "panes" | "room" | "popup" | "guards" | "sign-in" | "sign-in-kept";

/** The least a PDF can be: one empty page. */
const PAPER = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]>>endobj
trailer<</Root 1 0 R>>
%%EOF`;

/** The made-up sites. `app` signs in through a pop-up on `accounts`; both remember it in a cookie, `app` also in its
 * own storage. `other` signs in by itself. */
function site(host: string, path: string, cookies: string, own: string): { body: string; cookie?: string[]; type?: string } {
  const who = /session=(\w+)/.exec(cookies)?.[1];
  if (path === "/file") return { body: "x", type: "application/octet-stream" };
  if (path === "/paper.pdf") return { body: PAPER, type: "application/pdf" };
  if (host.startsWith("accounts.")) return {
    cookie: ["id=me; HttpOnly; Path=/; Max-Age=99999; Domain=identity.test"],
    // It names another site in its title, as a page that would mislead does.
    body: `<title>https://bank.test</title><p>Sign in<script>setTimeout(() => { opener.postMessage("ada", "*"); close(); }, 500)</script>`,
  };
  if (path === "/in") return { cookie: ["session=ada; HttpOnly; Path=/; Max-Age=99999"], body: `<title>Signed in</title>` };
  return { body: `<title>${host} ${path}</title><body style="margin:0;height:4000px;background:linear-gradient(#fff,#88f)">
    <p id="who">${who ? `Hello ${who}` : "Signed out"}</p><form><input id="name"><input value="as it came"></form>
    <button id="popup" onclick="window.open('//accounts.identity.test:' + location.port + '/', 'signin', 'width=420,height=520')">Sign in with…</button>
    <button id="empty" onclick="const w = window.open('about:blank', 'later', 'popup'); w.location = '//accounts.identity.test:' + location.port + '/'">Sign in with… later</button>
    <button id="zirma" onclick="window.open('${own}/', 'z', 'width=420,height=520')">Zirma</button>
    <button id="ask" onclick="Notification.requestPermission().then((answer) => { document.title = answer })">Ask</button>
    <a id="tab" href="/next" target="_blank">Next</a><a id="here" href="/next">Next</a><a id="file" href="/file" download>File</a>
    <script>addEventListener("message", (event) => { document.title = "answer " + event.data; })</script>` };
}

if (process.versions.electron) {
  const { app, BrowserWindow, session, webContents } = await import("electron");
  const { Browser } = await import("../src/browser.ts");
  const which = process.argv.at(-1) as Case;
  app.setPath("userData", process.env.ZIRMA_E2E_DATA!);
  app.commandLine.appendSwitch("host-resolver-rules", "MAP *.test 127.0.0.1");
  app.on("window-all-closed", () => { /* as the Mac app */ });
  const port = Number(process.env.ZIRMA_E2E_PORT), own = `http://127.0.0.1:${port}`;
  const at = (host: string, path = "/") => `http://${host}.test:${port}${path}`;
  const note = (line: string) => process.stdout.write(`${line}\n`);
  const until = async (what: string, check: () => unknown) => {
    for (let tried = 0; tried < 160; tried++) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 50)); }
    throw new Error(`never: ${what}`);
  };
  const LEFT = { x: 0, y: 0, width: 440, height: 600 }, RIGHT = { x: 450, y: 0, width: 440, height: 600 };

  const start = async () => {
    const window = new BrowserWindow({ width: 900, height: 640 });
    const pressed: string[] = [];
    const browser = new Browser(window, { own, onState: () => {}, onPress: (id) => pressed.push(id) });
    const { panes } = browser;
    /** The web contents open at an address, and what a script in it answers. */
    const pageAt = (url: string) => webContents.getAllWebContents().find((contents) => !contents.isDestroyed() && contents.getURL() === url);
    const run = (url: string, script: string) => pageAt(url)!.executeJavaScript(script, true) as Promise<unknown>;
    const open = async (id: string, url: string, where = LEFT) => {
      panes.go(id, url);
      panes.show(id, where);
      await until(`${url} in ${id}`, () => panes.state(id).url === url && !panes.state(id).loading);
      await panes.settled();
    };
    const type = (url: string, text: string) => { for (const key of text) { pageAt(url)!.sendInputEvent({ type: "keyDown", keyCode: key }); pageAt(url)!.sendInputEvent({ type: "char", keyCode: key }); pageAt(url)!.sendInputEvent({ type: "keyUp", keyCode: key }); } };

    if (which === "panes") {
      await open("a", at("a"));
      await open("b", at("b"), RIGHT);
      assert.deepEqual([panes.where("a").url, panes.where("b").url], [at("a"), at("b")]);
      assert.deepEqual(window.contentView.children.map((view) => view.getBounds()), [LEFT, RIGHT]);
      for (const type of ["mouseDown", "mouseUp"] as const) {
        assert.deepEqual(pressed, []);
        pageAt(at("b"))!.sendInputEvent({ type, x: 200, y: 400, button: "left", clickCount: 1 });
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.deepEqual(pressed, ["b"], "told once the button is up");
      note("two side by side, and which one was pressed");
      await run(at("a"), "here.click()");
      await until("a went on", () => panes.state("a").url === at("a", "/next") && !panes.state("a").loading);
      assert.equal(panes.state("b").canGoBack, false);
      panes.back("a");
      await until("a came back", () => panes.state("a").url === at("a") && !panes.state("a").loading);
      assert.equal(panes.state("a").canGoForward, true);
      note("each has its own history");
      await run(at("b"), "scrollTo(0, 900)");
      const took: number[] = [];
      for (let i = 0; i < 3; i++) { const from = performance.now(); assert.match(await panes.picture("b") ?? "", /^data:image\/jpeg;base64,.{1000}/); took.push(Math.round(performance.now() - from)); }
      panes.hide("b");
      assert.equal(await panes.picture("b"), null);
      panes.show("b", RIGHT);
      assert.equal(await run(at("b"), "scrollY"), 900);
      note(`a picture, and back where it was scrolled to (pictures took ${took.join(", ")} ms)`);
      assert.match((await panes.read("a")).text ?? "", /Signed out/);
      note("read by its name");
    }

    if (which === "room") {
      for (const id of ["a", "b", "c", "d"]) { await open(id, at(id)); if (id === "a") { await run(at("a"), "scrollTo(0, 700)"); await new Promise((resolve) => setTimeout(resolve, 1300)); } panes.hide(id); }
      await open("e", at("e"));
      assert.equal(pageAt(at("a")), undefined);
      assert.equal(["b", "c", "d", "e"].every((id) => pageAt(at(id))), true);
      note("a fifth closes the one used longest ago");
      await run(at("e"), "document.querySelector('#name').focus()");
      type(at("e"), "half");
      await until("typed", async () => await run(at("e"), "document.querySelector('#name').value") === "half");
      panes.hide("e");
      panes.show("a", LEFT);
      await until("a is back", () => panes.state("a").url === at("a") && !panes.state("a").loading);
      await until("where it was scrolled to", async () => await run(at("a"), "scrollY") === 700);
      note("shown again, it is where it was");
      panes.hide("a");
      for (const id of ["f", "g", "h", "i"]) { await open(id, at(id)); panes.hide(id); }
      assert.equal(await run(at("e"), "document.querySelector('#name').value"), "half");
      assert.equal(["a", "b", "c", "d", "f"].some((id) => pageAt(at(id))), false);
      note("one with a form being filled in is kept, and those that are not are not");
      await run(at("e"), "document.querySelector('#name').value = ''");
      await open("j", at("j"));
      assert.equal(pageAt(at("e")), undefined);
      note("once the form is empty it goes too");
      // A PDF is drawn by a page within the page, which has no form to ask about.
      await open("paper", at("paper", "/paper.pdf"));
      panes.hide("paper");
      await new Promise((resolve) => setTimeout(resolve, 500));
      for (const id of ["k", "l", "m", "n"]) { await open(id, at(id)); panes.hide(id); }
      assert.equal(pageAt(at("paper", "/paper.pdf")), undefined);
      note("a PDF goes as any other page");
    }

    if (which === "popup") {
      await open("a", at("app"));
      for (const button of ["popup", "empty"]) {
        await run(at("app"), "document.title = ''");
        void run(at("app"), `void document.querySelector('#${button}').click()`);
        await until("a window", () => BrowserWindow.getAllWindows().length === 2);
        const popup = BrowserWindow.getAllWindows().find((one) => one !== window)!;
        await until("its address", () => popup.isDestroyed() || popup.getTitle() === `http://accounts.identity.test:${port}`);
        assert.equal(popup.isDestroyed(), false, "titled before it closed");
        assert.equal(popup.getParentWindow(), window);
        assert.equal(popup.webContents.session, session.fromPartition("persist:alfred-browser"));
        if (button === "popup") assert.deepEqual(popup.getContentSize(), [420, 520]);
        await until("closed by the site", () => BrowserWindow.getAllWindows().length === 1);
        await until("the answer", () => panes.state("a").title === "answer ada");
        assert.equal(panes.state("a").url, at("app"), "the page that asked is still there");
      }
      note("the answer reaches the page that asked, and the window is gone");
      void run(at("app"), "void tab.click()");
      await until("in the pane", () => panes.state("a").url === at("app", "/next"));
      assert.equal(BrowserWindow.getAllWindows().length, 1);
      note("a new-tab link opens in the pane");
      // The page that opened a window takes it along.
      await run(at("app", "/next"), "void window.open('about:blank', 'left', 'width=420,height=520')");
      await until("a window", () => BrowserWindow.getAllWindows().length === 2);
      panes.close("a");
      await until("gone with its page", () => BrowserWindow.getAllWindows().length === 1);
      note("a window goes with the page that opened it");
      // Closing the main window only hides it (windows.ts): a sign-in under way is there again with it.
      await open("b", at("b"));
      await run(at("b"), "void window.open('about:blank', 'left', 'width=420,height=520')");
      await until("a window", () => BrowserWindow.getAllWindows().length === 2);
      const popup = BrowserWindow.getAllWindows().find((one) => one !== window)!;
      window.hide();
      await until("both away", () => !window.isVisible() && !popup.isVisible());
      window.show();
      await until("both back", () => window.isVisible() && popup.isVisible());
      popup.destroy();
      note("hidden and shown with the main window");
    }

    if (which === "guards") {
      await open("a", at("app"));
      await run(at("app"), "void document.querySelector('#zirma').click()");
      await run(at("app"), `void (location.href = ${JSON.stringify(own)})`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      assert.equal(BrowserWindow.getAllWindows().length, 1);
      assert.equal(panes.state("a").url, at("app"));
      note("Zirma's own address opens nowhere");
      await run(at("app"), "void (window.w = window.open('about:blank', 'later', 'popup'))");
      await until("a window", () => BrowserWindow.getAllWindows().length === 2);
      const popup = BrowserWindow.getAllWindows().find((one) => one !== window)!;
      await run(at("app"), `void (w.location = ${JSON.stringify(own)})`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      assert.ok(!popup.webContents.getURL().startsWith(own), popup.webContents.getURL());
      popup.destroy();
      note("nor in a pop-up sent there after it opened");
      let saved = 0;
      session.fromPartition("persist:alfred-browser").on("will-download", (event) => { if (!event.defaultPrevented) saved++; });
      await run(at("app"), "void document.querySelector('#file').click()");
      await run(at("app"), "void ask.click()");
      await until("the answer", () => panes.state("a").title === "denied");
      assert.equal(saved, 0);
      note("no permission, no download");
    }

    if (which === "sign-in") {
      assert.deepEqual(await browser.sites(), []);
      await open("other", at("other", "/in"));
      panes.hide("other");
      await open("app", at("app", "/in"));
      await run(at("app", "/in"), "localStorage.token = 'kept'");
      await open("app", at("app"));
      assert.match((await panes.read("app")).text ?? "", /Hello ada/);
      void run(at("app"), "void document.querySelector('#popup').click()");
      await until("the answer", () => panes.state("app").title === "answer ada");
      assert.deepEqual(await browser.sites(), ["app.test", "identity.test", "other.test"]);
      await session.fromPartition("persist:alfred-browser").cookies.flushStore();
      note("three sites");
    }

    if (which === "sign-in-kept") {
      assert.deepEqual(await browser.sites(), ["app.test", "identity.test", "other.test"]);
      await open("app", at("app"));
      await open("other", at("other"), RIGHT);
      assert.match((await panes.read("app")).text ?? "", /Hello ada/);
      note("still signed in after the app was closed");
      await browser.signOut("app.test");
      assert.deepEqual(await browser.sites(), ["identity.test", "other.test"]);
      await until("opened anew", () => panes.state("app").url === at("app") && !panes.state("app").loading);
      assert.match((await panes.read("app")).text ?? "", /Signed out/);
      assert.equal(await run(at("app"), "localStorage.token"), undefined);
      assert.match((await panes.read("other")).text ?? "", /Hello ada/);
      note("signed out of one, and only of that one");
      await browser.signOut(null);
      assert.deepEqual(await browser.sites(), []);
      await until("opened anew", () => panes.state("other").url === at("other") && !panes.state("other").loading);
      assert.match((await panes.read("other")).text ?? "", /Signed out/);
      note("signed out of all");
    }
  };
  // Not awaited at the top: Electron is ready only once this file has loaded.
  void app.whenReady().then(start).then(() => app.exit(0), (error: unknown) => { console.error(error); app.exit(1); });
} else {
  const { after, before, test } = await import("node:test");
  const electron = (await import("electron")).default as unknown as string;
  const folders: string[] = [];
  const folder = () => { const made = mkdtempSync(join(tmpdir(), "zirma-browser-")); folders.push(made); return made; };
  const sites = createServer((request, response) => {
    const own = `http://127.0.0.1:${(sites.address() as AddressInfo).port}`;
    const { body, cookie, type } = site(request.headers.host ?? "", request.url ?? "/", request.headers.cookie ?? "", own);
    response.writeHead(200, { "Content-Type": type ?? "text/html", ...(cookie ? { "Set-Cookie": cookie } : {}) }).end(body);
  });
  before(() => new Promise<void>((resolve) => sites.listen(0, "127.0.0.1", resolve)));
  after(() => { sites.close(); sites.closeAllConnections(); for (const one of folders) rmSync(one, { recursive: true, force: true }); });
  const run = (which: Case, data = folder()) => new Promise<string[]>((resolve, reject) => {
    const child = spawn(electron, [fileURLToPath(import.meta.url), which], { timeout: 40_000, env: { ...process.env, ELECTRON_ENABLE_LOGGING: "", ZIRMA_E2E_DATA: data, ZIRMA_E2E_PORT: String((sites.address() as AddressInfo).port) } });
    let out = "", err = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("close", (code) => (code === 0 ? resolve(out.split("\n").filter(Boolean)) : reject(new Error(`${which} ended with ${code}\n${out}${err}`))));
  });
  /** Each line the case got to, for whoever watches. */
  const passes = async (t: { diagnostic(line: string): void }, lines: Promise<string[]>, count: number) => {
    const got = await lines;
    for (const line of got) t.diagnostic(line);
    assert.equal(got.length, count);
  };

  test("the browser panes in a real Electron", { concurrency: 3 }, async (t) => {
    await Promise.all([
      t.test("two pages side by side, each with its own history and scroll", (t) => passes(t, run("panes"), 4)),
      t.test("at most four stay loaded", (t) => passes(t, run("room"), 5)),
      t.test("a sign-in pop-up", (t) => passes(t, run("popup"), 4)),
      t.test("what no page may do", (t) => passes(t, run("guards"), 3)),
      t.test("a sign-in outlives the app, until the user signs out", async (t) => {
        const data = folder();
        await passes(t, run("sign-in", data), 1);
        await passes(t, run("sign-in-kept", data), 3);
      }),
    ]);
  });
}
