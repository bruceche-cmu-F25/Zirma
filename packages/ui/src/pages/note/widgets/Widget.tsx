/** One component of a cover, drawn in the frame the editor made for it (view.ts): its small head (an icon, its name)
 * and its body. Which body goes with which name is kinds.ts; a name this version does not draw says so and leaves
 * the block alone (docs/design/workbench.md §5.2: the first three are doors, to-dos and the quick note). */
import { t } from "../../../i18n/index.ts";
import { Icon } from "../../../shell/icons.tsx";
import type { Face } from "./view.ts";
import { Doors } from "./Doors.tsx";
import { QuickNote } from "./QuickNote.tsx";
import { registerWidget, widgetKind } from "./kinds.ts";
import "./bench.css";

// The notes' own two: ways out of a page, and a slip that is kept on one.
registerWidget("doors", { icon: "door", name: "bench.doors", body: Doors });
registerWidget("note", { icon: "write", name: "bench.note", body: QuickNote });

export function WidgetFace({ face }: { face: Face }) {
  const kind = widgetKind(face.widget.kind);
  const Body = kind?.body;
  const name = kind ? t(kind.name) : face.widget.kind;
  return (
    <section className="bw" data-kind={face.widget.kind} data-size={face.place ?? "small"} aria-label={name}>
      <header className="bw-head">
        <Icon name={kind?.icon ?? "grid"} />
        <span className="bw-name">{name}</span>
      </header>
      <div className="bw-body">
        {Body ? <Body widget={face.widget} main={face.place === "main"} change={face.change} /> : <p className="bw-empty">{t("bench.unknown")}</p>}
      </div>
    </section>
  );
}
