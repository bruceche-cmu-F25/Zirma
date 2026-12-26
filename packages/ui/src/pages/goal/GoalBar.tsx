/** The top bar while a goal is open (docs/design/desk.md §17.1, §17.4): the goal's icon and name; with a workbench open,
 * its name too; with two side by side that have no name, 「留作工作台」. Pressed, that is a field with a name in it already:
 * Enter, or going elsewhere, saves the two under it; Esc lets it be. */
import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { BENCH_MAX } from "@zirma/module-goals/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { useInPlace } from "../../shell/inPlace.ts";
import type { PageBar } from "../../shell/page.ts";
import { onUnsaved, unsaved } from "./deviceStore.ts";
import { BenchMark, GoalMark } from "./names.tsx";

export function GoalBar({ bar, name, icon, hue, bench, called, onSave }: {
  bar: PageBar | null;
  name: string; icon: string | null; hue: string;
  /** The name of the workbench that is open. */
  bench: string | null;
  /** What the two out would be called, when they can be saved as a workbench; null when they cannot. */
  called: string | null;
  onSave(name: string): void;
}) {
  const warning = useSyncExternalStore(onUnsaved, unsaved);
  const [naming, setNaming] = useState(false);
  if (naming && called === null) setNaming(false);
  useLayoutEffect(() => {
    if (!bar) return;
    bar.hold(true);
    return () => bar.hold(false);
  }, [bar]);
  const top = (
    <div className="gl-top">
      <h1 className="topbar-title"><GoalMark icon={icon} hue={hue} /><span>{name}</span></h1>
      {bench !== null && <><i className="gl-top-sep" aria-hidden="true">/</i><b className="gl-top-bench"><BenchMark hue={hue} /><span>{bench}</span></b></>}
      {bench === null && called !== null && <>
        <i className="gl-top-sep" aria-hidden="true">/</i>
        {naming ? <Naming called={called} done={(said) => { setNaming(false); if (said) onSave(said); }} />
          : <button type="button" className="gl-top-keep" onClick={() => setNaming(true)}><Icon name="desk" /><span>{t("bench.keep")}</span></button>}
      </>}
    </div>
  );
  return <>{bar && createPortal(top, bar.host)}{warning && <div role="alert" className="gl-warning">{t("desks.unsaved")}</div>}</>;
}

/** A name asked where it will stand: a workbench's, unless `label` says of what. `done` with it, or null when it is let
 * be. */
export function Naming({ called, label = t("bench.name"), most = BENCH_MAX, done }: { called: string; label?: string; most?: number; done(name: string | null): void }) {
  const field = useInPlace<HTMLInputElement>((said) => done(said?.trim() || null));
  return <input {...field} className="gl-naming" defaultValue={called} maxLength={most} placeholder={label} aria-label={label} />;
}
