/** What a phone keeps in reach while a page is written in (docs/design/notes-interaction.md §6): the same two bubbles
 * the phone's dock is (shell/Dock.tsx), over the keyboard. At the left a pill with three things: this line as a to-do,
 * something brought in, the keyboard put away. At the right Zirma, in its circle.
 *
 * A phone's part is kept small on purpose (Bruce, 2026-12-05: 「手机上的功能简化就行，因为本质也是在电脑上完成的多」,
 * after Apple Notes): headings, lists, tables and the rest are typed (`#`, `-`, `/`) or left for the computer. What
 * is brought in goes through the phone's own chooser (its photo library, its camera, its files), not a list of ours.
 *
 * It is drawn with the dock's own styles (`.dock-tabs`, `.dock-zirma`), so the two look the same and cannot drift
 * apart. It is the last row of the page (NoteEditor puts it in `.nt-main`): with the keyboard up the page ends at the
 * keyboard's top (keyboard.css), so the bubbles sit just over it and the words scroll in what is left above. It is
 * there only while the cursor is in the page's words, and no press on it takes the cursor away: the keyboard stays up. */
import { setBlockType } from "prosemirror-commands";
import type { EditorView } from "prosemirror-view";
import { t } from "../../i18n/index.ts";
import { Figure } from "../../shell/Figure.tsx";
import { Icon } from "../../shell/icons.tsx";
import type { SlashContext } from "./blocks.tsx";
import { schema } from "./schema.ts";

export function KeyboardBar({ view, context, tick }: {
  view: EditorView;
  context: SlashContext;
  /** Changes with every change to the editor: the pill says whether the cursor's line is a to-do. */
  tick: number;
}) {
  void tick;
  const block = view.state.selection.$from.parent;
  const isTodo = block.type === schema.nodes.item && block.attrs.list === "task";
  // The cursor's line as a to-do, or as plain words when it is one already. A list item stays as deep as it was.
  const depth = block.type === schema.nodes.item ? block.attrs.depth as number : 0;
  const turn = isTodo ? setBlockType(schema.nodes.paragraph) : setBlockType(schema.nodes.item, { list: "task", depth, checked: false });
  /** The words picked are asked about; with none picked, the page (the cursor goes to Zirma's line). */
  const ask = () => { if (!context.ask("ask")) context.askPage(); };

  return (
    // A press that began here must not take the cursor out of the words: the keyboard would go down under the thumb.
    <div className="nt-kbar" role="toolbar" aria-label={t("notes.kbar.title")} onMouseDown={(event) => event.preventDefault()}>
      <div className="dock-tabs">
        <button type="button" aria-label={t("notes.kbar.todo")} aria-pressed={isTodo} disabled={!turn(view.state)} onClick={() => turn(view.state, view.dispatch)}><Icon name="checkbox" /></button>
        <button type="button" aria-label={t("notes.kbar.add")} onClick={() => context.pickFiles()}><Icon name="clip" /></button>
        <button type="button" aria-label={t("notes.kbar.hide")} onClick={() => (view.dom as HTMLElement).blur()}><Icon name="keyboardDown" /></button>
      </div>
      <button type="button" className="dock-zirma" aria-label={t("notes.kbar.ask")} onClick={ask}><Figure state="rest" size={40} centered /></button>
    </div>
  );
}
