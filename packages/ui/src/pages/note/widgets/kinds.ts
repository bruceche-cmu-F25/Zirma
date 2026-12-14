/** Which component draws which name (`widget: note`). The notes draw their own (the quick note: Widget.tsx); a page
 * built on the notes adds the ones that are about its module (the goals add a goal's to-dos and its links,
 * pages/goal/page.tsx), so the notes' editor draws them without knowing that module. */
import type { ComponentType } from "react";
import type { Widget } from "@zirma/module-notes/markdown";
import type { Key } from "../../../i18n/index.ts";
import type { IconName } from "../../../shell/icons.tsx";

/** What a component's body is handed: its block as read, whether it is drawn large, and how to write the block anew. */
export interface WidgetProps {
  widget: Widget;
  /** It is the bench's main component. */
  main: boolean;
  /** The bench is being arranged (docs/design/workbench.md §4.3). */
  arranging: boolean;
  change(next: Widget): void;
  /** It stands in the column beside the work on a desk (§16.5): a list shows its first rows, and what adds to it is
   * the `+` on its head (`head`). */
  column: boolean;
  /** Says what it holds in a word (how many): shown on its head when it is folded to a line, and on the rail. */
  say(fact: string): void;
  /** Where it puts a control of its own on its head; null where the head has no place for one. */
  head: HTMLElement | null;
}

export interface WidgetKind {
  icon: IconName; name: Key; body: ComponentType<WidgetProps>;
  /** Its body has something to do while the bench is arranged; any other is only looked at. */
  arranged?: boolean;
  /** A name from before, still drawn where a page has it and no longer offered to be put on a bench (`doors`, which
   * the links took the place of: workbench.md §16.4). */
  old?: boolean;
}

const KINDS = new Map<string, WidgetKind>();

/** Says how a name is drawn. Done once, when the app's pages are put together. */
export function registerWidget(name: string, kind: WidgetKind): void {
  KINDS.set(name, kind);
}

export const widgetKind = (name: string): WidgetKind | undefined => KINDS.get(name);

/** Every component that can be put on a bench, in the order they were named. */
export const widgetKinds = (): Array<[name: string, kind: WidgetKind]> => [...KINDS].filter(([, kind]) => !kind.old);
