/** Where you talk to Zirma while its panel is closed, and where you search: one line under the page, with Zirma's
 * figure in it. The page's own controls are at its top; Zirma is at its foot, as it is on a phone and in the panel.
 * What it answers comes out of the bar as a card about the newest turn only, and what it changed shows on the page
 * itself. A conversation that grows is opened in the panel from the card. On a phone the bar takes the place of the
 * dock's tabs, beside the dock's own figure (shell/Dock.tsx).
 *
 * Words that name a page, a command or a conversation list those above the bar, and Enter goes to the page or
 * command they name; anything else Enter says to Zirma. Searching everything (todos, events, mail too) is ⌘K's
 * panel (shell/Palette.tsx); ⌘J and `/` come here.
 *
 * And it is where words about one thing on the page are written (shell/about.ts): a mail to answer, a draft to
 * change. The thing sits in the bar before the field, the words go to it, and what comes of them shows on the page
 * where the thing is, so the card stays down for that turn unless it has something the page cannot show.
 *
 * A page may take plain words itself (PageLine.placeAsk `take`: the todo page puts a line down as a todo at once, as
 * typed, and Zirma makes it right after, docs/design/one-line.md 2.2): Enter puts the words down and clears the bar
 * for the next line. Nothing is read here while the words are typed, on any page: the rules that read a day and an
 * hour (shell/read.ts) only check what Zirma read, where something may be written without a tap (one-line.md 2.4).
 *
 * While it is empty it says what it is for on the page in view: the page's job in Zirma's colour, then the rest
 * (「**加一件待办**，或说一句…」), and once it has the cursor, three things that can be said there. Tapping one puts it
 * in the field, to be changed or sent with Enter like anything typed (docs/design/one-line.md 7.4).
 *
 * A page's door (shell/Door.tsx, one-line.md 7.3), the Zirma-coloured pill in its own row, sends you here: its label
 * sits before the field, the field says what to tell it, and the sayings are up. The words go the page's way as any
 * would, and the label goes with them; Esc or Backspace in the empty field, its ×, or the door again takes it back.
 *
 * The bar is a row of the page, not something floating over it, so nothing on the page is ever under it. Only the
 * card, the suggestions and what was found sit over the page, and only for a while.
 *
 * A page may put the bar in a place of its own and say what a question there is about (PageLine.placeAsk: on a goal's
 * desk it is the foot of the sheet in use, workbench.md §16.17 5); it is the same bar, drawn there. A page that shows
 * its conversations itself (PageLine.holdTalks) takes the answer there, and the card stays down for it.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { CoreEvent, Proposal, Run, StateResponse } from "@zirma/protocol";
import { useClient } from "../client.tsx";
import { Request } from "../conversation/Request.tsx";
import type { FigureState } from "../entity/tesseract.js";
import { useLiveDoing, useLiveText } from "../live.ts";
import { t } from "../i18n/index.ts";
import { needsDetails } from "./ProposalSteps.tsx";
import { outcomeText } from "../proposalResult.ts";
import { ConversationReply } from "../conversation/ConversationReply.tsx";
import { Markdown } from "../markdown/Markdown.tsx";
import { HandOffCard } from "../conversation/HandOff.tsx";
import { describeReceipt, listedReceipts, memoryReceipt } from "../conversation/receipts.ts";
import { KeptReceipt } from "../conversation/KeptReceipt.tsx";
import { RunFailure } from "../conversation/RunFailure.tsx";
import { doingLabel, handOffs } from "../conversation/turnFacts.ts";
import { StopRun, stoppableRun } from "../conversation/StopRun.tsx";
import { MicButton } from "../voice/MicButton.tsx";
import { AttachChips, useAttachments } from "../conversation/attach.tsx";
import { AddButton, BroughtChips, PageChips, PagePicker } from "./PagePicker.tsx";
import { useBringLinks, type BroughtLink } from "./bringLinks.ts";
import { usePagePick, withPageDrop } from "./pagePick.ts";
import { appendDictation } from "../voice/wav.ts";
import type { About, Door } from "./about.ts";
import { DoorLabel } from "./Door.tsx";
import { newestRun, standing } from "./ask.ts";
import { defaultPick, findItems, type FindSources } from "./find.ts";
import { Figure } from "./Figure.tsx";
import { Icon } from "./icons.tsx";
import { MOD } from "./platform.ts";
import { useTalkField } from "../workspace/talkFields.ts";
import "./ask.css";
import { pastedWords } from "./pasted.ts";
import { useTell } from "./Tell.tsx";
import { useDecisionProblem, useProblem } from "./Problem.tsx";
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

/** A proposal the run left, decided right here; its details and "change it" are in the inbox. */
function Decide({ proposal, onLook, onDecided }: { proposal: Proposal; onLook(): void; onDecided(said: string): void }) {
  const api = useClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useDecisionProblem();
  const act = (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    action().catch(setError).finally(() => setBusy(false));
  };
  return (
    <div className="ask-decide" data-notice-item={`p:${proposal.id}`}>
      <ol>{proposal.steps.map((step, n) => <li key={n}>{step.preview}</li>)}</ol>
      <div className="turn-actions">
        {!proposal.stale && !proposal.revising && !proposal.steps.some(needsDetails) && (
          <button type="button" disabled={busy} onClick={() => act(() => api.accept(proposal).then(({ proposal: done }) => onDecided(outcomeText(done))))}>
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
  /** Work it handed to a development session. */
  hand: ReturnType<typeof handOffs>;
  /** What accepting or declining here came to, once the proposal is no longer open. */
  decided?: string;
  onOpen(): void;
  onProposal(id: string): void;
  onDecided(said: string): void;
  onClose(): void;
  onHover(hovered: boolean): void;
}

/** The newest turn: what was asked, in one quiet line, and Zirma's side of it. */
function AskCard({ run, unread, live, doing, receipts, proposal, hand, decided, onOpen, onProposal, onDecided, onClose, onHover }: CardProps) {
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
        {where !== "busy" && hand.map((one) => <HandOffCard key={one.id} hand={one} />)}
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
  /** What can be said from the page in view (PageDef.suggestions): put in the field when tapped. */
  suggestions: string[];
  /** In the phone's dock: the dock's own figure is the one in sight, and the dock has the way back to the tabs. */
  dock?: boolean;
  /** In the dock: the bar came up to be written in, so the cursor goes straight in. */
  cursor?: boolean;
  /** Where the words not sent yet are kept while the bar is drawn anew somewhere else. */
  kept?: RefObject<string>;
  /** What the words can go to instead of being said: pages, commands, conversations. */
  find: FindSources;
  /** The page in view (`mail.inbox`): a turn asked about a thing on it shows there, not in the card. */
  page?: string;
  /** The thing the next words are about, picked on the page. */
  about?: About | null;
  /** The page's door, while its label is here: the words go the page's way as ever, and the label with them. */
  door?: Door | null;
  onDoor?(door: null): void;
  /** Turns whose answers the page in view shows itself: no card comes up for them unless they wait or fail. */
  shown?: ReadonlySet<string>;
  /** The conversation the page shows whole, its failures too. */
  holding?: string | null;
  onAbout?(about: null): void;
  /** Sends the words: to the open conversation while it is recent, else as a new one. */
  /** `attachments`: ids of files uploaded for this message. */
  /** `links`: saved links brought to the message (「从链接里选」, shell/bringLinks.ts). */
  onAsk(text: string, attachments?: string[], links?: readonly BroughtLink[]): Promise<void>;
  /** Opens the conversation in Zirma's panel. */
  onOpen(): void;
  onProposal(id: string): void;
  onEvent(listener: (event: CoreEvent) => void): () => void;
  onBack?(): void;
  /** What the empty field says on this page: where the page put the bar, what a question there is about
   * (PageLine.placeAsk); else the page's job, drawn in Zirma's colour, and the rest (PageDef.hint). */
  hint?: string | { job: string; rest: string };
  /** Put after the field by the page (a web page's eye on a goal's desk). */
  extra?: ReactNode;
  /** The page puts plain words down itself (AskPlace.take); null from it: the words are Zirma's, as anywhere. */
  take?(words: string): Promise<void> | null;
}

export function AskBar({ state, selected, figure, suggestions, dock, cursor, kept, find, page, about, onAbout, door: doorIn, onDoor, shown, holding, onAsk, onOpen, onProposal, onEvent, onBack, hint, extra, take: takeWords }: AskBarProps) {
  const [draft, setDraft] = useState(() => kept?.current ?? "");
  /** A thing picked on the page comes before the page's door. */
  const door = about ? null : doorIn ?? null;
  useEffect(() => { if (kept) kept.current = draft; }, [kept, draft]);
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

  // The receipt "it waits for you on Today" is said by the buttons while it waits, and is no longer so once decided here.
  const settled = !!proposal || decided?.runId === run?.id;
  const receipts = run ? (state.receipts[run.id] ?? []).filter((event) => event.kind !== "proposal.opened" || !settled) : [];

  // The stream ends a moment before the finished reply arrives; the words stay up for that moment.
  const words = useLiveText(run?.id, where === "busy");

  // The card comes up when the open conversation's newest turn moves: asked, waiting for you, done. One that was
  // already over when the bar appeared has been seen; one waiting for you has not been answered. Nor does it come up
  // over a page just opened on a phone, where the bar is there without being asked for.
  const moved = run ? `${run.id}:${where}` : "";
  // A turn about a thing on the page in view is followed there: its draft is written where the thing is. The card
  // is for what the page cannot show: a question back, an answer in words, a failure.
  const inPlace = (!!run?.context?.selection && run.context.view === page && (where === "busy" || !!proposal))
    || (!!run && !!shown?.has(run.id) && where !== "waiting" && (run.state !== "failed" || run.conversationId === holding));
  const first = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the card moves; the first time it is set from where the run is
  useEffect(() => {
    if (first.current) { first.current = false; if (where === "waiting" && (!dock || cursor)) setCard(true); return; }
    if (moved) setCard(!inPlace);
  }, [moved]);
  // The page came to show the turn itself (a question on a goal's desk puts its conversation out there): the card
  // goes down.
  useEffect(() => { if (inPlace) setCard(false); }, [inPlace]);
  // A thing was put in the bar: the cursor goes after it.
  const aboutKey = about?.key;
  // Already there (put in again from the page): the field is focused as it was, and its likely words come back.
  useEffect(() => { if (aboutKey) { setError(null); field.current?.focus(); setFocused(true); } }, [aboutKey]);
  // The door came down: what is new is said here, so the card about the last turn goes down for it.
  useEffect(() => { if (door) { setError(null); setCard(false); setFocused(true); } }, [door]);

  // What it is doing now, from its steps as they happen; and what it hands to a development session.
  const [handed, setHanded] = useState<CoreEvent[]>([]);
  const hand = handOffs(handed.filter((event) => event.runId === run?.id));
  useEffect(() => onEvent((event) => {
    if (event.kind === "run.handoff") setHanded((now) => [...now.filter((one) => one.runId === event.runId && one.id !== event.id), event]);
    if (event.kind !== "run.step" || !event.runId) return;
    const label = String(event.payload.label ?? event.payload.tool ?? "");
    if (label === "Ask") return;
    const runId = event.runId;
    setDoing(event.payload.status === "started" ? { runId, label } : (now) => (now?.runId === runId ? null : now));
  }), [onEvent]);

  // A card that only confirmed something done folds away by itself. Not one that asks whether to note a fact: that
  // line waits for a yes or a no.
  const asksYou = receipts.some((event) => memoryReceipt(event)?.how === "asked");
  const confirmed = card && run?.state === "completed" && receipts.length > 0 && !proposal && !asksYou && !hand.length;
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
  // On a phone, when the bar appears because Zirma was tapped, the cursor goes straight in.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as the bar comes up
  useEffect(() => { if (dock && cursor) field.current?.focus(); }, [dock]);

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
  const bring = useBringLinks();
  const brought = about ? [] : bring?.brought("bar") ?? [];
  const textOnly = !about && attachments.items.length === 0 && !brought.length;
  /** The page has just put the words down: the suggestions stay away until something else is typed, so what the
   * page says of it (the line at the window's foot, which is over them on a phone) is not written across them. */
  const [justPut, setJustPut] = useState(false);
  /** On a phone the keyboard goes down once words are sent, so what comes of them can be seen landing on the page
   * (one-line.md 7.5). A computer keeps the cursor for the next line. */
  const lower = () => { if (dock) { field.current?.blur(); setFocused(false); } };
  /** `typed`: the words were written in the field, not ways to start picked over it (those are Zirma's). */
  const send = (event?: FormEvent, text = draft, typed = true) => {
    event?.preventDefault();
    // Files alone are a message too; words about a picked thing take no files.
    const files = about ? [] : attachments.ids;
    // Words pasted in go with it as a chip. On the notes page that is how a page is made of them: the message says
    // so, with whatever was typed beside it ("only the conclusions").
    const words = about ? undefined : attachments.items.find((item) => item.words && item.state === "ready")?.words;
    const keep = !!words && !!find.notes;
    // Files with no words: on an empty page of the notes, the first way to start one (notes-agent.md §3.3b #2).
    const alone = pick?.offer?.alone ?? t("attach.look");
    // Links alone too: they are to be read.
    const goal = keep ? `${t("ask.paste.keep")}${text.trim() ? `${t("ask.paste.with")}${text.trim()}` : ""}` : text.trim() || (files.length ? alone : brought.length ? t("bring.look") : "");
    if (!goal || sending || attachments.busy) return;
    // A page that puts plain words down itself: they land at once, and the field is free for the next line.
    const put = typed && takeWords && !about && !files.length && !words && !brought.length ? takeWords(goal) : null;
    if (put) {
      if (text === draft) setDraft("");
      if (door) onDoor?.(null);
      setPicked(null);
      setError(null);
      setJustPut(true);
      lower();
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
    lower();
    onAsk(goal, files, brought.length ? brought : undefined)
      .then(() => { if (text === draft) setDraft(""); if (door) onDoor?.(null); attachments.clear(); bring?.sent("bar"); pastedWords.sent(words ?? null); setCard(true); })
      .catch((reason: Error) => setError(reason))
      .finally(() => setSending(false));
  };
  // What the words name, listed above the bar with "ask Zirma" last, next to the field. Enter takes the row that is
  // lit: a page or a command the words name, else asking.
  const found = focused && draft.trim() && textOnly ? findItems(draft, find).slice(0, FOUND) : [];
  const asking = found.length;
  const lit = found.length ? picked ?? (defaultPick(found) < 0 ? asking : defaultPick(found)) : asking;
  const go = (index: number) => {
    const item = found[index];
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
    if (door && !draft && (event.key === "Escape" || event.key === "Backspace")) { event.preventDefault(); onDoor?.(null); return; }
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
  const offered = about ? about.chips ?? [] : pick?.offer && pick.picked.length && !pick.started ? [...pick.offer.starters]
    : pick?.offer && attachments.items.length > 0 ? [...pick.offer.begin] : null;
  const chips = offered ?? suggestions;
  /** The page's own sayings go into the field, to be changed or sent with Enter; the ways to start something picked
   * are sent as they are. */
  const fills = !offered;
  const fill = (text: string) => {
    setDraft(text);
    setPicked(null);
    setError(null);
    setJustPut(false);
    const el = field.current;
    el?.focus();
    // The cursor after the words, where a change to the example is made.
    requestAnimationFrame(() => el?.setSelectionRange(text.length, text.length));
  };
  // The empty field says the page's job in Zirma's colour (drawn over it, as a placeholder cannot be in two colours),
  // unless a thing or a busy turn has something else to say. The placeholder keeps the same words for screen readers.
  const painted = !about && !door && typeof hint === "object" && where !== "busy" && !draft ? hint : null;
  const placeholder = about ? about.placeholder : door ? door.hint : typeof hint === "string" ? hint : where === "busy" ? t("composer.working")
    : hint ? `${hint.job}${hint.rest}` : t(find.notes && !dock ? "ask.placeholder.notes" : "ask.placeholder");
  const offer = focused && !draft.trim() && !sending && !justPut && (about || door ? true : !showCard && where !== "busy") && chips.length > 0;
  return (
    <div className="ask" ref={root} data-dock={dock || undefined}>
      {((showCard && !about) || offer || error || asking > 0 || pages || brought.length > 0 || (attachments.items.length > 0 && !about)) && (
        <div className="ask-over">
          {pages && <div className="ask-pick"><PagePicker where="bar" onDone={() => field.current?.focus()} /><PageChips /></div>}
          {!about && (attachments.items.length > 0 || brought.length > 0) && <div className="ask-files"><BroughtChips where="bar" />{attachments.items.length > 0 && <AttachChips attachments={attachments} />}</div>}
          {showCard && !about && (
            <AskCard key={run.id} run={run} unread={state.conversations.find((chat) => chat.id === run.conversationId)?.unreadReplyId === run.id} live={words} doing={doing?.runId === run.id ? doing.label : undefined} receipts={receipts} proposal={proposal} hand={hand}
              decided={decided?.runId === run.id ? decided.text : undefined}
              onOpen={onOpen} onProposal={onProposal} onDecided={(text) => { if (text) setDecided({ runId: run.id, text }); }} onClose={() => setCard(false)} onHover={(over) => { hovered.current = over; }} />
          )}
          {offer && (
            <div className="ask-chips" role="group" aria-label={t("chips.label")}>
              {/* Not taking the cursor out of the field on the way to being clicked. */}
              {chips.map((text) => <button type="button" key={text} className="suggestion" onMouseDown={(event) => event.preventDefault()} onClick={() => (fills ? fill(text) : send(undefined, text, false))}>{text}</button>)}
            </div>
          )}
          {asking > 0 && (
            <ul className="ask-found" id="ask-found" role="listbox" aria-label={t("pal.label")}>
              {[...found, { id: "ask", label: t("pal.ask", { text: draft.trim() }), icon: "chat" as const, hint: undefined, unread: false }].map((item, n) => {
                return (
                  <li key={item.id}>
                    <button type="button" id={`ask-found-${n}`} role="option" aria-selected={n === lit} onMouseDown={(event) => event.preventDefault()} onMouseMove={() => setPicked(n)} onClick={() => go(n)}>
                      <Icon name={item.icon} /><span>{item.label}</span>{item.unread && <i className="mark" data-k="ok" role="img" aria-label={t("nav.unreadReply")} />}<kbd>{n === lit ? "↵" : item.hint}</kbd>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {error && <p className="problem small ask-error" role="alert">{error}</p>}
        </div>
      )}
      <form className="ask-form" data-tall={tall || undefined} data-painted={painted ? "" : undefined} onSubmit={(event) => { event.preventDefault(); go(lit); }} onPaste={about ? undefined : onPaste} onDrop={about ? undefined : dropping.onDrop} onDragOver={about ? undefined : dropping.onDragOver}>
        {!dock && <button type="button" className="ask-figure" onClick={onOpen} aria-label={t("fab.open", { key: `${MOD}.` })} title={t("fab.open", { key: `${MOD}.` })}><Figure state={figure} size={28} anchor /></button>}
        {door && <DoorLabel door={door} onClose={() => { onDoor?.(null); field.current?.focus(); }} />}
        {about && (
          <span className="ask-about">
            <span>{about.label}</span>
            <button type="button" aria-label={t("ask.about.clear")} title={t("ask.about.clear")} onMouseDown={(event) => event.preventDefault()} onClick={() => onAbout?.(null)}><Icon name="close" /></button>
          </span>
        )}
        <span className="ask-field">
          {/* Keyed by the page, so the job comes in again on a phone when another page opens the bar. */}
          {painted && <span className="ask-hint" aria-hidden="true" key={page}><b>{painted.job}</b>{painted.rest}</span>}
          <textarea
            ref={field} rows={1} value={draft} onChange={(event) => { setDraft(event.target.value); setPicked(null); setError(null); setJustPut(false); if (picking) pick?.edit(null); }} onKeyDown={onKey} onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); setJustPut(false); }}
            placeholder={placeholder} aria-label={about ? about.label : door ? door.label : t("ask.label")} maxLength={8000} autoComplete="off" enterKeyHint="send"
            role="combobox" aria-expanded={asking > 0} aria-controls="ask-found" aria-activedescendant={asking > 0 ? `ask-found-${lit}` : undefined}
          />
        </span>
        {/* Where pages can be brought (the notes), the bar keeps to three buttons: + for files and pages, the mic, send;
            ⌘J is in its label. Elsewhere the shortcut is shown. */}
        {!dock && !draft && !focused && !about && !door && !pick?.offer && !extra && <kbd aria-hidden="true">{MOD}J</kbd>}
        {!about && extra}
        {!about && <AddButton attachments={attachments} where="bar" onDone={() => field.current?.focus()} />}
        <MicButton onText={(text) => { setDraft((now) => appendDictation(now, text)); field.current?.focus(); }} />
        {stopTarget && <StopRun key={stopTarget.id} run={stopTarget} onError={setError} />}
        {/* A phone's bar is narrow: the send button comes once there is something to send. */}
        {(hasMessage || (!stopTarget && !dock)) && <button type="submit" className="send" disabled={(!draft.trim() && !(attachments.ids.length && !about)) || sending || attachments.busy} aria-label={t("composer.send")}
          // The cursor stays in the field, so the button does what Enter would: the row that is lit.
          onMouseDown={(event) => event.preventDefault()}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h11M11 5l5 5-5 5" /></svg>
        </button>}
      </form>
    </div>
  );
}
