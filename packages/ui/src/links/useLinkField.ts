/** One field on top: words search what is kept; an address offers to keep it (in the open category unless another is
 * chosen). A bare host ("roadmap.sh") does both. */
import { useMemo, useState } from "react";
import { classify, parseLinkPaste } from "@zirma/module-links/url";
import { searchItems, searchWords, type Item, type Tree } from "../linkTree.ts";
import { linkSaveFields } from "../linkShareCompat.ts";
import type { useOp } from "../linkControls.tsx";

/** The category a new link goes under: one of the user's (or none, ""), or a new one by name. */
export type TopicChoice = { topicId: string } | { topic: string };

export interface LinkField {
  draft: string;
  type(text: string): void;
  clear(): void;
  /** The address in the field, if there is one, and what kind of thing it is. */
  found: ReturnType<typeof parseLinkPaste>;
  kind: ReturnType<typeof classify> | null;
  /** The category chosen for it: the user's choice, or the open category. */
  pick: TopicChoice;
  setPick(choice: TopicChoice): void;
  save(): void;
  /** The words searched for, and what they match everywhere. */
  words: string[];
  searching: boolean;
  matches: Item[];
  /** The search is kept to the node on screen (until the user asks for everywhere). */
  scoped: boolean;
  everywhere(): void;
  /** Back to searching the node on screen: after going to another. */
  here(): void;
}

export function useLinkField({ tree, node, items, pathOf, sharedTitles, op }: {
  tree: Tree; node: string; items: Item[]; pathOf(item: Item): string;
  /** The home node keeps a shared page's own title (linkShareCompat.ts). */
  sharedTitles: true | undefined;
  op: ReturnType<typeof useOp>;
}): LinkField {
  const [draft, setDraft] = useState("");
  const [pick, setPick] = useState<TopicChoice>({ topicId: "" });
  const [scopeAll, setScopeAll] = useState(false);

  const found = useMemo(() => parseLinkPaste(draft), [draft]);
  const query = found && /https?:\/\//i.test(draft) ? "" : draft;
  const words = searchWords(query);
  const searching = words.length > 0;
  const matches = useMemo(() => searching ? searchItems(items, words, pathOf) : items, [items, query, tree]);

  return {
    draft, found, words, searching, matches,
    type(text) { setDraft(text); if (!text) setScopeAll(false); },
    clear() { setDraft(""); setScopeAll(false); },
    kind: found ? classify(found.url) : null,
    pick: "topic" in pick || pick.topicId || !tree.byId.has(node) ? pick : { topicId: node },
    setPick,
    save() {
      if (!found || op.busy) return;
      const where = "topic" in pick ? { topic: pick.topic } : pick.topicId ? { topicId: pick.topicId } : tree.byId.has(node) ? { topicId: node } : {};
      void op.run("link.save", { ...linkSaveFields(draft, found, sharedTitles), ...where }, () => { setDraft(""); setPick({ topicId: "" }); });
    },
    scoped: searching && !scopeAll && node !== "all" && node !== "recent",
    everywhere: () => setScopeAll(true),
    here: () => setScopeAll(false),
  };
}
