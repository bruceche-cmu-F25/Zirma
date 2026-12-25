/** The sites the browser panes hold a sign-in for, and signing out (docs/design/dev-terminal-browser.md §5.5). The
 * store is a stand-in that keeps cookies as Electron lists them; a real one is in browser.e2e.ts. */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Cookie } from "electron";
import { bySite, onSite, signedIn, SignIns } from "../src/sites.ts";

/** A sign-in cookie, unless said otherwise. A domain written ".example.com" is for every host under it. */
const cookie = (domain: string, more: Partial<Cookie> = {}): Cookie => ({ name: "session", value: "secret", domain, hostOnly: !domain.startsWith("."), path: "/", secure: true, httpOnly: true, session: false, sameSite: "lax", ...more });

test("cookies are put together by site: the widest domain a site set one for", () => {
  const sites = bySite([cookie("accounts.example.com"), cookie(".example.com"), cookie(".www.example.com"), cookie("shop.example.co.uk"), cookie("news.example.co.uk"), cookie("notexample.com"), cookie("localhost")]);
  assert.deepEqual([...sites].map(([site, held]) => [site, held.length]), [["example.com", 3], ["shop.example.co.uk", 1], ["news.example.co.uk", 1], ["notexample.com", 1], ["localhost", 1]]);
  assert.equal(onSite("https://accounts.example.com/a", "example.com"), true);
  assert.equal(onSite("https://notexample.com/", "example.com"), false);
  assert.equal(onSite("about:blank", "example.com"), false);
});

test("a site is listed for a cookie only it can read, not for what merely counts visits or follows the user around", () => {
  const cookies = [
    cookie(".example.com"),
    cookie(".counted.example", { httpOnly: false }),
    // Set from inside other sites' pages, and never opened.
    cookie(".follows.example", { sameSite: "no_restriction" }),
    // Meant for others' pages as well, but the user did open it.
    cookie(".tool.example", { sameSite: "no_restriction" }),
    // Until the app is closed: signed in all the same.
    cookie("until-closed.example", { session: true, sameSite: "unspecified" }),
  ];
  assert.deepEqual(signedIn(cookies, ["https://app.tool.example"]), ["example.com", "tool.example", "until-closed.example"]);
});

function store(cookies: Cookie[]) {
  const done: unknown[] = [];
  const held = {
    cookies: {
      get: async () => [...cookies],
      remove: async (url: string, name: string) => {
        const { hostname, pathname } = new URL(url);
        cookies = cookies.filter((one) => !(one.name === name && one.domain!.replace(/^\./, "") === hostname && one.path === pathname));
      },
      flushStore: async () => { done.push("flushed"); },
    },
    clearData: async (options?: unknown) => { done.push(options ?? "everything"); if (!options) cookies = []; },
    clearAuthCache: async () => { done.push("passwords the system asked for"); },
  };
  return { held: held as unknown as ConstructorParameters<typeof SignIns>[0], done, left: () => cookies.map((one) => `${one.domain} ${one.name}`) };
}

test("signing out of one site clears its cookies and what it keeps in every place the user opened, and no one else's", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "zirma-sites-")), "desktop", "browser-sites.json");
  const { held, done, left } = store([cookie(".example.com"), cookie("accounts.example.com", { name: "id", path: "/signin", secure: false }), cookie("other.example")]);
  const signIns = new SignIns(held, file);
  for (const url of ["https://app.example.com:8443/inbox", "https://app.example.com:8443/sent", "https://other.example/", "about:blank"]) signIns.opened(url);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), ["https://app.example.com:8443", "https://other.example"]);
  assert.deepEqual(await signIns.list(), ["example.com", "other.example"]);

  await signIns.out("example.com");
  assert.deepEqual(left(), ["other.example session"]);
  const cleared = done[0] as { origins: string[]; dataTypes: string[] };
  assert.deepEqual(cleared.origins, ["https://app.example.com:8443", "https://example.com", "https://accounts.example.com"]);
  assert.ok(cleared.dataTypes.includes("localStorage") && cleared.dataTypes.includes("indexedDB"));
  // Cookies are not among them: Electron would clear those of the whole registered domain, whichever row was pressed.
  assert.ok(!cleared.dataTypes.includes("cookies"));
  assert.equal(done.at(-1), "flushed");
  assert.deepEqual(await signIns.list(), ["other.example"]);
  // What was opened is known again the next time the app runs, without the site signed out of.
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), ["https://other.example"]);
});

test("signing out of all clears everything the panes keep", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "zirma-sites-")), "browser-sites.json");
  writeFileSync(file, "not json");
  const { held, done } = store([cookie(".example.com"), cookie(".counted.example", { httpOnly: false })]);
  const signIns = new SignIns(held, file);
  signIns.opened("https://example.com/");
  await signIns.outOfAll();
  assert.deepEqual(done, ["everything", "passwords the system asked for", "flushed"]);
  assert.deepEqual(await signIns.list(), []);
  assert.ok(existsSync(file));
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), []);
});
