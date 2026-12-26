/** Tidying the open page (docs/design/notes-zirma.md 2.2): asking for it, stopping it, taking it back or putting in
 * one that was held, looking at the page as it was, and taking back a page Zirma made from the bar. What the line at
 * the top of the page says about each is tidying.ts `topLine`; these are what its buttons do. */
import { ASSISTANT_ACTOR } from "@zirma/protocol";
import type { HistoryEntry, TidyState } from "@zirma/module-notes/types";
import { ApiError } from "../../api.ts";
import { failureKind, refusedCode } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import { pastedWords } from "../../shell/pasted.ts";
import { notesReason } from "./addresses.ts";
import { undoWhy } from "./notesModel.ts";
import { useNoteOps } from "./ops.ts";
import { guessTitle } from "./study.ts";
import type { Pasted } from "./Tidy.tsx";
import type { Tidying } from "./tidying.ts";
import type { OpenPage } from "./useOpenPage.ts";
import type { PageMoves } from "./usePageMoves.ts";

export function usePageTidy({ open, tidying, moves, go, showText }: {
  open: OpenPage;
  tidying: Tidying;
  moves: PageMoves;
  go(page: string, item?: string): void;
  /** Shows words as they are written, in a sheet over the page. */
  showText(sheet: { path: string; text: string }): void;
}) {
  const { api, notes, tell, act, op } = useNoteOps();
  const { at, detail, editor, saved, reload, history } = open;
  const { starting, setStarting, offers, offer, setMadeFor } = tidying;

  /** "Tidy into a note": the page as it is saved now goes to the model (the home node starts it, with a permit for
   * exactly this version). With a file or words added to a page of the user's own notes (what the line offered, or
   * `with`), the page is tidied with them (docs/design/notes-study.md 3). */
  const tidyNow = act(async (with_?: Pasted) => {
    if (!detail || starting) return;
    const id = detail.id;
    const offered = with_ ?? offers[id];
    if (!await saved()) return;
    // Words pasted into the empty page go with the page as the paste left it: what the user wrote beside them since is
    // theirs, kept word for word (the home node decides, tidy.ts askTidy).
    const pastedAs = !offered?.file && offered?.added === undefined ? editor.current?.pastedAs() ?? null : null;
    const fp = editor.current?.fp() ?? detail.fp;
    if (!fp) return;
    setStarting({ page: id, id: null });
    tidying.setNote(null);
    let answer: { id: string };
    try {
      answer = await notes.tidy({
        library: detail.library, id, fp,
        ...(offered?.file ? { material: offered.file.path } : {}), ...(offered?.added !== undefined ? { pasted: offered.added } : pastedAs !== null ? { pasted: pastedAs } : {}),
      });
    } catch (error) {
      setStarting(null);
      // Refused: said by the notes' own reason where this page has words for it.
      const why = failureKind(error) === "refused" ? notesReason(error) : undefined;
      if (why === "web_off") { offer(id, null); tidying.setNote({ page: id, text: t("notes.tidy.webOff") }); }
      else if (why === "unreadable" && offered?.file) { offer(id, null); tidying.setNote({ page: id, text: t("notes.study.unreadable", { name: offered.file.name }) }); }
      else if (why === "changed") tell.say({ text: t("notes.tidy.changed") });
      else tell.failed(error);
      return;
    }
    // Known by its id from here on: finished quickly, it may come back already under the page's new name.
    tidying.follow({ id: answer.id, page: id });
    setStarting({ page: id, id: answer.id });
  });

  /** A file put in a page of the user's words, explained on a page of its own under it instead of merged in: a batch
   * of one, so its line is the queue's (Batch.tsx). */
  const explainNew = act(async () => {
    const file = at ? offers[at]?.file : undefined;
    if (!detail || !file || starting) return;
    const started = await notes.batch({ library: detail.library, parent: detail.id, items: [{ path: file.path, title: guessTitle(file.name) }] })
      .then(() => true, (error: unknown) => {
        if (notesReason(error) !== "too_many") throw error;
        tell.say({ text: t("notes.batch.tooMany", { n: 40 }) });
        return false;
      });
    if (started) offer(detail.id, null);
  });

  /** Stop: the permit goes first, so nothing can be written from this moment; then the run is told to end. */
  const stopTidy = act(async (state: TidyState) => {
    await op("note.tidy_close", { id: state.id });
    if (state.run) await api.cancel(state.run).catch((error: unknown) => tell.failed(error, { retry: () => void stopTidy(state) }));
  });

  /** Stops a tidying asked for here that the home node's list does not show yet. */
  const stopStarting = act(async (id: string) => { await op("note.tidy_close", { id }); setStarting(null); });

  /** Puts a tidying's line away. */
  const closeTidy = (id: string) => void act(op)("note.tidy_close", { id });

  const showOriginal = async (entry: string) => {
    let found: { text: string };
    try { found = await api.query<{ text: string }>("note.original", { entry }); } catch (error) {
      // Refused: the page as it was is no longer kept.
      if (error instanceof ApiError && failureKind(error) === "refused") tell.say({ text: t("notes.tidy.noOriginal") });
      else tell.failed(error, { retry: () => void showOriginal(entry) });
      return;
    }
    showText({ path: t("notes.tidy.original"), text: found.text });
  };

  /** What a held tidying would make of the page, to look at before saying yes. */
  const showHeld = (id: string) => {
    const look = () => void api.query<{ text?: string }>("note.held", { id }).then((found) => { if (found.text !== undefined) showText({ path: t("notes.tidy.heldTitle"), text: found.text }); }).catch((error: unknown) => tell.failed(error, { retry: look }));
    look();
  };

  /** Takes a tidying back, or puts in one that was held: the page may have another name afterwards. */
  const settleTidy = act(async (name: "note.tidy_undo" | "note.tidy_apply", state: TidyState) => {
    if (!detail) return;
    if (!await saved()) return;
    const answer = await op(name, { id: state.id }).catch((error: unknown) => ({ refused: refusedCode(error) }));
    if ("refused" in answer || !answer.id) { tell.say({ text: t(undoWhy("refused" in answer ? answer.refused : undefined)) }); return; }
    // Taken back, the page is what was pasted again, and can be tidied again.
    const was = tidying.pasted(detail.id);
    if (name === "note.tidy_undo" && was) offer(answer.id, was);
    if (answer.id !== detail.id) moves.openMoved(detail.id, answer.id);
    else await reload(detail.id);
    history.refresh();
  });

  /** Takes back the page the assistant made from what was said in the bar; pasted words go back to the bar. */
  const unmake = act(async () => {
    if (!detail) return;
    if (!await saved()) return;
    const id = detail.id;
    const entries = await api.query<HistoryEntry[]>("note.history", { id });
    const entry = entries.find((one) => one.kind === "create" && one.actor === ASSISTANT_ACTOR && !one.undone);
    const why = entry ? await op("note.undo", { entry: entry.id }).then(() => null, refusedCode) : "changed";
    if (why !== null) { tell.say({ text: t(undoWhy(why)) }); return; }
    setMadeFor(null);
    go("note.list");
    tell.say({ text: t(pastedWords.giveBack() ? "notes.tidy.unmadeBack" : "notes.tidy.unmade") });
  });

  return { tidyNow, explainNew, stopTidy, stopStarting, closeTidy, showOriginal, showHeld, settleTidy, unmake };
}
