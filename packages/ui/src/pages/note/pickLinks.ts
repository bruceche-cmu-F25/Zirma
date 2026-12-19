/** The links saved in Links as 「从链接里选」 sees them (docs/design/links-notes.md §2, LinkPick.tsx). */

/** A link saved in Links, as the notes see it: only what the list shows and what goes in the page. */
export interface PickLink { id: string; url: string; title: string; site: string; video: boolean; savedAt: string; topic?: string }

/** Whether every word typed is in `text` (any case; Chinese by character, as it is typed). */
export function hasWords(text: string, query: string): boolean {
  const haystack = text.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}

/** Whether every word typed is in the link's title, site, category or address. */
export const linkMatches = (link: PickLink, query: string): boolean => hasWords(`${link.title} ${link.site} ${link.topic ?? ""} ${link.url}`, query);
