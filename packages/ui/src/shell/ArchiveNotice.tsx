import type { Conversation } from "@zirma/protocol";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "../i18n/index.ts";
import { Icon } from "./icons.tsx";
import { inUse } from "./inUse.ts";
import { useProblem } from "./Problem.tsx";

interface ArchiveNoticeProps {
  conversation: Conversation;
  onUndo(): Promise<void>;
  onDismiss(): void;
}

export function ArchiveNotice({ conversation, onUndo, onDismiss }: ArchiveNoticeProps) {
  const remaining = useRef(10_000);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useProblem();
  const paused = hovered || focused || restoring || !!error;
  const notice = useRef<HTMLDivElement>(null);
  /** With no sidebar to sit in, it floats in the window's lower corner; when the user is working there (inUse.ts), in
   * the upper one. */
  const [top, setTop] = useState(false);
  useLayoutEffect(() => {
    const element = notice.current;
    if (element && getComputedStyle(element).position === "fixed") setTop(inUse(element.getBoundingClientRect()));
  }, []);
  useEffect(() => {
    if (paused) return;
    const start = performance.now();
    const timer = window.setTimeout(onDismiss, remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current -= performance.now() - start;
    };
  }, [paused, onDismiss]);

  async function undo() {
    if (restoring) return;
    setRestoring(true);
    setError("");
    try {
      await onUndo();
    } catch (reason) {
      setError(reason);
      setRestoring(false);
    }
  }

  return (
    <div className="archive-notice" ref={notice} data-at={top ? "top" : undefined} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)} onBlur={(event) => setFocused(event.currentTarget.contains(event.relatedTarget))}>
      <span className="archive-message" role="status" title={conversation.title}>{t("archive.done", { title: conversation.title })}</span>
      <button type="button" className="archive-undo" aria-disabled={restoring} onClick={undo}>
        {t(restoring ? "archive.restoring" : conversation.projectId ? "archive.restoreSession" : "archive.undo")}
      </button>
      <button type="button" className="icon-btn" aria-label={t("common.close")} onClick={onDismiss}><Icon name="close" /></button>
      {error && <p className="problem" role="alert">{error}</p>}
    </div>
  );
}
