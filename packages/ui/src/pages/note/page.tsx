/** Notes in the workspace: how its view is named, summed up in a line, and drawn. */
import { t } from "../../i18n/index.ts";
import { coverPages, snapshotOf } from "../../modules.ts";
import { lazyPage } from "../../shell/lazyPage.tsx";
import { modulePage } from "../../shell/page.ts";
import type { PickLink } from "./pickLinks.ts";

// The notes page brings its editor (ProseMirror); it loads when notes are first opened.
const Notes = lazyPage(() => import("./Notes.tsx").then((module) => module.Notes));
/** The long-term thing whose folder a page is in, with the way to its workbench: the goals keep one folder each
 * (docs/design/workbench.md §3), and say which in their snapshot. */
function deskOf(state: { modules: Record<string, unknown> }, folder: string, go: (page: string, item?: string) => void) {
  const goal = snapshotOf(state, "goal")?.goals.find((one) => one.folder === folder);
  return goal ? { name: goal.name, open: () => go("goal.home", `${goal.id}/desk`) } : null;
}

// Its part of Settings (the 笔记 tab), loaded when that tab is first opened.
const NotesFolder = lazyPage(() => import("./NotesFolder.tsx").then((module) => module.NotesFolder));

/** The links saved in Links as 「从链接里选」 lists them (docs/design/links-notes.md §2): only what it needs, read from
 * the Links snapshot the workspace already holds, as the todos are; one list per snapshot. Undefined without Links. */
const linksOf = new WeakMap<object, readonly PickLink[]>();
function savedLinks(links: ReturnType<typeof snapshotOf<"link">>): readonly PickLink[] | undefined {
  if (!links) return undefined;
  let list = linksOf.get(links);
  if (!list) {
    const topics = new Map(links.topics.map((topic) => [topic.id, topic.name]));
    list = links.clips.map((clip) => ({ id: clip.id, url: clip.url, title: clip.title, site: clip.site, video: clip.type === "video", savedAt: clip.savedAt, ...(clip.topicId && topics.has(clip.topicId) ? { topic: topics.get(clip.topicId)! } : {}) }));
    linksOf.set(links, list);
  }
  return list;
}

export const notePages = [
  modulePage("note", {
    key: "note.list", get title() { return t("page.notes"); }, icon: "write", k: "yellow", group: "modules", bare: true, ask: true, side: true,
    // Files still in a queue to be explained, and files whose result waits for a look: seen from any page.
    badge: (snapshot) => {
      const left = (snapshot?.batches ?? []).flatMap((batch) => batch.items ?? []).filter((item) => item.status === "waiting" || item.status === "working" || item.status === "held").length;
      return left || undefined;
    },
    summary: (snapshot, state) => {
      const covers = coverPages(state);
      const pages = snapshot?.pages.filter((page) => page.file && !covers.has(page.id)) ?? [];
      return pages.length ? t("notes.sum", { n: pages.length }) : t("notes.sum.none");
    },
    // The item may end in `#<a to-do on the page>`.
    open: (snapshot, item) => {
      const id = item?.split("#")[0];
      const page = id ? snapshot?.pages.find((one) => one.id === id && one.file) : undefined;
      return page && { id: page.id, title: page.title };
    },
    render: ({ snapshot, item, go, side, head, state, line }) => <Notes snapshot={snapshot} item={item} go={go} side={side} head={head} todos={snapshotOf(state, "todo")?.todos} savedLinks={savedLinks(snapshotOf(state, "link"))} covers={coverPages(state)} deskOf={(folder) => deskOf(state, folder, go)} runs={state.runs} receipts={state.receipts} proposals={state.proposals} line={line} />,
    settings: ({ state, local }) => <NotesFolder state={state} local={local} />,
  }),
];
