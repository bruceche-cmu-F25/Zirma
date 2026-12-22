/** The menu typed into the words (`/`, or `[[` for a link, blocks.tsx `menuAt`): which one is open, its chosen line,
 * and the keys that move through it. One closed with Escape stays closed until the cursor leaves it. */
import { useRef, useState } from "react";
import type { EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { menuAt, menuItems, type MenuAt, type SlashContext } from "./blocks.tsx";

export interface SlashMenu {
  /** Whether a menu is open now. */
  isOpen(): boolean;
  /** A key pressed in the words: true when the open menu took it (moved, chose or closed). */
  key(editor: EditorView, event: KeyboardEvent): boolean;
  /** The editor changed: the menu follows the cursor. It opens, moves to a new query, or closes. */
  follow(state: EditorState, editable: boolean): void;
  /** The open menu as Overlays draws it, or null. */
  drawn: { at: MenuAt; index: number; setIndex(n: number): void; close(): void } | null;
}

/** `context`: what the menu's lines do, as they are now. `redraw`: what floats over the editor is drawn again. */
export function useSlashMenu(context: () => SlashContext, redraw: () => void): SlashMenu {
  const [index, setIndex] = useState(0);
  const open = useRef<{ at: MenuAt | null; index: number }>({ at: null, index: 0 });
  /** Where the menu closed with Escape starts. */
  const dismissed = useRef<number | null>(null);
  const choose = (n: number) => { open.current.index = n; setIndex(n); };
  return {
    isOpen: () => !!open.current.at,
    key(editor, event) {
      const now = open.current;
      if (!now.at) return false;
      const items = menuItems(now.at, context());
      if (!items.length) return false;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        choose((now.index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        items[Math.min(now.index, items.length - 1)].choose(editor);
        now.at = null;
        return true;
      }
      if (event.key === "Escape") { dismissed.current = now.at.from; now.at = null; redraw(); return true; }
      return false;
    },
    follow(state, editable) {
      const at = editable ? menuAt(state) : null;
      if (at && dismissed.current !== at.from) {
        if (open.current.at?.from !== at.from || open.current.at.query !== at.query) choose(0);
        open.current.at = at;
      } else {
        open.current.at = null;
        if (!at) dismissed.current = null;
      }
    },
    drawn: open.current.at ? { at: open.current.at, index, setIndex: choose, close: () => { open.current.at = null; redraw(); } } : null,
  };
}
