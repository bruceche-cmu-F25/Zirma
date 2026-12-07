/** What a component on a page reads besides its own block (docs/design/workbench.md §5.1: a component reads what
 * the user already has): the pages of the notes, what the home node's other modules hand devices, and the page it is
 * on. The page that shows the notes' editor hands the first two down (`WidgetWorldContext`); the editor says which
 * page each component is on (`WidgetPageContext`). The notes know nothing of the other modules: a component that
 * belongs to one (a goal's to-dos) reads that module's own snapshot (`snapshotOf`). */
import { createContext, useContext } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import type { Area } from "@zirma/protocol";
import type { CardReader } from "../materials.ts";

export interface WidgetWorld {
  /** The pages of the notes: where a door to a page leads, and whether the page of quick notes is there yet. */
  pages: readonly NotePage[];
  /** Every module's snapshot as the home node last sent it (StateResponse.modules). */
  modules: Readonly<Record<string, unknown>>;
  /** The user's areas of life, each with its colour: what belongs to one is drawn in it, as on its own page. */
  areas: readonly Area[];
  /** Opens a page of the notes. */
  open(page: string): void;
}

const NOWHERE: WidgetWorld = { pages: [], modules: {}, areas: [], open() {} };
export const WidgetWorldContext = createContext<WidgetWorld>(NOWHERE);
export const useWidgetWorld = (): WidgetWorld => useContext(WidgetWorldContext);

/** The page a component is on. */
export interface WidgetPage {
  id: string;
  /** The folder the page is in; null for a page at the top of the notes. */
  folder: string | null;
  /** Whether the page's own words may be changed from here (not one of Zirma's pages). */
  writable: boolean;
  /** What the home node read of a web address (materials.ts): a door's name and its site's icon. */
  card: CardReader;
}

export const WidgetPageContext = createContext<WidgetPage | null>(null);
export function useWidgetPage(): WidgetPage {
  const page = useContext(WidgetPageContext);
  if (!page) throw new Error("A component is drawn on a page: render inside <WidgetPageContext>.");
  return page;
}
