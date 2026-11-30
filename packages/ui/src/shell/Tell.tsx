/** The one line at the foot of the window that says a request you made did not work (docs/design/errors.md §4.2):
 * "Not connected", or "Didn't work: it's gone", with Retry when trying again could help and does no harm. One at a
 * time, the newest in place of the last; it goes after 8 s, not while the pointer is on it.
 *
 * `useTell()` is how a page or a hook says one; `<TellLine />` is where it shows, just above the bar under the page. */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { failureText } from "../failure.ts";
import { t } from "../i18n/index.ts";
import "./tell.css";

export interface Tell {
  /** `retry`: the same request again. Give it only where doing it twice does no harm (a rename, not a sent message);
   * it is offered only when the failure is one that trying again could help (failure.ts `failureText`). */
  failed(error: unknown, options?: { retry?: () => void }): void;
}

interface Told { text: string; detail?: string; offline: boolean; retry?: () => void; at: number }

const STAY_MS = 8000;
const TellContext = createContext<{ tell: Tell; told: Told | null; hold(held: boolean): void; clear(): void } | null>(null);

export function TellProvider({ children }: { children: ReactNode }) {
  const [told, setTold] = useState<Told | null>(null);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!told || held) return;
    const timer = window.setTimeout(() => setTold(null), STAY_MS);
    return () => window.clearTimeout(timer);
  }, [told, held]);
  // The same `tell` for as long as the window is open, so a callback that holds it needs nothing more in its deps.
  const tell = useMemo<Tell>(() => ({
    failed(error, options) {
      const said = failureText(error);
      setTold({ text: said.text, detail: said.detail, offline: said.kind === "offline", retry: said.retryable ? options?.retry : undefined, at: Date.now() });
    },
  }), []);
  const value = useMemo(() => ({ tell, told, hold: setHeld, clear: () => { setTold(null); setHeld(false); } }), [tell, told]);
  return <TellContext.Provider value={value}>{children}</TellContext.Provider>;
}

export function useTell(): Tell {
  const context = useContext(TellContext);
  if (!context) throw new Error("No bottom line here: render inside <TellProvider>.");
  return context.tell;
}

/** Where the line shows: a place with no height of its own, just above the bar under the page, so the line sits on the
 * bar whatever its height and never moves the page. */
export function TellLine() {
  const context = useContext(TellContext);
  const told = context?.told;
  return (
    <div className="tell-anchor">
      {told && (
        <div key={told.at} className="tell" role={told.offline ? "status" : "alert"} data-offline={told.offline || undefined}
          onPointerEnter={() => context.hold(true)} onPointerLeave={() => context.hold(false)}>
          <span title={told.detail}>{told.text}</span>
          {told.retry && <button type="button" onClick={() => { const retry = told.retry!; context.clear(); retry(); }}>{t("fail.retry")}</button>}
        </div>
      )}
    </div>
  );
}
