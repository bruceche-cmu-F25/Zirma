/** The Links page's words: what platforms and kinds of link are called, and how a link without a title is named. */
import type { ReactNode } from "react";
import type { Clip, ClipState, LinkType, Place } from "@zirma/module-links/types";
import { getLocale, t, type Key, type Locale } from "../../i18n/index.ts";
import { itemsOf, type Item } from "./linkTree.ts";

/** How a platform is called; anything else goes by its site. */
const PLATFORM: Record<string, string | Record<Locale, string>> = {
  youtube: "YouTube", bilibili: { zh: "B 站", en: "Bilibili" }, xiaohongshu: { zh: "小红书", en: "Xiaohongshu" }, github: "GitHub", arxiv: "arXiv", wechat: { zh: "公众号", en: "WeChat" },
  zhihu: { zh: "知乎", en: "Zhihu" }, x: "X", weibo: { zh: "微博", en: "Weibo" }, reddit: "Reddit", hackernews: "Hacker News", douyin: { zh: "抖音", en: "TikTok" }, vimeo: "Vimeo",
};
export const platformName = (id: string): string | undefined => { const name = PLATFORM[id]; return typeof name === "object" ? name[getLocale()] : name; };
export const TYPES: LinkType[] = ["video", "article", "post", "repo", "doc"];
/** Why a page could not be looked up, in the user's words, by the home node's short code. */
export const WHY: Record<string, Key> = { login: "links.why.login", status: "links.why.status", timeout: "links.why.timeout", network: "links.why.timeout", not_html: "links.why.notPage" };
export const STATES: ClipState[] = ["unread", "seen", "todo"];

export const GLYPH: Record<LinkType, ReactNode> = {
  video: <path d="M7 5.5v9l7.5-4.5z" fill="currentColor" stroke="none" />,
  article: <path d="M5 6h10M5 10h10M5 14h6" />,
  post: <><rect x="4.5" y="4.5" width="11" height="11" rx="2.5" /><path d="M7.5 12.5l2-2 1.5 1.5 1.5-2" /></>,
  repo: <path d="M7.5 6L4 10l3.5 4M12.5 6L16 10l-3.5 4" />,
  doc: <path d="M6 3.5h5.5L15 7v9.5H6zM11.5 3.5V7H15M8.5 11h4M8.5 13.5h4" />,
};

/** What a link is called everywhere on the page. One whose page gave no title, on a platform whose addresses say
 * nothing (a short link, a video id), is named for what it is. */
export function cardTitle(clip: Clip) {
  if (clip.titleSource === "url") {
    if (clip.platform === "bilibili") return t(clip.type === "video" ? "links.untitled.bilibili" : "links.untitled.bilibiliPage");
    if (clip.platform === "xiaohongshu") return t("links.untitled.xiaohongshu");
  }
  return clip.title;
}

export const sourceHost = (url: string) => { try { return new URL(url).hostname; } catch { return url; } };

/** The page's rows, each under the name it is shown by (`cardTitle`). */
export const linkItems = (places: readonly Place[], clips: readonly Clip[]): Item[] => itemsOf(places, clips, cardTitle);
