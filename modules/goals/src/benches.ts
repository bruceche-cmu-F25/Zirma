/** What the user does to a thing's workbenches (docs/design/desk.md §17.7): one made, renamed, given a 「下次」, archived,
 * put in another place among the others, given something more to hold. Each is a change to a page of the notes
 * (bench-page.ts), said by what changes and never as a whole page, so what another device wrote meanwhile stays.
 * Each answers the thing's benches as they are now. */
import { recordDomainEvent, Refused, type World } from "@zirma/module-kit";
import { type Library, type NotesPages, safeName } from "@zirma/module-notes";
import { benchPageText, itemsOf, nameOf, titleOf, UNNAMED, withItems, withName, withOrder, withSaid } from "./bench-page.ts";
import { ensurePage, goalOf, indexGoals, type Lang } from "./domain.ts";
import type { BenchItem, GoalBench, GoalSummary } from "./types.ts";

export interface BenchesAnswer { benches: GoalBench[] }

/** A page's words changed by `change`, over the version just read; done again on what it says then when another app
 * wrote it in between. */
function rewrite(world: World, notes: NotesPages, library: Library, page: string, change: (text: string) => string): void {
  for (let tries = 0; tries < 3; tries += 1) {
    const read = library.read(page);
    if (!read) throw new Refused("missing", "The workbench's page is gone");
    const text = change(read.text);
    if (text === read.text || notes.save(world, { id: page, base: read.fp, text }).ok) return;
  }
  throw new Refused("changed", "The workbench's page changed elsewhere; try again");
}

function benchOf(goal: GoalSummary, id: string): GoalBench {
  const bench = goal.benches.find((one) => one.id === id);
  if (!bench) throw new Refused("missing", "No such workbench");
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

export interface NewBench { id: string; name: string; next?: string; archived?: boolean; items?: readonly BenchItem[]; /** The bench it is a copy of: what is on that one is on this one too. */ from?: string }

/** A new bench, after the others, on its own level at the top. Its id is the device's (desks.ts): asked again with
 * the same one, as after a connection lost before the answer, there is still one. */
export function makeBench(world: World, notes: NotesPages, lang: Lang, id: string, input: NewBench): BenchesAnswer {
  return changing(world, notes, id, (goal, library) => {
    if (goal.benches.some((one) => one.id === input.id)) return;
    const source = input.from === undefined ? null : library.read(benchOf(goal, input.from).page);
    const cover = ensurePage(world, notes, lang, id, "bench").page;
    const name = oneLine(input.name) || UNNAMED[lang];
    const title = titleOf(library.freeName(cover, safeName(name) || UNNAMED[lang]));
    const items = [...(source ? itemsOf(library, goal.folder, source.text) : []), ...(input.items ?? [])];
    notes.create(world, { parent: cover, title, text: benchPageText({ id: input.id, name, next: input.next ?? "", archived: !!input.archived, items }, title) });
    rewrite(world, notes, library, cover, (text) => withOrder(text, [...goal.benches.map((one) => one.id), input.id]));
  });
}

export interface BenchChange { bench: string; name?: string; next?: string; archived?: boolean }

/** A bench's name (its page's, and so its file's), its 「下次」, or whether it is archived. */
export function changeBench(world: World, notes: NotesPages, lang: Lang, id: string, input: BenchChange): BenchesAnswer {
  return changing(world, notes, id, (goal, library) => {
    const bench = benchOf(goal, input.bench);
    const name = input.name === undefined ? undefined : oneLine(input.name) || UNNAMED[lang];
    let page = bench.page;
    if (name !== undefined && nameOf(titleOf(page), name) !== name) {
      const free = library.freeName(page.slice(0, page.lastIndexOf("/")), safeName(name) || UNNAMED[lang]);
      page = notes.move(world, { id: page, title: titleOf(free) }).id;
    }
    rewrite(world, notes, library, page, (text) => withSaid(name === undefined ? text : withName(text, titleOf(page), name), { next: input.next, archived: input.archived }));
  });
}

/** The benches in this order. Those it leaves out keep their turn after it; an id that is none of them is passed over. */
export function orderBenches(world: World, notes: NotesPages, lang: Lang, id: string, ids: readonly string[]): BenchesAnswer {
  return changing(world, notes, id, (goal, library) => {
    if (!goal.benches.length) return;
    const now = goal.benches.map((one) => one.id), wanted = [...new Set(ids)].filter((one) => now.includes(one));
    const cover = ensurePage(world, notes, lang, id, "bench").page;
    rewrite(world, notes, library, cover, (text) => withOrder(text, [...wanted, ...now.filter((one) => !wanted.includes(one))]));
  });
}

/** More things on a bench, after what it holds; one it holds already is not put there twice. */
export function addToBench(world: World, notes: NotesPages, id: string, input: { bench: string; items: readonly BenchItem[] }): BenchesAnswer {
  return changing(world, notes, id, (goal, library) => {
    rewrite(world, notes, library, benchOf(goal, input.bench).page, (text) => withItems(library, goal.folder, text, input.items));
  });
}

/** What is on a bench, in its order. */
export function benchItems(world: World, library: Library, id: string, bench: string): { items: BenchItem[] } {
  const goal = goalOf(world, id);
  const read = library.read(benchOf(goal, bench).page);
  if (!read) throw new Refused("missing", "The workbench's page is gone");
  return { items: itemsOf(library, goal.folder, read.text) };
}
