/** Printing a note (⌘P, the page's ⋯ menu, the Mac app's File → Print): the open page alone, its name and its words as
 * they are drawn (the explained blocks, p.N, links), not the app around it. The system's print dialog also saves it
 * as a PDF.
 *
 * The workspace is a frame of scrolling columns, so printing it as it is would print the window and cut the page off
 * where its column ends. Just before the browser prints (`beforeprint`), a copy of the page's words is laid out on its
 * own at the end of the body; the print style shows only that copy (notes.css), and it goes once printing is done. */
import { useEffect, useEffectEvent } from "react";

const ROOT = "nt-print";

function layOut(title: string): void {
  // On a long-term thing's desk two pages may be out side by side: the one in use is the one printed.
  const words = document.querySelector(".dk-sheet[data-use] .notes .nt-doc") ?? document.querySelector(".notes .nt-doc");
  if (!words) return;
  document.getElementById(ROOT)?.remove();
  const root = document.createElement("article");
  root.id = ROOT;
  const heading = document.createElement("h1");
  heading.className = "nt-print-title";
  heading.textContent = title;
  const copy = words.cloneNode(true) as HTMLElement;
  // ProseMirror widgets are UI such as draft edits, selection answers and to-do controls.
  for (const widget of copy.querySelectorAll(".ProseMirror-widget")) widget.remove();
  for (const marked of copy.querySelectorAll(".nt-asked, .nt-sug-del")) marked.classList.remove("nt-asked", "nt-sug-del");
  // Paper plays nothing: a video is its name and where it is, a recording its file's name. (A copy of a player that
  // is playing would also load the site's player a second time.)
  for (const played of copy.querySelectorAll<HTMLElement>(".nt-video, .nt-media")) {
    const line = document.createElement("span");
    line.className = "nt-print-played";
    line.textContent = [played.dataset.title, played.dataset.address ?? played.dataset.name].filter(Boolean).join(" · ");
    played.replaceWith(line);
  }
  // A PDF: its name and how many pages it has; one page of it put in as a picture is printed as that picture (a copy
  // of a canvas is blank, so the picture is taken from the one on screen). The open reader is not paper's.
  const onScreen = [...words.querySelectorAll<HTMLElement>(".nt-pdf")];
  [...copy.querySelectorAll<HTMLElement>(".nt-pdf")].forEach((pdf, i) => {
    const said = pdf.querySelector(".nt-pdf-tag")?.textContent ?? [pdf.dataset.name, pdf.querySelector(".nt-card-sub")?.textContent].filter(Boolean).join(" · ");
    const sheet = onScreen[i]?.querySelector<HTMLCanvasElement>(".nt-pdf-sheet canvas");
    if (sheet) {
      const image = document.createElement("img");
      image.className = "nt-print-sheet";
      image.alt = said;
      image.src = sheet.toDataURL("image/png");
      pdf.replaceWith(image);
    } else {
      const line = document.createElement("span");
      line.className = "nt-print-played";
      line.textContent = said;
      pdf.replaceWith(line);
    }
  });
  // The ways to show an address are for the cursor's line, not for paper.
  for (const forms of copy.querySelectorAll(".nt-forms")) forms.remove();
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
  const open = title !== null;
  const layOutOpenNote = useEffectEvent(() => { if (title !== null) layOut(title); });
  useEffect(() => {
    if (!open) return;
    const before = () => layOutOpenNote();
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", clear);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", clear);
      clear();
    };
  }, [open]);
}
