/** A web page's eye, in the ask bar at the foot of its sheet on a goal's desk (docs/design/workbench.md §16.17 5): shut
 * while Zirma may not read what the page says, open once the user let it, for this site on this desk only (the goal's
 * `reads:`). A press changes it at once; the goal's file says so a moment later. The first time a shut eye shows, a
 * tip over it says what a press does, until the eye is pressed or the tip closed (on this device, for good). */
import { useEffect, useState, useSyncExternalStore } from "react";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";

const TIP_KEY = "zirma.tip.desk-eye";
const listeners = new Set<() => void>();
let tipGone = (() => { try { return localStorage.getItem(TIP_KEY) === "1"; } catch { return true; } })();
function dismissTip(): void {
  if (tipGone) return;
  tipGone = true;
  try { localStorage.setItem(TIP_KEY, "1"); } catch { /* not kept: shown again next time */ }
  for (const listener of listeners) listener();
}
const useTip = () => !useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => tipGone);

export function WebEye({ site, open, set }: { site: string; open: boolean; set(open: boolean): void }) {
  const [pressed, setPressed] = useState<boolean | null>(null);
  useEffect(() => setPressed(null), [open, site]);
  const seeing = pressed ?? open;
  const tip = useTip() && !seeing;
  const what = t(seeing ? "desk.web.eye.open" : "desk.web.eye.shut", { site });
  return (
    <span className="dk-eye-wrap">
      {tip && (
        <span className="dk-eye-tip" role="note">
          <span>{t("desk.web.eye.tip")}</span>
          <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={dismissTip} aria-label={t("common.close")}><Icon name="close" /></button>
        </span>
      )}
      <button type="button" className="icon-btn dk-eye" aria-pressed={seeing} aria-label={what} title={what} onMouseDown={(event) => event.preventDefault()}
        onClick={() => { dismissTip(); setPressed(!seeing); set(!seeing); }}>
        <Icon name={seeing ? "eye" : "eyeShut"} />
      </button>
    </span>
  );
}
