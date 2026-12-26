/** Goals in the workspace: how its view is named, summed up in a line, and drawn. */
import { t } from "../../i18n/index.ts";
import { deskPage, isTalk, isWeb, snapshotOf, thingAt, thingPages, thingPlace, type AppState } from "../../modules.ts";
import { hostOf } from "../note/widgets/where.ts";
import { lazyPage } from "../../shell/lazyPage.tsx";
import { modulePage } from "../../shell/page.ts";
import { savedLinks } from "../note/page.tsx";
import { keptBeside, keptInUse, keptTalkAbout, webThing } from "./onDesk.ts";
import { hasPanes, paneId } from "./webPanes.ts";

// The Goals mode shares the notes' editor; it loads when the mode is first opened.
const Goals = lazyPage(() => import("./Goals.tsx").then((module) => module.Goals));

/** A question carries at most 300 characters of what the page shows (core `viewContext`); the user's own sentence
 * about a thing may be longer. */
const clip = (line: string, most = 280) => (line.length > most ? `${line.slice(0, most - 1)}…` : line);

/** What is on a thing's desk at an address (modules.ts `thingAt`), and with the desk's conversation in use, what that
 * conversation was asked about (§16.17 6): a page of it is the page a question there is about, as it would be under
 * that page's own sheet; a web page, as under its sheet, is said in the line. On the overview and in the main thread it is
 * the cover (desk.md §17.3). */
function deskAt(state: AppState, item: string | null) {
  const at = thingAt(state, item);
  if (!at || !thingPlace(item).talk) return { at, about: null };
  const about = keptTalkAbout(at.goal.id);
  if (!about || isWeb(about) || isTalk(about)) return { at, about };
  const title = snapshotOf(state, "note")?.pages.find((one) => one.id === about)?.title ?? about.slice(about.lastIndexOf("/") + 1);
  return { at: { goal: at.goal, page: { id: about, title } }, about };
}

/** The web page a question there is about: the one in use (D4), or the one the conversation in use was asked about. */
const webAsked = (item: string | null, about: string | null): string | undefined => thingPlace(item).web ?? (about && isWeb(about) ? about : undefined);

/** The web pages a question there finds in sight (desk.md §17.5): the one it is about, which Zirma may read where the user
 * lets it, and the one out beside what is in use. */
function panesAt(state: AppState, item: string | null) {
  const { at, about } = deskAt(state, item);
  if (!at || !hasPanes) return undefined;
  const place = thingPlace(item), web = webAsked(item, about), asked = web && webThing(web);
  const used = place.web ? webThing(place.web) : place.talk ?? deskPage(at.goal, place);
  // What is kept of the desk is of another view than the address for a moment, as it is gone to.
  const other = used !== null && keptInUse(at.goal.id) === used ? keptBeside(at.goal.id) : null;
  const beside = other && isWeb(other) && other !== asked ? other : undefined;
  const pane = (thing: string) => paneId(at.goal.id, thing);
  return asked || beside ? { ...(asked ? { asked: pane(asked) } : {}), ...(beside ? { beside: pane(beside) } : {}) } : undefined;
}

export const goalPages = [
  modulePage("goal", {
    // The third workspace (docs/design/workbench.md §3): the folders, and each folder open with its own side (its
    // pages) and its own top. Only an open folder draws the side column.
    // Zirma is at the desk (§16.6; D1): the bar is under the page, and a question says which thing's desk it is asked
    // from and which page is in use in the middle (D2: the address names it; a second one beside it is said in the
    // line). That page is a page of the notes (`things`), as it is on the notes' page.
    key: "goal.home", get title() { return t("page.goals"); }, icon: "scope", k: "violet", group: "goals", bare: true, ask: true, side: true, things: "note",
    summary: (snapshot, state, item) => {
      const { at, about } = deskAt(state, item ?? null);
      if (at) {
        const named = at.goal.sentence ? t("goals.sum.at", { name: at.goal.name, sentence: at.goal.sentence }) : at.goal.name;
        // A web page asked about is said here: `open` is then the goal's own file, and the page itself is its pane's.
        const web = webAsked(item ?? null, about);
        const line = web ? t("goals.sum.web", { line: named, site: hostOf(web) }) : named;
        // Two things out side by side (D2): the one in use is `open`; the one beside it is named here.
        const used = web ?? at.page?.id;
        const other = used && keptInUse(at.goal.id) === used ? keptBeside(at.goal.id) : null;
        const title = !other ? null : isWeb(other) ? hostOf(other) : snapshotOf(state, "note")?.pages.find((one) => one.id === other)?.title ?? other.slice(other.lastIndexOf("/") + 1);
        return clip(title ? t("goals.sum.beside", { line, title }) : line);
      }
      const n = snapshot?.goals.length ?? 0;
      return n ? t("goals.sum", { n }) : t("goals.sum.none");
    },
    open: (_snapshot, item, state) => deskAt(state, item).at?.page ?? undefined,
    panes: panesAt,
    // An open folder shows the notes' own page inside it, so it is handed what that page is.
    render: ({ snapshot, refresh, item, go, side, bar, head, state, areas, line, chat }) => (
      <Goals snapshot={snapshot} refresh={refresh} notes={snapshotOf(state, "note")} things={thingPages(state)} modules={state.modules} areas={areas} item={item} go={go} side={side} bar={bar} head={head} talk={chat}
        todos={snapshotOf(state, "todo")?.todos} savedLinks={savedLinks(snapshotOf(state, "link"))} runs={state.runs} conversations={state.conversations} receipts={state.receipts} proposals={state.proposals} line={line} />
    ),
  }),
];
