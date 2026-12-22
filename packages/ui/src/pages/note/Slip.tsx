/** The slip of paper at the top of a page (docs/design/notes-zirma.md 2.2): one small thing said about the page, and
 * what can be done about it. As wide as its words, so that the page under it stays the main thing. What Zirma did to
 * the page (Tidy.tsx), a batch of files (Batch.tsx) and a conversation being saved (Connect.tsx) all say it here. */
import type { ReactNode } from "react";
import { getAssistant } from "../../i18n/index.ts";
import { ZirmaMark } from "../../shell/icons.tsx";
import "./tidy.css";

export function Slip({ kind, label, own, busy, said, acts, children }: {
  /** Which of its states it is in (`data-kind`). */
  kind: string;
  /** What the slip is about, for a screen reader. */
  label: string;
  /** The words tell what Zirma does or did and leave its name out: the mark stands for it, and is read out as it. */
  own?: boolean;
  /** Under way: a light goes round the mark. */
  busy?: boolean;
  said: ReactNode;
  /** Its buttons, `.nt-btn` and `.nt-ib`. */
  acts?: ReactNode;
  /** More under the words: a note in small print, how far a batch is, its files. */
  children?: ReactNode;
}) {
  return (
    <div className="nt-tidy" role="group" aria-label={label} data-kind={kind}>
      <ZirmaMark busy={busy} label={own ? getAssistant() : undefined} />
      <div className="nt-tidy-line">
        <p className="nt-tidy-said">{busy ? <span role="status">{said}</span> : said}</p>
        <div className="nt-tidy-acts">{acts}</div>
      </div>
      {children}
    </div>
  );
}
