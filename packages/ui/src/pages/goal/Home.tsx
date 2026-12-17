/** A long-term thing's Home (docs/design/desk.md v0.7 §3): what opening its folder shows first, a plain page of the
 * app with no picture and no colour of its own (§3.5), and three blocks in the same order:
 *
 * - 「笔记」: the folder's pages, the files put in it among them (a PDF, a picture, any file: a page that holds it, drawn
 *   with the file's icon); 新建 makes a page, 放入文件 or files dropped on the Home put them in;
 * - 「链接」: the thing's web pages, as tiles, known by their icon;
 * - 「对话」: the conversations the Desk has had, then those about the thing as a whole, newest first; not drawn until
 *   there is one (the bar under the page is where one starts).
 *
 * A note or a link can be pinned (「固定」 on its row or tile): the pinned stand first, in the order they are dragged
 * to, a hairline under them, the rest newest first (§3.1). The way back to the Desk is the side's 「桌面」 row, which
 * names what is out there (§3.2), not a block here.
 *
 * The blocks are named as the app's own places are, so nothing needs learning. Where there is room they stand in two
 * columns, the notes in the wide one, the links and the talks in the narrow one beside it; elsewhere one under another,
 * in that order. Each shows its pinned and its newest few with its count by its name; 「全部」 opens the rest where they
 * are and 「收起」 folds them back. A + by a block's name adds there; an empty block says so and offers that one way to
 * fill it (§3.3). A page pressed opens on the Desk in place of the one in use; its 「放在旁边」 puts it beside that one
 * instead, which stays.
 *
 * Nothing here is asked of a model: the notes, the cover's links and pins and the conversations already hold it all. */
import { useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import type { IconName } from "../../shell/icons.tsx";
import { linkFile } from "./BenchLinks.tsx";
import type { GoalSummary } from "@zirma/module-goals/types";
import type { NotePage } from "@zirma/module-notes/types";
import { t, type Key } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { dayOf } from "../note/notesModel.ts";
import { PageGlyph } from "../note/pageIcons.tsx";
import type { OnDesk } from "./onDesk.ts";
import "./home.css";

/** How many of each block show before 「全部」. */
const SHOWN = { notes: 9, links: 9, talks: 4 } as const;
type Block = keyof typeof SHOWN;

/** One of the thing's web pages: where it leads, and what it is called. */
export interface HomeLink { url: string; name: string; /** The site's own icon, as Links keeps it. */ icon?: string; /** Pinned on the Home. */ pin?: boolean }
/** One of its conversations: its id, its name, and when it last spoke (ms; 0 when not known). */
export interface HomeTalk { id: string; title: string; at: number }

/** The two blocks whose things can be pinned. */
export type PinBlock = "notes" | "links";

export function Home({ thing, line, problem, desk, status, lead, notes, links, talks, pinned, onPin, onPinOrder, onPage, onBeside, onLink, onTalk, onNewPage, onFiles, onAddLink, onNewTalk }: {
  thing: GoalSummary;
  /** What the thing is for: the user's sentence; empty while they have not written one. */
  line: string;
  /** Under the name: that the thing itself could not be read, with the way to try again; null while it could. */
  problem: ReactNode;
  /** What is out on the Desk, as this device keeps it. */
  desk: OnDesk;
  /** What a talk about several pages is doing (the side's `status`), said over the page. */
  status: ReactNode;
  /** Before the name: the folder's, the way to the side, while the side is folded away. */
  lead: ReactNode;
  /** The folder's pages: the pinned first, in their order, then the rest newest first. */
  notes: readonly NotePage[];
  /** The thing's web pages: the pinned first, in their order. */
  links: readonly HomeLink[];
  /** Which pages (by id) and web pages (by address) are pinned. */
  pinned: { notes: ReadonlySet<string>; links: ReadonlySet<string> };
  onPin(block: PinBlock, one: string, pin: boolean): void;
  /** The pinned of a block dragged into a new order. */
  onPinOrder(block: PinBlock, ones: readonly string[]): void;
  /** The conversations the Desk has had, then those about the thing as a whole. */
  talks: readonly HomeTalk[];
  onPage(page: string): void;
  /** Puts a page beside the one in use on the Desk, which stays; absent while nothing is in use there. */
  onBeside?: (page: string) => void;
  onLink(url: string): void;
  onTalk(id: string): void;
  onNewPage(): void;
  /** Files put in the folder. */
  onFiles(files: readonly File[]): void;
  /** An address said for the thing's links: written into them (and saved in Links). Answers false when it is not an
   * address. */
  onAddLink(said: string): Promise<boolean>;
  /** Puts the cursor in the bar under the page: the next question starts a conversation. */
  onNewTalk(): void;
}) {
  const [all, setAll] = useState<Partial<Record<Block, boolean>>>({});
  const flip = (block: Block) => setAll((was) => ({ ...was, [block]: !was[block] }));
  const [adding, setAdding] = useState(false);
  const shown = <T,>(block: Block, list: readonly T[]) => (all[block] ? list : list.slice(0, SHOWN[block]));
  const addLink = () => setAdding(true);
  const pick = useRef<HTMLInputElement>(null);
  const putFiles = () => pick.current?.click();
  // Files dragged over the Home go into the notes, wherever they are let go.
  const [over, setOver] = useState(false);
  const carries = (event: DragEvent) => event.dataTransfer.types.includes("Files");
  // The pinned first, in the order last dragged to while the cover is being written.
  const noteDrag = usePinDrag("notes", notes.filter((one) => pinned.notes.has(one.id)).map((one) => one.id), onPinOrder, "y");
  const linkDrag = usePinDrag("links", links.filter((one) => pinned.links.has(one.url)).map((one) => one.url), onPinOrder, "x");
  const noteList = noteDrag.sorted(notes, (one) => one.id);
  const linkList = linkDrag.sorted(links, (one) => one.url);
  const pinnedNotes = noteDrag.order.length, pinnedLinks = linkDrag.order.length;
  // The pinned always show; 「全部」 opens the rest.
  const shownNotes = all.notes ? noteList : noteList.slice(0, Math.max(SHOWN.notes, pinnedNotes));
  const shownLinks = all.links ? linkList : linkList.slice(0, Math.max(SHOWN.links, pinnedLinks));
  return (
    <div className="hm" data-k={thing.hue} data-drop={over || undefined}
      onDragOver={(event) => { if (!carries(event)) return; event.preventDefault(); setOver(true); }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(event) => { if (!carries(event)) return; event.preventDefault(); setOver(false); if (event.dataTransfer.files.length) onFiles([...event.dataTransfer.files]); }}>
      <input ref={pick} type="file" multiple hidden onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) onFiles(files); }} />
      {/* The folder's name while the side is folded away, where it stands on the Desk, over the page, taking no room. */}
      {lead && <div className="hm-strip">{lead}</div>}
      {status}
      <div className="hm-scroll">
        <div className="hm-in">
          <header className="hm-head">
            <h1>{thing.name}</h1>
            {line && <p>{line}</p>}
          </header>
          {problem}
          <div className="hm-cols">
          <div className="hm-col">
          <Section block="notes" name="desk.notes" count={notes.length} all={!!all.notes} onAll={() => flip("notes")} onAdd={onNewPage} add="home.add.page"
            more={<button type="button" className="hm-add" onClick={putFiles} aria-label={t("home.add.file")} title={t("home.add.file")}><Icon name="clip" /></button>}>
            {notes.length
              ? <ul className="hm-rows">{shownNotes.map((one, at) => {
                const pin = at < pinnedNotes;
                return (
                  <li key={one.id} className="hm-item" data-pin={pin || undefined} data-cut={pin && at === pinnedNotes - 1 && noteList.length > pinnedNotes || undefined} {...(pin ? noteDrag.handlers(one.id) : {})}>
                    <button type="button" className="hm-row" onClick={() => onPage(one.id)}>
                      {fileIcon(one) ? <span className="hm-ic"><Icon name={fileIcon(one)!} /></span> : <span className="hm-ic" data-own=""><PageGlyph name={one.icon} size={16} /></span>}
                      <span className="hm-text"><span className="hm-name">{one.title}</span>{subOf(one) && <span className="hm-sub">{subOf(one)}</span>}</span>
                      {pin ? <span className="hm-pinned" role="img" aria-label={t("home.pinned")}><Icon name="pin" /></span> : <When at={one.mtime} />}
                    </button>
                    <span className="hm-acts">
                      <PinButton pin={pin} onPin={() => onPin("notes", one.id, !pin)} />
                      {onBeside && !onDesk(desk, one.id) && <button type="button" className="hm-beside" onClick={() => onBeside(one.id)} aria-label={t("desk.beside")} title={t("desk.beside")}><Icon name="panel" /></button>}
                    </span>
                  </li>
                );
              })}</ul>
              : <Empty none="home.none.notes" verb="home.new" onAdd={onNewPage} more={<button type="button" onClick={putFiles}><Icon name="clip" />{t("home.putFile")}</button>} />}
          </Section>
          </div>

          <div className="hm-col">
          <Section block="links" name="desk.links" count={links.length} all={!!all.links} onAll={() => flip("links")} onAdd={addLink} add="home.add.link">
            {adding && <AddLink onAdd={async (said) => { const ok = await onAddLink(said); if (ok) setAdding(false); return ok; }} onCancel={() => setAdding(false)} />}
            {links.length
              ? <ul className="hm-tiles">{shownLinks.map((one, at) => {
                const pin = at < pinnedLinks;
                return (
                  <li key={one.url} className="hm-item" data-pin={pin || undefined} data-cut={pin && at === pinnedLinks - 1 && linkList.length > pinnedLinks || undefined} {...(pin ? linkDrag.handlers(one.url) : {})}>
                    <button type="button" className="hm-tile" title={one.url} onClick={() => onLink(one.url)}>
                      <span className="hm-sq"><SiteIcon icon={one.icon} />{pin && <span className="hm-pinned" role="img" aria-label={t("home.pinned")}><Icon name="pin" /></span>}</span><span className="hm-tile-name">{one.name}</span>
                    </button>
                    <span className="hm-acts"><PinButton pin={pin} onPin={() => onPin("links", one.url, !pin)} /></span>
                  </li>
                );
              })}</ul>
              : !adding && <Empty none="home.none.links" verb="home.addLink" onAdd={addLink} />}
          </Section>

          {/* Not drawn before the first conversation: the bar under the page is where one starts (desk.md v0.7 §3.1). */}
          {talks.length > 0 && (
            <Section block="talks" name="desk.talks" count={talks.length} all={!!all.talks} onAll={() => flip("talks")} onAdd={onNewTalk} add="home.add.talk">
              <ul className="hm-rows">{shown("talks", talks).map((one) => (
                <li key={one.id}><button type="button" className="hm-row" onClick={() => onTalk(one.id)}>
                  <span className="hm-ic"><Icon name="chat" /></span><span className="hm-text"><span className="hm-name">{one.title}</span></span><When at={one.at} />
                </button></li>
              ))}</ul>
            </Section>
          )}
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The page is out on the Desk already. */
const onDesk = (desk: OnDesk, page: string) => desk.main?.page === page || desk.beside?.page === page;

/** A block: its name, a + by it (and what else adds there: `more`), its count, 「全部」 while there are more than show, then what
 * it holds. */
function Section({ block, name, count, all, onAll, onAdd, add, more, children }: {
  block: Block; name: Key; count: number; all: boolean; onAll(): void; onAdd: (() => void) | undefined; add: Key; more?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="hm-block" data-block={block} aria-label={t(name)}>
      <div className="hm-block-h">
        <h2>{t(name)}</h2>{count > 0 && <span className="hm-n">{count}</span>}
        <span className="hm-gap" />
        {onAdd && count > 0 && <button type="button" className="hm-add" onClick={onAdd} aria-label={t(add)} title={t(add)}><Icon name="plus" /></button>}
        {count > 0 && more}
        {count > SHOWN[block] && <button type="button" className="hm-all" onClick={onAll} aria-expanded={all}>{all ? t("home.fewer") : <>{t("home.all")}<Icon name="forward" /></>}</button>}
      </div>
      {children}
    </section>
  );
}

/** An empty block: that there is nothing yet, and the ways to put something in. */
function Empty({ none, verb, onAdd, more }: { none: Key; verb: Key; onAdd: (() => void) | undefined; more?: ReactNode }) {
  return <p className="hm-empty">{t(none)}{onAdd && <button type="button" onClick={onAdd}><Icon name="plus" />{t(verb)}</button>}{more}</p>;
}

/** A link's site, by the icon Links keeps for it; a globe until it has drawn, and for good when there is none or it will
 * not draw. */
export function SiteIcon({ icon }: { icon: string | undefined }) {
  const [drawn, setDrawn] = useState(false);
  return (
    <>
      {!drawn && <Icon name="globe" />}
      {icon && <img className="hm-fav" src={linkFile(icon)} alt="" draggable={false} hidden={!drawn} onLoad={() => setDrawn(true)} />}
    </>
  );
}

/** A page that is a file put in (its words are only the file's name, as a dropped file's page is), by the file's
 * icon; null for a page of words. */
const MATERIAL: Record<string, IconName> = { pdf: "page", image: "image", video: "video", audio: "mic" };
/** What a row says under a page's title: a file's kind (PDF, PNG, …), or a page's first words when they are not its
 * title over again. */
function subOf(page: NotePage): string {
  const first = page.first.trim();
  if (fileIcon(page)) return first.slice(first.lastIndexOf(".") + 1).toUpperCase();
  return first === page.title.trim() ? "" : first;
}
export function fileIcon(page: NotePage): IconName | null {
  if (!/^[^\n/\\]{1,200}\.(?!md$|markdown$)[a-z0-9]{1,8}$/i.test(page.first.trim())) return null;
  return MATERIAL[page.materials?.[0] ?? ""] ?? "clip";
}

function When({ at }: { at: number }) {
  if (!Number.isFinite(at) || at <= 0) return null;
  const when = dayOf(at);
  return <small className="hm-when">{when.day === "today" ? t("home.today", { at: when.at }) : when.at}</small>;
}

/** An address typed or pasted for the links: Enter writes it into them; Escape, or leaving it empty, puts the field
 * away. Words that are no address say so under it, and the field stays. */
function AddLink({ onAdd, onCancel }: { onAdd(said: string): Promise<boolean>; onCancel(): void }) {
  const [said, setSaid] = useState("");
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!said.trim()) { onCancel(); return; }
    setBusy(true);
    try { setWrong(!(await onAdd(said.trim()))); } finally { setBusy(false); }
  };
  return (
    <>
      <form className="hm-addlink" onSubmit={(event) => void submit(event)} aria-busy={busy || undefined}>
        <Icon name="globe" />
        <input autoFocus value={said} onChange={(event) => { setSaid(event.target.value); setWrong(false); }} placeholder={t("home.addLink.hint")} aria-label={t("home.add.link")}
          aria-invalid={wrong || undefined} onKeyDown={(event) => { if (event.key === "Escape") onCancel(); }} onBlur={() => { if (!said.trim()) onCancel(); }} />
      </form>
      {wrong && <p className="problem hm-wrong" role="alert">{t("bench.links.notAddress")}</p>}
    </>
  );
}

/** 「固定」 on a row or a tile, 「取消固定」 on a pinned one: shown while the pointer is over it. */
function PinButton({ pin, onPin }: { pin: boolean; onPin(): void }) {
  const say = t(pin ? "home.unpin" : "home.pin");
  return <button type="button" className="hm-pin" aria-pressed={pin} onClick={onPin} aria-label={say} title={say}><Icon name="pin" /></button>;
}

/** What a pinned one carries while it is dragged into a new place among the pinned. */
const PIN_DRAG = "application/x-zirma-pin";
/** How long an order dragged to stands before the cover is read again with it (a write that failed gives it back). */
const HELD_MS = 4000;

/** Dragging the pinned of a block into a new order (desk.md v0.7 §3.1): each pinned one is dragged before or after
 * another (`axis`: rows go down, tiles across); let go, the new order is drawn at once and handed on, and stands until
 * the pinned come back in it. */
function usePinDrag(block: PinBlock, pinned: readonly string[], onOrder: (block: PinBlock, ones: readonly string[]) => void, axis: "x" | "y") {
  const [mine, setMine] = useState<readonly string[] | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null);
  const said = pinned.join("\n");
  // Back in the order dragged to, or anything else changed: the pinned as they come.
  useEffect(() => { setMine(null); }, [said]);
  useEffect(() => { if (!mine) return; const timer = setTimeout(() => setMine(null), HELD_MS); return () => clearTimeout(timer); }, [mine]);
  const order = mine && mine.length === pinned.length && mine.every((one) => pinned.includes(one)) ? mine : pinned;
  const end = () => { setHeld(null); setOver(null); };
  return {
    order,
    /** The list with its pinned in this order, the rest after as they came. */
    sorted<T>(list: readonly T[], key: (one: T) => string): T[] {
      const byKey = new Map(list.map((one) => [key(one), one] as const));
      const first = order.flatMap((one) => byKey.get(one) ?? []);
      const pin = new Set(order);
      return [...first, ...list.filter((one) => !pin.has(key(one)))];
    },
    handlers: (id: string) => ({
      draggable: true,
      "data-held": held === id || undefined,
      "data-drop": over?.id === id && held !== id ? (over.after ? "after" : "before") : undefined,
      onDragStart: (event: DragEvent) => { event.dataTransfer.setData(PIN_DRAG, id); event.dataTransfer.effectAllowed = "move"; setHeld(id); },
      onDragOver: (event: DragEvent) => {
        if (!held || !event.dataTransfer.types.includes(PIN_DRAG)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        const box = event.currentTarget.getBoundingClientRect();
        const after = axis === "x" ? event.clientX > box.left + box.width / 2 : event.clientY > box.top + box.height / 2;
        if (over?.id !== id || over.after !== after) setOver({ id, after });
      },
      onDrop: (event: DragEvent) => {
        if (!held || !event.dataTransfer.types.includes(PIN_DRAG)) return;
        event.preventDefault();
        const at = over;
        end();
        if (!at || at.id === held) return;
        const rest = order.filter((one) => one !== held);
        const place = rest.indexOf(at.id) + (at.after ? 1 : 0);
        const next = [...rest.slice(0, place), held, ...rest.slice(place)];
        if (next.join("\n") === order.join("\n")) return;
        setMine(next);
        onOrder(block, next);
      },
      onDragEnd: end,
    }),
  };
}
