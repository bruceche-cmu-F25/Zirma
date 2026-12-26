/** Goals in the workspace: how its view is named, summed up in a line, and drawn. */
import { t } from "../../i18n/index.ts";
import { pageAt, isChat, isWeb, snapshotOf, goalAt, pagesOfGoals, goalPlace, type AppState } from "../../modules.ts";
import { hostOf } from "../note/widgets/where.ts";
import { lazyPage } from "../../shell/lazyPage.tsx";
import { modulePage } from "../../shell/page.ts";
import { savedLinks } from "../note/page.tsx";
import { storedBeside, storedInUse, storedChatAbout, webItem } from "./middle.ts";
import { hasPanes, paneId } from "./webPanes.ts";

// The Goals mode shares the notes' editor; it loads when the mode is first opened.
const Goals = lazyPage(() => import("./Goals.tsx").then((module) => module.Goals));

/** A question carries at most 300 characters of what the page shows (core `viewContext`); the user's own sentence
 * about a goal may be longer. */
const clip = (line: string, most = 280) => (line.length > most ? `${line.slice(0, most - 1)}…` : line);

/** What a question at an address is asked about (modules.ts `goalAt`), and with a conversation of the goal's in use, what
 * that conversation was asked about (desk.md §17.4): a page of it is the page a question there is about, as it would be under
 * that page's own sheet; a web page, as under its sheet, is said in the line. On the overview and in the main thread it is
 * the overview (desk.md §17.3). */
function askedAt(state: AppState, address: string | null) {
  const at = goalAt(state, address);
  if (!at || !goalPlace(address).chat) return { at, about: null };
  const about = storedChatAbout(at.goal.id);
  if (!about || isWeb(about) || isChat(about)) return { at, about };
  const title = snapshotOf(state, "note")?.pages.find((one) => one.id === about)?.title ?? about.slice(about.lastIndexOf("/") + 1);
  return { at: { goal: at.goal, page: { id: about, title } }, about };
}

/** The web page a question there is about: the one in use (D4), or the one the conversation in use was asked about. */
const webAsked = (address: string | null, about: string | null): string | undefined => goalPlace(address).web ?? (about && isWeb(about) ? about : undefined);

/** The web pages a question there finds in sight (desk.md §17.5): the one it is about, which Zirma may read where the user
 * lets it, and the one out beside what is in use. */
function panesAt(state: AppState, address: string | null) {
  const { at, about } = askedAt(state, address);
  if (!at || !hasPanes) return undefined;
  const place = goalPlace(address), web = webAsked(address, about), asked = web && webItem(web);
  const used = place.web ? webItem(place.web) : place.chat ?? pageAt(at.goal, place);
  // What is stored of the middle is of another view than the address for a moment, as it is gone to.
  const other = used !== null && storedInUse(at.goal.id) === used ? storedBeside(at.goal.id) : null;
  const beside = other && isWeb(other) && other !== asked ? other : undefined;
  const pane = (item: string) => paneId(at.goal.id, item);
  return asked || beside ? { ...(asked ? { asked: pane(asked) } : {}), ...(beside ? { beside: pane(beside) } : {}) } : undefined;
}

export const goalPages = [
  modulePage("goal", {
    // The third workspace (docs/design/desk.md §17.1): the folders, and each folder open with its own side (its
    // pages) and its own top. Only an open folder draws the side column.
    // Zirma is asked from the goal: the bar is under the page, and a question says which goal it is asked from and
    // which page is in use in the middle (the address names it; a second one beside it is said in the line). That page
    // is a page of the notes (`things`), as it is on the notes' page.
    key: "goal.home", get title() { return t("page.goals"); }, icon: "scope", k: "violet", group: "goals", bare: true, ask: true, side: true, things: "note",
    summary: (snapshot, state, address) => {
      const { at, about } = askedAt(state, address ?? null);
      if (at) {
        const named = at.goal.sentence ? t("goals.sum.at", { name: at.goal.name, sentence: at.goal.sentence }) : at.goal.name;
        // A web page asked about is said here: `open` is then the goal's own file, and the page itself is its pane's.
        const web = webAsked(address ?? null, about);
        const line = web ? t("goals.sum.web", { line: named, site: hostOf(web) }) : named;
        // Two items out side by side: the one in use is `open`; the one beside it is named here.
        const used = web ?? at.page?.id;
        const other = used && storedInUse(at.goal.id) === used ? storedBeside(at.goal.id) : null;
        const title = !other ? null : isWeb(other) ? hostOf(other) : snapshotOf(state, "note")?.pages.find((one) => one.id === other)?.title ?? other.slice(other.lastIndexOf("/") + 1);
        return clip(title ? t("goals.sum.beside", { line, title }) : line);
      }
      const n = snapshot?.goals.length ?? 0;
      return n ? t("goals.sum", { n }) : t("goals.sum.none");
    },
    open: (_snapshot, address, state) => askedAt(state, address).at?.page ?? undefined,
    panes: panesAt,
    // An open folder shows the notes' own page inside it, so it is handed what that page is.
    render: ({ snapshot, refresh, item, go, side, bar, head, state, areas, line, chat }) => (
      <Goals snapshot={snapshot} refresh={refresh} notes={snapshotOf(state, "note")} goalPages={pagesOfGoals(state)} modules={state.modules} areas={areas} address={item} go={go} side={side} bar={bar} head={head} chat={chat}
        todos={snapshotOf(state, "todo")?.todos} savedLinks={savedLinks(snapshotOf(state, "link"))} runs={state.runs} conversations={state.conversations} receipts={state.receipts} proposals={state.proposals} line={line} />
    ),
  }),
];
