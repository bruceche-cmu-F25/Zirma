/** The sites the browser panes hold a sign-in for (docs/design/dev-terminal-browser.md §5.5), for Settings: which they
 * are, signing out of one, and out of all. Only their names leave the app, and only to its own main window: never a
 * cookie, and nothing to the home node.
 *
 * A site does not say whether the user is signed in. What it keeps for that is a cookie its own scripts cannot read
 * (HttpOnly), so a site with one is listed; some set one for any visitor, and are listed too. Sites that only follow
 * the user from inside others' pages are not: their cookies are all for use in others' pages (SameSite=None), and
 * the user never opened them. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Cookie, Session } from "electron";

/** A site by its name ("example.com"): its own hosts and every host under it. */
const under = (host: string, site: string) => host === site || host.endsWith(`.${site}`);
const hostOf = (url: string): string => { try { return new URL(url).hostname; } catch { return ""; } };
const domainOf = (cookie: Cookie) => (cookie.domain ?? "").replace(/^\./, "");
export const onSite = (url: string, site: string) => under(hostOf(url), site);

/** The sites these cookies are of, each with its cookies. The widest domain a site set a cookie for is the site: a
 * browser lets none be set for a whole suffix ("co.uk"), so no list of suffixes is needed. A cookie of one host alone
 * belongs to such a site when it lies under one, else to a site of its own. */
export function bySite(cookies: readonly Cookie[]): Map<string, Cookie[]> {
  const wide = [...new Set(cookies.filter((cookie) => !cookie.hostOnly).map(domainOf))].sort((a, b) => a.length - b.length);
  const sites = new Map<string, Cookie[]>();
  for (const cookie of cookies) {
    const domain = domainOf(cookie);
    if (!domain) continue;
    const site = wide.find((one) => under(domain, one)) ?? domain;
    const held = sites.get(site);
    if (held) held.push(cookie); else sites.set(site, [cookie]);
  }
  return sites;
}

/** The names of the sites that may have the user signed in, in order. `opened`: the origins the user opened. */
export function signedIn(cookies: readonly Cookie[], opened: readonly string[]): string[] {
  return [...bySite(cookies)].filter(([site, held]) => held.some((cookie) => cookie.httpOnly)
    && (held.some((cookie) => cookie.sameSite !== "no_restriction") || opened.some((origin) => onSite(origin, site))))
    .map(([site]) => site).sort();
}

/** What a site keeps besides cookies; some keep the sign-in itself there. */
const STORAGE = ["backgroundFetch", "cache", "fileSystems", "indexedDB", "localStorage", "serviceWorkers", "webSQL"] as const;
/** The origins remembered, the latest last. */
const MOST_ORIGINS = 1000;

export class SignIns {
  readonly #store: Pick<Session, "cookies" | "clearData" | "clearAuthCache">;
  readonly #file: string;
  #opened: string[];

  /** `file` keeps the origins opened in the panes, beside their cookies on this Mac: what a site keeps outside its
   * cookies is kept by origin, and only an origin that is known can be cleared. */
  constructor(store: Pick<Session, "cookies" | "clearData" | "clearAuthCache">, file: string) {
    this.#store = store;
    this.#file = file;
    this.#opened = [];
    try {
      const kept = JSON.parse(readFileSync(file, "utf8")) as unknown;
      if (Array.isArray(kept)) this.#opened = kept.filter((one): one is string => typeof one === "string");
    } catch { /* none yet */ }
  }

  /** The user opened this address in a pane, or a page opened it in a sign-in window. */
  opened(url: string): void {
    let origin = "null";
    try { origin = new URL(url).origin; } catch { /* no address */ }
    if (origin === "null" || this.#opened.includes(origin)) return;
    this.#keep([...this.#opened, origin].slice(-MOST_ORIGINS));
  }
  #keep(opened: string[]): void {
    this.#opened = opened;
    try {
      mkdirSync(dirname(this.#file), { recursive: true });
      writeFileSync(this.#file, JSON.stringify(opened), { mode: 0o600 });
    } catch (error) { console.warn("[zirma] keeping the sites opened in the browser failed:", error); }
  }

  async list(): Promise<string[]> { return signedIn(await this.#store.cookies.get({}), this.#opened); }

  /** Signs out of one site here: its cookies and all else it keeps on this Mac. The site itself is told nothing. */
  async out(site: string): Promise<void> {
    const held = bySite(await this.#store.cookies.get({})).get(site) ?? [];
    for (const cookie of held) await this.#store.cookies.remove(`${cookie.secure ? "https" : "http"}://${domainOf(cookie)}${cookie.path ?? "/"}`, cookie.name);
    const origins = new Set(this.#opened.filter((origin) => onSite(origin, site)));
    for (const cookie of held) origins.add(`https://${domainOf(cookie)}`);
    if (origins.size) await this.#store.clearData({ origins: [...origins], dataTypes: [...STORAGE] });
    await this.#store.cookies.flushStore();
    this.#keep(this.#opened.filter((origin) => !onSite(origin, site)));
  }

  /** Signs out of every site: everything the panes keep on this Mac. */
  async outOfAll(): Promise<void> {
    await this.#store.clearData();
    await this.#store.clearAuthCache();
    await this.#store.cookies.flushStore();
    this.#keep([]);
  }
}
