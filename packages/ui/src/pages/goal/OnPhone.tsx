/** An open theme on a phone (docs/design/desk.md §17.9): its overview, in one column. A phone has no desk, so there are no
 * workbenches: a page opens on the notes' own page, and a link in the browser. The theme's pages are in the notes' drawer
 * (Goals.tsx), and a question in the bar goes to its main thread as anywhere (core refs.ts). */
import { useMemo, useState, type ReactNode } from "react";
import type { GoalDetail } from "@zirma/module-goals/types";
import type { NotePage } from "@zirma/module-notes/types";
import type { Conversation } from "@zirma/protocol";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { notesShared } from "../note/Notes.tsx";
import { ownPage } from "./lists.ts";
import type { Things } from "./names.tsx";
import { EMPTY, isWeb } from "./onDesk.ts";
import { Overview } from "./Overview.tsx";
import { useThemeThings, type Theme } from "./theme.ts";

export function OnPhone({ goal, refresh, pages, covers, things, conversations, problem, onPage, onCard }: {
  goal: GoalDetail;
  refresh(): void;
  pages: readonly NotePage[] | undefined;
  covers: ReadonlySet<string>;
  things: Things;
  conversations: readonly Conversation[] | undefined;
  /** That the theme could not be read again, with the way to try; null while it could. */
  problem: ReactNode;
  onPage(page: string): void;
  /** The theme's own card. */
  onCard(): void;
}) {
  const [shared] = useState(notesShared);
  const { has, failed } = useThemeThings(goal, { pages, covers, things, conversations, shared });
  const theme = useMemo<Theme>(() => {
    const open = (thing: string) => { if (isWeb(thing)) window.open(thing, "_blank", "noopener"); else onPage(thing); };
    return { ...has, goal, desk: EMPTY, there: (page) => shared.known.has(page) || !!things.page(page), open, beside: open };
  }, [has, goal, shared, things, onPage]);
  const near = useMemo(() => (pages ?? []).filter((one) => ownPage(one, goal, covers)).sort((a, b) => b.mtime - a.mtime).map((one) => one.id), [pages, goal, covers]);
  const cover = goal.pages.overview;
  return <Overview theme={theme} refresh={refresh} cover={cover} icon={(cover && things.page(cover)?.icon) || null} work={null} near={near} failed={failed} problem={problem}
    start={<button type="button" className="dk-chip" onClick={onCard} title={t("goals.obj.title")}><Icon name="folder" /><b>{goal.name}</b></button>} />;
}
