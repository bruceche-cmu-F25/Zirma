/** The conversations that began on the thing open on the page (docs/design/notes-agent.md §3.1), and which of them the
 * panel holds when the page opens: the page's latest, while its last word is under two hours old; otherwise a new
 * one, with the latest offered. Any module's page with a thing open (ViewContext.open) has them; the core records
 * which conversation was asked from which page (core/src/refs.ts). */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Conversation, ThingConversation, ViewContext } from "@zirma/protocol";
import { useClient } from "../client.tsx";
import { quietly } from "../failure.ts";
import { PAGE_CONTINUE_MS } from "../shell/ask.ts";
import type { PageTalks } from "../shell/pageTalks.ts";

/** The panel keeps a conversation that is in the middle of something when another page opens: it was just being
 * talked in (a page Zirma made from it opens, the user looks at the next page and asks on). */
const STAYS_MS = 2 * 60_000;

/** The module and id of the thing open on the page, as the core names it (`note` and the page's path): the module
 * the page says its things are of, else the page's own (core refs.ts). */
function thingOf(context: ViewContext | undefined): { module: string; id: string } | null {
  if (!context?.open) return null;
  const module = context.things ?? context.view.slice(0, context.view.indexOf("."));
  return module ? { module, id: context.open.id } : null;
}

export function usePageTalks({ context, conversations, selected, select, open, isScoped, justAsked }: {
  context: ViewContext | undefined;
  conversations: readonly Conversation[];
  selected: string | null;
  /** Holds a conversation in the panel without opening it (null: a new one). */
  select(id: string | null): void;
  /** Opens a conversation in the panel. */
  open(id: string): void;
  /** A conversation about some pages the user chose (规整): it is gone on with only on purpose. */
  isScoped(id: string): boolean;
  /** The conversation this window's last question went to: it may be held before the list of conversations has it. */
  justAsked(id: string): boolean;
}): PageTalks {
  const api = useClient();
  const thing = thingOf(context);
  const key = thing ? `${thing.module}:${thing.id}` : null;
  // Read again when a conversation starts, ends or says something: one of them may be this page's.
  const newest = conversations.reduce((latest, one) => (one.updatedAt > latest ? one.updatedAt : latest), "");
  const [found, setFound] = useState<{ key: string; list: ThingConversation[] } | null>(null);
  const module = thing?.module, id = thing?.id;
  useEffect(() => {
    if (!module || !id || !key) return;
    let current = true;
    void quietly(api.refs(module, id).then(({ conversations: list }) => { if (current) setFound({ key, list }); }), "best-effort");
    return () => { current = false; };
  }, [api, module, id, key, newest, conversations.length]);

  // Titles and times as the conversation list has them now; archived ones are not in it.
  const list = useMemo(() => {
    if (!found || found.key !== key) return [];
    const byId = new Map(conversations.map((one) => [one.id, one]));
    return found.list.flatMap((one) => {
      const live = byId.get(one.id);
      return live ? [{ ...one, title: live.title, updatedAt: live.updatedAt }] : [];
    }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [found, key, conversations]);
  // The one a question on the page goes on with: the newest begun here (the list has only those). One about pages the
  // user chose (规整) is gone on with only on purpose.
  const latest = list.find((one) => !isScoped(one.id)) ?? null;

  // Once each time a page opens, when its conversations are known.
  const decided = useRef<string | null>(null);
  const loaded = !!found && found.key === key;
  useEffect(() => {
    if (!key) { decided.current = null; return; }
    if (!loaded || decided.current === key) return;
    decided.current = key;
    const now = Date.now();
    const held = selected ? conversations.find((one) => one.id === selected) : undefined;
    // A question asked here in the moment before the page's conversations were read: its conversation is held and
    // is this page's, though no list has it yet. Letting go of it would take its answer out of the bar.
    if (selected && !held && justAsked(selected)) return;
    if (held && (held.busy > 0 || held.attention > 0 || isScoped(held.id) || list.some((one) => one.id === held.id) || now - Date.parse(held.updatedAt) < STAYS_MS)) return;
    const next = latest && now - Date.parse(latest.updatedAt) < PAGE_CONTINUE_MS ? latest.id : null;
    if (next !== selected) select(next);
  }, [key, loaded, list, latest, selected, conversations, select, isScoped, justAsked]);

  const fresh = useCallback(() => { select(null); }, [select]);
  const current = selected && list.some((one) => one.id === selected) ? selected : null;
  return useMemo(() => ({ list, current, last: !selected ? latest : null, open, fresh }), [list, current, selected, latest, open, fresh]);
}
