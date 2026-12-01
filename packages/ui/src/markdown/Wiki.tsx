/** The notes' own links in a reply, written as the notes write them (Obsidian's `[[...]]`): a page, `[[Course/Lecture 3]]`
 * or `[[Lecture 3|its name]]`, opens in Notes with the conversation still open beside it; a file's page,
 * `[[slides.pdf#page=12|p.12]]`, opens that PDF at that page in a new tab (a text file's or a table's, `#row=N`, is
 * named, not opened: it would download). So an answer's
 * sources can be checked where they are said (docs/design/notes-study.md 5.2). */
import type { ReactNode } from "react";
import { WIKI, wikiTarget } from "./wiki.ts";

/** The address a page opens at: Notes with that page, keeping the conversation that is open (`c`). */
function pageHref(name: string): string {
  const now = new URLSearchParams(location.hash.slice(1));
  const next = new URLSearchParams({ p: "note.list", item: name });
  const conversation = now.get("c");
  if (conversation) next.set("c", conversation);
  return `#${next.toString()}`;
}

function WikiLink({ inside }: { inside: string }) {
  const link = wikiTarget(inside);
  // A text file or a table would download rather than open: it shows where it comes from, without a link.
  if (link.kind === "file" && !/\.pdf$/i.test(link.name)) return <span className="md-wiki md-wiki-file" title={link.name}>{link.label}</span>;
  if (link.kind === "file") {
    const href = `/api/notes/file?name=${encodeURIComponent(link.name)}&from=${link.page ? `#page=${link.page}` : ""}`;
    return <a className="md-wiki md-wiki-file" href={href} target="_blank" rel="noreferrer noopener" title={link.name} onClick={(event) => event.stopPropagation()}>{link.label}</a>;
  }
  return <a className="md-wiki" href={pageHref(link.name)} title={link.name} onClick={(event) => { event.stopPropagation(); event.currentTarget.href = pageHref(link.name); }}>{link.label}</a>;
}

/** Text with the `[[...]]` in it as links. */
export function withWikiLinks(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(WIKI)) {
    if (match.index! > last) out.push(text.slice(last, match.index));
    out.push(<WikiLink key={match.index} inside={match[1]} />);
    last = match.index! + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
