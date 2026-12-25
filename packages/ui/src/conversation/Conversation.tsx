import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { ConversationDetail, CoreEvent, Run, ViewContext } from "@zirma/protocol";
import { runIs } from "@zirma/protocol";
import { mergeHistory } from "./conversationHistory.ts";
import { ApiError } from "../api.ts";
import { useClient } from "../client.tsx";
import { AddButton, BroughtChips, PageChips, PagePicker } from "../shell/PagePicker.tsx";
import { DoorLabel, useDoor } from "../shell/Door.tsx";
import { useBringLinks } from "../shell/bringLinks.ts";
import { useHint, usePagePick, withPageDrop } from "../shell/pagePick.ts";
import { t } from "../i18n/index.ts";
import { TalkPaper } from "./TalkPaper.tsx";
import { StopRun, stoppableRun } from "./StopRun.tsx";
import { pausedBefore, turnTime } from "../shell/talkTime.ts";
import { SelectionActions, type SelectionExtra } from "./SelectionActions.tsx";
import { SkillInput } from "./SkillInput.tsx";
import { Icon } from "../shell/icons.tsx";
import { MicButton } from "../voice/MicButton.tsx";
import { appendDictation } from "../voice/wav.ts";
import { AttachChips, useComposer } from "./attach.tsx";
import { useTalkField } from "../workspace/talkFields.ts";
import { sends } from "../prefs.ts";
import { dropSent, handSent, handedSent, landed, onSent, type SentTurn } from "./sentTurn.ts";
import { useProblem } from "../shell/Problem.tsx";
import { SentTurnView, Turn, type TurnLinks, type TurnVersions } from "./Turn.tsx";
import { ConversationHead, SessionSettings, UNTUNED, type SessionToolbar, type Tuned } from "./SessionBar.tsx";

/** The same empty list each time, so a turn with nothing recorded is not redrawn for a new one. */
const NO_EVENTS: CoreEvent[] = [];

const MESSAGE_LIMIT = 8000;
const quoteText = (text: string) => text.split("\n").map((line) => `> ${line}`).join("\n");
/** Where a question was asked: the page, and the thing open on it. */
const placeOf = (context: ViewContext | null | undefined) => (context ? `${context.view}\n${context.open?.id ?? ""}` : "");

/** A turn as `under` is told of it: what it did, the one after it, and whether it is the conversation's first. */
export interface TurnShown { run: Run; receipts: readonly CoreEvent[]; next: Run | undefined; first: boolean }

export interface ConversationProps {
  preferredModel?: string | null;
  /** null: a new conversation, started by the first message. */
  id: string | null;
  highlighted: ReadonlySet<string>;
  /** The page a message sent now is asked from; nothing when no page is in view. */
  context?: ViewContext;
  /** Questions to offer, from that page. */
  suggestions: string[];
  /** A page's title by its key, in the current language; for pages this device no longer has, the title saved with the run. */
  pageTitle(view: string): string | undefined;
  /** An automation's name by its id, for runs it started; nothing once it is deleted. */
  automationTitle(id: string): string | undefined;
  onEvent(listener: (event: CoreEvent) => void): () => void;
  /** Opens a module's page: the user clicked a link to it (one a run put under its reply, or the scope line). */
  onView(module: string, view: string): void;
  onStarted(conversationId: string): void;
  /** In Zirma's panel beside a daily page: the words and what was done, and nothing about the model. No title and
   * usage row, no model and thinking under the composer, and suggestions only before the first question. */
  slim?: boolean;
  /** The model, thinking and speed under the composer even when slim (the Chats page). A new conversation picks
   * them before its first message, which carries them. */
  tuning?: boolean;
  sessionToolbar?: SessionToolbar;
  /** Its words are written in the ask bar at its foot (a conversation on a goal's desk or its overview,
   * docs/design/workbench.md §16.17 6, 7): no composer of its own and nothing offered to ask, and words picked in a
   * reply to follow up on go to the bar, quoted. */
  outside?: { quote(text: string): void };
  /** One more thing the page does with words picked in a reply, beside 追问 and 解释 (a long-term thing's 「记进笔记」,
   * desk.md v0.8 §15.3). */
  pickAction?: SelectionExtra;
  /** A head drawn over the turns (the Chats page, talk-views.md §2.1 1), given the name of the page its first question
   * was asked on, once that question is loaded and was asked on one. */
  head?(from: string | null, title: string | undefined): ReactNode;
  /** Under a turn, what its page draws of it (a goal's main thread: the drafts Zirma wrote in that turn, §4.1 4; what it
   * found and kept, §17.3). `drawn`: whether the page draws a receipt itself there, so that the turn does not list it too;
   * the same function each time. */
  under?(turn: TurnShown): ReactNode;
  drawn?(event: CoreEvent): boolean;
  /** What the user said in a turn, where its message is more than that (a change asked of a draft). */
  said?(runId: string): string | undefined;
}

export function Conversation({ id, preferredModel, highlighted, context, suggestions, pageTitle, automationTitle, onEvent, onView, onStarted, slim, tuning, sessionToolbar, outside, pickAction, head, under, drawn, said }: ConversationProps) {
  const api = useClient();
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  // Picked for a conversation not started yet; its first message carries it.
  const [pending, setPending] = useState<Tuned>(UNTUNED);
  // The message just sent, shown until its turn loads; a new conversation's comes from the page it was typed on.
  const [sent, setSent] = useState<SentTurn | null>(() => handedSent(id));
  const { store, text: draft, sending, attachments } = useComposer(sessionToolbar && id ? id : undefined);
  // Pages brought into the next message (notes-agent.md §3.5): not in a development session, which has its own files.
  const pagePick = usePagePick();
  const pick = sessionToolbar ? null : pagePick;
  // A page dragged from the notes tree onto the input is brought into the next message; files are attached.
  const dropping = withPageDrop(pick, attachments);
  const setDraft = store.setText;
  const [error, setError] = useProblem();
  // The page's door, while Zirma's panel is open beside the page: its label is in this input, and words said here go
  // the page's way (one-line.md 7.3).
  const doorPort = useDoor();
  const door = outside ? null : doorPort?.door ?? null;
  const list = useRef<HTMLOListElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  // What the page puts in the input (the ways to start an empty page, files dropped there).
  useTalkField("composer", field, (input) => {
    if (input.files?.length) attachments.add(input.files);
    if (input.text !== undefined) setDraft(input.text);
  });
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const readingEarlier = useRef(false);
  const anchor = useRef<{ element: HTMLElement; top: number } | null>(null);
  // The latest onView, without being a reason to load again: the parent hands a new function on every render, and
  // reloading for it emptied the list on every streamed word.
  const view = useRef(onView);
  view.current = onView;
  const titles = useRef(pageTitle);
  titles.current = pageTitle;
  // The links a turn offers to the pages its run pointed at (show_view). Zirma never switches the page itself: the
  // user is in the middle of something there. Stable, so a turn is not drawn again for it.
  const links = useMemo<TurnLinks>(() => ({ open: (module, page) => view.current(module, page), title: (key) => titles.current(key) }), []);

  useEffect(() => {
    setDetail(null);
    if (!id) return;
    let alive = true;
    let timer: number | undefined;
    let fetched = false;
    let loading = false;
    let refresh = false;
    const changed = new Set<string>();
    // New runs and changes to already paged-in turns arrive over the same event stream. Refresh only
    // the affected runs, in order, so an older response can never replace a newer state.
    const load = async () => {
      if (!alive || loading) return;
      loading = true;
      const ids = [...changed].slice(0, 64);
      for (const key of ids) changed.delete(key);
      refresh = false;
      try {
        const next = await api.conversation(id, fetched ? { runs: ids } : undefined);
        if (!alive) return;
        setDetail((current) => current ? mergeHistory(current, next, false) : next);
        fetched = true;
      } catch (reason) {
        if (alive) setError(reason instanceof ApiError && reason.code === "needs_dev" ? t("dev.needsScope") : reason);
        // A subsequent event or reconnection retries any missing updates.
        for (const key of ids) changed.add(key);
        return;
      } finally {
        loading = false;
      }
      if (alive && (refresh || changed.size)) void load();
    };
    void load();
    const off = onEvent((event) => {
      // Anything about this conversation or any run may concern it; reloading is cheap and local.
      if (event.subject !== `conversation:${id}` && !event.runId) return;
      if (event.runId) changed.add(event.runId);
      refresh = true;
      if (timer === undefined) timer = window.setTimeout(() => { timer = undefined; void load(); }, 100);
    });
    return () => { alive = false; window.clearTimeout(timer); off(); };
  }, [id, onEvent]);

  // A turn's other versions (regenerated or edited) stay out of the line until R3 shows a switch for them.
  const runs = useMemo(() => (detail?.runs ?? []).filter((run) => !run.setAside), [detail?.runs]);
  // The stand-in, while its turn has not loaded. Opened again before its turn loaded here (put away just after asking),
  // the page is handed it while the history it loads has the turn already: it is never drawn beside its own turn, not
  // even for the one frame before it is dropped.
  const sentNow = sent && !landed(sent, (detail?.runs ?? []).map((run) => run.id)) ? sent : null;
  useEffect(() => {
    if (!sent || sentNow) return;
    setSent(null);
    if (id) dropSent(id);
  }, [sent, sentNow, id]);
  const working = runs.find((run) => run.state === "running");
  const stopTarget = stoppableRun(runs);
  // The last turn's versions: every run of its group, set-aside ones included, oldest first.
  const lastTurn = runs.at(-1);
  const busyHere = runs.some((run) => runIs(run.state, "going") || !!run.request);
  const lastVersions = useMemo<TurnVersions | undefined>(() => {
    if (!lastTurn || lastTurn.automationId) return undefined;
    const root = lastTurn.versionOf ?? lastTurn.id;
    const group = (detail?.runs ?? []).filter((run) => (run.versionOf ?? run.id) === root)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || (a.historyOrder ?? 0) - (b.historyOrder ?? 0));
    const again = !!lastTurn && detail?.again === lastTurn.id && !sessionToolbar;
    return again || group.length > 1 ? { again, group, canSwitch: !busyHere } : undefined;
  }, [lastTurn, detail?.runs, detail?.again, busyHere, sessionToolbar]);
  // A turn waiting on the user holds the conversation: a new message would queue behind it and never start. So
  // words typed while it asks a question are the answer to that question; a yes-or-no on a change stays a button.
  const waitingOn = runs.find((run) => run.request);
  const asking = waitingOn?.request?.kind === "input" ? waitingOn : undefined;
  // The turns are drawn once there are any: until then the page says how to start.
  const listed = (!!id && runs.length > 0) || !!sentNow;
  // Following a reply keeps its end in view. Someone else's new turn does not interrupt a reader in the past.
  const atEnd = useRef(true);
  // Scrolled up away from the end: a button brings the reader back to the latest.
  const [away, setAway] = useState(false);
  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    const far = el.scrollHeight - el.scrollTop - el.clientHeight > el.clientHeight / 2;
    setAway((was) => (was === far ? was : far));
  };
  // A message handed to it while it is open (asked in the app's bar under a page that shows it) shows at once, as one
  // typed here does; and goes, if it was not sent after all.
  useEffect(() => id ? onSent(id, (next) => {
    if (next) { atEnd.current = true; setAway(false); }
    setSent(next);
  }) : undefined, [id]);
  const toLatest = () => {
    const el = list.current;
    if (!el) return;
    atEnd.current = true;
    setAway(false);
    el.scrollTo({ top: el.scrollHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  useLayoutEffect(() => {
    const el = list.current;
    const saved = anchor.current;
    if (el && saved && el.contains(saved.element)) {
      el.scrollTop += saved.element.getBoundingClientRect().top - saved.top;
      anchor.current = null;
    } else if (el && atEnd.current) {
      el.scrollTop = el.scrollHeight;
    }
  });
  /** A reply being written got longer (a turn says so itself): its end stays in view for someone reading there. */
  const follow = useCallback(() => {
    const el = list.current;
    if (el && atEnd.current && !anchor.current) el.scrollTop = el.scrollHeight;
  }, []);
  // Made shorter (a phone's keyboard came up, the box grew a line), the list keeps its top in place and loses its end:
  // someone reading there is kept at it.
  useEffect(() => {
    const el = list.current;
    if (!listed || !el) return;
    const observer = new ResizeObserver(follow);
    observer.observe(el);
    return () => observer.disconnect();
  }, [listed, follow]);

  const loadEarlier = async () => {
    const listElement = list.current;
    if (!id || !detail?.nextCursor || !listElement || readingEarlier.current) return;
    readingEarlier.current = true;
    setLoadingEarlier(true);
    try {
      const page = await api.conversation(id, { before: detail.nextCursor });
      if (list.current !== listElement) return;
      const top = listElement.getBoundingClientRect().top;
      const visible = [...listElement.querySelectorAll<HTMLElement>(".turn")].find((turn) => turn.getBoundingClientRect().bottom > top);
      if (visible) anchor.current = { element: visible, top: visible.getBoundingClientRect().top };
      atEnd.current = false;
      setDetail((current) => current && mergeHistory(current, page, true));
    } catch (reason) {
      if (list.current === listElement) setError(reason);
    } finally {
      readingEarlier.current = false;
      setLoadingEarlier(false);
    }
  };

  const followUp = (text: string) => {
    if (outside) { outside.quote(`${quoteText(text)}\n\n`); return; }
    const next = `${quoteText(text)}\n\n${store.snapshot().text}`;
    if (next.length > MESSAGE_LIMIT) { setError(t("conv.quoteTooLong")); return; }
    setError(null);
    flushSync(() => setDraft(next));
    field.current?.focus();
    field.current?.setSelectionRange(next.length, next.length);
  };

  const explain = (text: string) => {
    if (!id) return;
    const goal = `${t("conv.explainPrompt")}\n\n${quoteText(text)}`;
    if (goal.length > MESSAGE_LIMIT) { setError(t("conv.quoteTooLong")); return; }
    setError(null);
    atEnd.current = true;
    setAway(false);
    // An explanation is its own turn. The draft, its files and any pending answer belong to the composer.
    void api.submit(goal, id).catch((reason: Error) => setError(reason));
  };

  // Saved links brought to the next message (「从链接里选」, shell/bringLinks.ts): like files, they make it a turn of its own.
  const bring = useBringLinks();
  const brought = outside ? [] : bring?.brought("panel") ?? [];
  const steerTarget = attachments.ids.length || brought.length ? undefined : working;
  const answerTarget = attachments.ids.length || brought.length ? undefined : asking;
  const hasMessage = !!draft.trim() || attachments.items.length > 0 || brought.length > 0;
  const sendDisabled = (!draft.trim() && !attachments.ids.length && !brought.length) || sending || attachments.busy;
  const sendLabel = t(answerTarget ? "req.answer" : steerTarget ? "composer.steer" : working ? "composer.afterTurn" : "composer.send");
  const send = (text = draft, timing: "default" | "afterTurn" = "default") => {
    // Files alone are a message too: they go with a few words of their own.
    const files = attachments.ids;
    // Files alone on an empty page of the notes: the first way to start one (notes-agent.md §3.3b #2).
    const goal = text.trim() || (files.length ? pick?.offer?.alone ?? t("attach.look") : brought.length ? t("bring.look") : "");
    const links = [...brought];
    if (!goal || attachments.busy) return;
    // With the page's door open, plain words are the page's to put down, as they are from the bar under it.
    const put = door && !files.length && !links.length ? doorPort?.take?.(goal) ?? null : null;
    if (put) {
      if (store.snapshot().text === text) setDraft("");
      doorPort?.close();
      setError(null);
      put.catch((reason: unknown) => { setError(reason); if (!store.snapshot().text) setDraft(goal); });
      return;
    }
    if (!store.beginSend()) return;
    atEnd.current = true;
    setAway(false);
    setError(null);
    const picked = !id && (pending.model || pending.thinking || pending.speed)
      ? { model: pending.model, thinking: pending.thinking, speed: pending.speed } : undefined;
    // A message that becomes a turn of its own shows at once, with the box emptied, not when the node has answered:
    // on a slow network the page would otherwise not change for seconds. Words added to a turn at work, or an answer to
    // its question, show on that turn as they did.
    const newTurn = timing === "afterTurn" || (!answerTarget && !steerTarget);
    const shown = attachments.items.flatMap((item) => item.state === "ready" && item.file && files.includes(item.file.id) ? [item.file] : []);
    if (newTurn) {
      setSent({ goal, files: shown, ...(links.length ? { links } : {}), runId: null });
      if (store.snapshot().text === text) setDraft("");
    }
    const scope = pick?.scope;
    const scoped = scope ? { ...(context ?? { view: "note.list" }), scope } : context;
    const asked = links.length ? { ...(scoped ?? { view: "core.chat" }), links } : scoped;
    const submit = () => api.submit(goal, id ?? undefined, asked, files, picked).then(({ run }) => {
      const turn = { goal, files: shown, ...(links.length ? { links } : {}), runId: run.id };
      if (newTurn) setSent(turn);
      if (!id) {
        handSent(run.conversationId, turn);
        onStarted(run.conversationId);
      }
    });
    // The target may have just finished, or the question been answered elsewhere. Keep the words as a follow-up.
    const orSubmit = (reason: unknown) => {
      if (reason instanceof ApiError && reason.status === 409) return submit();
      throw reason;
    };
    const attempt = timing === "default" && answerTarget ? api.respond(answerTarget.id, answerTarget.request!.id, goal).then(() => undefined, orSubmit)
      : timing === "default" && steerTarget ? api.steer(steerTarget.id, goal).then(() => undefined, orSubmit)
      : submit();
    attempt
      .then(() => { store.sent(text, files); if (links.length) bring?.sent("panel"); if (door) doorPort?.close(); })
      .catch((reason: Error) => {
        setError(reason);
        // Not sent: the words go back in the box, unless something new was typed there meanwhile.
        if (newTurn) {
          setSent(null);
          if (!store.snapshot().text) setDraft(text);
        }
      })
      .finally(() => store.endSend());
  };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Backing out of an empty input takes the page's door back.
    if (door && !draft && (event.key === "Escape" || event.key === "Backspace")) { event.preventDefault(); doorPort?.close(); return; }
    // Enter sends and Shift+Enter breaks the line, or ⌘Enter sends (Settings → General); never while an IME is composing.
    if (sends(event)) {
      event.preventDefault();
      send();
    }
  };

  // A page's name, the thing open on it first: 「学习计划」, not 「笔记」.
  const placeName = (asked: ViewContext) => asked.open?.title ?? pageTitle(asked.view) ?? asked.title ?? asked.view;
  // Which page a question came from, said once each time it changes, not on every turn.
  const startedBy = (run: Run) => run.automationId
    ? t("auto.fromAt", { name: automationTitle(run.automationId) ?? t("auto.removed"), at: new Date(run.createdAt).toTimeString().slice(0, 5) })
    : undefined;
  // Leaving the page is said too: a question asked with Zirma across the window is not about the page before it. Where
  // the first was asked the head says already (talk-views.md §2.1 2), unless it is open beside another page now.
  const askedOn = (run: Run, previous: Run | undefined) => {
    if (run.automationId) return undefined;
    if (previous ? placeOf(run.context) === placeOf(previous.context) : !context || !run.context || placeOf(run.context) === placeOf(context)) return undefined;
    if (run.context?.view === "core.voice") return t("conv.askedByVoice");
    if (run.context) return t("conv.askedFrom", { page: placeName(run.context) });
    return t("conv.askedHere");
  };
  // Where its first question was asked, for a head of its own: known once that question is loaded.
  const first = detail && !detail.nextCursor ? runs[0] : undefined;
  const from = first?.context && first.context.view !== "core.voice" ? placeName(first.context) : null;
  // Something put in the input on a page that offers ways to start one: those, whatever was said before (§3.3b #2).
  const begin = pick?.offer && attachments.items.length > 0 ? pick.offer.begin : null;
  const chips = begin ?? suggestions;
  // With the page's door open its three sayings are offered whatever was said before: they are what the door is for.
  const offer = !outside && !working && !sending && chips.length > 0 && (!!begin || !!door || !slim || runs.length === 0);
  /** The page's sayings go into the input, to be changed or sent, as they do over the bar (one-line.md 7.4); the ways to
   * start something put in are sent as they are. */
  const fill = (text: string) => {
    setDraft(text);
    const el = field.current;
    el?.focus();
    requestAnimationFrame(() => el?.setSelectionRange(text.length, text.length));
  };
  const hint = useHint(pick?.offer);
  // A conversation about some pages of the notes (规整): it answers only from them, every turn, so it says so above
  // its turns; saving it as a page is done on the notes page.
  const scope = runs.find((run) => run.context?.scope)?.context?.scope;

  return (
    <section className="conversation" data-slim={slim || undefined} aria-label={detail?.conversation.title ?? t("conv.new")}>
      {slim && <TalkPaper busy={!waitingOn && (busyHere || !!sentNow?.runId)} />}
      {head?.(from, detail?.conversation.title)}
      {!slim && !head && <ConversationHead title={id ? detail?.conversation.title ?? "…" : t("conv.new")} detail={detail} sessionToolbar={sessionToolbar} />}
      {scope && (
        <div className="conv-scope" role="note">
          <Icon name="link" />
          <span>{t("conv.scope", { title: scope.title, n: scope.pages.length })}</span>
          <button type="button" className="link" onClick={() => onView("note", "list")}>{t("conv.scope.open")}</button>
        </div>
      )}
      {!listed ? (
        <div className="empty">
          <p className="empty-title">{t("conv.emptyTitle")}</p>
          <p className="quiet">{t("conv.emptyHint")}</p>
        </div>
      ) : (
        <ol className="turns" ref={list} onScroll={onScroll}>
          {detail?.nextCursor && <li className="earlier-turns">
            <button className="link" type="button" disabled={loadingEarlier} onClick={loadEarlier}>{t(loadingEarlier ? "auto.loading" : "conv.earlier")}</button>
          </li>}
          {runs.map((run, index) => (
            <Turn key={run.id} run={run} unread={detail?.conversation.unreadReplyId === run.id} receipts={detail?.receipts[run.id] ?? NO_EVENTS} activity={detail?.activity[run.id] ?? NO_EVENTS}
              files={detail?.files?.[run.id]} onGrow={follow} highlighted={highlighted.has(run.id)} askedOn={askedOn(run, runs[index - 1])} startedBy={startedBy(run)} latest={index === runs.length - 1 && !sentNow} held={!!waitingOn && waitingOn.id !== run.id}
              versions={index === runs.length - 1 ? lastVersions : undefined} links={links}
              pause={pausedBefore(runs[index - 1]?.createdAt, run.createdAt) ? turnTime(run.createdAt) : undefined} said={said?.(run.id)} drawn={drawn} />
          )).flatMap((turn, index) => {
            const run = runs[index]!;
            const below = under?.({ run, receipts: detail?.receipts[run.id] ?? NO_EVENTS, next: runs[index + 1], first: index === 0 && !detail?.nextCursor });
            return below ? [turn, <li key={`${run.id}:under`} className="turn-under">{below}</li>] : [turn];
          })}
          {sentNow && <SentTurnView sent={sentNow} />}
        </ol>
      )}
      {id && runs.length > 0 && <SelectionActions list={list} onFollowUp={followUp} onExplain={explain} extra={pickAction} />}
      {away && id && runs.length > 0 && (
        <div className="to-latest-wrap">
          <button type="button" className="to-latest" onClick={toLatest} aria-label={t("conv.toLatest")} title={t("conv.toLatest")}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v11M5 10l5 5 5-5" /></svg>
          </button>
        </div>
      )}
      {offer && (
        // Words being typed put them out of sight, not out of the column: what is over them would sink into their row.
        <div className="suggestions" data-unseen={!!draft.trim() || undefined} role="group" aria-label={t("chips.label")}>
          {chips.map((text) => <button type="button" key={text} className="suggestion" onMouseDown={(event) => event.preventDefault()} onClick={() => (begin ? send(text) : fill(text))}>{text}</button>)}
        </div>
      )}
      {!outside && <form className="composer" onSubmit={(event) => { event.preventDefault(); send(); }} onPaste={attachments.onPaste} onDrop={dropping.onDrop} onDragOver={dropping.onDragOver}>
        {pick && <PagePicker where="panel" onDone={() => field.current?.focus()} />}
        {pick && <PageChips />}
        <BroughtChips where="panel" />
        <AttachChips attachments={attachments} />
        {door && <div className="composer-door"><DoorLabel door={door} onClose={() => { doorPort?.close(); field.current?.focus(); }} /></div>}
        <SkillInput
          field={field}
          skills={!!sessionToolbar && !asking}
          value={draft}
          onValueChange={(value) => { setDraft(value); if (pick?.editing === "panel") pick.edit(null); }}
          onKeyDown={onKey}
          rows={Math.min(6, Math.max(1, draft.split("\n").length))}
          placeholder={door ? door.hint : answerTarget ? t("composer.answer") : steerTarget ? t("composer.working") : id ? t("composer.continue") : hint ?? t("composer.new")}
          aria-label={door ? door.label : t("composer.label")}
          maxLength={MESSAGE_LIMIT}
        />
        <div className="composer-bar">
          <span className="grow" />
          <AddButton attachments={attachments} where="panel" onDone={() => field.current?.focus()} />
          <MicButton onText={(words) => { setDraft((now) => appendDictation(now, words)); field.current?.focus(); }} />
          <span className="composer-send-actions">
            {steerTarget && hasMessage && <button type="button" className="send-after" disabled={sendDisabled} onClick={() => send(draft, "afterTurn")}>
              {t("composer.afterTurn")}
            </button>}
            {stopTarget && <StopRun key={stopTarget.id} run={stopTarget} onError={setError} />}
            {(!stopTarget || hasMessage) && <button type="submit" className="send" disabled={sendDisabled} aria-label={sendLabel} title={sendLabel}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h11M11 5l5 5-5 5" /></svg>
            </button>}
          </span>
        </div>
      </form>}
      {!outside && (!slim || tuning) && (id ? detail && <SessionSettings conversation={detail.conversation} preferredModel={preferredModel} onChange={(patch) => {
        setError(null);
        api.updateConversation(id, patch).catch((reason: Error) => setError(reason));
      }} /> : <SessionSettings conversation={pending} preferredModel={preferredModel} onChange={(patch) => setPending((now) => ({ ...now, ...patch }))} />)}
      {error && <p className="problem small composer-error" role="alert">{error}</p>}
    </section>
  );
}
