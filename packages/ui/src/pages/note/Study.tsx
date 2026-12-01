/** A page of the user's own notes with a file put in it (docs/design/notes-study.md 3): offering to tidy the page
 * with the file (or with long words pasted in), the bar that folds away the lines that came from a file, and the card
 * a line's `p.12` opens with the words of that page of the file. The tidying itself is Notes' (`tidyNow`), the same
 * press as "tidy into a note" with the file or the words named. */
import { useState } from "react";
import type { PageDetail } from "@zirma/module-notes/types";
import { useClient } from "../../client.tsx";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { fileUrl, type Attached } from "./embeds.ts";
import type { FileInfo } from "./addresses.ts";
import { count, worthTidying, type Pasted } from "./Tidy.tsx";
import { countText, fileTarget } from "./study.ts";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export interface SlidePage { name: string; path: string; page: number; row?: number; pages: number; text: string | null }

export function useStudy({ detail, offer, tidyWith, setNote, failed }: {
  detail: PageDetail | null;
  /** Offers to tidy a page with something (the line at its top), or takes the offer back. */
  offer(page: string, pasted: Pasted | null): void;
  /** Tidies the open page with this file now (the user pressed the file's own button). */
  tidyWith(pasted: Pasted): void;
  /** A line the page says once (a file that cannot be read). */
  setNote(note: { page: string; text: string } | null): void;
  /** A request that failed, told the way the page tells failures. */
  failed(error: unknown): void;
}) {
  const api = useClient();
  const [slide, setSlide] = useState<SlidePage | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);

  /** What the home node knows of a file a page links, by its name as the page has it. */
  const fileInfo = async (name: string, from: string): Promise<FileInfo | null> => {
    try {
      const found = await api.query<FileInfo | { error: string }>("note.file", { name, from });
      return "error" in found ? null : found;
    } catch (error) { failed(error); return null; }
  };
  /** A file that cannot be tidied with says why, once, on the page. */
  const sayWhy = (page: string, file: FileInfo) => setNote({ page, text: t(file.state === "scan" ? "notes.study.scan" : "notes.study.unreadable", { name: nameOf(file.path) }) });

  return {
    slide, closeSlide: () => setSlide(null), onlyMine, setOnlyMine,
    /** A page Zirma explained, explained again from its file with the rules as they are now. */
    async again() {
      const name = detail ? explainedFrom(detail.text) : null;
      if (!detail || !name) return;
      const file = await fileInfo(name, detail.id);
      if (!file) return;
      if (file.state !== "read") { sayWhy(detail.id, file); return; }
      tidyWith({ chars: 0, link: false, file: { ...file, name: nameOf(file.path) }, explain: true, again: true });
    },
    /** Long words pasted into a page with words of its own: they may be merged in. */
    onAdded(text: string) {
      if (!detail) return;
      const worth = worthTidying(text);
      if (worth && !worth.link) offer(detail.id, { ...worth, added: text });
    },
    /** Files put in the page: the last PDF or text file among them may be merged in; one that cannot be read says so. */
    onFiled(kept: Attached[]) {
      if (!detail) return;
      const last = kept.findLast((one) => one.file);
      if (!last?.file) return;
      // A page with no words of the user's yet: the file is explained on it (notes-study.md 4.4).
      if (last.file.state === "read") offer(detail.id, { chars: 0, link: false, file: { ...last.file, name: nameOf(last.file.path) }, explain: countText(detail.text).mine === 0 });
      else if (last.file.state !== "unread") sayWhy(detail.id, last.file);
    },
    /** The file's own button: tidy the page with it now. */
    async tidyWith(name: string) {
      if (!detail) return;
      const file = await fileInfo(name, detail.id);
      if (!file) return;
      if (file.state !== "read" && file.state !== "unread") { sayWhy(detail.id, file); return; }
      tidyWith({ chars: 0, link: false, file: { ...file, name: nameOf(file.path) } });
    },
    /** A line's `p.12`: the words of that page of the file, in a card. */
    async onSource(target: string) {
      const said = fileTarget(target);
      if (!detail || !said) return;
      const file = await fileInfo(said.name, detail.id);
      if (!file) return;
      const page = said.page ?? 1;
      let text: string | null;
      try { text = (await api.query<{ text: string | null }>("note.file_page", { path: file.path, ...(said.row ? { row: said.row } : { page }) })).text; } catch (error) { failed(error); return; }
      setSlide({ name: nameOf(file.path), path: file.path, page, ...(said.row ? { row: said.row } : {}), pages: file.pages, text });
    },
  };
}

/** Over a page with lines from files: how many are the user's, and a switch that folds the others away. */
/** A page Zirma explained from a file, with nothing of the user's on it but headings: the file it holds, by name. */
export function explainedFrom(text: string): string | null {
  if (!/^>\s*\[!explain\]/m.test(text) || countText(text).mine > 0) return null;
  return /!\[\[([^\]|#\n]+\.(?:pdf|txt|csv))/i.exec(text)?.[1].trim() ?? null;
}

/** The bar over a page with lines from a file. On a page the user wrote, a switch that folds those lines away and how
 * many are whose. On a page Zirma explained (nothing of the user's on it), neither means anything: it says where the
 * page came from instead, and offers to explain it again the way the user explains things now. */
export function StudyBar({ text, onlyMine, onToggle, busy, onAgain, onRules }: { text: string; onlyMine: boolean; onToggle(): void; busy: boolean; onAgain(): void; onRules(): void }) {
  const { mine, from } = countText(text);
  const explained = explainedFrom(text);
  if (explained) return (
    <div className="nt-study nt-explained">
      <span>{t("notes.study.explainedFrom", { name: explained.split("/").pop()! })}</span>
      <button type="button" className="nt-btn" disabled={busy} onClick={onAgain}>{t("notes.study.again")}</button>
      <button type="button" className="nt-link" onClick={onRules}>{t("notes.study.explainRules")}</button>
    </div>
  );
  if (!from) return null;
  return (
    <div className="nt-study">
      <button type="button" className="nt-switch" role="switch" aria-checked={onlyMine} onClick={onToggle}><i />{t("notes.study.onlyMine")}</button>
      <span>{t("notes.study.counts", { mine: count(mine), from: count(from) })}</span>
    </div>
  );
}

/** The card a line's `p.12` opens: the words read from that page of the file, and the file itself at that page. */
export function SlideCard({ slide, page, onClose }: { slide: SlidePage; page: string; onClose(): void }) {
  const href = `${fileUrl(slide.path, page)}${/\.pdf$/i.test(slide.path) ? `#page=${slide.page}` : ""}`;
  const where = slide.row ? t("notes.study.row", { name: slide.name, row: slide.row }) : /\.pdf$/i.test(slide.path) ? t("notes.study.slide", { name: slide.name, page: slide.page }) : slide.name;
  return (
    <Pop onClose={onClose}>
      <div className="ev-edit nt-slide" role="dialog" aria-label={where}>
        <div className="nt-slide-head">
          <b>{where}</b>
          <button type="button" className="nt-ib" onClick={onClose} aria-label={t("common.close")}><Icon name="close" /></button>
        </div>
        <p className="nt-slide-note">{t("notes.study.slideNote")}</p>
        <div className="nt-slide-text">{slide.text?.trim() || t("notes.study.slideNone")}</div>
        <div className="nt-slide-foot">
          <a className="nt-btn" href={href} target="_blank" rel="noopener noreferrer">{t("notes.study.openPdf")}</a>
        </div>
      </div>
    </Pop>
  );
}
