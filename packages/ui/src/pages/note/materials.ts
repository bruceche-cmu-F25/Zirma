/** How what is put in a page is drawn when it is neither words nor a picture (docs/design/notes-interaction.md §3.2):
 * a web address on a line of its own as a card, a video's address as its cover with a play button (the site's player
 * loads only once play is pressed), a video or a recording among the notes' files as a player, any other file of
 * theirs as one row (its kind, its name, its size), and a time in the words (`[12:30]`) as a jump in the video above it.
 *
 * The file keeps each as any Markdown reader has it: a bare address, `<address>`, `![](address)`, `![[file.mp4]]`.
 * What a card says (title, site, icon, cover) is the home node's to read and keep (modules/notes cards.ts); the page
 * asks the home node, never the site. */
import type { Node as PmNode } from "prosemirror-model";
import { Plugin, PluginKey, TextSelection, type EditorState } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "prosemirror-view";
import { mediaKind, playerAddress, SITE_NAMES, stampOf, stamps, videoOf, type Video } from "@zirma/module-notes/media";
import type { NoteCard } from "@zirma/module-notes/types";
import { chatAddress, chatOfLine } from "@zirma/protocol";
import { fileSize } from "../../conversation/attach.tsx";
import { quietly } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import { iconMarkup } from "../../shell/icons.tsx";
import type { KeepLink } from "../../shell/keepLink.ts";
import { chatSub, type ChatReader } from "./chats.ts";
import { schema } from "./schema.ts";
import { squareButton, type AskOn } from "./square.ts";

/* ── An address on a line of its own: a link, a card, or (a video) its player ── */

export type AddressForm = "link" | "card" | "embed";

const BARE = /^https?:\/\/[^\s<>]+$/i;
const ANGLED = /^<(https?:\/\/[^\s<>]+)>$/i;
const PICTURED = /^!\[(?:\\.|[^\\\]])*\]\(\s*(?:<(https?:\/\/[^<>\n]+)>|(https?:\/\/[^)\s>]+))\s*\)$/i;

/** The address a kept-as-written piece is, and which of the three ways it is written: bare (a card when it has its
 * line to itself), in angle brackets (always a plain link), or as an embed of a video. Null for anything else: a
 * picture's address is a picture. */
export function addressOf(raw: string): { url: string; form: AddressForm } | null {
  if (BARE.test(raw)) return { url: raw, form: "card" };
  const angled = ANGLED.exec(raw);
  if (angled) return { url: angled[1], form: "link" };
  const pictured = PICTURED.exec(raw);
  const url = pictured?.[1] ?? pictured?.[2];
  return url && videoOf(url) ? { url, form: "embed" } : null;
}

/** An address written the way that draws it as `form`. */
export function addressAs(url: string, form: AddressForm): string {
  if (form === "card") return url;
  if (form === "link") return `<${url}>`;
  return /[()\s]/.test(url) ? `![](<${url}>)` : `![](${url})`;
}

export interface LoneAddress { pos: number; url: string; form: AddressForm; forms: AddressForm[] }

/** The one address a top-level line holds and nothing else, with where it is. */
function loneIn(block: PmNode, offset: number): LoneAddress | null {
  if (block.type !== schema.nodes.paragraph || block.childCount !== 1 || block.firstChild!.type !== schema.nodes.atom) return null;
  const found = addressOf(block.firstChild!.attrs.raw as string);
  if (!found) return null;
  return { pos: offset + 1, ...found, forms: videoOf(found.url) ? ["link", "card", "embed"] : ["link", "card"] };
}

/** Whether a top-level line holds a conversation's link and nothing else: it is drawn as the conversation's card. */
const loneChat = (block: PmNode) => block.type === schema.nodes.paragraph && block.childCount === 1
  && block.firstChild!.type === schema.nodes.atom && chatOfLine(block.firstChild!.attrs.raw as string) !== null;

/** The address the cursor's line is, when the line is nothing else: the page then offers its other forms. */
export function loneAddressAt(state: EditorState): LoneAddress | null {
  const { $from, $to } = state.selection;
  if ($from.depth < 1 || !$from.sameParent($to)) return null;
  return loneIn($from.node(1), $from.before(1));
}

export const cardsKey = new PluginKey("note-cards");

/** Marks each bare address that has its line to itself: it is drawn as a card (embeds.ts reads the mark). One in a
 * sentence, a list or a quote stays a link. With `forms` (a page that can be written in), the address on the line the
 * cursor is in is marked too: it then shows the other ways it can be shown (`formsOf`). */
export function cardsPlugin(options: { forms: boolean }): Plugin {
  return new Plugin({
    key: cardsKey,
    props: {
      decorations(state) {
        const marks: Decoration[] = [];
        state.doc.forEach((block, offset) => {
          const lone = loneIn(block, offset);
          if (lone?.form === "card" || loneChat(block)) marks.push(Decoration.node(offset + 1, offset + 2, {}, { card: true }));
        });
        const here = options.forms ? loneAddressAt(state) : null;
        if (here) marks.push(Decoration.node(here.pos, here.pos + 1, {}, { here: true }));
        return marks.length ? DecorationSet.create(state.doc, marks) : DecorationSet.empty;
      },
    },
  });
}

export const isCard = (decorations: readonly Decoration[]) => decorations.some((one) => (one.spec as { card?: boolean }).card === true);
const isHere = (decorations: readonly Decoration[]) => decorations.some((one) => (one.spec as { here?: boolean }).here === true);

/** Where a piece is drawn from: the editor, and where the piece is in it now. */
export interface Drawn { view: EditorView; getPos(): number | undefined; decorations: readonly Decoration[] }

/** The ways an address with its line to itself can be shown (link, card, and for a video its player), as a few small
 * buttons that belong to the piece itself: beside a link, at the end of a card, in the corner of a video's cover.
 * They are there while the cursor is on the line and gone when it leaves; nothing else in the page moves for them.
 * A press writes the same address the other way, the cursor still on its line. After them, while the address is not
 * among the saved links, 「收进链接」 (docs/design/notes-links-chats.md §6): kept only when pressed. */
class Forms {
  private row: HTMLElement | null = null;
  constructor(private readonly host: HTMLElement, private readonly drawn: Drawn, private readonly url: string, private readonly form: AddressForm, private readonly keep?: KeepLink) {
    this.show(drawn.decorations);
  }
  show(decorations: readonly Decoration[]) {
    const here = isHere(decorations);
    if (here === (this.row !== null)) return;
    if (!here) { this.row!.remove(); this.row = null; return; }
    const row = this.row = el("span", "nt-forms");
    row.contentEditable = "false";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", t("notes.form.title"));
    for (const form of videoOf(this.url) ? ["link", "card", "embed"] as const : ["link", "card"] as const) {
      const button = el("button", "", t(`notes.form.${form}`));
      button.type = "button";
      button.setAttribute("aria-pressed", String(form === this.form));
      button.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); });
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const { view, getPos } = this.drawn;
        const pos = getPos();
        if (pos === undefined || form === this.form) return;
        const tr = view.state.tr.setNodeMarkup(pos, undefined, { raw: addressAs(this.url, form) });
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)));
        view.focus();
      });
      row.append(button);
    }
    if (this.keep && !this.keep.saved(this.url)) {
      const keep = this.keep;
      const button = el("button", "nt-forms-keep", t("keep.button"));
      button.type = "button";
      button.title = t("keep.title");
      button.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); });
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        keep.save(this.url);
        button.remove();
      });
      row.append(button);
    }
    this.host.append(row);
  }
}
const inForms = (event: Event) => (event.target as Element | null)?.closest?.(".nt-forms") != null;

/** An address shown as the link it is: in a sentence, or in angle brackets on a line of its own (then with the other
 * ways to show it while the cursor is on the line). A click opens it (NoteEditor's click handling). */
export class LinkView implements NodeView {
  dom: HTMLElement;
  private readonly forms: Forms | null;
  constructor(private readonly raw: string, url: string, form: AddressForm, drawn: Drawn, keep?: KeepLink) {
    this.dom = el("span", "nt-address");
    const link = el("a", "nt-link", url);
    link.href = url;
    link.rel = "noopener noreferrer";
    this.dom.append(link);
    // A bare address in a sentence has no other form to take; one that is alone on its line is a card, not this.
    this.forms = form === "link" ? new Forms(this.dom, drawn, url, form, keep) : null;
  }
  /** The same address, and not one that now has its line to itself (that is drawn again, as a card). */
  update(node: PmNode, decorations: readonly Decoration[]) {
    if (node.type !== schema.nodes.atom || node.attrs.raw !== this.raw || isCard(decorations)) return false;
    this.forms?.show(decorations);
    return true;
  }
  ignoreMutation() { return true; }
  stopEvent(event: Event) { return inForms(event); }
}

/* ── What the home node read of an address ── */

export type CardReader = (url: string) => Promise<NoteCard>;

/** One asking per address while the notes are open: a page draws the same address again without asking again. One
 * that was not read (the site did not answer, the web is off) is asked for afresh the next time it is drawn. */
export function rememberingCards(read: CardReader): CardReader {
  const known = new Map<string, Promise<NoteCard>>();
  return (url) => {
    const kept = known.get(url);
    if (kept) return kept;
    const asked = read(url).then((card) => { if (card.state !== "read") known.delete(url); return card; }, (error) => { known.delete(url); throw error; });
    known.set(url, asked);
    return asked;
  };
}

const moduleFile = (name: string) => `/api/modules/note/files/${encodeURIComponent(name)}`;
/** An address as it reads without its scheme: `research.google/pubs/mapreduce`. */
const plainAddress = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };

const svg = (path: string) => `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${path}"/></svg>`;
const PLAY = "M7 5.2v9.6L14.5 10z";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.className = className;
  if (text !== undefined) made.textContent = text;
  return made;
}

/** A web page as a card: its site's icon (or the site's first letter), its title, and under it the site and what the
 * page says of itself. Until the home node answers, and when it cannot read the page, the address itself. A click
 * opens the page (NoteEditor's click handling, as for any link in the words). */
export class CardView implements NodeView {
  dom: HTMLAnchorElement;
  private readonly forms: Forms;
  constructor(readonly url: string, read: CardReader | undefined, drawn: Drawn, square?: AskOn, keep?: KeepLink) {
    const host = hostOf(url);
    this.dom = el("a", "nt-card");
    this.dom.href = url;
    this.dom.target = "_blank";
    this.dom.rel = "noopener noreferrer";
    const icon = el("span", "nt-card-icon", host.slice(0, 1).toUpperCase());
    const title = el("span", "nt-card-title", plainAddress(url));
    const sub = el("span", "nt-card-sub", host);
    const meta = el("span", "nt-card-meta");
    meta.append(title, sub);
    this.dom.append(icon, meta);
    // Zirma's square (square.ts): the page is read with the address as it is written.
    if (square) this.dom.append(squareButton({ ref: url, name: host }, square));
    this.forms = new Forms(this.dom, drawn, url, "card", keep);
    // Not read (the home node not reached): the card keeps the address, which is all the page itself holds.
    if (read) void quietly(read(url).then((card) => {
      if (card.title) title.textContent = card.title;
      const said = card.title ? card.description : undefined;
      sub.textContent = said ? `${host} · ${said}` : host;
      if (!card.icon) return;
      const image = document.createElement("img");
      image.alt = "";
      image.draggable = false;
      // A site's icon that will not draw leaves the letter.
      image.addEventListener("load", () => icon.replaceChildren(image));
      image.src = moduleFile(card.icon);
    }), "best-effort");
  }
  /** Still this address, and still alone on its line; else it is drawn again, as the link it then is. */
  update(node: PmNode, decorations: readonly Decoration[]) {
    if (node.type !== schema.nodes.atom || node.attrs.raw !== this.url || !isCard(decorations)) return false;
    this.forms.show(decorations);
    return true;
  }
  ignoreMutation() { return true; }
  stopEvent(event: Event) { return inForms(event) || (event.target as Element | null)?.closest?.(".nt-zq") != null; }
}

/* ── A conversation put in a page (docs/design/notes-links-chats.md §4) ── */

/** What a conversation's card or word is handed by the page: how to read what it is now, and how to open it beside. */
export interface ChatSide { read?: ChatReader; open?(id: string): void; square?: AskOn }

/** A conversation as a card, on a line of its own: Zirma's mark, its title, and under it the day it began and what
 * was first asked. A click opens it beside the page. Until the home node answers, the title the file wrote; when the
 * home node has no such conversation (deleted, or another's), that title faded, 「这段对话不在了」, and no click. */
export class ChatCardView implements NodeView {
  dom: HTMLElement;
  constructor(private readonly raw: string, id: string, written: string, side: ChatSide) {
    this.dom = el("span", "nt-card nt-chat");
    this.dom.dataset.chat = id;
    this.dom.setAttribute("role", "link");
    const icon = el("span", "nt-card-icon nt-chat-mark");
    icon.innerHTML = iconMarkup("zirma");
    const title = el("span", "nt-card-title", written);
    const sub = el("span", "nt-card-sub", "\u00a0");
    const meta = el("span", "nt-card-meta");
    meta.append(title, sub);
    this.dom.append(icon, meta);
    const square = side.square ? squareButton({ ref: chatAddress(id), name: written }, side.square) : null;
    if (square) this.dom.append(square);
    let gone = false;
    this.dom.addEventListener("click", (event) => {
      if ((event.target as Element | null)?.closest?.(".nt-zq") || gone) return;
      event.preventDefault();
      side.open?.(id);
    });
    if (side.read) void quietly(side.read(id).then((head) => {
      if (!head) {
        gone = true;
        this.dom.classList.add("nt-chat-gone");
        this.dom.setAttribute("aria-disabled", "true");
        sub.textContent = t("notes.chat.gone");
        square?.remove();
        return;
      }
      title.textContent = head.title;
      sub.textContent = chatSub(head);
      if (square) square.replaceWith(squareButton({ ref: chatAddress(id), name: head.title }, side.square!));
    }), "best-effort");
  }
  /** Still this conversation, and still alone on its line; else drawn again, as the word it then is. */
  update(node: PmNode, decorations: readonly Decoration[]) {
    return node.type === schema.nodes.atom && node.attrs.raw === this.raw && isCard(decorations);
  }
  ignoreMutation() { return true; }
  stopEvent(event: Event) { return (event.target as Element | null)?.closest?.(".nt-zq") != null; }
}

/** A conversation written in a sentence: one word with Zirma's mark before it, its title; a click opens it beside. */
export class ChatWordView implements NodeView {
  dom: HTMLElement;
  constructor(private readonly raw: string, id: string, written: string, side: ChatSide) {
    this.dom = el("span", "nt-chat-word");
    this.dom.dataset.chat = id;
    this.dom.setAttribute("role", "link");
    const mark = el("span", "nt-chat-mark");
    mark.innerHTML = iconMarkup("zirma");
    const title = el("span", "", written);
    this.dom.append(mark, title);
    let gone = false;
    this.dom.addEventListener("click", (event) => { if (gone) return; event.preventDefault(); side.open?.(id); });
    if (side.read) void quietly(side.read(id).then((head) => {
      if (head) { title.textContent = head.title; return; }
      gone = true;
      this.dom.classList.add("nt-chat-gone");
      this.dom.setAttribute("aria-disabled", "true");
      this.dom.title = t("notes.chat.gone");
    }), "best-effort");
  }
  update(node: PmNode, decorations: readonly Decoration[]) {
    return node.type === schema.nodes.atom && node.attrs.raw === this.raw && !isCard(decorations);
  }
  ignoreMutation() { return true; }
}

/** What a time in the words asks of the player above it. */
const PLAY_AT = "nt-play-at";

/** A video on a site, by its address: its cover and title with a play button. Nothing of the site is loaded until
 * play is pressed; then its own player takes the cover's place and plays. A time in the words restarts it there. */
export class VideoView implements NodeView {
  dom: HTMLElement;
  private frame: HTMLIFrameElement | null = null;
  private readonly forms: Forms;
  constructor(private readonly raw: string, private readonly video: Video, url: string, read: CardReader | undefined, drawn: Drawn, keep?: KeepLink) {
    this.dom = el("span", "nt-video");
    this.dom.dataset.site = video.site;
    // What paper gets in its place (print.ts): the video's name and where it is.
    this.dom.dataset.address = url;
    const poster = el("button", "nt-video-poster");
    poster.type = "button";
    const play = el("span", "nt-video-play");
    play.innerHTML = svg(PLAY);
    const title = el("b", "", SITE_NAMES[video.site]);
    const cap = el("span", "nt-video-cap");
    cap.append(title, el("span", "", `${SITE_NAMES[video.site]} · ${t("notes.video.onPlay")}`));
    poster.append(play, cap);
    poster.setAttribute("aria-label", t("notes.video.play"));
    poster.addEventListener("mousedown", (event) => event.preventDefault());
    poster.addEventListener("click", (event) => { event.preventDefault(); this.play(); });
    this.dom.append(poster);
    this.forms = new Forms(this.dom, drawn, url, "embed", keep);
    this.dom.addEventListener(PLAY_AT, (event) => this.play((event as CustomEvent<number>).detail));
    // Not read: the cover stays plain and named by its site; the video plays all the same.
    if (read) void quietly(read(url).then((card) => {
      if (card.title) { title.textContent = card.title; this.dom.dataset.title = card.title; poster.setAttribute("aria-label", `${t("notes.video.play")}: ${card.title}`); }
      if (!card.cover) return;
      const cover = el("img", "nt-video-cover");
      cover.alt = "";
      cover.draggable = false;
      cover.addEventListener("load", () => poster.prepend(cover));
      cover.src = moduleFile(card.cover);
    }), "best-effort");
  }
  /** The site's player, from `at` seconds in (or where the address says). Loading it is what starts it. */
  private play(at?: number) {
    const frame = this.frame ?? el("iframe", "nt-video-frame");
    frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    frame.allowFullscreen = true;
    // The site learns that a page on this address plays its video, never which page: some players refuse to play
    // without being told where they are shown.
    frame.referrerPolicy = "strict-origin";
    frame.title = SITE_NAMES[this.video.site];
    frame.src = playerAddress(this.video, at);
    if (!this.frame) { this.frame = frame; this.dom.querySelector(".nt-video-poster")?.replaceWith(frame); this.dom.dataset.playing = ""; }
  }
  /** The same video: it stays as it is (a player that is playing goes on playing). */
  update(node: PmNode, decorations: readonly Decoration[]) {
    if (node.type !== schema.nodes.atom || node.attrs.raw !== this.raw) return false;
    this.forms.show(decorations);
    return true;
  }
  ignoreMutation() { return true; }
  stopEvent() { return true; }
}

/** A video or a recording that is one of the notes' files: the browser's own player. One the browser cannot play
 * turns back into the file's chip (`fallback`), which opens it elsewhere. */
export class MediaView implements NodeView {
  dom: HTMLElement;
  constructor(private readonly target: string, name: string, src: string, kind: "video" | "audio", fallback: () => HTMLElement) {
    this.dom = el("span", "nt-media");
    this.dom.dataset.kind = kind;
    this.dom.dataset.name = name.split("/").pop()!;
    const player = document.createElement(kind);
    player.controls = true;
    player.preload = "metadata";
    if (kind === "video") (player as HTMLVideoElement).playsInline = true;
    player.setAttribute("aria-label", name);
    player.addEventListener("error", () => { this.dom.className = "nt-media-none"; this.dom.replaceChildren(fallback()); });
    player.src = src;
    if (kind === "audio") this.dom.append(el("span", "nt-media-name", name.split("/").pop()!));
    this.dom.append(player);
    this.dom.addEventListener(PLAY_AT, (event) => {
      player.currentTime = (event as CustomEvent<number>).detail;
      // A browser may want a press on the player itself first: it is then at the time asked for, waiting.
      void quietly(player.play(), "best-effort");
    });
  }
  update(node: PmNode) { return node.type === schema.nodes.wiki && node.attrs.embed === true && node.attrs.target === this.target; }
  ignoreMutation() { return true; }
  stopEvent(event: Event) { return !event.type.startsWith("drag"); }
}

/** Any other file among the notes' files, embedded in a page (`![[数据.xlsx]]`): one row, as a PDF's card is, with
 * its kind, its name, and its size; pressed, it opens as the browser opens it (a download, or the Mac's own app).
 * The size is asked of the home node for one byte of the file (its `Content-Range` says the whole). A text or table
 * file, which Zirma can read, has Zirma's square at the row's end (`square`, square.ts). */
export class FileView implements NodeView {
  dom: HTMLElement;
  constructor(private readonly target: string, name: string, href: string, square: HTMLElement | null) {
    const shown = name.split("/").pop()!;
    const dot = shown.lastIndexOf(".");
    const kind = dot > 0 ? shown.slice(dot + 1).toUpperCase() : "";
    this.dom = el("span", "nt-pdf nt-fileblock");
    this.dom.dataset.name = shown;
    const open = el("a", "nt-pdf-card");
    open.href = href;
    open.target = "_blank";
    open.rel = "noopener noreferrer";
    open.title = t("notes.openFile");
    const meta = el("span", "nt-card-meta");
    const sub = el("span", "nt-card-sub", kind);
    meta.append(el("span", "nt-card-title", shown), sub);
    open.append(el("span", "nt-file-kind", kind.slice(0, 4)), meta);
    const row = el("span", "nt-pdf-row");
    row.append(open);
    if (square) row.append(square);
    this.dom.append(row);
    void quietly(fetch(href, { headers: { Range: "bytes=0-0" } }).then(async (answer) => {
      await answer.body?.cancel();
      const whole = Number(answer.headers.get("Content-Range")?.split("/")[1] ?? answer.headers.get("Content-Length"));
      if (answer.ok && Number.isFinite(whole) && whole > 0) sub.textContent = kind ? `${kind} · ${fileSize(whole)}` : fileSize(whole);
    }), "best-effort");
  }
  update(node: PmNode) { return node.type === schema.nodes.wiki && node.attrs.embed === true && node.attrs.target === this.target; }
  ignoreMutation() { return true; }
  stopEvent(event: Event) { return (event.target as Element | null)?.closest?.(".nt-zq") != null; }
}

/* ── A time in the words: `[12:30]` jumps there in the video above it ── */

const stampsKey = new PluginKey<DecorationSet>("note-stamps");

/** Whether the page has anything a time could jump in. */
function playable(doc: PmNode): boolean {
  let found = false;
  doc.descendants((node) => {
    if (found) return false;
    if (node.type === schema.nodes.atom) found = addressOf(node.attrs.raw as string)?.form === "embed";
    else if (node.type === schema.nodes.wiki) found = node.attrs.embed === true && mediaKind((node.attrs.target as string).split(/[#^]/)[0].trim()) !== null;
    return !found;
  });
  return found;
}

function stampMarks(doc: PmNode): DecorationSet {
  if (!playable(doc)) return DecorationSet.empty;
  const marks: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type === schema.nodes.code_block || node.type === schema.nodes.raw) return false;
    if (!node.isText || schema.marks.code.isInSet(node.marks)) return true;
    for (const one of stamps(node.text ?? "")) {
      marks.push(Decoration.inline(pos + one.from, pos + one.to, { class: "nt-stamp", "data-seconds": String(one.seconds), title: t("notes.stamp.jump", { at: stampOf(one.seconds) }) }));
    }
    return true;
  });
  return DecorationSet.create(doc, marks);
}

/** The player a time belongs to: the last one above it in the page, else the first one in the page. */
function playerFor(stamp: Element, page: Element): Element | null {
  const players = [...page.querySelectorAll(".nt-video, .nt-media")];
  const above = players.filter((one) => one.compareDocumentPosition(stamp) & Node.DOCUMENT_POSITION_FOLLOWING);
  return above.at(-1) ?? players[0] ?? null;
}

/** In a page with a video or a recording, each time written in the words is marked, and a click on one plays from
 * there. A page with nothing to play shows its times as the words they are. */
export function stampsPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: stampsKey,
    state: { init: (_config, state) => stampMarks(state.doc), apply: (tr, marks) => (tr.docChanged ? stampMarks(tr.doc) : marks) },
    props: {
      decorations: (state) => stampsKey.getState(state),
      handleDOMEvents: {
        click(view: EditorView, event: Event) {
          const stamp = (event.target as Element | null)?.closest?.(".nt-stamp");
          const player = stamp ? playerFor(stamp, view.dom) : null;
          if (!stamp || !player) return false;
          event.preventDefault();
          player.dispatchEvent(new CustomEvent(PLAY_AT, { detail: Number(stamp.getAttribute("data-seconds")) }));
          player.scrollIntoView({ block: "nearest", behavior: "smooth" });
          return true;
        },
      },
    },
  });
}
