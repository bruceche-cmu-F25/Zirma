/** What an address or a file in a page is, for how it is drawn (docs/design/notes-interaction.md §3.2): a video on a
 * site whose player can sit in a page (YouTube, Bilibili, Vimeo), a video or sound file of the notes, and a time
 * written in the words (`[12:30]`). Told from the address or the name alone: nothing here reaches a network. Shared by
 * the home node (a video's cover is kept with its card) and the page that draws it. */

export type VideoSite = "youtube" | "bilibili" | "vimeo";

export interface Video {
  site: VideoSite;
  /** The site's own name for the video: `dQw4w9WgXcQ`, `BV1xx411c7mD` or `av170001`, `76979871`. */
  id: string;
  /** Seconds in, when the address says where to start. */
  start?: number;
  /** Bilibili: which part of a video in several parts (from 1). */
  part?: number;
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const BILIBILI_ID = /^(BV[0-9A-Za-z]{10}|av[1-9]\d{0,11})$/;
const HOUR = 3600;

/** `90`, `90s`, `1m30s`, `1h2m3s`: seconds, or undefined for anything else. */
function seconds(said: string | null): number | undefined {
  if (!said) return undefined;
  const parts = /^(?:(\d{1,3})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s?)?$/i.exec(said.trim());
  if (!parts || !parts[0]) return undefined;
  const total = Number(parts[1] ?? 0) * HOUR + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0);
  return total > 0 && total < 100 * HOUR ? total : undefined;
}

const withStart = (video: Video, start: number | undefined): Video => (start === undefined ? video : { ...video, start });

/** The video an address is, when it is one of a site whose player can be put in a page; null for every other address
 * (a short link such as `b23.tv/…` included: where it leads is not in the address). */
export function videoOf(address: string): Video | null {
  let url: URL;
  try { url = new URL(address.trim()); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const path = url.pathname.split("/").filter(Boolean);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
  if (host === "youtu.be" || host === "youtube.com" || host === "music.youtube.com" || host === "youtube-nocookie.com") {
    const id = host === "youtu.be" ? path[0]
      : path[0] === "watch" ? url.searchParams.get("v")
      : ["embed", "shorts", "live", "v"].includes(path[0] ?? "") ? path[1] : null;
    if (!id || !YOUTUBE_ID.test(id)) return null;
    return withStart({ site: "youtube", id }, seconds(url.searchParams.get("t") ?? url.searchParams.get("start") ?? hash.get("t")));
  }
  if (host === "bilibili.com" && path[0] === "video" && BILIBILI_ID.test(path[1] ?? "")) {
    const part = Number(url.searchParams.get("p") ?? 0);
    return withStart({ site: "bilibili", id: path[1], ...(Number.isInteger(part) && part > 1 && part < 10_000 ? { part } : {}) }, seconds(url.searchParams.get("t")));
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = host === "vimeo.com" ? path[0] : path[0] === "video" ? path[1] : null;
    if (!id || !/^\d{1,12}$/.test(id)) return null;
    return withStart({ site: "vimeo", id }, seconds(hash.get("t") ?? url.searchParams.get("t")));
  }
  return null;
}

/** The address of the site's player for a video, playing at once, from `start` seconds in (else from where the
 * video's own address said, else the beginning). YouTube's is its no-cookie player. */
export function playerAddress(video: Video, start: number | undefined = video.start): string {
  const at = start && start > 0 ? Math.floor(start) : 0;
  switch (video.site) {
    case "youtube": return `https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0${at ? `&start=${at}` : ""}`;
    case "bilibili": {
      const which = video.id.startsWith("BV") ? `bvid=${video.id}` : `aid=${video.id.slice(2)}`;
      return `https://player.bilibili.com/player.html?${which}&p=${video.part ?? 1}&autoplay=1${at ? `&t=${at}` : ""}`;
    }
    case "vimeo": return `https://player.vimeo.com/video/${video.id}?autoplay=1${at ? `#t=${at}s` : ""}`;
  }
}

/** The hosts those players are served from: the only other sites a page of the notes may frame (the home node's
 * Content-Security-Policy `frame-src`). */
export const PLAYER_HOSTS = ["https://www.youtube-nocookie.com", "https://player.bilibili.com", "https://player.vimeo.com"] as const;

export const SITE_NAMES: Record<VideoSite, string> = { youtube: "YouTube", bilibili: "Bilibili", vimeo: "Vimeo" };

/** A file of the notes a browser can play, by its name: a video, or sound. */
export function mediaKind(name: string): "video" | "audio" | null {
  if (/\.(mp4|m4v|mov|webm)$/i.test(name)) return "video";
  if (/\.(mp3|m4a|wav|ogg|oga|aac|flac|opus)$/i.test(name)) return "audio";
  return null;
}

/** What such a file is served as, by its name: a player needs to be told (a browser does not guess a video's type). */
const MEDIA_TYPES: Record<string, string> = {
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", aac: "audio/aac", flac: "audio/flac",
};
export const mediaType = (name: string): string | null => (mediaKind(name) ? MEDIA_TYPES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? null : null);

/** A time written in a page's words, in square brackets: `[12:30]`, `[1:02:03]`. */
const STAMP = /\[(?:(\d{1,2}):)?(\d{1,2}):([0-5]\d)\]/g;

/** The times written in some words, with where each is and how many seconds in it means. */
export function stamps(text: string): Array<{ from: number; to: number; seconds: number }> {
  const found: Array<{ from: number; to: number; seconds: number }> = [];
  for (const one of text.matchAll(STAMP)) {
    const minutes = Number(one[2]);
    // With hours before them, minutes stop at 59; alone they may run on (`[75:10]`).
    if (one[1] !== undefined && minutes > 59) continue;
    found.push({ from: one.index, to: one.index + one[0].length, seconds: Number(one[1] ?? 0) * HOUR + minutes * 60 + Number(one[3]) });
  }
  return found;
}

/** Seconds as a time is written in a page: `12:30`, `1:02:03`. */
export function stampOf(total: number): string {
  const whole = Math.max(0, Math.floor(total));
  const hours = Math.floor(whole / HOUR), minutes = Math.floor((whole % HOUR) / 60), rest = whole % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return hours ? `${hours}:${two(minutes)}:${two(rest)}` : `${minutes}:${two(rest)}`;
}
