import assert from "node:assert/strict";
import { test } from "node:test";
import type { Clip, Place, Topic } from "@zirma/module-links/types";
import { findLinks } from "../src/pages/link/find.ts";
import { itemsOf } from "../src/pages/link/linkTree.ts";
import { findItems } from "../src/shell/find.ts";

const areas = [{ id: "learn", name: "Learning", k: "blue" }] as Parameters<typeof findLinks>[2];
const topics: Topic[] = [
  { id: "ml", name: "Machine learning", area: "learn" },
  { id: "papers", name: "Papers", area: "learn", parentId: "ml" },
  { id: "projects", name: "Projects" },
];
const clip = (id: string, title: string, extra: Partial<Clip> = {}): Clip => ({
  id, url: `https://www.example.com/${id}`, title, titleSource: "page", platform: "web", type: "article", site: "example.com", state: "seen",
  savedAt: "2026-12-01T00:00:00Z", fetch: "done", ...extra,
});
const places: Place[] = [{ id: "store", title: "Cloud storage", url: "https://storage.example", topicId: "projects", unpinned: true }];
const clips = [
  clip("note", "Where to host", { note: "the cloud, or at home" }),
  clip("clouds", "How clouds form", { topicId: "papers" }),
  clip("rain", "Rain this week", { url: "https://cloud.example/rain", topicId: "projects" }),
];
const opened: string[] = [];
const find = (query: string, saved = clips) => findLinks(query, { items: itemsOf(places, saved), topics }, areas,
  findItems(query, { pages: [], commands: [], conversations: [], links: { places }, onFolder() {}, onPlace() {}, onPage() {}, onSelect() {} }),
  { onLink: (url) => opened.push(url), onCategory: (id) => opened.push(id) });

test("⌘K finds saved links as the Links page does: title, address or note, the title first, each with its category or its site", () => {
  const found = find("CLOUD");
  assert.deepEqual(found.map((row) => [row.id, row.detail]), [
    ["clip:clouds", "Learning › Machine learning › Papers"], ["clip:note", "example.com"], ["clip:rain", "Projects"],
  ], "the site found by its name is listed with the places, not here again");
  assert.deepEqual(found.map((row) => row.loose), [false, true, true], "only one named so may be the best match before a note named so");
  found[0].run();
  assert.deepEqual(opened.splice(0), ["https://www.example.com/clouds"]);
  assert.deepEqual(find("  "), [], "nothing without words");
  assert.deepEqual(find("nothing like it"), []);
});

test("⌘K finds a category, the one named so before those under it, and what is in it, a site too", () => {
  const found = find("learning");
  assert.deepEqual(found.map((row) => [row.id, row.label, row.detail]), [
    ["category:ml", "Machine learning", "Learning"], ["category:papers", "Papers", "Learning › Machine learning"],
    ["clip:clouds", "How clouds form", "Learning › Machine learning › Papers"],
  ]);
  found[1].run();
  assert.deepEqual(opened.splice(0), ["papers"]);
  assert.deepEqual(find("projects").map((row) => row.id), ["category:projects", "clip:rain", "place:store"]);
});

test("⌘K lists five links at most", () => {
  assert.equal(find("post", Array.from({ length: 9 }, (_, n) => clip(`p${n}`, `Post ${n}`))).length, 5);
});
