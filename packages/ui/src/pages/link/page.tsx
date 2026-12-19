/** Links in the workspace: how its view is named, summed up in a line, and drawn. */
import { t } from "../../i18n/index.ts";
import { modulePage } from "../../shell/page.ts";
import { Links } from "./Links.tsx";

export const linkPages = [
  modulePage("link", {
    key: "link.list", get title() { return t("page.links"); }, icon: "link", k: "pink", group: "modules", side: true,
    summary: (snapshot) => {
      const clips = snapshot?.clips ?? [];
      return clips.length ? t("links.sum", { n: clips.length, unread: clips.filter((clip) => clip.state === "unread").length }) : t("links.sum.none");
    },
    headline: (snapshot) => {
      const clips = snapshot?.clips ?? [];
      const unread = clips.filter((clip) => clip.state === "unread").length;
      return unread ? t("head.links.unread", { n: unread }) : t("head.links.clear");
    },
    render: ({ snapshot, fresh, areas, item, onItem, side, go }) => <Links snapshot={snapshot} fresh={fresh} areas={areas} focus={item} onFocused={onItem} side={side} onOpenPage={(id) => go("note.list", id)} />,
  }),
];
