import type { CoreEvent, StateResponse } from "@zirma/protocol";
import type { FigureState } from "../entity/tesseract.js";
import { Conversation } from "../conversation/Conversation.tsx";
import { TalkHead } from "../conversation/TalkHead.tsx";
import { CrashGuard } from "./Crash.tsx";
import { Figure } from "./Figure.tsx";
import { Icon } from "./icons.tsx";
import { waitingCount } from "./inbox.ts";
import { t, getAssistant } from "../i18n/index.ts";
import { MOD } from "./platform.ts";
import type { PageView } from "./pages.tsx";
import type { PageTalks } from "./pageTalks.ts";
import { ago } from "./talkTime.ts";

/** What the figure shows, from the world as this device sees it: greeting on open, amber when anything waits for
 * you (a question, a proposal), the rolling tesseract while a reply streams in the open conversation, the slow double turn while any
 * run works, else calm. */
export function figureState(state: StateResponse, selected: string | null, writing: ReadonlySet<string>, greeting: boolean): FigureState {
  if (greeting) return "hello";
  if (waitingCount(state) > 0) return "notice";
  if (state.runs.some((run) => run.conversationId === selected && run.state === "running" && writing.has(run.id))) return "flow";
  if (state.runs.some((run) => run.state === "running")) return "work";
  if (state.runs.some((run) => run.state === "queued")) return "think";
  return "rest";
}

export interface ZirmaPanelProps {
  selected: string | null;
  /** The open conversation's name; nothing for a new one, or one not in the list yet. */
  title?: string;
  figure: FigureState;
  phone: boolean;
  highlighted: ReadonlySet<string>;
  /** The page beside Zirma: what a question asked now is about. */
  view?: PageView;
  /** A page's title by its key, for "asked on" labels. */
  pageTitle(view: string): string | undefined;
  /** An automation's name by its id, for the runs it started. */
  automationTitle(id: string): string | undefined;
  onEvent(listener: (event: CoreEvent) => void): () => void;
  onView(module: string, view: string): void;
  onStarted(conversationId: string): void;
  /** The open conversation on the Chats page, across the whole page (docs/design/chat.md §4.3). */
  onOpenChats(): void;
  onClose(): void;
  /** The conversations about the thing open on the page: to change to beside the head's name, and the last one while
   * this is new. */
  talks?: PageTalks;
  /** Closed, and still drawn while it goes back to the side (workspace/usePanelMotion.ts): nothing in it can be used. */
  leaving?: boolean;
}

/** Zirma beside the page: a conversation's head (talk-views.md §2.1 1) under the figure Zirma speaks from (Says.tsx;
 * it moves into the ask bar with V2), then the open conversation, on the paper every conversation is on. */
export function ZirmaPanel({ selected, title, figure, phone, highlighted, view, pageTitle, automationTitle, onEvent, onView, onStarted, onOpenChats, onClose, leaving, talks }: ZirmaPanelProps) {
  const open = talks?.list.find((one) => one.id === selected);
  const name = selected ? open?.title || title || t("conv.new") : t("conv.new");
  // Where it is open: the page, and the thing open on it (「笔记 · 学习计划」).
  const place = view && { icon: view.icon, text: [view.title, view.context.open?.title].filter(Boolean).join(" · ") };
  const others = talks && (talks.list.length > 1 || (talks.list.length === 1 && talks.list[0].id !== selected))
    ? { list: talks.list, current: selected, open: talks.open, fresh: talks.fresh } : null;
  return (
    <aside className="zirma talk-paper" aria-label={getAssistant()} inert={leaving || undefined}>
      <TalkHead title={name} place={place} talks={others} lead={<Figure state={figure} size={28} anchor />}>
        {!phone && (
          <button type="button" className="icon-btn" onClick={onOpenChats} aria-label={t("panel.openChats")} title={t("panel.openChats")}>
            <Icon name="chat" />
          </button>
        )}
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t("panel.close")} title={phone ? t("panel.close") : t("panel.closeKey", { key: `${MOD}.` })}>
          <Icon name={phone ? "down" : "panel"} />
        </button>
      </TalkHead>
      {!selected && talks?.last && (
        <button type="button" className="alf-last" onClick={() => talks.open(talks.last!.id)}>
          {t("panel.lastHere", { title: talks.last.title, when: ago(talks.last.updatedAt) })}
        </button>
      )}
      {/* A conversation that fails to draw takes only itself down: the header above still closes the panel, and
          another conversation (or a new one) tries again. */}
      <CrashGuard part="panel" resetKey={selected ?? "new"}>
        <Conversation key={selected ?? "new"} id={selected} highlighted={highlighted} slim
          context={view?.context} suggestions={view?.suggestions ?? []} pageTitle={pageTitle} automationTitle={automationTitle}
          onEvent={onEvent} onView={onView} onStarted={onStarted} />
      </CrashGuard>
    </aside>
  );
}
