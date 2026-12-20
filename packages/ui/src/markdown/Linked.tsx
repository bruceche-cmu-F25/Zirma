import { createContext, Fragment, useContext, type ReactNode } from "react";
import { linkParts, otherSite, wordedLinkParts } from "@zirma/words/links";
import "./links.css";

/** Where the page these links are drawn on opens a web address itself (a long-term thing's Desk: beside the page in
 * use, desk.md v0.8 §15.2). It says whether it took the address; one it does not take, and every link where no page
 * gives one, opens as a link does. A click with a modifier key is always the browser's. */
export const OpenWebContext = createContext<((url: string) => boolean) | null>(null);

/** A link that leads outside Zirma, drawn so it reads as one. It opens in a new tab; in the Mac app, in the
 * user's browser; on a page that opens web addresses itself (`OpenWebContext`), there. A click on it is not also a
 * click on the row or card it stands in. */
export function OutLink({ href, children, className, label, title }: { href: string; children: ReactNode; className?: string; label?: string; title?: string }) {
  const openWeb = useContext(OpenWebContext);
  return (
    <a className={className ? `${className} text-link` : "text-link"} aria-label={label} title={title ?? label} href={href} target="_blank" rel="noreferrer noopener"
      onClick={(event) => {
        event.stopPropagation();
        if (openWeb && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && openWeb(href)) event.preventDefault();
      }}>
      {children}
    </a>
  );
}

/** Text as it was written, with the web addresses in it as links. `worded`: a link written `[words](address)` shows
 * its words (mail text keeps links that way). */
export function Linked({ text, worded = false }: { text: string; worded?: boolean }) {
  if (!worded) return <>{linkParts(text).map((part, index) => (typeof part === "string" ? part : <OutLink key={index} href={part.url}>{part.text}</OutLink>))}</>;
  // A link drawn by its words says on hover where it goes, and next to the words when they name another site.
  return <>{wordedLinkParts(text).map((part, index) => {
    if (typeof part === "string") return part;
    const other = otherSite(part.text, part.url);
    return <Fragment key={index}>
      <OutLink href={part.url} title={part.url.length > 200 ? `${part.url.slice(0, 200)}…` : part.url}>{part.text}</OutLink>
      {other && <span className="link-site"> ({other})</span>}
    </Fragment>;
  })}</>;
}
