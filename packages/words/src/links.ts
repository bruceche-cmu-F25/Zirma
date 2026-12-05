/** Finds the web addresses in a piece of text, so a page can draw them as links (Linked.tsx). Pure: no DOM. */

/** A stretch of plain text, or an address: where it goes and how it was written. */
export type TextPart = string | { url: string; text: string };

/** An address starts at `http(s)://` or `www.` and runs to the next space, quote, angle bracket or CJK punctuation. */
const ADDRESS = /(?<![A-Za-z0-9@.])(?:https?:\/\/|www\.)[^\s<>"'`“”‘’「」『』（）【】，。；！？、]+/gi;

function webUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname ? url.href : null;
  } catch {
    return null;
  }
}

export function linkParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(ADDRESS)) {
    let found = match[0];
    // What ends the sentence does not belong to the address; a closing bracket only does when its opening one is in it.
    for (;;) {
      const tail = found.at(-1) ?? "";
      const stray = ".,;:!?".includes(tail) || (tail === ")" && !found.includes("(")) || (tail === "]" && !found.includes("["));
      if (!tail || !stray) break;
      found = found.slice(0, -1);
    }
    const url = webUrl(/^www\./i.test(found) ? `https://${found}` : found);
    if (!url) continue;
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push({ url, text: found });
    last = match.index + found.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** `[words](https://…)`: how kept mail text writes a link (modules/mail/src/text.ts). The address may hold one pair of
 * brackets, as Wikipedia's do. */
const WORDED = /\[([^\]\n]{1,400})\]\((https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)/g;

/** As `linkParts`, and a link written `[words](address)` is its words, leading to the address. */
export function wordedLinkParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(WORDED)) {
    const url = webUrl(match[2]);
    if (!url) continue;
    parts.push(...linkParts(text.slice(last, match.index)), { url, text: match[1] });
    last = match.index + match[0].length;
  }
  parts.push(...linkParts(text.slice(last)));
  return parts.filter((part) => part !== "");
}

const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./i, "").toLowerCase(); } catch { return ""; } };
/** Words that read as a web address: "paypal.com", "www.shop.example/sale", "https://bank.example". */
const ADDRESS_WORDS = /^(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})(?:[/?#:]\S*)?$/i;

/** The site a link really goes to, when its words show another one ("paypal.com" leading to elsewhere.example), so
 * that it can be said next to the words; null when the words are not an address or name the same site. */
export function otherSite(words: string, url: string): string | null {
  const shown = ADDRESS_WORDS.exec(words.trim())?.[1]?.replace(/^www\./i, "").toLowerCase();
  const real = host(url);
  if (!shown || !real || shown === real || real.endsWith(`.${shown}`)) return null;
  return real;
}
