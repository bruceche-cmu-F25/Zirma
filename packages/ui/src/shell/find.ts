/** What typing can go to, in the ask bar and in ⌘K's palette: a page, a command, a conversation. One list for both,
 * so searching is the same wherever it is done. */
import type { Conversation, FoundConversation } from "@zirma/protocol";
import type { LinksSnapshot } from "@zirma/module-links/types";
import type { TodoSnapshot } from "@zirma/module-todo/types";
import type { CalendarSnapshot } from "@zirma/module-calendar/types";
import type { MailSnapshot } from "@zirma/module-mail/types";
import type { NotePage } from "@zirma/module-notes/types";
import { intlLocale, t } from "../i18n/index.ts";
import type { IconName } from "./icons.tsx";

export interface FindCommand { id: string; label: string; icon: IconName; hint?: string; run(): void }
export interface FindItem extends FindCommand {
  unread?: boolean;
  kind: "page" | "command" | "conversation" | "place" | "folder" | "category" | "link" | "todo" | "event" | "mail" | "note";
  /** A second, quieter part of the row: a todo's day, an event's time, a letter's sender. */
  detail?: string;
  /** The words are somewhere in it, not in its name: not the best match while something else is. */
  loose?: boolean;
}
export interface FindSources {
  pages: ReadonlyArray<{ key: string; title: string; icon: IconName }>;
  /** Extra commands, e.g. "new conversation", "close Zirma". */
  commands: readonly FindCommand[];
  conversations: ReadonlyArray<Pick<Conversation, "id" | "title" | "unreadReplyId" | "automationOnly"> & { projectId?: string | null }>;
  links?: Pick<LinksSnapshot, "places" | "folders">;
  onFolder?(id: string): void;
  onPlace?(url: string): void;
  /** The notes, where the bar is under them: their pages are found first, by name. */
  notes?: { pages: ReadonlyArray<Pick<NotePage, "id" | "title" | "file" | "zirma" | "mtime">>; onOpen(id: string): void };
  onPage(key: string): void;
  onSelect(id: string): void;
}

/** Everything whose name contains the words, pages first, then commands, then conversations (the newest few). With
 * no words: all pages and commands, and the last conversations. Under the notes, their pages come before all of it. */
export function findItems(query: string, { pages, commands, conversations, links, notes, onFolder, onPlace, onPage, onSelect }: FindSources): FindItem[] {
  const q = query.trim().toLowerCase();
  const match = (text: string) => !q || text.toLowerCase().includes(q);
  return [
    ...findNotes(q, notes),
    ...pages.filter((page) => match(page.title)).map((page, n) => ({
      kind: "page" as const, id: `page:${page.key}`, label: t("pal.go", { title: page.title }), icon: page.icon, hint: n < 9 ? `⌥${n + 1}` : undefined, run: () => onPage(page.key),
    })),
    ...commands.filter((command) => match(command.label)).map((command) => ({ ...command, kind: "command" as const })),
    ...findPlaces(q, links, onFolder, onPlace),
    ...conversations.filter((conversation) => !conversation.automationOnly && match(conversation.title)).slice(0, q ? 8 : 5).map((conversation) => ({
      kind: "conversation" as const, id: `conv:${conversation.id}`, label: conversation.title, unread: !!conversation.unreadReplyId, icon: conversation.projectId ? "code" as const : "chat" as const, hint: t("pal.conversation"), run: () => onSelect(conversation.id),
    })),
  ];
}

/** How many note pages the bar lists; typing more narrows them. */
const NOTES = 4;

/** Note pages whose name has the words: the user's before the ones Zirma keeps; the page named exactly so, then a
 * name that starts with the words, then one that only has them; then the latest changed. A page under another shows
 * its path. */
function findNotes(query: string, notes: FindSources["notes"]): FindItem[] {
  if (!query || !notes) return [];
  const rank = (page: { title: string; zirma: boolean }) => {
    const name = page.title.toLowerCase();
    return (page.zirma ? 3 : 0) + (name === query ? 0 : name.startsWith(query) ? 1 : 2);
  };
  return notes.pages.filter((page) => page.file && page.title.toLowerCase().includes(query))
    .sort((a, b) => rank(a) - rank(b) || b.mtime - a.mtime).slice(0, NOTES)
    .map((page) => ({
      kind: "note" as const, id: `note:${page.id}`, icon: "write" as const,
      label: page.id.split("/").slice(page.zirma ? 1 : 0).join(" / "),
      hint: page.zirma ? t("notes.tag") : undefined, run: () => notes.onOpen(page.id),
    }));
}

/** The same site stays reachable under its name or address after moving into a folder. */
function findPlaces(query: string, links: FindSources["links"], onFolder: FindSources["onFolder"], onPlace: FindSources["onPlace"]): FindItem[] {
  if (!query || !links || !onFolder || !onPlace) return [];
  const folders = new Map(links.folders?.map((folder) => [folder.id, folder.title]));
  const section = t("links.places");
  const words = query.split(/\s+/);
  const results: Array<{ rank: number; item: FindItem }> = [];
  for (const [id, title] of folders) {
    const lower = title.toLowerCase();
    if (words.every((word) => lower.includes(word))) {
      results.push({ rank: lower === query ? 0 : 2, item: { kind: "folder", id: `folder:${id}`, label: `${title} · ${section}`, icon: "folder", run: () => onFolder(id) } });
    }
  }
  for (const place of links.places) {
    const folder = place.folderId && folders.get(place.folderId);
    const name = place.title.toLowerCase();
    const address = place.url.toLowerCase();
    const text = [name, address, folder?.toLowerCase()].join(" ");
    if (!words.every((word) => text.includes(word))) continue;
    const rank = name === query ? 0 : name.includes(query) ? 1 : address.includes(query) ? 3 : 4;
    const path = folder ? `${section} › ${folder}` : section;
    results.push({ rank, item: { kind: "place", id: `place:${place.id}`, label: `${place.title} · ${path}`, icon: "globe", run: () => onPlace(place.url) } });
  }
  return results.sort((a, b) => a.rank - b.rank).map(({ item }) => item);
}

/** In the ask bar, what Enter does with the words when nothing was picked by hand: it goes to the first page or
 * command whose name contains all of them, and otherwise says them to Zirma (-1). A conversation is never the
 * default: its title is usually a question once asked, and asking that again must not open the old one instead.
 * Nor is a note: there are many, and a short request ("summary") would open one that happens to be named so. */
export function defaultPick(items: readonly FindItem[]): number {
  return items.findIndex((item) => item.kind !== "conversation" && item.kind !== "note");
}

/** What ⌘K finds besides places to go: the things on the pages, by their words. Only ⌘K lists them; in the ask bar a
 * line that names a todo is still something to say to Zirma. */
export interface ContentSources {
  todo?: Pick<TodoSnapshot, "todos">;
  /** Notes are here: they are searched on the home node. */
  notes?: boolean;
  /** The notes' pages that are a long-term thing's workbench: found on that thing's page, not among the notes. */
  covers?: ReadonlySet<string>;
  calendar?: Pick<CalendarSnapshot, "events">;
  mail?: Pick<MailSnapshot, "messages">;
  /** The saved links and their categories (pages/link/find.ts), less what is listed already. */
  links?(query: string, listed: readonly FindItem[]): FindItem[];
  /** Opens a conversation found by what was said in it, at that turn (they are searched on the home node). */
  onFound(found: FoundConversation): void;
  /** Opens a page, and one thing on it where the page can show one (a letter: `<account>|<id>`). */
  onOpen(page: string, item?: string): void;
}

/** How much of a line stands before the words searched for, in a row that shows only its start. */
const BEFORE = 8;

/** A line cut so that the first of the words is near its start, where a narrow row still shows it. */
export function nearWords(line: string, query: string): string {
  const lower = line.toLowerCase();
  const at = query.trim().toLowerCase().split(/\s+/).map((word) => lower.indexOf(word)).filter((index) => index >= 0);
  const from = at.length ? Math.min(...at) - BEFORE : 0;
  return from > 0 ? `…${line.slice(from).replace(/^[\s\p{P}]+/u, "")}` : line;
}

/** The conversations in which the words were said, below those named so (`listed`): each with the line that has them,
 * and a development session with its project's name. */
export function findSaid(query: string, found: readonly FoundConversation[], listed: readonly FindItem[], { onFound }: Pick<ContentSources, "onFound">): FindItem[] {
  const named = new Set(listed.map((item) => item.id));
  return found.filter((one) => !named.has(`conv:${one.id}`)).map((one) => ({
    kind: "conversation", id: `conv:${one.id}`, label: one.title, detail: nearWords(one.line, query), icon: one.project === null ? "chat" : "code",
    hint: one.project ?? undefined, run: () => onFound(one),
  }));
}

/** How many of each kind ⌘K lists; typing more narrows them. */
const EACH = 5;

export function findContent(query: string, { todo, calendar, mail, onOpen }: ContentSources): FindItem[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  /** 0 when the name starts with the words, 1 when it has them all, -1 when it does not. */
  const rank = (name: string, ...more: Array<string | undefined>) => {
    const lower = name.toLowerCase();
    const all = [lower, ...more.map((text) => text?.toLowerCase() ?? "")].join(" ");
    if (!words.every((word) => all.includes(word))) return -1;
    return lower.startsWith(words.join(" ")) ? 0 : 1;
  };
  const best = <T,>(list: readonly T[], score: (one: T) => number, order: (a: T, b: T) => number) =>
    list.map((one) => ({ one, at: score(one) })).filter(({ at }) => at >= 0)
      .sort((a, b) => a.at - b.at || order(a.one, b.one)).slice(0, EACH).map(({ one }) => one);
  const day = new Intl.DateTimeFormat(intlLocale(), { month: "short", day: "numeric" });
  const time = new Intl.DateTimeFormat(intlLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const onDay = (date: string) => day.format(new Date(`${date}T12:00:00`));
  const now = Date.now();

  const todos = best(todo?.todos.filter((one) => !one.archivedAt) ?? [], (one) => rank(one.title, one.area),
    (a, b) => Number(a.done) - Number(b.done) || (a.due ?? "9").localeCompare(b.due ?? "9"));
  // Events nearest to now first, coming ones before past ones.
  const away = (event: { startDate: string; start?: string }) => {
    const at = Date.parse(event.start ?? `${event.startDate}T00:00:00`) - now;
    return at >= -864e5 ? at : 1e15 - at;
  };
  const events = best(calendar?.events ?? [], (one) => rank(one.title, one.location, one.calendar), (a, b) => away(a) - away(b));
  const letters = best(mail?.messages ?? [], (one) => rank(one.subject, one.from, one.fromEmail, one.snippet),
    (a, b) => b.receivedAt.localeCompare(a.receivedAt));

  return [
    ...todos.map((one): FindItem => ({
      kind: "todo", id: `todo:${one.id}`, label: one.title, icon: one.done ? "check" : "todo",
      detail: one.done ? t("pal.done") : one.due ? onDay(one.due) : undefined, run: () => onOpen("todo.list"),
    })),
    ...events.map((one): FindItem => ({
      kind: "event", id: `event:${one.account}:${one.id}`, label: one.title, icon: "cal",
      detail: one.start && !one.allDay ? time.format(new Date(one.start)) : onDay(one.startDate), run: () => onOpen("calendar.week"),
    })),
    ...letters.map((one): FindItem => ({
      kind: "mail", id: `mail:${one.account}|${one.id}`, label: one.subject || t("pal.noSubject"), icon: "mail", unread: one.unread,
      detail: one.from, run: () => onOpen("mail.inbox", `${one.account}|${one.id}`),
    })),
  ];
}
