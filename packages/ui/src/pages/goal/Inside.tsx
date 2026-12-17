/** A long-term thing's folder, opened (docs/design/desk.md v0.3 §14): its side at the left, and one of its two places
 * beside it, each with its own address (modules.ts `thingPlace`), switched in the side:
 *
 * - its Home (Home.tsx), which opening the folder shows first: the name, then four blocks, 「上次做到这里」 with
 *   「接着做」, the folder's pages, its web pages and its conversations (desk.md v0.5 §3);
 * - its Desk (Desk.tsx), the whole width for the work: one page, or two side by side.
 *
 * The side is the folder's and holds only where to go (desk.md v0.5 §3.6): the way back to the folders and whose folder
 * it is, the search, and a row for each place, the one shown lit. The Home already lists the pages, the links and the
 * conversations, so the side does not list them again. The top bar is the app's own: nothing of the desk is drawn in it.
 *
 * Where a thing goes is onDesk.ts's to say: a page picked on the Home or found in the side's search takes the place of
 * the one in use, and the Desk is shown; a link pressed in a page, or a web page from the Home, goes beside; a question asked under a page
 * borrows the place beside it, and 「收起」 gives back what stood there. The app's ‹ › go back through what the middle
 * showed before leaving the page (PageBar.steps). The thing in use is the page's address, so the bar under it asks
 * Zirma about that one; the rest is kept on this device and is there again the next time.
 *
 * A web page is opened beside the work in the Mac app's browser pane (WebSheet.tsx); elsewhere it is a card with the
 * way to the user's browser. A phone shows the folder as before, without a Desk (desk.md v0.3 §6).
 *
 * Zirma is asked from the one in use: the app's ask bar is at its foot (PageLine.placeAsk), saying what a question
 * there is about, a web page's eye in it. Asked on the Home, the conversation opens at its right and does not go on the
 * Desk. */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { siteOf, type GoalOp, type GoalSummary } from "@zirma/module-goals/types";
import type { Clip } from "@zirma/module-links/types";
import { normalizeUrl, parseLinkPaste } from "@zirma/module-links/url";
import { kindNow, linksOf, parsePage, widgetOf, withLink, withoutLink } from "@zirma/module-notes/markdown";
import type { Conversation } from "@zirma/protocol";
import type { NotesSnapshot, PageDetail } from "@zirma/module-notes/types";
import { useClient } from "../../client.tsx";
import { opResult, quietly, refusal } from "../../failure.ts";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { useOpAnswer } from "../../shell/useOpAnswer.ts";
import { useNotesAddresses } from "../note/addresses.ts";
import { t } from "../../i18n/index.ts";
import { desktop } from "../../desktop.ts";
import { deskItem, deskPage, snapshotOf, type ThingPlace } from "../../modules.ts";
import { Icon } from "../../shell/icons.tsx";
import type { PageBar } from "../../shell/page.ts";
import { Notes, notesShared, type NotesPart } from "../note/Notes.tsx";
import { useWidgetWorld, WidgetWorldContext, type WidgetWorld } from "../note/widgets/world.ts";
import { bare, Desk, ONE_UNDER, type Change, type ForNotes, type Words } from "./Desk.tsx";
import { Home, type HomeLink, type HomeTalk } from "./Home.tsx";
import type { Room } from "./PutBeside.tsx";
import {
  arrived, asked, back, browsed, forgot, forward, fromHome, goesOnAt, inUse, intoUse, isTalk, isWeb, keepDesk, keepUsed, movedTo, readDesk, remembered, stillThere, talkOn,
  talkThing, toBeside, webAt, type OnDesk,
} from "./onDesk.ts";
import { hostOf } from "../note/widgets/where.ts";
import { nameOf, talkTitle } from "./names.tsx";
import { TalkSheet, type DeskTalk, type KeepTalk } from "./TalkSheet.tsx";
import { WebEye } from "./WebEye.tsx";

const PAGE = "goal.home";
/** How long a sheet the desk opened with waits for its page to be listed, before it is taken for gone. */
const UNSURE_MS = 5000;

export function Inside({ thing, own, sentence, problem, where, notes, covers, hidden, side, bar, go, head, reads, setReads, talk, conversations, forNotes }: {
  thing: GoalSummary;
  /** The thing's own page (its sentence, why, and what it keeps of itself), which its Home does not list among its
   * notes; null until the thing is read. */
  own: string | null;
  /** What the thing is for, for its Home: empty while the user has not written it. */
  sentence: string;
  /** That the thing itself could not be read, with the way to try again, for its Home; null while it could. */
  problem: ReactNode;
  /** What the address names: the Home, or the Desk with the thing in use, or none. */
  where: ThingPlace;
  notes: NotesSnapshot | undefined;
  covers: ReadonlySet<string>;
  /** The pages of long-term things, which the notes' own lists leave out: a page from outside the folder is shown
   * as it is on the notes' page. */
  hidden: ReadonlySet<string>;
  side: HTMLElement | null;
  /** The top bar's part that is the page's, for ‹ › through what the Desk showed; null where there is none. */
  bar: PageBar | null;
  go(page: string, item?: string): void;
  /** Above the side's search: the way out of the folder, and whose it is. The rows to its two places come under the search. */
  head: ReactNode;
  /** The sites Zirma may read on this desk (the goal's `reads:`), null until the goal is read; and the way to change
   * them, from a web page's bar. */
  reads: readonly string[] | null;
  setReads(next: string[]): void;
  /** What a conversation on the Desk or the Home is drawn with. */
  talk: DeskTalk;
  /** Every conversation, for the names of the desk's. */
  conversations: readonly Conversation[] | undefined;
  forNotes: ForNotes;
}) {
  const named = where.web ?? where.talk ?? deskPage(thing, where);
  /** The Home is shown, not the Desk: what is out stays as it was left, and nothing of it is in use here. */
  const over = !where.desk;
  const [shared] = useState(notesShared);
  const [desk, setDesk] = useState<OnDesk>(() => (over ? readDesk(thing.id) : arrived(readDesk(thing.id), named)));
  // The address is where the thing in use is said: when it changes (from elsewhere, or by a part of this desk), the
  // desk follows it, and what it showed before is kept for ‹. The Home's address says nothing of the desk.
  const seen = over ? null : named;
  const [had, setHad] = useState<string | null>(seen);
  if (had !== seen) { setHad(seen); if (!over) setDesk((was) => remembered(was, arrived(was, named))); }
  const now = useRef({ desk, named, over, thing: thing.id });
  now.current = { desk, named, over, thing: thing.id };
  // The words a link pointed at (its heading), for the sheet its page opens in: brought into view once, then let go.
  const [flash, setFlash] = useState<{ page: string; words: Words } | null>(null);
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(timer);
  }, [flash]);

  const [width, setWidth] = useState(() => window.innerWidth);
  /** The desk's own width says whether two things can show side by side: not the window's (the folder's side stands
   * beside it, and Zirma's panel may be open). Measured as the desk is put on the page, before it is first seen, and
   * watched. */
  const sized = useCallback((desk: HTMLDivElement | null) => {
    if (!desk) return;
    setWidth(desk.getBoundingClientRect().width);
    const watcher = new ResizeObserver(([entry]) => { if (entry) setWidth(entry.contentRect.width); });
    watcher.observe(desk);
    return () => watcher.disconnect();
  }, []);
  /** A change to what is in the middle: drawn at once, and the address made to say which thing is now in use. `show`:
   * the desk is to be seen, from the Home too (a page from the side, a link on a card); otherwise a change made
   * while the Home shows (a page that left the notes) does not take it away. `step`: the view it replaces is kept
   * for ‹ (not for what the notes did by themselves). */
  const apply = useCallback((change: Change, show = false, step = true) => {
    const was = now.current, changed = change(was.desk), next = step ? remembered(was.desk, changed) : changed;
    if (next !== was.desk) { now.current = { ...was, desk: next }; setDesk(next); }
    if (was.over ? show : next !== was.desk && inUse(next) !== was.named) go(PAGE, deskItem(thing, inUse(next)));
  }, [go, thing]);

  useEffect(() => keepDesk(thing.id, desk), [thing.id, desk]);
  // The Desk in use now, for the Home's 「上次打开」: whenever it shows, and whenever what it shows changes.
  useEffect(() => { if (!over) keepUsed(thing.id); }, [thing.id, desk, over]);
  // The app's ‹ › go back through what the middle showed, then on to the page before.
  const stepBack = desk.past.length > 0, stepOn = desk.ahead.length > 0;
  useEffect(() => {
    if (!bar || over) return;
    bar.steps({ back: stepBack ? () => apply(back) : undefined, forward: stepOn ? () => apply(forward) : undefined });
    return () => bar.steps(null);
  }, [bar, over, stepBack, stepOn, apply]);

  // What is no longer in the notes leaves the desk. A sheet stays: it may hold words not saved yet, and says itself
  // what happened to its page. Only the sheets this desk opened with (as it was left, or as the address named) are let
  // go when their page is not there, and only after a moment: a page moved here a moment ago is named by the address
  // before any list has it.
  const pages = notes?.pages;
  const unsure = useRef<Set<number> | null>(null);
  unsure.current ??= new Set([desk.main, desk.beside].filter((one) => !!one).map((one) => one!.key));
  const since = useRef(Date.now());
  const settle = useCallback(() => {
    if (!pages) return;
    const waiting = unsure.current!;
    const there = (page: string) => pages.some((one) => one.id === page) && !covers.has(page);
    const late = Date.now() - since.current >= UNSURE_MS;
    apply((was) => {
      for (const one of [was.main, was.beside]) if (one && there(one.page)) waiting.delete(one.key);
      return stillThere(was, (page) => there(page) || Date.now() - (shared.known.get(page) ?? 0) < 5000, (one) => !waiting.has(one.key) || !late);
    }, false, false);
  }, [pages, covers, shared, apply]);
  useEffect(settle, [settle]);
  const settleNow = useRef(settle);
  settleNow.current = settle;
  useEffect(() => { const timer = setTimeout(() => settleNow.current(), UNSURE_MS + 100); return () => clearTimeout(timer); }, []);

  // Each sheet's way to save its words now: all of them, before a page is moved in the tree.
  const holds = useRef(new Map<number, () => Promise<void>>());
  const part = useMemo<NotesPart>(() => ({
    role: "side", shared,
    desk: {
      main: over ? null : inUse(desk),
      // The two in the order they stand: the main at the left unless they were swapped (Desk.tsx).
      ...(desk.main && desk.beside ? { sides: new Map([[desk.main.page, desk.flip ? "right" : "left"], [desk.beside.page, desk.flip ? "left" : "right"]] as const) } : {}),
      putBeside: (page) => apply((was) => toBeside(was, page), true),
    },
    sheets: {
      none: !desk.main && !desk.beside,
      flush: async () => { await Promise.all([...holds.current.values()].map((flush) => flush())); },
      moved: (from, to) => apply((was) => movedTo(was, from, to)),
    },
  }), [shared, desk, over, apply]);
  /** What the side asks for: a page from the tree takes the place of the one in use, and the Desk is shown (desk.md
   * v0.3 §6 「只换这一侧」). None named leaves the middle as it is. */
  const sideGo = useCallback((page: string, item?: string) => {
    if (page !== "note.list") go(page, item);
    else if (item) apply((was) => intoUse(was, bare(item)), true);
  }, [go, apply]);

  /** Opened from the work: a link in a page goes beside, and the page being written stays in use; from the Home a page
   * takes the place of the one in use (`fromHome`). The thing's own cover is its Home. */
  const openBeside = useCallback((page: string, words?: Words) => {
    const id = bare(page);
    if (covers.has(id)) { if (id.startsWith(`${thing.folder}/`)) go(PAGE, thing.id); else go("note.list", id); return; }
    setFlash(words ? { page: id, words } : null);
    apply((was) => (now.current.over ? fromHome : toBeside)(was, id), true);
  }, [apply, covers, go, thing.folder, thing.id]);
  /** A link pressed on a card or in a page, where the app's browser pane is: its page opens beside the work, where the
   * link leads (not where it was browsed to before). Elsewhere the link goes to the user's browser. */
  const openWeb = useCallback((url: string, name?: string) => {
    if (!desktop?.browser || !isWeb(url)) return false;
    apply((was) => (now.current.over ? fromHome : toBeside)(browsed(forgot(was, url), url, url, name ?? ""), url), true);
    return true;
  }, [apply]);
  const outer = useWidgetWorld();
  const world = useMemo<WidgetWorld>(() => ({ ...outer, open: (page) => openBeside(page), openWeb }), [outer, openBeside, openWeb]);

  const titles = useMemo(() => new Map((pages ?? []).map((one) => [one.id, one] as const)), [pages]);
  const toDesk = useCallback(() => go(PAGE, deskItem(thing, inUse(now.current.desk))), [go, thing]);

  // Zirma, asked from the sheet in use. The ask bar is drawn at that sheet's foot, or at the foot of the conversation
  // open at the Home's right; it says what a question there is about, and on a web page the Mac app
  // shows, it has the page's eye. A question goes on with the desk's conversation when it is asked under it, or under
  // the sheet it was about; otherwise it starts a new one, which the desk puts out (`asked`).
  const line = forNotes.line;
  const [askSlot, setAskSlot] = useState<HTMLDivElement | null>(null);
  /** The conversation open at the Home's right. */
  const [overTalk, setOverTalk] = useState<string | null>(null);
  const used = over ? null : inUse(desk);
  const hint = over ? t(overTalk ? "ask.hint.more" : "ask.hint.thing")
    : used === null ? undefined : t(isTalk(used) ? "ask.hint.more" : isWeb(used) ? "ask.hint.web" : "ask.hint.page");
  const site = used !== null && isWeb(used) && desktop?.browser ? siteOf(webAt(desk, used)) : null;
  const sees = !!site && !!reads?.includes(site);
  // The eye goes to the ask bar, and the bar taking something new draws the app, this desk with it, again: so the eye
  // is new only when the site or whether Zirma reads it is. Made with the goal's `reads` and `setReads`, which come
  // anew as the app is drawn, it kept the desk drawing itself without end, until the Mac app's page ran out of memory.
  const readsNow = useRef({ reads, setReads });
  readsNow.current = { reads, setReads };
  const known = reads !== null;
  const eye = useMemo(() => (site && known
    ? <WebEye site={site} open={sees} set={(open) => {
      const { reads: kept, setReads: keep } = readsNow.current;
      if (kept) keep(open ? [...kept.filter((one) => one !== site), site] : kept.filter((one) => one !== site));
    }} />
    : undefined), [site, sees, known]);
  const slot = over && !overTalk ? null : askSlot;
  const placeAsk = line?.placeAsk;
  useEffect(() => placeAsk?.({ slot, hint, extra: eye }), [placeAsk, slot, hint, eye]);
  const holdTalks = line?.holdTalks;
  const goesOn = over ? overTalk : goesOnAt(desk);
  // Only a conversation in sight is held, so its answers come with no card: put away, or the half of the middle not
  // shown (a narrow desk, or the other one 「专注」), its answers come as they would elsewhere.
  const inSight = !over && !!desk.beside && isTalk(desk.beside.page) && ((width >= ONE_UNDER && !desk.alone) || desk.use === "beside");
  const holding = over ? overTalk : inSight ? talkOn(desk)?.id ?? null : null;
  // An answer to where a question went comes after it was sent: by then the user may have left this desk.
  const gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  const ofThing = thing.id;
  useEffect(() => holdTalks?.({
    goesOn, holding,
    take: (id) => {
      if (gone.current || now.current.thing !== ofThing) return;
      if (now.current.over) setOverTalk(id); else apply((was) => asked(was, id));
    },
  }), [holdTalks, goesOn, holding, apply, ofThing]);
  const talkName = useCallback((id: string) => talkTitle(id, conversations, forNotes.runs), [conversations, forNotes.runs]);
  const titleOf = useCallback((one: string) => nameOf(one, titles.get(one), desk.web, talkName), [desk.web, titles, talkName]);
  const library = notes?.library.id;
  const yours = useMemo(() => (pages ?? []).filter((one) => one.file !== false && !one.zirma), [pages]);
  const coverId = useMemo(() => pages?.find((one) => one.file && one.parent === thing.folder && covers.has(one.id))?.id ?? null, [pages, thing.folder, covers]);
  /** Where 「记进笔记」 saves a conversation: as a page of the folder, read with what it was about (a page), else the
   * folder's cover. Nowhere while there is neither. */
  const keepOf = (about: string | null): KeepTalk | null => {
    const read = about && !isWeb(about) && !isTalk(about) && titles.has(about) ? [about] : coverId ? [coverId] : [];
    return library && read.length ? { library, pages: yours, reads: read, name: about && !isWeb(about) ? titleOf(about) : thing.name, parent: thing.folder } : null;
  };
  /** Under the side's search, above the folder's pages: its two places, Home and Desk, the one shown lit (desk.md v0.3
   * §14). Where the side is a drawer, it folds away as it goes. */
  const places = ({ tuck }: { tuck(): void }) => (
    <nav className="gl-places" aria-label={t("thing.places")}>
      <button type="button" className="gl-place" data-place="home" aria-current={over ? "page" : undefined} onClick={() => { tuck(); if (!over) go(PAGE, thing.id); }}>
        <Icon name="home" /><span>{t("thing.home")}</span>
      </button>
      <button type="button" className="gl-place" data-place="desk" aria-current={over ? undefined : "page"} onClick={() => { tuck(); if (over) toDesk(); }}>
        <Icon name="desk" /><span>{t("thing.desk")}</span>
      </button>
    </nav>
  );

  const talks = line?.talks;
  /** The thing's conversations to change to from a talk's head, while there are others than `current`; a pick opens it
   * where `open` puts it. */
  const othersThan = (current: string, open: (id: string) => void) =>
    talks?.list.some((one) => one.id !== current) ? { list: talks.list, current, open } : null;
  /** The Home's blocks (desk.md v0.5 §3.1): the folder's pages, newest first, its cover (where the thing's links are
   * written) and its own page left out; its web pages, the ones the Desk has had first, newest first, then the cover's own
   * links that the Desk has not; its conversations. */
  const ownPages = useMemo(() => (pages ?? [])
    .filter((one) => one.file !== false && !one.zirma && one.id.startsWith(`${thing.folder}/`) && !covers.has(one.id) && one.id !== own)
    .sort((a, b) => b.mtime - a.mtime), [pages, thing.folder, covers, own]);
  const [linksRead, setLinksRead] = useState(0);
  const coverLinks = useCoverLinks(coverId, `${coverId ? titles.get(coverId)?.mtime ?? 0 : 0}:${linksRead}`);
  const addLink = useAddLink(thing.id, coverId, () => setLinksRead((n) => n + 1));
  const homeLinks = useMemo<HomeLink[]>(() => {
    const out: HomeLink[] = desk.links.map((one) => ({ url: one, name: titleOf(one) }));
    // A cover link is the same page as one the Desk has had when it led there first, or is where that one was browsed to.
    const had = new Set([...desk.links, ...desk.links.map((one) => webAt(desk, one))]);
    for (const one of coverLinks) if (!had.has(one.url)) { had.add(one.url); out.push(one); }
    // Each with its site's icon where Links has kept one.
    const icons = new Map((snapshotOf(outer, "link")?.clips ?? []).flatMap((clip) => (clip.icon ? [[clip.url, clip.icon] as const] : [])));
    return out.map((one) => { const icon = icons.get(keptAddress(one.url)); return icon ? { ...one, icon } : one; });
  }, [desk, coverLinks, titleOf, outer]);
  /** A web page from the Home: one the Desk has had comes back beside, as it was; a link of the cover opens beside where
   * the app has the browser pane, elsewhere in the user's browser. */
  const openLink = useCallback((url: string) => {
    if (now.current.desk.links.includes(url)) { apply((was) => toBeside(was, url, true), true); return; }
    if (!openWeb(url)) window.open(url, "_blank", "noopener");
  }, [apply, openWeb]);
  const focusLine = line?.focus;
  /** The Home's 「对话」: the conversations the Desk has had (one put away has no other way back), newest first, then
   * the thing's own that the Desk has not had. */
  const thingTalks = line?.talks.list;
  const homeTalks = useMemo<HomeTalk[]>(() => {
    const when = (id: string) => { const one = conversations?.find((talk) => talk.id === id); return one ? Date.parse(one.updatedAt) : 0; };
    const out: HomeTalk[] = desk.talks.map((id) => ({ id, title: talkName(id), at: when(id) }));
    const had = new Set(desk.talks);
    for (const one of thingTalks ?? []) if (!had.has(one.id)) out.push({ id: one.id, title: one.title, at: Date.parse(one.updatedAt) });
    return out;
  }, [desk.talks, thingTalks, conversations, talkName]);
  /** A conversation from the Home: one the Desk has had comes back beside, in use, and the Desk is shown; any other
   * opens at the Home's right. */
  const openTalk = useCallback((id: string) => {
    if (now.current.desk.talks.includes(id)) apply((was) => toBeside(was, talkThing(id), true), true);
    else setOverTalk(id);
  }, [apply]);

  /** The place beside a lone page on the Desk (desk.md v0.6 §6): the Home's notes, links and conversations, each put
   * beside the page, in use. */
  const room = useMemo<Room>(() => ({
    pages: ownPages, links: homeLinks, talks: homeTalks,
    page: (id) => apply((was) => toBeside(was, id, true), true),
    link: (url) => { if (!openWeb(url)) window.open(url, "_blank", "noopener"); },
    talk: (id) => apply((was) => toBeside(was, talkThing(id), true), true),
  }), [ownPages, homeLinks, homeTalks, apply, openWeb]);

  const home = ({ showPages, status, newPage, dropFiles }: { showPages(): void; status: ReactNode; newPage(): void; dropFiles(files: readonly File[]): void }): ReactNode => {
    // With the side folded away, whose folder this is stands first, and is the way to its pages.
    const lead = !side && <button type="button" className="dk-chip" onClick={showPages} aria-label={t("notes.pages")} title={t("notes.pages")}><Icon name="folder" /><b>{thing.name}</b></button>;
    return (
      <WidgetWorldContext value={world}>
        {over
          ? (
            <div className="hm-pair" data-talk={overTalk ? "" : undefined}>
              <Home thing={thing} line={sentence} problem={problem} desk={desk} titles={titles} talkName={talkName} status={status} lead={lead} onResume={toDesk}
                notes={ownPages} links={homeLinks} talks={homeTalks}
                onPage={(page) => openBeside(page)} onBeside={inUse(desk) ? (page) => apply((was) => toBeside(was, page), true) : undefined} onLink={openLink} onTalk={openTalk} onNewPage={newPage} onFiles={dropFiles} onAddLink={addLink}
                onNewTalk={() => { setOverTalk(null); focusLine?.(); }} />
              {overTalk && (
                <TalkSheet key={overTalk} id={overTalk} title={talkName(overTalk)} place={{ icon: "folder", text: thing.name }} talks={othersThan(overTalk, setOverTalk)}
                  kind="overview" foot={setAskSlot} talk={talk} line={line} keep={keepOf(null)}
                  end={<button type="button" className="nt-ib" onClick={() => setOverTalk(null)} aria-label={t("desk.talk.close")} title={t("desk.talk.close")}><Icon name="close" /></button>} />
              )}
            </div>
          )
          : <Desk thing={thing} desk={desk} named={named} where={where} notes={notes} covers={covers} hiddenPages={hidden} shared={shared} flash={flash}
            width={width} sized={sized} lead={lead} status={status} titles={titles} titleOf={titleOf} talkName={talkName} talk={talk} line={line} keepOf={keepOf}
            othersThan={othersThan} foot={setAskSlot} apply={apply} go={go} beside={openBeside} holds={holds.current} forNotes={forNotes} room={room} />}
      </WidgetWorldContext>
    );
  };

  return (
    <Notes snapshot={notes} item={null} go={sideGo} side={side} covers={covers}
      scope={{ root: thing.folder, name: thing.name, head, under: places, own, home }} part={part} {...forNotes} />
  );
}

/** The web links written in the thing's cover (its `links` block: workbench.md §16.4), the user's own, in their order;
 * read again when the cover changes. None while there is no cover, or while it cannot be read. */
function useCoverLinks(cover: string | null, version: string): readonly HomeLink[] {
  const api = useClient();
  const [links, setLinks] = useState<readonly HomeLink[]>([]);
  useEffect(() => {
    if (!cover) { setLinks([]); return; }
    let live = true;
    void quietly(api.query<PageDetail>("note.page", { id: cover }).then((found) => {
      if (!live) return;
      const out: HomeLink[] = [];
      for (const { block } of parsePage(found.text).blocks) {
        const widget = widgetOf(block);
        if (!widget || kindNow(widget.kind) !== "links") continue;
        for (const { link } of linksOf(widget)) if (link.to.kind === "web" && link.found === undefined) out.push({ url: link.to.url, name: link.name || hostOf(link.to.url) });
      }
      setLinks(out);
    }), "best-effort"); // A view of the cover: unread, the block shows the web pages the Desk has had.
    return () => { live = false; };
  }, [api, cover, version]);
  return links;
}

/** One address and another, as Links keeps them (one form for two ways of writing the same page). */
const keptAddress = (url: string) => { try { return normalizeUrl(url); } catch { return url; } };
const sameAddress = (a: string, b: string) => keptAddress(a) === keptAddress(b);

/** The Home's way to add to the thing's links (desk.md v0.5 §3.1): the address is saved in Links (the same address again
 * is the same link there) and written at the end of the cover's links, as the cover's own 「存一条」 does (BenchLinks);
 * a folder with no cover yet gets one first. Taken back, the row goes, and the link in Links too when this press saved
 * it. Answers false for words that are no address. */
function useAddLink(thing: string, cover: string | null, onWritten: () => void): (said: string) => Promise<boolean> {
  const api = useClient();
  const notes = useNotesAddresses();
  const goalOp = useOpAnswer<GoalOp, { error?: string; code?: string; page?: string }>();
  const tell = useTell();
  const act = useAct();
  /** The cover's text changed by `change`, saved over the version just read; false when there was nothing to change. */
  const rewrite = async (page: string, change: (text: string) => string | null): Promise<boolean> => {
    const read = await api.query<PageDetail>("note.page", { id: page });
    const text = change(read.text);
    if (text === null) return false;
    const saved = await notes.save({ library: read.library, id: page, base: read.fp, text });
    if (!saved.ok) throw new Error(saved.reason === "changed" ? t("goals.edit.changed") : t("goals.edit.notSaved"));
    onWritten();
    return true;
  };
  return async (said) => {
    const paste = parseLinkPaste(said);
    if (!paste) return false;
    await act(async () => {
      const { clip, existing } = opResult(await api.op("link.save", { url: paste.url, ...(paste.title ? { sharedTitle: paste.title } : {}), ...(paste.note ? { note: paste.note } : {}) })) as { clip: Clip; existing: boolean };
      let page = cover;
      if (!page) {
        const made = await goalOp("goal.page", { id: thing, which: "bench" });
        if (made.error || !made.page) { tell.failed(refusal(made)); return; }
        page = made.page;
      }
      const at = page;
      if (!(await rewrite(at, (text) => withLink(text, { name: "", to: { kind: "web", url: clip.url }, pin: false }, sameAddress)))) { tell.say({ text: t("bench.links.had") }); return; }
      tell.say({
        text: t(existing ? "bench.links.put" : "bench.links.saved"),
        undo: act(async () => { await rewrite(at, (text) => withoutLink(text, clip.url, sameAddress)); if (!existing) opResult(await api.op("link.remove", { id: clip.id })); }),
      });
    })();
    return true;
  };
}
