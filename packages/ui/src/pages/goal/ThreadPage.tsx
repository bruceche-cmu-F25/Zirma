/** A long-term thing's main thread (docs/design/desk.md §4, §4.1): the one conversation where the user and Zirma think
 * it through, what it is, why, and how, until it is settled as its two pages, the big picture and the method.
 *
 * - Before the first word the page asks the app's own question, the same for every thing (§4.1 3): nothing is asked
 *   of a model until the user answers in the ask bar at its foot, which is the app's one bar drawn here.
 * - Zirma's drafts of the two pages are drawn under the turn that wrote them (§4.1 4), as the notes draw a suggestion:
 *   a thin line, Zirma's rule at the left, flat; a long one shows its start until opened. 「定下」 is the proposal's
 *   yes, which writes the page and can be taken back; 「改一下」 puts the draft in the ask bar, and what is said there
 *   goes to the draft, which Zirma writes again. An agreed draft is one line under its turn.
 * - Once both pages are written the head says so, with the way to each (§4.1 5); the conversation goes on under it.
 *
 * It is on the paper every conversation with Zirma is on (§4.1 9), not in the thing's colour. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { GoalSettled } from "@zirma/module-goals/types";
import type { NoteOp } from "@zirma/module-notes/types";
import type { Proposal } from "@zirma/protocol";
import { intlLocale, t } from "../../i18n/index.ts";
import { useClient } from "../../client.tsx";
import { Conversation } from "../../conversation/Conversation.tsx";
import { failureKind } from "../../failure.ts";
import { Markdown } from "../../markdown/Markdown.tsx";
import type { PageLine } from "../../shell/about.ts";
import { CrashGuard } from "../../shell/Crash.tsx";
import { Icon } from "../../shell/icons.tsx";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { useOpAnswer } from "../../shell/useOpAnswer.ts";
import type { DeskTalk } from "./TalkSheet.tsx";
import "./thread.css";

export type ThreadPageKind = "picture" | "route";
const KINDS: readonly ThreadPageKind[] = ["picture", "route"];
const ICON: Record<ThreadPageKind, "image" | "stairs"> = { picture: "image", route: "stairs" };
const pageName = (kind: ThreadPageKind) => t(kind === "picture" ? "ov.place.picture" : "ov.place.route");

/** The page a draft is of, by its step (modules/goals thread.ts `draftPage`). */
export const draftKind = (proposal: Proposal): ThreadPageKind | null => {
  const page = (proposal.steps[0]?.input as { page?: unknown } | null)?.page;
  return proposal.steps[0]?.op === "goal.write" && (page === "picture" || page === "route") ? page : null;
};
/** A day in words, the month and the day: when a draft was agreed. */
const dayOf = (at: string) => new Date(at).toLocaleDateString(intlLocale(), { month: "long", day: "numeric" });

export function ThreadPage({ thread, written, settled, revised, drafts, changing, seek, foot, talk, line, onPlace, onChange, onAgreed, onSought }: {
  /** The conversation, null before the user's first word here. */
  thread: string | null;
  /** Whether each of the two pages has words of its own. */
  written: Record<ThreadPageKind, boolean>;
  /** The drafts agreed here, oldest first. */
  settled: readonly GoalSettled[];
  /** The turns that asked for a change to a draft, with what the user said: what such a turn shows. */
  revised: ReadonlyArray<{ runId: string; request: string }>;
  /** The drafts waiting in the thread for the user. */
  drafts: readonly Proposal[];
  /** The draft whose change is being said in the ask bar, if any. */
  changing: string | null;
  /** The page whose waiting draft is to be brought into view (its row in the side was pressed), if any. */
  seek: ThreadPageKind | null;
  /** Where the ask bar goes, at its foot. */
  foot(place: HTMLDivElement | null): void;
  talk: DeskTalk;
  line: PageLine | undefined;
  /** Opens one of the two pages, in the middle of the desk. */
  onPlace(kind: ThreadPageKind): void;
  /** 「改一下」 on a draft: what is said next in the ask bar goes to it. */
  onChange(proposal: Proposal, kind: ThreadPageKind): void;
  /** A draft was agreed: the thing is to be read again. */
  onAgreed(): void;
  /** The draft sought is in view. */
  onSought(): void;
}) {
  const api = useClient();
  const tell = useTell();
  const act = useAct();
  const op = useOpAnswer<NoteOp, { error?: string }>();
  const [open, setOpen] = useState<string | null>(null);
  /** Drafts agreed here a moment ago: gone from those waiting at once, before the list of what waits says so. */
  const [agreedNow, setAgreedNow] = useState<ReadonlySet<string>>(() => new Set());
  const outside = useMemo(() => ({ quote: (text: string) => line?.bring({ text }) }), [line]);
  const asked = useMemo(() => new Map(revised.map((one) => [one.runId, one.request])), [revised]);
  const said = useCallback((runId: string) => asked.get(runId), [asked]);
  const both = written.picture && written.route;
  /** When each page was last agreed here, if it was. */
  const lastSet = (kind: ThreadPageKind) => settled.filter((one) => one.page === kind).at(-1)?.at ?? null;

  const agree = act(async (proposal: Proposal, kind: ThreadPageKind) => {
    try {
      const { proposal: after } = await api.accept(proposal.id);
      if (after.state !== "executed") { tell.say({ text: t("thread.stale") }); onAgreed(); return; }
      setAgreedNow((was) => new Set([...was, proposal.id]));
      // As a yes to a suggestion of the notes: it went into the page's history under the draft's mark, and can be
      // taken back from the line at the foot.
      const mark = (proposal.steps[0]?.input as { mark?: unknown } | null)?.mark;
      const applied = typeof mark === "string" ? await api.query<Record<string, string | null>>("note.applied", { marks: [mark] }).catch(() => ({} as Record<string, string | null>)) : {};
      const entry = typeof mark === "string" ? applied[mark] : null;
      tell.say({ text: t("thread.defined", { page: pageName(kind) }), ...(entry ? { undo: act(async () => { await op("note.undo", { entry }); onAgreed(); }) } : {}) });
      onAgreed();
    } catch (error) {
      if (failureKind(error) !== "refused") { tell.failed(error); return; }
      tell.say({ text: t("thread.stale") });
      onAgreed();
    }
  });

  const head = (
    <header className="th-head">
      <h1>{t("ov.place.thread")}</h1>
      <p>{t(both ? "thread.setSub" : "thread.sub")}</p>
      {both && (
        <div className="th-settled">
          {KINDS.map((kind) => {
            const at = lastSet(kind);
            return (
              <button type="button" key={kind} onClick={() => onPlace(kind)}>
                <Icon name={ICON[kind]} /><b>{pageName(kind)}</b>{at && <small>{t("thread.set", { date: dayOf(at) })}</small>}
              </button>
            );
          })}
        </div>
      )}
    </header>
  );
  const top = (
    <div className="th-top">
      {head}
      <p className="th-opening">{t("thread.opening")}</p>
    </div>
  );

  /** Under a turn: the drafts it wrote that still wait, and the ones agreed, as one line each. */
  const under = (runId: string) => {
    const waiting = drafts.filter((one) => one.runId === runId && !agreedNow.has(one.id) && !settled.some((done) => done.id === one.id));
    const agreed = settled.filter((one) => one.runId === runId);
    if (!waiting.length && !agreed.length) return null;
    return (
      <>
        {agreed.map((one) => (
          <div key={one.id} className="th-receipt">
            <Icon name="check" /><span>{t("thread.setRow", { page: pageName(one.page), date: dayOf(one.at) })}</span>
            <button type="button" onClick={() => onPlace(one.page)}>{t("thread.open")}</button>
          </div>
        ))}
        {waiting.map((one) => {
          const kind = draftKind(one);
          return kind && (
            <Draft key={one.id} proposal={one} kind={kind} open={open === one.id} changing={changing === one.id} sought={seek === kind} onSought={onSought}
              onOpen={(shown) => setOpen(shown ? one.id : null)} onChange={() => onChange(one, kind)} onAgree={() => void agree(one, kind)} />
          );
        })}
      </>
    );
  };

  return (
    <section className="th dk-talk talk-paper" aria-label={t("ov.place.thread")}>
      {thread
        ? (
          <CrashGuard part="panel" resetKey={thread}>
            <Conversation key={thread} id={thread} highlighted={talk.highlighted} slim suggestions={[]} pageTitle={talk.pageTitle} automationTitle={talk.automationTitle}
              onEvent={talk.onEvent} onView={talk.onView} onStarted={() => undefined} outside={outside} before={top} under={under} said={said} />
          </CrashGuard>
        )
        : <div className="th-alone"><div className="th-col">{top}</div></div>}
      <div className="dk-ask" ref={foot} />
    </section>
  );
}

/** A draft waiting for the user: the page it is of, its words (a long one shows its start until opened), and the
 * user's two answers. While Zirma writes it again, or once the page changed under it, it says so. */
function Draft({ proposal, kind, open, changing, sought, onSought, onOpen, onChange, onAgree }: {
  proposal: Proposal; kind: ThreadPageKind; open: boolean; changing: boolean;
  /** Its page's row in the side was pressed: it comes into view, where it is in the thread (desk.md §4.1 7). */
  sought: boolean; onSought(): void;
  onOpen(open: boolean): void; onChange(): void; onAgree(): void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sought) return;
    card.current?.scrollIntoView({ block: "center" });
    onSought();
  }, [sought, onSought]);
  const text = proposal.steps[0]?.detail ?? "";
  /** Its words fit as they are: no fade, nothing to open. */
  const [short, setShort] = useState(false);
  useLayoutEffect(() => {
    const element = body.current;
    if (element && !open) setShort(element.scrollHeight <= element.clientHeight + 1);
  }, [text, open]);
  const busy = !!proposal.revising;
  return (
    <div className="th-draft" ref={card} data-kind={kind} data-open={open || undefined} data-short={short || undefined} data-changing={changing || undefined} role="group" aria-label={`${pageName(kind)} · ${t("thread.draft")}`}>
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

/** The drafts of a thing's main thread still waiting: the open proposals made in it that write one of its pages. */
export const threadDrafts = (proposals: readonly Proposal[] | undefined, thread: string | null): Proposal[] =>
  thread ? (proposals ?? []).filter((one) => one.conversationId === thread && one.state === "open" && !!draftKind(one)) : [];
