/** What the user does to the open page itself, from its title, its ··· menu and its history: naming it, its icon,
 * moving it, deleting it, taking a change back, keeping one of Zirma's pages or handing it back. Each saves the
 * editor's words first, and says on the bottom line what it did, with the way to take it back where there is one. */
import type { HistoryEntry, NotePage, PageDetail } from "@zirma/module-notes/types";
import { refusedCode } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import { undoWhy } from "./notesModel.ts";
import { useNoteOps } from "./ops.ts";
import type { OpenPage } from "./useOpenPage.ts";
import type { PageMoves } from "./usePageMoves.ts";

export function usePageActs({ open, page, moves, go, root, closeMenu, showText, expand }: {
  open: OpenPage;
  /** The open page as the list of pages has it. */
  page: NotePage | null;
  moves: PageMoves;
  go(page: string, item?: string): void;
  /** The folder the notes are in, to say where a page's file is. */
  root: string;
  closeMenu(): void;
  /** Shows words as they are written, in a sheet over the page. */
  showText(sheet: { path: string; text: string }): void;
  /** Opens a page's row in the tree, so what was put under it is seen. */
  expand(page: string): void;
}) {
  const { api, tell, act, op, nameTaken } = useNoteOps();
  const { detail, title, setTitle, saved, reload, history } = open;

  const rename = act(async () => {
    if (!detail || !page || page.zirma) return;
    const next = title.trim();
    if (!next || next === detail.title) { setTitle(detail.title); return; }
    if (!await saved()) { setTitle(detail.title); return; }
    // A rename that did not get through leaves the title as it is.
    const moved = await op("note.move", { id: detail.id, title: next }).catch((error: unknown) => { setTitle(detail.title); throw error; })
      .catch(nameTaken);
    if (!moved?.id) return;
    // A file name cannot hold some characters: say so when the title had any, instead of changing it quietly.
    const became = moved.id.split("/").pop()!;
    if (became !== next) { setTitle(became); tell.say({ text: t("notes.titleCleaned", { title: became }) }); }
    moves.openMoved(detail.id, moved.id);
  });

  const setIcon = act(async (icon: string | null) => {
    if (!detail) return;
    closeMenu();
    if (!await saved()) return;
    await op("note.icon", { id: detail.id, icon });
    await reload(detail.id);
  });

  const remove = act(async () => {
    if (!detail) return;
    closeMenu();
    if (!await saved()) return;
    const id = detail.id, name = detail.title;
    await op("note.delete", { id });
    go("note.list");
    tell.say({
      text: t("notes.deleted", { title: name }),
      undo: act(async () => {
        const entries = await api.query<HistoryEntry[]>("note.history", { id });
        const entry = entries.find((one) => one.kind === "delete" && !one.undone);
        if (entry) await op("note.undo", { entry: entry.id });
        moves.openNew(id);
      }),
    });
  });

  /** Takes a change in the page's history back, or puts it in again. */
  const flip = act(async (entry: HistoryEntry) => {
    if (!detail) return;
    if (!await saved()) return;
    const why = await op("note.undo", { entry: entry.id, redo: entry.undone }).then(() => null, refusedCode);
    if (why !== null) tell.say({ text: t(undoWhy(why)) });
    if (entry.kind === "rename" && why === null) {
      const to = (entry.undone ? entry.extra.to : entry.extra.from) ?? detail.id;
      moves.openMoved(detail.id, to);
      return;
    }
    if (entry.kind === "create" && why === null && !entry.undone) { go("note.list"); return; }
    await reload(detail.id);
    history.refresh();
  });

  /** Moves the page (with the pages under it) under another page, or to the top. Links that would lose it follow. */
  const move = act(async (parent: string | null) => {
    if (!detail) return;
    closeMenu();
    if (!await saved()) return;
    const moved = await op("note.move", { id: detail.id, parent }).catch(nameTaken);
    if (!moved?.id) return;
    tell.say({ text: parent ? t("notes.moved", { to: parent.split("/").pop()! }) : t("notes.movedTop") });
    if (parent) expand(parent);
    moves.openMoved(detail.id, moved.id);
  });

  const showMarkdown = act(async () => {
    if (!detail) return;
    closeMenu();
    if (!await saved()) return;
    const found = await api.query<PageDetail>("note.page", { id: detail.id });
    showText({ path: `${root}/${detail.id}.md`, text: found.text });
  });

  /** One line of a page Zirma keeps is not so: taken out, and not written there again. */
  const rejectLine = act(async (index: number, words: string) => {
    if (!detail) return;
    const answer = await op("note.reject", { id: detail.id, index, words }).catch((error: unknown) => ({ refused: refusedCode(error) }));
    if ("refused" in answer) tell.say({ text: t("notes.undo.changed") });
    else tell.say({ text: t("notes.kept.removed"), ...(answer.entry ? { undo: act(async () => { await op("note.undo", { entry: answer.entry }); await reload(detail.id); }) } : {}) });
    await reload(detail.id);
  });

  /** One of Zirma's pages becomes the user's own. */
  const adopt = act(async () => {
    if (!detail) return;
    closeMenu();
    const answer = await op("note.adopt", { id: detail.id });
    if (!answer.id) return;
    tell.say({ text: t("notes.kept.adopted", { title: detail.title }), ...(answer.entry ? { undo: act(async () => { await op("note.undo", { entry: answer.entry }); moves.openNew(detail.id); }) } : {}) });
    moves.openNew(answer.id);
  });

  /** A page the user took over goes back to Zirma. */
  const giveBack = act(async () => {
    if (!detail) return;
    const answer = await op("note.return", { id: detail.id });
    tell.say({ text: t("notes.kept.returned") });
    if (answer.id) await reload(detail.id); else go("note.list");
  });

  return { rename, setIcon, remove, flip, move, showMarkdown, rejectLine, adopt, giveBack };
}
