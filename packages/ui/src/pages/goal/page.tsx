/** Goals in the workspace: how its view is named, summed up in a line, and drawn. */
import { t } from "../../i18n/index.ts";
import { snapshotOf } from "../../modules.ts";
import { lazyPage } from "../../shell/lazyPage.tsx";
import { modulePage } from "../../shell/page.ts";

// The Goals mode shares the notes' editor; it loads when the mode is first opened.
const Goals = lazyPage(() => import("./Goals.tsx").then((module) => module.Goals));

export const goalPages = [
  modulePage("goal", {
    // The third workspace (docs/design/goals.md 4.13): its own sidebar (which goal, its pages, the steps at hand), and
    // its own top (the goal's one line), so the page is bare and brings its side column.
    key: "goal.home", get title() { return t("page.goals"); }, icon: "scope", k: "violet", group: "goals", bare: true, side: true,
    summary: (snapshot) => {
      const n = snapshot?.goals.length ?? 0;
      return n ? t("goals.sum", { n }) : t("goals.sum.none");
    },
    render: ({ snapshot, item, go, side, state }) => <Goals snapshot={snapshot} notes={snapshotOf(state, "note")} item={item} go={go} side={side} />,
  }),
];
