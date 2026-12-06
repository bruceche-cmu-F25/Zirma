/** Where in the tree the page is: the node shown, which branches are open, and how each node lists its links. */
import { useState } from "react";
import { topicChain } from "@zirma/module-links/tree";
import { t } from "../../i18n/index.ts";
import { nodePath, readViews, writeViews, type Tree, type View } from "./linkTree.ts";
import type { LinkNames } from "./names.ts";
import { storedJson, storedNames, storeJson } from "../../stored.ts";

const NODE_KEY = "zirma.links.node";
const OPEN_KEY = "zirma.links.open";

export interface LinkPlace {
  /** "all", "recent", "none", an area's root (`area:<id>`) or a category's id. */
  node: string;
  open: Set<string>;
  /** Goes to a node, and opens the branches above it: opening a node shows where it is in the tree. */
  go(node: string): void;
  toggle(key: string): void;
  view: View;
  setView(view: View): void;
  /** The way down to the node, as names and as the nodes they lead to; and the node one step up (none above "all"). */
  crumbs: string[];
  crumbNodes: string[];
  back: string | null;
}

export function useLinkPlace(tree: Tree, names: Pick<LinkNames, "areaName">): LinkPlace {
  const [nodeRaw, setNodeRaw] = useState<string>(() => { const kept = storedJson(NODE_KEY); return typeof kept === "string" ? kept : "all"; });
  // A category that is gone (removed, merged, or on another device) falls back to everything.
  const node = nodeRaw === "all" || nodeRaw === "recent" || nodeRaw === "none" || (nodeRaw.startsWith("area:") ? tree.roots.includes(nodeRaw) : tree.byId.has(nodeRaw)) ? nodeRaw : "all";
  const [open, setOpen] = useState<Set<string>>(() => new Set(storedNames(OPEN_KEY)));
  const [views, setViews] = useState(readViews);

  const crumbNodes = node.startsWith("area:") || !tree.byId.has(node) ? [node] : [`area:${topicChain(tree, node)[0]?.area ?? ""}`, ...topicChain(tree, node).map((topic) => topic.id)];
  return {
    node, open,
    go(next) {
      setNodeRaw(next); storeJson(NODE_KEY, next);
      const chain = next.startsWith("area:") || !tree.byId.has(next) ? [] : topicChain(tree, next);
      const nextOpen = new Set(open);
      if (chain.length) nextOpen.add(tree.roots.includes(`area:${chain[0].area ?? ""}`) ? `area:${chain[0].area ?? ""}` : "area:");
      for (const topic of chain) nextOpen.add(topic.id);
      if (next.startsWith("area:")) nextOpen.add(next);
      if (nextOpen.size !== open.size) { setOpen(nextOpen); storeJson(OPEN_KEY, [...nextOpen]); }
    },
    toggle(key) { const next = new Set(open); if (next.has(key)) next.delete(key); else next.add(key); setOpen(next); storeJson(OPEN_KEY, [...next]); },
    view: views[node] ?? "list",
    setView(next) { const all = { ...views, [node]: next }; setViews(all); writeViews(all); },
    crumbs: node === "all" ? [t("links.tree.all")] : node === "recent" ? [t("links.recent")] : node === "none" ? [t("links.tree.none")] : nodePath(tree, node, (id) => names.areaName(id)),
    crumbNodes,
    back: node === "all" ? null : crumbNodes.length > 1 ? crumbNodes[crumbNodes.length - 2] : "all",
  };
}
