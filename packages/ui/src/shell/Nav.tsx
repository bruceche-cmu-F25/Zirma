import { ConversationStatus, StatusDot } from "./ConversationStatus.tsx";
import { mostPressing } from "./conversationState.ts";
import type { Conversation, StateResponse } from "@zirma/protocol";
import { useState } from "react";
import type { Connection } from "../api.ts";
import { getLocale, localeTag, nextLocale, t } from "../i18n/index.ts";
import { origin, setAppearance, useScheme } from "../scheme.ts";
import { Icon } from "./icons.tsx";
import { useArchive } from "./useArchive.tsx";
import { moduleOf, type PageDef } from "./pages.tsx";
import type { Mode } from "./Topbar.tsx";
import { storedNames, storeJson } from "../stored.ts";
import { MOD } from "./platform.ts";
import { when } from "./when.ts";

const CONNECTION = { connecting: "nav.connecting", live: "nav.live", reconnecting: "nav.reconnecting" } as const;

export interface NavProps {
  state: StateResponse;
  pages: PageDef[];
  page: string;
  /** Daily: the workspace and modules. Dev: the Code page and its projects' sessions. Goals: the Goals page (which
   * brings its own side column). All (phone): daily and dev; the conversations are on the Chats page. */
  mode: Mode | "all";
  /** The development session open on the Code page, if any. */
  session: string | null;
  onSession(id: string | null): void;
  onNewProjectSession(projectId: string): void;
  connection: Connection;
  onArchive(conversation: Conversation, worktree?: "keep" | "discard", archiveRuns?: "finish" | "stop"): Promise<void>;
  onShowArchive(): void;
  onPage(key: string): void;
  /** Shown as a sheet (phone): a button closes it. */
  onClose?: () => void;
  /** Switch between Chinese and English. */
  onLanguage(): void;
}

const UNFOLDED_KEY = "zirma.unfoldedProjects";

/** The projects unfolded on this device; every other one starts folded. */
function readUnfolded(): Set<string> {
  return new Set(storedNames(UNFOLDED_KEY));
}
function writeUnfolded(ids: Set<string>): void {
  storeJson(UNFOLDED_KEY, [...ids]);
}

/** A folded project still shows the most pressing state among its sessions; nothing when all are quiet. */
function FoldedStatus({ sessions }: { sessions: Conversation[] }) {
  const state = mostPressing(sessions);
  return state === "quiet" ? null : <StatusDot state={state} />;
}

function ConnectionLine({ connection }: { connection: Connection }) {
  return <p className="connection" data-state={connection} title={t(CONNECTION[connection])}><span aria-hidden="true" /><b>{t(CONNECTION[connection])}</b></p>;
}

/** Settings, at the foot of the sidebar on a desktop, under the pages list and a page's own side column alike. The
 * home node is said here only while it is out of reach: being connected needs no words. */
export function SettingsRow({ page, connection, onPage }: Pick<NavProps, "page" | "connection" | "onPage">) {
  return (
    <div className="side-foot">
      <button type="button" className="nav-item" data-k="gray" data-page="core.settings" aria-current={page === "core.settings" ? "page" : undefined}
        title={`${t("page.settings")} (${MOD},)`} onClick={() => onPage("core.settings")}>
        <Icon name="gear" /><span className="label">{t("page.settings")}</span>
        {connection === "reconnecting" && <ConnectionLine connection={connection} />}
      </button>
    </div>
  );
}

/** The sidebar: the workspace's pages (conversations are on the Chats page; a phone still lists them here); in Code,
 * the projects' sessions. */
/** Light or dark, and 中文 / English, at the foot of the phone's sidebar. */
export function ViewButtons({ onLanguage }: { onLanguage(): void }) {
  const scheme = useScheme();
  const other = scheme === "dark" ? "light" : "dark";
  return (
    <span className="view-btns">
      <button type="button" className="icon-btn scheme" onClick={(event) => setAppearance(other, origin(event))}
        aria-label={t(`scheme.to.${other}`)} title={t(`scheme.to.${other}`)}>
        <Icon name={other === "dark" ? "moon" : "sun"} />
      </button>
      <button type="button" className="lang" onClick={() => onLanguage()} title={t("nav.languageTitle")} lang={localeTag(nextLocale(getLocale()))}>{t("nav.language")}</button>
    </span>
  );
}

export function Nav({ state, pages, page, mode, session, onSession, onNewProjectSession, connection, onArchive, onShowArchive, onPage, onClose, onLanguage }: NavProps) {
  const { archive, archiving, archiveError, asking, dialogs } = useArchive(onArchive);
  const archiveMenu = (
    <details className="archive-menu" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
    }} onKeyDown={(event) => {
      if (event.key === "Escape") {
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
        event.stopPropagation();
      }
    }}>
      <summary className="icon-btn" aria-label={t("archive.menu")} title={t("archive.menu")}>•••</summary>
      <button type="button" aria-haspopup="dialog" onClick={(event) => {
        const menu = event.currentTarget.closest("details");
        if (menu) { menu.open = false; menu.querySelector("summary")?.focus(); }
        onShowArchive();
      }}><Icon name="archive" />{t("archive.title")}</button>
    </details>
  );
  const daily = mode === "daily" || mode === "all";
  const groups: Array<[string, PageDef[]]> = [
    [t("nav.g.work"), daily ? pages.filter((item) => item.group === "work") : []],
    [t("nav.g.modules"), daily ? pages.filter((item) => item.group === "modules") : []],
    [t("nav.g.dev"), mode === "dev" || mode === "all" ? pages.filter((item) => item.group === "dev") : []],
    // Goals has no phone layout yet, so the phone's list ("all") leaves it out.
    [t("nav.g.goals"), mode === "goals" ? pages.filter((item) => item.group === "goals") : []],
    // Settings has a row of its own under every sidebar (SettingsRow); a phone's sheet lists it here.
    [t("nav.g.system"), mode === "all" ? pages.filter((item) => item.group === "system") : []],
  ];
  const projects = (state.projects ?? []).filter((project) => project.trustedAt);
  const sessionsIn = (projectId: string) => state.conversations.filter((conversation) => conversation.projectId === projectId).slice(0, 4);
  // Projects start folded; the one holding the open session stays unfolded.
  const [unfolded, setUnfolded] = useState(readUnfolded);
  const openSession = session ? state.conversations.find((conversation) => conversation.id === session) : undefined;
  const isOpen = (projectId: string) => unfolded.has(projectId) || openSession?.projectId === projectId;
  const fold = (projectId: string, open: boolean) => setUnfolded((current) => {
    const next = new Set(current);
    if (open) next.add(projectId); else next.delete(projectId);
    writeUnfolded(next);
    return next;
  });

  return (
    <nav className="nav" aria-label={t("nav.label")}>
      {/* Searching is ⌘K's panel and the ask bar; the sheet on a phone only needs its way out. */}
      {onClose && (
        <div className="nav-top">
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t("common.close")} title={t("common.close")}><Icon name="close" /></button>
        </div>
      )}

      {daily && (
        <div className="nav-group nav-above">
          {pages.filter((item) => item.group === "today").map((item) => {
            // What waits on the user is counted here (status-and-speech.md §6), as the dock does.
            const count = item.badge?.(state.modules[moduleOf(item)], state);
            return (
              <button type="button" key={item.key} className="nav-item" data-k={item.k} data-page={item.key} aria-current={page === item.key ? "page" : undefined} onClick={() => onPage(item.key)}>
                <Icon name={item.icon} /><span className="label">{item.title}</span>
                {count ? <span className="count">{count}</span> : null}
              </button>
            );
          })}
        </div>
      )}

      {groups.map(([label, items]) => items.length > 0 && (
        <div className="nav-group" key={label}>
          <div className="nav-section-head"><p className="nav-label">{label}</p>
            {mode === "dev" && items.some((item) => item.group === "dev") && archiveMenu}
          </div>
          {items.map((item) => {
            const count = item.badge?.(state.modules[moduleOf(item)], state);
            const fresh = item.dot?.(state.modules[moduleOf(item)], state);
            return (
              <button type="button" key={item.key} className="nav-item" data-k={item.k} data-page={item.key} aria-current={page === item.key ? "page" : undefined}
                onClick={() => onPage(item.key)}>
                <Icon name={item.icon} /><span className="label">{item.title}</span>
                {fresh && <span className="nav-fresh mark" data-k="ok" role="img" aria-label={t("nav.unreadReply")} />}
                {count ? <span className="count">{count}</span> : null}
              </button>
            );
          })}
          {items.some((item) => item.group === "dev") && projects.map((project) => (
            <div className="nav-project" key={project.id}>
              <div className="nav-project-head">
                <button type="button" className="nav-project-toggle" aria-expanded={isOpen(project.id)} aria-controls={`nav-project-${project.id}`}
                  title={project.path} onClick={() => fold(project.id, !isOpen(project.id))}>
                  <Icon name="down" />
                  <Icon name="folder" />
                  <span className="nav-project-name">{project.name}</span>
                  {!isOpen(project.id) && <FoldedStatus sessions={state.conversations.filter((conversation) => conversation.projectId === project.id)} />}
                </button>
                <button type="button" className="icon-btn" aria-label={t("nav.newProjectConversation", { name: project.name })}
                  title={t("nav.newProjectConversation", { name: project.name })} onClick={() => { fold(project.id, true); onNewProjectSession(project.id); }}>
                  <Icon name="plus" />
                </button>
              </div>
              <ul className="conv-list" id={`nav-project-${project.id}`} hidden={!isOpen(project.id)}>
                {sessionsIn(project.id).map((conversation) => (
                  <li key={conversation.id}>
                    <button type="button" className="conv" aria-current={session === conversation.id ? "true" : undefined}
                      onClick={() => onSession(conversation.id)} title={conversation.lastGoal ?? conversation.title}>
                      <ConversationStatus conversation={conversation} />
                      <span className="ct">{conversation.title}</span>
                      <span className="time">{conversation.archivePlan ? t(conversation.archivePlan === "stop" ? "archive.stopping" : "archive.planned") : when(conversation.updatedAt)}</span>
                    </button>
                    <button type="button" className="archive" disabled={archiving} aria-label={t("nav.archive", { title: conversation.title })} onClick={() => archive(conversation)}>
                      <Icon name="archive" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}

      <div className="nav-spacer" />


      {archiveError && !asking && <p className="problem" role="alert">{archiveError}</p>}
      {/* On a phone, which has no top bar, the theme and language buttons live here. */}
      {onClose && (
        <div className="nav-foot">
          <ConnectionLine connection={connection} />
          <ViewButtons onLanguage={onLanguage} />
        </div>
      )}
      {dialogs}
    </nav>
  );
}
