/** The set of browser panes (docs/design/dev-terminal-browser.md §5): each its own web page, a few of them loaded, and
 * which one a question means. The web pages are stand-ins that note what they are told; real ones are in
 * browser.e2e.ts. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { BrowserPanes, MOST_ALIVE, type PageSays, type PaneState, type Place, type WebPage } from "../src/panes.ts";

const OWN = "http://127.0.0.1:7520";
const HERE = { x: 10.4, y: 20.6, width: 300, height: 200 };

/** A web page that is where it was last sent, at once. */
class StandIn implements WebPage {
  url = "";
  laid: unknown = null;
  closed = false;
  busyWith = false;
  restored: Place | null = null;
  done: string[] = [];
  readonly says: PageSays;
  constructor(says: PageSays) { this.says = says; }
  state() { return { url: this.url, title: this.url && `Page ${this.url}`, loading: false, canGoBack: false, canGoForward: false }; }
  lay(rect: unknown) { this.laid = rect; }
  load(url: string) { this.url = url; this.says.changed(); }
  restore(place: Place) { this.restored = place; this.load(place.url); }
  back() { this.done.push("back"); }
  forward() { this.done.push("forward"); }
  reload() { this.done.push("reload"); }
  place(): Place { return { url: this.url, title: `Page ${this.url}`, history: { entries: [{ url: "https://before.example/", title: "" }, { url: this.url, title: "" }], index: 1 } }; }
  busy() { return Promise.resolve(this.busyWith); }
  read() { return Promise.resolve({ text: `text of ${this.url}`, console: [] }); }
  picture() { return Promise.resolve(`data:,${this.url}`); }
  close() { this.closed = true; }
}

function set() {
  const pages: StandIn[] = [];
  const told: PaneState[] = [], pressed: string[] = [];
  const panes = new BrowserPanes({ own: OWN, onState: (state) => told.push(state), onPress: (id) => pressed.push(id), open: (says) => { const page = new StandIn(says); pages.push(page); return page; } });
  /** The page now open at an address. */
  const at = (url: string) => pages.findLast((page) => page.url === url && !page.closed);
  /** Opens a site in a pane of its own, shows it for a while and puts it away again. */
  const look = async (name: string) => { panes.go(name, `https://${name}.example/`); panes.show(name, HERE); await panes.settled(); panes.hide(name); };
  const alive = () => pages.filter((page) => !page.closed).map((page) => new URL(page.url).hostname.split(".")[0]).sort();
  return { panes, pages, told, pressed, at, look, alive };
}

test("each pane has a page of its own, and two are on screen at once", () => {
  const { panes, pages, told } = set();
  panes.go("a", "https://a.example/");
  panes.go("b", "https://b.example/");
  panes.show("a", HERE);
  panes.show("b", { ...HERE, x: 400 });
  assert.equal(pages.length, 2);
  assert.deepEqual(pages.map((page) => page.laid), [{ x: 10, y: 21, width: 300, height: 200 }, { x: 400, y: 21, width: 300, height: 200 }]);
  // Each is told of by its own id, and a button of one does nothing to the other.
  assert.deepEqual(told.slice(-2).map(({ id, open, url }) => [id, open, url]), [["a", true, "https://a.example/"], ["b", true, "https://b.example/"]]);
  panes.back("b");
  panes.reload("a");
  assert.deepEqual(pages.map((page) => page.done), [["reload"], ["back"]]);
  // Put away, a pane keeps its page, and shows the same one again.
  panes.hide("a");
  assert.equal(pages[0]!.laid, null);
  assert.equal(panes.state("a").open, false);
  assert.equal(panes.state("a").url, "https://a.example/");
  panes.show("a", HERE);
  assert.equal(pages.length, 2);
});

test("a press in a pane on screen is told by its id", () => {
  const { panes, at, pressed } = set();
  for (const id of ["a", "b"]) { panes.go(id, `https://${id}.example/`); panes.show(id, HERE); }
  at("https://b.example/")!.says.pressed();
  assert.deepEqual(pressed, ["b"]);
  // One put away meanwhile, or closed, says nothing any more.
  panes.hide("b");
  at("https://b.example/")!.says.pressed();
  const a = at("https://a.example/")!;
  panes.close("a");
  a.says.pressed();
  assert.deepEqual(pressed, ["b"]);
});

test("an address no pane may open changes nothing", () => {
  const { panes, pages } = set();
  for (const bad of ["", "file:///etc/hosts", "javascript:alert(1)", `${OWN}/api/state`]) assert.equal(panes.go("a", bad), false, bad);
  assert.equal(pages.length, 0);
  assert.equal(panes.go("a", "localhost:5173"), true);
  assert.equal(pages[0]!.url, "http://localhost:5173/");
});

test(`at most ${MOST_ALIVE} pages stay loaded: the one used longest ago is closed, and opens again where it was`, async () => {
  const { panes, pages, told, look, alive } = set();
  for (const name of ["a", "b", "c", "d"]) await look(name);
  assert.deepEqual(alive(), ["a", "b", "c", "d"]);
  await look("a"); // used again, so b is now the oldest
  await look("e");
  assert.deepEqual(alive(), ["a", "c", "d", "e"]);
  // The page is told, and still knows where the pane was.
  assert.deepEqual(told.filter((state) => state.id === "b").at(-1), { id: "b", open: false, url: "https://b.example/", title: "Page https://b.example/", loading: false, canGoBack: true, canGoForward: false });
  const before = pages.length;
  panes.show("b", HERE);
  await panes.settled();
  assert.equal(pages.length, before + 1);
  assert.equal(pages.at(-1)!.restored?.url, "https://b.example/", "opened where it was, its history with it");
  assert.equal(pages.at(-1)!.restored?.history?.index, 1);
  assert.deepEqual(alive(), ["a", "b", "d", "e"]);
});

test("a pane on screen is never closed to make room, however long ago it was shown", async () => {
  const { panes, look, alive } = set();
  panes.go("a", "https://a.example/");
  panes.show("a", HERE);
  panes.go("b", "https://b.example/");
  panes.show("b", HERE);
  for (const name of ["c", "d", "e", "f"]) await look(name);
  assert.deepEqual(alive(), ["a", "b", "e", "f"]);
});

test("a page the user is in the middle of is not closed; the next one is, and it goes once it is done with", async () => {
  const { at, look, alive } = set();
  for (const name of ["a", "b", "c", "d"]) await look(name);
  const form = at("https://a.example/")!;
  form.busyWith = true;
  await look("e");
  assert.deepEqual(alive(), ["a", "c", "d", "e"]);
  // Every one that could go is being filled in: one more than there should be, rather than work lost.
  for (const name of ["c", "d", "e"]) at(`https://${name}.example/`)!.busyWith = true;
  await look("f");
  assert.deepEqual(alive(), ["a", "c", "d", "e", "f"]);
  form.busyWith = false;
  at("https://c.example/")!.busyWith = false;
  await look("g");
  assert.deepEqual(alive(), ["d", "e", "f", "g"]);
});

test("a page shown while it was asked whether it is in use stays", async () => {
  const { panes, at, look, alive } = set();
  for (const name of ["a", "b", "c", "d"]) await look(name);
  const page = at("https://a.example/")!;
  page.busy = async () => { panes.show("a", HERE); return false; };
  await look("e");
  assert.deepEqual(alive(), ["a", "c", "d", "e"]);
  assert.equal(panes.state("a").open, true);
});

test("a pane done with is closed and forgotten; what its page says after that is not heard", () => {
  const { panes, pages, told } = set();
  panes.go("a", "https://a.example/");
  panes.show("a", HERE);
  panes.close("a");
  assert.equal(pages[0]!.closed, true);
  assert.equal(panes.state("a").url, "");
  const said = told.length;
  pages[0]!.says.changed();
  assert.equal(told.length, said);
});

test("a question names its pane: another one on screen is not told of, nor one put away", async () => {
  const { panes } = set();
  assert.deepEqual(panes.where("dev"), { open: false });
  panes.go("dev", "http://localhost:5173/");
  panes.go("bank", "https://bank.example/");
  panes.show("bank", HERE);
  assert.deepEqual(panes.where("dev"), { open: false }, "not on screen");
  assert.deepEqual(await panes.read("dev"), { open: false });
  panes.show("dev", HERE);
  assert.deepEqual(panes.where("dev"), { open: true, pane: "dev", url: "http://localhost:5173/", title: "Page http://localhost:5173/", loading: false });
  assert.equal((await panes.read("dev")).text, "text of http://localhost:5173/");
  // An older home node names none: with two on screen there is no telling which it means, so neither is told.
  assert.deepEqual(panes.where(), { open: false });
  assert.deepEqual(await panes.read(), { open: false });
  panes.hide("bank");
  assert.equal(panes.where().pane, "dev");
});

test("only a pane on screen has its picture taken", async () => {
  const { panes } = set();
  panes.go("a", "https://a.example/");
  assert.equal(await panes.picture("a"), null);
  panes.show("a", HERE);
  assert.equal(await panes.picture("a"), "data:,https://a.example/");
  assert.equal(await panes.picture("nobody"), null);
});

test("signing out: the panes on that site are closed for it, and those on screen open again without their history", async () => {
  const { panes, pages, look, alive } = set();
  await look("a");
  await look("b");
  panes.show("a", HERE);
  let during: string[] = [];
  await panes.without((url) => new URL(url).hostname === "a.example", async () => { during = alive(); });
  assert.deepEqual(during, ["b"], "no page of that site was open to write anything back");
  assert.deepEqual(alive(), ["a", "b"]);
  assert.equal(pages.at(-1)!.restored?.history, null);
  assert.deepEqual(pages.at(-1)!.laid, { x: 10, y: 21, width: 300, height: 200 });
  // One that only came from the site has it in its history, and is opened anew too. A failure leaves the panes back.
  await assert.rejects(panes.without((url) => url.includes("before.example"), () => Promise.reject(new Error("no"))), /no/);
  assert.equal(panes.state("a").open, true);
  assert.equal(panes.state("b").url, "https://b.example/");
});
