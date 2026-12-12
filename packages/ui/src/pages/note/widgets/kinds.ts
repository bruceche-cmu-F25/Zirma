/** Which component draws which name (`widget: doors`). The notes draw their own (doors, the quick note: Widget.tsx);
 * a page built on the notes adds the ones that are about its module (the goals add a goal's to-dos, pages/goal/
 * page.tsx), so the notes' editor draws them without knowing that module. */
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
}

export interface WidgetKind {
  icon: IconName; name: Key; body: ComponentType<WidgetProps>;
  /** Its body has something to do while the bench is arranged (a door is changed then); any other is only looked at. */
  arranged?: boolean;
}

const KINDS = new Map<string, WidgetKind>();

/** Says how a name is drawn. Done once, when the app's pages are put together. */
export function registerWidget(name: string, kind: WidgetKind): void {
  KINDS.set(name, kind);
}

export const widgetKind = (name: string): WidgetKind | undefined => KINDS.get(name);

/** Every component this version draws, in the order they were named: what can be put on a bench. */
export const widgetKinds = (): Array<[name: string, kind: WidgetKind]> => [...KINDS];
