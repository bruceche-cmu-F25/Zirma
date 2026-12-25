import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { BroughtLink, Conversation, StateResponse } from "@zirma/protocol";
import { ApiError } from "../api.ts";
import { useClient } from "../client.tsx";
import { dropSent, handSent } from "../conversation/sentTurn.ts";
import { desktop } from "../desktop.ts";
import type { About, AskPlace, Door, PageLine, Picked, Scope, TalkHold } from "../shell/about.ts";
import { continues, PAGE_CONTINUE_MS } from "../shell/ask.ts";
import type { PageTalks } from "../shell/pageTalks.ts";
import type { PutIn } from "../shell/putIn.ts";
import type { PageView } from "../shell/pages.tsx";
import { firstSentences, forSpeech, say, voiceSettings } from "../speech/voice.ts";
import { useQuickTalk, type QuickTalk } from "../voice/useQuickTalk.ts";
import type { Brought, TalkFields } from "./talkFields.ts";
import type { Arrangement, Frame } from "./useArrangement.ts";
import type { Route } from "./usePages.ts";
import { useTell } from "../shell/Tell.tsx";
import { usePageTalks } from "./usePageTalks.ts";
import { usePagePicking, type PagePicking } from "./usePagePicking.ts";

export interface Talk {
  /** Says something to Zirma from outside its panel (the ask bar, the palette). It joins the open conversation
   * while that is recent, going straight into a turn that is still running; otherwise it starts a new one. */
  ask(text: string, attachments?: string[]): Promise<void>;
  /** From the palette: the answer comes out of the ask bar when it is there, else in the panel. */
  askAnywhere(text: string): void;
  /** What the user picked on the page to say something about: the bar's next words go to it (shell/about.ts). */
  about: About | null;
  setAbout(about: About | null): void;
  /** The page's door, while its label is in the line or the panel's input (PageLine.openDoor). */
  door: Door | null;
  setDoor(door: Door | null): void;
  /** What a page is given to ask about one thing on it. */
  line: PageLine;
  /** The conversations about the thing open on the page (notes-agent.md §3.1). */
  talks: PageTalks;
  /** The pages the next message is about, picked in the bar or the panel (notes-agent.md §3.5; PagePickContext). */
  pick: PagePicking;
  /** The turns whose answers the page in view shows itself (PageLine.show). */
  shown: ReadonlySet<string>;
  /** The conversation the page shows whole, if any: how one of its turns went is read there. */
  holding: string | null;
  /** The page that takes answers from the panel now, if any (PageLine.offerPut). */
  putIn: PutIn | null;
  /** Where you talk to Zirma, with the cursor in it: the ask bar when it is there (talking does not need the panel),
   * else the panel's composer. ⌘J, and the Mac app's hotkey. */
  focus(toggle?: boolean): void;
  /** For TalkFieldsContext: the ask bar and the composer put their fields here. */
  fields: RefObject<TalkFields>;
  /** Quick talk on a phone (docs/design/voice.md §1.1): hold the Zirma bubble, say it, let go. It joins the open
   * conversation while that is recent; the reply is said out loud and shows in the ask bar. */
  quick: QuickTalk;
  /** Where the page wants the bar, and what it says there (PageLine.placeAsk); null: under the page, as always. */
  place: AskPlace | null;
}

/** Talking to Zirma from the workspace: in words (the ask bar, the palette), about a thing on the page, or aloud. */
export function useTalk({ state, route, view, pageKey, arrangement, frame, openTurn }: {
  state: StateResponse;
  route: Pick<Route, "selected" | "go">;
  /** The page a question is asked from. */
  view: PageView | undefined;
  pageKey: string | undefined;
  arrangement: Pick<Arrangement, "phone" | "showZirma" | "showBar" | "setAsking">;
  frame: Pick<Frame, "solo" | "barHere">;
  /** Opens a conversation in the panel, at one of its replies when a run is named (useConversations). */
  openTurn(conversationId: string, runId?: string): void;
}): Talk {
  const api = useClient();
  const tell = useTell();
  const { conversations, runs } = state;
  const { selected, go } = route;
  const { phone, showZirma, showBar, setAsking } = arrangement;
  const { solo, barHere } = frame;
  // The same page and facts are the same context, whichever render they came from.
  const contextKey = view ? JSON.stringify(view.context) : "";
  const context = useMemo(() => (contextKey ? JSON.parse(contextKey) as PageView["context"] : undefined), [contextKey]);

  // A conversation about some pages (规整) is gone on with only on purpose: in the panel, or from the scope in the bar.
  // A question asked anywhere else starts a new one, so it is not held to those pages without the user seeing it.
  // Its latest turn that had some: a message can bring other pages (core runs.ts).
  const scopeOf = useCallback((id: string | null | undefined) => {
    if (!id) return null;
    let latest: (typeof runs)[number] | undefined;
    for (const run of runs) if (run.conversationId === id && run.context?.scope && (!latest || run.createdAt > latest.createdAt)) latest = run;
    return latest?.context?.scope ?? null;
  }, [runs]);
  const free = useCallback((id: string | null | undefined) => (id && !scopeOf(id) ? id : null), [scopeOf]);
  const isScoped = useCallback((id: string) => !!scopeOf(id), [scopeOf]);
  const openConversation = useCallback((id: string, runId?: string) => openTurn(id, runId), [openTurn]);
  const select = useCallback((id: string | null) => { go({ selected: id }); }, [go]);
  const selectedScope = scopeOf(selected);
  const startOver = useCallback(() => go({ selected: null }), [go]);
  const pick = usePagePicking({ selected: selected ?? null, scope: selectedScope, pageKey, onCleared: startOver });
  // What a message carries: the pages picked, when there are some to name.
  const asked = useMemo(() => (pick.scope ? { ...(context ?? { view: "note.list" }), scope: pick.scope } : context), [context, pick.scope]);
  /** The conversation the last question asked from here went to (usePageTalks holds it before any list has it). */
  const askedIn = useRef<string | null>(null);
  const justAsked = useCallback((id: string) => askedIn.current === id, []);
  const onPage = usePageTalks({ context, conversations, selected, select, open: openConversation, isScoped, justAsked });
  /** The open conversation a question goes on with, if any: the page's own for longer (PAGE_CONTINUE_MS). */
  const goesOn = useCallback((conversation: Conversation | undefined) => {
    const ours = !!conversation && onPage.list.some((one) => one.id === conversation.id);
    return free(continues(conversation, Date.now(), ours ? PAGE_CONTINUE_MS : undefined));
  }, [onPage.list, free]);
  // A page that shows its conversations itself (a goal's Desk, its Home): it says which one a question goes on
  // with, and puts out the one it went to.
  const [held, setHeld] = useState<TalkHold | null>(null);
  const holdTalks = useCallback((hold: TalkHold) => {
    setHeld(hold);
    return () => setHeld((now) => (now === hold ? null : now));
  }, []);
  const [place, setPlace] = useState<AskPlace | null>(null);
  const placeAsk = useCallback((next: AskPlace) => {
    setPlace(next);
    return () => setPlace((now) => (now === next ? null : now));
  }, []);
  /** The page that takes answers now, if any (PageLine.offerPut). Read when a question goes through a ref, as a page
   * may hold on to `say` from before it offered. */
  const [putIn, setPutIn] = useState<PutIn | null>(null);
  const putInNow = useRef(putIn);
  putInNow.current = putIn;
  const ask = useCallback(async (text: string, attachments?: string[], links?: readonly BroughtLink[]) => {
    // With pages picked it goes on with the conversation about pages that is open (changing them, when the chips
    // were changed); on a page that shows its conversations, with the one it says; otherwise with the one it would go
    // on with anyway.
    const target = pick.picked.length && pick.started ? selected : held ? held.goesOn : goesOn(conversations.find((conversation) => conversation.id === selected));
    // A question about some pages is a conversation to go on with at length: it shows in the panel, as 规整 did, or on
    // the page that shows its conversations.
    // On a page that shows the conversation itself the words show there at once, as words typed in a conversation do
    // (talk-views.md V1): handed to it while on their way when it is already going, else once the node names it.
    const show = (conversation: string, runId: string | null) => { if (held) handSent(conversation, { goal: text, files: [], ...(links?.length ? { links: [...links] } : {}), runId }); };
    const submit = () => {
      if (target) show(target, null);
      // Asked with one of the user's pages open: where their cursor is in it, for what Zirma puts in.
      const page = putInNow.current;
      const at = page && asked?.open?.id === page.page ? page.at() : null;
      const placed = at && asked?.open ? { ...asked, open: { ...asked.open, at } } : asked;
      // Saved links brought to it (「从链接里选」): this message's only.
      const context = links?.length ? { ...(placed ?? { view: "core.chat" }), links: [...links] } : placed;
      return api.submit(text, target ?? undefined, context, attachments).then(({ run }) => {
        askedIn.current = run.conversationId;
        // The node put it in another conversation than the one it was shown in (that one is gone): it goes from there.
        if (held && target && run.conversationId !== target) dropSent(target);
        show(run.conversationId, run.id);
        if (run.conversationId !== selected) go({ selected: run.conversationId });
        if (held) held.take(run.conversationId);
        else if (asked?.scope) showZirma();
      }, (reason: unknown) => {
        if (held && target) dropSent(target);
        throw reason;
      });
    };
    const working = target ? runs.find((run) => run.conversationId === target && run.state === "running") : undefined;
    // A turn that asked a question takes these words as its answer: as a new message they would queue behind it.
    const asking = target ? runs.find((run) => run.conversationId === target && run.request?.kind === "input") : undefined;
    // Words can join the turn that is working; files and links cannot, so with them it is the next message.
    if ((!working && !asking) || attachments?.length || links?.length) return submit();
    // It may have just finished: then it goes as a new message.
    const orSubmit = (reason: unknown) => {
      if (reason instanceof ApiError && reason.status === 409) return submit();
      throw reason;
    };
    // Words joining a turn still going: the page shows that conversation, wherever it was put.
    const joined = () => { if (held && target) held.take(target); };
    if (asking) await api.respond(asking.id, asking.request!.id, text).then(joined, orSubmit);
    else await api.steer(working!.id, text).then(joined, orSubmit);
  }, [conversations, runs, selected, go, asked, goesOn, pick.picked.length, pick.started, showZirma, held]);

  const askAnywhere = useCallback((text: string) => {
    if (phone && !solo) setAsking(true);
    else if (!barHere) showZirma();
    ask(text).catch((error: unknown) => tell.failed(error));
  }, [ask, phone, solo, barHere, showZirma, setAsking, tell]);

  const [about, setAbout] = useState<About | null>(null);
  // A page may have several parts that each show answers themselves (the two sheets of a desk): each part's turns
  // stand until that part says otherwise, so one part saying "none of mine" does not bring up the card for another's.
  const [shownBy, setShownBy] = useState<ReadonlyMap<string, readonly string[]>>(() => new Map());
  // A page's door is that page's: another page starts without one.
  const [door, setDoor] = useState<Door | null>(null);
  useEffect(() => { setAbout(null); setDoor(null); setShownBy(new Map()); }, [pageKey]);
  const show = useCallback((ids: readonly string[], by = "") => setShownBy((was) => {
    const had = was.get(by) ?? [];
    if (ids.length === had.length && ids.every((id, at) => id === had[at])) return was;
    const next = new Map(was);
    if (ids.length) next.set(by, [...ids]); else next.delete(by);
    return next;
  }), []);
  // The turns of a conversation the page shows itself are the page's too.
  const holding = held?.holding ?? null;
  const shown = useMemo<ReadonlySet<string>>(() => new Set([...[...shownBy.values()].flat(),
    ...(holding ? runs.filter((run) => run.conversationId === holding).map((run) => run.id) : [])]), [shownBy, holding, runs]);
  const attach = useCallback((next: About | null, how?: { show?: boolean }) => {
    setAbout(next);
    // A thing picked on the page is what the words are about now, not the page's door.
    if (next) setDoor(null);
    // The bar is where the words are written.
    if (next && how?.show !== false) showBar();
  }, [showBar]);
  /** A question about one thing on the page. It joins the open conversation only while that is recent and at rest. */
  const askPicked = useCallback(async (goal: string, picked: Picked, how?: { conversation?: string | null }) => {
    const open = conversations.find((conversation) => conversation.id === selected);
    const target = how?.conversation !== undefined ? how.conversation : open && !open.busy && !open.attention ? goesOn(open) : null;
    const { run } = await api.submit(goal, target ?? undefined, context ? { ...context, selection: picked } : undefined);
    askedIn.current = run.conversationId;
    if (run.conversationId !== selected) go({ selected: run.conversationId });
    return run.id;
  }, [conversations, selected, go, context, goesOn]);
  /** Words the page has put down as they stand: said with that thing named, in a turn of their own (core archives
   * its conversation from the start). Nothing is opened or selected: the page shows what comes of it. */
  const land = useCallback(async (words: string, picked: Picked) => {
    if (!context) throw new Error("No page to put words down on");
    const { run } = await api.submit(words, undefined, { ...context, selection: { ...picked, action: "landed" } });
    return { id: run.id, conversation: run.conversationId };
  }, [context]);
  const showTurn = useCallback((conversation: string) => {
    go({ selected: conversation });
    api.updateConversation(conversation, { archived: false }).catch((error: unknown) => tell.failed(error));
  }, [go, tell]);
  const revisePicked = useCallback(async (proposalId: string, text: string, picked: Picked) => {
    const { run } = await api.revise(proposalId, text, context ? { ...context, selection: picked } : undefined);
    if (run && run.conversationId !== selected) go({ selected: run.conversationId });
    return run?.id ?? null;
  }, [selected, go, context]);
  /** A question about some pages the user chose: its own conversation, shown in the panel. */
  const talkAbout = useCallback(async (goal: string, how: { conversation: string | null; scope: Scope }) => {
    const { run } = await api.submit(goal, how.conversation ?? undefined, { ...(context ?? { view: "note.list" }), scope: how.scope });
    askedIn.current = run.conversationId;
    go({ selected: run.conversationId });
    showZirma();
    return run.conversationId;
  }, [go, context, showZirma]);
  const fields = useRef<TalkFields>({ bar: null, composer: null });
  const focus = useCallback((toggle = false) => {
    const bar = fields.current.bar;
    if (bar) {
      if (toggle && document.activeElement === bar) bar.blur();
      else bar.focus();
      return;
    }
    showZirma();
    // The composer is drawn with the panel, a frame from now.
    requestAnimationFrame(() => fields.current.composer?.focus());
  }, [showZirma]);
  // A new conversation on the page: the cursor goes where the words are written, the bar or the panel's composer.
  const fresh = onPage.fresh;
  const pageTalks = useMemo<PageTalks>(() => ({ ...onPage, fresh: () => { fresh(); requestAnimationFrame(() => focus()); } }), [onPage, fresh, focus]);
  const focusLine = useCallback(() => {
    setAbout(null);
    // On a phone the bar is drawn when asked for, a frame from now.
    if (!fields.current.bar) showBar();
    requestAnimationFrame(() => focus());
  }, [focus, showBar]);
  /** The door's label goes where the words are written: the bar, or the panel's input while the panel is open, which
   * stays open (one-line.md 7.3). The cursor follows it there, a frame from now, once the label is drawn. */
  const openDoor = useCallback((next: Door | null) => {
    setDoor(next);
    if (!next) return;
    setAbout(null);
    requestAnimationFrame(() => focus());
  }, [focus]);
  const scoped = useMemo(() => (selected && selectedScope ? { conversation: selected, scope: selectedScope } : null), [selected, selectedScope]);
  const leave = useCallback(() => { setAbout(null); go({ selected: null }); }, [go]);
  const offerPut = useCallback((offer: PutIn) => {
    setPutIn(offer);
    return () => setPutIn((now) => (now === offer ? null : now));
  }, []);
  const { offerPages, set: setPicked, picked } = pick;
  /** Words and files put where the user writes to Zirma (the bar, else the panel's input), the cursor there. */
  const bring = useCallback((input: Brought) => {
    focusLine();
    // The field is drawn, or drawn again for the bar, a frame from now.
    requestAnimationFrame(() => { const into = fields.current.bring; (into?.bar ?? into?.composer)?.(input); });
  }, [focusLine]);
  const line = useMemo<PageLine>(() => ({
    about: about?.key ?? null, attach, focus: focusLine, door, openDoor, ask: askPicked, land, showTurn, talk: talkAbout, revise: revisePicked, show, open: openConversation, scoped, leave, talks: pageTalks,
    offerPages, picked, pick: setPicked, offerPut, bring, say: askAnywhere, placeAsk, holdTalks,
  }), [about?.key, attach, focusLine, door, openDoor, askPicked, land, showTurn, talkAbout, revisePicked, show, openConversation, scoped, leave, pageTalks, offerPages, picked, setPicked, offerPut, bring, askAnywhere, placeAsk, holdTalks]);
  useEffect(() => desktop?.onFocusComposer(() => focus()), [focus]);

  const quick = useQuickTalk({
    conversation: () => goesOn(conversations.find((conversation) => conversation.id === selected)) ?? undefined,
    remember: (id) => { if (id !== selected) go({ selected: id }); },
    context: () => context ?? { view: "core.voice" },
    runs,
    onReply: (run) => {
      setAsking(true);
      if (run.request) return;
      const reply = run.outcome?.reply;
      if (reply && !voiceSettings().muted) void say(api, firstSentences(forSpeech(reply), 2).text, { key: `reply:${run.id}` });
    },
  });

  return { ask, askAnywhere, about, setAbout, door, setDoor, line, talks: pageTalks, pick, shown, holding, putIn, focus, fields, quick, place };
}
