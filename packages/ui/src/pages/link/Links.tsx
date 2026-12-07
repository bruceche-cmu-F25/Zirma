/** The Links page (docs/design/links.md): the places you keep going to, as a row of tiles, and everything kept in a
 * tree of categories beside it (§4.10): a list or cards per category, one search for categories and links, and
 * bookmarks brought in from a browser. A card says what the thing is called, where it is, why you saved
 * it and what it is filed under; opened, it shows what the page says of itself and what you can do with it.
 * L1: a saved page is looked up for its title; it is not read or summarised yet, and the card does not pretend so.
 *
 * The page puts its pieces together; each is beside it: where in the tree it is (`useLinkPlace`), the one field
 * that searches and saves (`useLinkField`), narrowing a list (`useLinkFilter`), and what is drawn under the head
 * (`views.tsx`, from the `Board` they all read).
 */
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Area } from "@zirma/protocol";
import type { Clip, LinkOp, LinksSnapshot } from "@zirma/module-links/types";
import { useClient } from "../../client.tsx";
import { askToKeep } from "../../shell/keepAsk.ts";
import { refusal } from "../../failure.ts";
import { counts, inNode, isRecent, linkTree, type Item } from "./linkTree.ts";
import { TreeNav } from "./LinksTree.tsx";
import { PlaceCard } from "./LinkRows.tsx";
import { ImportBookmarks } from "./LinkImport.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { Places } from "./Places.tsx";
import { AutoFileLine, useAutoFile } from "./LinkAutoFile.tsx";
import { t } from "../../i18n/index.ts";
import type { Board } from "./board.tsx";
import { Card } from "./Card.tsx";
import { LinksHead } from "./LinksHead.tsx";
import { linkItems } from "./model.tsx";
import { linkNames } from "./names.ts";
import { useFindKey, useNarrowPage } from "./pageHooks.ts";
import { SaveField } from "./SaveField.tsx";
import { useLinkField } from "./useLinkField.ts";
import { useLinkFilter } from "./useLinkFilter.ts";
import { useLinkPlace } from "./useLinkPlace.ts";
import { useTell } from "../../shell/Tell.tsx";
import { NodeView, Overview, Results } from "./views.tsx";
import "./links-page.css";
import "./links-tree.css";
import { useProblem } from "../../shell/Problem.tsx";
import { storedJson, storeJson } from "../../stored.ts";
import { useRun } from "../../shell/useRun.ts";

const TREE_HIDDEN_KEY = "zirma.links.treeHidden";

/** `side`: the app sidebar's slot while it has room (PageDef.side). The category tree goes there, as Notes' page tree
 * does (links.md §4.10.8); without it the tree stays inside the page. */
export function Links({ snapshot, fresh, areas, focus, onFocused, side, toNotes }: {
  snapshot: LinksSnapshot | undefined; fresh: ReadonlySet<string>; areas: Area[]; focus?: string | null; onFocused?(): void; side?: HTMLElement | null;
  /** Opens a page of the notes; absent when the notes are not there (then nothing is kept as a note). */
  toNotes?(page: string): void;
}) {
  const { places = [], folders = [], clips = [], topics = [] } = snapshot ?? {};
  const [error, setError] = useProblem();
  const api = useClient();
  /** 「记成笔记」 (links-notes.md §3): a new page of the notes holding this link (a video as its cover), opened, and the
   * notes page asks once at its top whether Zirma should write it up. The page is the user's, like any other. */
  const keepAsNote = async (clip: Clip) => {
    if (!toNotes) return;
    try {
      const made = ((await api.op("note.create", { title: clip.title, body: `${clip.type === "video" ? `![](${clip.url})` : clip.url}\n` })).result ?? {}) as { id?: string; error?: string; code?: string };
      if (!made.id) { setError(refusal(made)); return; }
      askToKeep(made.id, { ref: clip.url, name: clip.site || clip.title });
      setOpened(null);
      toNotes(made.id);
    } catch (problem) {
      setError(problem);
    }
  };
  const op = useRun<LinkOp>(setError);
  const { say } = useTell();
  const sayText = (text: string) => say({ text });

  const tree = useMemo(() => linkTree(topics, areas.map((area) => area.id)), [topics, areas]);
  const items = useMemo(() => linkItems(places, clips), [places, clips]);
  const names = linkNames(tree, areas);
  const place = useLinkPlace(tree, names);
  const { node, view } = place;
  const filter = useLinkFilter();
  const field = useLinkField({ tree, node, items, pathOf: (item: Item) => names.pathText(item.topicId), op });
  const { searching, matches } = field;
  const autoFile = useAutoFile(snapshot?.autoFile, setError, sayText);

  const [opened, setOpened] = useState<string | null>(null);
  const [expandedShelf, setExpandedShelf] = useState(false);
  const [importing, setImporting] = useState(false);
  const [treeHidden, setTreeHidden] = useState(() => storedJson(TREE_HIDDEN_KEY) === true);
  const page = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const narrow = useNarrowPage(page);
  useFindKey(page, input);

  /** Going to a node starts it afresh: nothing narrowed, the search (if any) kept to it, from the top. */
  const go = (next: string) => {
    place.go(next);
    filter.reset();
    field.here();
    page.current?.querySelector(".lk-col")?.scrollTo({ top: 0 });
  };

  const treeCounts = useMemo(() => counts(tree, matches), [tree, matches]);
  treeCounts.set("all", matches.length);
  treeCounts.set("recent", clips.filter((clip) => isRecent(clip)).length);
  const countsAll = useMemo(() => counts(tree, items), [tree, items]);

  const fileTo = (id: string, topicId: string) => {
    const item = items.find((candidate) => candidate.id === id);
    if (!item || (item.topicId ?? "") === topicId) return;
    const before = item.topicId ?? "";
    const send = (to: string) => item.kind === "clip" ? op.run("link.update", { id, patch: { topicId: to } }) : op.run("link.place", { id, topicId: to });
    void send(topicId).then(() => say({ text: t("links.tree.moved", { title: item.title, to: names.pathText(topicId) || t("links.tree.none") }), undo: () => void send(before) }));
  };

  const board: Board = { tree, items, clips, names, view, fresh, counts: treeCounts, countsAll, searching, filter, go, openItem: setOpened };
  const openedItem = items.find((item) => item.id === opened);
  const showTree = !side && !narrow && !treeHidden;
  // With the tree in the sidebar a narrow page needs no tapping in: it lays out as a wide one does.
  const drill = narrow && !side;
  const treeNav = (inApp: boolean) => <TreeNav tree={tree} areas={areas} counts={treeCounts} node={node} open={place.open} searching={searching} inApp={inApp}
    onPick={go} onToggle={place.toggle} onDropLink={fileTo} onError={setError} onSaid={sayText} />;

  return (
    <section className="links" ref={page} aria-label={t("page.links")} data-narrow={narrow || undefined} data-tree={showTree || undefined}>
      <div className="lk-scroll">
        <SaveField field={field} input={input} topics={topics} areas={areas} busy={op.busy}
          scope={field.scoped ? (node === "none" ? t("links.tree.none") : place.crumbs[place.crumbs.length - 1]) : null} />
        {error && <p className="problem small" role="alert">{error}</p>}
        {!searching && <Places places={places.filter((one) => !one.unpinned)} folders={folders} focus={focus} onFocused={onFocused} onError={setError} />}

        <div className="lk-body">
          {showTree && treeNav(false)}
          <div className="lk-col">
            <LinksHead place={place} go={go} drill={drill} searching={searching}
              count={node === "all" ? items.length : node === "recent" ? treeCounts.get("recent") : inNode(tree, node, items).length}
              autoFile={{ state: snapshot?.autoFile, busy: autoFile.busy, press: autoFile.press }} onImport={() => setImporting(true)}
              treeToggle={!narrow && !side ? { shown: showTree, toggle: () => { setTreeHidden(showTree); storeJson(TREE_HIDDEN_KEY, showTree); } } : undefined} />
            {!searching && <AutoFileLine state={snapshot?.autoFile} onError={setError} onSaid={sayText} />}
            {searching ? <Results board={board} node={node} words={field.words} matches={matches} scoped={field.scoped} onEverywhere={field.everywhere} />
              : node === "all" ? <Overview board={board} shelf={{ expanded: expandedShelf, toggle: () => setExpandedShelf(!expandedShelf) }} />
              : <NodeView board={board} node={node} drill={drill} autoFile={snapshot?.autoFile} onError={setError} onSaid={sayText} />}
          </div>
        </div>
      </div>

      {side && createPortal(treeNav(true), side)}
      {autoFile.view}
      {openedItem?.kind === "place" && <PlaceCard place={openedItem.place} tree={tree} areas={areas} pathText={names.pathText} onClose={() => setOpened(null)} onError={setError} />}
      {openedItem?.kind === "clip" && (
        <Pop onClose={() => setOpened(null)}>
          <ul className="lk-cards lk-popcard" role="dialog" aria-label={openedItem.title}>
            <Card clip={openedItem.clip} topics={topics} areas={areas} open fresh={false} onOpen={() => setOpened(null)} onError={setError}
              onKeep={toNotes && (() => void keepAsNote(openedItem.clip))} />
          </ul>
        </Pop>
      )}
      {importing && <ImportBookmarks topics={topics} areas={areas} onClose={() => setImporting(false)}
        onDone={({ importId, added, filed }) => {
          setImporting(false);
          go("all");
          say({ text: t("links.import.done", { n: added, filed }), undo: () => void op.run("link.import_undo", { importId }, () => say({ text: t("links.import.undone") })) });
        }} />}
    </section>
  );
}
