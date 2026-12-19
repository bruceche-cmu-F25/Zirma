/** Where a link or a conversation is used in the notes (docs/design/notes-links-chats.md §6): one quiet line, 「用在
 * Kafka · 分布式系统」, each name opening that page. The same line under an open link and at the head of a
 * conversation. Asked of the notes when it is shown, and again when `again` changes; nothing is drawn while no page
 * uses it. If the notes cannot say, the line is left out: it helps when it is there and takes nothing away when not. */
import { Fragment, useEffect, useState } from "react";
import { useClient } from "../client.tsx";
import { quietly } from "../failure.ts";
import { t } from "../i18n/index.ts";
import { Icon } from "./icons.tsx";
import "./used-in.css";

export interface UsedPage { id: string; title: string }

/** The pages that use `address` (a web address, or a conversation's zirma://chat/<id>); none while there is none. */
export function useUsedIn(address: string | null, again?: unknown): UsedPage[] {
  const api = useClient();
  const [found, setFound] = useState<{ address: string; pages: UsedPage[] } | null>(null);
  useEffect(() => {
    if (!address) return;
    let live = true;
    void quietly(api.query<Record<string, UsedPage[]>>("note.used", { addresses: [address] })
      .then((used) => { if (live) setFound({ address, pages: used[address] ?? [] }); }), "best-effort");
    return () => { live = false; };
  }, [api, address, again]);
  return found?.address === address ? found.pages : [];
}

export function UsedIn({ pages, onOpen }: { pages: readonly UsedPage[]; onOpen(id: string): void }) {
  if (!pages.length) return null;
  return (
    <p className="used-in">
      <Icon name="write" />
      <span className="used-in-label">{t("used.in")}</span>
      {pages.map((page, i) => (
        <Fragment key={page.id}>
          {i > 0 && <span className="used-in-sep" aria-hidden="true">·</span>}
          <button type="button" className="used-in-page" title={t("used.open", { title: page.title })} onClick={() => onOpen(page.id)}>{page.title}</button>
        </Fragment>
      ))}
    </p>
  );
}
