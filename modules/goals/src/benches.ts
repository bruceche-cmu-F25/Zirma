/** What the user does to a thing's workbenches (docs/design/desk.md §17.4, §17.7): two things side by side given a name,
 * renamed, one side changed, archived, let go, put in another order. And to the thing's own two lists (`GoalThings`):
 * what it has from outside its folder, and what is at hand. Each is a change to a page of the notes (bench-page.ts),
 * said by what changes and never as a whole page, so what another device wrote meanwhile stays. Each answers the
 * thing's benches as they are now.
 *
 * What is on a workbench is the thing's: a web page or a page from elsewhere put on one is written to the thing's own
 * list first and read back there, and only then to the workbench. An interruption between the two leaves a row more,
 * never one less (§17.8). */
import { existsSync } from "node:fs";
import { recordDomainEvent, Refused, type World } from "@zirma/module-kit";
import { type Library, type NotesPages, safeName } from "@zirma/module-notes";
import { benchPageText, holding, itemsOf, nameOf, pagesIn, thingsOf, titleOf, UNNAMED, withName, withOrder, withArchived, withoutThings, withThings, withThingsInOrder, type ThingList } from "./bench-page.ts";
import { ensurePage, findPage, goalOf, indexGoals, rewrite, type Lang } from "./domain.ts";
import { isOwn, sameItem, type BenchItem, type GoalBench, type GoalSummary, type GoalThings } from "./types.ts";

interface BenchesAnswer { benches: GoalBench[] }

/** `gone`: the goal is there and the workbench is not, so nothing said of it will ever be done. The goal itself missing may
 * be only its folder away for a moment. */
function benchOf(goal: GoalSummary, id: string): GoalBench {
  const bench = goal.benches.find((one) => one.id === id);
  if (!bench) throw new Refused("missing", "No such workbench", { gone: id });
  return bench;
}

/** One change to a thing's benches, all of it or none: its pages, the index of them, and the word to the devices. */
function changing(world: World, notes: NotesPages, id: string, change: (goal: GoalSummary, library: Library) => void): BenchesAnswer {
  world.tx(() => {
    // As its files are now: a page renamed in another app a moment ago is found.
    indexGoals(world, notes);
    change(goalOf(world, id), notes.library(world).library);
    indexGoals(world, notes);
    recordDomainEvent(world, { kind: "goal.benches", subject: `goal:${id}`, payload: { id } });
  });
  return { benches: goalOf(world, id).benches };
}

const oneLine = (words: string) => words.replace(/\s+/g, " ").trim();

/** What of these the thing has nowhere else: a page of its folder is its own already, and its main thread is no thing
 * of a list. Written to the thing's own list, and read back there before anything else is changed. */
function keptByTheThing(world: World, notes: NotesPages, lang: Lang, goal: GoalSummary, library: Library, items: readonly BenchItem[]): void {
  const outside = items.filter((item) => !isOwn(item, goal.folder));
  if (!outside.length) return;
  const cover = ensurePage(world, notes, lang, goal.id, "bench").page;
  rewrite(world, notes, cover, (text) => withThings(library, goal.folder, text, "kept", outside));
  const kept = thingsOf(library, goal.folder, library.read(cover)?.text ?? "").kept;
  if (!outside.every((item) => kept.some((one) => sameItem(one, item)))) throw new Refused("changed", "The overview's page changed elsewhere; try again");
}

interface NewBench { id: string; name: string; items?: readonly BenchItem[] }

/** A new bench, after the others. Its id is the device's (desks.ts): asked again with the same one, as after a
 * connection lost before the answer, there is still one. */
export function makeBench(world: World, notes: NotesPages, lang: Lang, id: string, input: NewBench): BenchesAnswer {
  return changing(world, notes, id, (goal, library) => {
    if (goal.benches.some((one) => one.id === input.id)) return;
    const items = input.items ?? [];
    keptByTheThing(world, notes, lang, goal, library, items);
    const cover = ensurePage(world, notes, lang, id, "bench").page;
    const name = oneLine(input.name) || UNNAMED[lang];
    const title = titleOf(library.freeName(cover, safeName(name) || UNNAMED[lang]));
    notes.create(world, { parent: cover, title, text: benchPageText({ id: input.id, name, items }, title) });
    rewrite(world, notes, cover, (text) => withOrder(text, [...goal.benches.map((one) => one.id), input.id]));
  });
}

/** What is on a bench is these now. What a bench of two held is the thing's already, unless the user has taken it off
 * since; more than two, as another app may write, was written nowhere else, so it is the thing's first. */
export function holdOnBench(world: World, notes: NotesPages, lang: Lang, id: string, input: { bench: string; items: readonly BenchItem[] }): BenchesAnswer {
  return changing(world, notes, id, (goal, library) => {
    const { page } = benchOf(goal, input.bench);
    const read = library.read(page);
    if (!read) throw new Refused("missing", "The workbench's page is gone");
    const held = itemsOf(library, goal.folder, read.text);
    keptByTheThing(world, notes, lang, goal, library, held.length > 2 ? [...held, ...input.items] : input.items);
    rewrite(world, notes, page, (text) => holding(library, goal.folder, text, input.items));
  });
}

interface BenchChange { bench: string; name?: string; archived?: boolean }

/** A bench's name (its page's, and so its file's), or whether it is archived. */
export function changeBench(world: World, notes: NotesPages, lang: Lang, id: string, input: BenchChange): BenchesAnswer {
  return changing(world, notes, id, (goal, library) => {
    const bench = benchOf(goal, input.bench);
    const name = input.name === undefined ? undefined : oneLine(input.name) || UNNAMED[lang];
    let page = bench.page;
    if (name !== undefined && nameOf(titleOf(page), name) !== name) {
      const free = library.freeName(page.slice(0, page.lastIndexOf("/")), safeName(name) || UNNAMED[lang]);
      page = notes.move(world, { id: page, title: titleOf(free) }).id;
    }
    rewrite(world, notes, page, (text) => {
      const named = name === undefined ? text : withName(text, titleOf(page), name);
      return input.archived === undefined ? named : withArchived(named, input.archived);
    });
  });
}

/** The benches in this order. Those it leaves out keep their turn after it; an id that is none of them is passed over. */
export function orderBenches(world: World, notes: NotesPages, lang: Lang, id: string, ids: readonly string[]): BenchesAnswer {
  return changing(world, notes, id, (goal) => {
    if (!goal.benches.length) return;
    const now = goal.benches.map((one) => one.id), wanted = [...new Set(ids)].filter((one) => now.includes(one));
    const cover = ensurePage(world, notes, lang, id, "bench").page;
    rewrite(world, notes, cover, (text) => withOrder(text, [...wanted, ...now.filter((one) => !wanted.includes(one))]));
  });
}

/** A bench let go (「不留了」): its page goes to the notes' trash, and what was on it is where it always was.
 * `restoreBench` with the entry it answers puts it back. A page kept under it, one of the benches of before among them,
 * is moved up first: only the one the user let go goes. */
export function removeBench(world: World, notes: NotesPages, id: string, bench: string): BenchesAnswer & { entry: string | null } {
  let entry: string | null = null;
  const answer = changing(world, notes, id, (goal, library) => {
    const { page } = benchOf(goal, bench), up = page.slice(0, page.lastIndexOf("/"));
    for (const under of pagesIn(library, page)) {
      // Under its own name while that is free, whatever is in it.
      const at = `${up}/${titleOf(under)}`, taken = existsSync(library.file(at)) || existsSync(library.folder(at));
      const moved = notes.move(world, { id: under, parent: up, ...(taken ? { title: titleOf(library.freeName(up, safeName(titleOf(under)) || UNNAMED.zh)) } : {}) }).id;
      const known = goal.benches.find((one) => one.page === under);
      if (known) rewrite(world, notes, moved, (text) => withName(text, titleOf(moved), known.name));
    }
    entry = notes.trash(world, page).entry;
  });
  return { ...answer, entry };
}
export const restoreBench = (world: World, notes: NotesPages, id: string, entry: string): BenchesAnswer =>
  changing(world, notes, id, () => { notes.restore(world, entry); });

/* ── The thing's own lists, on its cover ── */

/** One change to the cover, made when the folder has none. */
const changingCover = (world: World, notes: NotesPages, lang: Lang, id: string, change: (library: Library, folder: string, text: string) => string): BenchesAnswer =>
  changing(world, notes, id, (goal, library) => {
    const cover = ensurePage(world, notes, lang, id, "bench").page;
    rewrite(world, notes, cover, (text) => change(library, goal.folder, text));
  });

/** More things in a list, after what it holds or before one of them; one it holds already is not put there twice. */
export const addThings = (world: World, notes: NotesPages, lang: Lang, id: string, input: { list: ThingList; items: readonly BenchItem[]; before?: BenchItem }): BenchesAnswer =>
  changingCover(world, notes, lang, id, (library, folder, text) => withThings(library, folder, text, input.list, input.items, input.before));
/** Things taken off a list. The things themselves stay where they are. */
export const takeThings = (world: World, notes: NotesPages, lang: Lang, id: string, input: { list: ThingList; items: readonly BenchItem[] }): BenchesAnswer =>
  changingCover(world, notes, lang, id, (library, folder, text) => withoutThings(library, folder, text, input.list, input.items));
/** Things of a list in the order the user dragged them into, among the places they have there. */
export const sortThings = (world: World, notes: NotesPages, lang: Lang, id: string, input: { list: ThingList; items: readonly BenchItem[] }): BenchesAnswer =>
  changingCover(world, notes, lang, id, (library, folder, text) => withThingsInOrder(library, folder, text, input.list, input.items));

/** What a thing's cover lists; nothing while the folder has none. */
export function goalThings(world: World, library: Library, id: string): GoalThings {
  const { folder } = goalOf(world, id);
  const cover = findPage(library, folder, "bench");
  return cover ? thingsOf(library, folder, cover.text) : { kept: [], hand: [] };
}
