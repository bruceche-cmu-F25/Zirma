/** The Mac app's windows: the main window with its browser pane, and the figure's window; showing and hiding them,
 * and answering the home node's requests only this app can answer (what is in the browser pane). */
import { BrowserWindow, nativeTheme } from "electron";
import { inboxUrl, pageUrl } from "@zirma/words/notice";
import { BrowserPane } from "./browser.ts";
import { savedPlace } from "./figure.ts";
import { installTextMenu } from "./text-menu.ts";
import { client, logged, openExternal, preload, PRESENCE_SIZE, sameOrigin, screenLocked, state } from "./state.ts";

function windowArgs(role: "main" | "presence"): string[] {
  return [
    `--alfred-device=${encodeURIComponent(role === "main" ? `${state.device}.window` : `${state.device}.figure`)}`,
    `--alfred-role=${role}`,
  ];
}

const webPreferences = (role: "main" | "presence") => ({
  preload, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, additionalArguments: windowArgs(role),
});

/** Tells the main window's page whether the user is looking at it. The page cannot reliably tell it was hidden, and
 * a window in front on a locked screen is not looked at either. `locked`: what a lock or an unlock has just said;
 * otherwise the system is asked. */
export function sayAttention(window: BrowserWindow | null = state.main, locked: boolean = screenLocked()): void {
  if (!window || window.isDestroyed()) return;
  window.webContents.send("attention", !locked && window.isVisible() && window.isFocused());
}

function createMain(path = "/"): BrowserWindow {
  const window = new BrowserWindow({
    width: 1120, height: 760, minWidth: 720, minHeight: 480, show: false, title: "Zirma",
    titleBarStyle: "hiddenInset", trafficLightPosition: { x: 18, y: 19 }, // centred in the 52 px top bar (styles.css --top-h)
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#171613" : "#fcf9f6", // the paper theme's page colour (tokens.css)
    webPreferences: webPreferences("main"),
  });
  installTextMenu(window, window.webContents);
  window.on("close", (event) => {
    // Closing the window hides it; Zirma keeps running.
    if (!state.quitting) { event.preventDefault(); window.hide(); }
  });
  const attention = () => sayAttention(window);
  for (const change of ["focus", "blur", "show", "hide", "minimize", "restore"] as const) window.on(change as "focus", attention);
  window.webContents.on("did-finish-load", attention);
  // Full screen hides the window buttons: the page drops the room it keeps for them.
  const fullScreen = () => { if (!window.isDestroyed()) window.webContents.send("full-screen", window.isFullScreen()); };
  for (const change of ["enter-full-screen", "leave-full-screen"] as const) window.on(change as "enter-full-screen", fullScreen);
  window.webContents.on("did-finish-load", fullScreen);
  window.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: "deny" }; });
  window.webContents.on("will-navigate", (event, url) => { if (!sameOrigin(url)) { event.preventDefault(); openExternal(url); } });
  // A part of the window that fails to draw says so in one `[zirma]` error line (ui shell/Crash.tsx). It goes into
  // this app's log as well, so the stack can still be read once the window was loaded again.
  window.webContents.on("console-message", (event) => {
    if (event.level === "error" && event.message.startsWith("[zirma]")) console.error(`[zirma] window: ${event.message.slice("[zirma]".length).trim().slice(0, 8000)}`);
  });
  state.pane = new BrowserPane(window, { own: client.base, onState: (pane) => { if (!window.isDestroyed()) window.webContents.send("browser-state", pane); } });
  // A page that reloads (or leaves the session) no longer holds a place for the pane.
  window.webContents.on("did-start-navigation", (_event, _url, inPage, mainFrame) => { if (mainFrame && !inPage) state.pane?.hide(); });
  void window.loadURL(`${client.base}${path}`);
  return window;
}

export function createPresence(): BrowserWindow {
  state.figurePlace = savedPlace();
  const window = new BrowserWindow({
    ...PRESENCE_SIZE,
    x: state.figurePlace.x,
    y: state.figurePlace.y,
    frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, hasShadow: false, show: false, title: "Zirma",
    webPreferences: webPreferences("presence"),
  });
  window.setAlwaysOnTop(true, "floating");
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Clicks pass through the transparent parts; the page says when the pointer is on the figure.
  window.setIgnoreMouseEvents(true, { forward: true });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.once("ready-to-show", () => { if (state.settings.showFigure) window.showInactive(); });
  window.webContents.on("did-finish-load", () => { if (state.figurePlace) window.webContents.send("presence-side", { h: state.figurePlace.h, v: state.figurePlace.v }); });
  void window.loadURL(`${client.base}/presence.html`);
  return window;
}

export function showMain(options: { runId?: string; inbox?: string | null; page?: { page: string; item?: string }; composer?: boolean } = {}): void {
  const path = options.page ? pageUrl(options.page.page, options.page.item) : options.inbox !== undefined ? inboxUrl(options.inbox) : null;
  if (!state.main || state.main.isDestroyed()) state.main = createMain(path ?? "/");
  else if (path && state.main.webContents.getURL() !== client.base + path) void state.main.loadURL(client.base + path);
  const window = state.main;
  const reveal = () => {
    window.show();
    window.focus();
    if (options.runId) window.webContents.send("focus-run", options.runId);
    if (options.composer) window.webContents.send("focus-composer");
  };
  if (window.webContents.isLoading()) window.webContents.once("did-finish-load", reveal);
  else reveal();
}

export function toggleMain(): void {
  if (state.main?.isVisible() && state.main.isFocused()) state.main.hide();
  else showMain({ composer: true });
}

/** The home node asks for what only this app can do (today: what is in the browser pane). The app comes for those
 * requests, one at a time, for as long as it runs. */
export async function serveDesk(): Promise<void> {
  for (;;) {
    if (state.quitting) return;
    try {
      const response = await fetch(`${client.base}/api/desktop/requests`, { signal: AbortSignal.timeout(40_000) });
      if (!response.ok) throw new Error(`requests: ${response.status}`);
      const { request } = await response.json() as { request: { id: string; type: string } | null };
      if (!request) continue;
      let outcome: { ok: true; result: unknown } | { ok: false; error: string };
      try {
        if (request.type === "browser.where") outcome = { ok: true, result: state.pane?.where() ?? { open: false } };
        else if (request.type === "browser.read") outcome = { ok: true, result: await state.pane?.read() ?? { open: false } };
        else outcome = { ok: false, error: `This app cannot do ${request.type}` };
      } catch (error) {
        outcome = { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
      await logged(fetch(`${client.base}/api/desktop/requests/${request.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(outcome), signal: AbortSignal.timeout(10_000) }), "answering a request");
    } catch {
      // The home node is away or older than this: try again in a while.
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}
