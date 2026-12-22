/** A quick note (docs/design/workbench.md §5.2 速记): a slip to write on, kept on a page of the bench's folder, each
 * day's notes under that day (the home node appends them, modules/notes jot.ts). The page is made by the first note,
 * not before. Drawn large, the slip shows the last thing noted under it; the whole page is one press away. */
import { useCallback, useEffect, useState } from "react";
import { lastJot, propOf } from "@zirma/module-notes/markdown";
import type { PageDetail } from "@zirma/module-notes/types";
import { useClient } from "../../../client.tsx";
import { failureKind, quietly } from "../../../failure.ts";
import { t } from "../../../i18n/index.ts";
import { useAct, useTell } from "../../../shell/Tell.tsx";
import { notesReason } from "../addresses.ts";
import { jotPage } from "./where.ts";
import { useWidgetPage, useWidgetWorld } from "./world.ts";
import type { WidgetProps } from "./kinds.ts";

type JotAnswer = { ok: true; id: string; made: boolean };

/** What is written on a slip and not kept yet, by the page it goes to: it is still there when the bench is drawn
 * again (another page looked at, the block's source shown). Only this window's. */
const drafts = new Map<string, string>();

export function QuickNote({ widget, main }: WidgetProps) {
  const api = useClient();
  const world = useWidgetWorld();
  const page = useWidgetPage();
  const tell = useTell();
  const act = useAct();
  const said = propOf(widget, "page")?.trim() || t("bench.note.page");
  const to = jotPage(page.folder, said);
  const [words, setWords] = useState(() => (to ? drafts.get(to) ?? "" : ""));
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  const there = !!to && world.pages.some((one) => one.file && one.id === to);
  const mtime = to ? world.pages.find((one) => one.id === to)?.mtime : undefined;

  // The last thing noted, read from the page itself: it is the user's page, and may have been written in by hand.
  const read = useCallback(async () => {
    if (!to || !main) return;
    const found = await api.query<PageDetail & { error?: string }>("note.page", { id: to });
    setLast(found.error ? null : lastJot(found.text)?.words ?? null);
  }, [api, to, main]);
  useEffect(() => {
    if (!there) { setLast(null); return; }
    void quietly(read(), "refresh");
  }, [read, there, mtime]);

  const keep = act(async () => {
    const text = words.trim();
    if (!to || !text || busy) return;
    setBusy(true);
    try {
      const body = await api.moduleRoute<JotAnswer>("/api/notes/jot", { id: to, text }).then((answer) => answer.body, (error: unknown) => {
        // Refused (the page changed meanwhile, or it is not one a note can go in): said here, the words kept.
        if (failureKind(error) !== "refused") throw error;
        tell.say({ text: t(notesReason(error) === "changed" ? "bench.note.changed" : "bench.note.notKept") });
        return null;
      });
      if (!body) return;
      drafts.delete(to);
      setWords("");
      if (main) setLast(text);
      tell.say({ text: t("bench.note.kept", { page: body.id.split("/").pop()! }), look: () => world.open(body.id) });
    } finally { setBusy(false); }
  });

  if (!to) return <p className="bw-empty">{t("bench.note.badPage", { page: said })}</p>;
  return (
    <div className="bw-slip">
      <textarea rows={main ? 5 : 3} value={words} maxLength={20_000} aria-label={t("bench.note")} placeholder={t("bench.note.hint", { page: to.split("/").pop()! })}
        onChange={(event) => { setWords(event.target.value); drafts.set(to, event.target.value); }}
        onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) { event.preventDefault(); void keep(); } }} />
      <div className="bw-slip-row">
        {there ? <button type="button" className="bw-lite" onClick={() => world.open(to)}>{t("bench.note.open")}</button> : <span />}
        <button type="button" className="nt-btn" disabled={!words.trim() || busy} onClick={() => void keep()}>{t("bench.note.keep")}</button>
      </div>
      {main && last && <p className="bw-last"><span>{t("bench.note.last")}</span>{last}</p>}
    </div>
  );
}
