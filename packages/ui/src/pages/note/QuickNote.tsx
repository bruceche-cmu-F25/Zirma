/** A page of notes written from any page (the top bar's ···, ⌘K): a card over the page with one field, whose first line
 * names the page (quickNote.ts). Kept, it is a page of the user's at the top of their notes, and the bottom line has a
 * way to it. Put away unsaved, its words are there when the card is opened again. Put away while it is being kept, it
 * is over with: the next card is a new note, whatever becomes of this one (NoteDraft). */
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { useClient } from "../../client.tsx";
import { t } from "../../i18n/index.ts";
import { Pop } from "../../shell/Pop.tsx";
import { useCardProblem } from "../../shell/Problem.tsx";
import { useTell } from "../../shell/Tell.tsx";
import { useAction } from "../../shell/useAction.ts";
import { type NoteDraft, pageFrom } from "./quickNote.ts";

export function QuickNote({ draft, onOpen, onClose }: { draft: NoteDraft; onOpen(id: string): void; onClose(): void }) {
  const api = useClient();
  const tell = useTell();
  const written = useSyncExternalStore(draft.watch, draft.read);
  // The words being kept: out of the draft, and shown here until the home node answers.
  const [sent, setSent] = useState<string | null>(null);
  const text = sent ?? written;
  const [problem, setProblem] = useCardProblem();
  const { busy, act } = useAction(setProblem);
  const page = pageFrom(text);
  const save = (event?: FormEvent) => {
    event?.preventDefault();
    if (!page || busy) return;
    const taken = draft.take();
    setSent(taken);
    void act(async () => {
      const { id } = (await api.op("note.create", { parent: null, ...page })).result as { id: string };
      onClose();
      tell.say({ text: t("quick.note.done", { title: id }), look: () => onOpen(id) });
    }).then((kept) => {
      if (kept) return;
      draft.giveBack(taken);
      setSent(null);
    });
  };
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit quick-keep" data-k="yellow" role="dialog" aria-modal="true" aria-label={t("quick.note")} onSubmit={save}>
        <b>{t("quick.note")}</b>
        <textarea className="ev-field" value={text} onChange={(event) => draft.write(event.target.value)} placeholder={t("quick.note.hint")} aria-label={t("quick.note")}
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
