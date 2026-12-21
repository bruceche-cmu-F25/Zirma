/** Tries askBeforeLeaving (src/stay.ts) in a real Electron, since what it fixes is how Electron behaves: a page that
 * asks to stay makes it call off a quit, a reload or a new address without a word. Each case is its own short Electron
 * run with a hidden window and a stand-in for the question; nothing of Zirma's is started.
 *
 *   node packages/desktop/test/stay.e2e.ts
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** A page that asks to stay, as Notes does with an edit not saved yet. */
const PAGE = `data:text/html,${encodeURIComponent(`<script>
  addEventListener("beforeunload", (event) => { event.preventDefault(); event.returnValue = true; });
</script>loaded`)}`;

type Case = "quit-leave" | "quit-stay" | "reload-stay" | "reload-leave" | "goto-stay";

if (process.versions.electron) {
  // Inside Electron: one case, said as lines on stdout, then the exit code.
  const { app, BrowserWindow } = await import("electron");
  const { askBeforeLeaving } = await import("../src/stay.ts");
  const which = process.argv.at(-1) as Case;
  const say = (line: string) => process.stdout.write(`${line}\n`);
  let quitting = false;
  app.on("before-quit", () => { quitting = true; say("before-quit"); });
  app.on("will-quit", () => say("will-quit"));
  app.on("window-all-closed", () => { /* as the Mac app: no quitting when the window goes */ });
  const start = async () => {
    const window = new BrowserWindow({ show: false });
    window.on("close", (event) => { if (!quitting) event.preventDefault(); });
    askBeforeLeaving(window.webContents, {
      quitting: () => quitting,
      ask: (asked) => { say(`asked quitting=${asked}`); return which.endsWith("leave"); },
      stayed: () => { quitting = false; say("stayed"); },
    });
    await window.loadURL(PAGE);
    // A page the user never touched may leave without asking (Chromium): this one was typed in.
    await window.webContents.executeJavaScript("1", true);
    let loads = 0;
    window.webContents.on("did-finish-load", () => { loads++; say("loaded again"); });
    if (which.startsWith("quit")) app.quit();
    // As a notice opening a page does (windows.ts showMain): the load it calls off must not take the app down.
    else if (which === "goto-stay") void window.loadURL("data:text/html,elsewhere");
    else window.webContents.reload();
    // Whatever did not happen by now is not going to.
    setTimeout(() => { say(`still running loads=${loads}`); app.exit(0); }, 2000);
  };
  // Not awaited at the top: Electron is ready only once this file has loaded.
  void app.whenReady().then(start);
} else {
  const { test } = await import("node:test");
  const electron = (await import("electron")).default as unknown as string;
  const run = (which: Case) => {
    const done = spawnSync(electron, [fileURLToPath(import.meta.url), which], { encoding: "utf8", timeout: 30_000, env: { ...process.env, ELECTRON_ENABLE_LOGGING: "" } });
    assert.equal(done.status, 0, done.stderr);
    return done.stdout.split("\n").filter(Boolean);
  };

  test("quitting with a page that asks to stay: asked, and Quit anyway quits", () => {
    const lines = run("quit-leave");
    assert.deepEqual(lines.filter((line) => !line.startsWith("loaded")), ["before-quit", "asked quitting=true", "will-quit"]);
  });

  test("quitting with a page that asks to stay: Stay keeps the app running, no longer quitting", () => {
    assert.deepEqual(run("quit-stay"), ["before-quit", "asked quitting=true", "stayed", "still running loads=0"]);
  });

  test("reloading a page that asks to stay: asked; Stay keeps the page, Leave anyway reloads it", () => {
    assert.deepEqual(run("reload-stay"), ["asked quitting=false", "still running loads=0"]);
    assert.deepEqual(run("reload-leave"), ["asked quitting=false", "loaded again", "still running loads=1"]);
  });

  test("a notice opening another page over one that asks to stay: asked; Stay keeps the page and the app", () => {
    assert.deepEqual(run("goto-stay"), ["asked quitting=false", "still running loads=0"]);
  });
}
