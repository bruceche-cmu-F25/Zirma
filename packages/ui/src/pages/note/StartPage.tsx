/** An empty page of the user's (docs/design/notes-agent.md §3.3b #1): a faint line saying what can be done, a place to
 * drop files or a link, and the user's ways to start a page. What is dropped, chosen or clicked goes to the input
 * where Zirma is talked to, not into the page: Zirma writes the page from it (the notes module's drafting rule), and
 * the user's own words are typed in the page as ever. Typing a first word takes it away (the page is no longer empty). */
import { useRef, useState, type DragEvent } from "react";
import { t } from "../../i18n/index.ts";
import type { PageLine } from "../../shell/about.ts";
import { Icon } from "../../shell/icons.tsx";

export function StartPage({ starters, bring, onWrite, onLinks }: {
  starters: readonly string[];
  bring: PageLine["bring"];
  /** 「从链接里选」: links saved in Links put in this page (links-notes.md §2); absent without Links. */
  onLinks?(): void;
  /** The cursor into the page's words: the hint reads as the place to write, so pressing it starts writing. */
  onWrite(): void;
}) {
  const [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const takes = (event: DragEvent) => event.dataTransfer.types.includes("Files") || event.dataTransfer.types.includes("text/uri-list");
  return (
    <section className="nt-start" aria-label={t("notes.start.label")}>
      <button type="button" className="nt-start-hint" onClick={onWrite}>{t("notes.start.hint")}</button>
      <div className="nt-start-drop" data-over={over || undefined}
        onDragOver={(event) => { if (!takes(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setOver(true); }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
        onDrop={(event) => {
          if (!takes(event)) return;
          event.preventDefault();
          setOver(false);
          const files = [...event.dataTransfer.files];
          const link = files.length ? "" : event.dataTransfer.getData("text/uri-list").split(/\r?\n/).find((one) => /^https?:\/\//i.test(one.trim()))?.trim() ?? "";
          if (files.length) bring({ files }); else if (link) bring({ text: link });
        }}>
        <Icon name="clip" />
        <span>{t("notes.start.drop")}</span>
        <button type="button" className="nt-start-choose" onClick={() => pick.current?.click()}>{t("notes.start.choose")}</button>
        {onLinks && <button type="button" className="nt-start-choose nt-start-links" onClick={onLinks}><Icon name="link" />{t("notes.slash.links")}</button>}
        <input ref={pick} type="file" multiple hidden onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) bring({ files }); }} />
      </div>
      {starters.length > 0 && (
        <div className="nt-start-chips" role="group" aria-label={t("chips.label")}>
          {starters.map((text) => <button type="button" key={text} className="suggestion" onClick={() => bring({ text })}>{text}</button>)}
        </div>
      )}
    </section>
  );
}
