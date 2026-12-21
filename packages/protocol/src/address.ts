/** Addresses (docs/design/notes-seams.md §3.1): the one form a web address or a conversation's address takes, so two
 * ways of writing one thing are one. The Links page keeps a link by `webAddress`; the notes count where an address is
 * used (「用在」), draw its card and leave out what a page already names by the same rules. Pages keep the address as
 * it was written: the form is only for telling two apart. Pure, with no dependencies, so every device can use it. */

/** Query parameters that only say where a link was shared from. Anything else is kept: some sites need theirs. */
const TRACKING = /^(utm_[a-z_]+|fbclid|gclid|dclid|msclkid|igshid|mc_cid|mc_eid|spm|spm_id_from|vd_source|share_source|share_medium|share_plat|share_session_id|share_tag|share_from|from_source|feature|si|ref_src|ref_url|app_platform|app_version|apptime|author_share|share_from_user_hidden|share_id|shareredid|xhsshare|xsec_source)$/i;
const MAX_ADDRESS = 2000;

/** A web address in its one form: http or https only, host in lower case, no fragment, no share-tracking parameters,
 * one form per YouTube video, no `/` after a bare host (a path's own `/` at the end stays). Null for anything else,
 * a host typed without its scheme included: what the user typed by hand is the Links page's to complete. */
export function webAddress(text: string): string | null {
  const said = text.trim();
  if (!/^https?:/i.test(said) || said.length > MAX_ADDRESS) return null;
  let url: URL;
  try { url = new URL(said); } catch { return null; }
  url.hostname = url.hostname.toLowerCase();
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  const host = url.hostname.replace(/^(www|m)\./, "");
  // One form per YouTube video, keeping where to start.
  const video = host === "youtu.be" ? url.pathname.slice(1).split("/")[0]
    : host === "youtube.com" || host === "music.youtube.com" ? (url.pathname === "/watch" ? url.searchParams.get("v") : /^\/(shorts|live|embed)\/([\w-]{11})/.exec(url.pathname)?.[2]) : null;
  if (video && /^[\w-]{11}$/.test(video)) {
    const at = url.searchParams.get("t");
    return `https://www.youtube.com/watch?v=${video}${at ? `&t=${encodeURIComponent(at)}` : ""}`;
  }
  return url.pathname === "/" && !url.search ? url.href.replace(/\/$/, "") : url.href;
}

/** A web address or a conversation's address in its one form (a conversation's id keeps its case); null for
 * anything else. */
export function addressKey(text: string): string | null {
  const chat = chatOf(text);
  return chat ? chatAddress(chat) : webAddress(text);
}

/** How a note points at a conversation (docs/design/notes-links-chats.md §2 and §4): its address, and on a line of its
 * own `[its title](zirma://chat/<id>)`, a link any Markdown reader shows by its title. Written here once; the notes,
 * the Chats page and Zirma's tools read it from here. */
export const CHAT_ADDRESS = "zirma://chat/";
const CHAT_URL = /^zirma:\/\/chat\/([A-Za-z0-9_-]{1,64})$/;
const CHAT_LINE = /^\[((?:\\.|[^\\\]])*)\]\((zirma:\/\/chat\/[A-Za-z0-9_-]{1,64})\)$/;

export const chatAddress = (id: string) => `${CHAT_ADDRESS}${id}`;

/** The conversation an address names; null for any other address. */
export function chatOf(url: string): string | null {
  return CHAT_URL.exec(url.trim())?.[1] ?? null;
}

/** A conversation as a note writes it: its title (on one line, brackets escaped) linked to its address. */
export function chatLine(id: string, title: string): string {
  const words = title.replace(/\s+/g, " ").trim().replace(/[\\[\]]/g, "\\$&") || id;
  return `[${words}](${chatAddress(id)})`;
}

/** The conversation a note's link names, and the title the note wrote for it; null for anything else. */
export function chatOfLine(raw: string): { id: string; title: string } | null {
  const found = CHAT_LINE.exec(raw.trim());
  if (!found) return null;
  return { id: chatOf(found[2])!, title: found[1].replace(/\\(.)/g, "$1") };
}
