/** What ⌘K finds in Links (docs/design/links.md §4.10.3): the categories and the links the page's own search would find
 * for the same words, a few of each. */
import type { Area } from "@zirma/protocol";
import type { Topic } from "@zirma/module-links/types";
import type { FindItem } from "../../shell/find.ts";
import { siteOf } from "../../site.ts";
import { linkTree, nodePath, searchItems, searchTopics, searchWords, type Item } from "./linkTree.ts";

/** How many of each ⌘K lists; typing more narrows them. */
const CATEGORIES = 3, LINKS = 5;

/** The categories first, those named so before those only under one that is; then the links, the words in the title
 * first. A site already found by its name (`listed`: the places) is not said twice. */
export function findLinks(query: string, { items, topics }: { items: readonly Item[]; topics: readonly Topic[] }, areas: readonly Area[], listed: readonly FindItem[],
  { onLink, onCategory }: { onLink(url: string): void; onCategory(id: string): void }): FindItem[] {
  const words = searchWords(query);
  if (!words.length) return [];
  const tree = linkTree(topics, areas.map((area) => area.id));
  const path = (topicId: string | undefined) => nodePath(tree, topicId ?? "", (id) => areas.find((area) => area.id === id)?.name);
  const pathText = (topicId: string | undefined) => path(topicId).join(" › ");
  const named = (name: string) => words.every((word) => name.toLowerCase().includes(word));
  const there = new Set(listed.map((item) => item.id));
  return [
    ...searchTopics(tree, words, pathText).sort((a, b) => Number(named(b.name)) - Number(named(a.name))).slice(0, CATEGORIES).map((topic): FindItem => ({
      kind: "category", id: `category:${topic.id}`, label: topic.name, icon: "folder",
      detail: path(topic.id).slice(0, -1).join(" › ") || undefined, loose: !named(topic.name), run: () => onCategory(topic.id),
    })),
    ...searchItems(items, words, (item) => pathText(item.topicId))
      .map((item) => ({ item, id: `${item.kind}:${item.id}` })).filter(({ id }) => !there.has(id)).slice(0, LINKS).map(({ item, id }): FindItem => ({
        kind: "link", id, label: item.title, icon: "link", detail: pathText(item.topicId) || (siteOf(item.url) ?? item.url), loose: !named(item.title), run: () => onLink(item.url),
      })),
  ];
}
