/** The web pages in the browser panes (docs/design/dev-terminal-browser.md §2, §5): real browsers inside the main
 * window, for looking at the app being built and at pages the user wants beside their work or Zirma to see. Which
 * panes there are, and which stay loaded, is panes.ts; this makes one web page and keeps its rules.
 *
 * Each is a separate web view laid over a rectangle the page reserves for it. Nothing of Zirma is in it: no preload,
 * no Node, their own storage, which they share (`persist:alfred-browser`, so their sign-ins are not Chrome's and not
 * Zirma's pages'). They open http and https pages only, never Zirma's own address; downloads and every permission a
 * page asks for (camera, location, notifications) are refused. A pop-up a page opens to sign in is a small window of
 * its own, under the same rules; any other new window opens in the pane.
 *
 * Zirma never drives them. Through the home node it may ask what is on a page: its address and title, its visible
 * text, and what it logged as warnings and errors. */
import { join } from "node:path";
import { app, session, WebContentsView, type BrowserWindow, type Session, type WebContents } from "electron";
import { BrowserPanes, type PageSays, type PaneState, type PageState, type Place, type WebPage } from "./panes.ts";
import { onSite, SignIns } from "./sites.ts";
import { installTextMenu } from "./text-menu.ts";
import { mayOpen, popupSize, siteTitle, whereToOpen } from "./web-address.ts";

const PARTITION = "persist:alfred-browser";
const MAX_TEXT = 20_000;
const MAX_CONSOLE = 60;
/** How long a page may take to say whether a form in it is being filled in. */
const ASK_MS = 500;

/** The panes' own storage: a page in them gets nothing it asks the system for, and saves nothing to disk. */
function openStore(): Session {
  const store = session.fromPartition(PARTITION);
  store.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  store.setPermissionCheckHandler(() => false);
  store.on("will-download", (event) => event.preventDefault());
  return store;
}

/** Asked in a page: whether something the user put into a form there is still in it. The browser itself knows which
 * fields the user changed (:user-valid, :user-invalid), whatever the page's own scripts wrote into them; it knows it
 * once they leave the field, so the one they are in counts when they pressed keys that write (`typed`). */
const fillingIn = (typed: boolean) => `(() => {
  const typed = ${typed};
  const kept = (field, root) => {
    if (!field.matches("input, textarea, select")) return typed && !!field.textContent.trim();
    if (!field.matches(":user-valid, :user-invalid") && !(typed && root.activeElement === field)) return false;
    return field.type === "checkbox" || field.type === "radio" || field.value !== "" || field.value !== field.defaultValue;
  };
  const inside = (root) => [...root.querySelectorAll("*")].some((one) =>
    (one.matches("input, textarea, select, [contenteditable]:not([contenteditable=false])") && kept(one, root)) || (one.shadowRoot && inside(one.shadowRoot)));
  return inside(document);
})()`;

export interface BrowserOptions {
  /** Zirma's own origin, which no pane opens. */
  own: string;
  onState(state: PaneState): void;
  onPress(id: string): void;
}

/** The browser panes of a window, and the sites they hold a sign-in for. */
export class Browser {
  readonly panes: BrowserPanes;
  readonly #signIns: SignIns;

  constructor(window: BrowserWindow, { own, onState, onPress }: BrowserOptions) {
    const store = openStore();
    this.#signIns = new SignIns(store, join(app.getPath("userData"), "browser-sites.json"));
    const opened = (url: string) => this.#signIns.opened(url);
    this.panes = new BrowserPanes({ own, onState, onPress, open: (says) => new Page(window, { store, own, says, opened }) });
  }

  /** The names of the sites that may have the user signed in. */
  sites(): Promise<string[]> { return this.#signIns.list(); }
  /** Signs out of one site, or of every one. A pane on it is closed first and opened again after, signed out. */
  signOut(site: string | null): Promise<void> {
    return site === null ? this.panes.without(() => true, () => this.#signIns.outOfAll()) : this.panes.without((url) => onSite(url, site), () => this.#signIns.out(site));
  }
}

/** One web page in the window. */
class Page implements WebPage {
  readonly #window: BrowserWindow;
  readonly #view: WebContentsView;
  #laid = false;
  /** Where it was sent and has not got to yet: a new page has no address of its own until then. */
  #going = "";
  #console: string[] = [];
  #error: string | undefined;
  /** The user wrote something in it since it was loaded. */
  #typed = false;
  /** The sign-in window it has open. */
  #popup: BrowserWindow | null = null;

  constructor(window: BrowserWindow, { store, own, says, opened }: { store: Session; own: string; says: PageSays; opened(url: string): void }) {
    this.#window = window;
    this.#view = new WebContentsView({ webPreferences: { session: store, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } });
    const contents = this.#view.webContents;
    installTextMenu(window, contents);
    keepTo(contents, own, opened);
    contents.setWindowOpenHandler((details) => {
      const where = whereToOpen(details, own);
      // Only a page in sight may open a window over the user's work.
      if (where === "window" && this.#laid) {
        this.#popup?.destroy();
        return { action: "allow", overrideBrowserWindowOptions: popupOptions(window, details.features) };
      }
      if (where !== "nowhere" && mayOpen(details.url, own)) void contents.loadURL(details.url).catch(() => { /* did-fail-load says why */ });
      return { action: "deny" };
    });
    contents.on("did-create-window", (popup) => this.#adopt(popup, own, opened));
    contents.on("did-start-navigation", (_event, _url, inPage, mainFrame) => {
      if (!mainFrame || inPage) return;
      this.#console = []; this.#error = undefined; this.#typed = false;
    });
    contents.on("did-navigate", () => { this.#going = ""; });
    contents.on("console-message", (event) => {
      // Warnings and errors only: what tells whether the page is broken. Electron's own advice to developers is not the page's.
      if ((event.level !== "warning" && event.level !== "error") || event.message.startsWith("Electron Security Warning")) return;
      this.#console.push(`${event.level} ${event.message.slice(0, 500)}${event.sourceId ? ` (${event.sourceId.split("/").at(-1)}:${event.lineNumber})` : ""}`);
      if (this.#console.length > MAX_CONSOLE) this.#console.shift();
    });
    contents.on("did-fail-load", (_event, code, description, _url, mainFrame) => { if (mainFrame && code !== -3) { this.#error = description || `error ${code}`; says.changed(); } });
    contents.on("before-input-event", (_event, input) => {
      // A key that writes, or a paste. Shortcuts and moving about are neither.
      if (input.type === "keyDown" && input.key.length === 1 && (!(input.meta || input.control) || input.key.toLowerCase() === "v")) this.#typed = true;
    });
    for (const change of ["did-start-loading", "did-stop-loading", "did-navigate", "did-navigate-in-page", "page-title-updated"] as const) contents.on(change as "did-stop-loading", says.changed);
    // Told once the button is up: what the page around it does then (its ask bar coming to the foot) cannot take a press
    // away from the site.
    contents.on("before-mouse-event", (_event, mouse) => { if (mouse.type === "mouseUp") says.pressed(); });
  }

  /** A pop-up the page opened to sign in: a small window over the main one, titled with the site it is on. It closes
   * when the site is done with it, when the user closes it, or with the page that opened it. */
  #adopt(popup: BrowserWindow, own: string, opened: (url: string) => void): void {
    this.#popup = popup;
    // Hiding the main window hides it too, but macOS does not bring it back by itself.
    const back = () => popup.showInactive();
    this.#window.on("show", back);
    popup.on("closed", () => {
      this.#window.off("show", back);
      if (this.#popup === popup) this.#popup = null;
    });
    const contents = popup.webContents;
    installTextMenu(popup, contents);
    keepTo(contents, own, opened);
    contents.setWindowOpenHandler(({ url }) => { if (mayOpen(url, own)) void contents.loadURL(url).catch(() => { /* the title says why */ }); return { action: "deny" }; });
    popup.on("page-title-updated", (event) => event.preventDefault());
    contents.on("did-navigate", (_event, url) => popup.setTitle(siteTitle(url)));
    contents.on("did-fail-load", (_event, code, description, url, mainFrame) => { if (mainFrame && code !== -3 && !popup.isDestroyed()) popup.setTitle(`${siteTitle(url)} · ${description || `error ${code}`}`); });
  }

  state(): PageState {
    const contents = this.#view.webContents;
    return {
      url: contents.getURL() || this.#going, title: contents.getTitle(), loading: contents.isLoading(),
      canGoBack: contents.navigationHistory.canGoBack(), canGoForward: contents.navigationHistory.canGoForward(),
      ...(this.#error ? { error: this.#error } : {}),
    };
  }

  lay(rect: Electron.Rectangle | null): void {
    if (this.#window.isDestroyed()) return;
    if (rect) this.#view.setBounds(rect);
    if (!!rect === this.#laid) return;
    if (rect) this.#window.contentView.addChildView(this.#view); else this.#window.contentView.removeChildView(this.#view);
    this.#laid = !!rect;
  }

  load(url: string): void {
    this.#error = undefined;
    this.#going = url;
    void this.#view.webContents.loadURL(url).catch(() => { /* did-fail-load says why */ });
  }
  restore({ url, history }: Place): void {
    if (!history?.entries.length) { this.load(url); return; }
    this.#going = url;
    void this.#view.webContents.navigationHistory.restore(history).catch(() => { /* did-fail-load says why */ });
  }
  back(): void { this.#view.webContents.navigationHistory.goBack(); }
  forward(): void { this.#view.webContents.navigationHistory.goForward(); }
  reload(): void { this.#view.webContents.reload(); }

  place(): Place {
    const { navigationHistory } = this.#view.webContents;
    const { url, title } = this.state();
    return { url, title, history: { entries: navigationHistory.getAllEntries(), index: navigationHistory.getActiveIndex() } };
  }

  /** A sign-in window open from it, or a form the user has started on. A page too busy to answer is left alone. */
  async busy(): Promise<boolean> {
    if (this.#popup) return true;
    const contents = this.#view.webContents;
    if (contents.isCrashed()) return false;
    // Each frame is asked for itself: a sign-in or a payment is often in one from elsewhere.
    const asked = contents.mainFrame.framesInSubtree.map((frame) => frame.executeJavaScript(fillingIn(this.#typed)).then(Boolean, () => false));
    const late = new Promise<boolean>((resolve) => setTimeout(() => resolve(true), ASK_MS));
    return Promise.race([Promise.all(asked).then((answers) => answers.includes(true)), late]);
  }

  async read(): Promise<{ text: string; console: string[] }> {
    let text = "";
    try {
      // The page's own script world is not trusted with anything; this only asks it for its text.
      text = String(await this.#view.webContents.executeJavaScript("document.body ? document.body.innerText : ''", false) ?? "");
    } catch { /* a page that cannot be asked has no text to give */ }
    const clean = text.replace(/\n{3,}/g, "\n\n").trim();
    return { text: clean.length > MAX_TEXT ? `${clean.slice(0, MAX_TEXT)}\n… (cut: the page has ${clean.length} characters of text)` : clean, console: [...this.#console] };
  }

  async picture(): Promise<string | null> {
    const image = await this.#view.webContents.capturePage();
    return image.isEmpty() ? null : `data:image/jpeg;base64,${image.toJPEG(85).toString("base64")}`;
  }

  close(): void {
    this.#popup?.destroy();
    this.#view.webContents.close();
  }
}

/** Keeps a page to the addresses the panes open, wherever it is sent from, and notes the sites it opens. */
function keepTo(contents: WebContents, own: string, opened: (url: string) => void): void {
  const guard = (event: { preventDefault(): void }, url: string) => { if (!mayOpen(url, own)) event.preventDefault(); };
  contents.on("will-navigate", guard);
  contents.on("will-redirect", guard);
  contents.on("did-navigate", (_event, url) => opened(url));
}

function popupOptions(window: BrowserWindow, features: string): Electron.BrowserWindowConstructorOptions {
  const size = popupSize(features);
  const over = window.getBounds();
  return {
    ...size, useContentSize: true, x: Math.round(over.x + (over.width - size.width) / 2), y: Math.round(over.y + Math.max(0, (over.height - size.height) / 2)),
    parent: window, title: "", backgroundColor: "#ffffff", minimizable: false, maximizable: false, fullscreenable: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  };
}
