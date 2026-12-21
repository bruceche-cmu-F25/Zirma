/** The one line at the foot of the window (docs/design/errors.md §4.2): what was just done, with Undo or Look ("Moved
 * to Pour-over"), or a request of yours that did not work ("Not connected", "Didn't work: it's gone"), with Retry when
 * trying again could help and does no harm. One at a time, the newest in place of the last; it goes after 6 s (8 s for
 * a failure), not while the pointer is on it. It never comes up where the user is working (inUse.ts): with the pointer
 * or the caret at the foot of the page, or a card the user opened lying there, it is said at the top instead; and a
 * press on its words takes it away. A card opened over it later covers it: it is out of sight until the card goes.
 *
 * `useTell()` is how a page or a hook says one; `<TellLine />` is where it shows, just above the bar under the page. */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { failureText } from "../failure.ts";
import { t } from "../i18n/index.ts";
import { cardMark, inUse, onCards, underCard } from "./inUse.ts";
import "./tell.css";

/** Something said: a few words, and what can be done about it from the line. */
export interface Said {
  text: string;
  /** Takes back what was just done. */
  undo?: () => void;
  /** Goes to what it is about. */
  look?: () => void;
}

export interface Tell {
  say(said: Said): void;
  /** `retry`: the same request again. Give it only where doing it twice does no harm (a rename, not a sent message);
   * it is offered only when the failure is one that trying again could help (failure.ts `failureText`). */
  failed(error: unknown, options?: { retry?: () => void }): void;
}

interface Told extends Said { detail?: string; kind: "said" | "failed" | "offline"; retry?: () => void; at: number }

const STAY_MS: Record<Told["kind"], number> = { said: 6000, failed: 8000, offline: 8000 };
const TellContext = createContext<{ tell: Tell; told: Told | null; hold(held: boolean): void; clear(): void } | null>(null);

export function TellProvider({ children }: { children: ReactNode }) {
  const [told, setTold] = useState<Told | null>(null);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!told || held) return;
    const timer = window.setTimeout(() => setTold(null), STAY_MS[told.kind]);
    return () => window.clearTimeout(timer);
  }, [told, held]);
  // The same `tell` for as long as the window is open, so a callback that holds it needs nothing more in its deps.
  const tell = useMemo<Tell>(() => ({
    say(said) { setTold({ ...said, kind: "said", at: Date.now() }); },
    failed(error, options) {
      const said = failureText(error);
      setTold({ text: said.text, detail: said.detail, kind: said.kind === "offline" ? "offline" : "failed", retry: said.retryable ? options?.retry : undefined, at: Date.now() });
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

/** Wraps something the user does (a click, a key) so that a failure its own code does not answer, the home node not
 * reached or a request that broke, is said on the bottom line instead of lost (errors.md §4.1). Refusals an op
 * answers with (`{ error, code }`) are still the action's to say. What the wrapped action returns never fails. */
export function useAct(): <A extends unknown[]>(work: (...args: A) => Promise<unknown>) => (...args: A) => Promise<void> {
  const tell = useTell();
  return useCallback(<A extends unknown[]>(work: (...args: A) => Promise<unknown>) =>
    (...args: A) => work(...args).then(() => undefined, (error: unknown) => tell.failed(error)), [tell]);
}

/** Where the line shows: a place with no height of its own, just above the bar under the page, so the line sits on the
 * bar whatever its height and never moves the page. When the user is working there, it is said under the page's top
 * edge instead: `rise` is how far up that is from the anchor. */
export function TellLine() {
  const context = useContext(TellContext);
  const told = context?.told;
  const anchor = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  /** The line that went to the top, and how far up. */
  const [raised, setRaised] = useState<{ at: number; rise: number } | null>(null);
  /** The cards open when the line came: it is about what was done in them, so they do not cover it. */
  const cards = useRef(0);
  const at = told?.at;
  // Before it is first drawn: where it would lie at the foot, and whether the user is working there.
  useLayoutEffect(() => {
    cards.current = cardMark();
    const box = line.current?.getBoundingClientRect();
    const foot = anchor.current?.getBoundingClientRect();
    const body = anchor.current?.parentElement?.querySelector(":scope > .page-body")?.getBoundingClientRect();
    // A style already put it at the top (Zirma's card is up over the foot, a phone's keyboard is up): it stays there.
    if (at === undefined || !box || !foot || !body || box.bottom < (body.top + body.bottom) / 2) return;
    const top = body.top + TOP_GAP;
    if (inUse(box) && !inUse({ left: box.left, right: box.right, top, bottom: top + box.height })) setRaised({ at, rise: foot.top - top });
  }, [at]);
  const rise = told && raised?.at === told.at ? raised.rise : null;
  const hold = context?.hold;
  // Once it has its place, a card the user opens over it later (or that grows over it, as its list arrives) covers it:
  // it keeps out of sight while the card is there, and shows again in the same place when the card goes, if it is
  // still due. It does not move (style.md §8). A card already open when it came does not cover it: with no room
  // beside that card, it is said over it, as before. Set on the element itself, not through state: a card's change of
  // size is heard just before the window is drawn, and a state change then would show the line over the card for a
  // frame.
  useLayoutEffect(() => {
    if (at === undefined) return;
    const heed = () => {
      const element = line.current;
      if (!element) return;
      const under = underCard(element.getBoundingClientRect(), cards.current);
      if (under === element.hasAttribute("data-under")) return;
      element.toggleAttribute("data-under", under);
      // Out of sight, it is not being read: its time runs.
      if (under) hold?.(false);
    };
    heed();
    return onCards(heed);
  }, [at, rise, hold]);
  /** The line goes first, then what its button does (which may say something new). */
  const press = (act: () => void) => { context?.clear(); act(); };
  return (
    <div className="tell-anchor" ref={anchor} data-at={rise === null ? undefined : "top"} style={rise === null ? undefined : { "--tell-rise": `${rise}px` } as CSSProperties}>
      {told && (
        <div key={told.at} ref={line} className="tell" role={told.kind === "failed" ? "alert" : "status"} data-kind={told.kind}
          onPointerEnter={() => context.hold(true)} onPointerLeave={() => context.hold(false)}>
          {/* A press on the words takes the line away: it is read, or it is in the way. */}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: the keyboard needs nothing here: the line goes by itself */}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: as above */}
          <span title={told.detail} onClick={() => context.clear()}>{told.text}</span>
          {told.look && <button type="button" onClick={() => press(told.look!)}>{t("tell.look")}</button>}
          {told.undo && <button type="button" onClick={() => press(told.undo!)}>{t("tell.undo")}</button>}
          {told.retry && <button type="button" onClick={() => press(told.retry!)}>{t("fail.retry")}</button>}
        </div>
      )}
    </div>
  );
}
/** The room between the page's top edge and the line said there. */
const TOP_GAP = 10;
