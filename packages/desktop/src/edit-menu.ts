import type { MenuItemConstructorOptions } from "electron";

/** The Edit menu Electron builds for `editMenu`, with one change: pasting without formatting is on ⇧⌘V. ⌃⇧V, the
 * keys other systems use, and ⌥⇧⌘V, the Mac's own, do it too; a menu item has one shortcut, so each is an item of its
 * own that is not shown. */
export function editMenu(): MenuItemConstructorOptions {
  const alsoOn = (accelerator: string): MenuItemConstructorOptions => ({ role: "pasteAndMatchStyle", accelerator, visible: false, acceleratorWorksWhenHidden: true });
  return {
    role: "editMenu", submenu: [
      { role: "undo" }, { role: "redo" }, { type: "separator" },
      { role: "cut" }, { role: "copy" }, { role: "paste" },
      { role: "pasteAndMatchStyle", accelerator: "Cmd+Shift+V" }, alsoOn("Ctrl+Shift+V"), alsoOn("Cmd+Option+Shift+V"),
      { role: "delete" }, { role: "selectAll" }, { type: "separator" },
      { label: "Substitutions", submenu: [
        { role: "showSubstitutions" }, { type: "separator" },
        { role: "toggleSmartQuotes" }, { role: "toggleSmartDashes" }, { role: "toggleTextReplacement" },
      ] },
      { label: "Speech", submenu: [{ role: "startSpeaking" }, { role: "stopSpeaking" }] },
    ],
  };
}
