/** The browser panes of a window (docs/design/dev-terminal-browser.md §5): one web page each, named by an id the page
 * that shows it gives ("dev" is the development session's). Which of them are on screen, which stay loaded, and
 * which one a question from the home node means. What a web page is made of is browser.ts; nothing here touches
 * Electron, so the rules are tested with stand-in pages (test/panes.test.ts).
 *
 * A page costs 130 to 490 MB, so at most `MOST_ALIVE` stay loaded: those on screen, then the ones used last. The
 * others are closed, and opened again where they were when they are shown. One the user is in the middle of (a form
 * being filled in, a sign-in window open) is not closed, even if that leaves one more than there should be. */
import type { Rectangle } from "electron";
import { addressOf, mayOpen } from "./web-address.ts";

export const MOST_ALIVE = 4;

export interface PageState { url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean; error?: string }
/** A pane as its page is told of it. `open`: it is on screen. */
export interface PaneState extends PageState { id: string; open: boolean }
/** What the home node is told of a pane. */
export interface PaneRead { open: boolean; pane?: string; url?: string; title?: string; loading?: boolean; text?: string; console?: string[] }

/** Where a closed page was: its history, with its scroll and its forms as Chromium keeps them. */
export interface Place { url: string; title: string; history: { entries: Array<{ url: string; title: string; pageState?: string }>; index: number } | null }

/** One loaded web page, as the set needs it. */
export interface WebPage {
  state(): PageState;
  /** Over this rectangle of the window, or off the window (null) with its page still loaded. */
  lay(rect: Rectangle | null): void;
  load(url: string): void;
  /** Opens where a closed page was. */
  restore(place: Place): void;
  back(): void;
  forward(): void;
  reload(): void;
  place(): Place;
  /** The user is in the middle of something that closing it would lose. */
  busy(): Promise<boolean>;
  /** Its visible text and what it logged. */
  read(): Promise<{ text: string; console: string[] }>;
  /** What it looks like now, as an image's data: address; null when there is nothing to take. */
  picture(): Promise<string | null>;
  close(): void;
}

interface Pane {
  readonly id: string;
  /** Null while it is closed to make room; `was` says where it was. */
  page: WebPage | null;
  was: Place | null;
  rect: Rectangle | null;
  /** When it was last used, as a count: the highest is the latest. */
  used: number;
}

const NOTHING: PageState = { url: "", title: "", loading: false, canGoBack: false, canGoForward: false };

/** What a web page says of itself: its state is another one; the user pressed in it. */
export interface PageSays { changed(): void; pressed(): void }

export class BrowserPanes {
  readonly #open: (says: PageSays) => WebPage;
  readonly #own: string;
  readonly #onState: (state: PaneState) => void;
  readonly #onPress: (id: string) => void;
  readonly #panes = new Map<string, Pane>();
  #uses = 0;
  #room: Promise<void> = Promise.resolve();

  /** `open` makes a web page. `own`: Zirma's own origin, which no pane opens. `onPress`: the user pressed in a pane,
   * which the page around it does not see by itself. */
  constructor(options: { open(says: PageSays): WebPage; own: string; onState(state: PaneState): void; onPress(id: string): void }) {
    this.#open = options.open;
    this.#own = options.own;
    this.#onState = options.onState;
    this.#onPress = options.onPress;
  }

  #pane(id: string): Pane {
    let pane = this.#panes.get(id);
    if (!pane) this.#panes.set(id, pane = { id, page: null, was: null, rect: null, used: 0 });
    return pane;
  }

  /** Its page, loaded: made if it has none, and put back where it was if it had been closed. */
  #alive(pane: Pane, restore = true): WebPage {
    pane.used = ++this.#uses;
    if (pane.page) return pane.page;
    const page = pane.page = this.#open({
      changed: () => { if (pane.page === page) this.#say(pane); },
      pressed: () => { if (pane.page === page && pane.rect) this.#onPress(pane.id); },
    });
    if (restore && pane.was) page.restore(pane.was);
    pane.was = null;
    void this.#makeRoom();
    return page;
  }

  state(id: string): PaneState {
    const pane = this.#panes.get(id);
    if (pane?.page) return { id, open: !!pane.rect, ...pane.page.state() };
    const was = pane?.was;
    return { id, open: false, ...NOTHING, ...(was ? { url: was.url, title: was.title, canGoBack: !!was.history && was.history.index > 0, canGoForward: !!was.history && was.history.index < was.history.entries.length - 1 } : {}) };
  }
  #say(pane: Pane): void { this.#onState(this.state(pane.id)); }

  /** Lays the pane over this rectangle of the window. */
  show(id: string, bounds: Rectangle): void {
    const pane = this.#pane(id);
    const page = this.#alive(pane);
    pane.rect = { x: Math.round(bounds.x), y: Math.round(bounds.y), width: Math.max(0, Math.round(bounds.width)), height: Math.max(0, Math.round(bounds.height)) };
    page.lay(pane.rect);
    this.#say(pane);
  }

  /** Takes the pane off the window. Its page stays loaded, so showing it again is where it was. */
  hide(id: string): void {
    const pane = this.#panes.get(id);
    if (!pane) return;
    if (pane.rect) { pane.rect = null; pane.used = ++this.#uses; pane.page?.lay(null); }
    this.#say(pane);
  }
  hideAll(): void { for (const pane of this.#panes.values()) if (pane.rect) this.hide(pane.id); }

  /** Opens an address in the pane, on screen or not. False when no pane may open it. */
  go(id: string, input: string): boolean {
    const url = addressOf(input);
    if (!url || !mayOpen(url, this.#own)) return false;
    this.#alive(this.#pane(id), false).load(url);
    return true;
  }
  back(id: string): void { this.#panes.get(id)?.page?.back(); }
  forward(id: string): void { this.#panes.get(id)?.page?.forward(); }
  reload(id: string): void { this.#panes.get(id)?.page?.reload(); }

  /** The page that gave the id has no more use for it. */
  close(id: string): void {
    const pane = this.#panes.get(id);
    if (!pane) return;
    this.#panes.delete(id);
    this.#shut(pane);
  }

  #shut(pane: Pane): void {
    const { page } = pane;
    pane.page = null;
    pane.rect = null;
    if (!page) return;
    page.lay(null);
    page.close();
  }

  /** Closes the pages there is no room for, one round after another so two never count the same page. */
  #makeRoom(): Promise<void> {
    this.#room = this.#room.then(async () => {
      const idle = [...this.#panes.values()].filter((pane) => pane.page && !pane.rect).sort((a, b) => a.used - b.used);
      for (const pane of idle) {
        if ([...this.#panes.values()].filter((one) => one.page).length <= MOST_ALIVE) return;
        const { page, used } = pane;
        if (!page || await page.busy()) continue;
        // It was shown, sent somewhere or closed while it was asked.
        if (pane.page !== page || pane.used !== used) continue;
        pane.was = page.place();
        this.#shut(pane);
        this.#say(pane);
      }
    }).catch((error: unknown) => console.warn("[zirma] making room for a web page failed:", error));
    return this.#room;
  }
  /** Settles once every page there is no room for is closed. */
  settled(): Promise<void> { return this.#room; }

  /** Does `work` with every page `about` picks closed, then opens them again at their address with no history: what
   * a site is told by signing out of it (sites.ts). A page left open could write back what was just cleared. */
  async without(about: (url: string) => boolean, work: () => Promise<void>): Promise<void> {
    const again: Array<{ pane: Pane; rect: Rectangle }> = [];
    for (const pane of this.#panes.values()) {
      const place = pane.page?.place() ?? pane.was;
      if (!place || !(about(place.url) || place.history?.entries.some((entry) => about(entry.url)))) continue;
      const { rect } = pane;
      this.#shut(pane);
      pane.was = { url: place.url, title: place.title, history: null };
      if (rect) again.push({ pane, rect });
    }
    try { await work(); } finally {
      for (const { pane, rect } of again) if (!pane.page && this.#panes.get(pane.id) === pane) this.show(pane.id, rect);
    }
  }

  /** The pane a question means: the one it names; from a home node that names none, the only one on screen. */
  #meant(id: string | undefined): Pane | null {
    const shown = [...this.#panes.values()].filter((pane) => pane.rect && pane.page);
    return (id === undefined ? (shown.length === 1 ? shown[0] : undefined) : shown.find((pane) => pane.id === id)) ?? null;
  }

  /** Where a pane is, without reading its page. One that is not on screen is said to be closed. */
  where(id?: string): PaneRead {
    const pane = this.#meant(id);
    const state = pane?.page?.state();
    return pane && state?.url ? { open: true, pane: pane.id, url: state.url, title: state.title, loading: state.loading } : { open: false };
  }

  /** What is on a pane's page now: its text as the user sees it, and what it logged. */
  async read(id?: string): Promise<PaneRead> {
    const pane = this.#meant(id);
    const where = this.where(id);
    if (!where.open || !pane?.page) return { open: false };
    return { ...where, ...await pane.page.read() };
  }

  /** A picture of a pane on screen, to stand in for it while something is dragged over it. */
  picture(id: string): Promise<string | null> {
    const pane = this.#panes.get(id);
    return pane?.rect && pane.page ? pane.page.picture() : Promise.resolve(null);
  }
}
