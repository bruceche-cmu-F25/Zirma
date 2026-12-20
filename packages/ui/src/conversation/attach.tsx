/** Files sent with a message (docs/design/attachments.md): picked, pasted or dropped into any composer, uploaded to
 * the home node at once, and shown as chips until the message goes. A file the home node does not take (not an
 * image, a PDF or text; past 20 MB) is said so on its chip and never sent.
 */
import { useMemo, useRef, useState, useSyncExternalStore, type ClipboardEvent, type DragEvent } from "react";
import type { BroughtLink, FileInfo, ViewContext } from "@zirma/protocol";
import { siteOf } from "../site.ts";
import { ApiError } from "../api.ts";
import { useClient } from "../client.tsx";
import { intlLocale, t, type Key } from "../i18n/index.ts";
import { Icon } from "../shell/icons.tsx";
import { composerDraft, type Pending } from "./composerDraft.ts";
import { failureText } from "../failure.ts";
import { Pop } from "../shell/Pop.tsx";

export const MAX_ATTACHMENTS = 10;
/** What the file picker offers. The home node decides by the bytes; this only keeps the picker useful, and on a
 * phone `image/*` is what brings up the camera and the photo library. */
export const ACCEPT = "image/*,application/pdf,text/*,.md,.markdown,.txt,.json,.jsonl,.csv,.tsv,.yaml,.yml,.xml,.html,.css,.js,.jsx,.ts,.tsx,.py,.rb,.go,.rs,.java,.kt,.swift,.c,.h,.cpp,.sh,.sql,.toml,.ini,.log,.tex";

const WHY: Record<string, Key> = { file_unsupported: "attach.unsupported", file_too_big: "attach.tooBig", file_empty: "attach.empty" };
export const fileSize = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export interface Attachments {
  items: Pending[];
  /** The ids to send; empty while nothing is ready. */
  ids: string[];
  /** Something is still on its way up: the message waits for it. */
  busy: boolean;
  add(files: Iterable<File>): void;
  /** Words pasted into a one-line field, too many or too many lines to sit in it: they go as a text file, shown as
   * a chip that says how long they are. */
  addWords(text: string): void;
  remove(key: string): void;
  clear(): void;
  /** For a composer's element: files pasted or dropped onto it are attached. */
  onPaste(event: ClipboardEvent): void;
  onDrop(event: DragEvent): void;
  onDragOver(event: DragEvent): void;
}

export function useComposer(sessionId?: string) {
  const api = useClient();
  const store = useMemo(() => composerDraft(sessionId), [sessionId]);
  const { items, text, sending } = useSyncExternalStore(store.subscribe, store.snapshot);
  const setItems = store.setItems;
  const add = (files: Iterable<File>, extra: Pick<Pending, "note" | "words"> = {}) => {
    for (const file of files) {
      if (store.snapshot().items.length >= MAX_ATTACHMENTS) break;
      const key = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      // A pasted screenshot has no name of its own.
      const name = file.name || `${t("attach.pasted")}.${file.type.split("/")[1] ?? "png"}`;
      setItems((now) => [...now, { key, name, size: file.size, state: "uploading", ...extra }]);
      api.upload(file, name).then(
        (info) => setItems((now) => now.map((item) => (item.key === key ? { ...item, state: "ready", file: info } : item))),
        (reason: unknown) => {
          const why = reason instanceof ApiError && reason.code ? WHY[reason.code] : undefined;
          setItems((now) => now.map((item) => (item.key === key ? { ...item, state: "failed", error: why ? t(why) : failureText(reason).text } : item)));
        },
      );
    }
  };
  const attachments: Attachments = {
    items, add: (files) => add(files),
    addWords(text) {
      const n = [...text.trim()].length.toLocaleString(intlLocale());
      add([new File([text], `${t("attach.pastedText")}.md`, { type: "text/markdown" })], { note: t("attach.chars", { n }), words: text });
    },
    remove: (key) => setItems((now) => now.filter((item) => item.key !== key)),
    clear: () => setItems(() => []),
    ids: items.flatMap((item) => (item.state === "ready" && item.file ? [item.file.id] : [])),
    busy: items.some((item) => item.state === "uploading"),
    onPaste(event) {
      const files = [...event.clipboardData.files];
      if (!files.length) return;
      event.preventDefault();
      add(files);
    },
    onDrop(event) {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      add(event.dataTransfer.files);
    },
    onDragOver(event) { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); },
  };
  return { store, text, sending, attachments };
}

export function useAttachments(): Attachments { return useComposer().attachments; }

/** The paperclip: opens the file picker (on a phone, the camera and the photo library too). */
export function AttachButton({ attachments, disabled }: { attachments: Attachments; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="attach-button" disabled={disabled || attachments.items.length >= MAX_ATTACHMENTS} onClick={() => input.current?.click()}
        aria-label={t("attach.add")} title={t("attach.add")}><Icon name="clip" /></button>
      <input ref={input} type="file" multiple hidden accept={ACCEPT} tabIndex={-1}
        onChange={(event) => { if (event.target.files) attachments.add(event.target.files); event.target.value = ""; }} />
    </>
  );
}

/** The files waiting to go with the message. */
export function AttachChips({ attachments }: { attachments: Attachments }) {
  if (!attachments.items.length) return null;
  return (
    <ul className="attach-chips" aria-label={t("attach.label")}>
      {attachments.items.map((item) => (
        <li key={item.key} className="attach-chip" data-state={item.state} title={item.error ?? item.name}>
          {/* The picture comes back from the home node once it is there (the page may only load images from it). */}
          {item.file?.kind === "image" ? <img src={`/api/files/${item.file.id}`} alt="" /> : <span className="attach-kind">{item.name.split(".").at(-1)?.slice(0, 4).toUpperCase()}</span>}
          {/* Pasted words are not a file of the user's: no file name, only what they are. */}
          <span className="attach-name">{item.words ? t("attach.pastedText") : item.name}</span>
          <span className="attach-note">{item.state === "uploading" ? t("attach.uploading") : item.state === "failed" ? item.error ?? t("attach.reselect") : item.note ?? fileSize(item.size)}</span>
          <button type="button" onClick={() => attachments.remove(item.key)} aria-label={t("attach.remove", { name: item.name })}><Icon name="close" /></button>
        </li>
      ))}
    </ul>
  );
}

/** The files that went with a message, under the user's words. A picture opens over the page, not in place of it: on
 * a phone's home-screen app a link to the home node opens inside the app, which has no back button. */
export function SentFiles({ files }: { files: FileInfo[] | undefined }) {
  const [viewing, setViewing] = useState<FileInfo | null>(null);
  if (!files?.length) return null;
  const inside = (file: FileInfo) => (
    <>
      {file.kind === "image" ? <img src={`/api/files/${file.id}`} alt="" loading="lazy" /> : <span className="attach-kind">{file.kind === "pdf" ? "PDF" : file.name.split(".").at(-1)?.slice(0, 4).toUpperCase()}</span>}
      <span className="attach-name">{file.name}</span>
      <span className="attach-note">
        {file.kind === "pdf" && file.pages ? t("attach.pages", { n: file.pages }) : fileSize(file.size)}
        {file.kind === "pdf" && file.readable === false ? ` · ${t("attach.unread")}` : ""}
      </span>
    </>
  );
  return (
    <>
      <ul className="sent-files" aria-label={t("attach.label")}>
        {files.map((file) => (
          <li key={file.id}>
            {file.kind === "image"
              ? <button type="button" className="attach-chip attach-open" data-kind={file.kind} title={file.name} onClick={() => setViewing(file)}>{inside(file)}</button>
              : <a href={`/api/files/${file.id}`} target="_blank" rel="noreferrer noopener" className="attach-chip" data-kind={file.kind} title={file.name}>{inside(file)}</a>}
          </li>
        ))}
      </ul>
      {viewing && <ImageView file={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

/** The saved links a message brought (「从链接里选」, notes-links-chats.md §6), under its words as its files are, drawn
 * as they were in the input: each opens its page. */
export function SentLinks({ links }: { links?: readonly BroughtLink[] }) {
  if (!links?.length) return null;
  return (
    <ul className="sent-links" aria-label={t("bring.label")}>
      {links.map((link) => (
        <li key={link.url}>
          <a className="pick-chip sent-link" href={link.url} target="_blank" rel="noreferrer noopener" title={link.url}>
            <Icon name="globe" /><span>{link.title || siteOf(link.url) || link.url}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** The words a question was asked about, picked on a page (lines selected in a note): one quiet line over the message
 * with the page's name and the words, so the turn says which page and which words it was about wherever it is read
 * (a long-term thing's Desk, Zirma's panel, Chats; desk.md v0.8 §15.1). A pick with no words of its own (a mail, a
 * to-do) says nothing here. */
export function AskedAbout({ selection }: { selection?: ViewContext["selection"] }) {
  const words = selection?.text?.replace(/\s+/g, " ").trim();
  if (!words) return null;
  return (
    <blockquote className="asked-about" title={selection?.text}>
      {selection?.title && <b>{t("conv.askedAbout", { title: selection.title })}</b>}{words}
    </blockquote>
  );
}

/** One picture, as large as the window lets it be, over the blurred page; a click beside it, Escape or the close
 * button puts it away. */
function ImageView({ file, onClose }: { file: FileInfo; onClose(): void }) {
  return (
    <Pop onClose={onClose}>
      <figure className="img-view" role="dialog" aria-modal="true" aria-label={file.name}>
        <img src={`/api/files/${file.id}`} alt={file.name} />
        <figcaption>{file.name}</figcaption>
        <button type="button" className="img-view-close" onClick={onClose} aria-label={t("common.close")} title={t("common.close")} autoFocus><Icon name="close" /></button>
      </figure>
    </Pop>
  );
}
