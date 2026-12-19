/** 「从链接里选」 for a message (docs/design/notes-links-chats.md §6): the port the inputs bring links by
 * (shell/bringLinks.ts), and the card they are chosen on. It is the card the notes put links in a page with
 * (LinkPick.tsx), saying 「带上」, so it lives beside it, read from the Links snapshot the workspace already holds, as
 * the notes' own list is (savedLinks). */
import { useMemo, useRef, useState, type ReactNode } from "react";
import type { LinksSnapshot } from "@zirma/module-links/types";
import { t } from "../../i18n/index.ts";
import type { AskInput, BringLinks, BroughtLink } from "../../shell/bringLinks.ts";
import { LinkPick } from "./LinkPick.tsx";
import { savedLinks } from "./page.tsx";

/** The most links one message brings (core BROUGHT_LINKS). */
export const BRING_MOST = 20;

/** The port, null without Links; and the card while one is being chosen from, to be drawn by the workspace. */
export function useBringLinksPort(snapshot: LinksSnapshot | undefined): { port: BringLinks | null; card: ReactNode } {
  const links = savedLinks(snapshot);
  const [brought, setBrought] = useState<{ where: AskInput; links: readonly BroughtLink[] } | null>(null);
  const [choosing, setChoosing] = useState<AskInput | null>(null);
  const done = useRef<(() => void) | undefined>(undefined);
  const has = !!links;
  const port = useMemo<BringLinks | null>(() => (has ? {
    brought: (where) => (brought?.where === where ? brought.links : []),
    choose: (where, onDone) => { done.current = onDone; setChoosing(where); },
    remove: (url) => setBrought((was) => {
      const left = was?.links.filter((link) => link.url !== url) ?? [];
      return was && left.length ? { ...was, links: left } : null;
    }),
    sent: (where) => setBrought((was) => (was?.where === where ? null : was)),
  } : null), [has, brought]);
  const close = () => { setChoosing(null); const then = done.current; done.current = undefined; then?.(); };
  const card = choosing && links ? (
    <LinkPick links={links} put={t("bring.put")}
      onPut={(chosen) => {
        // Chosen in another input than the ones held: those stay there no longer, as one set shows in one place.
        setBrought((was) => {
          const kept = was?.where === choosing ? was.links : [];
          const more = chosen.map((link): BroughtLink => ({ url: link.url, ...(link.title ? { title: link.title } : {}) })).filter((link) => !kept.some((one) => one.url === link.url));
          return { where: choosing, links: [...kept, ...more].slice(0, BRING_MOST) };
        });
        close();
      }}
      onClose={close} />
  ) : null;
  return { port, card };
}
