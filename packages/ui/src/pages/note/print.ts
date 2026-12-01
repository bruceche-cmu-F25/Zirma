/** Printing a note (⌘P, the page's ⋯ menu, the Mac app's File → Print): the open page alone, its name and its words as
 * they are drawn (the explained blocks, p.N, links), not the app around it. The system's print dialog also saves it
 * as a PDF.
 *
 * The workspace is a frame of scrolling columns, so printing it as it is would print the window and cut the page off
 * where its column ends. Just before the browser prints (`beforeprint`), a copy of the page's words is laid out on its
 * own at the end of the body; the print style shows only that copy (notes.css), and it goes once printing is done. */
import { useEffect, useRef } from "react";

const ROOT = "nt-print";

function layOut(title: string): void {
  const words = document.querySelector(".notes .nt-doc");
  if (!words) return;
  document.getElementById(ROOT)?.remove();
  const root = document.createElement("article");
  root.id = ROOT;
  const heading = document.createElement("h1");
  heading.className = "nt-print-title";
  heading.textContent = title;
  const copy = words.cloneNode(true) as HTMLElement;
  // A copy to read: nothing in it can be typed into, focused or pressed.
  for (const one of [copy, ...copy.querySelectorAll<HTMLElement>("[contenteditable]")]) one.removeAttribute("contenteditable");
  copy.removeAttribute("role");
  root.append(heading, copy);
  document.body.append(root);
  document.documentElement.dataset.print = "note";
}

function clear(): void {
  document.getElementById(ROOT)?.remove();
  delete document.documentElement.dataset.print;
}

/** While a page is open, printing prints that page. `title` is read when printing starts. */
export function usePrintNote(title: string | null): void {
  const now = useRef(title);
  now.current = title;
  const open = title !== null;
  useEffect(() => {
    if (!open) return;
    const before = () => { if (now.current !== null) layOut(now.current); };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", clear);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", clear);
      clear();
    };
  }, [open]);
}
