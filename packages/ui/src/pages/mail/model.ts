/** The mail page's words: the views of the mailbox, what a draft is, and how a message is named and dated. No React
 * here; the page (Mail.tsx), its hooks and its parts all read from this. */
import type { Proposal, Run } from "@zirma/protocol";
import type { MailCategory, MailMessage, SendInput } from "@zirma/module-mail/types";
import type { IconName } from "../../shell/icons.tsx";
import type { Picked } from "../../shell/about.ts";
import { intlLocale, type Key } from "../../i18n/index.ts";
export type Filter = "inbox" | "unread" | "favorites" | "important" | "drafts";
export type CategoryFilter = "all" | MailCategory;
export const FILTERS: Array<[Filter, Key]> = [
  ["inbox", "mail.inbox"], ["unread", "mail.unread"],
  ["favorites", "mail.favorites"], ["important", "mail.important"], ["drafts", "mail.drafts"],
];

/** The places in the sidebar (workspace-architecture.md §6, a page's own sidebar). */
export const FILTER_ICONS: Record<Filter, IconName> = { inbox: "inbox", unread: "mail", favorites: "star", important: "flag", drafts: "write" };

export const CATEGORIES: Array<[CategoryFilter, Key]> = [
  ["all", "mail.allCategories"], ["primary", "mail.primary"], ["social", "mail.social"],
  ["promotions", "mail.promotions"], ["updates", "mail.updates"], ["forums", "mail.forums"],
];


// Open the inbox on Primary. Status views span categories until the user explicitly chooses one.
export function categoryFor(filter: Filter, selected: CategoryFilter | null): CategoryFilter {
  return selected ?? (filter === "inbox" ? "primary" : "all");
}

export const isFavorite = (message: MailMessage) => message.starred || !!message.localSaved;
/** `opened`: keys of letters opened in the Unread view during this visit. Opening one marks it read, and it stays listed
 * until the view changes or the page is left, so the row does not vanish under the pointer. */
export function matchesFilter(message: MailMessage, filter: Filter, selected: CategoryFilter | null, opened: ReadonlySet<string> = new Set()) {
  const category = categoryFor(filter, selected);
  if (category !== "all" && message.category !== category) return false;
  if (filter === "favorites") return isFavorite(message);
  if (filter === "important") return message.important;
  if (filter === "drafts" || message.inInbox === false) return false;
  return filter === "inbox" || message.unread || opened.has(messageKey(message));
}


export const VIEW = "mail.inbox";
/** What a run asked for a new email (not a reply) has picked. */
export const COMPOSE = "compose";
export const GOING = new Set<Run["state"]>(["queued", "running", "cancelling"]);

/** A draft: Zirma's (a step of an open proposal) or the user's own (kept on this device). */
export type Draft =
  | { kind: "zirma"; key: string; input: SendInput; at: string; proposal: Proposal; index: number }
  | ({ kind: "own" } & OwnDraft);
export interface OwnDraft { key: string; input: SendInput; at: string; requestId?: string }

export const messageKey = (message: Pick<MailMessage, "account" | "id">) => `${message.account}|${message.id}`;
export const pickedOf = (message: MailMessage): Picked => ({ id: message.id, title: `${message.from}: ${message.subject}`.slice(0, 200) });
export const short = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Today's mail by its time, older mail by its date. */
export function when(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString(intlLocale(), { hour: "2-digit", minute: "2-digit", hour12: false });
  return date.toLocaleDateString(intlLocale(), { month: "short", day: "numeric" });
}


export interface Acts {
  send(draft: Draft, body: string): Promise<void>;
  discard(draft: Draft): Promise<void>;
  /** Puts the draft in the bar under the page: the next words there are what to change. */
  change(draft: Draft, body: string): void;
  /** The user's own draft as they type it. */
  keep(draft: Draft, body: string): void;
}
