/** What a thing of a long-term thing is called and drawn as, wherever it is said: the side's 「桌面」 row, the desk's
 * switch, what a conversation is about, the rows of the Home and of the place beside a page (desk.md v0.7 §3.1, §6). */
import { useState } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import type { Run } from "@zirma/protocol";
import { t } from "../../i18n/index.ts";
import { Icon, type IconName } from "../../shell/icons.tsx";
import { linkFile } from "./BenchLinks.tsx";
import { PageGlyph } from "../note/pageIcons.tsx";
import { hostOf } from "../note/widgets/where.ts";
import { isWeb, talkOf, type OnDesk } from "./onDesk.ts";

/** A conversation's name on the desk: its title as the list of conversations has it (its first question, until it is
 * given a better one), as in 「N 段对话」; before the list has it, its first question as asked; while neither is known,
 * 「和 Zirma 说」. */
export function talkTitle(id: string, conversations: readonly { id: string; title: string }[] | undefined, runs: readonly Run[] | undefined): string {
  const titled = conversations?.find((one) => one.id === id)?.title.replace(/\s+/g, " ").trim();
  if (titled) return titled;
  let first: Run | undefined;
  for (const run of runs ?? []) if (run.conversationId === id && (!first || run.createdAt < first.createdAt)) first = run;
  const asked = first?.goal.replace(/\s+/g, " ").trim();
  return asked || t("desk.talk");
}

/** A thing on the desk by its name, wherever it is said (the side's 「桌面」 row, the desk's switch, what a
 * conversation is about): a web page by its title as last seen, else the site it is at now; a conversation by its
 * title (`talkName`); a page by its title, else the last part of its path. */
export function nameOf(page: string, known: NotePage | undefined, web: OnDesk["web"], talkName: (id: string) => string): string {
  if (isWeb(page)) return web?.[page]?.title || hostOf(web?.[page]?.url ?? page);
  const talk = talkOf(page);
  if (talk) return talkName(talk);
  return known?.title ?? page.slice(page.lastIndexOf("/") + 1);
}

/** A thing's icon: a web page's globe, Zirma's for a conversation, a page's own. */
export function ThingGlyph({ thing, known, size = 15 }: { thing: string; known: NotePage | undefined; size?: number }) {
  return isWeb(thing) ? <Icon name="globe" /> : talkOf(thing) ? <Icon name="chat" /> : <PageGlyph name={known?.icon} size={size} />;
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

/** The icon of each kind of file the notes keep as a material; any other file is a clip. */
const MATERIAL: Record<string, IconName> = { pdf: "page", image: "image", video: "video", audio: "mic" };
/** A page that is a file put in (its words are only the file's name, as a dropped file's page is), by the file's
 * icon; null for a page of words. */
export function fileIcon(page: NotePage): IconName | null {
  if (!/^[^\n/\\]{1,200}\.(?!md$|markdown$)[a-z0-9]{1,8}$/i.test(page.first.trim())) return null;
  return MATERIAL[page.materials?.[0] ?? ""] ?? "clip";
}

/** A page's mark in a list (the Home's 「笔记」, the place beside a page): a file put in by the file's icon, a page of
 * words by its own glyph (`data-own`). */
export function PageMark({ page, className }: { page: NotePage; className: string }) {
  const file = fileIcon(page);
  return <span className={className} data-own={file ? undefined : ""}>{file ? <Icon name={file} /> : <PageGlyph name={page.icon} size={16} />}</span>;
}
