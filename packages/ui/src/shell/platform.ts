/** ⌘ on a Mac or an iPhone/iPad, Ctrl+ elsewhere. */
export const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
