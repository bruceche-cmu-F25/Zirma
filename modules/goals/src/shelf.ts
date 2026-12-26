/** The shelf the folders stand on (docs/design/desk.md §17.1, §17.7): the order the user put them in, the groups they
 * named, and the folders put away. Which group a folder is in and whether it is put away are said in the goal's own file
 * (`group:`, `state: archived`), so they go with the folder. The groups' order, and a group with nothing in it, are in no
 * file: they are kept here, as the folders' order is. */
import { listAutomations, partsOf, recordDomainEvent, Refused, switchAutomation, type World } from "@zirma/module-kit";
import type { NotesPages } from "@zirma/module-notes";
import { setProperty } from "@zirma/module-notes/markdown";
import { goalOf, indexGoals, listGoals, saveOwn } from "./domain.ts";

/** A list with the ones named put in that order, each in a place one of them had: what is not named stays where it is. */
function inOrder(now: readonly string[], named: readonly string[]): string[] {
  const wanted = [...new Set(named)].filter((one) => now.includes(one)), taken = new Set(wanted);
  let next = 0;
  return now.map((one) => (taken.has(one) ? wanted[next++]! : one));
}

/** A group's name as it is kept: the name of one there is, however a file has it; of a new one, on one line. */
function groupName(said: string, now: readonly string[]): string {
  const name = now.includes(said) ? said : said.replace(/\s+/g, " ").trim();
  if (!name) throw new Refused("invalid", "A group needs a name");
  return name;
}

/** Puts a folder in a group, or in none: said in its goal's file. */
const intoGroup = (world: World, notes: NotesPages, id: string, group: string | null) => saveOwn(world, notes, id, (text) => setProperty(text, "group", group));

/** The groups in the user's order. One only a folder's file names (a folder brought from elsewhere) comes last, and is
 * not there while every folder that names it is put away. */
export function listGroups(world: World): string[] {
  const placed = world.db.prepare("SELECT name FROM goal_groups ORDER BY place").all().map((row) => row.name as string);
  return [...new Set([...placed, ...listGoals(world).flatMap((goal) => (goal.group && goal.state === "active" ? [goal.group] : []))])];
}
function writeGroups(world: World, names: readonly string[]): void {
  world.db.prepare("DELETE FROM goal_groups").run();
  names.forEach((name, place) => world.db.prepare("INSERT INTO goal_groups (name, place) VALUES (?, ?)").run(name, place));
}

/** One change to the shelf, all of it or none: the files it writes to, the index of them, and the word to the devices. */
function changing<T>(world: World, notes: NotesPages, what: string, change: () => T): T {
  return world.tx(() => {
    const answer = change();
    indexGoals(world, notes);
    recordDomainEvent(world, { kind: `goal.${what}`, subject: "goal", payload: {} });
    return answer;
  });
}

/** The folders put in this order by the user, who dragged one among the others, and the group the dragged one now stands
 * in (`into`). A folder the list leaves out, as one put away, keeps its place; a name it has that is no goal is passed
 * over. */
export function placeGoals(world: World, notes: NotesPages, input: { ids: readonly string[]; into?: { id: string; group: string | null } }): { ok: true } {
  const { ids, into } = input;
  return changing(world, notes, "placed", () => {
    // One only its folders' files name is a group like the others from now on: it stays when the last of them is dragged out.
    writeGroups(world, listGroups(world));
    const order = inOrder(listGoals(world).map((goal) => goal.id), ids);
    world.db.prepare("DELETE FROM goal_places").run();
    order.forEach((id, place) => world.db.prepare("INSERT INTO goal_places (id, place) VALUES (?, ?)").run(id, place));
    if (into) intoGroup(world, notes, into.id, into.group === null ? null : groupName(into.group, listGroups(world)));
    return { ok: true };
  });
}

/** A group with a name, after the others or at a place among them, and the folders that stand in it from the start. One of
 * that name is that group: asked twice, it is made once. */
export function makeGroup(world: World, notes: NotesPages, input: { name: string; at?: number; goals?: readonly string[] }): { name: string } {
  const now = listGroups(world), name = groupName(input.name, now);
  return changing(world, notes, "grouped", () => {
    writeGroups(world, now.includes(name) ? now : now.toSpliced(input.at ?? now.length, 0, name));
    // One deleted since the group was taken away is passed over.
    const there = new Set(listGoals(world).map((goal) => goal.id));
    for (const id of input.goals ?? []) if (there.has(id)) intoGroup(world, notes, id, name);
    return { name };
  });
}

/** Another name for a group, for every folder in it, those put away too. */
export function renameGroup(world: World, notes: NotesPages, input: { name: string; to: string }): { name: string } {
  const now = listGroups(world), to = groupName(input.to, now);
  if (!now.includes(input.name)) throw new Refused("missing", "No such group");
  if (to === input.name) return { name: to };
  if (now.includes(to)) throw new Refused("invalid", "There is a group of that name already");
  return changing(world, notes, "grouped", () => {
    for (const goal of listGoals(world)) if (goal.group === input.name) intoGroup(world, notes, goal.id, to);
    writeGroups(world, now.map((one) => (one === input.name ? to : one)));
    return { name: to };
  });
}

/** The groups put in this order. */
export const orderGroups = (world: World, notes: NotesPages, names: readonly string[]): { ok: true } =>
  changing(world, notes, "grouped", () => { writeGroups(world, inOrder(listGroups(world), names)); return { ok: true }; });

/** A group let go: its folders stay, in no group. What it answers makes it again (`makeGroup`). */
export function removeGroup(world: World, notes: NotesPages, name: string): { at: number; goals: string[] } {
  const now = listGroups(world), at = now.indexOf(name);
  if (at === -1) throw new Refused("missing", "No such group");
  return changing(world, notes, "grouped", () => {
    const goals = listGoals(world).filter((goal) => goal.group === name).map((goal) => goal.id);
    for (const id of goals) intoGroup(world, notes, id, null);
    writeGroups(world, now.filter((one) => one !== name));
    return { at, goals };
  });
}

/* ── Put away, and back ── */

const automationsOn = (world: World, goal: string): Set<string> =>
  new Set(partsOf(world, `goal:${goal}`).flatMap(({ part }) => (part.startsWith("automation:") ? [part.slice("automation:".length)] : [])));

/** A folder put away. The automations on its goal stop; which ones were stopped is remembered, so one the user had turned
 * off themself stays off when the folder comes back. Its to-dos are left as they are. */
export function archiveGoal(world: World, notes: NotesPages, id: string): { stopped: number } {
  goalOf(world, id);
  return changing(world, notes, "archived", () => {
    saveOwn(world, notes, id, (text) => setProperty(text, "state", "archived"));
    const on = automationsOn(world, id), running = listAutomations(world).filter((one) => on.has(one.id) && one.enabled);
    for (const { id: automation } of running) {
      switchAutomation(world, automation, false);
      world.db.prepare("INSERT OR IGNORE INTO goal_stopped (goal, automation) VALUES (?, ?)").run(id, automation);
    }
    return { stopped: running.length };
  });
}

/** The automations stopped with a folder go on, each from its next turn: those still on its goal. Says how many. */
function startAgain(world: World, id: string): number {
  const were = new Set(world.db.prepare("SELECT automation FROM goal_stopped WHERE goal = ?").all(id).map((row) => row.automation as string)), on = automationsOn(world, id);
  const stopped = listAutomations(world).filter((one) => were.has(one.id) && on.has(one.id) && !one.enabled);
  for (const { id: automation } of stopped) switchAutomation(world, automation, true);
  world.db.prepare("DELETE FROM goal_stopped WHERE goal = ?").run(id);
  return stopped.length;
}
/** Back on the shelf, in the group and the place it had, and the automations stopped with it go on. */
export function unarchiveGoal(world: World, notes: NotesPages, id: string): { started: number } {
  goalOf(world, id);
  return changing(world, notes, "unarchived", () => {
    saveOwn(world, notes, id, (text) => setProperty(text, "state", null));
    return { started: startAgain(world, id) };
  });
}
/** The same for a folder that came back without being asked for here: its archiving undone in the goal's file, or the line
 * taken out in another app. */
export function startReturned(world: World): void {
  const stopped = new Set(world.db.prepare("SELECT DISTINCT goal FROM goal_stopped").all().map((row) => row.goal as string));
  if (!stopped.size) return;
  world.tx(() => { for (const goal of listGoals(world)) if (goal.state === "active" && stopped.has(goal.id)) startAgain(world, goal.id); });
}
