/** Goals in the workspace: how its view is named, summed up in a line, and drawn. */
import { t } from "../../i18n/index.ts";
import { snapshotOf, thingPages } from "../../modules.ts";
import { lazyPage } from "../../shell/lazyPage.tsx";
import { modulePage } from "../../shell/page.ts";
import { savedLinks } from "../note/page.tsx";
import { registerWidget } from "../note/widgets/kinds.ts";

// The Goals mode shares the notes' editor; it loads when the mode is first opened.
const Goals = lazyPage(() => import("./Goals.tsx").then((module) => module.Goals));

// A goal's to-dos are a component of its bench (docs/design/workbench.md §5.2), drawn by the notes' editor wherever
// the bench's page is open, the notes page included; its code loads the first time one is drawn.
registerWidget("todos", { icon: "todo", name: "bench.todos", body: lazyPage(() => import("./BenchTodos.tsx").then((module) => module.BenchTodos)) });

export const goalPages = [
  modulePage("goal", {
    // The third workspace (docs/design/workbench.md §3): the folders, and each folder open with its own side (its
    // pages) and its own top, so the page is bare and brings its side column. The folders themselves (nothing named
    // in the address, or the card for a new one) are a desk with the whole window to itself: no sidebar.
    key: "goal.home", get title() { return t("page.goals"); }, icon: "scope", k: "violet", group: "goals", bare: true, side: true,
    whole: (item) => !item || item === "new",
    summary: (snapshot) => {
      const n = snapshot?.goals.length ?? 0;
      return n ? t("goals.sum", { n }) : t("goals.sum.none");
    },
    // An open folder shows the notes' own page inside it, so it is handed what that page is.
    render: ({ snapshot, item, go, side, state, areas }) => (
      <Goals snapshot={snapshot} notes={snapshotOf(state, "note")} things={thingPages(state)} modules={state.modules} areas={areas} item={item} go={go} side={side}
        todos={snapshotOf(state, "todo")?.todos} savedLinks={savedLinks(snapshotOf(state, "link"))} runs={state.runs} receipts={state.receipts} proposals={state.proposals} />
    ),
  }),
];
