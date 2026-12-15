/** What is in the middle of a goal's desk, said in the app's top bar (docs/design/workbench.md §16.19 改成什么 2): no
 * tabs, only the names of the main and of the thing beside it, a thin line between them, the one in use in ink and a
 * little heavier. A name pressed brings its half into use (on a narrow desk, which shows one at a time, into view).
 * After the thing beside, 「收起」 puts it away. With the folder's side folded away, whose desk it is stands first, the
 * way to its pages. A conversation with Zirma is named by its first question, its icon Zirma's. */
import type { ReactNode } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import type { Run } from "@zirma/protocol";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { hostOf } from "../note/widgets/where.ts";
import { PageGlyph } from "../note/pageIcons.tsx";
import { isWeb, talkOf, type Half, type OnDesk } from "./onDesk.ts";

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

/** A thing on the desk by its name, wherever it is said (the top bar, the side, the overview's 「接着」, what a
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

export function DeskTitle({ desk, titles, talkName, onUse, onPutAway, lead }: {
  desk: OnDesk;
  titles: ReadonlyMap<string, NotePage>;
  /** A conversation's name: its first question. */
  talkName(id: string): string;
  onUse(half: Half): void;
  /** 「收起」: what is beside goes away. */
  onPutAway(): void;
  /** Before the names. */
  lead?: ReactNode;
}) {
  const name = (half: Half) => {
    const thing = desk[half]!.page, title = nameOf(thing, titles.get(thing), desk.web, talkName);
    // In use, and not hidden behind the web page beside it (「放大」).
    const used = desk.use === half && !(half === "main" && desk.wide);
    return (
      <button type="button" className="dk-name" data-half={half} data-talk={talkOf(thing) ? "" : undefined} aria-pressed={used} title={isWeb(thing) ? desk.web?.[thing]?.url ?? thing : title}
        onClick={() => onUse(half)}>
        <ThingGlyph thing={thing} known={titles.get(thing)} /><span>{title}</span>
      </button>
    );
  };
  return (
    <div className="dk-title">
      {lead}
      {desk.main || desk.beside
        ? <div className="dk-names" role="group" aria-label={t("desk.middle")}>
          {desk.main && name("main")}
          {desk.main && desk.beside && <i className="dk-names-line" aria-hidden="true" />}
          {desk.beside && name("beside")}
          {desk.beside && <button type="button" className="dk-off" onClick={onPutAway} aria-label={t("desk.putAway")} title={t("desk.putAway")}><Icon name="close" /></button>}
        </div>
        : <span className="dk-none">{t("desk.none")}</span>}
    </div>
  );
}
