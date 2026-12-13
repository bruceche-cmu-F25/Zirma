/** The browser pane of a development session (docs/design/dev-terminal-browser.md), only in the Mac app: the app lays
 * a real browser over the rectangle this component reserves, and this draws what is around it, the address and the
 * back, forward and reload buttons. Zirma can read the page that is open here (the home node asks the app); it
 * cannot click or type in it.
 */
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { desktop, type BrowserPaneState } from "../../desktop.ts";
import { t } from "../../i18n/index.ts";
import { useBrowserPlace } from "../../shell/browserPlace.ts";
import { stored, store } from "../../stored.ts";

const LAST = "zirma.browser.last";

export function BrowserPane({ onClose }: { onClose(): void }) {
  const bridge = desktop?.browser;
  const place = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<BrowserPaneState | null>(null);
  const [draft, setDraft] = useState(() => stored(LAST) ?? "");
  const editing = useRef(false);

  // The pane is the window's one, which a goal's desk uses too (dev-terminal-browser.md §5): what it says first is
  // where it was left, maybe by the desk, so this page puts its own last address back before following it.
  const told = useRef(false);
  useLayoutEffect(() => bridge?.onState((next) => {
    setState(next);
    if (!told.current) {
      told.current = true;
      const last = stored(LAST);
      if (last && next.url !== last) { bridge.go(last); return; }
    }
    if (next.url && !editing.current) setDraft(next.url);
    if (next.url) store(LAST, next.url);
  }), [bridge]);
  // The app follows this rectangle: wherever it is laid out, that is where the browser is drawn (shell/browserPlace.ts,
  // which also sends it aside from cards over the page). Laid after the listening above, so its first word is heard.
  useBrowserPlace(bridge, place);

  if (!bridge) return null;
  const go = (event: FormEvent) => { event.preventDefault(); editing.current = false; if (draft.trim()) bridge.go(draft.trim()); };
  return (
    <aside className="dev-browser" aria-label={t("browser.title")}>
      <form className="dev-browser-bar" onSubmit={go}>
        <button type="button" className="icon-btn" disabled={!state?.canGoBack} onClick={() => bridge.back()} aria-label={t("browser.back")} title={t("browser.back")}>←</button>
        <button type="button" className="icon-btn" disabled={!state?.canGoForward} onClick={() => bridge.forward()} aria-label={t("browser.forward")} title={t("browser.forward")}>→</button>
        <button type="button" className="icon-btn" disabled={!state?.url} onClick={() => bridge.reload()} aria-label={t("browser.reload")} title={t("browser.reload")}>↻</button>
        <input value={draft} onChange={(event) => { editing.current = true; setDraft(event.target.value); }} onBlur={() => { editing.current = false; }}
          placeholder="localhost:5173" aria-label={t("browser.address")} spellCheck={false} autoCapitalize="off" autoCorrect="off" data-loading={state?.loading || undefined} />
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t("browser.close")} title={t("browser.close")}>×</button>
      </form>
      {state?.error && <p className="problem small dev-browser-note" role="alert">{t("browser.failed", { error: state.error })}</p>}
      <div className="dev-browser-place" ref={place}>
        {!state?.url && <p className="quiet small">{t("browser.empty")}</p>}
      </div>
    </aside>
  );
}
