/** A link kept from any page (the top bar's ···, ⌘K): a card over the page with one field. What is pasted is read as
 * the Links page's own field reads it (a share's words around an address too), and goes under no category, so
 * auto-file, when it is on, files it. Put away while it is being kept, a link that could not be is said on the bottom
 * line, which can try it again. */
import { useState, type FormEvent } from "react";
import { parseLinkPaste } from "@zirma/module-links/url";
import type { Clip } from "@zirma/module-links/types";
import { useClient } from "../../client.tsx";
import { t } from "../../i18n/index.ts";
import { Pop } from "../../shell/Pop.tsx";
import { useCardProblem } from "../../shell/Problem.tsx";
import { useTell } from "../../shell/Tell.tsx";
import { useAction } from "../../shell/useAction.ts";
import { sayKept } from "./keep.ts";
import { linkSaveFields } from "./useLinkField.ts";

export function QuickLink({ autoFile, onClose }: { autoFile: boolean; onClose(): void }) {
  const api = useClient();
  const tell = useTell();
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useCardProblem(() => save());
  const { busy, act } = useAction(setProblem);
  const found = parseLinkPaste(draft);
  const save = (event?: FormEvent) => {
    event?.preventDefault();
    if (!found || busy) return;
    void act(async () => {
      const kept = (await api.op("link.save", linkSaveFields(found))).result as { clip: Clip; existing: boolean };
      onClose();
      sayKept(api, tell, kept, t("links.kept", { where: t(autoFile ? "links.topic.auto" : "links.tree.none") }));
    });
  };
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit quick-keep" data-k="pink" role="dialog" aria-modal="true" aria-label={t("quick.link")} onSubmit={save}>
        <b>{t("quick.link")}</b>
        <input className="ev-field" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={t("quick.link.hint")} aria-label={t("quick.link.hint")}
          maxLength={2100} spellCheck={false} autoFocus />
        <div className="ev-foot">
          <span className="ev-error" role="alert">{problem}</span>
          <button type="button" className="ghost" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" disabled={!found || busy}>{t("quick.link.save")}</button>
        </div>
      </form>
    </Pop>
  );
}
