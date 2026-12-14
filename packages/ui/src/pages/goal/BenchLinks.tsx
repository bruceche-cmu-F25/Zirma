/** A long-term thing's links (docs/design/workbench.md §16.4 链接), a component of its bench: the web pages this thing
 * uses, the ones gone to most kept at the top. A link is one row of the component's block on the cover page
 * (`- name | address`, `| pin` after one kept at the top), and at the same time a link saved in Links: saving one here
 * by its address saves it there (`link.save`), one can be picked from what Links already holds (the notes' own card
 * for that, LinkPick), and whether it has been looked at is Links' own word for it (`unread`, `seen`, `todo`). Opening
 * one from here marks it seen there (`link.update`). Taking one off takes its row off this desk; Links keeps it.
 *
 * A `doors` block, which is what this component took the place of, is read as links with nothing in its file
 * changed: a door to a site is a link kept at the top, a door to a page of the notes opens that page. The first
 * change made to such a block from here writes it as a `links` block (`asLinks`).
 *
 * A link opens in the user's own browser for now; as a web page in the middle of the desk it comes with its own cut
 * (§16.11 D4), and the links Zirma finds with theirs (D5): a row marked `found` is left in the file and not shown.
 * It is drawn by the notes' editor (pages/note/widgets), which is told of it in page.tsx. */
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { normalizeUrl, parseLinkPaste } from "@zirma/module-links/url";
import type { Clip } from "@zirma/module-links/types";
import { asLinks, linksOf, rowsOf, withRows, writeLink, type DeskLink } from "@zirma/module-notes/markdown";
import type { NoteCard } from "@zirma/module-notes/types";
import { useClient } from "../../client.tsx";
import { opResult, quietly } from "../../failure.ts";
import { t, type Key } from "../../i18n/index.ts";
import { snapshotOf } from "../../modules.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { useProblem } from "../../shell/Problem.tsx";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { LinkPick } from "../note/LinkPick.tsx";
import { savedLinks } from "../note/page.tsx";
import { PageGlyph } from "../note/pageIcons.tsx";
import type { WidgetProps } from "../note/widgets/kinds.ts";
import { hostOf, pageNamed } from "../note/widgets/where.ts";
import { useWidgetPage, useWidgetWorld } from "../note/widgets/world.ts";

/** How many rows show in a desk's column before 「还有几条」 (§16.5). */
const LINKS_SHOWN = 4;

const linkFile = (name: string) => `/api/modules/link/files/${encodeURIComponent(name)}`;
const noteFile = (name: string) => `/api/modules/note/files/${encodeURIComponent(name)}`;

/** An address as Links keeps it (one form for two ways of writing the same page), so a row finds its saved link;
 * the address as written when it is not one Links would keep. */
function keptAddress(url: string): string {
  try { return normalizeUrl(url); } catch { return url; }
}

type Row = { at: number; link: DeskLink };

export function BenchLinks({ widget, column, say, head, change }: WidgetProps) {
  const api = useClient();
  const world = useWidgetWorld();
  const page = useWidgetPage();
  const tell = useTell();
  const act = useAct();
  const [card, setCard] = useState<"save" | "pick" | null>(null);
  const [all, setAll] = useState(false);
  /** The block as it is now, for a change made after it has changed again (an undo). */
  const latest = useRef(widget);
  latest.current = widget;

  const links = snapshotOf(world, "link");
  const clips = useMemo(() => new Map((links?.clips ?? []).map((clip) => [clip.url, clip] as const)), [links?.clips]);
  const clipOf = (link: DeskLink): Clip | undefined => (link.to.kind === "web" ? clips.get(keptAddress(link.to.url)) : undefined);

  // The user's own links; what Zirma found and they have not kept yet is not this cut's to show.
  const mine = linksOf(widget).filter((one) => one.link.found === undefined);
  // The ones kept at the top first; each group in the order of its rows, which never changes because one was opened.
  const list = [...mine.filter((one) => one.link.pin), ...mine.filter((one) => !one.link.pin)];
  const shown = column && !all ? list.slice(0, LINKS_SHOWN) : list;
  useEffect(() => { say(mine.length ? String(mine.length) : ""); }, [say, mine.length]);

  /** The block's rows changed. A `doors` block is written as the links it reads as, the first time. */
  const write = (next: (rows: string[]) => string[]) => {
    const block = asLinks(latest.current);
    change(withRows(block, next(rowsOf(block))));
  };
  const here = (url: string) => { const kept = keptAddress(url); return linksOf(latest.current).some((one) => one.link.to.kind === "web" && keptAddress(one.link.to.url) === kept); };
  /** Rows put on for these addresses, the ones already on this desk left out. Answers the rows it added. */
  const put = (links: ReadonlyArray<{ url: string; name?: string }>): string[] => {
    const added: string[] = [], seen = new Set<string>();
    for (const one of links) {
      const kept = keptAddress(one.url);
      if (seen.has(kept) || here(one.url)) continue;
      seen.add(kept);
      added.push(writeLink({ name: one.name ?? "", to: { kind: "web", url: one.url }, pin: false }));
    }
    if (added.length) write((rows) => [...rows, ...added]);
    return added;
  };
  /** Those rows taken off again: the last row that reads the same, for each. */
  const unput = (added: readonly string[]) => write((rows) => {
    const next = [...rows];
    for (const row of added) { const at = next.lastIndexOf(row); if (at !== -1) next.splice(at, 1); }
    return next;
  });

  /** 「存一条」: the address is saved in Links (the same address again is the same link there), and its row put on. */
  const save = async (said: string, name: string) => {
    const paste = parseLinkPaste(said);
    if (!paste) return false;
    const { clip, existing } = opResult(await api.op("link.save", { url: paste.url, ...(paste.title ? { sharedTitle: paste.title } : {}), ...(paste.note ? { note: paste.note } : {}) })) as { clip: Clip; existing: boolean };
    const added = put([{ url: clip.url, name }]);
    setCard(null);
    if (!added.length) { tell.say({ text: t("bench.links.had") }); return true; }
    tell.say({
      text: t(existing ? "bench.links.put" : "bench.links.saved"),
      // Taken back: its row goes, and the link itself too when it was this press that saved it.
      undo: act(async () => { unput(added); if (!existing) opResult(await api.op("link.remove", { id: clip.id })); }),
    });
    return true;
  };
  /** 「从链接里选」: the ones chosen are in Links already; only their rows are put on. */
  const pick = (chosen: ReadonlyArray<{ url: string }>) => {
    setCard(null);
    const added = put(chosen);
    if (!added.length) { tell.say({ text: t("bench.links.had") }); return; }
    tell.say({ text: t("bench.links.putN", { n: added.length }), undo: () => unput(added) });
  };
  /** Taken off this desk: its row alone. Links keeps the link. */
  const off = (row: Row) => {
    const was = rowsOf(asLinks(latest.current))[row.at];
    if (was === undefined) return;
    write((rows) => rows.filter((_, at) => at !== row.at));
    tell.say({ text: t("bench.links.off"), undo: () => write((rows) => [...rows.slice(0, row.at), was, ...rows.slice(row.at)]) });
  };
  const pin = (row: Row) => write((rows) => rows.map((one, at) => (at === row.at ? writeLink({ ...row.link, pin: !row.link.pin }) : one)));
  /** Opened from here: Links is told it has been looked at. One the user means to act on stays so. */
  const opened = (clip: Clip | undefined) => {
    if (clip?.state === "unread") void quietly(api.op("link.update", { id: clip.id, patch: { state: "seen" } }), "best-effort");
  };

  const more = list.length - shown.length;
  // In a column what saves one is on the component's head; while the column is arranged, nowhere.
  const add = page.writable && (head || !column)
    ? <button type="button" className={head ? "bw-tool" : list.length ? "bw-add" : "nt-btn"} onClick={() => setCard("save")} aria-label={head ? t("bench.links.add") : undefined} title={head ? t("bench.links.add") : undefined}><Icon name="plus" />{head ? null : t("bench.links.add")}</button>
    : null;
  return (
    <>
      {head && add && createPortal(add, head)}
      {list.length === 0 ? <div className="bw-none"><p className="bw-empty">{t("bench.links.empty")}</p>{!head && add}</div> : (
        <>
          <ul className="bw-list bw-links">
            {shown.map((row) => {
              const { link } = row;
              const tools = page.writable ? (
                <span className="bw-link-tools">
                  {link.to.kind === "web" && <button type="button" className="bw-tool" aria-pressed={link.pin} onClick={() => pin(row)} aria-label={t(link.pin ? "bench.links.unpin" : "bench.links.pin")} title={t(link.pin ? "bench.links.unpin" : "bench.links.pin")}><Icon name="pin" /></button>}
                  <button type="button" className="bw-tool" onClick={() => off(row)} aria-label={t("bench.links.takeOff")} title={t("bench.links.takeOff")}><Icon name="close" /></button>
                </span>
              ) : null;
              if (link.to.kind === "web") {
                const clip = clipOf(link);
                return (
                  <li key={row.at} className="bw-link" data-pin={link.pin || undefined}>
                    <WebLink link={link} url={link.to.url} clip={clip} onOpen={() => opened(clip)} />
                    {tools}
                    {link.pin ? <span className="bw-pin" role="img" aria-label={t("bench.links.pinned")} title={t("bench.links.pinned")}><Icon name="pin" /></span>
                      : clip && <i className="bw-dot" data-s={clip.state} role="img" aria-label={t(`links.state.${clip.state}` as Key)} title={t(`links.state.${clip.state}` as Key)} />}
                  </li>
                );
              }
              const found = pageNamed(world.pages, page.folder, link.to.target);
              const name = link.name || found?.title || link.to.target;
              return (
                <li key={row.at} className="bw-link" data-missing={found ? undefined : ""}>
                  {found ? (
                    <button type="button" className="bw-link-go" onClick={() => world.open(found.id)} title={found.id}>
                      <i className="bw-fav" aria-hidden="true"><PageGlyph name={found.icon} size={13} /></i>
                      <span className="bw-link-words"><span>{name}</span><small>{t("bench.links.page")}</small></span>
                    </button>
                  ) : (
                    <span className="bw-link-go">
                      <i className="bw-fav" aria-hidden="true"><PageGlyph name={null} size={13} /></i>
                      <span className="bw-link-words"><span>{name}</span><small>{t("bench.links.gone")}</small></span>
                    </span>
                  )}
                  {tools}
                </li>
              );
            })}
          </ul>
          {(more > 0 || (all && list.length > LINKS_SHOWN && column)) && (
            <button type="button" className="bw-lite bw-more" aria-expanded={all} onClick={() => setAll((was) => !was)}>{all ? t("bench.fewer") : t("bench.links.more", { n: more })}</button>
          )}
          {!head && add}
        </>
      )}
      {card === "save" && <SaveCard canPick={!!links} onClose={() => setCard(null)} onPick={() => setCard("pick")} onSave={save} />}
      {card === "pick" && <LinkPick links={savedLinks(links) ?? []} onPut={pick} onClose={() => setCard(null)} />}
    </>
  );
}

/** A link to a web page: its site's icon (or its first letter), its name, and the site under it. What Links knows
 * of it is used; for one Links does not hold (a door of before), what the home node read of the address for the
 * notes' cards. A press opens it beside the work where the desk has a browser for it (the Mac app; D4), else in the
 * user's browser; with ⌘ or another key held, always in the user's browser. */
function WebLink({ link, url, clip, onOpen }: { link: DeskLink; url: string; clip: Clip | undefined; onOpen(): void }) {
  const { card: read } = useWidgetPage();
  const world = useWidgetWorld();
  const [card, setCard] = useState<NoteCard | null>(null);
  const [drawn, setDrawn] = useState(false);
  const known = !!clip;
  // Not read (the home node not reached, the web off): the row keeps the address, which is all the page holds.
  useEffect(() => {
    if (known) return;
    let live = true;
    void quietly(read(url).then((found) => { if (live) setCard(found); }), "best-effort");
    return () => { live = false; };
  }, [read, url, known]);
  const host = hostOf(url);
  const icon = clip ? (clip.icon ? linkFile(clip.icon) : null) : card?.icon ? noteFile(card.icon) : null;
  // A title Links made up from the address until the page is read says no more than the site does.
  const title = link.name || (clip && clip.titleSource !== "url" ? clip.title : card?.title) || host;
  return (
    <a className="bw-link-go" href={url} target="_blank" rel="noopener noreferrer" title={url} onAuxClick={onOpen}
      onClick={(event) => {
        onOpen();
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && world.openWeb?.(url, title)) event.preventDefault();
      }}>
      <i className="bw-fav" aria-hidden="true">
        {!drawn && host.slice(0, 1).toUpperCase()}
        {/* A site's icon that will not draw leaves the letter. */}
        {icon && <img src={icon} alt="" draggable={false} hidden={!drawn} onLoad={() => setDrawn(true)} />}
      </i>
      <span className="bw-link-words"><span>{title}</span><small>{host}</small></span>
    </a>
  );
}

/** 「存一条」: an address pasted, and a name for it if the user wants one; or the way to what Links already holds.
 * A card over the page. */
function SaveCard({ canPick, onClose, onPick, onSave }: { canPick: boolean; onClose(): void; onPick(): void; onSave(said: string, name: string): Promise<boolean> }) {
  const [where, setWhere] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useProblem();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !where.trim()) return;
    setBusy(true);
    setProblem(null);
    try {
      if (!(await onSave(where, name.trim()))) { setProblem(t("bench.links.notAddress")); setBusy(false); }
    } catch (error) {
      setProblem(error);
      setBusy(false);
    }
  };
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit bw-card" onSubmit={(event) => void submit(event)} aria-label={t("bench.links.add")}>
        <label className="bw-field">
          <span>{t("bench.links.where")}</span>
          <input autoFocus value={where} maxLength={2000} placeholder={t("bench.links.whereHint")} aria-invalid={problem ? true : undefined} autoCapitalize="off" autoCorrect="off" spellCheck={false}
            onChange={(event) => { setWhere(event.target.value); setProblem(null); }} />
        </label>
        <label className="bw-field">
          <span>{t("bench.links.name")}</span>
          <input value={name} maxLength={80} placeholder={t("bench.links.nameHint")} onChange={(event) => setName(event.target.value)} />
        </label>
        {problem && <p className="bw-problem" role="alert">{problem}</p>}
        <div className="bw-foot">
          {canPick && <button type="button" className="link bw-foot-lead" onClick={onPick}>{t("bench.links.fromLinks")}</button>}
          <button type="button" className="nt-btn" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" className="nt-btn nt-pri" disabled={busy || !where.trim()}>{t("bench.links.save")}</button>
        </div>
      </form>
    </Pop>
  );
}
