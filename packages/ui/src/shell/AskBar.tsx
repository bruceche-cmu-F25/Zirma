/** Where you talk to Zirma while its panel is closed, and where you search: one line under the page, with Zirma's
 * figure in it. The page's own controls are at its top; Zirma is at its foot, as it is on a phone and in the panel.
 * What it answers comes out of the bar as a card about the newest turn only, and what it changed shows on the page
 * itself. A conversation that grows is opened in the panel from the card. On a phone the bar takes the place of the
 * dock's tabs, and the dock's figure stays where it is.
 *
 * Words that name a page, a command or a conversation list those above the bar, and Enter goes to the page or
 * command they name; anything else Enter says to Zirma. Searching everything (todos, events, mail too) is ⌘K's
 * panel (shell/Palette.tsx); ⌘J and `/` come here.
 *
 * And it is where words about one thing on the page are written (shell/about.ts): a mail to answer, a draft to
 * change. The thing sits in the bar before the field, the words go to it, and what comes of them shows on the page
 * where the thing is, so the card stays down for that turn unless it has something the page cannot show.
 *
 * And a line that plainly says something to put down, with its day or its hour ("周五前交报告", "明天下午3点开会"),
 * is read as it is typed (shell/read.ts): what it will become shows above the bar, and Enter puts it on the todo
 * list or in the calendar at once, with a way to take it back. Nothing is asked and nothing answers. The row under
 * it still sends the same words to Zirma.
 *
 * A page may take plain words itself instead (PageLine.placeAsk `take`: the todo page puts a line down as a todo at
 * once, as typed, and Zirma makes it right after, docs/design/one-line.md 2.2). There nothing is read while typing:
 * Enter puts the words down and clears the bar for the next line.
 *
 * The bar is a row of the page, not something floating over it, so nothing on the page is ever under it. Only the
 * card, the suggestions and what was found sit over the page, and only for a while.
 *
 * A page may put the bar in a place of its own and say what a question there is about (PageLine.placeAsk: on a goal's
 * desk it is the foot of the sheet in use, workbench.md §16.17 5); it is the same bar, drawn there. A page that shows
 * its conversations itself (PageLine.holdTalks) takes the answer there, and the card stays down for it.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import type { CoreEvent, Proposal, Run, StateResponse } from "@zirma/protocol";
import { newRequestId } from "../api.ts";
import { useClient } from "../client.tsx";
import { Request } from "../conversation/Request.tsx";
import type { FigureState } from "../entity/tesseract.js";
import { useLiveDoing, useLiveText } from "../live.ts";
import { t } from "../i18n/index.ts";
import { outcomeText } from "./inbox.ts";
import { ConversationReply } from "../conversation/ConversationReply.tsx";
import { Markdown } from "../markdown/Markdown.tsx";
import { describeReceipt, listedReceipts, memoryReceipt } from "../conversation/receipts.ts";
import { KeptReceipt } from "../conversation/KeptReceipt.tsx";
import { RunFailure } from "../conversation/RunFailure.tsx";
import { doingLabel } from "../conversation/turnFacts.ts";
import { StopRun, stoppableRun } from "../conversation/StopRun.tsx";
import { MicButton } from "../voice/MicButton.tsx";
import { AttachChips, useAttachments } from "../conversation/attach.tsx";
import { AddButton, PageChips, PagePicker } from "./PagePicker.tsx";
import { usePagePick, withPageDrop } from "./pagePick.ts";
import { appendDictation } from "../voice/wav.ts";
import type { About } from "./about.ts";
import { newestRun, standing } from "./ask.ts";
import { defaultPick, findItems, type FindSources } from "./find.ts";
import { Figure } from "./Figure.tsx";
import { Icon } from "./icons.tsx";
import { MOD } from "./Nav.tsx";
import { readLine, type Reading } from "./read.ts";
import { calendarTarget, dayChoices, localToday, put, PutRefused, whenText, type Put } from "./take.ts";
import { useTalkField } from "../workspace/talkFields.ts";
import "./ask.css";
import { snapshotOf } from "../modules.ts";
import { pastedWords } from "./pasted.ts";
import { useTell } from "./Tell.tsx";
import { failureText } from "../failure.ts";
import { useProblem } from "./Problem.tsx";
import { isEditable } from "../editable.ts";

/** Pasted words that do not belong in a one-line field: more than one line of them, or a great many. They go with
 * the message as a chip above the bar instead (notes-zirma.md 2.2). One line (an address, a sentence) is typed in. */
const tooMuchForOneLine = (text: string) => text.split(/\r?\n/).filter((line) => line.trim()).length > 1 || [...text].length > 300;

/** The field's height with one line in it (ask.css); taller means the words have wrapped. */
const ONE_LINE_PX = 40;

/** How many found things are listed above the bar; typing more narrows them. */
const FOUND = 6;
/** A card that only confirms something done folds away by itself after this long (never under the pointer). */
const FOLD_MS = 8000;
/** How long "added" and its undo stay above the bar. */
const LANDED_MS = 9000;

/** A proposal the run left, decided right here; its details and "change it" are in the inbox. */
function Decide({ proposal, onLook, onDecided }: { proposal: Proposal; onLook(): void; onDecided(said: string): void }) {
  const api = useClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useProblem();
  const act = (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    action().catch((reason: unknown) => setError(failureText(reason).text)).finally(() => setBusy(false));
  };
  return (
    <div className="ask-decide" data-notice-item={`p:${proposal.id}`}>
      <ol>{proposal.steps.map((step, n) => <li key={n}>{step.preview}</li>)}</ol>
      <div className="turn-actions">
        {!proposal.stale && (
          <button type="button" disabled={busy} onClick={() => act(() => api.accept(proposal.id).then(({ proposal: done }) => onDecided(outcomeText(done))))}>
            {proposal.steps.length > 1 ? t("inbox.acceptN", { n: proposal.steps.length }) : t("inbox.accept")}
          </button>
        )}
        <button type="button" className="ghost" disabled={busy} onClick={onLook}>{t("notice.look")}</button>
        <button type="button" className="ghost" disabled={busy} onClick={() => act(() => api.decline(proposal.id))}>{t("common.no")}</button>
      </div>
      {error && <p className="problem small" role="alert">{error}</p>}
    </div>
  );
}

interface CardProps {
  run: Run;
  unread: boolean;
  live?: string;
  /** What it is doing right now, from its steps. */
  doing?: string;
  receipts: CoreEvent[];
  proposal?: Proposal;
  /** What accepting or declining here came to, once the proposal is no longer open. */
  decided?: string;
  onOpen(): void;
  onProposal(id: string): void;
  onDecided(said: string): void;
  onClose(): void;
  onHover(hovered: boolean): void;
}

/** The newest turn: what was asked, in one quiet line, and Zirma's side of it. */
function AskCard({ run, unread, live, doing, receipts, proposal, decided, onOpen, onProposal, onDecided, onClose, onHover }: CardProps) {
  const api = useClient();
  const tell = useTell();
  const body = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  /** Cancels or continues the run, busy while it goes; one that did not go through is said at the foot, with Retry. */
  const act = (action: () => Promise<unknown>) => {
    setBusy(true);
    action().catch((error: unknown) => tell.failed(error, { retry: () => act(action) })).finally(() => setBusy(false));
  };
  const where = standing(run);
  const outcome = run.outcome;
  const modelDoing = useLiveDoing(where === "busy" ? run.id : undefined);
  // A long reply scrolls inside the card, following its end as it is written.
  useEffect(() => { const el = body.current; if (el && where === "busy") el.scrollTop = el.scrollHeight; }, [live, where]);
  return (
    <div className="ask-card" role="status" aria-live="polite" data-state={proposal ? "waiting" : where} onPointerEnter={() => onHover(true)} onPointerLeave={() => onHover(false)}>
      <p className="ask-asked">{run.goal}</p>
      <div className="ask-body" ref={body} data-notice-item={outcome ? `result:${run.id}` : undefined}>
        {run.request && <Request key={run.request.id} run={run} request={run.request} />}
        {where === "busy" && !live && <p className="working" role="status"><span className="working-label">{doing ?? (run.state === "queued" ? t("run.queued") : doingLabel(modelDoing, undefined))}</span></p>}
        {live && !outcome && <Markdown className="reply-text live" text={live} />}
        {outcome?.reply && <ConversationReply text={outcome.reply} conversationId={run.conversationId} runId={run.id} unread={unread} />}
        <RunFailure run={run} />
        {run.state === "cancelled" && <p className="quiet">{t("run.cancelled")}</p>}
        {run.state === "interrupted" && <p className="problem">{t("run.interrupted")}</p>}
        {proposal && <Decide proposal={proposal} onLook={() => onProposal(proposal.id)} onDecided={onDecided} />}
        {decided && <p className="ask-did">{decided}</p>}
        {receipts.length > 0 && (
          <ul className="ask-did">
            {listedReceipts(receipts).map((event) => {
              const memory = memoryReceipt(event);
              return memory ? <KeptReceipt key={event.id} memory={memory} /> : <li key={event.id}>{describeReceipt(event)}</li>;
            })}
          </ul>
        )}
      </div>
      <div className="ask-foot">
        {(run.state === "queued" || run.state === "running") && (
          <button type="button" disabled={busy} onClick={() => act(() => api.cancel(run.id))}>{t("common.cancel")}</button>
        )}
        {run.state === "interrupted" && <button type="button" disabled={busy} onClick={() => act(() => api.resume(run.id))}>{t("common.continue")}</button>}
        <span className="grow" />
        <button type="button" onClick={onOpen}>{t("ask.open")} ↗</button>
      </div>
      <button type="button" className="ask-close" aria-label={t("panel.close")} onClick={onClose}><Icon name="close" /></button>
    </div>
  );
}

export interface AskBarProps {
  state: StateResponse;
  /** The open conversation: what the card is about. */
  selected: string | null;
  figure: FigureState;
  /** Questions worth asking from the page in view. */
  suggestions: string[];
  /** In the phone's dock: the dock's own figure is the one in sight, and there is a way back to the tabs. */
  dock?: boolean;
  /** What the words can go to instead of being said: pages, commands, conversations. */
  find: FindSources;
  /** The page in view (`mail.inbox`): a turn asked about a thing on it shows there, not in the card. */
  page?: string;
  /** The thing the next words are about, picked on the page. */
  about?: About | null;
  /** Turns whose answers the page in view shows itself: no card comes up for them unless they wait or fail. */
  shown?: ReadonlySet<string>;
  onAbout?(about: null): void;
  /** Sends the words: to the open conversation while it is recent, else as a new one. */
  /** `attachments`: ids of files uploaded for this message. */
  onAsk(text: string, attachments?: string[]): Promise<void>;
  /** Opens the conversation in Zirma's panel. */
  onOpen(): void;
  onProposal(id: string): void;
  onEvent(listener: (event: CoreEvent) => void): () => void;
  onBack?(): void;
  /** What the empty field says on this page, where the page says what a question there is about (PageLine.placeAsk). */
  hint?: string;
  /** Put after the field by the page (a web page's eye on a goal's desk). */
  extra?: ReactNode;
  /** The page puts plain words down itself (AskPlace.take); null from it: the words are Zirma's, as anywhere. */
  take?(words: string): Promise<void> | null;
}

export function AskBar({ state, selected, figure, suggestions, dock, find, page, about, onAbout, shown, onAsk, onOpen, onProposal, onEvent, onBack, hint, extra, take: takeWords }: AskBarProps) {
  const api = useClient();
  const [draft, setDraft] = useState("");
  /** The found thing picked with the arrow keys; null while Enter does its default. */
  const [picked, setPicked] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useProblem();
  const [focused, setFocused] = useState(false);
  const [card, setCard] = useState(false);
  const [doing, setDoing] = useState<{ runId: string; label: string } | null>(null);
  const [decided, setDecided] = useState<{ runId: string; text: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  // The field grows with what is typed, a line at a time up to a few (then it scrolls); past one line the bar's
  // round ends straighten and its buttons stay on the last line. On a phone the field then takes a row of its own,
  // above the buttons; being wider there, it may fit on one line again, so it keeps that row until the words are
  // shorter than when they first wrapped.
  const [tall, setTall] = useState(false);
  const wrappedAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = field.current;
    // Out of the page for a moment (the bar moving from one place to another, PageLine.placeAsk) it measures nothing,
    // and keeps the height it had.
    if (!el?.isConnected) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
    const wraps = el.scrollHeight > ONE_LINE_PX;
    if (wraps) wrappedAt.current ??= draft.length;
    else if (!dock || wrappedAt.current === null || draft.length < wrappedAt.current) wrappedAt.current = null;
    setTall(wrappedAt.current !== null);
  }, [draft, about, dock, tall]);
  const hovered = useRef(false);

  const run = newestRun(state.runs, selected);
  const stopTarget = selected && !about ? stoppableRun(state.runs.filter((item) => item.conversationId === selected).reverse()) : undefined;
  const where = run ? standing(run) : null;
  // A quiet proposal is shown where its module shows it (a fact to note, on the line under the reply), not as a card.
  const proposal = run ? state.proposals?.find((candidate) => candidate.runId === run.id && !candidate.quiet) : undefined;


  // "It waits in your inbox" is said by the buttons while it waits, and is no longer so once decided here.
  const settled = !!proposal || decided?.runId === run?.id;
  const receipts = run ? (state.receipts[run.id] ?? []).filter((event) => event.kind !== "proposal.opened" || !settled) : [];

  // The stream ends a moment before the finished reply arrives; the words stay up for that moment.
  const words = useLiveText(run?.id, where === "busy");

  // The card comes up when the open conversation's newest turn moves: asked, waiting for you, done. One that was
  // already over when the bar appeared has been seen; one waiting for you has not been answered.
  const moved = run ? `${run.id}:${where}` : "";
  // A turn about a thing on the page in view is followed there: its draft is written where the thing is. The card
  // is for what the page cannot show: a question back, an answer in words, a failure.
  const inPlace = (!!run?.context?.selection && run.context.view === page && (where === "busy" || !!proposal))
    || (!!run && !!shown?.has(run.id) && where !== "waiting" && run.state !== "failed");
  const first = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the card moves; the first time it is set from where the run is
  useEffect(() => {
    if (first.current) { first.current = false; if (where === "waiting") setCard(true); return; }
    if (moved) setCard(!inPlace);
  }, [moved]);
  // The page came to show the turn itself (a question on a goal's desk puts its conversation out there): the card
  // goes down.
  useEffect(() => { if (inPlace) setCard(false); }, [inPlace]);
  // A thing was put in the bar: the cursor goes after it.
  const aboutKey = about?.key;
  // Already there (put in again from the page): the field is focused as it was, and its likely words come back.
  useEffect(() => { if (aboutKey) { setError(null); field.current?.focus(); setFocused(true); } }, [aboutKey]);

  // What it is doing now, from its steps as they happen.
  useEffect(() => onEvent((event) => {
    if (event.kind !== "run.step" || !event.runId) return;
    const label = String(event.payload.label ?? event.payload.tool ?? "");
    if (label === "Ask") return;
    const runId = event.runId;
    setDoing(event.payload.status === "started" ? { runId, label } : (now) => (now?.runId === runId ? null : now));
  }), [onEvent]);

  // A card that only confirmed something done folds away by itself. Not one that asks whether to note a fact: that
  // line waits for a yes or a no.
  const asksYou = receipts.some((event) => memoryReceipt(event)?.how === "asked");
  const confirmed = card && run?.state === "completed" && receipts.length > 0 && !proposal && !asksYou;
  useEffect(() => {
    if (!confirmed) return;
    let timer = 0;
    const fold = () => {
      if (hovered.current || field.current?.value) { timer = window.setTimeout(fold, 2000); return; }
      setCard(false);
    };
    timer = window.setTimeout(fold, FOLD_MS);
    return () => window.clearTimeout(timer);
  }, [confirmed, run?.id]);

  // Clicking away: the suggestions go, and a card whose turn is over folds. One still going or waiting stays.
  // On the click, not on the press: what is over the page's foot can push a row of the page down (a page's own
  // notice), and folding it under a pressed button would move the button from under the pointer before the click.
  useEffect(() => {
    const away = (event: MouseEvent) => {
      if (root.current?.contains(event.target as Node)) return;
      setFocused(false);
      if (where === "over") setCard(false);
    };
    document.addEventListener("click", away, true);
    return () => document.removeEventListener("click", away, true);
  }, [where]);

  // "/" puts the cursor in the bar, from anywhere that is not a field.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || isEditable(event.target)) return;
      event.preventDefault();
      field.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // On a phone the bar appears because Zirma was tapped: the cursor goes straight in.
  useEffect(() => { if (dock) field.current?.focus(); }, [dock]);

  // What the line says to put down, and what each will be: a reading can be turned from a todo into an event and
  // back, and with no calendar to write to everything is a todo.
  const attachments = useAttachments();
  // Pages brought into the next question (notes-agent.md §3.5): picked over the bar, shown there as chips.
  const pick = usePagePick();
  // What the page puts in the bar (the ways to start an empty page, files dropped there): words, files, or both.
  useTalkField("bar", field, (input) => {
    if (input.files?.length) attachments.add(input.files);
    if (input.text !== undefined) setDraft(input.text);
    setFocused(true);
  });
  // Files dropped on the bar are attached; a page dragged from the notes tree is brought into the question.
  const dropping = withPageDrop(pick, attachments);
  const picking = pick?.editing === "bar";
  const pages = !about && (!!pick?.picked.length || picking);
  const textOnly = !about && attachments.items.length === 0;
  const today = localToday();
  // biome-ignore lint/correctness/useExhaustiveDependencies: the calendar's own part of the state, not every change to it
  const target = useMemo(() => calendarTarget(snapshotOf(state, "calendar")), [state.modules.calendar]);
  // Where the page puts the words down itself, nothing is read here first.
  const read = useMemo(() => (textOnly && !takeWords ? readLine(draft, today) : []), [draft, textOnly, today, takeWords]);
  const [flips, setFlips] = useState<Record<number, Reading["kind"]>>({});
  // A day picked from a reading's own menu stands in for the one it read (null: no day, for a todo).
  const [days, setDays] = useState<Record<number, string | null>>({});
  const [dayMenu, setDayMenu] = useState<number | null>(null);
  useEffect(() => { setFlips({}); setDays({}); setDayMenu(null); }, [read.length]);
  const reads = useMemo(() => read.map((item, n) => (n in days ? { ...item, day: days[n] } : item)), [read, days]);
  const kindOf = (item: Reading, n: number): Reading["kind"] => (target ? flips[n] ?? item.kind : "todo");
  const [landed, setLanded] = useState<{ text: string; page?: string; puts: Put[] } | null>(null);
  /** The page has just put the words down: the suggestions stay away until something else is typed, so what the
   * page says of it (the line at the window's foot, which is over them on a phone) is not written across them. */
  const [justPut, setJustPut] = useState(false);
  useEffect(() => {
    if (!landed) return;
    let timer = 0;
    const fold = () => { if (hovered.current) timer = window.setTimeout(fold, 2000); else setLanded(null); };
    timer = window.setTimeout(fold, landed.puts.length ? LANDED_MS : 2500);
    return () => window.clearTimeout(timer);
  }, [landed]);
  // Keep successful items and uncertain request IDs across retries of a partly saved line.
  const retry = useRef(new Map<string, { requestId: string; saved?: Put }>());
  useEffect(() => { if (!draft.trim()) retry.current.clear(); }, [draft]);
  /** Puts down what was read, in order; what was put down before something failed stays, and can be taken back. */
  const land = async () => {
    if (!reads.length || sending) return;
    setSending(true);
    setError(null);
    const puts: Put[] = [];
    try {
      const attempts = retry.current;
      const occurrences = new Map<string, number>();
      for (const [n, item] of reads.entries()) {
        const kind = kindOf(item, n);
        const command = JSON.stringify([kind, item.title, item.day ?? (item.start || kind === "event" ? today : null),
          item.start, kind === "event" ? item.end : null, kind === "event" ? target : null]);
        const occurrence = occurrences.get(command) ?? 0;
        occurrences.set(command, occurrence + 1);
        const key = `${occurrence}:${command}`;
        const attempt = attempts.get(key) ?? { requestId: newRequestId() };
        attempts.set(key, attempt);
        if (!attempt.saved) {
          try {
            const saved = await put(api, item, kind, target, today, attempt.requestId);
            attempt.saved = { ...saved, undo: async () => { await saved.undo(); attempts.delete(key); } };
          } catch (reason) {
            if (reason instanceof PutRefused) attempts.delete(key);
            throw reason;
          }
        }
        puts.push(attempt.saved);
      }
      retry.current = new Map();
      setDraft((current) => current === draft ? "" : current);
      setPicked(null);
    } catch (reason) {
      setError(reason);
    } finally {
      setSending(false);
    }
    if (!puts.length) return;
    const text = puts.length === 1
      ? t(puts[0].kind === "event" ? "take.did.event" : "take.did.todo", { what: whenText(reads[0], puts[0].kind, today) })
      : t("take.did.n", { n: puts.length });
    setCard(false);
    setLanded({ text, page: puts.every((one) => one.page === puts[0].page) ? puts[0].page : undefined, puts });
  };
  const undo = () => {
    if (!landed || sending) return;
    const { puts } = landed;
    setLanded(null);
    setError(null);
    void Promise.allSettled(puts.map((one) => one.undo())).then((results) => {
      const failed = results.find((result) => result.status === "rejected");
      if (failed) {
        setError(failed.reason);
        setLanded({ text: t("take.did.n", { n: results.filter((result) => result.status === "rejected").length }),
          puts: puts.filter((_, index) => results[index].status === "rejected") });
      } else setLanded({ text: t("take.undone"), puts: [] });
    });
  };

  /** `typed`: the words were written in the field, not picked from the suggestions (those are questions). */
  const send = (event?: FormEvent, text = draft, typed = true) => {
    event?.preventDefault();
    // Files alone are a message too; words about a picked thing take no files.
    const files = about ? [] : attachments.ids;
    // Words pasted in go with it as a chip. On the notes page that is how a page is made of them: the message says
    // so, with whatever was typed beside it ("only the conclusions").
    const words = about ? undefined : attachments.items.find((item) => item.words && item.state === "ready")?.words;
    const keep = !!words && !!find.notes;
    // Files with no words: on a page that offers ways to start one, the first of them (notes-agent.md §3.3b #2).
    const alone = pick?.offer?.begin[0] ?? t("attach.look");
    const goal = keep ? `${t("ask.paste.keep")}${text.trim() ? `${t("ask.paste.with")}${text.trim()}` : ""}` : text.trim() || (files.length ? alone : "");
    if (!goal || sending || attachments.busy) return;
    // A page that puts plain words down itself: they land at once, and the field is free for the next line.
    const put = typed && takeWords && !about && !files.length && !words ? takeWords(goal) : null;
    if (put) {
      if (text === draft) setDraft("");
      setPicked(null);
      setError(null);
      setJustPut(true);
      put.catch((reason: unknown) => { setError(reason); setDraft((now) => now || goal); });
      return;
    }
    setSending(true);
    setError(null);
    setDecided(null);
    if (about) {
      // Words about the thing in the bar go to it; it then leaves the bar.
      about.send(goal)
        // What comes of the words shows on the page: the cursor leaves the bar, so nothing opens over it.
        .then(() => {
          if (text === draft) setDraft("");
          // One that stays is talked about on: the cursor stays for the next words.
          if (about.stays) return;
          onAbout?.(null); field.current?.blur(); setFocused(false);
        })
        .catch((reason: Error) => setError(reason))
        .finally(() => setSending(false));
      return;
    }
    onAsk(goal, files)
      .then(() => { if (text === draft) setDraft(""); attachments.clear(); pastedWords.sent(words ?? null); setCard(true); })
      .catch((reason: Error) => setError(reason))
      .finally(() => setSending(false));
  };
  // What the words name, listed above the bar with "ask Zirma" last, next to the field. Enter takes the row that is
  // lit: a page or a command the words name, else asking.
  const found = focused && draft.trim() && textOnly ? findItems(draft, find).slice(0, FOUND) : [];
  // What was read is the first row and the one Enter takes; the last row says the same words to Zirma instead.
  const take = focused && reads.length > 0 ? 1 : 0;
  const asking = take + found.length;
  const lit = take || found.length ? picked ?? (take ? 0 : defaultPick(found) < 0 ? asking : defaultPick(found)) : asking;
  const go = (index: number) => {
    if (take && index === 0) { void land(); return; }
    const item = found[index - take];
    if (!item) { send(); return; }
    setDraft("");
    setPicked(null);
    field.current?.blur();
    setFocused(false);
    item.run();
  };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter that confirms an IME's candidate is not Enter that sends.
    if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) { event.preventDefault(); return; }
    if (asking > 0 && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      setPicked(Math.max(0, Math.min(asking, lit + (event.key === "ArrowUp" ? -1 : 1))));
      return;
    }
    // Enter takes the lit row or sends; Shift+Enter starts a new line.
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); go(lit); return; }
    // Backing out of an empty field lets go of the thing it was about.
    if (about && !about.sticky && !draft && (event.key === "Escape" || event.key === "Backspace")) { event.preventDefault(); onAbout?.(null); return; }
    if (event.key !== "Escape") return;
    if (card && where === "over") setCard(false);
    else { setFocused(false); field.current?.blur(); if (dock && !draft) onBack?.(); }
  };

  // Words pasted into the bar: one line goes into the field as typed; more become a chip above it.
  const onPaste = (event: ClipboardEvent) => {
    if (event.clipboardData.files.length) { attachments.onPaste(event); return; }
    const text = event.clipboardData.getData("text/plain");
    if (!tooMuchForOneLine(text)) return;
    event.preventDefault();
    attachments.addWords(text.trim());
    setFocused(true);
  };
  // The page made from pasted words was taken back (notes): they are in the bar again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: listened to once, for as long as the bar is there
  useEffect(() => pastedWords.onBack((text) => { attachments.addWords(text); field.current?.focus(); }), []);

  const hasMessage = !!draft.trim() || (!about && attachments.items.length > 0);
  const showCard = card && !!run;
  // Pages just picked and nothing asked about them yet: ways to start.
  // Something put in the bar on a page that offers ways to start one: those (notes-agent.md §3.3b #2).
  const chips = about ? about.chips ?? [] : pick?.offer && pick.picked.length && !pick.started ? [...pick.offer.starters]
    : pick?.offer && attachments.items.length > 0 ? [...pick.offer.begin] : suggestions;
  const offer = focused && !draft.trim() && !sending && !landed && !justPut && (about ? true : !showCard && where !== "busy") && chips.length > 0;
  return (
    <div className="ask" ref={root} data-dock={dock || undefined}>
      {((showCard && !about) || offer || error || asking > 0 || landed || pages || (attachments.items.length > 0 && !about)) && (
        <div className="ask-over">
          {pages && <div className="ask-pick"><PagePicker where="bar" onDone={() => field.current?.focus()} /><PageChips /></div>}
          {!about && attachments.items.length > 0 && <div className="ask-files"><AttachChips attachments={attachments} /></div>}
          {showCard && !about && (
            <AskCard key={run.id} run={run} unread={state.conversations.find((chat) => chat.id === run.conversationId)?.unreadReplyId === run.id} live={words} doing={doing?.runId === run.id ? doing.label : undefined} receipts={receipts} proposal={proposal}
              decided={decided?.runId === run.id ? decided.text : undefined}
              onOpen={onOpen} onProposal={onProposal} onDecided={(text) => { if (text) setDecided({ runId: run.id, text }); }} onClose={() => setCard(false)} onHover={(over) => { hovered.current = over; }} />
          )}
          {offer && (
            <div className="ask-chips" role="group" aria-label={t("chips.label")}>
              {/* Not taking the cursor out of the field on the way to being clicked. */}
              {chips.map((text) => <button type="button" key={text} className="suggestion" onMouseDown={(event) => event.preventDefault()} onClick={() => send(undefined, text, false)}>{text}</button>)}
            </div>
          )}
          {landed && (
            <p className="ask-landed" role="status" onPointerEnter={() => { hovered.current = true; }} onPointerLeave={() => { hovered.current = false; }}>
              <span>{landed.text}</span>
              {landed.page && landed.page !== page && <button type="button" onClick={() => { find.onPage(landed.page!); setLanded(null); }}>{t("take.show")}</button>}
              {landed.puts.length > 0 && <button type="button" onClick={undo}>{t("take.undo")}</button>}
            </p>
          )}
          {asking > 0 && (
            <ul className="ask-found" id="ask-found" role="listbox" aria-label={t("pal.label")}>
              {take > 0 && (
                <li>
                  {/* Not a button: each reading has one of its own, to turn it into the other kind. */}
                  <div className="ask-take" id="ask-found-0" role="option" aria-selected={lit === 0} aria-label={t("take.label")} onMouseDown={(event) => event.preventDefault()} onMouseMove={() => setPicked(0)} onClick={() => go(0)}>
                    <ol>
                      {reads.map((item, n) => {
                        const kind = kindOf(item, n), other = kind === "event" ? "todo" : "event";
                        return (
                          <li key={n}>
                            <button type="button" className="take-kind" data-k={kind === "event" ? "now" : "blue"} disabled={!target} title={target ? t("take.flip", { kind: t(`take.${other}`) }) : undefined}
                              onClick={(event) => { event.stopPropagation(); setFlips((now) => ({ ...now, [n]: other })); }}>
                              {t(`take.${kind}`)}{target && <i aria-hidden="true">⇄</i>}
                            </button>
                            <button type="button" className="take-when" aria-expanded={dayMenu === n} title={t("take.day")} onClick={(event) => { event.stopPropagation(); setDayMenu(dayMenu === n ? null : n); }}>{whenText(item, kind, today)}</button>
                            <span className="take-title">{item.title}</span>
                            {dayMenu === n && (
                              <span className="take-days" role="group" aria-label={t("take.day")}>
                                {[...dayChoices(today), ...(kind === "todo" && !item.start ? [{ day: null, label: t("todo.noDate") }] : [])].map((choice) => (
                                  <button type="button" key={choice.label} className="suggestion" aria-pressed={(item.day ?? (kind === "event" ? today : null)) === choice.day}
                                    onClick={(event) => { event.stopPropagation(); setDays((now) => ({ ...now, [n]: choice.day })); setDayMenu(null); }}>{choice.label}</button>
                                ))}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                    <kbd>{lit === 0 ? "↵" : ""}</kbd>
                  </div>
                </li>
              )}
              {[...found, { id: "ask", label: t("pal.ask", { text: draft.trim() }), icon: "chat" as const, hint: undefined, unread: false }].map((item, at) => {
                const n = at + take;
                return (
                  <li key={item.id}>
                    <button type="button" id={`ask-found-${n}`} role="option" aria-selected={n === lit} onMouseDown={(event) => event.preventDefault()} onMouseMove={() => setPicked(n)} onClick={() => go(n)}>
                      <Icon name={item.icon} /><span>{item.label}</span>{item.unread && <i className="mark" data-k="zirma" role="img" aria-label={t("nav.unreadReply")} />}<kbd>{n === lit ? "↵" : item.hint}</kbd>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {error && <p className="problem small ask-error" role="alert">{error}</p>}
        </div>
      )}
      <form className="ask-form" data-tall={tall || undefined} onSubmit={(event) => { event.preventDefault(); go(lit); }} onPaste={about ? undefined : onPaste} onDrop={about ? undefined : dropping.onDrop} onDragOver={about ? undefined : dropping.onDragOver}>
        {dock
          ? <button type="button" className="icon-btn" onClick={onBack} aria-label={t("ask.back")} title={t("ask.back")}><Icon name="down" /></button>
          : <button type="button" className="ask-figure" onClick={onOpen} aria-label={t("fab.open", { key: `${MOD}.` })} title={t("fab.open", { key: `${MOD}.` })}><Figure state={figure} size={28} anchor /></button>}
        {about && (
          <span className="ask-about">
            <span>{about.label}</span>
            <button type="button" aria-label={t("ask.about.clear")} title={t("ask.about.clear")} onMouseDown={(event) => event.preventDefault()} onClick={() => onAbout?.(null)}><Icon name="close" /></button>
          </span>
        )}
        <textarea
          ref={field} rows={1} value={draft} onChange={(event) => { setDraft(event.target.value); setPicked(null); setError(null); setJustPut(false); if (picking) pick?.edit(null); }} onKeyDown={onKey} onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); setJustPut(false); }}
          placeholder={about ? about.placeholder : hint ?? t(where === "busy" ? "composer.working" : find.notes && !dock ? "ask.placeholder.notes" : "ask.placeholder")} aria-label={about ? about.label : t("ask.label")} maxLength={8000} autoComplete="off" enterKeyHint="send"
          role="combobox" aria-expanded={asking > 0} aria-controls="ask-found" aria-activedescendant={asking > 0 ? `ask-found-${lit}` : undefined}
        />
        {/* Where pages can be brought (the notes), the bar keeps to three buttons: + for files and pages, the mic, send;
            ⌘J is in its label. Elsewhere the shortcut is shown. */}
        {!dock && !draft && !focused && !about && !pick?.offer && !extra && <kbd aria-hidden="true">{MOD}J</kbd>}
        {!about && extra}
        {!about && <AddButton attachments={attachments} where="bar" />}
        <MicButton onText={(text) => { setDraft((now) => appendDictation(now, text)); field.current?.focus(); }} />
        {stopTarget && <StopRun key={stopTarget.id} run={stopTarget} onError={setError} />}
        {(!stopTarget || hasMessage) && <button type="submit" className="send" disabled={(!draft.trim() && !(attachments.ids.length && !about)) || sending || attachments.busy} aria-label={t("composer.send")}
          // The cursor stays in the field, so the button does what Enter would: the row that is lit.
          onMouseDown={(event) => event.preventDefault()}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h11M11 5l5 5-5 5" /></svg>
        </button>}
      </form>
    </div>
  );
}
