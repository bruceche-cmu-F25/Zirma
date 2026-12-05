/** Notes in the workspace: how its view is named, summed up in a line, and drawn. */
import { t } from "../../i18n/index.ts";
import { snapshotOf } from "../../modules.ts";
import { lazyPage } from "../../shell/lazyPage.tsx";
import { modulePage } from "../../shell/page.ts";

// The notes page brings its editor (ProseMirror); it loads when notes are first opened.
const Notes = lazyPage(() => import("./Notes.tsx").then((module) => module.Notes));
// Its part of Settings (the 笔记 tab), loaded when that tab is first opened.
const NotesFolder = lazyPage(() => import("./NotesFolder.tsx").then((module) => module.NotesFolder));

export const notePages = [
  modulePage("note", {
    key: "note.list", get title() { return t("page.notes"); }, icon: "write", k: "yellow", group: "modules", bare: true, ask: true, side: true,
    // Files still in a queue to be explained, and files whose result waits for a look: seen from any page.
    badge: (snapshot) => {
      const left = (snapshot?.batches ?? []).flatMap((batch) => batch.items ?? []).filter((item) => item.status === "waiting" || item.status === "working" || item.status === "held").length;
      return left || undefined;
    },
    summary: (snapshot) => {
      const pages = snapshot?.pages.filter((page) => page.file) ?? [];
      return pages.length ? t("notes.sum", { n: pages.length }) : t("notes.sum.none");
    },
    // The item may end in `#<a to-do on the page>`.
    open: (snapshot, item) => {
      const id = item?.split("#")[0];
      const page = id ? snapshot?.pages.find((one) => one.id === id && one.file) : undefined;
      return page && { id: page.id, title: page.title };
    },
    render: ({ snapshot, item, go, side, state, line }) => <Notes snapshot={snapshot} item={item} go={go} side={side} todos={snapshotOf(state, "todo")?.todos} runs={state.runs} receipts={state.receipts} proposals={state.proposals} line={line} />,
    settings: ({ state, local }) => <NotesFolder state={state} local={local} />,
  }),
];
