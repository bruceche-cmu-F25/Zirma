import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Conversation, StateResponse } from "@zirma/protocol";
import { ApiError } from "../api.ts";
import { useClient } from "../client.tsx";
import { desktop } from "../desktop.ts";
import type { About, PageLine, Picked, Scope } from "../shell/about.ts";
import { continues, PAGE_CONTINUE_MS } from "../shell/ask.ts";
import type { PageTalks } from "../shell/pageTalks.ts";
import type { PutIn } from "../shell/putIn.ts";
import type { PageView } from "../shell/pages.tsx";
import { firstSentences, forSpeech, say, voiceSettings } from "../speech/voice.ts";
import { useQuickTalk, type QuickTalk } from "../voice/useQuickTalk.ts";
import type { TalkFields } from "./talkFields.ts";
import type { Arrangement, Frame } from "./useArrangement.ts";
import type { Route } from "./usePages.ts";
import { useTell } from "../shell/Tell.tsx";
import { usePageTalks } from "./usePageTalks.ts";

export interface Talk {
  /** Says something to Zirma from outside its panel (the ask bar, the palette). It joins the open conversation
   * while that is recent, going straight into a turn that is still running; otherwise it starts a new one. */
  ask(text: string, attachments?: string[]): Promise<void>;
  /** From the palette: the answer comes out of the ask bar when it is there, else in the panel. */
  askAnywhere(text: string): void;
  /** What the user picked on the page to say something about: the bar's next words go to it (shell/about.ts). */
  about: About | null;
  setAbout(about: About | null): void;
  /** What a page is given to ask about one thing on it. */
  line: PageLine;
  /** The conversations about the thing open on the page (notes-agent.md §3.1). */
  talks: PageTalks;
  /** The turns whose answers the page in view shows itself (PageLine.show). */
  shown: ReadonlySet<string>;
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
  const scopeOf = useCallback((id: string | null | undefined) => (id ? runs.find((run) => run.conversationId === id && run.context?.scope)?.context?.scope ?? null : null), [runs]);
  const free = useCallback((id: string | null | undefined) => (id && !scopeOf(id) ? id : null), [scopeOf]);
  const isScoped = useCallback((id: string) => !!scopeOf(id), [scopeOf]);
  const openConversation = useCallback((id: string, runId?: string) => openTurn(id, runId), [openTurn]);
  const select = useCallback((id: string | null) => { go({ selected: id }); }, [go]);
  const onPage = usePageTalks({ context, conversations, selected, select, open: openConversation, isScoped });
  /** The open conversation a question goes on with, if any: the page's own for longer (PAGE_CONTINUE_MS). */
  const goesOn = useCallback((conversation: Conversation | undefined) => {
    const ours = !!conversation && onPage.list.some((one) => one.id === conversation.id);
    return free(continues(conversation, Date.now(), ours ? PAGE_CONTINUE_MS : undefined));
  }, [onPage.list, free]);
  const ask = useCallback(async (text: string, attachments?: string[]) => {
    const target = goesOn(conversations.find((conversation) => conversation.id === selected));
    const submit = () => api.submit(text, target ?? undefined, context, attachments).then(({ run }) => { if (run.conversationId !== selected) go({ selected: run.conversationId }); });
    const working = target ? runs.find((run) => run.conversationId === target && run.state === "running") : undefined;
    // A turn that asked a question takes these words as its answer: as a new message they would queue behind it.
    const asking = target ? runs.find((run) => run.conversationId === target && run.request?.kind === "input") : undefined;
    // Words can join the turn that is working; files cannot, so with files it is the next message.
    if ((!working && !asking) || attachments?.length) return submit();
    // It may have just finished: then it goes as a new message.
    const orSubmit = (reason: unknown) => {
      if (reason instanceof ApiError && reason.status === 409) return submit();
      throw reason;
    };
    if (asking) await api.respond(asking.id, asking.request!.id, text).then(() => undefined, orSubmit);
    else await api.steer(working!.id, text).then(() => undefined, orSubmit);
  }, [conversations, runs, selected, go, context, goesOn]);

  const askAnywhere = useCallback((text: string) => {
    if (phone && !solo) setAsking(true);
    else if (!barHere) showZirma();
    ask(text).catch((error: unknown) => tell.failed(error));
  }, [ask, phone, solo, barHere, showZirma, setAsking, tell]);

  const [about, setAbout] = useState<About | null>(null);
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => { setAbout(null); setShown(new Set()); }, [pageKey]);
  const show = useCallback((ids: readonly string[]) => setShown((was) => (ids.length === was.size && ids.every((id) => was.has(id)) ? was : new Set(ids))), []);
  const attach = useCallback((next: About | null, how?: { show?: boolean }) => {
    setAbout(next);
    // The bar is where the words are written.
    if (next && how?.show !== false) showBar();
  }, [showBar]);
  /** A question about one thing on the page. It joins the open conversation only while that is recent and at rest. */
  const askPicked = useCallback(async (goal: string, picked: Picked, how?: { conversation?: string | null }) => {
    const open = conversations.find((conversation) => conversation.id === selected);
    const target = how?.conversation !== undefined ? how.conversation : open && !open.busy && !open.attention ? goesOn(open) : null;
    const { run } = await api.submit(goal, target ?? undefined, context ? { ...context, selection: picked } : undefined);
    if (run.conversationId !== selected) go({ selected: run.conversationId });
    return run.id;
  }, [conversations, selected, go, context, goesOn]);
  const revisePicked = useCallback(async (proposalId: string, text: string, picked: Picked) => {
    const { run } = await api.revise(proposalId, text, context ? { ...context, selection: picked } : undefined);
    if (run && run.conversationId !== selected) go({ selected: run.conversationId });
    return run?.id ?? null;
  }, [selected, go, context]);
  /** A question about some pages the user chose: its own conversation, shown in the panel. */
  const talkAbout = useCallback(async (goal: string, how: { conversation: string | null; scope: Scope }) => {
    const { run } = await api.submit(goal, how.conversation ?? undefined, { ...(context ?? { view: "note.list" }), scope: how.scope });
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
  const selectedScope = scopeOf(selected);
  const scoped = useMemo(() => (selected && selectedScope ? { conversation: selected, scope: selectedScope } : null), [selected, selectedScope]);
  const leave = useCallback(() => { setAbout(null); go({ selected: null }); }, [go]);
  const [putIn, setPutIn] = useState<PutIn | null>(null);
  const offerPut = useCallback((offer: PutIn) => {
    setPutIn(offer);
    return () => setPutIn((now) => (now === offer ? null : now));
  }, []);
  const line = useMemo<PageLine>(() => ({ about: about?.key ?? null, attach, focus: focusLine, ask: askPicked, talk: talkAbout, revise: revisePicked, show, open: openConversation, scoped, leave, talks: pageTalks, offerPut }),
    [about?.key, attach, focusLine, askPicked, talkAbout, revisePicked, show, openConversation, scoped, leave, pageTalks, offerPut]);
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

  return { ask, askAnywhere, about, setAbout, line, talks: pageTalks, shown, putIn, focus, fields, quick };
}
