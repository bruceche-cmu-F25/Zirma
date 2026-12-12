/** Doors (docs/design/workbench.md §5.2, §6): the ways out of a bench, to a web site or to a page of the notes. A
 * door is one row of the component's block (`- name | where`); a site's own name and icon are the ones the home node
 * read for the notes' cards (materials.ts), unless the user named the door. A press goes out; putting a door on is a
 * card over the page. While the bench is arranged (§4.3) a press changes the door instead: its name, where it leads,
 * or taking it away, in the same card. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { doorsOf, doorTo, rowsOf, withRows, writeDoor, type Door } from "@zirma/module-notes/markdown";
import type { NoteCard, NotePage } from "@zirma/module-notes/types";
import { quietly } from "../../../failure.ts";
import { t } from "../../../i18n/index.ts";
import { Icon } from "../../../shell/icons.tsx";
import { Pop } from "../../../shell/Pop.tsx";
import { useProblem } from "../../../shell/Problem.tsx";
import { useTell } from "../../../shell/Tell.tsx";
import { PageGlyph } from "../pageIcons.tsx";
import { doorTarget, hostOf, pageNamed } from "./where.ts";
import { useWidgetPage, useWidgetWorld } from "./world.ts";
import type { WidgetProps } from "./kinds.ts";

const moduleFile = (name: string) => `/api/modules/note/files/${encodeURIComponent(name)}`;

/** A door to a site: its icon (or its first letter), the name given or the site's own, and the site under it. With
 * `onEdit` (the bench is being arranged) a press changes it instead of going out. */
function WebDoor({ door, url, onEdit }: { door: Door; url: string; onEdit?(): void }) {
  const { card: read } = useWidgetPage();
  const [card, setCard] = useState<NoteCard | null>(null);
  const [drawn, setDrawn] = useState(false);
  // Not read (the home node not reached, the web off): the door keeps the address, which is all the page holds.
  useEffect(() => {
    let live = true;
    void quietly(read(url).then((found) => { if (live) setCard(found); }), "best-effort");
    return () => { live = false; };
  }, [read, url]);
  const host = hostOf(url);
  const inside = <>
    <i aria-hidden="true">
      {!drawn && host.slice(0, 1).toUpperCase()}
      {/* A site's icon that will not draw leaves the letter. */}
      {card?.icon && <img src={moduleFile(card.icon)} alt="" draggable={false} hidden={!drawn} onLoad={() => setDrawn(true)} />}
    </i>
    <span><b>{door.name || card?.title || host}</b><small>{host}</small></span>
  </>;
  if (onEdit) return <button type="button" className="bw-door" onClick={onEdit} title={t("bench.doors.edit")}>{inside}<Icon name="write" /></button>;
  return <a className="bw-door" href={url} target="_blank" rel="noopener noreferrer" title={url}>{inside}<Icon name="out" /></a>;
}

export function Doors({ widget, main, arranging, change }: WidgetProps) {
  const world = useWidgetWorld();
  const page = useWidgetPage();
  const tell = useTell();
  const [adding, setAdding] = useState(false);
  /** The door being changed, by its row. */
  const [editing, setEditing] = useState<number | null>(null);
  /** The block as it is now, for an undo pressed after it has changed again. */
  const latest = useRef(widget);
  latest.current = widget;
  const doors = doorsOf(widget);

  const put = (door: Door) => {
    const row = writeDoor(door);
    change(withRows(widget, [...rowsOf(widget), row]));
    setAdding(false);
    tell.say({
      text: t("bench.doors.put"),
      // Only that door goes: the last row that reads the same.
      undo: () => { const rows = rowsOf(latest.current), at = rows.lastIndexOf(row); if (at !== -1) change(withRows(latest.current, rows.filter((_, i) => i !== at))); },
    });
  };
  /** A door changed, or taken away (null): its row alone; a line of the user's own between the rows stays. */
  const set = (at: number, door: Door | null) => {
    const rows = rowsOf(widget), was = rows[at];
    setEditing(null);
    if (was === undefined) return;
    const row = door && writeDoor(door);
    if (row === was) return;
    change(withRows(widget, row === null ? rows.filter((_, i) => i !== at) : rows.map((one, i) => (i === at ? row : one))));
    if (row !== null) return;
    tell.say({
      text: t("bench.doors.gonePut"),
      undo: () => { const now = rowsOf(latest.current); change(withRows(latest.current, [...now.slice(0, at), was, ...now.slice(at)])); },
    });
  };
  const edit = arranging && page.writable;
  const add = page.writable ? (
    <button type="button" className={doors.length ? "bw-add" : "nt-btn"} onClick={() => setAdding(true)}><Icon name="plus" />{t("bench.doors.add")}</button>
  ) : null;

  return (
    <>
      {doors.length === 0 ? <div className="bw-none"><p className="bw-empty">{t("bench.doors.empty")}</p>{add}</div> : (
        <>
          <div className="bw-doors" data-main={main || undefined}>
            {doors.map((door, i) => {
              if (door.to.kind === "web") return <WebDoor key={i} door={door} url={door.to.url} onEdit={edit ? () => setEditing(i) : undefined} />;
              const found = pageNamed(world.pages, page.folder, door.to.target);
              const name = door.name || found?.title || door.to.target;
              if (edit) return (
                <button type="button" key={i} className="bw-door" data-missing={found ? undefined : ""} onClick={() => setEditing(i)} title={t("bench.doors.edit")}>
                  <i aria-hidden="true"><PageGlyph name={found?.icon ?? null} size={15} /></i>
                  <span><b>{name}</b><small>{t(found ? "bench.doors.page" : "bench.doors.gone")}</small></span>
                  <Icon name="write" />
                </button>
              );
              return found ? (
                <button type="button" key={i} className="bw-door" onClick={() => world.open(found.id)} title={found.id}>
                  <i aria-hidden="true"><PageGlyph name={found.icon} size={15} /></i>
                  <span><b>{name}</b><small>{t("bench.doors.page")}</small></span>
                  <Icon name="forward" />
                </button>
              ) : (
                <span key={i} className="bw-door" data-missing="">
                  <i aria-hidden="true"><PageGlyph name={null} size={15} /></i>
                  <span><b>{name}</b><small>{t("bench.doors.gone")}</small></span>
                </span>
              );
            })}
          </div>
          {add}
        </>
      )}
      {adding && <DoorCard pages={world.pages} folder={page.folder} here={page.id} onClose={() => setAdding(false)} onPut={put} />}
      {editing !== null && doors[editing] && <DoorCard pages={world.pages} folder={page.folder} here={page.id} door={doors[editing]} onClose={() => setEditing(null)}
        onPut={(door) => set(editing, door)} onRemove={() => set(editing, null)} />}
    </>
  );
}

/** How many of the folder's pages are offered as doors under the field. */
const OFFERED = 8;

/** Putting a door on: where it leads (a web address, or a page of the notes) and, if the user wants, its name. With
 * `door`, the one being changed: the same fields as they stand, and taking it away. */
function DoorCard({ pages, folder, here, door, onClose, onPut, onRemove }: {
  pages: readonly NotePage[]; folder: string | null; here: string; door?: Door; onClose(): void; onPut(door: Door): void; onRemove?(): void;
}) {
  const [where, setWhere] = useState(door ? (door.to.kind === "web" ? door.to.url : door.to.target) : "");
  const [name, setName] = useState(door?.name ?? "");
  const [problem, setProblem] = useProblem();
  const beside = pages.filter((one) => one.file && one.parent === folder && one.id !== here).slice(0, OFFERED);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const to = doorTo(where);
    if (to?.kind === "web") { onPut({ name: name.trim(), to }); return; }
    const found = to ? pageNamed(pages, folder, to.target) : null;
    if (!found) { setProblem(t("bench.doors.nowhere")); return; }
    onPut({ name: name.trim(), to: { kind: "page", target: doorTarget(found, folder) } });
  };
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit bw-card" onSubmit={submit} aria-label={t(door ? "bench.doors.edit" : "bench.doors.add")}>
        <label className="bw-field">
          <span>{t("bench.doors.where")}</span>
          <input autoFocus value={where} maxLength={2000} placeholder={t("bench.doors.whereHint")} aria-invalid={problem ? true : undefined} autoCapitalize="off" autoCorrect="off" spellCheck={false}
            onChange={(event) => { setWhere(event.target.value); setProblem(null); }} />
        </label>
        {beside.length > 0 && (
          <div className="bw-chips" role="group" aria-label={t("bench.doors.pages")}>
            {beside.map((one) => <button type="button" key={one.id} className="chip" aria-pressed={where === one.title} onClick={() => { setWhere(one.title); setProblem(null); }}>{one.title}</button>)}
          </div>
        )}
        <label className="bw-field">
          <span>{t("bench.doors.name")}</span>
          <input value={name} maxLength={80} placeholder={t("bench.doors.nameHint")} onChange={(event) => setName(event.target.value)} />
        </label>
        {problem && <p className="bw-problem" role="alert">{problem}</p>}
        <div className="bw-foot">
          {onRemove && <button type="button" className="link bw-foot-first" onClick={onRemove}>{t("bench.doors.remove")}</button>}
          <button type="button" className="nt-btn" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" className="nt-btn nt-pri" disabled={!where.trim()}>{t(door ? "bench.doors.save" : "bench.doors.go")}</button>
        </div>
      </form>
    </Pop>
  );
}
