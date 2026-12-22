/** Tidying a page (docs/design/notes-zirma.md 2.2, 2.3): the one line at the top of a page that something was pasted
 * into, on its slip of paper (Slip.tsx).
 *
 * The line never does anything by itself. Pasted words land as they are; "Tidy into a note" is what hands the page to
 * the model, and until it is pressed nothing leaves this machine. While the model works the page can still be read
 * and changed; what it wrote can be looked at beside the original and taken back. */
import type { ReactNode } from "react";
import type { TidyState } from "@zirma/module-notes/types";
import { intlLocale, t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import type { FileInfo } from "./addresses.ts";
import { Slip } from "./Slip.tsx";

export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** What the line offers to tidy the page with: words pasted into an empty page (Z2), as it counts them; or, on a page
 * with words of the user's own (docs/design/notes-study.md 3.1), words `added` to it or a `file` put in it. */
export interface Pasted {
  chars: number;
  link: boolean;
  added?: string;
  file?: FileInfo & { name: string };
  /** The page has no words of the user's: the file is explained on it, not merged (notes-study.md 4.4). */
  explain?: boolean;
  /** The page's last tidying when this was offered (its id), if it had one: only a later one overtakes the offer. */
  after?: string | null;
}

const ADDRESS = /^https?:\/\/\S+$/i;

/** Whether pasted words are worth offering to tidy: five lines or more, three hundred characters or more, or nothing
 * but a web address. A sentence or two is just the user's line. */
export function worthTidying(text: string): Pasted | null {
  const said = text.trim();
  const chars = [...said].length;
  if (ADDRESS.test(said)) return { chars, link: true };
  const lines = said.split(/\r?\n/).filter((line) => line.trim()).length;
  return lines >= 5 || chars >= 300 ? { chars, link: false } : null;
}

export const count = (n: number) => n.toLocaleString(intlLocale());

/** What the line says, and what can be done from it. */
export type TidyLineProps =
  /** `onExplainNew`: a file put in a page with words of the user's can be explained on a page of its own instead. */
  | { kind: "offer"; pasted: Pasted; first: boolean; busy: boolean; onTidy(): void; onSkip(): void; onExplainNew?(): void }
  /** `explaining`: the file a page holding only it is being explained from (its name). */
  | { kind: "running"; merging?: boolean; explaining?: string; onStop(): void }
  | { kind: "done"; state: TidyState; onOriginal(): void; onUndo(): void; onClose(): void }
  | { kind: "held"; altered?: number; sourceProblem?: boolean; onLook(): void; onDecline(): void; onApply(): void }
  | { kind: "failed"; onAgain(): void; onClose(): void }
  | { kind: "made"; pasted: boolean; onUndo(): void; onClose(): void }
  /** An answer just put into the page (notes-agent.md §3.4): at the end or the cursor; merged in, or the whole page
   * tidied again, are a press away (both a tidying, which shows what it would change first where it touches the
   * user's words). */
  | { kind: "put"; added?: number; busy: boolean; onMerge?(): void; onRetidy(): void; onUndo(): void; onClose(): void }
  /** Zirma wrote the page from an empty one, asked in words (notes-agent.md §3.3): taking it back leaves it empty. */
  | { kind: "drafted"; onUndo(): void; onClose(): void }
  | { kind: "note"; text: string; onClose(): void }
  /** A page just made of a file dropped on the notes' home (notes-interaction.md §4.1): one press has Zirma make notes
   * of it (`act`, the first of the user's ways to start a page); not pressed, the file just stays. */
  | { kind: "keep"; act: string; onKeep(): void; onClose(): void }
  /** What Zirma found for the page, laid out on its card, which was closed undecided (notes-links-chats.md §5): looked
   * at again, or turned down. */
  | { kind: "found"; n: number; onLook(): void; onNone(): void };

export function TidyLine(props: TidyLineProps) {
  const close = (onClose: () => void) => <button type="button" className="nt-ib" onClick={onClose} aria-label={t("common.close")}><Icon name="close" /></button>;
  // `own`: the words are about what Zirma does or did, without its name (the slip's mark is its name).
  let said: ReactNode, acts: ReactNode, under: ReactNode = null, own = false;
  switch (props.kind) {
    case "offer": {
      const { file, added } = props.pasted;
      const merging = !!file || added !== undefined;
      said = file ? (file.kind === "pdf" ? t("notes.study.offerFile", { name: file.name, pages: count(file.pages) }) : t("notes.study.offerText", { name: file.name }))
        : props.pasted.link ? t("notes.tidy.offerLink") : t("notes.tidy.offer", { n: count(props.pasted.chars) });
      acts = <>
        <button type="button" className="nt-btn" onClick={props.onSkip}>{t("notes.tidy.skip")}</button>
        {file && !props.pasted.explain && props.onExplainNew && <button type="button" className="nt-btn" disabled={props.busy} onClick={props.onExplainNew}>{t("notes.study.explainNew")}</button>}
        <button type="button" className="nt-btn nt-pri" disabled={props.busy} onClick={props.onTidy}>{t(props.pasted.explain ? "notes.study.doExplain" : merging ? "notes.study.do" : "notes.tidy.do")}</button>
      </>;
      // Said once, before the first page ever goes to a model.
      if (props.first) under = <p className="nt-tidy-under"><span>{t(merging ? "notes.study.sends" : "notes.tidy.sends")}</span></p>;
      break;
    }
    case "running":
      own = true;
      said = props.explaining ? t("notes.study.explaining", { name: props.explaining }) : t(props.merging ? "notes.study.running" : "notes.tidy.running");
      acts = <button type="button" className="nt-btn" onClick={props.onStop}>{t("notes.tidy.stop")}</button>;
      break;
    case "done":
      own = true;
      said = !props.state.changed ? t("notes.tidy.same")
        : props.state.mode === "explain" && props.state.material ? t("notes.study.explained", { name: fileName(props.state.material) })
        : props.state.material && !props.state.own ? t("notes.study.made", { name: fileName(props.state.material) })
        : props.state.material ? t("notes.study.done", { name: fileName(props.state.material), n: count(props.state.own ?? 0) })
        : props.state.pasted ? t("notes.study.donePasted", { n: count(props.state.own ?? 0) })
        : t("notes.tidy.done");
      acts = <>
        {props.state.changed && props.state.entry && <button type="button" className="nt-btn" onClick={props.onOriginal}>{t("notes.tidy.original")}</button>}
        {props.state.changed && <button type="button" className="nt-btn" onClick={props.onUndo}>{t("notes.undo")}</button>}
        {close(props.onClose)}
      </>;
      break;
    case "held":
      said = props.altered ? t(props.sourceProblem ? "notes.study.unsourced" : "notes.study.altered", { n: count(props.altered) }) : t("notes.tidy.held");
      acts = <>
        <button type="button" className="nt-btn" onClick={props.onLook}>{t("notes.kept.look")}</button>
        <button type="button" className="nt-btn" onClick={props.onDecline}>{t("notes.sug.no")}</button>
        <button type="button" className="nt-btn nt-pri" onClick={props.onApply}>{t("notes.tidy.apply")}</button>
      </>;
      break;
    case "failed":
      said = t("notes.tidy.failed");
      acts = <><button type="button" className="nt-btn" onClick={props.onAgain}>{t("notes.tidy.again")}</button>{close(props.onClose)}</>;
      break;
    case "made":
      own = true;
      said = t(props.pasted ? "notes.tidy.made" : "notes.tidy.madeNew");
      acts = <><button type="button" className="nt-btn" onClick={props.onUndo}>{t("notes.undo")}</button>{close(props.onClose)}</>;
      break;
    case "drafted":
      own = true;
      said = t("notes.drafted");
      acts = <><button type="button" className="nt-btn" onClick={props.onUndo}>{t("notes.undo")}</button>{close(props.onClose)}</>;
      break;
    case "put":
      own = props.added === undefined;
      said = props.added === undefined ? t("notes.wrote") : t("notes.put.done", { n: count(props.added) });
      acts = <>
        {props.onMerge && <button type="button" className="nt-btn" disabled={props.busy} onClick={props.onMerge}>{t("notes.put.merge")}</button>}
        <button type="button" className="nt-btn" disabled={props.busy} onClick={props.onRetidy}>{t("notes.put.retidy")}</button>
        <button type="button" className="nt-btn" onClick={props.onUndo}>{t("notes.undo")}</button>
        {close(props.onClose)}
      </>;
      break;
    case "note":
      said = props.text;
      acts = close(props.onClose);
      break;
    case "found":
      own = true;
      said = t("notes.offer.waiting", { n: count(props.n) });
      acts = <><button type="button" className="nt-btn" onClick={props.onNone}>{t("notes.offer.none")}</button><button type="button" className="nt-btn nt-pri" onClick={props.onLook}>{t("notes.offer.look")}</button></>;
      break;
    case "keep":
      said = t("notes.drop.ask");
      acts = <><button type="button" className="nt-btn nt-pri" onClick={props.onKeep}>{props.act}</button>{close(props.onClose)}</>;
      break;
  }
  return (
    <Slip kind={props.kind} label={t("notes.tidy.label")} own={own} busy={props.kind === "running"} said={said} acts={acts}>{under}</Slip>
  );
}
