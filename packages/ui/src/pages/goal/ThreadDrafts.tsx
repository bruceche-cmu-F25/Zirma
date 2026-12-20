/** What a long-term thing's main thread draws of Zirma's drafts (docs/design/desk.md v0.7 §4.1, §10.1): the one
 * conversation about the whole thing, begun on its Home (modules/goals thread.ts `threadOf`), wherever it is open (the
 * Home's right, or on the Desk). Any other conversation draws none of this.
 *
 * - A draft of the big picture or the plan waits under the turn that wrote it, as the notes draw a suggestion: a thin
 *   line, Zirma's rule at the left, flat; a long one shows its start until opened. 「定下」 is the proposal's yes,
 *   which writes the page and can be taken back from the line at the foot; 「改一下」 puts the draft in the ask bar,
 *   and what is said there goes to the draft, which Zirma writes again in a turn of the thread. A draft is not a
 *   decision: nothing but this conversation reads it.
 * - An agreed draft is one line under its turn, with the way to its page.
 * - A turn that asked for a change shows the user's words, not the whole request the model was given.
 *
 * TalkSheet.tsx reads `ThreadDraftsContext` and hands `under` and `said` to the conversation when it is the thread. */
import { createContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { GoalSettled } from "@zirma/module-goals/types";
import type { NoteOp } from "@zirma/module-notes/types";
import type { Proposal } from "@zirma/protocol";
import { useClient } from "../../client.tsx";
import { intlLocale, t } from "../../i18n/index.ts";
import { Markdown } from "../../markdown/Markdown.tsx";
import { ProposalNotExecuted } from "../../proposalResult.ts";
import type { PageLine } from "../../shell/about.ts";
import { Icon } from "../../shell/icons.tsx";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { useOpAnswer } from "../../shell/useOpAnswer.ts";
import "./thread.css";

export type ThreadPageKind = "picture" | "route";
const ICON: Record<ThreadPageKind, "image" | "list"> = { picture: "image", route: "list" };
const pageName = (kind: ThreadPageKind) => t(kind === "picture" ? "thread.page.picture" : "thread.page.route");

/** The page a draft is of, by its step (modules/goals thread.ts `draftPage`); null for any other proposal. */
export const draftKind = (proposal: Proposal): ThreadPageKind | null => {
  const page = (proposal.steps[0]?.input as { page?: unknown } | null)?.page;
  return proposal.steps[0]?.op === "goal.write" && (page === "picture" || page === "route") ? page : null;
};
/** The drafts of a thread still waiting: the open proposals made in it that write one of its two pages. */
export const threadDrafts = (proposals: readonly Proposal[] | undefined, thread: string | null): Proposal[] =>
  thread ? (proposals ?? []).filter((one) => one.conversationId === thread && one.state === "open" && !!draftKind(one)) : [];
/** A day in words, the month and the day: when a draft was agreed. */
const dayOf = (at: string) => new Date(at).toLocaleDateString(intlLocale(), { month: "long", day: "numeric" });

/** What the main thread's conversation is given: which conversation it is, what to draw under a turn, what a turn said. */
export interface ThreadDrafts {
  thread: string;
  under(runId: string): ReactNode;
  said(runId: string): string | undefined;
}
export const ThreadDraftsContext = createContext<ThreadDrafts | null>(null);

/** The main thread's drafts, for the conversation that is it. `settled` and `revised` are the thing's as last read
 * (goal.detail); `reread` reads it again, which is done whenever a draft comes or goes. `open` shows one of the two
 * pages. Null while the thing has no main thread. */
export function useThreadDrafts({ thread, settled, revised, proposals, line, reread, open }: {
  thread: string | null;
  settled: readonly GoalSettled[];
  revised: ReadonlyArray<{ runId: string; request: string }>;
  proposals: readonly Proposal[] | undefined;
  line: PageLine | undefined;
  reread(): void;
  open(kind: ThreadPageKind): void;
}): ThreadDrafts | null {
  const api = useClient();
  const tell = useTell();
  const act = useAct();
  const op = useOpAnswer<NoteOp, { error?: string }>();
  const [opened, setOpened] = useState<string | null>(null);
  /** Drafts agreed here a moment ago: gone from those waiting at once, before the list of what waits says so. */
  const [agreedNow, setAgreedNow] = useState<ReadonlySet<string>>(() => new Set());
  /** Changes asked here a moment ago, before the thing read again knows them. */
  const [changed, setChanged] = useState<ReadonlyArray<{ runId: string; request: string }>>([]);
  const drafts = useMemo(() => threadDrafts(proposals, thread), [proposals, thread]);

  // A draft that came or went (written, written again, agreed elsewhere) is the thing read again: what was agreed and
  // which turns asked for a change are drawn from it.
  const draftKey = drafts.map((one) => one.id).join(" ");
  const seen = useRef(draftKey);
  useEffect(() => { if (seen.current !== draftKey) { seen.current = draftKey; reread(); } }, [draftKey, reread]);

  // 「改一下」 puts a draft in the ask bar; it leaves once the draft no longer waits (agreed, or written again).
  const changing = line?.about?.startsWith("draft:") ? line.about.slice(6) : null;
  const detach = line?.attach;
  const waits = !!changing && drafts.some((one) => one.id === changing);
  useEffect(() => { if (changing && !waits) detach?.(null); }, [changing, waits, detach]);

  const agree = act(async (proposal: Proposal, kind: ThreadPageKind) => {
    try {
      // Only the version the user read; a yes that ran nothing comes back as ProposalNotExecuted (api.ts).
      await api.accept(proposal);
      setAgreedNow((was) => new Set([...was, proposal.id]));
      // As a yes to a suggestion of the notes: it went into the page's history under the draft's mark, and can be
      // taken back from the line at the foot.
      const mark = (proposal.steps[0]?.input as { mark?: unknown } | null)?.mark;
      const applied = typeof mark === "string" ? await api.query<Record<string, string | null>>("note.applied", { marks: [mark] }).catch(() => ({} as Record<string, string | null>)) : {};
      const entry = typeof mark === "string" ? applied[mark] : null;
      tell.say({ text: t("thread.defined", { page: pageName(kind) }), ...(entry ? { undo: act(async () => { await op("note.undo", { entry }); reread(); }) } : {}) });
      reread();
    } catch (error) {
      // The page changed since it was drafted: say how to go on. Anything else is told as it is.
      if (error instanceof ProposalNotExecuted && error.state === "stale") tell.say({ text: t("thread.stale") });
      else tell.failed(error);
      reread();
    }
  });

  // `act` makes a new function each time: the turns' drawing keeps the newest without being made anew for it.
  const agreeNow = useRef(agree);
  agreeNow.current = agree;

  /** 「改一下」: the draft goes in the ask bar, which asks what should change; what is said there goes to the draft,
   * and a turn of the thread writes it again. */
  const change = useCallback((proposal: Proposal, kind: ThreadPageKind) => {
    if (!line) return;
    line.attach({
      key: `draft:${proposal.id}`, label: t(kind === "picture" ? "thread.changing.picture" : "thread.changing.route"),
      placeholder: t(kind === "picture" ? "thread.changeSay.picture" : "thread.changeSay.route"),
      send: async (text) => {
        const runId = await line.revise(proposal.id, text, { id: proposal.id, title: proposal.title.slice(0, 200) });
        if (runId) setChanged((was) => [...was, { runId, request: text.trim() }]);
        reread();
      },
    });
  }, [line, reread]);

  const asked = useMemo(() => new Map([...revised, ...changed].map((one) => [one.runId, one.request])), [revised, changed]);
  const said = useCallback((runId: string) => asked.get(runId), [asked]);

  const under = useCallback((runId: string): ReactNode => {
    const waiting = drafts.filter((one) => one.runId === runId && !agreedNow.has(one.id) && !settled.some((done) => done.id === one.id));
    const agreed = settled.filter((one) => one.runId === runId);
    if (!waiting.length && !agreed.length) return null;
    return (
      <>
        {agreed.map((one) => (
          <div key={one.id} className="th-receipt">
            <Icon name="check" /><span>{t("thread.setRow", { page: pageName(one.page), date: dayOf(one.at) })}</span>
            <button type="button" onClick={() => open(one.page)}>{t("thread.open")}</button>
          </div>
        ))}
        {waiting.map((one) => {
          const kind = draftKind(one);
          return kind && (
            <Draft key={one.id} proposal={one} kind={kind} open={opened === one.id} changing={changing === one.id}
              onOpen={(shown) => setOpened(shown ? one.id : null)} onChange={() => change(one, kind)} onAgree={() => void agreeNow.current(one, kind)} />
          );
        })}
      </>
    );
  }, [drafts, agreedNow, settled, opened, changing, open, change]);

  return useMemo(() => (thread ? { thread, under, said } : null), [thread, under, said]);
}

/** A draft waiting for the user: the page it is of, its words (a long one shows its start until opened), and the
 * user's two answers. While Zirma writes it again, or once the page changed under it, it says so. */
function Draft({ proposal, kind, open, changing, onOpen, onChange, onAgree }: {
  proposal: Proposal; kind: ThreadPageKind; open: boolean; changing: boolean;
  onOpen(open: boolean): void; onChange(): void; onAgree(): void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const text = proposal.steps[0]?.detail ?? "";
  /** Its words fit as they are: no fade, nothing to open. */
  const [short, setShort] = useState(false);
  useLayoutEffect(() => {
    const element = body.current;
    if (element && !open) setShort(element.scrollHeight <= element.clientHeight + 1);
  }, [text, open]);
  const busy = !!proposal.revising;
  return (
    <div className="th-draft" data-kind={kind} data-open={open || undefined} data-short={short || undefined} data-changing={changing || undefined} role="group" aria-label={`${pageName(kind)} · ${t("thread.draft")}`}>
      <div className="th-draft-head"><Icon name={ICON[kind]} /><b>{pageName(kind)}</b><span>· {t("thread.draft")}</span></div>
      <div className="th-draft-body" ref={body}><Markdown text={text} /></div>
      {busy ? <p className="th-draft-note">{t("thread.revising")}</p> : proposal.stale ? <p className="th-draft-note">{t("thread.stale")}</p> : null}
      <div className="th-draft-acts">
        <button type="button" className="th-more" aria-expanded={open} onClick={() => onOpen(!open)}>{t(open ? "thread.less" : "thread.whole")}</button>
        <span className="th-sp" />
        <button type="button" className="nt-btn" disabled={busy} onClick={onChange}>{t("thread.change")}</button>
        {!proposal.stale && <button type="button" className="nt-btn nt-pri" disabled={busy} onClick={onAgree}><Icon name="check" />{t("thread.define")}</button>}
      </div>
    </div>
  );
}
