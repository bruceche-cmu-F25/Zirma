/** Picking pages in the input itself (docs/design/notes-agent.md §3.5, after prototype/notes-agent.html): the 「页」
 * button beside the paperclip opens a search and a list inside the input, above the words; a tick puts the page in as
 * a chip at once and the list stays; 好了, Esc or starting to type folds it away, the chips stay. With nothing
 * searched the list offers the likely pages first, then the whole tree. State: shell/pagePick.ts. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { t } from "../i18n/index.ts";
import { Icon } from "./icons.tsx";
import { ACCEPT, AttachButton, MAX_ATTACHMENTS, type Attachments } from "../conversation/attach.tsx";
import { dismissPagesTip, usePagePick, usePagesTip, type PickPage } from "./pagePick.ts";
import { useBringLinks, type AskInput } from "./bringLinks.ts";
import { siteOf } from "../site.ts";
import "./page-pick.css";

/** The most rows a search shows: past this the words should be narrower. */
const FOUND_MAX = 60;

/** The input's one + (notes-interaction.md §4.4): a small menu of a file, saved links (notes-links-chats.md §6; chosen
 * on a card over the page) and, where some page offers pages to bring in, pages (the picker then opens inside the
 * input). With neither links nor pages it is the paperclip it always was. `onDone`: links were chosen, or not; the
 * cursor goes back to the words. */
export function AddButton({ attachments, where, onDone }: { attachments: Attachments; where: AskInput; onDone?(): void }) {
  const pick = usePagePick();
  const bring = useBringLinks();
  const tip = usePagesTip();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // A press anywhere else, or Esc, folds the menu away.
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);
  const pages = pick?.offer ? pick : null;
  if (!pages && !bring) return <AttachButton attachments={attachments} />;
  const picking = pages?.editing === where;
  const full = attachments.items.length >= MAX_ATTACHMENTS;
  const label = pages && bring ? t("add.all") : pages ? t("add.button") : t("add.links");
  return (
    <span ref={wrap} className="pick-button-wrap">
      <button type="button" className="attach-button pick-button" aria-haspopup="menu" aria-expanded={open || picking} aria-label={label} title={label}
        onMouseDown={(event) => event.preventDefault()} onClick={() => { if (pages) dismissPagesTip(); if (picking) pages.edit(null); else setOpen((was) => !was); }}>
        <Icon name="plus" />
      </button>
      {open && (
        <span className="add-menu" role="menu">
          <button type="button" role="menuitem" disabled={full} onMouseDown={(event) => event.preventDefault()} onClick={() => { setOpen(false); input.current?.click(); }}>
            <Icon name="clip" /><span>{t("add.file")}</span>
          </button>
          {bring && (
            <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => { setOpen(false); bring.choose(where, onDone); }}>
              <Icon name="link" /><span>{t("bring.add")}</span>
            </button>
          )}
          {pages && (
            <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => { setOpen(false); pages.edit(where); }}>
              <Icon name="pages" /><span>{t("pick.add")}</span>
            </button>
          )}
        </span>
      )}
      <input ref={input} type="file" multiple hidden accept={ACCEPT} tabIndex={-1}
        onChange={(event) => { if (event.target.files) attachments.add(event.target.files); event.target.value = ""; }} />
      {/* Once, the first time: what the + is for now that pages come in by it too (notes-agent.md §3.3b #5). */}
      {pages && tip && !open && (
        <span className="pick-tip" role="note">
          <span>{t("pick.tip")}</span>
          <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={dismissPagesTip} aria-label={t("common.close")}><Icon name="close" /></button>
        </span>
      )}
    </span>
  );
}

/** The saved links the next message from this input brings (shell/bringLinks.ts), each with its ×: drawn as the pages
 * are, with the web's globe. */
export function BroughtChips({ where }: { where: AskInput }) {
  const bring = useBringLinks();
  const links = bring?.brought(where) ?? [];
  if (!bring || !links.length) return null;
  return (
    <ul className="pick-chips" aria-label={t("bring.label")}>
      {links.map((link) => {
        const name = link.title || siteOf(link.url) || link.url;
        return (
          <li key={link.url} className="pick-chip bring-chip" title={link.url}>
            <Icon name="globe" /><span>{name}</span>
            <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => bring.remove(link.url)} aria-label={t("bring.remove", { title: name })}><Icon name="close" /></button>
          </li>
        );
      })}
    </ul>
  );
}

/** The pages the next message is about, each with its ×. */
export function PageChips() {
  const pick = usePagePick();
  if (!pick?.picked.length) return null;
  return (
    <ul className="pick-chips" aria-label={t("pick.label")}>
      {pick.picked.map((id) => {
        const title = id === pick.offer?.at ? t("pick.here") : pick.titleOf(id);
        return (
          <li key={id} className="pick-chip" title={pick.titleOf(id)}>
            <Icon name="page" /><span>{title}</span>
            <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => pick.remove(id)} aria-label={t("pick.remove", { title: pick.titleOf(id) })}><Icon name="close" /></button>
          </li>
        );
      })}
    </ul>
  );
}

/** The search and the list, while picking is open in this input. `onDone`: picking folded away; the cursor goes back
 * to the words. */
export function PagePicker({ where, onDone }: { where: "bar" | "panel"; onDone(): void }) {
  const pick = usePagePick();
  const [query, setQuery] = useState("");
  const offer = pick?.offer;
  const rows = useMemo(() => {
    if (!offer) return { suggested: [] as PickPage[], all: [] as PickPage[], found: null as PickPage[] | null };
    const words = query.trim().toLowerCase();
    if (words) return { suggested: [], all: [], found: offer.pages.filter((page) => page.title.toLowerCase().includes(words) || page.id.toLowerCase().includes(words)).slice(0, FOUND_MAX) };
    const byId = new Map(offer.pages.map((page) => [page.id, page]));
    return { suggested: offer.suggested.flatMap((id) => byId.get(id) ?? []), all: [...offer.pages], found: null };
  }, [offer, query]);
  if (!pick || !offer || pick.editing !== where) return null;
  const on = new Set(pick.picked);
  const done = () => { pick.edit(null); onDone(); };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); done(); }
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      const first = (rows.found ?? rows.suggested)[0] ?? rows.all[0];
      if (first) pick.toggle(first.id);
    }
  };
  const row = (page: PickPage, depth: number, key: string) => (
    <button type="button" key={key} role="checkbox" aria-checked={on.has(page.id)} className="pick-row" style={{ paddingLeft: 8 + depth * 16 }} title={page.id}
      onMouseDown={(event) => event.preventDefault()} onClick={() => pick.toggle(page.id)}>
      <span className="pick-tick" aria-hidden="true" /><Icon name="page" /><span>{page.id === offer.at ? `${page.title} · ${t("pick.here")}` : page.title}</span>
    </button>
  );
  return (
    <div className="pages-pick" role="group" aria-label={t("pick.add")} onKeyDown={onKey}>
      <input className="pick-search" type="search" autoFocus autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)}
        placeholder={t("pick.find")} aria-label={t("pick.find")} />
      <div className="pick-list">
        {rows.found ? (rows.found.length ? rows.found.map((page) => row(page, 0, page.id)) : <p className="pick-head">{t("pick.none")}</p>) : <>
          {rows.suggested.length > 0 && <><p className="pick-head">{t("pick.suggested")}</p>{rows.suggested.map((page) => row(page, 0, `s:${page.id}`))}</>}
          <p className="pick-head">{t("pick.all")}</p>
          {rows.all.map((page) => row(page, page.depth, page.id))}
        </>}
      </div>
      <div className="pick-foot">
        <span>{pick.picked.length ? t("pick.count", { n: pick.picked.length }) : t("pick.hint")}</span>
        <button type="button" className="pick-done" onMouseDown={(event) => event.preventDefault()} onClick={done}>{t("pick.done")}</button>
      </div>
    </div>
  );
}
