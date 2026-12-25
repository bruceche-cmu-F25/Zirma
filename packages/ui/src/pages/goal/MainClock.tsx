/** The small clock in the main thread's head (docs/design/desk.md §17.3): the automations this theme has, each with when it
 * next runs. One can be stopped here; changing one is the Automations page's. No clock while there is none. */
import { useState } from "react";
import { useClient } from "../../client.tsx";
import { t } from "../../i18n/index.ts";
import { whenText } from "../../shell/automationText.ts";
import { Icon } from "../../shell/icons.tsx";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { Float } from "./Float.tsx";
import { useHands } from "./lists.ts";

export function MainClock({ goal, onChange }: { goal: string; onChange(): void }) {
  const api = useClient(), act = useAct(), tell = useTell();
  const { data, again } = useHands(goal);
  const [by, setBy] = useState<HTMLElement | null>(null);
  const all = data?.zirma ?? [];
  const stop = act(async (one: { id: string; title: string }) => {
    setBy(null);
    await api.updateAutomation(one.id, { enabled: false });
    await again();
    tell.say({ text: t("theme.auto.stopped", { name: one.title }), undo: act(async () => { await api.updateAutomation(one.id, { enabled: true }); await again(); }) });
  });
  if (!all.length) return null;
  return (
    <>
      <button type="button" className="nt-ib" aria-haspopup="dialog" aria-expanded={!!by} aria-label={t("theme.autos")} title={t("theme.autos")} onClick={(event) => setBy(by ? null : event.currentTarget)}><Icon name="clock" /></button>
      {by && (
        <Float by={by} label={t("theme.autos")} role="dialog" className="gl-menu gl-autos" onClose={() => setBy(null)}>
          {all.map((one) => (
            <div key={one.id} className="gl-auto">
              <span><b>{one.title}</b>{one.nextAt && <small>{whenText(one.nextAt)}</small>}</span>
              <button type="button" className="nt-btn" onClick={() => void stop(one)}>{t("theme.auto.stop")}</button>
            </div>
          ))}
          <button type="button" onClick={() => { setBy(null); onChange(); }}><Icon name="write" /><span>{t("theme.auto.change")}</span></button>
        </Float>
      )}
    </>
  );
}
