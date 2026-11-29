/** What every part of the Links page draws from (`Board`), and the pieces they share: a run of links, a category as
 * a card, an area's categories, and the filter chips. */
import type { Clip } from "@zirma/module-links/types";
import { t, type Key } from "../../i18n/index.ts";
import { SiteIcon } from "./linkControls.tsx";
import { Mark, Row, Tile, sourceOf } from "./LinkRows.tsx";
import { byNewest, inNode, type Item, type ItemType, type Tree, type View } from "./linkTree.ts";
import { TYPES, platformName, sourceHost } from "./model.tsx";
import type { LinkNames } from "./names.ts";
import type { LinkFilter } from "./useLinkFilter.ts";

export interface Board {
  tree: Tree;
  items: Item[];
  clips: Clip[];
  names: LinkNames;
  /** How the node on screen lists its links. */
  view: View;
  /** What has just come in (`link:<id>`), marked until it is seen. */
  fresh: ReadonlySet<string>;
  /** How many links each node holds: of what the search matches, and of everything. */
  counts: Map<string, number>;
  countsAll: Map<string, number>;
  searching: boolean;
  filter: LinkFilter;
  go(node: string): void;
  openItem(id: string): void;
}

/** A run of items, as rows or as cards. `path`: each says where it is filed (search, and the newest). */
export function ItemRun({ board, list, path, as }: { board: Board; list: Item[]; path?: boolean; as?: View }) {
  const { names } = board;
  if (!list.length) return null;
  const sub = (item: Item) => path ? [names.pathText(item.topicId) || t("links.tree.none"), sourceOf(item, platformName)].filter(Boolean).join(" · ") : undefined;
  const common = (item: Item) => ({ item, k: names.kOf(item.topicId), fresh: board.fresh.has(`link:${item.id}`), platformName, onOpen: () => board.openItem(item.id), sub: sub(item) });
  if ((as ?? board.view) === "list") return <ul className="lr-rows">{list.map((item) => <Row key={item.id} {...common(item)} />)}</ul>;
  // Cards with a cover go together first: next to them a card without one would stretch to their height.
  const covered = list.filter((item) => item.kind === "clip" && !!item.clip.cover);
  const plain = list.filter((item) => !(item.kind === "clip" && item.clip.cover));
  return <>
    {covered.length > 0 && <ul className="lg-tiles lg-covered">{covered.map((item) => <Tile key={item.id} {...common(item)} />)}</ul>}
    {plain.length > 0 && <ul className="lg-tiles">{plain.map((item) => <Tile key={item.id} {...common(item)} />)}</ul>}
  </>;
}

/** A category as a card: its name and count, what is under it, and a few of its sites' icons. */
export function CategoryCard({ board, node, name, k }: { board: Board; node: string; name: string; k: string }) {
  const { tree } = board;
  const inside = inNode(tree, node, board.items).sort(byNewest);
  const icons: Item[] = [];
  for (const item of inside) {
    if (icons.length >= 5) break;
    if (!icons.some((other) => sourceHost(other.url) === sourceHost(item.url))) icons.push(item);
  }
  const kids = node === "none" ? [] : (tree.children.get(node) ?? []).map((kid) => kid.name);
  return (
    <li className="lc-card" data-k={k}>
      <button type="button" onClick={() => board.go(node)}>
        <span className="lc-head"><span className="lc-name">{name}</span><span className="lc-n">{board.searching ? board.counts.get(node) ?? 0 : inside.length}</span></span>
        {kids.length > 0 && <span className="lc-sub">{kids.join(" · ")}</span>}
        <span className="lc-icons">{icons.map((item) => <SiteIcon key={item.id} icon={item.kind === "place" ? item.place.icon : item.clip.icon} fallback={<Mark url={item.url} title={item.title} />} />)}</span>
      </button>
    </li>
  );
}

/** An area's categories that hold something. */
export const areaTops = (board: Board, root: string) => (board.tree.children.get(root) ?? []).filter((topic) => board.countsAll.get(topic.id));

/** An area's categories as cards, under a quiet label. Nothing when it has none to show. */
export function AreaCards({ board, root }: { board: Board; root: string }) {
  const { names } = board;
  const tops = areaTops(board, root);
  if (!tops.length) return null;
  return (
    <section className="lk-group" data-k={names.kOfRoot(root)}>
      <h3 className="lk-label"><span className="mark" /><button type="button" onClick={() => board.go(root)}>{names.areaName(root)}</button><span className="count">{board.countsAll.get(root)}</span></h3>
      <ul className="lc-grid">{tops.map((topic) => <CategoryCard key={topic.id} board={board} node={topic.id} name={topic.name} k={names.kOfRoot(root)} />)}</ul>
    </section>
  );
}

/** The chips over a list: the kinds and states it holds. Not shown over a short list nothing is narrowing. */
export function Filters({ filter, list }: { filter: LinkFilter; list: Item[] }) {
  const { type, only } = filter;
  const kinds = (["site", ...TYPES] as ItemType[]).filter((candidate) => candidate === type || list.some((item) => item.type === candidate));
  const states = (["unread", "todo"] as const).filter((state) => state === only || list.some((item) => item.kind === "clip" && item.clip.state === state));
  if (list.length < 6 && !filter.active) return null;
  return (
    <div className="lk-filters" role="group" aria-label={t("links.filter")}>
      {kinds.length > 1 && kinds.map((candidate) => (
        <button type="button" key={candidate} className="chip" aria-pressed={type === candidate} onClick={() => filter.toggleType(candidate)}>
          {t(candidate === "site" ? "links.type.site" : `links.type.${candidate}` as Key)}<span className="count">{list.filter((item) => item.type === candidate).length}</span>
        </button>
      ))}
      {kinds.length > 1 && states.length > 0 && <span className="lk-sep" />}
      {states.map((state) => (
        <button type="button" key={state} className="chip" aria-pressed={only === state} onClick={() => filter.toggleOnly(state)}>{t(`links.state.${state}` as Key)}</button>
      ))}
    </div>
  );
}
