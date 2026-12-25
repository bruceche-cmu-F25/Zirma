/** What a thing of a goal is called and drawn as, wherever it is said (docs/design/desk.md §17.1): in the overview's list,
 * a workbench's side, the picker, the desk. A page of the notes goes by its title and its own icon, in the notes' yellow;
 * a web page by the name Links has for it and its site's icon; a conversation by its title and a bubble in Zirma's blue,
 * the main thread by Zirma's own small mark (it is Zirma one talks to there; the user, 2026-12-24).
 * A name the user gave it in a list goes first there. */
import { useMemo, useState } from "react";
import type { Clip } from "@zirma/module-links/types";
import { normalizeUrl } from "@zirma/module-links/url";
import { rowUrl, type BenchItem, type GoalSummary } from "@zirma/module-goals/types";
import { isBenchName, type NotePage } from "@zirma/module-notes/types";
import type { Run } from "@zirma/protocol";
import { t } from "../../i18n/index.ts";
import { Icon, type IconName } from "../../shell/icons.tsx";
import { PageGlyph } from "../note/pageIcons.tsx";
import { hostOf } from "../note/widgets/where.ts";
import { isTalk, isWeb, MAIN_TALK, talkOf, type OnDesk } from "./onDesk.ts";

/** A conversation's name: its title as the list of conversations has it (its first question, until it is given a better
 * one), as in 「N 段对话」; before the list has it, its first question as asked; while neither is known, 「和 Zirma 说」. */
export function talkTitle(id: string, conversations: readonly { id: string; title: string }[] | undefined, runs: readonly Run[] | undefined): string {
  const titled = conversations?.find((one) => one.id === id)?.title.replace(/\s+/g, " ").trim();
  if (titled) return titled;
  let first: Run | undefined;
  for (const run of runs ?? []) if (run.conversationId === id && (!first || run.createdAt < first.createdAt)) first = run;
  const asked = first?.goal.replace(/\s+/g, " ").trim();
  return asked || t("desk.talk");
}

/** One address and another, as Links keeps them (one form for two ways of writing the same page). An address Links
 * cannot read is kept as it was written: it is then only the same as itself, which is all a comparison needs. */
const keptAddress = (url: string) => { try { return normalizeUrl(url); } catch { return url; } };

/** Where the home node serves a file Links keeps: a site's icon. */
const linkFile = (name: string) => `/api/modules/link/files/${encodeURIComponent(name)}`;

/** The last part of a page's path: its name, while no list has the page. */
const lastOf = (page: string) => page.slice(page.lastIndexOf("/") + 1);

/** Everything the notes, Links and the conversations say of a goal's things. */
export interface Things {
  page(id: string): NotePage | undefined;
  clip(url: string): Clip | undefined;
  /** A thing by its name; a web page by its title as last seen on the desk, when `web` has it, else as Links has it, else
   * by its site. */
  name(thing: string, web?: OnDesk["web"]): string;
  /** A few words after the name: a page's first ones, or a file's kind; a web page's site. Empty when they would only say
   * the name again (`as`: the one it is shown by, where a list has its own for it). */
  about(thing: string, as?: string): string;
}

/** `Things` out of what the workspace holds. `talkName`: a conversation by its title. */
export function thingsOf(pages: readonly NotePage[], clips: readonly Clip[], talkName: (id: string) => string): Things {
  const byId = new Map(pages.map((one) => [one.id, one] as const));
  const byUrl = new Map(clips.map((one) => [rowUrl(one.url), one] as const));
  const clip = (url: string) => byUrl.get(rowUrl(url)) ?? byUrl.get(rowUrl(keptAddress(url)));
  return {
    page: (id) => byId.get(id),
    clip,
    name(thing, web) {
      const talk = talkOf(thing);
      if (talk !== null) return talkName(talk);
      if (!isWeb(thing)) return byId.get(thing)?.title ?? lastOf(thing);
      const saved = clip(thing);
      return web?.[thing]?.title || (saved && saved.titleSource !== "url" ? saved.title : "") || hostOf(web?.[thing]?.url ?? thing);
    },
    about(thing, as) {
      if (isTalk(thing)) return "";
      if (isWeb(thing)) { const site = clip(thing)?.site || hostOf(thing); return site === (as ?? this.name(thing)) ? "" : site; }
      const page = byId.get(thing), first = page?.first.trim() ?? "";
      if (page && fileIcon(page)) return first.slice(first.lastIndexOf(".") + 1).toUpperCase();
      return first === page?.title.trim() ? "" : first;
    },
  };
}
export function useThings(pages: readonly NotePage[] | undefined, clips: readonly Clip[] | undefined, talkName: (id: string) => string): Things {
  return useMemo(() => thingsOf(pages ?? [], clips ?? [], talkName), [pages, clips, talkName]);
}

/** The name a list has for an item: the user's own for it there, else the thing's. */
export const itemName = (item: BenchItem, thing: string, things: Things, web?: OnDesk["web"]): string => item.name || things.name(thing, web);

/** What a workbench is called: one opened without a name is only 「工作台」. */
export const benchName = (row: { name: string } | undefined): string => row?.name || t("thing.desk");

/** A thing's icon, in the colour its place in the app has. */
export function ThingMark({ thing, things }: { thing: string; things: Things }) {
  if (isTalk(thing)) return <span className="gl-mark" data-k="zirma"><Icon name={thing === MAIN_TALK ? "zirma" : "chat"} /></span>;
  if (isWeb(thing)) return <span className="gl-mark"><SiteIcon icon={things.clip(thing)?.icon} /></span>;
  const page = things.page(thing), file = page && fileIcon(page);
  return <span className="gl-mark" data-k="yellow">{file ? <Icon name={file} /> : <PageGlyph name={page?.icon} />}</span>;
}
/** The icon chosen for each theme, by its id: its cover page's. One without is not there. */
export function coverIcons(goals: readonly Pick<GoalSummary, "id" | "folder">[], pages: readonly NotePage[]): ReadonlyMap<string, string> {
  const of = new Map(goals.map((goal) => [goal.folder, goal.id]));
  return new Map(pages.flatMap((page) => {
    const goal = page.parent === null || !page.icon || !isBenchName(page.title) ? undefined : of.get(page.parent);
    return goal ? [[goal, page.icon!] as const] : [];
  }));
}

/** A workbench's icon, in its theme's colour, as what is in the folder and of no other place in the app. */
export const BenchMark = ({ hue }: { hue: string }) => <span className="gl-mark" data-k={hue}><Icon name="desk" /></span>;
/** A theme's: the one chosen for its cover, else a folder. */
export const ThemeMark = ({ icon, hue }: { icon: string | null; hue: string }) => <span className="gl-mark" data-k={hue}>{icon ? <PageGlyph name={icon} /> : <Icon name="folder" />}</span>;

/** A link's site, by the icon Links keeps for it; a globe until it has drawn, and for good when there is none or it will
 * not draw. */
function SiteIcon({ icon }: { icon: string | undefined }) {
  const [drawn, setDrawn] = useState(false);
  return (
    <>
      {!drawn && <Icon name="globe" />}
      {icon && <img className="gl-fav" src={linkFile(icon)} alt="" draggable={false} hidden={!drawn} onLoad={() => setDrawn(true)} />}
    </>
  );
}

/** The icon of each kind of file the notes keep as a material; any other file is a clip. */
const MATERIAL: Record<string, IconName> = { pdf: "page", image: "image", video: "video", audio: "mic" };
/** A page that is a file put in (its words are only the file's name, as a dropped file's page is), by the file's
 * icon; null for a page of words. */
function fileIcon(page: NotePage): IconName | null {
  if (!/^[^\n/\\]{1,200}\.(?!md$|markdown$)[a-z0-9]{1,8}$/i.test(page.first.trim())) return null;
  return MATERIAL[page.materials?.[0] ?? ""] ?? "clip";
}

/** What a picker's or a preview's kinds are told apart by. */
export type ThingKind = "talk" | "page" | "web";
