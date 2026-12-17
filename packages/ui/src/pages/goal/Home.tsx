/** A long-term thing's Home (docs/design/desk.md v0.5 §3): what opening its folder shows first, a plain page of the
 * app with no picture and no colour of its own (§3.5), and four blocks that are always there in the same order:
 *
 * - 「上次做到这里」: the one or two things the Desk was left with, side by side as they stood, the whole band one button
 *   back to it with 「接着做」 at its end; only once the Desk has been used (§3.2);
 * - 「笔记」: the folder's pages, newest first, the files put in it among them (a PDF, a picture, any file: a page that
 *   holds it, drawn with the file's icon); 新建 makes a page, 放入文件 or files dropped on the Home put them in;
 * - 「链接」: the thing's web pages, as tiles, known by their icon;
 * - 「对话」: the conversations the Desk has had, then those about the thing as a whole, newest first.
 *
 * The blocks are named as the app's own places are, so nothing needs learning, and the user arranges nothing (§3.1).
 * Where there is room they stand in two columns, the way back and the notes in the wide one, the links and the talks in
 * the narrow one beside it; elsewhere one under another, in that order. Each shows its newest few with its count by
 * its name; 「全部」 opens the rest where they are and 「收起」 folds them back. A + by a block's name
 * adds there; an empty block says so and offers that one way to fill it (§3.3). A page pressed opens on the Desk in
 * place of the one in use; its 「放在旁边」 puts it beside that one instead, which stays.
 *
 * Nothing here is kept or asked of a model: 「上次做到这里」 reads what is out on the Desk as this device keeps it
 * (onDesk.ts), the rest is what the notes, the cover's links and the conversations already hold. */
import { useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import type { IconName } from "../../shell/icons.tsx";
import { linkFile } from "./BenchLinks.tsx";
import type { GoalSummary } from "@zirma/module-goals/types";
import type { NotePage } from "@zirma/module-notes/types";
import { t, type Key } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { dayOf } from "../note/notesModel.ts";
import { PageGlyph } from "../note/pageIcons.tsx";
import { nameOf, ThingGlyph } from "./names.tsx";
import { inUse, isTalk, isWeb, usedAt, type OnDesk } from "./onDesk.ts";
import "./home.css";

/** How many of each block show before 「全部」. */
const SHOWN = { notes: 9, links: 9, talks: 4 } as const;
type Block = keyof typeof SHOWN;

/** One of the thing's web pages: where it leads, and what it is called. */
export interface HomeLink { url: string; name: string; /** The site's own icon, as Links keeps it. */ icon?: string }
/** One of its conversations: its id, its name, and when it last spoke (ms; 0 when not known). */
export interface HomeTalk { id: string; title: string; at: number }

export function Home({ thing, line, problem, desk, titles, talkName, status, lead, onResume, notes, links, talks, onPage, onBeside, onLink, onTalk, onNewPage, onFiles, onAddLink, onNewTalk }: {
  thing: GoalSummary;
  /** What the thing is for: the user's sentence; empty while they have not written one. */
  line: string;
  /** Under the name: that the thing itself could not be read, with the way to try again; null while it could. */
  problem: ReactNode;
  /** What is out on the Desk, as this device keeps it. */
  desk: OnDesk;
  titles: ReadonlyMap<string, NotePage>;
  /** A conversation's name, for one left in use on the Desk. */
  talkName(id: string): string;
  /** What a talk about several pages is doing (the side's `status`), said over the page. */
  status: ReactNode;
  /** Before the name: the folder's, the way to the side, while the side is folded away. */
  lead: ReactNode;
  /** To the Desk, as it was left. */
  onResume(): void;
  /** The folder's pages, newest first. */
  notes: readonly NotePage[];
  /** The thing's web pages. */
  links: readonly HomeLink[];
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
          <Last desk={desk} at={usedAt(thing.id)} titles={titles} talkName={talkName} onResume={onResume} />

          <Section block="notes" name="desk.notes" count={notes.length} all={!!all.notes} onAll={() => flip("notes")} onAdd={onNewPage} add="home.add.page"
            more={<button type="button" className="hm-add" onClick={putFiles} aria-label={t("home.add.file")} title={t("home.add.file")}><Icon name="clip" /></button>}>
            {notes.length
              ? <ul className="hm-rows">{shown("notes", notes).map((one) => (
                <li key={one.id} className="hm-item">
                  <button type="button" className="hm-row" onClick={() => onPage(one.id)}>
                    {fileIcon(one) ? <span className="hm-ic"><Icon name={fileIcon(one)!} /></span> : <span className="hm-ic" data-own=""><PageGlyph name={one.icon} size={16} /></span>}
                    <span className="hm-text"><span className="hm-name">{one.title}</span>{subOf(one) && <span className="hm-sub">{subOf(one)}</span>}</span>
                    <When at={one.mtime} />
                  </button>
                  {onBeside && !onDesk(desk, one.id) && <button type="button" className="hm-beside" onClick={() => onBeside(one.id)} aria-label={t("desk.beside")} title={t("desk.beside")}><Icon name="panel" /></button>}
                </li>
              ))}</ul>
              : <Empty none="home.none.notes" verb="home.new" onAdd={onNewPage} more={<button type="button" onClick={putFiles}><Icon name="clip" />{t("home.putFile")}</button>} />}
          </Section>
          </div>

          <div className="hm-col">
          <Section block="links" name="desk.links" count={links.length} all={!!all.links} onAll={() => flip("links")} onAdd={addLink} add="home.add.link">
            {adding && <AddLink onAdd={async (said) => { const ok = await onAddLink(said); if (ok) setAdding(false); return ok; }} onCancel={() => setAdding(false)} />}
            {links.length
              ? <ul className="hm-tiles">{shown("links", links).map((one) => (
                <li key={one.url}><button type="button" className="hm-tile" title={one.url} onClick={() => onLink(one.url)}>
                  <span className="hm-sq"><SiteIcon icon={one.icon} /></span><span className="hm-tile-name">{one.name}</span>
                </button></li>
              ))}</ul>
              : !adding && <Empty none="home.none.links" verb="home.addLink" onAdd={addLink} />}
          </Section>

          <Section block="talks" name="desk.talks" count={talks.length} all={!!all.talks} onAll={() => flip("talks")} onAdd={onNewTalk} add="home.add.talk">
            {talks.length
              ? <ul className="hm-rows">{shown("talks", talks).map((one) => (
                <li key={one.id}><button type="button" className="hm-row" onClick={() => onTalk(one.id)}>
                  <span className="hm-ic"><Icon name="chat" /></span><span className="hm-text"><span className="hm-name">{one.title}</span></span><When at={one.at} />
                </button></li>
              ))}</ul>
              : <Empty none="home.none.talks" verb="home.start" onAdd={onNewTalk} />}
          </Section>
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

/** 「上次做到这里」: the one or two things out on the Desk when it was left, left one first as they stood, and when;
 * the whole band is the way back. Nothing while the Desk has not been used (§3.2). */
function Last({ desk, at, titles, talkName, onResume }: { desk: OnDesk; at: number | null; titles: ReadonlyMap<string, NotePage>; talkName(id: string): string; onResume(): void }) {
  const used = inUse(desk);
  if (!used) return null;
  // Left first, as the Desk draws them: the main, unless the two were swapped.
  const both = desk.main && desk.beside ? (desk.flip ? [desk.beside.page, desk.main.page] : [desk.main.page, desk.beside.page]) : null;
  const pair = both ?? [desk.main?.page ?? used];
  const known = (one: string) => (isWeb(one) || isTalk(one) ? undefined : titles.get(one));
  return (
    <section className="hm-block" data-block="last" aria-label={t("home.last")}>
      <div className="hm-block-h"><h2>{t("home.last")}</h2></div>
      <button type="button" className="hm-last" onClick={onResume}>
        {pair.map((one) => (
          <span key={one} className="hm-half">
            <span className="hm-ic" data-own={known(one) ? "" : undefined}><ThingGlyph thing={one} known={known(one)} size={16} /></span>
            <span className="hm-name">{nameOf(one, known(one), desk.web, talkName)}</span>
          </span>
        ))}
        <span className="hm-go">{at !== null && <When at={at} />}<b>{t("home.go")}</b><Icon name="forward" /></span>
      </button>
    </section>
  );
}
