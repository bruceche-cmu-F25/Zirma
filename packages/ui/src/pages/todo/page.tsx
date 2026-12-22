/** The todo list in the workspace: how its view is named, summed up in a line, and drawn. */
import type { TodoSnapshot } from "@zirma/module-todo/types";
import { t } from "../../i18n/index.ts";
import { snapshotOf } from "../../modules.ts";
import { modulePage } from "../../shell/page.ts";
import { Todos } from "./Todos.tsx";

/** Counts the todo page and its lines share. A range running today counts as due today. */
function todoCounts(snapshot: TodoSnapshot | undefined) {
  const { todos = [], today = "" } = snapshot ?? {};
  // Zirma's suggestions are not todos until the user keeps them.
  const open = todos.filter((todo) => !todo.done && !todo.suggested);
  const runsToday = (todo: (typeof open)[number]) => !!todo.due && (todo.due === today || (!!todo.startDate && todo.startDate <= today && todo.due >= today));
  return {
    open: open.length,
    late: open.filter((todo) => !!todo.due && todo.due < today && !runsToday(todo)).length,
    today: open.filter(runsToday).length,
  };
}

export const todoPages = [
  modulePage("todo", {
    key: "todo.list", get title() { return t("page.todos"); }, icon: "todo", k: "blue", group: "work",
    badge: (snapshot) => snapshot?.todos.filter((todo) => !todo.done && !todo.suggested).length,
    summary: (snapshot) => {
      const { open, late } = todoCounts(snapshot);
      return open ? t("page.todos.open", { n: open }) + (late ? t("page.todos.late", { n: late }) : "") : t("page.todos.allDone");
    },
    headline: (snapshot) => {
      const { open, late, today } = todoCounts(snapshot);
      if (late) return today ? t("head.todos.late", { late, today }) : t("head.todos.lateOnly", { late });
      if (today) return t("head.todos.today", { today });
      return open ? t("head.todos.open", { n: open }) : t("head.todos.clear");
    },
    hint: () => ["line.todos.job", "line.todos.rest"],
    // Two to put down as they stand (the page takes them, useSaid.ts), then one for Zirma: the overdue ones, or else
    // which comes first.
    suggestions: (snapshot) => ["sug.todo.add", "sug.todos.brunch", todoCounts(snapshot).late ? "sug.todos.late" : "sug.todos.first"],
    render: ({ snapshot, fresh, areas, state, line, go }) => <Todos snapshot={snapshot!} fresh={fresh} areas={areas} automations={state.automations} calendar={snapshotOf(state, "calendar")}
      talk={{ runs: state.runs, proposals: state.proposals ?? [], receipts: state.receipts }} line={line} go={go} />,
  }),
];
