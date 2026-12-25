import type { KeyboardEvent } from "react";

/** ↑ ↓ go through `stops` of the element that hears the key, from the one that has the cursor, round and round. */
export function arrowStep(event: KeyboardEvent<HTMLElement>, stops: string): void {
  if ((event.key !== "ArrowDown" && event.key !== "ArrowUp") || event.nativeEvent.isComposing) return;
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>(stops)], at = all.indexOf(document.activeElement as HTMLElement);
  if (at === -1) return;
  event.preventDefault();
  all[(at + (event.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]!.focus();
}
