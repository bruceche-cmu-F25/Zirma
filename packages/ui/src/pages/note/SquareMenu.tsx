/** What Zirma's square on a material opens (docs/design/notes-interaction.md §3.3): the user's ways to start a page
 * (Settings → Notes, modules/notes starters.ts), and last a line to say something else. A pick is said to Zirma at
 * once with the material named; Zirma writes what comes of it into this page (the notes module's drafting rule). */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../../i18n/index.ts";
import type { Material } from "./square.ts";

/** The menu's widest, and how far it keeps from the window's edges. */
const WIDTH = 248, EDGE = 8;

export function SquareMenu({ at, material, starters, onSay, onClose }: {
  /** The square that was pressed: the menu opens under it, its right edge at the square's. */
  at: HTMLElement;
  material: Material;
  starters: readonly string[];
  onSay(words: string): void;
  onClose(): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [own, setOwn] = useState("");
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  // Under the square, inside the window; above it when there is no room below.
  useLayoutEffect(() => {
    const square = at.getBoundingClientRect();
    const height = box.current?.offsetHeight ?? 0;
    const width = Math.min(WIDTH, window.innerWidth - 2 * EDGE);
    const left = Math.max(EDGE, Math.min(square.right - width, window.innerWidth - width - EDGE));
    const below = square.bottom + 4;
    const top = below + height > window.innerHeight - EDGE ? Math.max(EDGE, square.top - 4 - height) : below;
    setPlace({ top, left });
  }, [at]);
  // The square says its menu is open (and stays in view while it is).
  useEffect(() => {
    at.setAttribute("aria-expanded", "true");
    return () => at.setAttribute("aria-expanded", "false");
  }, [at]);
  // A press anywhere else, Esc, or the page scrolling away from it closes it.
  useEffect(() => {
    const away = (event: Event) => { if (!box.current?.contains(event.target as Node) && !at.contains(event.target as Node)) onClose(); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);
    document.addEventListener("scroll", onClose, true);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", key, true); document.removeEventListener("scroll", onClose, true); };
  }, [at, onClose]);
  const say = (words: string) => { const said = words.trim(); if (said) onSay(said); };
  // Over the whole window, above whatever the page's column holds.
  return createPortal(
    <div ref={box} className="nt-menu nt-zq-menu" role="menu" aria-label={t("notes.square.about", { name: material.name })}
      style={{ position: "fixed", top: place?.top ?? -9999, left: place?.left ?? -9999, right: "auto" }}>
      <p className="nt-zq-about">{material.name}</p>
      {starters.map((words) => <button type="button" role="menuitem" key={words} onClick={() => say(words)}>{words}</button>)}
      <input className="nt-zq-own" value={own} placeholder={t("notes.square.own")} aria-label={t("notes.square.own")} maxLength={500}
        autoFocus={!starters.length} onChange={(event) => setOwn(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); say(own); } }} />
    </div>,
    document.body,
  );
}
