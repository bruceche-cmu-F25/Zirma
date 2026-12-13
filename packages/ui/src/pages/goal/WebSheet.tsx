/** A web page in the middle of a goal's desk (docs/design/workbench.md §16.4 网页; dev-terminal-browser.md §5; D4).
 * In the Mac app it is the app's browser pane, laid over the place this keeps for it, with a bar over it: back, the
 * address, reload, 「在浏览器里打开」, and 「让 Zirma 看这个网站」. Without the pane (another device, an older app) it is
 * a card: the page's name, its address and 「在浏览器里打开」.
 *
 * The pane is the window's one, which the development session uses too, so this puts its own address in it when it
 * is shown, and the desk keeps where the page was browsed to (onDesk.ts `browsed`). Zirma reads the page only for a
 * site the user let it read on this desk: the button says so, and the goal's file keeps it (`reads:`). */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { siteOf } from "@zirma/module-goals/types";
import { desktop, type BrowserPaneState } from "../../desktop.ts";
import { t } from "../../i18n/index.ts";
import { useBrowserPlace } from "../../shell/browserPlace.ts";
import { Icon } from "../../shell/icons.tsx";
import { hostOf } from "../note/widgets/where.ts";

/** The same address however it was written (a slash at the end of a site, the case of its host). */
const sameUrl = (a: string, b: string) => { try { return new URL(a).href === new URL(b).href; } catch { return a === b; } };

export function WebSheet({ url, title, at, two, active, reads, onUse, onBrowsed, onReads, tools }: {
  /** Where the page is now: where it was browsed to, else where it was taken out. */
  url: string;
  /** Its title as last seen, or the name it was taken out with. */
  title: string;
  /** Which side it stands on: 0 the left, or alone; 1 the right. */
  at: number; two: boolean; active: boolean;
  /** The sites Zirma may read on this desk; null until the goal is read. */
  reads: readonly string[] | null;
  onUse(): void;
  onBrowsed(url: string, title: string): void;
  onReads(next: string[]): void;
  /** The desk's own buttons for this sheet: to the other side, set aside. */
  tools: ReactNode;
}) {
  const bridge = desktop?.browser;
  const place = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<BrowserPaneState | null>(null);
  const [draft, setDraft] = useState(url);
  const editing = useRef(false);

  // What the pane last said its address was; undefined until it has said anything since this sheet came.
  const pane = useRef<string | undefined>(undefined);
  // An address this sheet sent the pane to, until it gets there or stops loading: on the way, what the pane says is
  // still where it was, which is not where this page has been browsed to.
  const going = useRef<{ to: string; started: boolean } | null>(null);
  /** Sends the pane to an address (set once the pane is there). */
  const loadRef = useRef<(to: string) => void>(() => {});
  const now = useRef({ url, onBrowsed });
  now.current = { url, onBrowsed };
  // Listening before the pane is laid (the layout effect below), so that what it says as it is shown is heard first.
  useLayoutEffect(() => {
    if (!bridge) return;
    const load = (to: string) => { going.current = { to, started: false }; bridge.go(to); };
    loadRef.current = load;
    return bridge.onState((next) => {
      setState(next);
      const first = pane.current === undefined;
      pane.current = next.url;
      // What it says first is where it was left, maybe by another page: this page's own address goes in.
      if (first) { if (!sameUrl(next.url, now.current.url)) load(now.current.url); else if (!editing.current) setDraft(next.url); return; }
      const way = going.current;
      if (way) {
        if (next.loading) way.started = true;
        if (!sameUrl(next.url, way.to) && !(way.started && !next.loading)) return;
        going.current = null;
      }
      if (next.url && !editing.current) setDraft(next.url);
      if (next.url && !next.error) now.current.onBrowsed(next.url, next.title);
    });
  }, [bridge]);
  useBrowserPlace(bridge, place);
  // Another page of the web in this sheet, or the same one opened again from a link: it goes in, unless the pane is
  // there already (it got there by browsing).
  useEffect(() => {
    if (!editing.current) setDraft(url);
    if (bridge && pane.current !== undefined && !sameUrl(pane.current, url)) loadRef.current(url);
  }, [bridge, url]);

  // The site of where this page is, or is going (the pane may still show the page before for a moment).
  const site = siteOf(url);
  const lets = !!site && !!reads?.includes(site);
  // Pressed, it shows at once; the goal's file says so a moment later.
  const [asked, setAsked] = useState<boolean | null>(null);
  useEffect(() => setAsked(null), [lets, site]);
  const seeing = asked ?? lets;
  const toggle = () => {
    if (!site || !reads) return;
    setAsked(!seeing);
    onReads(seeing ? reads.filter((one) => one !== site) : [...reads, site]);
  };
  const go = (event: FormEvent) => {
    event.preventDefault();
    editing.current = false;
    if (draft.trim()) loadRef.current(draft.trim());
  };
  const shownTitle = (bridge && state?.title) || title || hostOf(url);
  const open = state?.url || url;

  return (
    <div className="dk-sheet dk-web" data-use={active || undefined} data-side={two ? (at ? "right" : "left") : undefined} style={{ order: at } as CSSProperties}
      onPointerDownCapture={onUse} onFocusCapture={onUse}>
      <div className="dk-web-bar">
        {bridge
          ? <>
            <button type="button" className="nt-ib" disabled={!state?.canGoBack} onClick={() => bridge.back()} aria-label={t("browser.back")} title={t("browser.back")}><Icon name="back" /></button>
            <form className="dk-web-at" onSubmit={go}>
              <input value={draft} onChange={(event) => { editing.current = true; setDraft(event.target.value); }} onBlur={() => { editing.current = false; }}
                aria-label={t("browser.address")} spellCheck={false} autoCapitalize="off" autoCorrect="off" data-loading={state?.loading || undefined} />
            </form>
            <button type="button" className="nt-ib" disabled={!state?.url} onClick={() => bridge.reload()} aria-label={t("browser.reload")} title={t("browser.reload")}><Icon name="again" /></button>
          </>
          : <span className="dk-web-name"><Icon name="globe" /><b>{shownTitle}</b></span>}
        <a className="nt-ib" href={open} target="_blank" rel="noopener noreferrer" aria-label={t("desk.web.out")} title={t("desk.web.out")}><Icon name="out" /></a>
        {bridge && site && (
          <button type="button" className="dk-web-see" aria-pressed={seeing} disabled={!reads} onClick={toggle}
            title={t(seeing ? "desk.web.seeing.what" : "desk.web.see.what", { site })}>
            <Icon name="zirma" /><span>{t(seeing ? "desk.web.seeing" : "desk.web.see")}</span>
          </button>
        )}
        {tools}
      </div>
      {bridge && state?.error && <p className="problem small dk-web-note" role="alert">{t("browser.failed", { error: state.error })}</p>}
      <div className="dk-web-place" ref={place}>
        {!bridge && (
          <div className="dk-web-card">
            <Icon name="globe" />
            <b>{shownTitle}</b>
            <small>{open}</small>
            <a className="nt-btn" href={open} target="_blank" rel="noopener noreferrer">{t("desk.web.out")}</a>
            <p className="quiet small">{t("desk.web.mac")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
