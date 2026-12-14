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
  /** The pages of the notes: where a link to a page leads, and whether the page of quick notes is there yet. */
  pages: readonly NotePage[];
  /** Every module's snapshot as the home node last sent it (StateResponse.modules). */
  modules: Readonly<Record<string, unknown>>;
  /** The user's areas of life, each with its colour: what belongs to one is drawn in it, as on its own page. */
  areas: readonly Area[];
  /** Opens a page of the notes. */
  open(page: string): void;
  /** Opens a web page beside the work, where there is a browser to show it in (a goal's desk in the Mac app): true
   * when it did; otherwise the link goes to the user's browser. `name` is what the link is called. */
  openWeb?(url: string, name?: string): boolean;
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
  /** What the home node read of a web address (materials.ts): the name and the site's icon of a link Links does not hold. */
  card: CardReader;
}

/** The cover's components are the cards of a thing's overview (docs/design/workbench.md §16.17), where each puts what
 * adds to it on its own head. The overview says so (`BenchCardsContext`); a cover shown by itself (a phone) does not. */
export const BenchCardsContext = createContext(false);
export const useBenchCards = (): boolean => useContext(BenchCardsContext);

export const WidgetPageContext = createContext<WidgetPage | null>(null);
export function useWidgetPage(): WidgetPage {
  const page = useContext(WidgetPageContext);
  if (!page) throw new Error("A component is drawn on a page: render inside <WidgetPageContext>.");
  return page;
}
