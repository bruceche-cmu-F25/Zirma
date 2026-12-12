/** Zirma on a material in a page (docs/design/notes-interaction.md §3.3): Zirma's mark (its star, as in the margin
 * and beside its talks, `icons.tsx` "zirma") in its colour at the end of a PDF's card, a readable file's row or a web
 * page's card. It is drawn by the piece itself; a press hands the page
 * the square and what it is on, and the page opens the user's ways to start beside it (SquareMenu.tsx). Only things
 * Zirma can read get one: a PDF, a text or table file, a web page. */
import { t } from "../../i18n/index.ts";
import { iconMarkup } from "../../shell/icons.tsx";

/** What a square is on: how a message names it (`[[讲义.pdf]]`, or the address), and its name for people. */
export interface Material { ref: string; name: string }

/** The page's side of a square: open the menu at it, about this material. */
export type AskOn = (at: HTMLElement, material: Material) => void;

/** A file in the notes, named as a message names it. */
export const fileMaterial = (name: string): Material => ({ ref: `[[${name}]]`, name: name.split("/").pop()! });

export function squareButton(material: Material, ask: AskOn): HTMLButtonElement {
  const square = document.createElement("button");
  square.type = "button";
  square.className = "nt-zq";
  square.title = t("notes.square.label");
  square.setAttribute("aria-label", t("notes.square.label"));
  square.setAttribute("aria-haspopup", "menu");
  square.innerHTML = iconMarkup("zirma");
  // The cursor stays where it was in the page, and a press inside a card that is a link does not follow it.
  square.addEventListener("mousedown", (event) => event.preventDefault());
  square.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); ask(square, material); });
  return square;
}
