/** The user's templates (docs/design/workbench.md §7, §16.14): the ways a new folder can start. They are the user's
 * own list (ARCHITECTURE §9.1): renamed and deleted here, each change said at the foot of the window with the way
 * back, and the first ones brought back. A template is made from a bench (「存成模板」, under its ···). A card over
 * the blurred page, opened from the card that makes a new thing. */
import { useState, type FormEvent } from "react";
import type { GoalOp, GoalTemplate, GoalTemplates } from "@zirma/module-goals/types";
import { parsePage, widgetOf } from "@zirma/module-notes/markdown";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { useProblem } from "../../shell/Problem.tsx";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { useOpAnswer } from "../../shell/useOpAnswer.ts";
import { widgetKind } from "../note/widgets/kinds.ts";

/** What a template lays out, in a line: its components by name, then how many pages it starts with. */
export function shapeOf(template: GoalTemplate): string {
  const kinds = parsePage(template.bench).blocks.flatMap((source) => { const widget = widgetOf(source.block); return widget ? [widget.kind] : []; });
  const names = kinds.map((kind) => { const known = widgetKind(kind); return known ? t(known.name) : kind; });
  return [...names, ...(template.pages.length ? [t("shelf.tpl.pages", { n: template.pages.length })] : [])].join(" · ");
}

/** The templates set to another list (null: the first ones again), said at the foot with the way back to what they
 * were. */
export function useSetTemplates(templates: GoalTemplates | undefined): (next: readonly GoalTemplate[] | null, said: string) => Promise<void> {
  const op = useOpAnswer<GoalOp, { error?: string }>();
  const tell = useTell();
  const act = useAct();
  return act(async (next: readonly GoalTemplate[] | null, said: string) => {
    const was = templates?.custom ? templates.list : null;
    await op("goal.templates_set", { list: next });
    tell.say({ text: said, undo: () => void act(() => op("goal.templates_set", { list: was }))() });
  });
}

export function TemplatesCard({ templates, onClose }: { templates: GoalTemplates | undefined; onClose(): void }) {
  const list = templates?.list ?? [];
  const set = useSetTemplates(templates);
  /** The template being renamed, and the name typed for it. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [problem, setProblem] = useProblem();
  const rename = (event: FormEvent, one: GoalTemplate) => {
    event.preventDefault();
    const named = name.replace(/\s+/g, " ").trim();
    if (!named || named === one.name) { setRenaming(null); return; }
    // Two of one name would be kept as one (the later stands): another's name is not taken.
    if (list.some((other) => other.id !== one.id && other.name.toLowerCase() === named.toLowerCase())) { setProblem(t("shelf.tpl.taken")); return; }
    setRenaming(null);
    void set(list.map((other) => (other.id === one.id ? { ...other, name: named } : other)), t("shelf.tpl.renamed", { name: named }));
  };
  return (
    <Pop onClose={onClose}>
      <div className="ev-edit gl-card" data-k="violet" role="dialog" aria-modal="true" aria-label={t("shelf.templates")}>
        <p className="gl-card-title">{t("shelf.templates")}</p>
        {list.length ? (
          <ul className="gl-tpls gl-tpl-list">
            {list.map((one) => (
              <li key={one.id} className="gl-tpl">
                {renaming === one.id ? (
                  <form className="gl-tpl-rename" onSubmit={(event) => rename(event, one)}>
                    <input autoFocus value={name} maxLength={40} aria-label={t("shelf.tpl.rename")} aria-invalid={problem ? true : undefined}
                      onChange={(event) => { setName(event.target.value); setProblem(null); }} onFocus={(event) => event.target.select()}
                      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setRenaming(null); setProblem(null); } }} />
                    <button type="submit" className="nt-ib" aria-label={t("shelf.tpl.rename")} title={t("shelf.tpl.rename")}><Icon name="check" /></button>
                  </form>
                ) : (
                  <>
                    <span className="gl-tpl-pick"><b>{one.name}</b><small>{shapeOf(one)}</small></span>
                    <button type="button" className="nt-ib" onClick={() => { setRenaming(one.id); setName(one.name); setProblem(null); }} aria-label={t("shelf.tpl.renameOf", { name: one.name })} title={t("shelf.tpl.rename")}><Icon name="write" /></button>
                    <button type="button" className="nt-ib" onClick={() => void set(list.filter((other) => other.id !== one.id), t("shelf.tpl.removed", { name: one.name }))}
                      aria-label={t("shelf.tpl.remove", { name: one.name })} title={t("shelf.tpl.remove", { name: one.name })}><Icon name="close" /></button>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="gl-hint">{t("shelf.tpl.none")}</p>}
        {problem && <p className="gl-problem" role="alert">{problem}</p>}
        <p className="gl-hint">{t("shelf.tpl.hint")}</p>
        <div className="gl-foot">
          {templates?.custom && <button type="button" className="link gl-remove" onClick={() => void set(null, t("shelf.tpl.restored"))}>{t("shelf.tpl.restore")}</button>}
          <span className="gl-grow" />
          <button type="button" className="nt-btn nt-pri" onClick={onClose}>{t("common.close")}</button>
        </div>
      </div>
    </Pop>
  );
}
