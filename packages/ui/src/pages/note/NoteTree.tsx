/** The notes page's side: 「搜索或新建」, Recent, the user's pages as a tree, the pages Zirma keeps, and 「最近删除」
 * while the trash has something to put back. The user's pages can be dragged into place (notes.md 4.5). */
import { useState, type ReactNode } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { DRAG_PAGE } from "../../shell/pagePick.ts";
import { pagesNamed, pathOf, type Where } from "./notesModel.ts";
import { pagesUnder, usePageOrder } from "./order.ts";
import { PageGlyph } from "./pageIcons.tsx";

/** The tree's drag: which page is held and where it would land. Only the user's pages can be dragged. */
export interface TreeDrag {
  held: string | null;
  over: { id: string; where: Where } | null;
  start(id: string): void;
  hover(target: { id: string; where: Where } | null): void;
  drop(): void;
  end(): void;
}

function Tree({ pages, under, depth, at, open, marked, fresh, chosen, choosing, onOpen, onChoose, onToggle, onAdd, drag }: {
  pages: NotePage[]; under: string | null; depth: number; at: string | null; open: ReadonlySet<string>;
  /** Pages with the assistant's suggestions waiting: a small dot. */
  marked?: ReadonlySet<string>;
  /** A page of Zirma's it changed just now, not yet looked at: the same dot (notes-interaction.md §3.4). */
  fresh?: string | null;
  /** Pages chosen to talk about together (规整, Connect.tsx): ⌘-click (Ctrl elsewhere) chooses one. */
  chosen?: ReadonlySet<string>;
  /** Choosing pages to 规整 (its row on the left): a click on a page picks it, and each page has a box to tick. */
  choosing?: boolean;
  onOpen(id: string): void; onChoose?(id: string): void; onToggle(id: string): void; onAdd?(parent: string): void;
  drag?: TreeDrag;
}): ReactNode {
  const here = pagesUnder(pages, under, usePageOrder());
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
    return (
      <div key={page.id} role="treeitem" aria-expanded={kids ? expanded : undefined} aria-selected={at === page.id}>
        <div className="nt-node" style={{ "--d": depth } as React.CSSProperties} data-current={at === page.id || undefined} data-chosen={chosen?.has(page.id) || undefined}
          data-drop={dropping} data-held={drag?.held === page.id || undefined} data-choosing={choosing || undefined} draggable={!!drag && !choosing}
          onDragStart={drag && ((event) => {
            event.dataTransfer.setData(DRAG_PAGE, page.id);
            // Moved within the tree, or brought into a question when dropped on an input.
            event.dataTransfer.effectAllowed = "copyMove";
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
          <button type="button" className="nt-node-main" aria-pressed={choosing ? !!chosen?.has(page.id) : undefined}
            // ⌘ or Ctrl held, a click chooses without opening; held on a row that can be dragged, the press starts no drag.
            onMouseDown={(event) => { if (onChoose && (event.metaKey || event.ctrlKey)) event.preventDefault(); }}
            onClick={(event) => { if (onChoose && (choosing || event.metaKey || event.ctrlKey)) { event.preventDefault(); onChoose(page.id); } else onOpen(page.id); }}>
            <PageGlyph name={page.icon} />
            <span className="nt-name">{page.title}</span>
            {marked?.has(page.id) ? <span className="nt-dot" aria-label={t("notes.sug.label")} />
              : fresh === page.id && <span className="nt-dot" aria-label={t("notes.kept.changed")} />}
          </button>
          {onAdd && <button type="button" className="nt-add" onClick={() => onAdd(page.id)} aria-label={t("notes.newSub")} title={t("notes.newSub")}><Icon name="plus" /></button>}
        </div>
        {kids && expanded && <div role="group"><Tree pages={pages} under={page.id} depth={depth + 1} at={at} open={open} marked={marked} fresh={fresh} chosen={chosen} choosing={choosing} onOpen={onOpen} onChoose={onChoose} onToggle={onToggle} onAdd={onAdd} drag={drag} /></div>}
      </div>
    );
  });
}

/** 规整's part of the side (Connect.tsx): its bar above the tree, and the pages chosen in it. */
export interface SideConnect { bar: ReactNode; chosen: ReadonlySet<string>; choosing: boolean; choose?(id: string): void }

export function NotesSide({ pages, yours, kept, at, open, marked, fresh, deleted, connect, drag, onOpen, onNew, onToggle, onDeleted }: {
  pages: NotePage[]; yours: NotePage[]; kept: NotePage[]; at: string | null; open: ReadonlySet<string>; marked: ReadonlySet<string>;
  fresh: string | null;
  /** How many pages the trash has to put back. */
  deleted: number;
  connect: SideConnect; drag: TreeDrag;
  onOpen(id: string | null): void; onNew(parent: string | null, name?: string): void; onToggle(id: string): void; onDeleted(): void;
}) {
  // 「搜索或新建」 (notes-interaction.md §4.2): typed words list the pages whose names have them; Enter opens the first,
  // or, when none has them, makes a page of that name.
  const [find, setFind] = useState("");
  const found = pagesNamed(pages, find);
  const typed = !!find.trim();
  const make = () => { const name = find.trim(); setFind(""); onNew(null, name); };
  return <>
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
          <button type="button" className="nt-node-main" onClick={() => onOpen(null)}><Icon name="clock" /><span className="nt-name">{t("notes.recent")}</span></button>
        </div>
        <div className="nt-label">{t("notes.yours")}</div>
        {yours.length ? <Tree pages={yours} under={null} depth={0} at={at} open={open} marked={marked} chosen={connect.chosen} choosing={connect.choosing} onOpen={onOpen} onChoose={connect.choose} onToggle={onToggle} onAdd={(parent) => onNew(parent)} drag={drag} />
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
  </>;
}
