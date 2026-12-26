/** The bottom line says what became of words held after their page closed (heldEdits.ts): not saved yet, with the page
 * to open, wherever it is by then (a deleted one opens with the words, to keep them as a new page); saved after all.
 * Said wherever the user is, since the page they were on is gone. */
import { useEffect, useRef } from "react";
import { t } from "../../i18n/index.ts";
import type { Tell } from "../../shell/Tell.tsx";
import { heldEdits } from "./heldEdits.ts";

export function useHeldEdits(tell: Tell, open: (page: string) => void): void {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => heldEdits.onNews(({ kind, edit }) => {
    tell.say({ text: t(`notes.held.${kind}`, { title: edit.page.title }), ...(kind === "saved" ? {} : { look: () => latest.current(edit.page.id) }) });
  }), [tell]);
}
