/** Goals in the workspace: how its view is named, summed up in a line, and drawn. */
import { t } from "../../i18n/index.ts";
import { snapshotOf } from "../../modules.ts";
import { lazyPage } from "../../shell/lazyPage.tsx";
import { modulePage } from "../../shell/page.ts";
import { registerWidget } from "../note/widgets/kinds.ts";

// The Goals mode shares the notes' editor; it loads when the mode is first opened.
const Goals = lazyPage(() => import("./Goals.tsx").then((module) => module.Goals));

// A goal's to-dos are a component of its bench (docs/design/workbench.md §5.2), drawn by the notes' editor wherever
// the bench's page is open, the notes page included; its code loads the first time one is drawn.
registerWidget("todos", { icon: "todo", name: "bench.todos", body: lazyPage(() => import("./BenchTodos.tsx").then((module) => module.BenchTodos)) });

export const goalPages = [
  modulePage("goal", {
    // The third workspace (docs/design/goals.md 4.13): its own sidebar (which goal, its pages, the steps at hand), and
    // its own top (the goal's one line), so the page is bare and brings its side column.
    key: "goal.home", get title() { return t("page.goals"); }, icon: "scope", k: "violet", group: "goals", bare: true, side: true,
    summary: (snapshot) => {
      const n = snapshot?.goals.length ?? 0;
      return n ? t("goals.sum", { n }) : t("goals.sum.none");
    },
    render: ({ snapshot, item, go, side, state, areas }) => <Goals snapshot={snapshot} notes={snapshotOf(state, "note")} modules={state.modules} areas={areas} item={item} go={go} side={side} />,
  }),
];
