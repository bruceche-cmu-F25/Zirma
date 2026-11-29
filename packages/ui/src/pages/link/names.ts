/** What the areas and categories of the tree are called and coloured, for the page's labels and cards. */
import type { Area } from "@zirma/protocol";
import { topicChain } from "@zirma/module-links/tree";
import { t } from "../../i18n/index.ts";
import { nodePath, type Tree } from "./linkTree.ts";

export interface LinkNames {
  /** An area's name, by its root key (`area:<id>`) or its id; the links of no area have a name too. */
  areaName(key: string): string;
  /** The colour of an area's root, and of the area a category is in. */
  kOfRoot(root: string): string;
  kOf(topicId: string | undefined): string;
  /** Where a category is, from its area down ("Work › Tools"); empty for none. */
  pathText(topicId: string | undefined): string;
}

export function linkNames(tree: Tree, areas: readonly Area[]): LinkNames {
  const areaById = (id: string | undefined) => areas.find((area) => area.id === id);
  const areaName = (key: string) => key === "area:" || key === "" ? t("links.tree.noArea") : areaById(key.replace(/^area:/, ""))?.name ?? "";
  return {
    areaName,
    kOfRoot: (root) => root === "area:" ? "gray" : areaById(root.slice(5))?.k ?? "gray",
    kOf: (topicId) => { const chain = topicChain(tree, topicId); return chain.length ? areaById(chain[0].area)?.k ?? "gray" : "gray"; },
    pathText: (topicId) => topicId && tree.byId.has(topicId) ? nodePath(tree, topicId, (id) => areaName(id)).join(" › ") : "",
  };
}
