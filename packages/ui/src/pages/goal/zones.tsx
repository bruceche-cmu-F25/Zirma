/** Where something dragged can be let go over the middle of a theme (docs/design/desk.md §17.4): nothing until it is held
 * over the page, then a place for each thing letting go would do, with what that is said on it. The desk and the overview
 * have different places (`measure`), drawn and taken alike. */
import { useEffect, useRef, useState, type DragEvent, type RefObject } from "react";
import { Icon, type IconName } from "../../shell/icons.tsx";
import { carried, heldThing, leftFor } from "./drag.ts";

export interface Zone<Way> {
  key: string;
  /** What letting go here does. */
  way: Way;
  label: string; icon: IconName;
  /** Measured from the element the zones are drawn in. */
  left: number; top: number; width: number; height: number;
}
/** What is held, as far as it is known before it is let go: a thing of this app's, some web page (its address cannot be
 * read yet), or files. */
export type Held = { thing: string } | "address" | "files";
function heldNow(data: DataTransfer | null): Held | null {
  const kind = carried(data), thing = heldThing();
  return kind === "thing" ? (thing ? { thing } : null) : kind === "address" || kind === "files" ? kind : null;
}

/** The zones while something is held over the window: measured as it comes (`measure`), gone when it is let go or taken
 * out of the window. */
export function useZones<Way>(measure: (held: Held) => readonly Zone<Way>[]): readonly Zone<Way>[] {
  const [zones, setZones] = useState<readonly Zone<Way>[] | null>(null);
  const measureNow = useRef(measure);
  measureNow.current = measure;
  useEffect(() => {
    const done = () => setZones(null);
    const over = (event: globalThis.DragEvent) => {
      const held = heldNow(event.dataTransfer);
      if (held) setZones((was) => was ?? measureNow.current(held));
    };
    // Dragged out of the window: nothing says so but the pointer having gone nowhere.
    const out = (event: globalThis.DragEvent) => { if (!event.relatedTarget) done(); };
    // Let go: after the place it was let go on has taken it, which it could not once it is no longer drawn.
    const letGone = () => { setTimeout(done); };
    document.addEventListener("dragenter", over);
    document.addEventListener("dragleave", out);
    document.addEventListener("dragend", done);
    window.addEventListener("drop", letGone, true);
    return () => {
      document.removeEventListener("dragenter", over);
      document.removeEventListener("dragleave", out);
      document.removeEventListener("dragend", done);
      window.removeEventListener("drop", letGone, true);
    };
  }, []);
  return zones ?? [];
}

/** Where an element is in the one the zones are drawn in. */
export function boxIn(within: RefObject<HTMLElement | null>, rect: DOMRect, bottom = rect.bottom) {
  const box = within.current!.getBoundingClientRect();
  return { left: rect.left - box.left, top: rect.top - box.top, width: rect.width, height: Math.max(0, bottom - rect.top) };
}

export function Zones<Way>({ zones, onLet }: { zones: readonly Zone<Way>[]; onLet(event: DragEvent<HTMLElement>, way: Way): void }) {
  const [hot, setHot] = useState<string | null>(null);
  if (!zones.length) return null;
  return (
    <div className="dk-zones">
      {zones.map((zone) => (
        // biome-ignore lint/a11y/noStaticElementInteractions: a place to let what is dragged go, there only while it is held
        <div key={zone.key} className="dk-zone" data-zone={zone.key} data-hot={hot === zone.key || undefined} style={{ left: zone.left, top: zone.top, width: zone.width, height: zone.height }}
          onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; if (hot !== zone.key) setHot(zone.key); }}
          onDragLeave={(event) => { if (leftFor(event)) setHot((was) => (was === zone.key ? null : was)); }}
          onDrop={(event) => { event.preventDefault(); setHot(null); onLet(event, zone.way); }}>
          <span><Icon name={zone.icon} /><b>{zone.label}</b></span>
        </div>
      ))}
    </div>
  );
}
