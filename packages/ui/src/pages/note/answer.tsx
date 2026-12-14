/** What selecting words in a note offers besides formatting (docs/design/notes-zirma.md 2.6): explain them, translate
 * them, or ask about them, and the answer under the words, in the page, where the eyes already are. While the answer
 * is open the words stay in the bar under the page, so what is written next goes on with the same conversation about
 * the same words; new words start a new one. A translation can take the words' place or sit under them, by the user's
 * click (⌘Z, and the toast, take it back). The card is drawn by the editor as a widget (ask.ts `askedPlugin`), so it
 * is never in the file. */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Proposal, Run } from "@zirma/protocol";
import type { PageDetail } from "@zirma/module-notes/types";
import { getLocale, t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { useTell } from "../../shell/Tell.tsx";
import type { About, PageLine } from "../../shell/about.ts";
import { Markdown } from "../../markdown/Markdown.tsx";
import { useLiveText } from "../../live.ts";
import { translateTo, type AskKind, type Selected } from "./ask.ts";
import type { EditorHandle } from "./NoteEditor.tsx";
import { copyText } from "../../shell/CopyButton.tsx";

/** What a question about words on this page puts in the bar starts with (Notes' `askingHere` looks for it). */
export const ASKED = "note:ask:";
/** Turns shown in the card; earlier ones are one line, and the whole conversation is in the panel. */
const SHOWN = 3;
const BUSY = new Set<Run["state"]>(["queued", "running", "cancelling"]);

type Language = "zh" | "en";
const languageName = (language: Language) => t(language === "zh" ? "notes.lang.zh" : "notes.lang.en");

/** One answer open under words in the page. */
interface Answer {
  /** Which one: a new question about other words is another. */
  n: number;
  page: string;
  kind: AskKind;
  /** Where the newest translation went. */
  to: Language | null;
  /** How the words are named to Zirma ("2 lines of “V60 recipe”"), and in the bar. */
  title: string;
  label: string;
  /** The words as the file had them, and as they read, when asked: a translation takes their place only while they
   * still read so. */
  source: string;
  plain: string;
  /** The turns of its conversation, in order. */
  runs: string[];
}

export function useAnswer({ line, detail, editor, runs, proposals }: {
  line: PageLine | undefined;
  detail: PageDetail | null;
  editor: RefObject<EditorHandle | null>;
  runs: readonly Run[] | undefined;
  proposals: readonly Proposal[] | undefined;
}) {
  const tell = useTell();
  const [answer, setAnswer] = useState<Answer | null>(null);
  /** Edits to the page since: the card says when the words no longer read as they did. */
  const [, setEdits] = useState(0);
  const latest = useRef({ answer, runs, line });
  latest.current = { answer, runs, line };
  const count = useRef(0);
  // The card's place in the editor: one element per answer, which the editor draws under the words.
  // biome-ignore lint/correctness/useExhaustiveDependencies: one host element per answer (its number)
  const host = useMemo(() => {
    if (!answer) return null;
    const element = document.createElement("div");
    element.className = "nt-answer-host";
    element.contentEditable = "false";
    return element;
  }, [answer?.n]);

  const conversationOf = (a: Answer) => (a.runs[0] ? latest.current.runs?.find((run) => run.id === a.runs[0])?.conversationId : undefined);

  /** Asks: the first turn of a new conversation, then the next turns of it. Each carries the words as they read now. */
  const send = async (a: Answer, words: string, action?: { kind: "explain" } | { kind: "translate"; to: Language }) => {
    const page = latest.current.line;
    if (!page) return;
    // The page as it is now: what was typed is saved before the question goes, so what Zirma reads is what is shown.
    await editor.current?.flush();
    const text = editor.current?.askedSource() ?? a.source;
    // A turn whose conversation is not known yet goes where the bar's words go (the open one, this one by then).
    const conversation = a.runs.length ? conversationOf(a) : null;
    const id = await page.ask(words, { id: a.page, title: a.title, text, ...(action ? { action: action.kind, ...(action.kind === "translate" ? { to: action.to } : {}) } : {}) }, { conversation });
    setAnswer((now) => (now?.n === a.n ? { ...now, runs: [...now.runs, id], ...(action?.kind === "translate" ? { to: action.to } : {}) } : now));
  };

  /** The words in the bar while their answer is open: what is written there goes on with it. A fresh key puts the
   * cursor there again (Follow up); `key` keeps it where it is (new likely words once answered). */
  const attach = (a: Answer, key?: string) => {
    const asked = a.runs.length > 0;
    const about: About = {
      key: key ?? `${ASKED}${a.page}:${a.n}:${++count.current}`,
      label: a.label,
      placeholder: t(asked ? "notes.ask.more" : "notes.ask.placeholder"),
      chips: asked ? [t("notes.ask.chip.simpler"), t("notes.ask.chip.example"), t("notes.ask.chip.why")] : [t("notes.ask.chip.short"), t("notes.ask.chip.rephrase"), t("notes.ask.chip.bullets")],
      stays: true,
      send: async (words) => {
        const now = latest.current.answer;
        if (now?.n === a.n) await send(now, words);
      },
    };
    latest.current.line?.attach(about);
  };

  const close = () => {
    setAnswer(null);
    const page = latest.current.line;
    if (page?.about?.startsWith(ASKED)) page.attach(null);
  };

  /** Explain, translate or ask about the selected words (the bar over them, ⌘J). */
  const ask = (picked: Selected, kind: AskKind) => {
    if (!line || !detail || detail.zirma) return;
    const name = detail.title;
    const about = (title: string) => t(picked.lines === 1 ? "notes.ask.about.one" : "notes.ask.about", { title, n: picked.lines });
    const a: Answer = {
      n: ++count.current, page: detail.id, kind, to: kind === "translate" ? translateTo(picked.text, getLocale()) : null,
      title: about(name).slice(0, 200), label: about(name.length > 18 ? `${name.slice(0, 17)}…` : name),
      source: picked.text, plain: editor.current?.askedText() ?? "", runs: [],
    };
    setAnswer(a);
    latest.current.answer = a;
    attach(a);
    const asked = kind === "explain" ? send(a, t("notes.goal.explain"), { kind })
      : kind === "translate" ? send(a, t("notes.goal.translate", { lang: languageName(a.to!) }), { kind, to: a.to! }) : null;
    asked?.catch((reason: unknown) => { tell.failed(reason); close(); });
  };

  // After the first answer, the likely words in the bar are follow-ups (the cursor stays where it is: maybe the page).
  const first = answer ? answer.runs.length > 0 : false;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the first answer arrives; the rest is read from `latest`
  useEffect(() => {
    const a = latest.current.answer, key = latest.current.line?.about;
    if (a && first && key?.startsWith(`${ASKED}${a.page}:${a.n}:`)) attach(a, key);
  }, [first]);

  // Asked nothing yet and taken out of the bar (Escape, ×): there is nothing to show under the words.
  const inBar = !!answer && !!line?.about?.startsWith(`${ASKED}${answer.page}:${answer.n}:`);
  const unasked = !!answer && !answer.runs.length && answer.kind === "ask";
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes when this turns true, on the answer as it is then
  useEffect(() => { if (unasked && !inBar) close(); }, [unasked, inBar]);

  // The card shows its turns' answers: the card over the bar stays down for them.
  const shown = answer?.runs.join(" ") ?? "";
  // (By this page's own name for itself: on a desk two pages are out, and each says which turns it shows.)
  const part = useId();
  useEffect(() => { line?.show(shown ? shown.split(" ") : [], part); }, [shown, line?.show, part]);
  useEffect(() => () => latest.current.line?.show([], part), [part]);

  // Another page: the answer was about words on the one left.
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes when the page changes, on the answer as it is then
  useEffect(() => { if (latest.current.answer && latest.current.answer.page !== detail?.id) close(); }, [detail?.id]);

  // A change it proposed to the words shows where they are (Z3), with its reason: the card has nothing more to say.
  const proposed = !!answer && (proposals ?? []).some((proposal) => proposal.runId && answer.runs.includes(proposal.runId));
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes when this turns true, on the answer as it is then
  useEffect(() => { if (proposed) close(); }, [proposed]);

  const turns = useMemo(() => (answer?.runs ?? []).map((id) => (runs ?? []).find((run) => run.id === id)).filter((run): run is Run => !!run), [answer?.runs, runs]);
  const last = turns.at(-1);
  const reply = last?.state === "completed" ? last.outcome?.reply?.trim() ?? "" : "";

  /** The newest answer put in the page: in the words' place, or under them (a kept answer as quote lines). */
  const put = (where: "replace" | "after", quote = false) => {
    if (!reply || !editor.current?.putAsked(reply, where, quote)) { tell.say({ text: t("notes.answer.changed") }); return; }
    close();
    const handle = editor.current;
    tell.say({ text: t(where === "replace" ? "notes.answer.replaced" : quote ? "notes.answer.kept" : "notes.answer.inserted"), undo: () => handle?.undo() });
  };

  const stale = !!answer && answer.kind === "translate" && editor.current?.askedText() !== answer.plain;
  const conversation = answer ? conversationOf(answer) : undefined;
  const card: ReactNode = answer && host ? createPortal(
    <AnswerCard answer={answer} turns={turns} reply={reply} stale={stale} onClose={close}
      onChat={conversation ? () => line?.open(conversation) : undefined}
      onFollow={() => attach(answer)}
      onKeep={() => put("after", true)}
      onReplace={() => put("replace")}
      onBelow={() => put("after")}
      onCopy={() => { void copyText(reply).then((done) => tell.say({ text: t(done === "copied" ? "notes.answer.copied" : "conv.copyManually") })); }}
      onSwitch={() => {
        const to: Language = answer.to === "zh" ? "en" : "zh";
        send(answer, t("notes.goal.translate", { lang: languageName(to) }), { kind: "translate", to }).catch((reason: unknown) => tell.failed(reason));
      }} />, host) : null;

  return {
    /** Explain, translate or ask about selected words. */
    ask,
    /** Where the editor draws the card, and the card itself, to render with the page. */
    host, card,
    /** Whether an answer is open: its words stay marked. */
    open: !!answer,
    /** Lets the answer go (Escape in the page). */
    close,
    /** The page was edited: the card checks whether its words still read as they did. */
    edited: () => {
      const a = latest.current.answer;
      if (!a) return;
      // The words were deleted: there is nothing left to show the answer under.
      if (editor.current?.askedText() == null) close();
      else if (a.kind === "translate") setEdits((n) => n + 1);
    },
  };
}

function Turn({ run, question }: { run: Run; question: boolean }) {
  const busy = BUSY.has(run.state);
  const live = useLiveText(run.id, busy);
  const waiting = !!run.request || run.state === "waiting_input" || run.state === "waiting_permission";
  const text = run.state === "completed" ? run.outcome?.reply ?? "" : live ?? "";
  return (
    <div className="nt-answer-turn">
      {question && <p className="nt-answer-q">{run.goal}</p>}
      {waiting ? <p className="nt-answer-note">{t("notes.answer.asksYou")}</p>
        : run.state === "failed" || run.state === "cancelled" || run.state === "interrupted" ? <p className="nt-answer-note">{t("notes.answer.failed")}</p>
          : text ? <Markdown className={`nt-answer-text${busy ? " live" : ""}`} text={text} />
            : <p className="nt-answer-note nt-answer-wait" aria-label={t("notes.answer.writing")}><span /><span /><span /></p>}
    </div>
  );
}

function AnswerCard({ answer, turns, reply, stale, onClose, onChat, onFollow, onKeep, onReplace, onBelow, onCopy, onSwitch }: {
  answer: Answer; turns: readonly Run[]; reply: string; stale: boolean;
  onClose(): void; onChat?: () => void; onFollow(): void; onKeep(): void; onReplace(): void; onBelow(): void; onCopy(): void; onSwitch(): void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const shown = turns.slice(-SHOWN);
  const earlier = turns.length - shown.length;
  const last = turns.at(-1);
  const writing = !!last && BUSY.has(last.state);
  // A long answer scrolls inside the card, following its end as it is written.
  useEffect(() => { const element = body.current; if (element) element.scrollTop = element.scrollHeight; });
  const head = answer.kind === "translate" && answer.to ? languageName(answer.to) : t(answer.kind === "explain" ? "notes.answer.explain" : "notes.answer.ask");
  const other: Language = answer.to === "zh" ? "en" : "zh";
  return (
    <div className="nt-answer" role="group" aria-label={head} data-kind={answer.kind}
      // The cursor stays where it is (in the bar, after Follow up): the buttons act on the words, not the field.
      onMouseDown={(event) => { if ((event.target as HTMLElement).closest("button")) event.preventDefault(); }}>
      <div className="nt-answer-head">
        <Icon name="zirma" />
        <b>{head}</b>
        {writing && <span>{t("notes.answer.writing")}</span>}
        <button type="button" className="nt-answer-x" onClick={onClose} aria-label={t("notes.answer.close")} title={t("notes.answer.close")}><Icon name="close" /></button>
      </div>
      <div className="nt-answer-body" ref={body}>
        {earlier > 0 && <button type="button" className="nt-answer-fold" onClick={onChat} disabled={!onChat}>{t("notes.answer.earlier", { n: earlier })}</button>}
        {shown.map((run) => <Turn key={run.id} run={run} question={answer.kind === "ask" || turns.indexOf(run) > 0} />)}
        {!turns.length && <p className="nt-answer-note">{answer.kind === "ask" ? t("notes.answer.empty") : t("notes.answer.writing")}</p>}
      </div>
      {reply && !writing && (answer.kind === "translate" ? (
        <div className="nt-answer-acts">
          {stale && <span className="nt-answer-stale">{t("notes.answer.stale")}</span>}
          <button type="button" className="nt-btn nt-ghost" onClick={onSwitch}>{t("notes.answer.switch", { lang: languageName(other) })}</button>
          <button type="button" className="nt-btn" onClick={onCopy}>{t("notes.answer.copy")}</button>
          <button type="button" className="nt-btn" onClick={onBelow}>{t("notes.answer.below")}</button>
          <button type="button" className="nt-btn nt-pri" onClick={onReplace} disabled={stale}>{t("notes.answer.replace")}</button>
        </div>
      ) : (
        <div className="nt-answer-acts">
          {onChat && <button type="button" className="nt-btn nt-ghost" onClick={onChat}>{t("notes.answer.chat")}</button>}
          <span className="nt-answer-gap" />
          <button type="button" className="nt-btn" onClick={onKeep}>{t("notes.answer.keep")}</button>
          <button type="button" className="nt-btn nt-pri" onClick={onFollow}>{t("notes.answer.follow")}</button>
        </div>
      ))}
    </div>
  );
}
