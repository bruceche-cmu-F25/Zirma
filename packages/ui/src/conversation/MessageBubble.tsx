import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { Linked } from "../markdown/Linked.tsx";
import { t } from "../i18n/index.ts";
import { copyText, useCopyFeedback } from "../shell/CopyButton.tsx";
import { Icon } from "../shell/icons.tsx";

/** `onEdit`: the last turn's message can be edited and sent again (docs/design/chat-regenerate.md). `time`: when it was
 * said, shown beside it while it is pointed at or tapped (notes-agent.md §3.1b). */
export function MessageBubble({ text, added = false, time, onEdit }: { text: string; added?: boolean; time?: string; onEdit?: () => void }) {
  const messageId = useId();
  const bubble = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useCopyFeedback();
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!bubble.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);

  const copy = async (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setFeedback(await copyText(text));
  };

  return (
    <p ref={bubble} className={added ? "said added" : "said"} data-actions-open={open || undefined} data-time={time}
      onClick={() => { if (window.getSelection()?.isCollapsed) setOpen((shown) => !shown); }}
      onPointerLeave={(event) => { if (event.pointerType === "mouse") setOpen(false); }}>
      <span className="said-text" id={messageId}><Linked text={text} /></span>
      <span className="said-tools">
        {onEdit && <button type="button" className="icon-btn said-copy said-edit" onClick={(event) => { event.stopPropagation(); onEdit(); }} title={t("conv.editMessage")}
          aria-label={t("conv.editMessage")} aria-describedby={messageId}><Icon name="write" /></button>}
        <button type="button" className="icon-btn said-copy" onClick={copy} title={t("conv.copyMessage")}
          aria-label={t("conv.copyMessage")} aria-describedby={messageId}><Icon name="copy" /></button>
      </span>
      <span className="said-feedback" role="status">{feedback && t(feedback === "copied" ? "conv.copied" : "conv.copyManually")}</span>
    </p>
  );
}

/** The last turn's message, being edited: the words in a box, then cancel or send (Esc, ⌘/Ctrl+Enter). Sending makes
 * another version of the turn with these words. */
export function MessageEditor({ initial, busy, onCancel, onSend }: { initial: string; busy: boolean; onCancel(): void; onSend(text: string): void }) {
  const [text, setText] = useState(initial);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const field = box.current;
    if (!field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, []);
  useEffect(() => {
    const field = box.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [text]);
  const ready = !!text.trim() && !busy;
  return (
    <form className="said-editor" onSubmit={(event) => { event.preventDefault(); if (ready) onSend(text.trim()); }}>
      <textarea ref={box} value={text} rows={1} maxLength={8000} aria-label={t("conv.editMessage")} onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") { event.preventDefault(); onCancel(); }
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); if (ready) onSend(text.trim()); }
        }} />
      <span className="said-editor-actions">
        <button type="button" className="ghost" onClick={onCancel}>{t("common.cancel")}</button>
        <button type="submit" className="primary" disabled={!ready}>{t("conv.editSend")}</button>
      </span>
    </form>
  );
}
