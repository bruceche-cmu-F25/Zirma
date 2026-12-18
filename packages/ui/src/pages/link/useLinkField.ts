/** One field on top: words search what is kept; an address offers to keep it, under no category unless one is chosen
 * for it there (then auto-file, when it is on, files it). Not the category open on the page, nor the one the last link
 * went to: a link pasted on a category's page is often not about it, and a category kept from before is easy to miss
 * (links.md §4.10.7). A bare host ("roadmap.sh") does both. */
import { useMemo, useState } from "react";
import { classify, parseLinkPaste } from "@zirma/module-links/url";
import { searchItems, searchWords, type Item, type Tree } from "./linkTree.ts";
import type { LinkOp } from "@zirma/module-links/types";
import type { Runner } from "../../shell/useRun.ts";

/** The category a new link goes under: one of the user's (or none, ""), or a new one by name. */
export type TopicChoice = { topicId: string } | { topic: string };

export interface LinkField {
  draft: string;
  type(text: string): void;
  clear(): void;
  /** The address in the field, if there is one, and what kind of thing it is. */
  found: ReturnType<typeof parseLinkPaste>;
  kind: ReturnType<typeof classify> | null;
  /** The category chosen for it in the field: none ({ topicId: "" }) until one is. */
  pick: TopicChoice;
  setPick(choice: TopicChoice): void;
  save(): void;
  /** The words searched for, and what they match: a search always looks through every link, whatever node is open. */
  words: string[];
  searching: boolean;
  matches: Item[];
}

/** What link.save is sent for a paste: the address, the title a platform's share carried (the home node keeps it as
 * the clip's title until a better one is given), and the user's own words around it. */
export function linkSaveFields(paste: NonNullable<ReturnType<typeof parseLinkPaste>>) {
  return { url: paste.url, ...(paste.title ? { sharedTitle: paste.title } : {}), ...(paste.note ? { note: paste.note } : {}) };
}

export function useLinkField({ tree, items, pathOf, op, onSaved }: {
  tree: Tree; items: Item[]; pathOf(item: Item): string;
  op: Runner<LinkOp>;
  /** A link was kept, under this choice. */
  onSaved(where: TopicChoice): void;
}): LinkField {
  const [draft, setDraft] = useState("");
  const [pick, setPick] = useState<TopicChoice>({ topicId: "" });

  const found = useMemo(() => parseLinkPaste(draft), [draft]);
  // A category chosen and then removed (merged, or on another device) is none again.
  const chosen: TopicChoice = "topicId" in pick && pick.topicId && !tree.byId.has(pick.topicId) ? { topicId: "" } : pick;
  const query = found && /https?:\/\//i.test(draft) ? "" : draft;
  const words = searchWords(query);
  const searching = words.length > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `words` and `pathOf` are worked out from `query` and `tree`, which stand for them
  const matches = useMemo(() => searching ? searchItems(items, words, pathOf) : items, [items, query, tree]);

  return {
    draft, found, words, searching, matches,
    type: setDraft,
    clear() { setDraft(""); },
    kind: found ? classify(found.url) : null,
    pick: chosen,
    setPick,
    save() {
      if (!found || op.busy) return;
      const where = "topic" in chosen ? { topic: chosen.topic } : chosen.topicId ? { topicId: chosen.topicId } : {};
      void op.run("link.save", { ...linkSaveFields(found), ...where }, () => { setDraft(""); setPick({ topicId: "" }); onSaved(chosen); });
    },
  };
}
