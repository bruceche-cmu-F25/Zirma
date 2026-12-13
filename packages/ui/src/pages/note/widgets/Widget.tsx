/** One component of a cover, drawn in the frame the editor made for it (view.ts): its small head (an icon, its name)
 * and its body. Which body goes with which name is kinds.ts; a name this version does not draw says so and leaves
 * the block alone (docs/design/workbench.md §5.2, §16.4: to-dos, links and the quick note).
 *
 * In the column beside the work on a desk (§16.5; world.ts `BenchColumn`) a component folds to one line, which keeps
 * what it says of itself in a word (`say`); with the column narrowed to a rail it is an icon with that word, and a
 * press shows it beside the rail. Its body stays drawn all the while, so the word stays true.
 *
 * While the bench is arranged (§4.3) the head shows what can be done to the component: made the main one, moved
 * among the small ones (by its handle, or a place up or down), taken off. Under the bench, a row of what can be put
 * on it. Each is a change to the page's blocks (view.ts `arrangeIn`), saved at once. */
import { useState, type DragEvent } from "react";
import { rowsOf } from "@zirma/module-notes/markdown";
import { t } from "../../../i18n/index.ts";
import { Icon } from "../../../shell/icons.tsx";
import { useTell } from "../../../shell/Tell.tsx";
import type { Face } from "./view.ts";
import { QuickNote } from "./QuickNote.tsx";
import { registerWidget, widgetKind, widgetKinds } from "./kinds.ts";
import { useBenchColumn } from "./world.ts";
import "./bench.css";

// The notes' own: a slip that is kept on a page.
registerWidget("note", { icon: "write", name: "bench.note", body: QuickNote });

/** A component held by its handle: what a drop on another carries. Only this window's. */
const DRAG_WIDGET = "application/x-zirma-widget";
let held: number | null = null;

export function WidgetFace({ face, arranging }: { face: Face; arranging: boolean }) {
  const tell = useTell();
  const column = useBenchColumn();
  const [over, setOver] = useState<"before" | "after" | "main" | null>(null);
  /** What the body says of itself in a word, and where on the head it puts a control of its own. */
  const [fact, setFact] = useState("");
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  if (face.place === "off") return null;
  const kind = widgetKind(face.widget.kind);
  const Body = kind?.body;
  const name = kind ? t(kind.name) : face.widget.kind;
  const small = face.place === "small";
  // A bench being arranged shows every component whole.
  const railed = !!column?.rail && !arranging;
  const peeked = railed && column?.peek === face.key;
  const shut = !!column && !arranging && !railed && column.shut.has(face.key);
  /** Taken off: said at the foot of the window, where it can be put back. */
  const off = () => {
    const back = face.arrange({ do: "off" });
    if (back) tell.say({ text: t("bench.arrange.offSaid", { name }), undo: () => { if (!back()) tell.say({ text: t("bench.arrange.moved") }); } });
  };
  // Another component dropped here: on the main one it takes its place, on a small one it goes before or after it.
  const target = arranging && (small || face.place === "main");
  const dragOver = (event: DragEvent<HTMLElement>) => {
    if (held === null || held === face.id || !event.dataTransfer.types.includes(DRAG_WIDGET)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const box = event.currentTarget.getBoundingClientRect();
    const next = small ? (event.clientY < box.top + box.height / 2 ? "before" : "after") : "main";
    if (next !== over) setOver(next);
  };
  return (
    <>
      {railed && (
        <button type="button" className="bw-rb" aria-expanded={peeked} aria-label={fact ? `${name} ${fact}` : name} title={name} onClick={() => column?.setPeek(peeked ? null : face.key)}>
          <Icon name={kind?.icon ?? "grid"} />{fact && <b>{fact}</b>}
        </button>
      )}
      <section className="bw" data-kind={face.widget.kind} data-size={face.place ?? "small"} data-arranging={arranging || undefined} data-drop={over ?? undefined} aria-label={name}
        data-shut={shut || undefined} data-peek={peeked || undefined} hidden={railed && !peeked}
        onDragOver={target ? dragOver : undefined}
        onDragLeave={target ? (event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null); } : undefined}
        onDrop={target ? (event) => {
          const from = held, where = over;
          setOver(null);
          if (from === null || !where) return;
          event.preventDefault();
          face.arrange({ do: "drop", face: from, where });
        } : undefined}>
        <header className="bw-head">
          {arranging && small && (
            <span className="bw-grip" draggable title={t("bench.arrange.drag")} aria-hidden="true"
              onDragStart={(event) => { held = face.id; event.dataTransfer.setData(DRAG_WIDGET, String(face.id)); event.dataTransfer.effectAllowed = "move"; }}
              onDragEnd={() => { held = null; }}><Icon name="menu" /></span>
          )}
          <Icon name={kind?.icon ?? "grid"} />
          <span className="bw-name">{name}</span>
          {column && !arranging && (
            <>
              {shut && fact && <span className="bw-fact">{fact}</span>}
              <span className="bw-slot" ref={setSlot} hidden={shut} />
              {railed
                ? <button type="button" className="bw-tool" onClick={() => column.setPeek(null)} aria-label={t("bench.col.shut")} title={t("bench.col.shut")}><Icon name="close" /></button>
                : <button type="button" className="bw-tool bw-fold" aria-expanded={!shut} onClick={() => column.fold(face.key, !shut)} aria-label={t(shut ? "bench.col.unfold" : "bench.col.fold", { name })} title={t(shut ? "bench.col.unfold" : "bench.col.fold", { name })}><Icon name="forward" /></button>}
            </>
          )}
          {arranging && (
            <span className="bw-tools">
              {/* A column has no main one: the work in the middle of the desk is. */}
              {column ? null : face.place === "main" ? <span className="bw-tag">{t("bench.arrange.isMain")}</span>
                : <button type="button" className="bw-lite" onClick={() => face.arrange({ do: "main" })}>{t("bench.arrange.main")}</button>}
              {small && <>
                <button type="button" className="bw-tool" disabled={!face.up} onClick={() => face.arrange({ do: "step", by: -1 })} aria-label={t("bench.arrange.up")} title={t("bench.arrange.up")}><Icon name="up" /></button>
                <button type="button" className="bw-tool" disabled={!face.down} onClick={() => face.arrange({ do: "step", by: 1 })} aria-label={t("bench.arrange.down")} title={t("bench.arrange.down")}><Icon name="down" /></button>
              </>}
              <button type="button" className="bw-tool" disabled={face.only} onClick={off} aria-label={t("bench.arrange.off")} title={t(face.only ? "bench.arrange.last" : "bench.arrange.off")}><Icon name="close" /></button>
            </span>
          )}
        </header>
        {/* While the bench is arranged a component is looked at, not used, unless it has something to change then.
            Folded to a line it is still drawn, out of sight: what it says of itself stays true. */}
        <div className="bw-body" hidden={shut} inert={(arranging && !kind?.arranged) || undefined}>
          {Body ? <Body widget={face.widget} main={face.place === "main"} arranging={arranging} change={face.change} column={!!column} say={setFact} head={column && !arranging ? slot : null} /> : <p className="bw-empty">{t("bench.unknown")}</p>}
        </div>
      </section>
    </>
  );
}

/** Under a bench being arranged: what can be put on it. First the components taken off that kept rows of their own
 * (a thing's links), to put back as they were; then one of each kind this version draws, new and empty. */
export function BenchTray({ faces, add }: { faces: readonly Face[]; add(kind: string): void }) {
  const off = faces.filter((face) => face.place === "off");
  return (
    <div className="bench-tray" role="group" aria-label={t("bench.arrange.tray")}>
      <span className="bench-tray-label">{t("bench.arrange.tray")}</span>
      {off.map((face) => {
        const kind = widgetKind(face.widget.kind), rows = rowsOf(face.widget).length;
        return (
          <button type="button" key={face.id} className="chip" onClick={() => face.arrange({ do: "back" })} title={t("bench.arrange.back")}>
            <Icon name={kind?.icon ?? "grid"} />{kind ? t(kind.name) : face.widget.kind}{rows > 0 && <span className="count">{rows}</span>}
          </button>
        );
      })}
      {widgetKinds().map(([name, kind]) => (
        <button type="button" key={name} className="chip" onClick={() => add(name)}><Icon name="plus" />{t(kind.name)}</button>
      ))}
    </div>
  );
}
