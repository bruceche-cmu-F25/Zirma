/** Which part of the mailbox is on screen, and which message or draft is open in it. */
import { useEffect, useRef, useState } from "react";
import type { MailMessage, MailSnapshot } from "@zirma/module-mail/types";
import type { PageLine } from "../../shell/about.ts";
import { categoryFor, isFavorite, matchesFilter, messageKey, type CategoryFilter, type Filter } from "./model.ts";

export interface MailView {
  filter: Filter;
  /** The category in force: the one chosen, or the view's own (model.ts `categoryFor`). */
  category: CategoryFilter;
  /** `<account>|<id>` for a message; `d:<draft key>` for a draft with no message here (`d:new` while one is written). */
  picked: string | null;
  pick(key: string | null): void;
  /** Closes `key` if it is still the one open. */
  unpick(key: string): void;
  chooseView(view: Filter): void;
  chooseCategory(category: CategoryFilter): void;
  /** The mailboxes to choose among, each with what it is called: those that can be read, when there are two or more
   * (docs/design/mail-accounts.md §4.1). With one mailbox there is nothing to choose and this is empty. */
  mailboxes: ReadonlyArray<{ account: string; name: string }>;
  /** The only mailbox looked at, by its address; null is all of them. */
  mailbox: string | null;
  chooseMailbox(account: string | null): void;
  /** What to call the mailbox a listed message is in: every mailbox's name while several are listed together, none
   * while every row would say the same. */
  tags: ReadonlyMap<string, string>;
  /** Goes to the drafts and opens one of them. */
  showDraft(key: string): void;
  /** The messages of the view on screen, and the one open among all that are here. */
  shown: MailMessage[];
  open: MailMessage | undefined;
  /** How many messages a view holds, under the category and the mailbox chosen. */
  countOf(view: Filter): number;
}

export function useMailView({ snapshot, line, focus, onFocused }: {
  snapshot: MailSnapshot | undefined;
  line: PageLine;
  /** A letter to open (`<account>|<id>`), asked for from another page. */
  focus?: string | null;
  onFocused?(): void;
}): MailView {
  const [filter, setFilter] = useState<Filter>("inbox");
  const [category, setCategory] = useState<CategoryFilter | null>(null);
  const [chosenMailbox, setMailbox] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const messages = snapshot?.messages ?? [];
  const readable = (snapshot?.sources ?? []).filter((source) => source.canRead);
  const mailboxes = readable.length > 1 ? readable.map((source) => ({ account: source.account, name: source.name ?? source.account })) : [];
  // A mailbox that is no longer here (disconnected, or the last but one) is not looked at alone.
  const mailbox = mailboxes.some((box) => box.account === chosenMailbox) ? chosenMailbox : null;

  // A letter opened in Unread stays listed there, read, until the view changes or the page is left (it unmounts).
  useEffect(() => {
    if (filter !== "unread" || !picked || picked.startsWith("d:")) return;
    setOpened((keys) => keys.has(picked) ? keys : new Set(keys).add(picked));
  }, [filter, picked]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the page is asked to show a letter
  useEffect(() => {
    if (!focus) return;
    const asked = messages.find((message) => messageKey(message) === focus);
    if (asked) {
      if (!matchesFilter(asked, filter, category)) {
        const view = asked.inInbox !== false ? "inbox" : isFavorite(asked) ? "favorites" : "important";
        setFilter(view);
        setCategory(asked.inInbox !== false ? asked.category : "all");
      }
      if (mailbox && asked.account !== mailbox) setMailbox(null);
      setPicked(messageKey(asked));
    }
    onFocused?.();
  }, [focus]);

  const open = messages.find((message) => messageKey(message) === picked);
  // Keep a retained favorite open in Favorites. A refreshed inbox should close a message
  // that has left it, even if another device archived it while this reader was open.
  useEffect(() => {
    if (!snapshot || !picked || picked.startsWith("d:")) return;
    if (!open || (open.inInbox === false && (filter === "inbox" || filter === "unread"))) {
      setPicked((current) => current === picked ? null : current);
    }
  }, [snapshot, picked, open, filter]);

  // Another mail, or none: the words in the bar were about the one before.
  const lineNow = useRef(line);
  lineNow.current = line;
  useEffect(() => {
    const about = lineNow.current.about;
    if (about?.startsWith("mail:") && about !== "mail:compose") lineNow.current.attach(null);
  }, [picked]);

  return {
    filter, category: categoryFor(filter, category), picked,
    pick: setPicked,
    unpick: (key) => setPicked((current) => current === key ? null : current),
    chooseView: (view) => { setFilter(view); setPicked(null); setOpened(new Set()); },
    chooseCategory: (next) => { setCategory(next); setPicked(null); setOpened(new Set()); },
    mailboxes, mailbox,
    chooseMailbox: (next) => { setMailbox(next); setPicked(null); setOpened(new Set()); },
    tags: new Map(mailbox ? [] : mailboxes.map((box) => [box.account, box.name])),
    showDraft: (key) => { setFilter("drafts"); setPicked(`d:${key}`); },
    shown: messages.filter((message) => matchesFilter(message, filter, category, opened, mailbox)),
    open,
    countOf: (view) => messages.filter((message) => matchesFilter(message, view, category, undefined, mailbox)).length,
  };
}
