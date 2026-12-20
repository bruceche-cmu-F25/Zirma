/** The notes directory sent as a change (snapshot-patch.ts): whatever changed, the device that applies the change to
 * the directory it held ends up with exactly the home node's new one. Made-up pages, in the order listPages keeps. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyNotesPatch, diffNotes } from "../src/snapshot-patch.ts";
import type { NotePage, NotesSnapshot } from "../src/types.ts";

const library = { id: "library", root: "/notes", error: null };
const byListOrder = (a: NotePage, b: NotePage) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()) || a.id.localeCompare(b.id);
const compile = { enabled: true, time: "03:00", running: false };
const directory = (pages: NotePage[], extra: Partial<NotesSnapshot> = {}): NotesSnapshot => ({ library, compile, ...extra, pages: [...pages].sort(byListOrder) });
const page = (id: string, more: Partial<NotePage> = {}): NotePage =>
  ({ id, title: id, parent: null, file: true, zirma: false, icon: null, first: `About ${id}.`, mtime: 1, created: 1, rank: null, ...more });
/** What crosses the wire: both sides only ever see JSON. */
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function roundTrip(before: NotesSnapshot, after: NotesSnapshot) {
  const changes = diffNotes(before, after);
  assert.ok(changes, "a small change is sent as a change");
  assert.deepEqual(applyNotesPatch(wire(before), wire(changes)), wire(after));
  return changes;
}

test("each kind of change to the directory comes out the same on the device", () => {
  const pages = ["Alpha", "beta", "Gamma", "delta", "Epsilon"].map((id) => page(id));
  const before = directory(pages, { tidied: false });
  const edit = (id: string, more: Partial<NotePage>) => pages.map((one) => (one.id === id ? { ...one, ...more } : one));
  roundTrip(before, directory(edit("beta", { first: "New words.", mtime: 2 })));
  roundTrip(before, directory(edit("Gamma", { rank: 0, icon: "cup" })));
  roundTrip(before, directory(edit("delta", { title: "aardvark" })));
  roundTrip(before, directory([...pages, page("Zeta"), page("aaa")]));
  roundTrip(before, directory(pages.filter((one) => one.id !== "Alpha" && one.id !== "Epsilon")));
  roundTrip(before, directory(pages, { tidied: true, kept: { page: "beta", entry: "e1", at: "2026-12-02" } }));
  assert.deepEqual(roundTrip(before, directory(pages)).upsert, [], "nothing changed: nothing sent");
});

test("a field NotePage does not have yet still counts as a change", () => {
  const before = directory([page("A"), page("B")]);
  const later = (tags: unknown) => ({ ...page("B"), tags }) as NotePage;
  const withTags = directory([page("A"), later(["one"])]);
  const sent = (changes: ReturnType<typeof roundTrip>) => changes.upsert.map(({ page }) => page.id);
  assert.deepEqual(sent(roundTrip(before, withTags)), ["B"]);
  // A list of plain values is the same when its items are, and a change to them is sent.
  assert.deepEqual(sent(roundTrip(withTags, directory([page("A"), later(["one"])]))), []);
  assert.deepEqual(sent(roundTrip(withTags, directory([page("A"), later(["one", "two"])]))), ["B"]);
  // Anything else that is not a plain value is never taken as the same: sent again rather than missed.
  assert.deepEqual(sent(roundTrip(directory([page("A"), later({ n: 1 })]), directory([page("A"), later({ n: 1 })]))), ["B"]);
});

test("pages with things put in them are not sent again while they stay as they are", () => {
  const pages = Array.from({ length: 200 }, (_, i) => page(`P${i}`, { materials: i % 2 ? ["pdf", "image"] : ["video"] }));
  const before = directory(pages);
  // Read again from the index, as the home node does: equal lists, not the same ones.
  const again = (change: (one: NotePage) => NotePage) => directory(wire(pages).map(change));
  const sent = (changes: ReturnType<typeof roundTrip>) => changes.upsert.map(({ page }) => page.id);
  assert.deepEqual(sent(roundTrip(before, again((one) => (one.id === "P3" ? { ...one, first: "New." } : one)))), ["P3"]);
  assert.deepEqual(sent(roundTrip(before, again((one) => (one.id === "P5" ? { ...one, materials: ["pdf"] } : one)))), ["P5"]);
});

test("random edits, additions, removals and renames all come out the same", () => {
  let seed = 7;
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  let pages = Array.from({ length: 60 }, (_, i) => page(`Page ${i}`, { first: `Words ${i}`, mtime: i }));
  let next = 60;
  for (let round = 0; round < 200; round++) {
    const before = directory(pages);
    const changed = [...pages];
    for (let k = Math.floor(random() * 6); k >= 0; k--) {
      const at = Math.floor(random() * changed.length);
      switch (pick(["edit", "rename", "rank", "add", "remove"] as const)) {
        case "edit": changed[at] = { ...changed[at], first: `Edit ${round}.${k}`, mtime: round * 10 + k }; break;
        case "rename": changed[at] = { ...changed[at], title: `${pick(["a", "M", "z"])}${round}-${k}` }; break;
        case "rank": changed[at] = { ...changed[at], rank: pick([null, 0, 1, 2]) }; break;
        case "add": changed.push(page(`New ${next++}`, { title: pick(["0", "m", "Z"]) + next })); break;
        case "remove": if (changed.length > 1) changed.splice(at, 1); break;
      }
    }
    roundTrip(before, directory(changed));
    pages = changed;
  }
});

test("a library switch or a large change sends the whole directory", () => {
  const many = Array.from({ length: 200 }, (_, i) => page(`P${i}`));
  const before = directory(many);
  assert.equal(diffNotes(before, { ...directory(many), library: { ...library, id: "other" } }), null);
  assert.equal(diffNotes(before, directory(many.map((one) => ({ ...one, mtime: 9 })))), null);
  assert.equal(diffNotes(before, directory(many.slice(0, 50))), null);
});
