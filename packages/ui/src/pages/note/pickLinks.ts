/** The links saved in Links as 「从链接里选」 sees them (docs/design/links-notes.md §2, LinkPick.tsx). */

/** A link saved in Links, as the notes see it: only what the list shows and what goes in the page. */
export interface PickLink { id: string; url: string; title: string; site: string; video: boolean; savedAt: string; topic?: string }

/** Whether every word typed is in the link's title, site, category or address (any case; Chinese by character). */
export function linkMatches(link: PickLink, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = `${link.title} ${link.site} ${link.topic ?? ""} ${link.url}`.toLowerCase();
  return words.every((word) => text.includes(word));
}
