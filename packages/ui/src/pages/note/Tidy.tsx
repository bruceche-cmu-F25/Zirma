/** Tidying a page (docs/design/notes-zirma.md 2.2, 2.3): the one line at the top of a page that something was pasted
 * into, and the text that says how the assistant should shape a page.
 *
 * The line never does anything by itself. Pasted words land as they are; "Tidy into a note" is what hands the page to
 * the model, and until it is pressed nothing leaves this machine. While the model works the page can still be read
 * and changed; what it wrote can be looked at beside the original and taken back. */
import { useEffect, useState, type ReactNode } from "react";
import type { TidyState } from "@zirma/module-notes/types";
import { useClient } from "../../client.tsx";
import { intlLocale, t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import "./tidy.css";
import { useProblem } from "../../shell/Problem.tsx";
import type { FileInfo } from "./addresses.ts";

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
  /** Explain it again, with the rules as they are now: a page Zirma explained before. */
  again?: boolean;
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
  | { kind: "offer"; pasted: Pasted; first: boolean; busy: boolean; onTidy(): void; onSkip(): void; onRules(kind: "tidy" | "explain"): void; onExplainNew?(): void }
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
  | { kind: "note"; text: string; onClose(): void };

export function TidyLine(props: TidyLineProps) {
  const close = (onClose: () => void) => <button type="button" className="nt-ib" onClick={onClose} aria-label={t("common.close")}><Icon name="close" /></button>;
  let said: ReactNode, acts: ReactNode, under: ReactNode = null;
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
      // Said once, before the first page ever goes to a model; the rules are always a click away.
      under = <p className="nt-tidy-under">{props.first && <span>{t(merging ? "notes.study.sends" : "notes.tidy.sends")}</span>}<button type="button" onClick={() => props.onRules(props.pasted.explain ? "explain" : "tidy")}>{t(props.pasted.explain ? "notes.study.explainRules" : "notes.rules.title")}</button></p>;
      break;
    }
    case "running":
      said = <span className="nt-tidy-busy" role="status">{props.explaining ? t("notes.study.explaining", { name: props.explaining }) : t(props.merging ? "notes.study.running" : "notes.tidy.running")}</span>;
      acts = <button type="button" className="nt-btn" onClick={props.onStop}>{t("notes.tidy.stop")}</button>;
      break;
    case "done":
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
      said = t(props.pasted ? "notes.tidy.made" : "notes.tidy.madeNew");
      acts = <><button type="button" className="nt-btn" onClick={props.onUndo}>{t("notes.undo")}</button>{close(props.onClose)}</>;
      break;
    case "drafted":
      said = t("notes.drafted");
      acts = <><button type="button" className="nt-btn" onClick={props.onUndo}>{t("notes.undo")}</button>{close(props.onClose)}</>;
      break;
    case "put":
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
  }
  return (
    <div className="nt-tidy" role="group" aria-label={t("notes.tidy.label")} data-kind={props.kind}>
      <Icon name="zirma" />
      <p className="nt-tidy-said">{said}</p>
      <div className="nt-tidy-acts">{acts}</div>
      {under}
    </div>
  );
}

interface Rules { text: string; sample: string; custom: boolean }

/** How the assistant shapes a page when it tidies one, or (`explain`) how it explains a file (notes-study.md 4.4):
 * the user's own words, with a sample to go back to. Shown in the notes' settings and, from the line on a page, in a
 * pop-up. */
/** The rules as the home node answers them: tidying's at the top, explaining's, and the ways to start a page. */
interface AllRules extends Rules { explain: Rules; starters: { list: string[]; sample: string[]; custom: boolean } }

/** One kind of the user's words, as the text the sheet edits: the ways to start a page are one a line. */
function rulesOf(found: AllRules, kind: "tidy" | "explain" | "starters"): Rules {
  if (kind === "starters") return { text: found.starters.list.join("\n"), sample: found.starters.sample.join("\n"), custom: found.starters.custom };
  return kind === "explain" ? found.explain : found;
}

export function TidyRules({ id = "notes-rules", plain = "nt-btn", primary = "nt-btn nt-pri", kind = "tidy" }: {
  id?: string;
  /** `starters`: the ways to start a page offered on an empty page and above the input (notes-agent.md §3.3b). */
  kind?: "tidy" | "explain" | "starters";
  /** The buttons' classes, for where it is shown (the notes page's own, or the settings'). */
  plain?: string; primary?: string;
}) {
  const api = useClient();
  const [rules, setRules] = useState<Rules | null>(null);
  const [draft, setDraft] = useState("");
  const [said, setSaid] = useProblem();
  const [readFailed, setReadFailed] = useState<unknown>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    api.query<AllRules>("note.rules", {}).then((found) => {
      if (!live) return;
      const mine = rulesOf(found, kind);
      setRules(mine); setDraft(mine.text); setReadFailed(null);
    }, (error: unknown) => { if (live) setReadFailed(error); });
    return () => { live = false; };
  }, [api, tries, kind]);
  const save = async (tidy: string | null) => {
    setSaid(null);
    try {
      const said = kind === "starters" ? { starters: tidy === null ? null : tidy.split("\n") } : kind === "explain" ? { explain: tidy } : { tidy };
      const answer = (await api.op("note.rules", said)).result as AllRules;
      const next = rulesOf(answer, kind);
      setRules(next);
      setDraft(next.text);
      setSaid(t(tidy === null ? "notes.rules.restored" : "notes.rules.saved"));
    } catch (reason) { setSaid(reason); }
  };
  if (!rules) return readFailed ? <ReadFailed error={readFailed} retry={() => setTries((n) => n + 1)} /> : null;
  const changed = draft.trim() !== rules.text.trim();
  return (
    <div className="nt-rules">
      <label htmlFor={id}>{t(kind === "starters" ? "notes.starters.title" : kind === "explain" ? "notes.study.explainRules" : "notes.rules.title")}</label>
      <textarea id={id} value={draft} rows={kind === "starters" ? 5 : 10} maxLength={4000} spellCheck={false} onChange={(event) => { setDraft(event.target.value); setSaid(null); }} />
      <div className="nt-rules-foot">
        <p aria-live="polite">{said ?? t(kind === "starters" ? "notes.starters.note" : kind === "explain" ? "notes.study.explainNote" : "notes.rules.note")}</p>
        {(rules.custom || changed) && <button type="button" className={plain} onClick={() => void save(null)}>{t("notes.rules.restore")}</button>}
        {/* No phrases at all is a choice too; rules need words. */}
        <button type="button" className={primary} disabled={!changed || (kind !== "starters" && !draft.trim())} onClick={() => void save(draft)}>{t("settings.save")}</button>
      </div>
    </div>
  );
}
