import type { ReactNode } from "react";
import { linkParts, wordedLinkParts } from "@zirma/words/links";
import "./links.css";

/** A link that leads outside Zirma, drawn so it reads as one. It opens in a new tab; in the Mac app, in the
 * user's browser. A click on it is not also a click on the row or card it stands in. */
export function OutLink({ href, children, className, label }: { href: string; children: ReactNode; className?: string; label?: string }) {
  return (
    <a className={className ? `${className} text-link` : "text-link"} aria-label={label} title={label} href={href} target="_blank" rel="noreferrer noopener" onClick={(event) => event.stopPropagation()}>
      {children}
    </a>
  );
}

/** Text as it was written, with the web addresses in it as links. `worded`: a link written `[words](address)` shows
 * its words (mail text keeps links that way). */
export function Linked({ text, worded = false }: { text: string; worded?: boolean }) {
  return <>{(worded ? wordedLinkParts(text) : linkParts(text)).map((part, index) => (typeof part === "string" ? part : <OutLink key={index} href={part.url}>{part.text}</OutLink>))}</>;
}
