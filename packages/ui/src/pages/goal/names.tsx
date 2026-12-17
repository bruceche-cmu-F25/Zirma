/** What a thing on the desk is called and drawn as, wherever it is said: the side's rows, the Home's 「上次打开」,
 * the desk's switch, what a conversation is about (desk.md v0.3 §3.1, §6). */
import type { NotePage } from "@zirma/module-notes/types";
import type { Run } from "@zirma/protocol";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { hostOf } from "../note/widgets/where.ts";
import { PageGlyph } from "../note/pageIcons.tsx";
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

/** A thing on the desk by its name, wherever it is said (the side, the Home's 「上次打开」, the desk's switch, what a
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
