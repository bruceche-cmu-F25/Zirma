/** A receipt about a fact, as a line that can be answered (docs/design/memory.md 4.3, prototype/memory.html):
 *
 *   ✓ Noted: flying to Osaka on December 3   Undo        the user said it; written at once
 *   – Taken back: flying to Osaka on December 3   Restore
 *   ✓ Changed to: lives in Berlin (was: lives in Rome)   Undo        it took the place of a line that no longer holds
 *   ? Note: flying to Osaka on December 3 (from a mail)   Yes  No     read elsewhere; asked first
 *   ✓ Forgotten: …   Put back
 *
 * The fact itself opens the notes' page about the user. What the line shows is how things stand now, not how they
 * stood when the reply was written (memory.ts). */
import { useState } from "react";
import { useClient } from "../client.tsx";
import { t, type Key } from "../i18n/index.ts";
import type { MemoryReceipt } from "./receipts.ts";
import { refreshMemory, useAskState, useEntryState } from "./memory.ts";

type Shape = { s: "kept" | "undone" | "asked" | "declined" | "forgotten" | "back"; lead: Key; acts: Array<{ label: Key; quiet?: boolean; run(): Promise<unknown> }> };

export function KeptReceipt({ memory }: { memory: MemoryReceipt }) {
  const api = useClient();
  const flip = (entry: string, redo: boolean) => () => api.op("note.undo", { entry, redo });
  const decide = (id: string, accept: boolean) => () => api.op("note.suggestion", { id, accept });
  const asked = useAskState(memory.how === "asked" ? memory.suggestion : null);
  const entryId = memory.how === "asked" ? asked?.entry ?? null : memory.entry;
  const entry = useEntryState(entryId);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const was = memory.how === "forgot" ? undefined : memory.was;
  const noted: Key = was ? "mem.changed" : "mem.noted";

  const shape = ((): Shape => {
    const flips = (undone: boolean, undo: Key, redo: Key, quietUndo = false): Shape["acts"] =>
      entryId && entry?.can ? [{ label: undone ? redo : undo, quiet: undone || quietUndo, run: flip(entryId, undone) }] : [];
    if (memory.how === "forgot") {
      return entry?.undone ? { s: "back", lead: "mem.back", acts: flips(true, "mem.putBack", "mem.forget") } : { s: "forgotten", lead: "mem.forgot", acts: flips(false, "mem.putBack", "mem.forget", true) };
    }
    if (memory.how === "asked") {
      // Not read yet, or still waiting: the question. A suggestion that is gone was never taken.
      if (asked === undefined || asked?.state === "open") {
        return { s: "asked", lead: was ? "mem.askChange" : "mem.ask", acts: asked ? [{ label: "mem.yes", run: decide(memory.suggestion, true) }, { label: "mem.no", quiet: true, run: decide(memory.suggestion, false) }] : [] };
      }
      if (asked?.state !== "accepted") return { s: "declined", lead: "mem.declined", acts: [] };
      // A yes that left no change to flip is still a yes.
      if (!asked.entry) return { s: "kept", lead: noted, acts: [] };
    }
    return entry?.undone ? { s: "undone", lead: "mem.undone", acts: flips(true, "mem.undo", "mem.restore") } : { s: "kept", lead: noted, acts: flips(false, "mem.undo", "mem.restore") };
  })();

  const act = (run: () => Promise<unknown>) => {
    setBusy(true);
    setFailed(false);
    run()
      // Refused (thrown), or a yes to a suggestion that no longer fit and was put away: not done.
      .then((response) => { if ((response as { result?: { stale?: true } }).result?.stale) setFailed(true); })
      .catch(() => setFailed(true))
      .finally(() => { setBusy(false); refreshMemory(api); });
  };

  return (
    <li className="kept" data-s={shape.s}>
      {t(shape.lead)}
      <a className="fact" href={`#${new URLSearchParams({ p: "note.list", item: memory.page })}`}>{memory.fact}</a>
      {was && (shape.s === "kept" || shape.s === "asked") && <span className="src">{t("mem.was", { was })}</span>}
      {shape.s === "asked" && memory.how === "asked" && memory.from && <span className="src">{t("mem.from", { from: memory.from })}</span>}
      {shape.acts.length > 0 && (
        <span className="acts">
          {shape.acts.map((one) => <button key={one.label} type="button" className={one.quiet ? "act quiet" : "act"} disabled={busy} onClick={() => act(one.run)}>{t(one.label)}</button>)}
        </span>
      )}
      {failed && <span className="kept-failed" role="status">{t("mem.failed")}</span>}
    </li>
  );
}
