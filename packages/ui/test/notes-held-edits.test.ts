import assert from "node:assert/strict";
import { test } from "node:test";
import type { Node as PmNode } from "prosemirror-model";
import type { SaveAnswer } from "../src/pages/note/addresses.ts";
import { HeldEdits, type HeldEdit, type HeldNews } from "../src/pages/note/heldEdits.ts";

const doc = {} as PmNode;
const edit = (key = "Apple"): HeldEdit => ({ key, library: "lib", id: key, title: key, doc, text: "old\n", fp: "f0" });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A home node that answers saves in turn: saved, refused, or a request that failed on the way (throws). */
function node(...answers: Array<SaveAnswer | { refused: unknown } | Error>) {
  const asked: Array<{ base: string | null; text: string }> = [];
  const save = async (body: { library: string; id: string; base: string | null; text: string }) => {
    asked.push({ base: body.base, text: body.text });
    const next = answers.shift() ?? { ok: true, fp: "f9" };
    if (next instanceof Error) throw next;
    return next;
  };
  return { asked, save };
}

function heard(held: HeldEdits) {
  const news: Array<[HeldNews["kind"], string]> = [];
  held.onNews(({ kind, edit: one }) => news.push([kind, one.id]));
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
  assert.equal(held.take("Apple")?.edit, apple);
  assert.equal(held.take("Berry")?.edit, berry);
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
  const taken = held.take("Apple");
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
  const early = held.take("Berry");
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
