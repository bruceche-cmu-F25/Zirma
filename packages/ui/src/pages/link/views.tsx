/** What the Links page shows under its head: everything at a glance, one node of the tree, or what a search found. */
import type { AutoFileState } from "@zirma/module-links/types";
import { clipSections } from "./clipSections.ts";
import { t } from "../../i18n/index.ts";
import { SweepOffer } from "./LinkAutoFile.tsx";
import { byNewest, inNode, isRecent, nodeTopics, searchTopics, type Item } from "./linkTree.ts";
import { AreaCards, CategoryCard, Filters, ItemRun, areaTops, type Board } from "./board.tsx";
import { linkItems } from "./model.tsx";

/** Everything at a glance: the newest, then every category as a card, area by area. */
export function Overview({ board, shelf: shelfOpen }: { board: Board; shelf: { expanded: boolean; toggle(): void } }) {
  const { tree, clips } = board;
  if (!board.items.length) return <p className="quiet empty-list">{t("links.empty")}</p>;
  const newest = linkItems([], clips.filter((clip) => isRecent(clip)).slice(0, 5));
  const { shelf } = clipSections(clips, "all", "all", Date.now());
  const loose = board.countsAll.get("none") ?? 0;
  return <>
    {newest.length > 0 && <section className="lk-group"><h3 className="lk-label">{t("links.recent")}<span className="count">{newest.length}</span></h3><ItemRun board={board} list={newest} path /></section>}
    {board.view === "grid" && shelf.length > 1 && (
      <section className="lk-group">
        <h3 className="lk-label">{t("links.watchLater")}<span className="count">{shelf.length}</span>
          {shelf.length > 4 && <button type="button" className="lk-see" aria-expanded={shelfOpen.expanded} onClick={shelfOpen.toggle}>{t(shelfOpen.expanded ? "links.shelf.less" : "links.shelf.all")}</button>}
        </h3>
        <ItemRun board={board} list={linkItems([], shelfOpen.expanded ? shelf : shelf.slice(0, 4))} as="grid" />
      </section>
    )}
    {tree.roots.map((root) => <AreaCards key={root} board={board} root={root} />)}
    {loose > 0 && <section className="lk-group" data-k="gray"><ul className="lc-grid"><CategoryCard board={board} node="none" name={t("links.tree.none")} k="gray" /></ul></section>}
  </>;
}

/** One node: an area shows its categories as cards; a category shows what is in it, then each category under it. */
export function NodeView({ board, node, drill, autoFile, onError, onSaid }: {
  board: Board; node: string;
  /** A narrow page with the tree folded into it: the categories under this one are cards to tap into. */
  drill: boolean;
  autoFile: AutoFileState | undefined;
  onError(message: string | null): void; onSaid(text: string): void;
}) {
  const { tree, items, filter, names } = board;
  if (node === "recent" || node === "none") {
    const list = filter.apply(inNode(tree, node, items).sort(byNewest));
    return <>
      {node === "none" && <SweepOffer state={autoFile} onError={onError} onSaid={onSaid} />}
      <Filters filter={filter} list={inNode(tree, node, items)} />
      {list.length ? <ItemRun board={board} list={list} path={node === "recent"} /> : <p className="quiet empty-list">{t("links.emptyFilter")}</p>}
    </>;
  }
  if (node.startsWith("area:")) return areaTops(board, node).length ? <AreaCards board={board} root={node} /> : <p className="quiet empty-list">{t("links.tree.emptyHint")}</p>;
  const all = inNode(tree, node, items);
  const direct = filter.apply(all.filter((item) => item.topicId === node).sort(byNewest));
  const kids = tree.children.get(node) ?? [];
  return <>
    <Filters filter={filter} list={all} />
    {drill && kids.length > 0 && <ul className="lc-grid">{kids.map((kid) => <CategoryCard key={kid.id} board={board} node={kid.id} name={kid.name} k={names.kOf(kid.id)} />)}</ul>}
    {direct.length > 0 && <section className="lk-group"><ItemRun board={board} list={direct} /></section>}
    {!drill && kids.map((kid) => {
      const inside = filter.apply(inNode(tree, kid.id, items).sort(byNewest));
      if (!inside.length && filter.active) return null;
      return (
        <section key={kid.id} className="lk-group lk-sub" data-k={names.kOf(kid.id)}>
          <h3 className="lk-subhead"><button type="button" onClick={() => board.go(kid.id)}>{kid.name}</button><span className="count">{inside.length}</span></h3>
          {inside.length ? <ItemRun board={board} list={inside} /> : <p className="quiet lk-hollow">{t("links.tree.emptyHint")}</p>}
        </section>
      );
    })}
    {!all.length && !kids.length && <p className="quiet empty-list">{t("links.tree.emptyHint")}</p>}
  </>;
}

/** What a search found: categories by name, then links (in the node on screen, or everywhere). */
export function Results({ board, node, words, matches, scoped, onEverywhere }: {
  board: Board; node: string; words: readonly string[]; matches: Item[]; scoped: boolean; onEverywhere(): void;
}) {
  const { tree, names, filter } = board;
  const within = scoped ? (node === "none" ? undefined : nodeTopics(tree, node)) : undefined;
  const pool = scoped ? (node === "none" ? inNode(tree, "none", matches) : matches.filter((item) => !!item.topicId && within!.has(item.topicId))) : matches;
  const cats = searchTopics(tree, words, (id) => names.pathText(id), scoped ? within : undefined).slice(0, 6);
  const list = filter.apply(pool).slice(0, 200);
  return <>
    {cats.length > 0 && <section className="lk-group"><h3 className="lk-label">{t("links.search.categories")}</h3>
      <ul className="lc-grid">{cats.map((topic) => <CategoryCard key={topic.id} board={board} node={topic.id} name={names.pathText(topic.id)} k={names.kOf(topic.id)} />)}</ul></section>}
    <section className="lk-group"><h3 className="lk-label">{t("links.search.links")}<span className="count">{pool.length}</span></h3>
      {list.length ? <ItemRun board={board} list={list} path /> : <p className="quiet empty-list">{scoped
        ? <>{t("links.search.noneHere")} <button type="button" className="lk-see" onClick={onEverywhere}>{t("links.search.everywhere")}</button></>
        : t("links.search.none")}</p>}
    </section>
  </>;
}
