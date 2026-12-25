/** Filing links on their own, on the Links page (docs/design/links-autofile.md §2, §4): the Auto-file button in the
 * head and its card, the line that says what the last pass did (with its undo), the offer in Not filed to go through
 * what nobody filed, and the line in an opened link that says where Zirma filed it. */
import { useState } from "react";
import type { AutoFileState, LinkOp } from "@zirma/module-links/types";
import { Pop } from "../../shell/Pop.tsx";
import { Icon } from "../../shell/icons.tsx";
import { intlLocale, t } from "../../i18n/index.ts";
import "./links-autofile.css";
import { stored, store } from "../../stored.ts";
import { useRun } from "../../shell/useRun.ts";

const ASKED_KEY = "zirma.links.autofileAsked";
const asked = () => stored(ASKED_KEY) === "1";
const remember = () => store(ASKED_KEY, "1");

/** Turning filing on its own on or off. Off, the first press says what it does (with what is already in Not filed,
 * which it goes through first) and what it sends before turning it on; later presses turn it on at once. On, a press
 * shows today's count and the way to turn it off. The head's button and, on a phone, the ⋯ menu both press it. */
export function useAutoFile(state: AutoFileState | undefined, onError: (problem: unknown) => void, onSaid: (text: string) => void) {
  const { busy, run } = useRun<LinkOp>(onError);
  const [card, setCard] = useState(false);
  const turn = (enabled: boolean) => void run("link.autofile", { enabled }, (result) => {
    setCard(false);
    if (!enabled) return;
    remember();
    // Turned on, it goes through what is already in Not filed first (links-autofile.md §2 【改 2026-12-20】).
    const after = result as AutoFileState | undefined;
    onSaid(after?.sweeping && after.unsorted ? t("links.auto.turnedOnOld", { n: after.unsorted }) : t("links.auto.turnedOn"));
  });
  const press = () => { if (state && !state.enabled && asked()) turn(true); else setCard(true); };
  const view = card && state ? (
    <Pop onClose={() => setCard(false)}>
      <div className="ev-edit la-card" role="dialog" aria-label={t("links.auto.title")}>
        <h3>{t("links.auto.title")}</h3>
        {state.enabled
          ? <p>{t("links.auto.isOn", { n: state.today, max: state.perDay })}</p>
          : <><p>{state.unsorted ? t("links.auto.aboutOld", { n: state.unsorted }) : t("links.auto.about")}</p><p className="quiet">{t("links.auto.sends")}</p></>}
        <div className="lr-foot">
          <span />
          {state.enabled
            ? <><button type="button" className="lk-btn" disabled={busy} onClick={() => turn(false)}>{t("links.auto.off")}</button>
              <button type="button" className="lk-btn solid" onClick={() => setCard(false)}>{t("links.auto.done")}</button></>
            : <><button type="button" className="lk-btn" onClick={() => setCard(false)}>{t("links.auto.notNow")}</button>
              <button type="button" className="lk-btn solid" disabled={busy} onClick={() => turn(true)}>{t("links.auto.on")}</button></>}
        </div>
      </div>
    </Pop>
  ) : null;
  return { busy, press, view };
}

/** The button in the category's head (hidden on a phone, where the ⋯ menu has it: the links come first there). */
export function AutoFileButton({ state, busy, onPress }: { state: AutoFileState | undefined; busy: boolean; onPress(): void }) {
  if (!state) return null;
  return (
    <button type="button" className="la-button" aria-pressed={state.enabled} disabled={busy} title={t("links.auto.button")} onClick={onPress}>
      {state.enabled && <span className="la-on" aria-hidden="true" />}<span className="la-label">{t("links.auto.button")}</span>
    </button>
  );
}

/** What the passes in the line did, in a few words: links filed, categories made, categories put in an area. */
function said({ filed, made, placed }: NonNullable<AutoFileState["last"]>): string {
  if (!filed) return t("links.auto.placed", { n: placed });
  return [made ? t("links.auto.filedMade", { n: filed, m: made }) : t("links.auto.filed", { n: filed }), ...(placed ? [t("links.auto.alsoPlaced", { n: placed })] : [])].join(" · ");
}

/** One line above the links: that the last pass did not go through and when it tries again; what the passes the user
 * has not seen did, with one undo for all of it, until seen (a day at most); or that Zirma is going through Not filed. */
export function AutoFileLine({ state, onError, onSaid }: { state: AutoFileState | undefined; onError(problem: unknown): void; onSaid(text: string): void }) {
  const { busy, run } = useRun<LinkOp>(onError);
  const last = state?.last;
  const failed = state?.failed;
  if (failed) {
    // The newest pass did not go through: its links wait, and it tries again by itself.
    const retry = new Date(failed.retryAt);
    const at = retry.toLocaleTimeString(intlLocale(), { hour: "2-digit", minute: "2-digit", hour12: false });
    return (
      <p className="la-line" role="status">
        <span>{t(retry.toDateString() === new Date().toDateString() ? "links.auto.failed" : "links.auto.failedTomorrow", { time: at })}</span>
        <button type="button" className="la-close" disabled={busy} aria-label={t("links.auto.dismiss")} title={t("links.auto.dismiss")}
          onClick={() => void run("link.autofile_seen", { ids: [failed.id] })}><Icon name="close" /></button>
      </p>
    );
  }
  if (last) {
    return (
      <p className="la-line" role="status">
        <span>{said(last)}</span>
        <button type="button" className="lk-see" disabled={busy}
          onClick={() => void run("link.autofile_undo", { ids: last.ids }, () => onSaid(t(last.placed ? "links.auto.undoneAll" : "links.auto.undone")))}>{t("links.undo")}</button>
        <button type="button" className="la-close" disabled={busy} aria-label={t("links.auto.dismiss")} title={t("links.auto.dismiss")}
          onClick={() => void run("link.autofile_seen", { ids: last.ids })}><Icon name="close" /></button>
      </p>
    );
  }
  if (state?.sweeping) return <p className="la-line quiet" role="status"><span className="pulse" /><span>{t("links.auto.sorting")}</span></p>;
  return null;
}

/** In Not filed: the links nobody has filed yet, and the button that has Zirma go through them now. It starts at once:
 * what it does can be undone from the line above, and what it sends is in the button's hint (links-autofile.md §2). */
export function SweepOffer({ state, onError, onSaid }: { state: AutoFileState | undefined; onError(problem: unknown): void; onSaid(text: string): void }) {
  const { busy, run } = useRun<LinkOp>(onError);
  const n = state?.unsorted ?? 0;
  if (!state || !n || state.sweeping) return null;
  return (
    <p className="la-offer">
      <span>{t("links.auto.sweep.offer", { n })}</span>
      <button type="button" className="lk-btn" disabled={busy} title={t("links.auto.sends")}
        onClick={() => void run("link.autofile_sweep", {}, () => onSaid(t("links.auto.sweep.started")))}>{t("links.auto.sweep.go")}</button>
    </p>
  );
}

/** On an opened link Zirma filed: where it put it, and a way to say it was wrong. */
export function FiledByZirma({ path, busy, onPutBack }: { path: string; busy: boolean; onPutBack(): void }) {
  return (
    <p className="la-filed">
      <span>{t("links.auto.filedTo", { path })}</span>
      <button type="button" className="lk-see" disabled={busy} onClick={onPutBack}>{t("links.auto.putBack")}</button>
    </p>
  );
}
