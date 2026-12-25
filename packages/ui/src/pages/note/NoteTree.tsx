/** The notes page's side: 「搜索或新建」, Recent, the user's pages as a tree, the pages Zirma keeps, and 「最近删除」
 * while the trash has something to put back. The user's pages can be dragged into place (notes.md 4.5). Inside a
 * long-term thing's folder on a phone (Notes' `scope`) it is that folder's side: the way out above, the folder's cover
 * where Recent is, and the folder's pages as the tree. A goal's own side (Notes' `scope.side`) has the same tree in it,
 * with what else can be done with a page there (`FolderTree`). */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon, type IconName } from "../../shell/icons.tsx";
import { focusNear, useInPlace } from "../../shell/inPlace.ts";
import { Select } from "../../shell/Select.tsx";
import { DRAG_PAGE } from "../../shell/pagePick.ts";
import { pagesNamed, pathOf, type Where } from "./notesModel.ts";
import { orderChoices, orderOf, pagesUnder, usePageOrders, useSetPageOrder, ZIRMA_TOP, type PageOrder } from "./order.ts";
import { PageGlyph } from "./pageIcons.tsx";
import { usePressAway } from "../../shell/useMenu.ts";

/** The tree's drag: which page is held and where it would land. Only the user's pages can be dragged. */
export interface TreeDrag {
  held: string | null;
  over: { id: string; where: Where } | null;
  start(id: string): void;
  /** What else the drag carries: on a goal's side a page can be let go on its desk too. */
  carry?(event: React.DragEvent, page: NotePage): void;
  hover(target: { id: string; where: Where } | null): void;
  drop(): void;
  end(): void;
}

/** How long a finger rests on a row before its menu opens, as a right-click does: a phone's browser fires no right-click
 * on a long press (iOS) or not one to rely on, and shows its own menu instead (the row's styles turn that off). */
const HOLD_MS = 500;

interface TreeProps {
  pages: NotePage[]; under: string | null; depth: number; at: string | null; open: ReadonlySet<string>;
  /** On a goal's side: the page out beside the one in use, lit more quietly. */
  lit?: string | null;
  /** A page being renamed in its row; `done` with its new name, or null when it is let be. */
  naming?: { id: string; done(name: string | null): void } | null;
  /** Pages with the assistant's suggestions waiting: a small dot. */
  marked?: ReadonlySet<string>;
  /** A page of Zirma's it changed just now, not yet looked at: the same dot (notes-interaction.md §3.4). */
  fresh?: string | null;
  /** Pages chosen to talk about together (规整, Connect.tsx): ⌘-click (Ctrl elsewhere) chooses one. */
  chosen?: ReadonlySet<string>;
  /** Choosing pages to 规整 (its row on the left): a click on a page picks it, and each page has a box to tick. */
  choosing?: boolean;
  onOpen(id: string): void; onChoose?(id: string): void; onToggle(id: string): void; onAdd?(parent: string): void;
  /** A right-click on a page, or a finger held on it (HOLD_MS): its menu, where the pointer is. */
  onMenu?(id: string, x: number, y: number): void;
  /** Its menu has a button in the row too. */
  more?: boolean;
  drag?: TreeDrag;
}

function Tree(props: TreeProps): ReactNode {
  const { pages, under, depth, at, open, lit, naming, marked, fresh, chosen, choosing, onOpen, onChoose, onToggle, onAdd, onMenu, more, drag } = props;
  // Zirma's pages at the top are a level of their own, apart from the user's (order.ts ZIRMA_TOP).
  const here = pagesUnder(pages, under, orderOf(usePageOrders(), under ?? (pages[0]?.zirma ? ZIRMA_TOP : null)));
  // A finger held on a row: where it went down, the timer, and whether the menu opened (the click that ends it opens nothing).
  const hold = useRef<{ from: { x: number; y: number } | null; timer: number; opened: boolean }>({ from: null, timer: 0, opened: false });
  const letGo = () => { window.clearTimeout(hold.current.timer); hold.current.from = null; };
  return here.map((page) => {
    const kids = pages.some((other) => other.parent === page.id);
    const expanded = open.has(page.id);
    // A page cannot go into itself or a page under it.
    const blocked = !drag?.held || drag.held === page.id || page.id.startsWith(`${drag.held}/`);
    const where = (event: React.DragEvent<HTMLElement>): Where => {
      const box = event.currentTarget.getBoundingClientRect();
      const y = (event.clientY - box.top) / box.height;
      // Below an open page with pages under it is its first place inside, so the bottom edge means inside there.
      return y < 0.28 ? "before" : y > 0.72 && !(kids && expanded) ? "after" : "inside";
    };
    const dropping = drag?.over?.id === page.id ? drag.over.where : undefined;
    const current = at === page.id;
    return (
      <div key={page.id} role="treeitem" aria-expanded={kids ? expanded : undefined} aria-selected={current}>
        <div className="nt-node" style={{ "--d": depth } as React.CSSProperties} data-current={current || undefined} data-lit={lit === page.id || undefined} data-chosen={chosen?.has(page.id) || undefined}
          data-drop={dropping} data-held={drag?.held === page.id || undefined} data-choosing={choosing || undefined} draggable={!!drag && !choosing && naming?.id !== page.id}
          onDragStart={drag && ((event) => {
            event.dataTransfer.setData(DRAG_PAGE, page.id);
            // Moved within the tree, or brought into a question when dropped on an input.
            event.dataTransfer.effectAllowed = "copyMove";
            drag.carry?.(event, page);
            drag.start(page.id);
          })}
          onDragOver={drag && ((event) => {
            if (blocked || !event.dataTransfer.types.includes(DRAG_PAGE)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            const next = where(event);
            if (dropping !== next) drag.hover({ id: page.id, where: next });
          })}
          onDragLeave={drag && ((event) => {
            if (dropping && !event.currentTarget.contains(event.relatedTarget as Node | null)) drag.hover(null);
          })}
          onDrop={drag && ((event) => { if (blocked) return; event.preventDefault(); drag.drop(); })}
          onDragEnd={drag?.end}>
          {kids
            ? <button type="button" className="nt-tw" data-open={expanded || undefined} onClick={() => onToggle(page.id)} aria-label={t("notes.expand")}><Icon name="forward" /></button>
            : <span className="nt-tw-space" />}
          {naming?.id === page.id ? <RowName name={page.title} icon={page.icon} done={naming.done} /> : <button type="button" className="nt-node-main" aria-pressed={choosing ? !!chosen?.has(page.id) : undefined}
            // ⌘ or Ctrl held, a click chooses without opening; held on a row that can be dragged, the press starts no drag.
            onMouseDown={(event) => { if (onChoose && (event.metaKey || event.ctrlKey)) event.preventDefault(); }}
            onClick={(event) => {
              if (hold.current.opened) { hold.current.opened = false; event.preventDefault(); return; }
              if (onChoose && (choosing || event.metaKey || event.ctrlKey)) { event.preventDefault(); onChoose(page.id); } else onOpen(page.id);
            }}
            onContextMenu={onMenu && ((event) => { event.preventDefault(); if (!hold.current.opened) onMenu(page.id, event.clientX, event.clientY); })}
            onPointerDown={onMenu && ((event) => {
              hold.current.opened = false;
              if (event.pointerType !== "touch") return;
              letGo();
              const from = { x: event.clientX, y: event.clientY };
              hold.current.from = from;
              hold.current.timer = window.setTimeout(() => { if (hold.current.from !== from) return; hold.current.opened = true; letGo(); onMenu(page.id, from.x, from.y); }, HOLD_MS);
            })}
            // The finger moving (a scroll) or lifted before then is not a hold.
            onPointerMove={onMenu && ((event) => { const from = hold.current.from; if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > 10) letGo(); })}
            onPointerUp={onMenu && letGo} onPointerCancel={onMenu && letGo}>
            <PageGlyph name={page.icon} />
            <span className="nt-name">{page.title}</span>
            {marked?.has(page.id) ? <span className="nt-dot" aria-label={t("notes.sug.label")} />
              : fresh === page.id && <span className="nt-dot" aria-label={t("notes.kept.changed")} />}
          </button>}
          {more && onMenu && <button type="button" className="nt-add" aria-haspopup="menu" onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); onMenu(page.id, box.left, box.bottom + 4); }} aria-label={t("notes.more")} title={t("notes.more")}><Icon name="more" /></button>}
          {onAdd && <button type="button" className="nt-add" onClick={() => onAdd(page.id)} aria-label={t("notes.newSub")} title={t("notes.newSub")}><Icon name="plus" /></button>}
        </div>
        {kids && expanded && <div role="group"><Tree {...props} under={page.id} depth={depth + 1} /></div>}
      </div>
    );
  });
}

/** A page's name written in its row. */
function RowName({ name, icon, done }: { name: string; icon: NotePage["icon"]; done(name: string | null): void }) {
  const field = useInPlace<HTMLInputElement>(done);
  return <span className="nt-node-main"><PageGlyph name={icon} /><input {...field} className="nt-node-rename" defaultValue={name} aria-label={t("notes.tree.rename")} /></span>;
}

/** 规整's part of the side (Connect.tsx): its bar above the tree, the pages chosen in it, and 「和 Zirma 一起看」 from a
 * page's right-click (notes-interaction.md §4.2): the pages it would bring (the chosen ones with this one, or this one
 * alone), and bringing them into the input. */
export interface SideConnect {
  bar: ReactNode; chosen: ReadonlySet<string>; choosing: boolean; choose?(id: string): void;
  together?: { pages(id: string): readonly string[]; go(ids: readonly string[]): void };
}

/** One row of a page's menu in the tree. */
export interface RowAct { icon: IconName; name: string; bad?: boolean; run(): void }
/** 「和 Zirma 一起看」. */
const togetherAct = (id: string, together: NonNullable<SideConnect["together"]>): RowAct => {
  const pages = together.pages(id);
  return { icon: "zirma", name: pages.length > 1 ? t("notes.tree.togetherN", { n: pages.length }) : t("notes.tree.together"), run: () => together.go(pages) };
};

/** A page's menu in the tree, where it was right-clicked. A press elsewhere, Esc or a scroll closes it, and the cursor is
 * back where it was. */
function TreeMenu({ at, acts, onClose }: { at: { x: number; y: number }; acts: readonly RowAct[]; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState(at);
  useEffect(() => {
    // Inside the window, however near its edge the click was.
    const width = box.current?.offsetWidth ?? 0, height = box.current?.offsetHeight ?? 0;
    setPlace({ x: Math.max(8, Math.min(at.x, window.innerWidth - width - 8)), y: Math.max(8, Math.min(at.y, window.innerHeight - height - 8)) });
    box.current?.querySelector("button")?.focus();
  }, [at]);
  useLayoutEffect(() => {
    const card = box.current!, from = document.activeElement;
    return () => { if (from instanceof HTMLElement && from !== document.body && (card.contains(document.activeElement) || document.activeElement === document.body)) focusNear(from); };
  }, []);
  usePressAway(true, box, onClose, { scroll: true });
  // Over the whole window, not inside the side it was opened from (whose edge has the sidebar's resizer over it).
  return createPortal(
    <div ref={box} className="nt-menu nt-tree-menu" role="menu" style={{ position: "fixed", left: place.x, top: place.y, right: "auto" }}>
      {acts.map((one) => <button type="button" role="menuitem" key={one.name} className={one.bad ? "nt-bad" : undefined} onClick={() => { onClose(); one.run(); }}><Icon name={one.icon} />{one.name}</button>)}
    </div>,
    document.body,
  );
}

/** A folder's pages in a side of the folder's own (a goal's: docs/design/desk.md §17.1): the notes' tree, with its order,
 * its drag and its ＋. A page's menu has the side's own rows first (`acts`), then what the notes do with a page. */
export function FolderTree({ pages, root, used, beside, open, marked, connect, drag, acts, onOpen, onNew, onToggle, onRename, onRemove }: {
  pages: NotePage[]; root: string;
  /** The page in use on the desk, and the one out beside it. */
  used: string | null; beside: string | null;
  open: ReadonlySet<string>; marked: ReadonlySet<string>;
  connect: SideConnect; drag: TreeDrag;
  acts(page: NotePage): readonly RowAct[];
  onOpen(id: string): void; onNew(parent: string): void; onToggle(id: string): void;
  onRename(id: string, name: string): void; onRemove(id: string): void;
}) {
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const page = menu && pages.find((one) => one.id === menu.id);
  const { together } = connect;
  return (
    <div role="tree" aria-label={t("notes.pages")}>
      {connect.bar}
      <Tree pages={pages} under={root} depth={0} at={used} lit={beside} open={open} marked={marked} chosen={connect.chosen} choosing={connect.choosing} drag={drag} more
        naming={naming === null ? null : { id: naming, done: (name) => { setNaming(null); if (name !== null) onRename(naming, name); } }}
        onOpen={onOpen} onChoose={connect.choose} onToggle={onToggle} onAdd={onNew} onMenu={(id, x, y) => setMenu({ id, x, y })} />
      {menu && page && <TreeMenu at={menu} onClose={closeMenu} acts={[
        ...acts(page),
        { icon: "write", name: t("notes.tree.rename"), run: () => setNaming(page.id) },
        ...(together ? [togetherAct(page.id, together)] : []),
        ...(page.file !== false ? [{ icon: "trash" as const, name: t("notes.delete"), bad: true, run: () => onRemove(page.id) }] : []),
      ]} />}
    </div>
  );
}

export function NotesSide({ pages, yours, kept, at, open, marked, fresh, deleted, scope, connect, drag, onOpen, onNew, onToggle, onDeleted, onLinks }: {
  pages: NotePage[]; yours: NotePage[]; kept: NotePage[]; at: string | null; open: ReadonlySet<string>; marked: ReadonlySet<string>;
  /** One folder's side: `head` above the search, then the tree from `root`. */
  scope?: { root: string; head: ReactNode };
  fresh: string | null;
  /** How many pages the trash has to put back. */
  deleted: number;
  connect: SideConnect; drag: TreeDrag;
  onOpen(id: string | null): void; onNew(parent: string | null, name?: string): void; onToggle(id: string): void; onDeleted(): void;
  /** 「从链接导入」 (links-notes.md §2); absent without Links. */
  onLinks?(): void;
}) {
  // 「搜索或新建」 (notes-interaction.md §4.2): typed words list the pages whose names have them; Enter opens the first,
  // or, when none has them, makes a page of that name.
  const [find, setFind] = useState("");
  const found = pagesNamed(pages, find);
  const typed = !!find.trim();
  const make = () => { const name = find.trim(); setFind(""); onNew(null, name); };
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const together = connect.together;
  return <>
    {scope?.head}
    <div className="nt-find">
      <label className="nt-find-field"><Icon name="search" />
        <input value={find} placeholder={t("notes.find")} aria-label={t("notes.find")} onChange={(event) => setFind(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") { setFind(""); return; }
            if (event.key !== "Enter" || event.nativeEvent.isComposing || !typed) return;
            event.preventDefault();
            if (found.length) { setFind(""); onOpen(found[0].id); } else make();
          }} />
      </label>
      <button type="button" className="nt-ib" onClick={() => onNew(null)} aria-label={t("notes.new")} title={t("notes.new")}><Icon name="plus" /></button>
    </div>
    <div className="nt-side-scroll" role="tree">
      {connect.bar}
      {typed ? <div className="nt-found" role="group" aria-label={t("notes.find")}>
        {found.map((one) => {
          const above = pathOf(one.id);
          return <div key={one.id} className="nt-node" data-current={one.id === at || undefined}><span className="nt-tw-space" />
            <button type="button" className="nt-node-main" onClick={() => { setFind(""); onOpen(one.id); }}><PageGlyph name={one.icon} />
              <span className="nt-name">{one.title}</span>{above.length > 0 && <span className="nt-found-path">{above.join(" / ")}</span>}</button></div>;
        })}
        {!found.length && <div className="nt-node"><span className="nt-tw-space" />
          <button type="button" className="nt-node-main" onClick={make}><Icon name="plus" />
            <span className="nt-name">{t("notes.findNew", { title: find.trim() })}</span></button></div>}
      </div> : <>
        <div className="nt-node" data-current={!at || undefined}>
          <span className="nt-tw-space" />
          <button type="button" className="nt-node-main" onClick={() => onOpen(null)}><Icon name={scope ? "home" : "clock"} /><span className="nt-name">{t(scope ? "thing.home" : "notes.recent")}</span></button>
        </div>
        {onLinks && <div className="nt-node">
          <span className="nt-tw-space" />
          <button type="button" className="nt-node-main" onClick={onLinks}><Icon name="link" /><span className="nt-name">{t("notes.links.import")}</span></button>
        </div>}
        <div className="nt-label"><span>{t(scope ? "notes.pages" : "notes.yours")}</span><TopOrder pages={yours} top={scope?.root ?? null} /></div>
        {yours.length ? <Tree pages={yours} under={scope?.root ?? null} depth={0} at={at} open={open} marked={marked} chosen={connect.chosen} choosing={connect.choosing} onOpen={onOpen} onChoose={connect.choose} onToggle={onToggle} onAdd={(parent) => onNew(parent)}
          onMenu={together && ((id, x, y) => setMenu({ id, x, y }))} drag={drag} />
          : <p className="nt-hint">{t("notes.empty")}</p>}
        {/* Zirma's layer only once it has a page: an empty heading with a line explaining it is not something to read. */}
        {kept.length > 0 && <>
          <div className="nt-label"><Icon name="zirma" />{t("notes.zirma")}</div>
          <Tree pages={kept} under={null} depth={0} at={at} open={open} marked={marked} fresh={fresh} onOpen={onOpen} onToggle={onToggle} />
        </>}
        {/* Only while the trash has something to put back, like Zirma's layer only once it has a page. */}
        {deleted > 0 && <div className="nt-node nt-deleted-row">
          <span className="nt-tw-space" />
          <button type="button" className="nt-node-main" onClick={onDeleted}><Icon name="trash" /><span className="nt-name">{t("notes.deleted.title")}</span><span className="nt-count">{deleted}</span></button>
        </div>}
      </>}
    </div>
    {menu && together && <TreeMenu at={menu} acts={[togetherAct(menu.id, together)]} onClose={closeMenu} />}
  </>;
}

/** How the pages at the top of the tree are ordered, on the tree's heading: once there are two to order. The pages
 * under a page have theirs on that page (Notes' row of sub-pages, and its ··· menu). */
export function TopOrder({ pages, top }: { pages: readonly NotePage[]; top: string | null }): ReactNode {
  const order = orderOf(usePageOrders(), top);
  const setOrder = useSetPageOrder();
  if (pages.filter((page) => page.parent === top).length < 2) return null;
  return <Select label={t("notes.order.label")} value={order} options={orderChoices()} onChange={(value) => setOrder(top, value as PageOrder)}
    className="nt-order nt-top-order" icon={<Icon name="list" />} title={t("notes.order.label")} />;
}
