import { Fragment, type ReactNode } from "react";
import { linkParts, otherSite, wordedLinkParts } from "@zirma/words/links";
import "./links.css";

/** A link that leads outside Zirma, drawn so it reads as one. It opens in a new tab; in the Mac app, in the
 * user's browser. A click on it is not also a click on the row or card it stands in. */
export function OutLink({ href, children, className, label, title }: { href: string; children: ReactNode; className?: string; label?: string; title?: string }) {
  return (
    <a className={className ? `${className} text-link` : "text-link"} aria-label={label} title={title ?? label} href={href} target="_blank" rel="noreferrer noopener" onClick={(event) => event.stopPropagation()}>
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
