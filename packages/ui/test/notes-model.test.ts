import assert from "node:assert/strict";
import { test } from "node:test";
import type { Proposal } from "@zirma/protocol";
import type { HistoryEntry, NotePage, PageDetail } from "@zirma/module-notes/types";
import { setLocale } from "@zirma/words/dict";
import {
  besideOf, dayOf, dropPlan, historyLine, linkTarget, pageAbove, pagesAbove, pagesNamed, pathOf, proposalOf, proposedEdits, proposedPages, putWhy, undoWhy,
} from "../src/pages/note/notesModel.ts";

const page = (id: string, extra: Partial<NotePage> = {}): NotePage => ({
  id, title: id.split("/").pop()!, parent: id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : null, zirma: id.startsWith("zirma_notes/"),
  file: true, mtime: 0, created: 0, ...extra,
} as NotePage);

test("where a page is: the pages above it, its path without Zirma's folder, the page one level up", () => {
  assert.deepEqual(pagesAbove("a/b/c"), ["a", "a/b"]);
  assert.deepEqual(pathOf("zirma_notes/topics/rust"), ["topics"]);
  assert.deepEqual(pathOf("course/week 1"), ["course"]);
  assert.equal(pageAbove("course/week 1"), "course");
  assert.equal(pageAbove("course"), null);
  assert.equal(pageAbove("zirma_notes/rust"), null, "Zirma's own folder is not a page");
});

test("the pages beside one, of its own layer, in the order chosen", () => {
  const pages = [page("c"), page("c/l1", { rank: 0 }), page("c/l2", { rank: 1 }), page("c/l3", { rank: 2 }), page("zirma_notes/x")];
  assert.deepEqual(besideOf(pages, pages[2], "place"), { previous: pages[1], next: pages[3] });
  assert.deepEqual(besideOf(pages, pages[1], "place"), { previous: null, next: pages[2] });
  assert.deepEqual(besideOf(pages, pages[0], "place"), { previous: null, next: null }, "Zirma's pages are not beside the user's");
});

test("「搜索或新建」 finds pages by name or path; nothing typed finds nothing", () => {
  const pages = [page("Recipes"), page("Recipes/Bread"), page("Work/Bread plan")];
  assert.deepEqual(pagesNamed(pages, " bread ").map((one) => one.id), ["Recipes/Bread", "Work/Bread plan"]);
  assert.deepEqual(pagesNamed(pages, "recipes").map((one) => one.id), ["Recipes", "Recipes/Bread"]);
  assert.deepEqual(pagesNamed(pages, "  "), []);
});

test("Recent's day: today by the hour, the six days before by the day of the week, before that by the date", () => {
  setLocale("en");
  const now = new Date(2026, 11, 5, 15, 0);
  assert.deepEqual(dayOf(new Date(2026, 11, 5, 9, 7).getTime(), now), { day: "today", at: "09:07" });
  assert.deepEqual(dayOf(new Date(2026, 11, 4, 23, 30).getTime(), now), { day: "week", at: "Fri" });
  assert.deepEqual(dayOf(new Date(2026, 10, 29, 8, 0).getTime(), now), { day: "week", at: "Sun" });
  assert.deepEqual(dayOf(new Date(2026, 10, 28, 23, 59).getTime(), now), { day: "earlier", at: "Nov 28" });
  assert.equal(dayOf(new Date(2025, 10, 20).getTime(), now).at, "Nov 20, 2025");
});

test("a link goes to a heading here, a page (and a heading there), a choice of pages, or a new page", () => {
  const pages = [page("Rust"), page("Course/Rust"), page("Course/Week 1"), page("Other/Week 1")];
  const here = { id: "Course/Week 1", parent: "Course" };
  assert.deepEqual(linkTarget("#Setup", pages, here), { kind: "here", heading: "Setup" });
  assert.deepEqual(linkTarget("Course/Week 1#Setup", pages, here), { kind: "here", heading: "Setup" }, "its own page by path");
  assert.deepEqual(linkTarget("course/rust", pages, here), { kind: "open", id: "Course/Rust" });
  assert.deepEqual(linkTarget("Rust#Ownership", pages, here), { kind: "open", id: "Rust", heading: "Ownership" }, "a path first");
  assert.deepEqual(linkTarget("Week 1", pages, { id: "Course/Rust", parent: "Course" }), { kind: "open", id: "Course/Week 1" }, "the one in this folder");
  assert.deepEqual(linkTarget("Week 1", pages, { id: "Rust", parent: null }), { kind: "choose", name: "Week 1", pages: [pages[2], pages[3]] });
  assert.deepEqual(linkTarget("Go", pages, here), { kind: "make", name: "Go" });
  assert.deepEqual(linkTarget("", pages, here), { kind: "none" });
});

test("a page dropped in the tree: inside another, or before or after it among the pages beside it", () => {
  const pages = [page("a", { rank: 0 }), page("b", { rank: 1 }), page("c", { rank: 2 }), page("b/x"), page("d")];
  const after = dropPlan(pages, pages, "a", { id: "c", where: "after" })!;
  assert.equal(after.move, false);
  assert.deepEqual(after.order("a"), ["b", "c", "a", "d"]);
  assert.deepEqual(dropPlan(pages, pages, "d", { id: "b", where: "before" })!.order("d"), ["a", "d", "b", "c"]);
  const inside = dropPlan(pages, pages, "d", { id: "b", where: "inside" })!;
  assert.deepEqual([inside.move, inside.parent, inside.into], [true, "b", "b"]);
  const out = dropPlan(pages, pages, "b/x", { id: "a", where: "after" })!;
  assert.deepEqual([out.move, out.parent, out.order("x")], [true, null, ["a", "x", "b", "c", "d"]], "ordered by the id it has once moved");
  assert.equal(dropPlan(pages, pages, "b/x", { id: "b", where: "inside" }), null, "already there");
  assert.equal(dropPlan(pages, pages, "gone", { id: "b", where: "inside" }), null);
});

test("a history step in a line, and why a step back did not work", () => {
  setLocale("en");
  const entry = (extra: Partial<HistoryEntry>): HistoryEntry => ({ id: "h", kind: "edit", actor: "you", at: "", lines: [], extra: {}, undone: false, undoable: true, ...extra } as HistoryEntry);
  assert.equal(historyLine(entry({ kind: "rename", extra: { from: "a/Old", to: "a/New" } })), historyLine(entry({ kind: "rename", extra: { from: "Old", to: "New" } })), "by the names, not the paths");
  assert.equal(historyLine(entry({ actor: "alfred", summary: "Added the week's reading" })), "Added the week's reading", "Zirma says why in its own words");
  assert.notEqual(historyLine(entry({ actor: "you", summary: "anything" })), "anything", "the user's edit is said by its kind");
  assert.equal(undoWhy("missing"), "notes.undo.gone");
  assert.equal(undoWhy("exists"), "notes.undo.exists");
  assert.equal(putWhy("conflict"), "notes.put.own");
  assert.equal(putWhy("exists"), "notes.put.repeated");
  assert.equal(undoWhy(undefined), "notes.undo.changed");
  assert.equal(undoWhy("something new"), "notes.undo.changed");
});

test("a proposed change to this page is drawn as suggestions, one per place, and stands for its proposal", () => {
  setLocale("en");
  const detail = { id: "Course/Week 1", zirma: false } as PageDetail;
  const proposal = (id: string, inputs: Array<Record<string, unknown>>, extra: Partial<Proposal> = {}) => ({
    id, state: "open", stale: false, revising: false, title: "Fix the dates", summary: "", createdAt: "2026-12-05T10:00:00Z",
    steps: inputs.map((input) => ({ op: "note.edit", input })), ...extra,
  } as unknown as Proposal);
  const edits = proposedEdits([
    proposal("p1", [{ id: detail.id, find: "Mon", replace: "Tue" }, { id: detail.id, find: "9am", replace: "10am" }]),
    proposal("p2", [{ id: "Other", find: "x", replace: "y" }]),
    proposal("p3", [{ id: detail.id, find: "a", replace: "b" }], { state: "accepted" } as Partial<Proposal>),
  ], detail);
  assert.deepEqual(edits.map((one) => [one.id, one.find, one.replace]), [["proposal:p1", "Mon", "Tue"], ["proposal:p1#1", "9am", "10am"]]);
  assert.ok(edits[0].reason.startsWith("Fix the dates "), "said as one change in two places");
  assert.equal(proposalOf(edits[1].id), "p1");
  assert.equal(proposalOf("s-42"), null);
  assert.deepEqual(proposedEdits([proposal("p4", [{ id: "zirma_notes/x", find: "a", replace: "b" }])], { id: "zirma_notes/x", zirma: true } as PageDetail), [], "none on Zirma's pages");
});

test("the tree marks each page a change proposed in a conversation waits on, while it is open and current", () => {
  const proposal = (id: string, inputs: Array<Record<string, unknown>>, extra: Partial<Proposal> = {}) => ({
    id, state: "open", stale: false, title: "t", summary: "", createdAt: "2026-12-05T10:00:00Z", steps: inputs.map((input) => ({ op: "note.edit", input })), ...extra,
  } as unknown as Proposal);
  assert.deepEqual(proposedPages([
    proposal("p1", [{ id: "Week 1", find: "Mon", replace: "Tue" }]),
    proposal("p2", [{ id: "Done", find: "a", replace: "b" }], { state: "executed" } as Partial<Proposal>),
    proposal("p3", [{ id: "Stale", find: "a", replace: "b" }], { stale: true } as Partial<Proposal>),
  ]), ["Week 1"]);
});
