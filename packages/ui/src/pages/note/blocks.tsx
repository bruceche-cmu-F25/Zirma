/** Writing blocks as you would in Notion (notes.md 4.5, research 3.2): a `/` menu to make a block, a handle beside
 * each block to drag it or add one under it, a small bar over selected words, and tables and callouts edited in place.
 * The file stays plain Markdown: these only change the blocks the editor holds. */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { setBlockType, toggleMark } from "prosemirror-commands";
import type { Node as PmNode, NodeType } from "prosemirror-model";
import { NodeSelection, TextSelection, type Command, type EditorState } from "prosemirror-state";
import type { EditorView, NodeView } from "prosemirror-view";
import { COLOR_HUE, schema } from "./schema.ts";
import { t, type Key } from "../../i18n/index.ts";
import { MOD } from "../../shell/platform.ts";
import { Icon, type IconName } from "../../shell/icons.tsx";
import type { AskKind } from "./ask.ts";
import { linkChoices, linkQuery, linkTarget, type LinkPage } from "./linkMenu.ts";
import { PageGlyph } from "./pageIcons.tsx";
import { addressAs } from "./materials.ts";
import { videoOf } from "@zirma/module-notes/media";
import { TEXT_COLORS, type TextColor } from "@zirma/module-notes/markdown";
import { usePressAway } from "../../shell/useMenu.ts";

/* ── Tables ── */

/** Where the cursor is in a table: the table's position, and the row and column. */
export function cellAt(state: EditorState): { table: number; node: PmNode; row: number; col: number } | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type === schema.nodes.table_cell) {
      return { table: $from.before(depth - 2), node: $from.node(depth - 2), row: $from.index(depth - 2), col: $from.index(depth - 1) };
    }
  }
  return null;
}

/** The position inside a cell (row, col) of the table at `table`. */
function cellStart(doc: PmNode, table: number, row: number, col: number): number {
  const node = doc.nodeAt(table)!;
  let pos = table + 1;
  for (let r = 0; r < row; r++) pos += node.child(r).nodeSize;
  pos += 1;
  for (let c = 0; c < col; c++) pos += node.child(row).child(c).nodeSize;
  return pos + 1;
}

const emptyRow = (width: number) => schema.nodes.table_row.create(null, Array.from({ length: width }, () => schema.nodes.table_cell.create()));

function rebuild(state: EditorState, at: { table: number; node: PmNode }, rows: PmNode[][], align: unknown[]): import("prosemirror-state").Transaction {
  const table = schema.nodes.table.create({ align }, rows.map((cells) => schema.nodes.table_row.create(null, cells)));
  return state.tr.replaceWith(at.table, at.table + at.node.nodeSize, table);
}

const cellsOf = (table: PmNode) => { const rows: PmNode[][] = []; table.forEach((row) => { const cells: PmNode[] = []; row.forEach((cell) => cells.push(cell)); rows.push(cells); }); return rows; };

export const tableCommands = {
  /** Tab: the next cell; past the last, a new row. Shift-Tab: the cell before. */
  move(by: 1 | -1): Command {
    return (state, dispatch) => {
      const at = cellAt(state);
      if (!at) return false;
      const width = at.node.child(0).childCount, height = at.node.childCount;
      let row = at.row, col = at.col + by;
      if (col >= width) { col = 0; row++; }
      if (col < 0) { col = width - 1; row--; }
      if (row < 0) return true;
      if (!dispatch) return true;
      let tr = state.tr;
      if (row >= height) tr = tr.insert(at.table + at.node.nodeSize - 1, emptyRow(width));
      dispatch(tr.setSelection(TextSelection.create(tr.doc, cellStart(tr.doc, at.table, row, col))).scrollIntoView());
      return true;
    };
  },
  /** Enter: the cell below; past the last row, a new row. */
  down: ((state, dispatch) => {
    const at = cellAt(state);
    if (!at) return false;
    if (!dispatch) return true;
    let tr = state.tr;
    if (at.row + 1 >= at.node.childCount) tr = tr.insert(at.table + at.node.nodeSize - 1, emptyRow(at.node.child(0).childCount));
    dispatch(tr.setSelection(TextSelection.create(tr.doc, cellStart(tr.doc, at.table, at.row + 1, at.col))).scrollIntoView());
    return true;
  }) as Command,
  addRow: ((state, dispatch) => {
    const at = cellAt(state);
    if (!at) return false;
    const rows = cellsOf(at.node);
    rows.splice(at.row + 1, 0, Array.from({ length: rows[0].length }, () => schema.nodes.table_cell.create()));
    if (dispatch) { const tr = rebuild(state, at, rows, at.node.attrs.align as unknown[]); dispatch(tr.setSelection(TextSelection.create(tr.doc, cellStart(tr.doc, at.table, at.row + 1, at.col)))); }
    return true;
  }) as Command,
  addColumn: ((state, dispatch) => {
    const at = cellAt(state);
    if (!at) return false;
    const rows = cellsOf(at.node).map((cells) => { const next = [...cells]; next.splice(at.col + 1, 0, schema.nodes.table_cell.create()); return next; });
    const align = [...(at.node.attrs.align as unknown[])];
    align.splice(at.col + 1, 0, null);
    if (dispatch) { const tr = rebuild(state, at, rows, align); dispatch(tr.setSelection(TextSelection.create(tr.doc, cellStart(tr.doc, at.table, at.row, at.col + 1)))); }
    return true;
  }) as Command,
  deleteRow: ((state, dispatch) => {
    const at = cellAt(state);
    if (!at) return false;
    const rows = cellsOf(at.node);
    if (rows.length <= 1) { dispatch?.(state.tr.delete(at.table, at.table + at.node.nodeSize)); return true; }
    rows.splice(at.row, 1);
    if (dispatch) { const tr = rebuild(state, at, rows, at.node.attrs.align as unknown[]); dispatch(tr.setSelection(TextSelection.create(tr.doc, cellStart(tr.doc, at.table, Math.min(at.row, rows.length - 1), at.col)))); }
    return true;
  }) as Command,
  deleteColumn: ((state, dispatch) => {
    const at = cellAt(state);
    if (!at) return false;
    const rows = cellsOf(at.node);
    if (rows[0].length <= 1) { dispatch?.(state.tr.delete(at.table, at.table + at.node.nodeSize)); return true; }
    const next = rows.map((cells) => cells.filter((_, i) => i !== at.col));
    const align = (at.node.attrs.align as unknown[]).filter((_, i) => i !== at.col);
    if (dispatch) { const tr = rebuild(state, at, next, align); dispatch(tr.setSelection(TextSelection.create(tr.doc, cellStart(tr.doc, at.table, at.row, Math.min(at.col, next[0].length - 1))))); }
    return true;
  }) as Command,
};

/* ── Callouts ── */

export const CALLOUT_TYPES = ["note", "tip", "info", "warning", "danger", "question"] as const;

/** A callout: a header with its kind (click to change) and its title, then its words. */
/** The titles Zirma gives its explaining blocks (modules/notes/src/merge.ts), and none. */
const STOCK_EXPLAIN = new Set(["", "讲解", "explained"]);

export class CalloutView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private node: PmNode;
  private kind: HTMLButtonElement;
  private title: HTMLInputElement;
  constructor(node: PmNode, view: EditorView, getPos: () => number | undefined, editable: boolean) {
    this.node = node;
    this.dom = document.createElement("div");
    this.dom.className = "nt-callout";
    const head = document.createElement("div");
    head.className = "nt-callout-head";
    head.contentEditable = "false";
    this.kind = document.createElement("button");
    this.kind.type = "button";
    this.kind.className = "nt-callout-kind";
    this.kind.disabled = !editable;
    this.kind.title = t("notes.callout.change");
    this.kind.addEventListener("mousedown", (event) => event.preventDefault());
    this.kind.addEventListener("click", () => {
      const pos = getPos();
      // Zirma's explaining (notes-study.md 4.4) is its own kind: not one to cycle through.
      if (pos === undefined || String(this.node.attrs.type).toLowerCase() === "explain") return;
      const at = CALLOUT_TYPES.indexOf(this.node.attrs.type as (typeof CALLOUT_TYPES)[number]);
      view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, type: CALLOUT_TYPES[(at + 1) % CALLOUT_TYPES.length] }));
    });
    this.title = document.createElement("input");
    this.title.className = "nt-callout-title";
    this.title.placeholder = t("notes.callout.title");
    this.title.readOnly = !editable;
    const commit = () => {
      const pos = getPos();
      if (pos === undefined || this.title.value === this.node.attrs.title) return;
      view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, title: this.title.value.replace(/\s+/g, " ").trim() }));
    };
    this.title.addEventListener("change", commit);
    this.title.addEventListener("blur", commit);
    this.title.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        commit();
        const pos = getPos();
        if (pos !== undefined) { view.focus(); view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 1))); }
      }
    });
    head.append(this.kind, this.title);
    this.contentDOM = document.createElement("div");
    this.contentDOM.className = "nt-callout-body";
    this.dom.append(head, this.contentDOM);
    this.paint();
  }
  private paint() {
    const type = String(this.node.attrs.type).toLowerCase();
    this.dom.dataset.type = type;
    this.kind.textContent = (CALLOUT_TYPES as readonly string[]).includes(type) || type === "explain" ? t(`notes.callout.${type}` as Key) : type;
    if (document.activeElement !== this.title) this.title.value = this.node.attrs.title as string;
    // Zirma's explaining says so once (notes-interaction.md §3.4): its stock title (「讲解」, written by the model in
    // either language) is the label's own word, so it is not shown a second time beside it.
    this.title.hidden = type === "explain" && STOCK_EXPLAIN.has(String(this.node.attrs.title).trim().toLowerCase());
  }
  update(node: PmNode) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.paint();
    return true;
  }
  stopEvent(event: Event) { return (event.target as Node) === this.title || (event.target as Node) === this.kind; }
  ignoreMutation(mutation: MutationRecord | { type: "selection"; target: Node }) {
    return mutation.type === "selection" ? false : !this.contentDOM.contains(mutation.target as Node);
  }
}

/* ── The / menu ── */

export interface SlashContext {
  /** Makes a page under this one and answers its path, to link to. */
  newSubpage(): Promise<string | null>;
  /** Asks for files and puts them where the cursor is: any files, pictures only (a phone offers its photo library),
   * or one straight from the camera. */
  pickFiles(from?: "photos" | "camera"): void;
  /** Asks for a web address and puts it where the cursor is: as it is (a card, on a line of its own), or as a video's
   * player. */
  askAddress(kind: AddressAsk): void;
  /** Asks Zirma about the selected words (the bar over them: explain, translate, ask; ⌘J asks); false when there are
   * none to ask about. */
  ask(kind?: AskKind): boolean;
  /** Asks Zirma about the whole page: the cursor goes to the bar under it (`/ask`). */
  askPage(): void;
  /** The pages the `[[` menu can link to, and the page being written in. */
  links(): { pages: readonly LinkPage[]; here: string | null };
  /** Opens the links saved in Links, to put some in the page (docs/design/links-notes.md §2); absent when Links is not
   * there to pick from. */
  pickLinks?(): void;
  /** Opens the user's conversations, to put some in the page as their cards (notes-links-chats.md §4); absent where
   * the page has none to offer. */
  pickChats?(): void;
  /** Asks Zirma for links, conversations and pages that belong with this one (notes-links-chats.md §5); absent where
   * Zirma cannot be asked from the page. */
  findRelated?(): void;
}

export type AddressAsk = "link" | "video";

/** One line of the one list things are added from (notes-interaction.md §3.1): what is brought into the page first
 * (a photo, a file, a web address, a video), then what is written (a heading, a list, a table…). `icon` draws a line
 * icon in place of the mark's letters; `when` leaves a line out where it has no use. */
export interface SlashItem { id: string; group: "bring" | "write"; label: Key; words: string; mark: string; icon?: IconName; when?(context: SlashContext): boolean; run(view: EditorView, context: SlashContext): void }

/** A device with a camera to take a picture with for a page: one that is touched, not pointed at. */
const hasCamera = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

const turnInto = (type: NodeType, attrs?: Record<string, unknown>) => (view: EditorView) => { setBlockType(type, attrs)(view.state, view.dispatch); };

/** A block put after the cursor's block (or in place of it, when that line is empty), the cursor in its first text. */
function insertBlock(view: EditorView, node: PmNode) {
  const { $from } = view.state.selection;
  const block = $from.before(1), end = $from.after(1);
  const empty = !$from.parent.content.size && $from.parent.type === schema.nodes.paragraph;
  let tr = empty ? view.state.tr.replaceWith(block, end, node) : view.state.tr.insert(end, node);
  const at = empty ? block : end;
  if (at + node.nodeSize >= tr.doc.content.size) tr = tr.insert(tr.doc.content.size, schema.nodes.paragraph.create());
  const inside = node.type === schema.nodes.rule ? at + node.nodeSize + 1 : at + (node.type === schema.nodes.table ? 3 : 1);
  view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(inside, tr.doc.content.size)))).scrollIntoView());
}

export const SLASH_ITEMS: SlashItem[] = [
  { id: "photo", group: "bring", label: "notes.slash.photo", words: "photo picture image 照片 图片 相册 相片", mark: "", icon: "image", run: (_view, context) => context.pickFiles("photos") },
  { id: "camera", group: "bring", label: "notes.slash.camera", words: "camera take photo 拍照 相机 拍", mark: "", icon: "camera", when: hasCamera, run: (_view, context) => context.pickFiles("camera") },
  { id: "file", group: "bring", label: "notes.slash.file", words: "file pdf word audio recording attachment 文件 附件 录音 音频", mark: "", icon: "clip", run: (_view, context) => context.pickFiles() },
  { id: "link", group: "bring", label: "notes.slash.link", words: "link url web address page 链接 网址 网页", mark: "", icon: "link", run: (_view, context) => context.askAddress("link") },
  { id: "video", group: "bring", label: "notes.slash.video", words: "video youtube bilibili vimeo embed 视频 嵌入", mark: "", icon: "video", run: (_view, context) => context.askAddress("video") },
  { id: "links", group: "bring", label: "notes.slash.links", words: "links saved bookmarks from links 从链接 收下 收藏 书签", mark: "", icon: "globe", when: (context) => !!context.pickLinks, run: (_view, context) => context.pickLinks?.() },
  { id: "chats", group: "bring", label: "notes.slash.chats", words: "chat chats conversation talk 对话 聊天 聊过", mark: "", icon: "chat", when: (context) => !!context.pickChats, run: (_view, context) => context.pickChats?.() },
  { id: "related", group: "bring", label: "notes.slash.related", words: "related find similar connected 相关 找相关 关联 有关", mark: "", icon: "zirma", when: (context) => !!context.findRelated, run: (_view, context) => context.findRelated?.() },
  { id: "text", group: "write", label: "notes.slash.text", words: "text paragraph 正文 文字", mark: "T", run: turnInto(schema.nodes.paragraph) },
  { id: "h1", group: "write", label: "notes.help.h1", words: "h1 heading title 标题 大标题", mark: "H1", run: turnInto(schema.nodes.heading, { level: 1 }) },
  { id: "h2", group: "write", label: "notes.help.h2", words: "h2 heading 标题 中标题", mark: "H2", run: turnInto(schema.nodes.heading, { level: 2 }) },
  { id: "h3", group: "write", label: "notes.help.h3", words: "h3 heading 标题 小标题", mark: "H3", run: turnInto(schema.nodes.heading, { level: 3 }) },
  { id: "bullet", group: "write", label: "notes.help.bullet", words: "bullet list 列表 无序", mark: "•", run: turnInto(schema.nodes.item, { list: "bullet", depth: 0 }) },
  { id: "ordered", group: "write", label: "notes.help.ordered", words: "number ordered list 编号 有序", mark: "1.", run: turnInto(schema.nodes.item, { list: "ordered", depth: 0, number: 1 }) },
  { id: "task", group: "write", label: "notes.help.task", words: "todo task checkbox 待办 任务", mark: "[ ]", run: turnInto(schema.nodes.item, { list: "task", depth: 0, checked: false }) },
  { id: "quote", group: "write", label: "notes.help.quote", words: "quote 引用", mark: "“", run: turnInto(schema.nodes.quote) },
  { id: "callout", group: "write", label: "notes.slash.callout", words: "callout note tip 提示 提示框 标注", mark: "!", run: turnInto(schema.nodes.callout, { type: "note", fold: "", title: "" }) },
  { id: "code", group: "write", label: "notes.slash.code", words: "code 代码", mark: "</>", run: turnInto(schema.nodes.code_block) },
  { id: "table", group: "write", label: "notes.slash.table", words: "table 表格", mark: "#", run: (view) => insertBlock(view, schema.nodes.table.create({ align: [null, null, null] }, [emptyRow(3), emptyRow(3)])) },
  { id: "rule", group: "write", label: "notes.help.rule", words: "divider rule line 分割线 分隔", mark: "—", run: (view) => insertBlock(view, schema.nodes.rule.create()) },
  { id: "page", group: "write", label: "notes.slash.page", words: "page subpage 子页面 页面", mark: "[[ ]]", run: (view, context) => {
    // Linked by its path (another page may have the same name), shown by its name.
    void context.newSubpage().then((id) => { if (id) view.dispatch(view.state.tr.replaceSelectionWith(schema.nodes.wiki.create({ target: id, alias: id.split("/").pop(), raw: "" }), false)); });
  } },
  { id: "ask", group: "write", label: "notes.slash.ask", words: "ask zirma ai 问 提问 问问", mark: "?", run: (_view, context) => context.askPage() },
];

/** The words typed after `/` in the cursor's line, with where they are; null when there is no menu to show. */
export function slashQuery(state: EditorState): { from: number; to: number; query: string } | null {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parent.type === schema.nodes.code_block || $from.parent.type === schema.nodes.raw || $from.parent.type === schema.nodes.table_cell) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼");
  const found = /(?:^|\s)\/([^\s/]{0,20})$/.exec(before);
  if (!found) return null;
  return { from: $from.pos - found[1].length - 1, to: $from.pos, query: found[1].toLowerCase() };
}

/** The items for what was typed after `/`, best first: a name that starts with it, a word that starts with it, then
 * anything that has it ("表" puts 表格 before 列表). */
export function slashItems(query: string, context: SlashContext): SlashItem[] {
  const offered = SLASH_ITEMS.filter((item) => item.when?.(context) ?? true);
  if (!query) return offered;
  const rank = (item: SlashItem) => {
    const label = t(item.label).toLowerCase(), words = item.words.split(" ");
    if (label.startsWith(query)) return 0;
    if (words.some((word) => word.startsWith(query))) return 1;
    if (label.includes(query) || item.words.includes(query)) return 2;
    return 3;
  };
  return offered.map((item) => ({ item, rank: rank(item) })).filter((one) => one.rank < 3).sort((a, b) => a.rank - b.rank).map((one) => one.item);
}

/* ── Menus typed into the words: `/` for blocks, `[[` for pages to link ── */

/** Where a menu was typed, and what was typed after its `/` or `[[`. */
export interface MenuAt { kind: "slash" | "link"; from: number; to: number; query: string }

/** One line of such a menu: its mark, its words (and a quieter note), and what choosing it does. */
export interface MenuItem { id: string; mark: ReactNode; label: string; note?: string; /** Said above this line: its group's name, on the group's first line. */ head?: string; choose(view: EditorView): void }

/** The menu the words before the cursor open, if any. */
export function menuAt(state: EditorState): MenuAt | null {
  const link = linkQuery(state);
  if (link) return { kind: "link", ...link };
  const slash = slashQuery(state);
  return slash ? { kind: "slash", ...slash } : null;
}

/** The lines of a menu, best first. A page chosen from `[[` goes in as a link in place of what was typed; a name no
 * page has goes in as a link to a page not made yet (dashed; clicking it makes the page). */
export function menuItems(at: MenuAt, context: SlashContext): MenuItem[] {
  if (at.kind === "slash") {
    // The whole list is in its two groups, each named; what was typed for is one list, best first.
    return slashItems(at.query, context).map((item, i, all) => ({
      id: item.id, mark: item.icon ? <Icon name={item.icon} /> : item.mark, label: t(item.label),
      ...(!at.query && item.group !== all[i - 1]?.group ? { head: t(`notes.slash.${item.group}`) } : {}),
      choose: (view) => runSlash(view, at, item, context),
    }));
  }
  const { pages, here } = context.links();
  const found = linkChoices(at.query, pages, here);
  const put = (view: EditorView, target: string, alias: string | null) => {
    view.dispatch(view.state.tr.replaceWith(at.from, at.to, schema.nodes.wiki.create({ target, alias, raw: "" })).scrollIntoView());
    view.focus();
  };
  const above = (page: LinkPage) => (page.zirma ? t("notes.zirma") : page.id.includes("/") ? page.id.slice(0, page.id.lastIndexOf("/")) : undefined);
  return [
    ...found.pages.map((page) => ({
      id: `page:${page.id}`, mark: <PageGlyph name={page.icon} size={14} />, label: page.title, note: above(page),
      choose: (view: EditorView) => { const link = linkTarget(page, pages); put(view, link.target, link.alias); },
    })),
    ...(found.fresh ? [{ id: "fresh", mark: "+", label: t("notes.link.fresh", { title: found.fresh }), choose: (view: EditorView) => put(view, found.fresh!, null) }] : []),
  ];
}

/** A line of the list chosen, wherever the list was opened (typed `/`, the + of an empty line, the bar over a
 * phone's keyboard): done at the cursor. Asking, and writing an address, take the cursor to a field of their own;
 * everything else leaves it in the words. */
export function runListItem(view: EditorView, item: SlashItem, context: SlashContext) {
  if (item.id !== "ask" && item.id !== "link" && item.id !== "video") view.focus();
  item.run(view, context);
}

/** The chosen item of a typed `/`: the `/words` go, then the item is done. */
export function runSlash(view: EditorView, at: { from: number; to: number }, item: SlashItem, context: SlashContext) {
  view.dispatch(view.state.tr.delete(at.from, at.to));
  runListItem(view, item, context);
}

/* ── What floats over the editor ── */

interface Place { left: number; top: number }

/** The `/` menu, the bar over selected words, the table's bar and the block handle, drawn over the editor where they
 * belong. `tick` changes with every change to the editor, so positions are worked out again. */
/** The height the row of colours needs above the bar: its own and the gap. */
const PALETTE_ROOM = 44;

/** The line under the colour button's A while the words have no colour of their own: in one colour it read as
 * underline. */
const LINE_COLORS: readonly TextColor[] = ["red", "orange", "green", "blue"];

export function Overlays({ view, host, tick, slash, context, address }: {
  view: EditorView | null; host: HTMLElement | null; tick: number;
  slash: { at: MenuAt; index: number; setIndex(n: number): void; close(): void } | null;
  context: SlashContext;
  /** A web address is being asked for, to put where the cursor is (the list's Link and Video). */
  address: { kind: AddressAsk; close(): void } | null;
}) {
  const [link, setLink] = useState<string | null>(null);
  const [handle, setHandle] = useState<{ pos: number; top: number } | null>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  /** The words a link is being written for (the editor may lose its selection while the field has the keys). */
  const linkRange = useRef<{ from: number; to: number } | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  /** The words the colours were opened for: they show while those words stay selected. */
  const [palette, setPalette] = useState<{ from: number; to: number } | null>(null);
  const slashMenu = useRef<HTMLDivElement>(null);
  const slashPos = slash?.at.from;
  const slashIndex = slash?.index;

  useLayoutEffect(() => {
    const menu = slashMenu.current;
    const scroll = host?.closest(".nt-scroll");
    if (!menu || !view || !host || !scroll || slashPos === undefined) return;
    const place = () => {
      const caret = view.coordsAtPos(slashPos);
      const bounds = scroll.getBoundingClientRect();
      const below = Math.max(0, bounds.bottom - caret.bottom - 12);
      const above = Math.max(0, caret.top - bounds.top - 12);
      const up = below < Math.min(menu.scrollHeight, 300) && above > below;
      menu.style.top = `${(up ? caret.top - 6 : caret.bottom + 6) - host.getBoundingClientRect().top}px`;
      menu.style.maxHeight = `${Math.min(300, up ? above : below)}px`;
      menu.toggleAttribute("data-above", up);
      const option = slashIndex === undefined ? null : menu.querySelectorAll("[role=option]")[slashIndex];
      if (option) {
        const item = option.getBoundingClientRect(), list = menu.getBoundingClientRect();
        if (item.bottom > list.bottom) menu.scrollTop += item.bottom - list.bottom;
        else if (item.top < list.top) menu.scrollTop += item.top - list.top;
      }
    };
    let frame = 0;
    const update = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
    place();
    scroll.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    return () => {
      cancelAnimationFrame(frame);
      scroll.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
    };
  }, [host, view, slashPos, slashIndex, tick]);

  // The handle follows the pointer from block to block (not on a phone: there, / and the selection bar are enough).
  useEffect(() => {
    if (!view || !host || !view.editable) return;
    const move = (event: MouseEvent) => {
      const box = view.dom.getBoundingClientRect();
      if (event.clientY < box.top || event.clientY > box.bottom) { setHandle(null); return; }
      const found = view.posAtCoords({ left: box.left + 8, top: event.clientY });
      if (!found) return;
      const $pos = view.state.doc.resolve(Math.min(found.inside >= 0 ? found.inside : found.pos, view.state.doc.content.size));
      if ($pos.depth < 1 && found.inside < 0) return;
      const pos = $pos.depth >= 1 ? $pos.before(1) : found.inside;
      const dom = view.nodeDOM(pos) as HTMLElement | null;
      if (!dom || !dom.getBoundingClientRect) return;
      setHandle({ pos, top: dom.getBoundingClientRect().top - host.getBoundingClientRect().top });
    };
    const leave = (event: MouseEvent) => { if (!host.contains(event.relatedTarget as Node)) setHandle(null); };
    host.addEventListener("mousemove", move);
    host.addEventListener("mouseleave", leave);
    return () => { host.removeEventListener("mousemove", move); host.removeEventListener("mouseleave", leave); };
  }, [view, host]);

  // Like every menu (style.md §8): Escape or a press outside the bar shuts it; the words stay selected.
  usePressAway(palette !== null, bar, () => setPalette(null));

  if (!view || !host) return null;
  const origin = host.getBoundingClientRect();
  const place = (pos: number, below = true): Place => {
    const at = view.coordsAtPos(Math.min(pos, view.state.doc.content.size));
    return { left: at.left - origin.left, top: (below ? at.bottom : at.top) - origin.top };
  };
  const { state } = view;
  const sel = state.selection;
  const words = link !== null || !sel.empty && sel instanceof TextSelection && sel.$from.parent.inlineContent && sel.$from.parent.type !== schema.nodes.code_block && sel.$from.parent.type !== schema.nodes.raw && view.editable;
  const inTable = cellAt(state);
  const items = slash ? menuItems(slash.at, context) : [];
  /** The cursor is in an empty line of the page's own (not in a list, a table, a callout): the + is offered there. */
  const emptyLine = view.editable && view.hasFocus() && sel.empty && sel.$from.depth === 1 && sel.$from.parent.type === schema.nodes.paragraph && !sel.$from.parent.content.size ? sel.$from.before(1) : null;
  /** Opens the list on an empty line: a `/` typed there for you. */
  const openList = (pos: number) => {
    const tr = view.state.tr.insertText("/", pos + 1);
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 2)));
    view.focus();
  };
  /** Opens the list for a new line under the block at `pos`. */
  const openListUnder = (pos: number) => {
    const node = view.state.doc.nodeAt(pos);
    if (!node) return;
    const after = pos + node.nodeSize;
    const tr = view.state.tr.insert(after, schema.nodes.paragraph.create(null, schema.text("/")));
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 2)).scrollIntoView());
    view.focus();
  };
  void tick;

  const mark = (name: "strong" | "em" | "strike" | "code" | "highlight") => { toggleMark(schema.marks[name])(view.state, view.dispatch); view.focus(); };
  /** The selected words' one colour; none when they have none or several. */
  const colors = new Set<TextColor | null>();
  state.doc.nodesBetween(sel.from, sel.to, (node) => { if (node.isText) colors.add((schema.marks.color.isInSet(node.marks)?.attrs.color as TextColor | undefined) ?? null); });
  const color = colors.size === 1 ? [...colors][0] : null;
  const paletteOpen = !!palette && palette.from === sel.from && palette.to === sel.to;
  /** Colours the selected words; their own colour again takes it off (notes-links-chats.md §3). */
  const paint = (next: TextColor | null) => {
    const { from, to } = view.state.selection;
    let tr = view.state.tr.removeMark(from, to, schema.marks.color);
    if (next && next !== color) tr = tr.addMark(from, to, schema.marks.color.create({ color: next }));
    view.dispatch(tr);
    setPalette(null);
    view.focus();
  };
  const active = (name: string) => { const type = schema.marks[name]; let on = false; state.doc.nodesBetween(sel.from, sel.to, (node) => { if (type.isInSet(node.marks)) on = true; }); return on; };
  const applyLink = (href: string) => {
    const { from, to } = linkRange.current ?? view.state.selection;
    linkRange.current = null;
    let tr = view.state.tr.removeMark(from, to, schema.marks.link);
    if (/^(https?:\/\/|mailto:)/i.test(href.trim())) tr = tr.addMark(from, to, schema.marks.link.create({ href: href.trim() }));
    view.dispatch(tr);
    setLink(null);
    view.focus();
  };

  return (
    <>
      {slash && items.length > 0 && (() => {
        const at = place(slash.at.from);
        return (
          <div ref={slashMenu} className="nt-slash" data-kind={slash.at.kind} role="listbox" aria-label={t(slash.at.kind === "link" ? "notes.link.title" : "notes.slash.title")}
            style={{ left: `clamp(0px, ${at.left - 8}px, 100% - min(var(--menu-w), 100%))`, top: at.top + 6 }}>
            {items.map((item, i) => (
              <Fragment key={item.id}>
                {item.head && <div className="nt-slash-head" role="presentation">{item.head}</div>}
                <button type="button" role="option" aria-selected={i === slash.index} onMouseEnter={() => slash.setIndex(i)}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => { item.choose(view); slash.close(); }}>
                  <span className="nt-slash-mark" aria-hidden="true">{item.mark}</span>
                  <span className="nt-slash-words"><span>{item.label}</span>{item.note && <small>{item.note}</small>}</span>
                </button>
              </Fragment>
            ))}
          </div>
        );
      })()}
      {words && (() => {
        const range = linkRange.current ?? sel;
        const start = place(range.from, false), end = place(range.to, false);
        // Kept inside the page's column: it is wider than the words it is over when they sit near the right edge.
        const left = Math.max(0, Math.min(start.left, end.left, origin.width - (bar.current?.offsetWidth ?? 0)));
        const top = Math.min(start.top, end.top) - 42;
        // The colours open above the bar; near the top of the column, where the bar has no room above it, under the
        // selected words instead, so the top bar does not cover them.
        const visibleTop = host.closest(".nt-scroll")?.getBoundingClientRect().top ?? 0;
        const below = origin.top + top - PALETTE_ROOM < visibleTop;
        const under = Math.max(place(range.from).top, place(range.to).top) - top + 6;
        return (
          <div ref={bar} className="nt-bar" role="toolbar" aria-label={t("notes.bar.title")} style={{ left, top }} onMouseDown={(event) => { if ((event.target as HTMLElement).tagName !== "INPUT") event.preventDefault(); }}>
            {link === null ? (
              <>
                {paletteOpen && (
                  <div className="nt-palette" role="group" aria-label={t("notes.bar.color")} data-below={below || undefined} style={below ? { top: under } : undefined}>
                    <button type="button" data-color="" aria-pressed={!color} onClick={() => paint(null)} title={t("notes.color.default")} aria-label={t("notes.color.default")} />
                    {TEXT_COLORS.map((one) => (
                      <button key={one} type="button" data-color={one} data-k={COLOR_HUE[one]} aria-pressed={color === one} onClick={() => paint(one)} title={t(`notes.color.${one}`)} aria-label={t(`notes.color.${one}`)} />
                    ))}
                    <span className="nt-bar-sep" aria-hidden="true" />
                    <button type="button" className="nt-palette-hl" aria-pressed={active("highlight")} onClick={() => { mark("highlight"); setPalette(null); }} title={`${t("notes.bar.highlight")} (${MOD}⇧H)`}><mark>{t("notes.bar.highlight")}</mark></button>
                  </div>
                )}
                <button type="button" className="nt-bar-color" aria-expanded={paletteOpen} aria-haspopup="true" onClick={() => setPalette(paletteOpen ? null : { from: sel.from, to: sel.to })} title={t("notes.bar.color")} aria-label={t("notes.bar.color")}>
                  <span className="nt-aa" data-color={color ?? undefined} data-k={color ? COLOR_HUE[color] : undefined}>
                    A<span className="nt-aa-line" aria-hidden="true">{(color ? [color] : LINE_COLORS).map((one) => <i key={one} data-k={COLOR_HUE[one]} />)}</span>
                  </span>
                  <span className="nt-bar-word">{t("notes.bar.color")}</span>
                </button>
                <button type="button" aria-pressed={active("strong")} onClick={() => mark("strong")} title={t("notes.help.bold")}><b>B</b></button>
                <button type="button" aria-pressed={active("em")} onClick={() => mark("em")} title={t("notes.help.italic")}><i>I</i></button>
                <button type="button" aria-pressed={active("strike")} onClick={() => mark("strike")} title={t("notes.help.strike")}><s>S</s></button>
                <button type="button" aria-pressed={active("code")} onClick={() => mark("code")} title={t("notes.help.inlineCode")}><code>{"</>"}</code></button>
                <button type="button" className="nt-bar-link" aria-pressed={active("link")} onClick={() => { linkRange.current = { from: sel.from, to: sel.to }; setLink(""); }} title={t("notes.bar.link")} aria-label={t("notes.bar.link")}><Icon name="link" /><span>{t("notes.bar.link")}</span></button>
                <span className="nt-bar-sep" aria-hidden="true" />
                <button type="button" className="nt-bar-z" data-ask="explain" onClick={() => context.ask("explain")} title={t("notes.bar.explain")} aria-label={t("notes.bar.explain")}><Icon name="explain" /><span>{t("notes.bar.explain")}</span></button>
                <button type="button" className="nt-bar-z" data-ask="translate" onClick={() => context.ask("translate")} title={t("notes.bar.translate")} aria-label={t("notes.bar.translate")}><Icon name="translate" /><span>{t("notes.bar.translate")}</span></button>
                <button type="button" className="nt-bar-z nt-bar-ask" data-ask="ask" onClick={() => context.ask("ask")} title={`${t("notes.bar.ask")} (${MOD}J)`} aria-label={t("notes.bar.ask")}><Icon name="chat" /><span>{t("notes.bar.askShort")}</span></button>
              </>
            ) : (
              <form onSubmit={(event) => { event.preventDefault(); applyLink(link); }}>
                <input ref={linkInput} autoFocus value={link} placeholder="https://" aria-label={t("notes.bar.link")} onChange={(event) => setLink(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Escape") { setLink(null); view.focus(); } }} />
              </form>
            )}
          </div>
        );
      })()}
      {inTable && view.editable && (() => {
        const dom = view.nodeDOM(inTable.table) as HTMLElement | null;
        if (!dom) return null;
        const box = dom.getBoundingClientRect();
        const run = (command: Command) => () => { command(view.state, view.dispatch); view.focus(); };
        return (
          <div className="nt-table-bar" role="toolbar" aria-label={t("notes.slash.table")} style={{ left: box.left - origin.left, top: box.top - origin.top - 6 }} onMouseDown={(event) => event.preventDefault()}>
            <button type="button" onClick={run(tableCommands.addRow)}>{t("notes.table.addRow")}</button>
            <button type="button" onClick={run(tableCommands.addColumn)}>{t("notes.table.addColumn")}</button>
            <button type="button" onClick={run(tableCommands.deleteRow)}>{t("notes.table.deleteRow")}</button>
            <button type="button" onClick={run(tableCommands.deleteColumn)}>{t("notes.table.deleteColumn")}</button>
          </div>
        );
      })()}
      {address && <AddressField key={address.kind} kind={address.kind} at={place(sel.from)} onClose={() => { address.close(); view.focus(); }} onPut={(url) => {
        // A video's address goes in as its player; any other, as it is: a card when it has its line to itself.
        const raw = address.kind === "video" && videoOf(url) ? addressAs(url, "embed") : url;
        view.dispatch(view.state.tr.replaceSelectionWith(schema.nodes.atom.create({ raw }), false).scrollIntoView());
        address.close();
        view.focus();
      }} />}
      {emptyLine !== null && !slash && !address && handle?.pos !== emptyLine && (() => {
        const dom = view.nodeDOM(emptyLine) as HTMLElement | null;
        if (!dom?.getBoundingClientRect) return null;
        return (
          <div className="nt-handle nt-handle-line" style={{ top: dom.getBoundingClientRect().top - origin.top }}>
            <button type="button" aria-label={t("notes.line.add")} title={t("notes.line.add")} onMouseDown={(event) => { event.preventDefault(); openList(emptyLine); }}>+</button>
          </div>
        );
      })()}
      {handle && view.editable && (
        <div className="nt-handle" style={{ top: handle.top }}>
          <button type="button" aria-label={t("notes.handle.add")} title={t("notes.handle.add")} onMouseDown={(event) => {
            event.preventDefault();
            const node = view.state.doc.nodeAt(handle.pos);
            if (!node) return;
            // An empty line is where the new thing goes; under anything else, a new line for it.
            if (node.type === schema.nodes.paragraph && !node.content.size) openList(handle.pos);
            else openListUnder(handle.pos);
          }}>+</button>
          <span className="nt-grip" draggable aria-label={t("notes.handle.drag")} title={t("notes.handle.drag")}
            onDragStart={(event) => {
              const node = view.state.doc.nodeAt(handle.pos);
              if (!node) return;
              const selection = NodeSelection.create(view.state.doc, handle.pos);
              view.dispatch(view.state.tr.setSelection(selection));
              event.dataTransfer.setData("text/plain", node.textContent);
              event.dataTransfer.effectAllowed = "move";
              const dom = view.nodeDOM(handle.pos) as HTMLElement | null;
              if (dom) event.dataTransfer.setDragImage(dom, 0, 0);
              // ProseMirror moves what it is dragging when it is dropped in the editor.
              (view as unknown as { dragging: { slice: unknown; move: boolean } | null }).dragging = { slice: selection.content(), move: true };
            }}><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="7.5" cy="5" r="1.2" /><circle cx="12.5" cy="5" r="1.2" /><circle cx="7.5" cy="10" r="1.2" /><circle cx="12.5" cy="10" r="1.2" /><circle cx="7.5" cy="15" r="1.2" /><circle cx="12.5" cy="15" r="1.2" /></svg></span>
        </div>
      )}
    </>
  );
}

/** A small field at the cursor that takes a web address (the list's Link and Video): paste and Enter puts it in the
 * page, Escape or leaving the field lets go. `example.com/page` is taken as https. */
function AddressField({ kind, at, onPut, onClose }: { kind: AddressAsk; at: Place; onPut(url: string): void; onClose(): void }) {
  const [value, setValue] = useState("");
  const [wrong, setWrong] = useState(false);
  const put = () => {
    const said = value.trim();
    const url = /^https?:\/\//i.test(said) ? said : /^[^\s/.]+(\.[^\s/.]+)+(\/\S*)?$/.test(said) ? `https://${said}` : "";
    if (!/^https?:\/\/[^\s<>]+\.[^\s<>]+$/i.test(url) && !/^https?:\/\/localhost\b/i.test(url)) { setWrong(true); return; }
    onPut(url);
  };
  return (
    <form className="nt-address-ask" style={{ left: `clamp(0px, ${at.left - 8}px, 100% - min(320px, 100%))`, top: at.top + 6 }} onSubmit={(event) => { event.preventDefault(); put(); }}>
      <Icon name={kind === "video" ? "video" : "link"} />
      <input autoFocus value={value} placeholder={t(`notes.address.${kind}`)} aria-label={t(`notes.address.${kind}`)} aria-invalid={wrong || undefined} inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false}
        onChange={(event) => { setValue(event.target.value); setWrong(false); }}
        onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }}
        onBlur={() => { if (!value.trim()) onClose(); }} />
      {wrong && <small role="alert">{t("notes.address.not")}</small>}
    </form>
  );
}
