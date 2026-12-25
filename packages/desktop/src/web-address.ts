/** Which addresses the browser panes open (docs/design/dev-terminal-browser.md §2, §5.1), and what becomes of a page
 * that opens another one. Rules only, nothing of Electron, so they are tested as they are. */

/** An address as typed: with a scheme when it has one, a local address over http, anything else over https. */
export function addressOf(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(text) ? `http://${text}` : `https://${text}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch { return null; }
}

/** http and https only, and never `own`, Zirma's own origin. */
export function mayOpen(url: string, own: string): boolean {
  try {
    const parsed = new URL(url);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.origin !== own;
  } catch { return false; }
}

/** What a page asks for when it opens another one, as Electron's setWindowOpenHandler tells it. */
export interface Opening { url: string; features: string; disposition: string }

/** Where a page opened by a page goes. A pop-up (`window.open` with a size, which is how a site opens "sign in with…")
 * gets a small window of its own, so the page that waits for its answer is still there to hear it; it may start empty
 * and be given its address after. Anything else, a new-tab link among them, opens in the pane. */
export function whereToOpen({ url, features, disposition }: Opening, own: string): "window" | "pane" | "nowhere" {
  const popup = disposition === "new-window" && features.trim() !== "";
  if (popup && (url === "" || url === "about:blank" || mayOpen(url, own))) return "window";
  return mayOpen(url, own) ? "pane" : "nowhere";
}

const LEAST = { width: 360, height: 420 }, MOST = { width: 900, height: 800 }, USUAL = { width: 500, height: 640 };

/** The size a pop-up asked for, within what is still a small window with its address in sight. */
export function popupSize(features: string): { width: number; height: number } {
  const asked = new Map(features.split(",").map((one) => { const [name = "", value = ""] = one.split("="); return [name.trim().toLowerCase(), Number.parseInt(value, 10)] as const; }));
  const side = (key: "width" | "height") => {
    const value = asked.get(key) ?? asked.get(`inner${key}`);
    return Math.min(MOST[key], Math.max(LEAST[key], value && Number.isFinite(value) ? value : USUAL[key]));
  };
  return { width: side("width"), height: side("height") };
}

/** What a pop-up's title says: the site it is on, never the page's own words, which could name another. */
export function siteTitle(url: string): string {
  try { const { origin } = new URL(url); return origin === "null" ? "" : origin; } catch { return ""; }
}
