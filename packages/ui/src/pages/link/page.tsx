/** Links in the workspace: how its view is named, summed up in a line, and drawn. */
import { t } from "../../i18n/index.ts";
import { modulePage } from "../../shell/page.ts";
import { snapshotOf } from "../../modules.ts";
import { Links } from "./Links.tsx";

export const linkPages = [
  modulePage("link", {
    key: "link.list", get title() { return t("page.links"); }, icon: "link", k: "violet", group: "modules", side: true,
    summary: (snapshot) => {
      const clips = snapshot?.clips ?? [];
      return clips.length ? t("links.sum", { n: clips.length, unread: clips.filter((clip) => clip.state === "unread").length }) : t("links.sum.none");
    },
    headline: (snapshot) => {
      const clips = snapshot?.clips ?? [];
      const unread = clips.filter((clip) => clip.state === "unread").length;
      return unread ? t("head.links.unread", { n: unread }) : t("head.links.clear");
    },
    // A link kept as a note goes to the notes page (links-notes.md §3), when the notes are there.
    render: ({ snapshot, fresh, areas, item, onItem, side, state, go }) => <Links snapshot={snapshot} fresh={fresh} areas={areas} focus={item} onFocused={onItem} side={side}
      toNotes={snapshotOf(state, "note") ? (page) => go("note.list", page) : undefined} />,
  }),
];
