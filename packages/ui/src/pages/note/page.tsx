/** Notes in the workspace: how its view is named, summed up in a line, and drawn. */
import { t } from "../../i18n/index.ts";
import { snapshotOf, thingOf, thingPages } from "../../modules.ts";
import { lazyPage } from "../../shell/lazyPage.tsx";
import { modulePage } from "../../shell/page.ts";
import type { PickLink } from "./pickLinks.ts";

// The notes page brings its editor (ProseMirror); it loads when notes are first opened.
const Notes = lazyPage(() => import("./Notes.tsx").then((module) => module.Notes));
/** The long-term things a page can be put into: the ones being worked on, each by its folder (the goals say which in
 * their snapshot). One list per snapshot. */
const listedThings = new WeakMap<object, ReadonlyArray<{ id: string; name: string; folder: string }>>();
function thingsOf(goals: ReturnType<typeof snapshotOf<"goal">>) {
  if (!goals) return undefined;
  let list = listedThings.get(goals);
  if (!list) {
    list = goals.goals.filter((goal) => goal.state === "active").map((goal) => ({ id: goal.id, name: goal.name, folder: goal.folder }));
    listedThings.set(goals, list);
  }
  return list;
}

// Its part of Settings (the 笔记 tab), loaded when that tab is first opened.
const NotesFolder = lazyPage(() => import("./NotesFolder.tsx").then((module) => module.NotesFolder));

/** The links saved in Links as 「从链接里选」 lists them (docs/design/links-notes.md §2): only what it needs, read from
 * the Links snapshot the workspace already holds, as the todos are; one list per snapshot. Undefined without Links. */
const linksOf = new WeakMap<object, readonly PickLink[]>();
export function savedLinks(links: ReturnType<typeof snapshotOf<"link">>): readonly PickLink[] | undefined {
  if (!links) return undefined;
  let list = linksOf.get(links);
  if (!list) {
    const topics = new Map(links.topics.map((topic) => [topic.id, topic.name]));
    list = links.clips.map((clip) => ({ id: clip.id, url: clip.url, title: clip.title, site: clip.site, video: clip.type === "video", savedAt: clip.savedAt, ...(clip.topicId && topics.has(clip.topicId) ? { topic: topics.get(clip.topicId)! } : {}) }));
    linksOf.set(links, list);
  }
  return list;
}

/** The page an address names, if it is one of the notes: the item may end in `#<a to-do on the page>`. */
function pageAt(snapshot: ReturnType<typeof snapshotOf<"note">>, item: string | null | undefined) {
  const id = item?.split("#")[0];
  return id ? snapshot?.pages.find((one) => one.id === id && one.file) : undefined;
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
      // A long-term thing's pages are counted on that thing, not here.
      const { hidden } = thingPages(state);
      const pages = snapshot?.pages.filter((page) => page.file && !hidden.has(page.id)) ?? [];
      return pages.length ? t("notes.sum", { n: pages.length }) : t("notes.sum.none");
    },
    open: (snapshot, item) => {
      const page = pageAt(snapshot, item);
      return page && { id: page.id, title: page.title };
    },
    // With a page open, tidying it is what Zirma is for here (one-line.md 7.2); without one, the line finds a page.
    // Tidying is first among the sayings until the page has a button of its own for it (7.6, D3).
    hint: (snapshot, _state, item) => pageAt(snapshot, item) ? ["line.notes.job", "line.notes.rest"] : undefined,
    suggestions: (snapshot, _state, item) => pageAt(snapshot, item) ? ["sug.notes.tidy", "sug.notes.points", "sug.notes.about"] : [],
    render: ({ snapshot, item, go, side, head, state, line }) => <Notes snapshot={snapshot} item={item} go={go} side={side} head={head} todos={snapshotOf(state, "todo")?.todos} savedLinks={savedLinks(snapshotOf(state, "link"))} hidden={thingPages(state).hidden} covers={thingPages(state).covers} things={thingsOf(snapshotOf(state, "goal"))}
      thingOf={(page) => { const thing = thingOf(state, page); return thing && { name: thing.name, open: () => go("goal.home", thing.item) }; }} runs={state.runs} receipts={state.receipts} proposals={state.proposals} line={line} conversations={state.conversations} />,
    settings: ({ state, local }) => <NotesFolder state={state} local={local} />,
  }),
];
