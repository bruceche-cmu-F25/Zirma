/** The one way to choose a thing for a goal (docs/design/desk.md §17.2, §17.4): 「添加」 on the overview, ＋ by a group's
 * name on a workbench's side, 「放在旁边」 on the desk. A small card with a field. Before anything is typed it lists what is
 * nearest (the rest of this goal's things); typed words search all the notes, Links and conversations; an address is
 * saved in Links and taken; words no note has can become one. What is there already is ticked. Enter takes the first. */
import { useMemo, useRef, useState, type ReactNode } from "react";
import type { Clip } from "@zirma/module-links/types";
import { parseLinkPaste } from "@zirma/module-links/url";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon, type IconName } from "../../shell/icons.tsx";
import type { PickChat } from "../note/chats.ts";
import { hasWords } from "../note/pickLinks.ts";
import { hostOf } from "../note/widgets/where.ts";
import { Float } from "./Float.tsx";
import type { Making } from "./making.ts";
import { ThingMark, type ThingKind, type Things } from "./names.tsx";
import { talkThing, webThing } from "./onDesk.ts";

/** Everything the app has that can be put on a goal. */
export interface Pool {
  things: Things;
  pages: readonly NotePage[];
  clips: readonly Clip[];
  chats: readonly PickChat[];
}
/** No more than this of what words find: more words find fewer. */
const FOUND_MAX = 40;

/** What of `kinds` has every word typed, those of `first` before the rest. */
export function found(pool: Pool, kinds: readonly ThingKind[], query: string, first: ReadonlySet<string> = new Set()): string[] {
  const out = [
    ...(kinds.includes("page") ? pool.pages.filter((one) => hasWords(one.id, query)).map((one) => one.id) : []),
    ...(kinds.includes("web") ? pool.clips.filter((one) => hasWords(`${one.title} ${one.site} ${one.url}`, query)).map((one) => webThing(one.url)) : []),
    ...(kinds.includes("talk") ? pool.chats.filter((one) => hasWords(one.title, query)).map((one) => talkThing(one.id)) : []),
  ];
  return [...out.filter((one) => first.has(one)), ...out.filter((one) => !first.has(one))].slice(0, FOUND_MAX);
}

export function ThingPick({ by, label, kinds, near, nearName, has, pool, making, blank, onPick, onMade, onClose }: {
  by: HTMLElement;
  /** What the card is for. */
  label: string;
  kinds: readonly ThingKind[];
  /** What it lists before anything is typed, and what that is. */
  near: readonly string[]; nearName: string;
  /** What is there already. */
  has(thing: string): boolean;
  pool: Pool;
  making: Making;
  /** It offers a new page before a name is typed too: where one can be written at once. */
  blank?: boolean;
  /** Takes these. The card stays open for more, unless this shuts it. */
  onPick(things: readonly string[]): void;
  /** A page just made. */
  onMade(page: string): void;
  onClose(): void;
}) {
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const words = said.trim();
  const address = kinds.includes("web") && words ? parseLinkPaste(words)?.url ?? null : null;
  const listed = useMemo(() => (words ? found(pool, kinds, words, new Set(near)) : near), [pool, kinds, words, near]);
  const pages = kinds.includes("page");
  const exact = pages && pool.pages.some((one) => one.title.trim().toLowerCase() === words.toLowerCase());

  /** One thing at a time that has to be made or saved first. */
  const wait = (work: () => Promise<void>) => { if (busy) return; setBusy(true); void work().finally(() => setBusy(false)); };
  const save = () => wait(async () => { const saved = await making.link(words); if (saved) { onPick([saved.thing]); setSaid(""); } });
  const make = (name?: string) => wait(async () => { const page = await making.page(name); if (page) { onClose(); onMade(page); } });
  const put = (list: FileList | null) => { const chosen = [...(list ?? [])]; if (chosen.length) wait(async () => { const made = await making.files(chosen); if (made.length) onPick(made); }); };
  const enter = () => {
    if (!words) return;
    if (address) { save(); return; }
    const first = listed.find((one) => !has(one));
    if (first) onPick([first]); else if (!listed.length && pages) make(words);
  };
  const row = (key: string, icon: ReactNode, name: string, run: () => void, more: { about?: string; there?: boolean } = {}) => (
    <button key={key} type="button" className="gl-pick-row" disabled={more.there || busy} onClick={run} title={name}>
      {icon}<span>{name}</span>{more.about && <small>{more.about}</small>}{more.there && <span className="gl-pick-there" role="img" aria-label={t("desk.pick.on")}><Icon name="check" /></span>}
    </button>
  );
  const act = (icon: IconName, name: string, run: () => void) => row(icon, <span className="gl-mark"><Icon name={icon} /></span>, name, run);
  return (
    <Float by={by} label={label} role="dialog" className="gl-pick" onClose={onClose}>
      <label className="gl-pick-find"><Icon name="search" />
        <input value={said} placeholder={t(kinds.includes("web") ? "desk.pick.find" : "desk.pick.search")} aria-label={label} onChange={(event) => setSaid(event.target.value)} aria-busy={busy || undefined}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); enter(); } }} />
      </label>
      <div className="gl-pick-list">
        {!words && blank && pages && act("write", t("desk.pick.new"), () => make())}
        {!words && pages && act("clip", t("desk.pick.file"), () => files.current?.click())}
        {address && act("link", t("desk.pick.save", { site: hostOf(address) }), save)}
        {!words && !!listed.length && <p>{nearName}</p>}
        {listed.map((one) => row(one, <ThingMark thing={one} things={pool.things} />, pool.things.name(one), () => onPick([one]), { about: pool.things.about(one), there: has(one) }))}
        {words && !address && pages && !exact && act("plus", t("desk.pick.make", { name: words }), () => make(words))}
        {words && !address && !pages && !listed.length && <p>{t("desk.pick.none")}</p>}
      </div>
      <input ref={files} type="file" multiple hidden onChange={(event) => { put(event.target.files); event.target.value = ""; }} />
    </Float>
  );
}
