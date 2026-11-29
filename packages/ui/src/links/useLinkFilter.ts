/** Narrowing a list of links by kind (a site, a video, …) and by state (unread, to do). */
import { useState } from "react";
import type { Item, ItemType } from "../linkTree.ts";

export interface LinkFilter {
  type: ItemType | "all";
  only: "all" | "unread" | "todo";
  /** Pressing the one already chosen takes it off. */
  toggleType(type: ItemType): void;
  toggleOnly(only: "unread" | "todo"): void;
  reset(): void;
  apply(list: Item[]): Item[];
  active: boolean;
}

export function useLinkFilter(): LinkFilter {
  const [type, setType] = useState<ItemType | "all">("all");
  const [only, setOnly] = useState<"all" | "unread" | "todo">("all");
  return {
    type, only,
    toggleType: (next) => setType(type === next ? "all" : next),
    toggleOnly: (next) => setOnly(only === next ? "all" : next),
    reset() { setType("all"); setOnly("all"); },
    apply: (list) => list.filter((item) => (type === "all" || item.type === type) && (only === "all" || (item.kind === "clip" && item.clip.state === only))),
    active: type !== "all" || only !== "all",
  };
}
