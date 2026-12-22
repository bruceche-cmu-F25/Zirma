import { useCallback, useEffect, useState } from "react";
import type { Conversation, CoreEvent, FoundConversation, HandOff, StateResponse } from "@zirma/protocol";
import { useClient } from "../client.tsx";
import { composerDraft } from "../conversation/composerDraft.ts";
import type { DevProps } from "../shell/page.ts";
import { ApiError } from "../api.ts";
import { Explained } from "../failure.ts";
import { t } from "../i18n/index.ts";
import type { Arrangement } from "./useArrangement.ts";
import type { Pages } from "./usePages.ts";
import { useTell } from "../shell/Tell.tsx";

const DEV_PAGE = "core.dev";
const CHAT_PAGE = "core.chat";
/** How long a turn stays marked after the user was taken to it. */
const HIGHLIGHT_MS = 2400;

/** How long a turn is waited for: its conversation may still be loading. One further back than the first page of a
 * long conversation is not drawn, and the conversation stays at its end. */
const TURN_MS = 3000;

function scrollToRun(runId: string) {
  const until = Date.now() + TURN_MS;
  const look = () => {
    const turn = document.getElementById(`run-${runId}`);
    if (turn) turn.scrollIntoView({ block: "center", behavior: "smooth" });
    else if (Date.now() < until) window.setTimeout(look, 100);
  };
  window.setTimeout(look, 300);
}

export interface Conversations {
  /** A development session being started on the Code page, before it has a conversation. */
  newSession: DevProps["newSession"];
  /** The turns the user was just taken to. */
  highlighted: ReadonlySet<string>;
  highlight(runId: string): void;
  /** Opens a development session on the Code page. */
  openSession(id: string | null, projectId?: string): void;
  /** Opens the new-session screen with work an everyday conversation handed over in its input, not sent. What the user
   * already changed in it is kept when it is opened again. */
  openHandOff(hand: HandOff & { id: string }): void;
  /** Opens a conversation where it lives: an everyday one in Zirma's panel, a development session on the Code page. */
  select(id: string | null): void;
  /** A conversation opened on the Chats page: it is the page there, so Zirma's panel stays as it was. */
  openHere(id: string | null): void;
  /** Going to a conversation, rather than asking beside a page (docs/design/chat.md §4.3): ⌘K, a new conversation, the
   * panel's "Open in Chats". An everyday one opens on the Chats page, a development session on the Code page. */
  openInChats(id: string | null): void;
  /** A conversation found by what was said in it (⌘K): opened as `openInChats` does, at that turn. */
  openFound(found: Pick<FoundConversation, "id" | "project" | "turn">): void;
  /** `openInChats` was used and the Chats page has not shown it yet: narrow, the page then opens on the conversation
   * gone to, not on its list. `arrived`: it has. */
  arriving: boolean;
  arrived(): void;
  /** A conversation named by its address, in a reply: opened as `openInChats` does, also one the workspace's list does
   * not hold (archived, or older than the list), which the home node is asked about first. */
  openLinked(id: string): void;
  openConversation(conversationId: string, runId?: string): void;
  /** To the turn a run was, or to the proposal's card on Today when the run left one to decide. */
  openRun(runId: string, conversationId?: string): void;
  /** The conversation just archived, while its notice (with undo) is up. */
  archived: { conversation: Conversation; reopen?: () => boolean } | null;
  dismissArchive(): void;
  archive(conversation: Conversation, worktree?: "keep" | "discard", archiveRuns?: "finish" | "stop"): Promise<void>;
  restore(conversation: { id: string }): Promise<void>;
}

/** Opening conversations and development sessions, and putting them away. */
export function useConversations({ state, pages, arrangement, refresh, onEvent }: {
  state: StateResponse;
  pages: Pick<Pages, "route" | "showItem">;
  arrangement: Pick<Arrangement, "showZirma" | "revealPage">;
  refresh(): void;
  onEvent(listener: (event: CoreEvent) => void): () => void;
}): Conversations {
  const api = useClient();
  const tell = useTell();
  const { route, showItem } = pages;
  const { showZirma, revealPage } = arrangement;
  const { go, session, leaveArchived } = route;
  const { conversations, proposals } = state;
  const [newSession, setNewSession] = useState<Conversations["newSession"]>(null);
  const [arriving, setArriving] = useState(false);
  const arrived = useCallback(() => setArriving(false), []);
  const [highlighted, setHighlighted] = useState<ReadonlySet<string>>(new Set());
  const [archived, setArchived] = useState<Conversations["archived"]>(null);

  const highlight = useCallback((runId: string) => {
    setHighlighted((current) => new Set(current).add(runId));
    window.setTimeout(() => setHighlighted((current) => { const next = new Set(current); next.delete(runId); return next; }), HIGHLIGHT_MS);
  }, []);

  const openSession = useCallback((id: string | null, projectId?: string) => {
    setNewSession((previous) => projectId ? { projectId, key: (previous?.key ?? 0) + 1 } : null);
    go({ page: DEV_PAGE, session: id, item: null });
    revealPage();
  }, [go, revealPage]);
  const openHandOff = useCallback(({ id, project, brief }: HandOff & { id: string }) => {
    const draft = `hand-off:${id}`;
    const input = composerDraft(draft);
    if (!input.snapshot().text) input.setText(brief);
    setNewSession((previous) => ({ projectId: project ?? undefined, draft, key: (previous?.key ?? 0) + 1 }));
    go({ page: DEV_PAGE, session: null, item: null });
    revealPage();
  }, [go, revealPage]);
  const inProject = useCallback((id: string | null) => !!id && !!conversations.find((conversation) => conversation.id === id)?.projectId, [conversations]);

  const select = useCallback((id: string | null) => {
    if (inProject(id)) { openSession(id); return; }
    go({ selected: id });
    showZirma();
  }, [go, showZirma, inProject, openSession]);
  const openHere = useCallback((id: string | null) => go({ selected: id }), [go]);
  const openInChats = useCallback((id: string | null) => {
    if (inProject(id)) { openSession(id); return; }
    setArriving(true);
    revealPage();
    go({ page: CHAT_PAGE, selected: id });
  }, [go, revealPage, inProject, openSession]);

  const openFound = useCallback(({ id, project, turn }: Pick<FoundConversation, "id" | "project" | "turn">) => {
    // An archived session is not in the list, so what it is comes with it.
    if (project !== null) openSession(id); else openInChats(id);
    highlight(turn);
    scrollToRun(turn);
  }, [openSession, openInChats, highlight]);
  const openLinked = useCallback((id: string) => {
    if (conversations.some((conversation) => conversation.id === id)) { openInChats(id); return; }
    api.conversation(id, { runs: [] }).then(
      ({ conversation }) => { if (conversation.projectId) openSession(id); else openInChats(id); },
      (error: unknown) => tell.failed(error instanceof ApiError && error.code === "needs_dev" ? new Explained(t("dev.needsScope")) : error, { retry: () => openLinked(id) }),
    );
  }, [api, conversations, openInChats, openSession, tell]);

  const openConversation = useCallback((conversationId: string, runId?: string) => {
    select(conversationId);
    if (runId) { highlight(runId); scrollToRun(runId); }
  }, [select, highlight]);
  const openRun = useCallback((runId: string, conversationId?: string) => {
    // A run that left a proposal open: the decision is made in the inbox.
    const proposal = proposals?.find((candidate) => candidate.runId === runId);
    if (proposal) { showItem(`p:${proposal.id}`); return; }
    if (conversationId) openConversation(conversationId, runId);
    else api.run(runId).then(({ run }) => openConversation(run.conversationId, runId)).catch((error: unknown) => tell.failed(error, { retry: () => openRun(runId) }));
  }, [proposals, showItem, openConversation, tell]);

  // A session that was to be archived once its turns ended now has been: it is no longer there to show.
  useEffect(() => onEvent((event) => {
    if (event.kind !== "conversation.archived" || !event.payload.deferred) return;
    const id = event.subject?.slice("conversation:".length);
    if (session === id) go({ session: null });
  }), [onEvent, session, go]);

  const dismissArchive = useCallback(() => setArchived(null), []);
  async function archive(conversation: Conversation, worktree?: "keep" | "discard", archiveRuns?: "finish" | "stop") {
    const saved = await api.updateConversation(conversation.id, { archived: true, worktree, archiveRuns });
    if (saved.archivedAt) setArchived({ conversation: saved, reopen: leaveArchived(conversation) });
    refresh();
  }
  async function restore({ id }: { id: string }) {
    await api.updateConversation(id, { archived: false });
    setArchived((current) => current?.conversation.id === id ? null : current);
    refresh();
  }

  return { newSession, highlighted, highlight, openSession, openHandOff, select, openHere, openInChats, arriving, arrived, openLinked, openFound, openConversation, openRun, archived, dismissArchive, archive, restore };
}
