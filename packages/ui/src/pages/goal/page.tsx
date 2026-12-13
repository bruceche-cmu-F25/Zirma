/** Goals in the workspace: how its view is named, summed up in a line, and drawn. */
import { t } from "../../i18n/index.ts";
import { isWeb, snapshotOf, thingAt, thingPages, thingPlace } from "../../modules.ts";
import { hostOf } from "../note/widgets/where.ts";
import { lazyPage } from "../../shell/lazyPage.tsx";
import { modulePage } from "../../shell/page.ts";
import { savedLinks } from "../note/page.tsx";
import { registerWidget } from "../note/widgets/kinds.ts";
import { keptBeside, keptInUse } from "./onDesk.ts";

// The Goals mode shares the notes' editor; it loads when the mode is first opened.
const Goals = lazyPage(() => import("./Goals.tsx").then((module) => module.Goals));

// A goal's to-dos are a component of its bench (docs/design/workbench.md §5.2), drawn by the notes' editor wherever
// the bench's page is open, the notes page included; its code loads the first time one is drawn.
registerWidget("todos", { icon: "todo", name: "bench.todos", body: lazyPage(() => import("./BenchTodos.tsx").then((module) => module.BenchTodos)) });
// So are its links (§16.4): rows of the cover page, each a link saved in Links. A `doors` block, which they took the
// place of, is read as links and no longer offered.
const BenchLinks = lazyPage(() => import("./BenchLinks.tsx").then((module) => module.BenchLinks));
registerWidget("links", { icon: "link", name: "bench.links", body: BenchLinks });
registerWidget("doors", { icon: "link", name: "bench.links", body: BenchLinks, old: true });

/** A question carries at most 300 characters of what the page shows (core `viewContext`); the user's own sentence
 * about a thing may be longer. */
const clip = (line: string, most = 280) => (line.length > most ? `${line.slice(0, most - 1)}…` : line);

export const goalPages = [
  modulePage("goal", {
    // The third workspace (docs/design/workbench.md §3): the folders, and each folder open with its own side (its
    // pages) and its own top, so the page is bare and brings its side column. The folders have one too (§16.14): the
    // things, grouped, and the templates; opening a folder goes into it.
    // Zirma is at the desk (§16.6; D1): the bar is under the page, and a question says which thing's desk it is asked
    // from and which page is in use in the middle (D2: the address names it; a second one beside it is said in the
    // line). That page is a page of the notes (`things`), as it is on the notes' page.
    key: "goal.home", get title() { return t("page.goals"); }, icon: "scope", k: "violet", group: "goals", bare: true, ask: true, side: true, things: "note",
    summary: (snapshot, state, item) => {
      const at = thingAt(state, item ?? null);
      if (at) {
        const named = at.goal.sentence ? t("goals.sum.at", { name: at.goal.name, sentence: at.goal.sentence }) : at.goal.name;
        // A web page in use (D4) is said here: `open` is then the thing's cover, and the page itself is the pane's.
        const web = thingPlace(item ?? null).web;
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
    open: (_snapshot, item, state) => thingAt(state, item)?.page ?? undefined,
    // An open folder shows the notes' own page inside it, so it is handed what that page is.
    render: ({ snapshot, item, go, side, bar, state, areas, line }) => (
      <Goals snapshot={snapshot} notes={snapshotOf(state, "note")} things={thingPages(state)} modules={state.modules} areas={areas} item={item} go={go} side={side} bar={bar}
        todos={snapshotOf(state, "todo")?.todos} savedLinks={savedLinks(snapshotOf(state, "link"))} runs={state.runs} receipts={state.receipts} proposals={state.proposals} line={line} />
    ),
  }),
];
