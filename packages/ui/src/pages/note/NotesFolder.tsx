/** The notes in Settings (notes.md 4.1, notes-two-layers.md 4.5, 4.8, 5): where they are kept (on the Mac the home
 * node runs on, a way to show the folder and to choose another; choosing another moves nothing), and whether the
 * assistant keeps its own pages from them, which sends their words to the model, and when its daily pass is; and how
 * the assistant shapes a page it is asked to tidy. */
import { useState, type FormEvent } from "react";
import type { StateResponse } from "@zirma/protocol";
import { useClient } from "../../client.tsx";
import { notesAddresses } from "./addresses.ts";
import { t } from "../../i18n/index.ts";
import { snapshotOf } from "../../modules.ts";
import { TidyRules } from "./Tidy.tsx";
import { useTell } from "../../shell/Tell.tsx";
import { refusal } from "../../failure.ts";
import { useProblem } from "../../shell/Problem.tsx";
import { desktop } from "../../desktop.ts";

export function NotesFolder({ state, local }: { state: StateResponse; local: boolean }) {
  const api = useClient();
  const addresses = notesAddresses(api);
  const tell = useTell();
  const notes = snapshotOf(state, "note");
  const [typing, setTyping] = useState<string | null>(null);
  const [error, setError] = useProblem();
  const [said, setSaid] = useState<string | null>(null);
  if (!notes) return null;
  const compile = notes.compile;
  const setCompile = async (input: { enabled?: boolean; daily?: string; now?: boolean }) => {
    setSaid(null);
    const answer = await api.op("note.compile", input).catch((reason: unknown) => { setError(reason); return null; });
    if (!answer) return;
    const result = answer.result as { error?: string; code?: string } | null;
    if (result?.error) setError(refusal(result));
    else if (input.now) setSaid(t("notes.compile.started"));
  };
  const root = notes.library.root;
  const change = async (next: string) => {
    setError(null);
    const response = await api.op("note.library", { root: next }).catch((reason: unknown) => { setError(reason); return null; });
    if (!response) return;
    const answer = response.result as { error?: string; code?: string } | null;
    if (answer?.error) setError(refusal(answer));
    else setTyping(null);
  };
  const choose = async () => {
    const picked = await desktop?.pickFolder?.();
    if (picked) await change(picked);
    else if (!desktop?.pickFolder) setTyping(root);
  };
  const reveal = (): void => void addresses.reveal().catch((error: unknown) => tell.failed(error, { retry: reveal }));
  const submit = (event: FormEvent) => { event.preventDefault(); if (typing?.trim()) void change(typing.trim()); };
  return (
    <div className="set-section set-general">
    <section className="set-group" aria-labelledby="settings-notes">
      <header className="set-group-head"><h3 id="settings-notes">{t("notes.set.folder")}</h3></header>
      <div className="set-rows">
        <div className="set-row set-notes-folder">
          <span className="set-name">{t("notes.folder")}</span>
          <span className="set-note set-path" title={root}>{root}</span>
          {local && (
            <span className="set-end">
              <button type="button" className="set-button ghost" onClick={reveal}>{t("notes.reveal")}</button>
              <button type="button" className="set-button" onClick={() => void choose()}>{t("notes.folder.change")}</button>
            </span>
          )}
        </div>
        {typing !== null && (
          <form className="set-row" onSubmit={submit}>
            <label className="set-name" htmlFor="notes-folder">{t("notes.folder.path")}</label>
            <span className="set-end">
              <input id="notes-folder" value={typing} onChange={(event) => setTyping(event.target.value)} spellCheck={false} autoComplete="off" />
              <button type="submit" className="set-button">{t("settings.save")}</button>
            </span>
          </form>
        )}
        <p className="set-note" role={error ? "alert" : undefined}>{error ?? t("notes.folder.note")}</p>
      </div>
    </section>
    {/* How Zirma writes in the pages: the ways to start one, how it explains, how it tidies (notes-interaction.md §5). */}
    <section className="set-group" aria-labelledby="settings-notes-writing">
      <header className="set-group-head"><h3 id="settings-notes-writing">{t("notes.set.writing")}</h3></header>
      <div className="set-rows">
        {/* The ways to start a page, offered on an empty page and above the input (notes-agent.md §3.3b). */}
        <div className="set-row set-notes-rules"><TidyRules id="notes-starters" kind="starters" plain="set-button ghost" primary="set-button" /></div>
        <div className="set-row set-notes-rules"><TidyRules id="notes-explain-rules" kind="explain" plain="set-button ghost" primary="set-button" /></div>
        {/* How a pasted page is tidied into a note: the user's own text (docs/design/notes-zirma.md 2.3). */}
        <div className="set-row set-notes-rules"><TidyRules plain="set-button ghost" primary="set-button" /></div>
      </div>
    </section>
    {/* Zirma's own pages, kept from yours (notes-two-layers.md). */}
    <section className="set-group" aria-labelledby="settings-notes-kept">
      <header className="set-group-head"><h3 id="settings-notes-kept">{t("notes.zirma")}</h3></header>
      <div className="set-rows">
        <div className="set-row">
          <span className="set-name">{t("notes.compile")}</span>
          <span className="set-end">
            <button type="button" className="set-switch" role="switch" aria-checked={compile.enabled} aria-label={t("notes.compile")} onClick={() => void setCompile({ enabled: !compile.enabled })} />
          </span>
        </div>
        {compile.enabled && (
          <div className="set-row">
            <label className="set-name" htmlFor="notes-daily">{t("notes.compile.daily")}</label>
            <span className="set-end">
              <input id="notes-daily" type="time" value={compile.daily} onChange={(event) => { if (/^\d\d:\d\d$/.test(event.target.value)) void setCompile({ daily: event.target.value }); }} />
              <button type="button" className="set-button ghost" disabled={compile.running} onClick={() => void setCompile({ now: true })}>{t("notes.compile.now")}</button>
            </span>
          </div>
        )}
        <p className="set-note" aria-live="polite">{said ?? t("notes.compile.note")}</p>
        {compile.enabled && <p className="set-note">{t("notes.about.note")}</p>}
      </div>
    </section>
    </div>
  );
}
