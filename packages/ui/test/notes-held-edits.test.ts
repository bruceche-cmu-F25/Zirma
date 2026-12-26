import assert from "node:assert/strict";
import { test } from "node:test";
import type { Node as PmNode } from "prosemirror-model";
import type { PageDetail } from "@zirma/module-notes/types";
import type { SaveAnswer } from "../src/pages/note/addresses.ts";
import { HeldEdits, type HeldEdit, type HeldNews } from "../src/pages/note/heldEdits.ts";
import { PageMoves } from "../src/pages/note/pageMoves.ts";

const doc = {} as PmNode;
const edit = (id = "Apple", text = "old\n"): HeldEdit => {
  const at = id.lastIndexOf("/");
  const page: PageDetail = { id, title: id.slice(at + 1), parent: at === -1 ? null : id.slice(0, at), file: true, zirma: false, icon: null, first: "", mtime: 0, created: 0, library: "lib", text, fp: "f0", mentions: [] };
  return { page, doc };
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A home node that answers saves in turn: saved, refused, or a request that failed on the way (throws). */
function node(...answers: Array<SaveAnswer | { refused: unknown } | Error>) {
  const asked: Array<{ base: string | null; text: string }> = [];
  const to: string[] = [];
  const save = async (body: { library: string; id: string; base: string | null; text: string }) => {
    asked.push({ base: body.base, text: body.text });
    to.push(body.id);
    const next = answers.shift() ?? { ok: true, fp: "f9" };
    if (next instanceof Error) throw next;
    return next;
  };
  return { asked, to, save };
}

function heard(held: HeldEdits) {
  const news: Array<[HeldNews["kind"], string]> = [];
  held.onNews(({ kind, edit: one }) => news.push([kind, one.page.id]));
  return news;
}

test("words held when their page closed are saved from there once the home node takes them, on the version they stand on", async () => {
  const held = new HeldEdits([5]);
  const news = heard(held);
  const { asked, save } = node(new Error("not reached"), new Error("not reached"), { ok: true, fp: "f2" });
  const apple = edit();
  held.hold(apple);
  assert.equal(held.size, 1);
  // The editor's own last save went through after all: let go, nothing said.
  held.settle(apple, { saved: true });
  assert.equal(held.size, 0);

  const again = edit();
  held.hold(again);
  // A save on its way when the page closed wrote an older version: the words now stand on that one.
  held.settle(again, { saved: false, text: "older\n", fp: "f1", write: "new\n", stuck: false, save });
  assert.deepEqual(news, [["held", "Apple"]]);
  await wait(60);
  assert.deepEqual(asked, [{ base: "f1", text: "new\n" }, { base: "f1", text: "new\n" }, { base: "f1", text: "new\n" }]);
  assert.equal(held.size, 0);
  assert.deepEqual(news, [["held", "Apple"], ["saved", "Apple"]]);
});

test("what only the user can settle is kept, not tried, and said: changed elsewhere, or words that would not read back", async () => {
  const held = new HeldEdits([5]);
  const news = heard(held);
  const changed = node({ refused: { code: "changed", detail: { reason: "changed", current: { text: "theirs\n", fp: "fX" } } } });
  const apple = edit("Apple");
  held.hold(apple);
  held.settle(apple, { saved: false, text: "old\n", fp: "f0", write: "new\n", stuck: false, save: changed.save });
  await wait(30);
  assert.equal(changed.asked.length, 1, "refused once, then not tried again");
  assert.equal(held.size, 1, "still held for the page to settle with the user");

  const never = node();
  const berry = edit("Berry");
  held.hold(berry);
  held.settle(berry, { saved: false, text: "old\n", fp: "f0", write: null, stuck: false, save: never.save });
  await wait(30);
  assert.equal(never.asked.length, 0);
  assert.deepEqual(news, [["held", "Apple"], ["stuck", "Apple"], ["stuck", "Berry"]]);

  // Opening the page takes the words back; nothing is held any more, so the window may go without asking.
  assert.equal(held.take("lib", "Apple")?.edit, apple);
  assert.equal(held.take("lib", "Berry")?.edit, berry);
  assert.equal(held.size, 0);
});

test("a page opened while a save from here is on its way gets the version it wrote; one opened before the last save is known keeps it", async () => {
  const held = new HeldEdits([5]);
  let land!: (answer: SaveAnswer) => void;
  const asked: string[] = [];
  const save = (body: { text: string }) => { asked.push(body.text); return new Promise<SaveAnswer>((resolve) => { land = resolve; }); };
  const apple = edit();
  held.hold(apple);
  held.settle(apple, { saved: false, text: "old\n", fp: "f0", write: "new\n", stuck: false, save });
  await wait(20);
  assert.deepEqual(asked, ["new\n"]);
  const taken = held.take("lib", "Apple");
  assert.ok(taken);
  land({ ok: true, fp: "f5" });
  assert.deepEqual(await taken.landed, { text: "new\n", fp: "f5" });
  await wait(20);
  assert.deepEqual(asked, ["new\n"], "not tried again from here once taken");

  // Opened again before the closed editor's last save was known: the page has the words; how that save ended is not
  // its business any more, and nothing is tried from here.
  const berry = edit("Berry");
  const { asked: berryAsked, save: berrySave } = node();
  held.hold(berry);
  const early = held.take("lib", "Berry");
  assert.equal(await early?.landed, null);
  held.settle(berry, { saved: false, text: "old\n", fp: "f0", write: "new\n", stuck: false, save: berrySave });
  await wait(20);
  assert.equal(berryAsked.length, 0);
  assert.equal(held.size, 0);
});

test("the window asks before it goes while words are held, and tries at once when it is back online", async () => {
  const held = new HeldEdits([60_000]);
  const handlers = new Map<string, (event: Event) => void>();
  held.watch({ addEventListener: (type: string, handler: (event: Event) => void) => handlers.set(type, handler) } as Pick<Window, "addEventListener">);
  const leave = () => {
    const event = { prevented: false, returnValue: undefined as unknown, preventDefault() { this.prevented = true; } };
    handlers.get("beforeunload")!(event as unknown as Event);
    return event.prevented;
  };
  assert.equal(leave(), false, "nothing held: the window goes");
  const { asked, save } = node(new Error("not reached"));
  const apple = edit();
  held.hold(apple);
  assert.equal(leave(), true, "asked even before the last save is known");
  held.settle(apple, { saved: false, text: "old\n", fp: "f0", write: "new\n", stuck: false, save });
  handlers.get("online")!({} as Event);
  await wait(10);
  assert.equal(asked.length, 1, "back online: tried without waiting out the pause");
  handlers.get("online")!({} as Event);
  await wait(10);
  assert.equal(asked.length, 2);
  assert.equal(held.size, 0);
  assert.equal(leave(), false);
});

/** What a save of a page that is no longer there is answered. */
const notThere = { refused: { code: "changed", detail: { reason: "changed", current: null } } };
const unsaved = (save: ReturnType<typeof node>["save"], more: { write?: string | null; stuck?: boolean } = {}) =>
  ({ saved: false as const, text: "old\n", fp: "f0", write: "new\n", stuck: false, save, ...more });

test("words held follow their page when it, or a page above it, is renamed or moved, and are saved where it is now", async () => {
  const held = new HeldEdits([60_000]);
  const news = heard(held);
  const moves = new PageMoves();
  moves.onMove((move) => held.moved(move));
  const look = edit("Plan/Look"), other = edit("Plans/Look");
  const { to, asked, save } = node();
  const others = node();
  held.hold(look);
  held.settle(look, unsaved(save));
  held.hold(other);
  held.settle(other, unsaved(others.save));

  // Another window renames the page above: sent at once to the new path, on the version the words stand on.
  moves.heard({ kind: "note.renamed", payload: { page: "Plan B", from: "Plan", to: "Plan B" } });
  await wait(5);
  assert.deepEqual(to, ["Plan B/Look"]);
  assert.deepEqual(asked, [{ base: "f0", text: "new\n" }]);
  assert.deepEqual(news, [["held", "Plan/Look"], ["held", "Plans/Look"], ["saved", "Plan B/Look"]]);
  assert.deepEqual(others.to, [], "a page whose name only begins the same stays where it is");
  assert.equal(held.take("lib", "Plans/Look")?.edit, other);
  assert.equal(held.size, 0);

  // Renamed itself, and that taken back in another window: each is followed; anything else said of a page is not a move.
  const down = node(new Error("not reached"), new Error("not reached"));
  const pear = edit("Pear");
  held.hold(pear);
  held.settle(pear, unsaved(down.save));
  moves.heard({ kind: "note.renamed", payload: { page: "Fruit/Quince", from: "Pear", to: "Fruit/Quince" } });
  await wait(5);
  assert.deepEqual([pear.page.id, pear.page.title, pear.page.parent], ["Fruit/Quince", "Quince", "Fruit"]);
  assert.equal(held.take("lib", "Pear"), null, "nothing is held where it was");
  moves.heard({ kind: "note.undone", payload: { entry: "e", page: "Fruit/Quince" } });
  assert.equal(pear.page.id, "Fruit/Quince", "another change taken back moves nothing");
  moves.heard({ kind: "note.undone", payload: { entry: "e", page: "Fruit/Quince", from: "Fruit/Quince", to: "Pear" } });
  await wait(5);
  assert.deepEqual(down.to, ["Fruit/Quince", "Pear"]);
  assert.equal(held.take("lib", "Pear")?.edit, pear, "opened where it is now, the page gets its words");
});

test("a page that moves while a save of its words is on its way gets them where it went, and nothing is said of it", async () => {
  const held = new HeldEdits([60_000]);
  const news = heard(held);
  // The closed editor's own last save was sent to where the page was.
  const first = node();
  const look = edit("Plan/Look");
  held.hold(look);
  held.moved({ from: "Plan", to: "Plan B", under: true });
  held.settle(look, unsaved(first.save, { stuck: true }));
  await wait(5);
  assert.deepEqual(first.to, ["Plan B/Look"]);

  // So was a save from here.
  let answer!: (answer: SaveAnswer | { refused: unknown }) => void;
  const to: string[] = [];
  const berry = edit("Plan/Berry");
  held.hold(berry);
  held.moved({ from: "Plan", to: "Plan B", under: true });
  held.settle(berry, unsaved((body) => { to.push(body.id); return new Promise((resolve) => { answer = resolve; }); }));
  held.moved({ from: "Plan B", to: "Plan C", under: true });
  assert.deepEqual(to, ["Plan B/Berry"], "one save at a time");
  answer(notThere);
  await wait(5);
  assert.deepEqual(to, ["Plan B/Berry", "Plan C/Berry"]);
  answer({ ok: true, fp: "f1" });
  await wait(5);
  assert.equal(held.size, 0);
  assert.deepEqual(news, [], "nobody was told they were not saved, so nobody is told they are");
});

test("words only the user can settle follow the page too, and are tried once more where it is now", async () => {
  const held = new HeldEdits([5]);
  const news = heard(held);
  // Refused where the page was, before this window heard that it had moved.
  const { to, save } = node(notThere);
  const look = edit("Plan/Look");
  held.hold(look);
  held.settle(look, unsaved(save));
  await wait(30);
  assert.deepEqual(news, [["held", "Plan/Look"], ["stuck", "Plan/Look"]]);
  held.moved({ from: "Plan", to: "Plan B", under: true });
  await wait(5);
  assert.deepEqual(to, ["Plan/Look", "Plan B/Look"]);
  assert.deepEqual(news.at(-1), ["saved", "Plan B/Look"]);

  // Words that would not read back are not sent anywhere, but wait at the page's new id.
  const never = node();
  const berry = edit("Plan/Berry");
  held.hold(berry);
  held.settle(berry, unsaved(never.save, { write: null }));
  held.moved({ from: "Plan", to: "Plan B", under: true });
  await wait(5);
  assert.deepEqual(never.to, []);
  assert.equal(held.take("lib", "Plan B/Berry")?.edit, berry);
});

test("a deleted page can be shown as it was while its words are held, and a page that comes to its place takes none of them away", async () => {
  const held = new HeldEdits([60_000]);
  const gone = edit("Plan", "the first plan\n"), draft = edit("Draft", "the second\n");
  held.hold(gone);
  held.settle(gone, unsaved(node(notThere).save, { stuck: true }));
  assert.equal(held.page("lib", "Plan")?.text, "old\n");
  assert.equal(held.page("other", "Plan"), null, "another notes folder's page of that name is another page");
  held.hold(draft);
  held.settle(draft, unsaved(node(new Error("not reached")).save));
  held.moved({ from: "Draft", to: "Plan", under: true });
  await wait(5);
  assert.equal(held.size, 2, "the words of both are held");
  assert.equal(held.take("lib", "Plan")?.edit, draft);
  assert.equal(held.take("lib", "Plan")?.edit, gone);
  assert.equal(held.page("lib", "Plan"), null);
});
