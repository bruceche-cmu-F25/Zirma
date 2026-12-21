/** A page of notes written from any page (the top bar's ···, ⌘K): a card over the page with one field, whose first line
 * names the page (quickNote.ts). Kept, it is a page of the user's at the top of their notes, and the bottom line has a
 * way to it. Put away unsaved, its words are there when the card is opened again. */
import { useState, type FormEvent, type RefObject } from "react";
import { useClient } from "../../client.tsx";
import { opResult } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import { Pop } from "../../shell/Pop.tsx";
import { useProblem } from "../../shell/Problem.tsx";
import { useTell } from "../../shell/Tell.tsx";
import { useAction } from "../../shell/useAction.ts";
import { pageFrom } from "./quickNote.ts";

export function QuickNote({ draft, onOpen, onClose }: { draft: RefObject<string>; onOpen(id: string): void; onClose(): void }) {
  const api = useClient();
  const tell = useTell();
  const [text, setText] = useState(draft.current);
  const [problem, setProblem] = useProblem();
  const { busy, act } = useAction(setProblem);
  const page = pageFrom(text);
  const write = (next: string) => { draft.current = next; setText(next); };
  const save = (event?: FormEvent) => {
    event?.preventDefault();
    if (!page || busy) return;
    void act(async () => {
      const { id } = opResult(await api.op("note.create", { parent: null, ...page })) as { id: string };
      draft.current = "";
      onClose();
      tell.say({ text: t("quick.note.done", { title: id }), look: () => onOpen(id) });
    });
  };
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit quick-keep" data-k="yellow" role="dialog" aria-modal="true" aria-label={t("quick.note")} onSubmit={save}>
        <b>{t("quick.note")}</b>
        <textarea className="ev-field" value={text} onChange={(event) => write(event.target.value)} placeholder={t("quick.note.hint")} aria-label={t("quick.note")}
          rows={6} maxLength={20_000} disabled={busy} autoFocus
          onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) save(event); }} />
        <div className="ev-foot">
          <span className="ev-error" role="alert">{problem}</span>
          <button type="button" className="ghost" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" disabled={!page || busy}>{t("quick.note.save")}</button>
        </div>
      </form>
    </Pop>
  );
}
