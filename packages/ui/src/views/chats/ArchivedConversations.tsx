import type { ArchivedConversation, Project } from "@zirma/protocol";
import { useLayoutEffect, useRef, useState } from "react";
import { ARCHIVED } from "../../coreReads.ts";
import { intlLocale, t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import "./archived-conversations.css";
import { said, useProblem } from "../../shell/Problem.tsx";
import { useRead } from "../../useRead.ts";

interface ArchivedConversationsProps {
  projects: Project[];
  onClose(): void;
  onRestore(conversation: ArchivedConversation): Promise<void>;
}

export function ArchivedConversations({ projects, onClose, onRestore }: ArchivedConversationsProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  // Read again when a conversation is archived or brought back, here or anywhere (coreReads.ts).
  const read = useRead(ARCHIVED);
  const rows = read.data?.conversations ?? null;
  const loadError = read.failed ? said(read.failed) : null;
  const [restoreError, setRestoreError] = useProblem();
  const [pending, setPending] = useState<string | null>(null);
  const [restored, setRestored] = useState<string | null>(null);
  const dateFormat = new Intl.DateTimeFormat(intlLocale(), { dateStyle: "medium", timeStyle: "short" });
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);



  async function restore(conversation: ArchivedConversation, button: HTMLButtonElement) {
    if (pending !== null) return;
    setPending(conversation.id);
    setRestored(null);
    setRestoreError("");
    const row = button.closest("li");
    const neighbor = row?.nextElementSibling ?? row?.previousElementSibling;
    try {
      await onRestore(conversation);
      if (!dialog.current?.open) return;
      if (document.activeElement === button || !dialog.current.contains(document.activeElement)) {
        (neighbor?.querySelector("button") ?? closeButton.current)?.focus();
      }
      setRestored(conversation.title);
      await read.again();
    } catch (reason) {
      setRestoreError(reason);
    } finally {
      setPending(null);
    }
  }

  return (
    <dialog className="project-picker archived-conversations" ref={dialog} aria-label={t("archive.title")}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="project-picker-card">
        <header className="project-picker-head">
          <h3>{t("archive.title")}</h3>
          <button type="button" className="icon-btn" ref={closeButton} aria-label={t("common.close")} onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        {loadError && <div className="archive-load-error">
          <p className="problem" role="alert">{loadError}</p>
          <button type="button" className="archive-action ghost" onClick={() => void read.again()}>{t("archive.retry")}</button>
        </div>}
        {!loadError && !rows?.length && <p role="status" className="project-empty">{t(rows ? "archive.empty" : "archive.loading")}</p>}
        {rows && rows.length > 0 && (
          <ul className="archived-list">
            {rows.map((conversation) => {
              const project = conversation.projectId && (projectNames.get(conversation.projectId) ?? t("nav.g.dev"));
              return (
                <li key={conversation.id}>
                  <div className="archived-details">
                    <b>{conversation.title}</b>
                    <small>{project && <>{project} · </>}<time dateTime={conversation.archivedAt}>{dateFormat.format(new Date(conversation.archivedAt))}</time></small>
                  </div>
                  <button type="button" className="archive-action ghost" aria-disabled={pending !== null}
                    aria-label={t("archive.restoreNamed", { title: conversation.title })}
                    onClick={(event) => { void restore(conversation, event.currentTarget); }}>
                    {t(pending === conversation.id ? "archive.restoring" : "archive.restore")}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {restoreError && <p className="archive-feedback problem" role="alert">{restoreError}</p>}
        <p className="archive-feedback" role="status">{restored !== null && t("archive.restored", { title: restored })}</p>
      </div>
    </dialog>
  );
}
