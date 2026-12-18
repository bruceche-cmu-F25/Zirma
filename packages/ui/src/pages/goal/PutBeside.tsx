/** 「放在旁边」 on the Desk itself (docs/design/desk.md v0.6 §6, the sketch prototype/desk-beside-sketch.html B): with one
 * page out, the place beside it says what it is for and how a page gets there (dragged from the folder's side); pressed,
 * it turns into this chooser, where the page will go: a field to find a page or paste an address, then the thing's
 * notes, links and conversations, newest first, as the Home lists them. One press puts it there; Esc leaves the desk as
 * it was. In a narrow desk (no room beside) it covers the page, from the 「放在旁边」 in the page's head. */
import { useEffect, useRef, useState } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import { parseLinkPaste } from "@zirma/module-links/url";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import type { HomeLink, HomeTalk } from "./Home.tsx";
import { PageMark, SiteIcon } from "./names.tsx";
import { talkThing } from "./onDesk.ts";

/** What the chooser lists and what a press does: the Desk's way to put each kind beside. */
export interface Room {
  pages: readonly NotePage[];
  links: readonly HomeLink[];
  talks: readonly HomeTalk[];
  page(id: string): void;
  link(url: string): void;
  talk(id: string): void;
}

/** How many of each it shows before words are typed. */
const SHOWN = { pages: 8, links: 8, talks: 4 } as const;

export function PutBeside({ room, out, onClose }: {
  room: Room;
  /** What is out on the desk already: said on its row. */
  out(thing: string): boolean;
  onClose(): void;
}) {
  const [find, setFind] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  const words = find.trim().toLowerCase();
  const has = (text: string) => !words || text.toLowerCase().includes(words);
  const pages = room.pages.filter((one) => has(one.title)).slice(0, words ? undefined : SHOWN.pages);
  const links = room.links.filter((one) => has(one.name) || has(one.url)).slice(0, words ? undefined : SHOWN.links);
  const talks = room.talks.filter((one) => has(one.title)).slice(0, words ? undefined : SHOWN.talks);
  const put = (go: () => void) => { go(); onClose(); };
  /** Enter: a pasted address opens beside; otherwise the first thing found that is not out already. */
  const first = () => {
    const paste = parseLinkPaste(find);
    if (paste) return put(() => room.link(paste.url));
    const page = pages.find((one) => !out(one.id)), link = links.find((one) => !out(one.url)), talk = talks.find((one) => !out(talkThing(one.id)));
    if (page) return put(() => room.page(page.id));
    if (link) return put(() => room.link(link.url));
    if (talk) put(() => room.talk(talk.id));
  };
  const on = (thing: string) => out(thing) && <small className="dk-pick-on">{t("desk.pick.on")}</small>;
  return (
    <section className="dk-pick" aria-label={t("desk.beside")}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
      <div className="dk-pick-head">
        <b>{t("desk.beside")}</b>
        <button type="button" className="nt-ib" onClick={onClose} aria-label={t("desk.pick.close")} title={t("desk.pick.close")}><Icon name="close" /></button>
      </div>
      <label className="dk-pick-find"><Icon name="search" />
        <input ref={field} value={find} placeholder={t("desk.pick.find")} aria-label={t("desk.pick.find")} onChange={(event) => setFind(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing && find.trim()) { event.preventDefault(); first(); } }} />
      </label>
      <div className="dk-pick-list">
        {pages.length > 0 && <>
          <div className="dk-pick-label">{t("desk.notes")}</div>
          {pages.map((one) => (
            <button key={one.id} type="button" className="dk-pick-row" onClick={() => put(() => room.page(one.id))}>
              <PageMark page={one} className="dk-pick-ic" />
              <span className="dk-pick-name">{one.title}</span>{on(one.id)}
            </button>
          ))}
        </>}
        {links.length > 0 && <>
          <div className="dk-pick-label">{t("desk.links")}</div>
          {links.map((one) => (
            <button key={one.url} type="button" className="dk-pick-row" onClick={() => put(() => room.link(one.url))} title={one.url}>
              <span className="dk-pick-site"><SiteIcon icon={one.icon} /></span>
              <span className="dk-pick-name">{one.name}</span>{on(one.url)}
            </button>
          ))}
        </>}
        {talks.length > 0 && <>
          <div className="dk-pick-label">{t("desk.talks")}</div>
          {talks.map((one) => (
            <button key={one.id} type="button" className="dk-pick-row" onClick={() => put(() => room.talk(one.id))}>
              <Icon name="chat" /><span className="dk-pick-name">{one.title}</span>{on(talkThing(one.id))}
            </button>
          ))}
        </>}
        {!pages.length && !links.length && !talks.length && <p className="dk-pick-none">{t(words ? "desk.pick.none" : "desk.pick.empty")}</p>}
      </div>
    </section>
  );
}
