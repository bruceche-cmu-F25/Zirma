/** Dragging on a goal (docs/design/desk.md §17.1, §17.2, §17.4). A row carries a thing of the goal's (a page, a web page, a
 * conversation: onDesk.ts), which the desk's middle, the overview's list and a workbench's row take; a workbench's row in
 * the tree carries the workbench. An address dragged from elsewhere and files are taken in the same places, once they are
 * saved (making.ts). What a drag carries can be read only as it is let go; until then a place knows its kind, and what this
 * window itself is holding (`heldThing`, `heldBench`). */
import { useState, type DragEvent, type DragEventHandler } from "react";
import { DRAG_PAGE } from "../../shell/pagePick.ts";
import type { Making } from "./making.ts";
import { isPage, isWeb } from "./onDesk.ts";

const DRAG_THING = "application/x-zirma-thing";
const DRAG_BENCH = "application/x-zirma-bench";

let held: { thing?: string; bench?: string } = {};
/** Held until this drag ends, wherever it is let go. */
function hold(event: DragEvent, what: typeof held): void {
  held = what;
  event.currentTarget.addEventListener("dragend", () => { held = {}; }, { once: true });
}
/** What is held, if it is a thing, or a workbench, of this window's. */
export const heldThing = (): string | null => held.thing ?? null;
export const heldBench = (): string | null => held.bench ?? null;

export function holdThing(event: DragEvent, thing: string, name: string): void {
  hold(event, { thing });
  const data = event.dataTransfer;
  data.setData(DRAG_THING, thing);
  // An input takes a page into the question; another app, the address of a web page.
  if (isPage(thing)) data.setData(DRAG_PAGE, thing);
  if (isWeb(thing)) data.setData("text/uri-list", thing);
  data.setData("text/plain", isWeb(thing) ? thing : name);
  data.effectAllowed = "copyMove";
}
export function holdBench(event: DragEvent, bench: string, name: string): void {
  hold(event, { bench });
  event.dataTransfer.setData(DRAG_BENCH, bench);
  event.dataTransfer.setData("text/plain", name);
  event.dataTransfer.effectAllowed = "move";
}

export type Carried = "thing" | "bench" | "address" | "files";
/** What kind of thing a drag carries that a goal can take; null for anything else (words, a picture). */
export function carried(data: Pick<DataTransfer, "types"> | null): Carried | null {
  const types = data?.types ?? [];
  if (types.includes(DRAG_THING)) return "thing";
  if (types.includes(DRAG_BENCH)) return "bench";
  if (types.includes("text/uri-list")) return "address";
  return types.includes("Files") ? "files" : null;
}

/** The address a drag from elsewhere carries; null for one of this app's own (a picture in a note, a link inside it). */
function addressIn(data: DataTransfer): string | null {
  const url = data.getData("text/uri-list").split(/\r?\n/).find((line) => line && !line.startsWith("#"))?.trim();
  if (!url || !isWeb(url)) return null;
  try { return new URL(url).origin === location.origin ? null : url; } catch { return null; }
}
/** The things let go here: this window's own, an address saved in Links, files put in the goal's folder. Read from the
 * event at once; what has to be saved first comes later. */
export function dropped(event: DragEvent, making: Making): Promise<string[]> {
  const data = event.dataTransfer;
  switch (carried(data)) {
    case "thing": { const thing = data.getData(DRAG_THING); return Promise.resolve(thing ? [thing] : []); }
    case "address": { const url = addressIn(data); return url ? making.link(url).then((saved) => (saved ? [saved.thing] : [])) : Promise.resolve([]); }
    case "files": return making.files([...data.files]);
    default: return Promise.resolve([]);
  }
}

/** Which edge of a row the pointer is nearer to, for what is put between two rows; `across`, of a tile, for what is put
 * between two that stand side by side. */
export function edgeOf(event: DragEvent<HTMLElement>, across = false): "before" | "after" {
  const box = event.currentTarget.getBoundingClientRect();
  return (across ? event.clientX > box.left + box.width / 2 : event.clientY > box.top + box.height / 2) ? "after" : "before";
}
/** The pointer left an element for good, not for something inside it. */
export const leftFor = (event: DragEvent<HTMLElement>): boolean => !event.currentTarget.contains(event.relatedTarget as Node | null);

/** Where something let go on an element would go, for the styles; and what takes it there. */
export interface DropProps {
  "data-drop"?: string;
  onDragOver?: DragEventHandler<HTMLElement>; onDragLeave?: DragEventHandler<HTMLElement>; onDrop?: DragEventHandler<HTMLElement>;
}
/** The places of one list something can be let go at, and the one it is over now. `at` gives a place its handlers: `where`
 * says where in that place it would go, or null when that place does not take it; `take` is called once it is let go. The
 * place it is over is marked `data-drop` with that word, for the styles. */
export function useDropPlaces<Where extends string>() {
  const [over, setOver] = useState<{ id: string; where: Where } | null>(null);
  const at = <Here extends Where>(id: string, where: (event: DragEvent<HTMLElement>) => Here | null, take: (event: DragEvent<HTMLElement>, where: Here) => void): DropProps => ({
    "data-drop": over?.id === id ? over.where : undefined,
    onDragOver(event: DragEvent<HTMLElement>) {
      const to = where(event);
      if (to === null) { setOver((was) => (was?.id === id ? null : was)); return; }
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = event.dataTransfer.effectAllowed === "move" ? "move" : "copy";
      setOver((was) => (was?.id === id && was.where === to ? was : { id, where: to }));
    },
    onDragLeave(event: DragEvent<HTMLElement>) { if (leftFor(event)) setOver((was) => (was?.id === id ? null : was)); },
    onDrop(event: DragEvent<HTMLElement>) {
      const to = where(event);
      setOver(null);
      if (to === null) return;
      event.preventDefault();
      event.stopPropagation();
      take(event, to);
    },
  });
  return at;
}
