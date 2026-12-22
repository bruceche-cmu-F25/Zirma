/** What is picked to go where the cursor is, from the + list, the / menu or the bar over a phone's keyboard: saved
 * links (「从链接里选」, docs/design/links-notes.md §2), conversations (notes-links-chats.md §4), and files (any files,
 * pictures from a phone's photo library, or one straight from the camera). */
import { useImperativeHandle, useRef, type Ref, type RefObject } from "react";
import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { chatLine } from "@zirma/protocol";
import { videoOf } from "@zirma/module-notes/media";
import { schema } from "./schema.ts";
import { addressAs } from "./materials.ts";
import { LinkPick, type PickLink } from "./LinkPick.tsx";
import { ChatPick } from "./ChatPick.tsx";
import type { NoteChats } from "./chats.ts";

/** Pieces kept as written (addresses, conversations), each on a line of its own, after the cursor's line, or in its
 * place when that line is empty; the cursor after them. */
function putLines(editor: EditorView, raws: readonly string[]): void {
  if (!raws.length) return;
  const lines = raws.map((raw) => schema.nodes.paragraph.create(null, schema.nodes.atom.create({ raw })));
  const { $from } = editor.state.selection;
  const inBlock = $from.depth >= 1;
  const empty = inBlock && !$from.parent.content.size && $from.parent.type === schema.nodes.paragraph;
  const start = inBlock ? (empty ? $from.before(1) : $from.after(1)) : editor.state.doc.content.size;
  let tr = empty ? editor.state.tr.replaceWith(start, $from.after(1), lines) : editor.state.tr.insert(start, lines);
  const after = start + lines.reduce((size, line) => size + line.nodeSize, 0);
  if (after >= tr.doc.content.size) tr = tr.insert(tr.doc.content.size, schema.nodes.paragraph.create());
  editor.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(after + 1, tr.doc.content.size)))).scrollIntoView());
  editor.focus();
}

/** Saved links put where the cursor is, each on a line of its own: a web page as its card, a video as its cover. */
export function putLinks(editor: EditorView | null, chosen: readonly PickLink[]): void {
  if (editor) putLines(editor, chosen.map((link) => (link.video && videoOf(link.url) ? addressAs(link.url, "embed") : link.url)));
}

export type Picking = "links" | "chats";

/** The card open to pick from (`picking`), and what was picked put where the cursor was. */
export function Pickers({ picking, view, savedLinks, chats, onDone }: {
  picking: Picking | null;
  view: RefObject<EditorView | null>;
  /** The links saved in Links (absent when Links is not there). */
  savedLinks?: readonly PickLink[];
  chats?: NoteChats;
  /** The card closed, with or without a pick. */
  onDone(): void;
}) {
  const close = () => { onDone(); view.current?.focus(); };
  if (picking === "links" && savedLinks) return <LinkPick links={savedLinks} onPut={(chosen) => { onDone(); putLinks(view.current, chosen); }} onClose={close} />;
  // Each conversation as its card (notes-links-chats.md §4).
  if (picking === "chats" && chats) return <ChatPick chats={chats.list} onPut={(chosen) => { onDone(); if (view.current) putLines(view.current, chosen.map((chat) => chatLine(chat.id, chat.title))); }} onClose={close} />;
  return null;
}

export interface FileChooserHandle {
  /** Opens the system's chooser: any files, pictures only (a phone offers its photo library), or the camera. */
  choose(from?: "photos" | "camera"): void;
}

/** The system's file choosers, unseen: what is chosen goes to `onChosen`. */
export function FileChooser({ handle, onChosen }: { handle: Ref<FileChooserHandle>; onChosen(files: File[]): void }) {
  const files = useRef<HTMLInputElement>(null);
  const photos = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  useImperativeHandle(handle, () => ({ choose: (from) => (from === "photos" ? photos : from === "camera" ? camera : files).current?.click() }));
  return ([[files, {}], [photos, { accept: "image/*" }], [camera, { accept: "image/*", capture: "environment", multiple: false }]] as const).map(([ref, more], i) => (
    <input key={i} ref={ref} type="file" multiple hidden tabIndex={-1} {...more} onChange={(event) => {
      const chosen = [...(event.target.files ?? [])];
      event.target.value = "";
      if (chosen.length) onChosen(chosen);
    }} />
  ));
}
