/** 「从链接里选」 (docs/design/links-notes.md §2): the links saved in Links, the latest first, to put some in the page
 * (PickCard.tsx). 「放进来」 puts the chosen ones where the cursor was, a web page as its card and a video as its cover,
 * as if each address had been pasted on a line of its own. Nothing more happens: Zirma writes from one when its
 * square is pressed.
 *
 * The links come from the Links module's snapshot, handed in by the notes page (page.tsx), as the notes page is
 * handed the todos: the notes know nothing else of Links. */
import { useMemo } from "react";
import { t } from "../../i18n/index.ts";
import { PickCard } from "./PickCard.tsx";
import { linkMatches, type PickLink } from "./pickLinks.ts";

export type { PickLink };

export function LinkPick({ links, title, put, onPut, onClose }: {
  links: readonly PickLink[];
  /** What the card is called: 「从链接里选」 into a page, 「从链接导入」 as pages of their own. */
  title?: string;
  /** What the button that hands them over says: 「放进来」 into a page, 「带上」 for a message. */
  put?: string;
  /** The chosen links, in the order they were chosen. */
  onPut(chosen: readonly PickLink[]): void;
  onClose(): void;
}) {
  const latest = useMemo(() => [...links].sort((a, b) => b.savedAt.localeCompare(a.savedAt)), [links]);
  return (
    <PickCard items={latest} matches={linkMatches} onPut={onPut} onClose={onClose}
      row={(link) => ({ icon: link.video ? "video" : "globe", title: link.title, sub: [link.site, link.topic].filter(Boolean).join(" · ") })}
      words={{ title: title ?? t("notes.links.title"), find: t("notes.links.find"), none: t("notes.links.none"), chosen: (n) => t("notes.links.chosen", { n }), ...(put ? { put } : {}) }} />
  );
}
