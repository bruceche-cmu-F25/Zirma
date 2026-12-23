/** Saved desks belong to the folder. Tabs are the independently ordered subset open now. */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import type { PageBar } from "../../shell/page.ts";
import { activate, activeRow, addDesk, closeTab, copyLayout, deskScope, editDesk, newId, reorder, type Desks, type SavedDesk } from "./desks.ts";
import { onUnsaved, unsaved } from "./deskStore.ts";

interface Props {
  goal: string;
  goalName: string;
  bar: PageBar | null;
  book: Desks;
  current: string | null;
  startEmpty(): void;
  names(id: string): string[];
  update(next: Desks, visit?: string | null): void;
}
type Dialog = { kind: "new" | "all" } | { kind: "menu" | "rename" | "copy" | "next"; row: SavedDesk };
const label = (row: SavedDesk) => row.name || t("thing.desk");

export function useDeskNav({ goal, goalName, bar, book, current, names, startEmpty, update }: Props) {
  const [dialog, show] = useState<Dialog | null>(null);
  const [name, setName] = useState("");
  const warning = useSyncExternalStore(onUnsaved, unsaved);
  const live = book.rows.filter(row => !row.archived);
  const archived = book.rows.filter(row => row.archived);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (dialog) field.current?.select(); }, [dialog]);
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!bar) return;
    bar.hold(true);
    return () => bar.hold(false);
  }, [bar]);
  useEffect(() => {
    const list = strip.current;
    const tab = list?.querySelector(".gl-tab:has([aria-current])");
    if (!list || !tab) return;
    // Keep the whole tab, including its close button, in view when the rail changes width.
    const reveal = () => tab.scrollIntoView({ inline: "nearest", block: "nearest" });
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [current, book.tabs, bar]);

  const drag = useRef<{ list: "rows" | "tabs"; id: string } | null>(null);
  const draggable = (list: "rows" | "tabs", id: string) => ({
    draggable: true,
    onDragStart: (event: DragEvent) => {
      drag.current = { list, id };
      event.dataTransfer.setData("application/x-zirma-desk", id);
      event.dataTransfer.effectAllowed = "move";
    },
    onDragOver: (event: DragEvent) => { if (drag.current?.list === list) event.preventDefault(); },
    onDrop: (event: DragEvent) => {
      if (drag.current?.list !== list) return;
      event.preventDefault();
      update(reorder(book, list, drag.current.id, id));
      drag.current = null;
    },
    onDragEnd: () => { drag.current = null; },
  });
  const start = () => { setName(""); show({ kind: "new" }); };
  const plus = <button type="button" className="nt-ib gl-create" onClick={start} title={t("desks.new")} aria-label={t("desks.new")}><Icon name="plus" /></button>;
  const open = (id: string) => { show(null); update(activate(book, id), id); };
  const remove = (id: string, archive = false) => {
    const next = archive ? editDesk(book, id, { archived: true }) : closeTab(book, id);
    show(null);
    update(next, id === current ? (next.tabs.length ? next.last : null) : undefined);
  };
  const editNext = (row: SavedDesk) => { setName(row.next); show({ kind: "next", row }); };
  const expanded = !book.folded.includes("desks");
  const tabs = (
    <div className="gl-tabs">
      <button type="button" className="gl-goal-home" title={`${goalName} · ${t("thing.home")}`}
        onClick={() => { if (current) update(book, null); }}>
        <Icon name="home" /><span>{goalName}</span>
      </button>
      <div className="gl-strip" ref={strip}>
        {book.tabs.map(id => {
          const row = activeRow(book, id)!;
          return (
            <div key={id} className="gl-tab" {...draggable("tabs", id)}>
              <button type="button" aria-current={id === current ? "page" : undefined} onClick={() => open(id)} title={label(row)}>{label(row)}</button>
              {id === current && <button type="button" className="nt-ib gl-tab-next" data-folded={!expanded || undefined}
                aria-label={t("desks.next")} title={row.next || t("desks.next")} onClick={() => editNext(row)}><Icon name="flag" /></button>}
              <button type="button" className="nt-ib" aria-label={t("desks.close")} title={t("desks.close")} onClick={() => remove(id)}><Icon name="close" /></button>
            </div>
          );
        })}
      </div>
      {plus}
      {!!book.rows.length && <button type="button" className="nt-ib gl-all-desks" onClick={() => show({ kind: "all" })} aria-label={t("desks.all")} title={t("desks.all")}><Icon name="down" /></button>}
    </div>
  );
  const fold = () => update({ ...book, folded: expanded ? [...book.folded, "desks"] : book.folded.filter(key => key !== "desks") });
  const side = (tuck: () => void) => (
    <>
      <button type="button" className="gl-place" data-place="home" aria-current={current ? undefined : "page"} onClick={() => { tuck(); if (current) update(book, null); }}>
        <Icon name="home" /><span>{t("thing.home")}</span>
      </button>
      <div className="gl-drow">
        {live.length ? <button type="button" className="gl-place gl-section" onClick={fold} aria-expanded={expanded}><Icon name={expanded ? "down" : "forward"} /><span>{t("desks.title")}</span></button>
          : <button type="button" className="gl-place" data-place="desk" onClick={() => { tuck(); startEmpty(); }}><Icon name="desk" /><span>{t("thing.desk")}</span></button>}
        {plus}
      </div>
      {expanded && live.map(row => {
        const out = names(row.id);
        return (
          <Fragment key={row.id}>
            <div className="gl-drow" {...draggable("rows", row.id)}>
              <button type="button" className="gl-place" data-place="desk" aria-current={current === row.id ? "page" : undefined} onClick={() => { tuck(); open(row.id); }}>
                <Icon name="desk" />
                <span className="gl-two"><span>{label(row)}</span>
                  {!!out.length && <span className="gl-out">{out.map((one, at) => <span key={at ? "right" : "left"}>{one}</span>)}</span>}
                </span>
              </button>
              <button type="button" className="nt-ib gl-manage" onClick={() => show({ kind: "menu", row })} title={t("desks.manage")} aria-label={t("desks.manage")}><Icon name="more" /></button>
            </div>
            {current === row.id && row.next && <button type="button" className="gl-next" onClick={() => editNext(row)}
              title={row.next} aria-label={t("desks.next") + " · " + row.next}>
              <Icon name="flag" /><span>{row.next}</span>
            </button>}
          </Fragment>
        );
      })}
      {(expanded || !live.length) && !!archived.length && <button type="button" className="gl-place gl-archive" onClick={() => show({ kind: "all" })}>{t("desks.archived")}</button>}
    </>
  );
  const dismiss = () => show(null);
  const menu = (row: SavedDesk) => {
    const index = live.indexOf(row);
    const move = (to: number) => { dismiss(); update(reorder(book, "rows", row.id, live[to].id)); };
    const shown = book.tabs.includes(row.id);
    return (
      <>
        <b>{label(row)}</b>
        <button type="button" onClick={() => { setName(label(row)); show({ kind: "rename", row }); }}>{t("desks.rename")}</button>
        <button type="button" onClick={() => { setName(t("desks.copyName", { name: label(row) })); show({ kind: "copy", row }); }}>{t("desks.copy")}</button>
        <button type="button" className="gl-edit-next" onClick={() => editNext(row)}>{t("desks.next")}<small>{row.next}</small></button>
        {index > 0 && <button type="button" onClick={() => move(index - 1)}>{t("desks.up")}</button>}
        {index + 1 < live.length && <button type="button" onClick={() => move(index + 1)}>{t("desks.down")}</button>}
        {shown && <button type="button" onClick={() => remove(row.id)}>{t("desks.close")}</button>}
        {shown && book.tabs.length > 1 && <button type="button" onClick={() => { dismiss(); update({ ...book, tabs: [row.id], last: row.id }, current ? row.id : undefined); }}>{t("desks.others")}</button>}
        <button type="button" onClick={() => remove(row.id, true)}>{t("desks.archive")}</button>
      </>
    );
  };
  const modal = () => {
    if (!dialog) return null;
    if (dialog.kind === "all" || dialog.kind === "menu") return (
      <div className="ev-edit gl-card gl-options">
        {dialog.kind === "menu" ? menu(dialog.row) : <>
          <b>{t("desks.all")}</b>
          {live.map(row => <button type="button" key={row.id} onClick={() => open(row.id)}>{label(row)}<small>{names(row.id).join(" · ")}</small></button>)}
          {!!archived.length && <b>{t("desks.archived")}</b>}
          {archived.map(row => <button type="button" key={row.id} onClick={() => { dismiss(); update(editDesk(book, row.id, { archived: false }), row.id); }}>{label(row)}<small>{t("desks.restore")}</small></button>)}
        </>}
      </div>
    );
    const memo = dialog.kind === "next";
    const submit = () => {
      if (!memo && !name.trim()) return;
      dismiss();
      if (dialog.kind === "next") return update(editDesk(book, dialog.row.id, { next: name.trim() }));
      if (dialog.kind === "rename") return update(editDesk(book, dialog.row.id, { name: name.trim() }));
      const id = newId();
      if (dialog.kind === "copy") copyLayout(deskScope(goal, dialog.row.id), deskScope(goal, id));
      update(addDesk(book, id, name.trim(), dialog.kind === "copy" ? dialog.row.id : undefined), id);
    };
    const title = dialog.kind === "next" ? label(dialog.row) + " · " + t("desks.next") : t(dialog.kind === "rename" ? "desks.rename" : dialog.kind === "copy" ? "desks.copy" : "desks.new");
    return (
      <form className="ev-edit gl-card gl-name" onSubmit={event => { event.preventDefault(); submit(); }}>
        <label className="gl-field">{title}<input ref={field} value={name} onChange={event => setName(event.target.value)} maxLength={memo ? 180 : 80} /></label>
        <div className="gl-foot"><button type="button" className="nt-btn" onClick={dismiss}>{t("common.cancel")}</button>
          <button type="submit" className="nt-btn nt-pri" disabled={!memo && !name.trim()}>{memo ? t("goals.card.save") : title}</button></div>
      </form>
    );
  };
  return {
    side,
    top: <>{bar && createPortal(tabs, bar.host)}{dialog && <Pop onClose={dismiss}>{modal()}</Pop>}{warning && <div role="alert" className="gl-warning">{t("desks.unsaved")}</div>}</>,
  };
}
