/** Settings → Notes → Starting a page (docs/design/writing-style.md v0.4). How a page is written is not set anywhere:
 * Zirma writes a first version and the user changes it by talking on the page. What is set here:
 *
 * - The ways to start a page, offered on an empty page and above the input (notes-agent.md §3.3b): the user's own list,
 *   one line each, changed and removed in place, added at the foot, with the sample to go back to.
 * - Words on tidying or explaining a user saved before v0.4: still followed in place of that part of Zirma's guide,
 *   a row each that can be read and removed. Nothing shows when there are none. */
import { useEffect, useState, type FormEvent } from "react";
import { useClient } from "../../client.tsx";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import { useProblem } from "../../shell/Problem.tsx";
import "./tidy.css";

/** What the home node answers for `note.rules`: the ways to start a page, and the old words (null where none). */
interface WritingSettings { old: { keep: string | null; explain: string | null }; starters: { list: string[]; sample: string[]; custom: boolean } }

/** As modules/notes/src/starters.ts keeps them: how many, and how long one may be. */
const STARTERS_MAX = 8;
const STARTER_CHARS = 40;

export function Starters() {
  const api = useClient();
  const [found, setFound] = useState<WritingSettings["starters"] | null>(null);
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [fresh, setFresh] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useProblem();
  const [readFailed, setReadFailed] = useState<unknown>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    api.query<WritingSettings>("note.rules", {}).then((answer) => {
      if (live) { setFound(answer.starters); setReadFailed(null); }
    }, (error: unknown) => { if (live) setReadFailed(error); });
    return () => { live = false; };
  }, [api, tries]);
  /** The whole list goes each time (null: back to the sample); the home node trims it and drops repeats. */
  const put = async (list: string[] | null) => {
    setBusy(true);
    setProblem(null);
    try {
      const answer = (await api.op("note.rules", { starters: list })).result as WritingSettings;
      setFound(answer.starters);
      setDraft({});
      return true;
    } catch (reason) { setProblem(reason); return false; } finally { setBusy(false); }
  };
  if (!found) return readFailed ? <ReadFailed error={readFailed} retry={() => setTries((n) => n + 1)} /> : null;
  const list = found.list;
  /** One line changed in place: saved when left; left empty, it is removed. */
  const save = (index: number) => {
    const text = (draft[index] ?? list[index]).trim();
    if (text === list[index]) { setDraft(({ [index]: _, ...rest }) => rest); return; }
    void put(text ? list.map((one, at) => (at === index ? text : one)) : list.filter((_, at) => at !== index));
  };
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (fresh.trim() && await put([...list, fresh.trim()])) setFresh("");
  };
  return <>
    <div className="set-row set-starters-head">
      <span className="set-name">{t("notes.starters.title")}</span>
      <span className="set-note">{problem ?? t("notes.starters.note")}</span>
      {found.custom && <span className="set-end"><button type="button" className="set-button ghost" disabled={busy} onClick={() => void put(null)}>{t("notes.rules.restore")}</button></span>}
    </div>
    <ul className="area-rows set-starters" aria-busy={busy}>
      {list.map((one, index) => (
        <li key={`${index}:${one}`} className="area-row">
          <div className="area-line starter-line">
            <input className="area-name" value={draft[index] ?? one} maxLength={STARTER_CHARS} aria-label={t("notes.starters.one")} disabled={busy} spellCheck={false}
              onChange={(event) => setDraft((current) => ({ ...current, [index]: event.target.value }))}
              onBlur={() => save(index)}
              onKeyDown={(event) => {
                if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
                if (event.key === "Escape") setDraft(({ [index]: _, ...rest }) => rest);
              }} />
            <span className="area-tools">
              <button type="button" className="area-tool" aria-label={t("notes.starters.remove", { text: one })} disabled={busy}
                onClick={() => void put(list.filter((_, at) => at !== index))}><Icon name="trash" /></button>
            </span>
          </div>
        </li>
      ))}
      {list.length < STARTERS_MAX && (
        <li className="area-row">
          <form className="area-line starter-line" onSubmit={add}>
            <input className="area-name" value={fresh} maxLength={STARTER_CHARS} placeholder={t("notes.starters.new")} aria-label={t("notes.starters.new")} disabled={busy} spellCheck={false}
              onChange={(event) => setFresh(event.target.value)} />
            <span className="area-tools">
              <button type="submit" className="set-button" disabled={busy || !fresh.trim()}>{t("areas.add")}</button>
            </span>
          </form>
        </li>
      )}
    </ul>
  </>;
}

export function OldRules() {
  const api = useClient();
  const [old, setOld] = useState<WritingSettings["old"] | null>(null);
  const [open, setOpen] = useState<"keep" | "explain" | null>(null);
  const [confirming, setConfirming] = useState<"keep" | "explain" | null>(null);
  const [said, setSaid] = useProblem();
  useEffect(() => {
    let live = true;
    // Nothing to show is the usual case; a failed read shows nothing either (the rows are only a way to remove).
    api.query<WritingSettings>("note.rules", {}).then((answer) => { if (live) setOld(answer.old); }, () => undefined);
    return () => { live = false; };
  }, [api]);
  if (!old) return null;
  const remove = async (part: "keep" | "explain") => {
    if (confirming !== part) { setConfirming(part); return; }
    setConfirming(null);
    setSaid(null);
    try {
      const answer = (await api.op("note.rules", part === "keep" ? { tidy: null } : { explain: null })).result as WritingSettings;
      setOld(answer.old);
      if (open === part) setOpen(null);
      setSaid(t("notes.old.removed"));
    } catch (reason) { setSaid(reason); }
  };
  const parts = (["keep", "explain"] as const).filter((part) => old[part] !== null);
  return <>
    {parts.map((part) => (
      <div key={part} className="set-row set-notes-old">
        <span className="set-name">{t(part === "keep" ? "notes.old.keep" : "notes.old.explain")}</span>
        <span className="set-note">{t("notes.old.note")}</span>
        <span className="set-end">
          <button type="button" className="set-button ghost" aria-expanded={open === part} onClick={() => setOpen(open === part ? null : part)}>{t(open === part ? "notes.old.hide" : "notes.old.show")}</button>
          <button type="button" className={confirming === part ? "set-button danger" : "set-button ghost"} onClick={() => void remove(part)}>{t(confirming === part ? "notes.old.confirm" : "notes.old.remove")}</button>
        </span>
        {open === part && <pre className="nt-old-text">{old[part]}</pre>}
      </div>
    ))}
    {said && <p className="set-note nt-old-said" aria-live="polite">{said}</p>}
  </>;
}
