import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { PageBar, PageHeadSlots, PageSteps } from "../shell/page.ts";
import type { PageDef } from "../shell/pages.tsx";
import { ALF, dragHandle, NAV, PHONE, useLayout, useMedia, useViewportWidth, widths, type Layout, type NavMode, type ZirmaMode } from "../shell/layout.ts";

/** What covers the page on a phone: Zirma's panel or the pages list, as a sheet. */
export type Sheet = "zirma" | "nav" | null;

/** How the user has arranged the workspace, whatever page is on it: the sidebar and Zirma's panel on a desktop
 * (shell/layout.ts), the sheet and the ask bar on a phone. */
export interface Arrangement {
  phone: boolean;
  viewport: number;
  layout: Layout;
  setLayout(patch: Partial<Layout>): void;
  sheet: Sheet;
  setSheet(next: Sheet | ((current: Sheet) => Sheet)): void;
  /** A phone: the dock's tabs have given way to the ask bar. */
  asking: boolean;
  /** Brings the ask bar up to be written in, the cursor in it, or gives its place back to the tabs. */
  setAsking(asking: boolean): void;
  /** A phone: the ask bar came up to be written in. False when it came up beside a page just opened. */
  cursor: boolean;
  /** A phone: a page was opened from the dock, the sidebar's sheet or a swipe, and the tabs give way to the ask bar.
   * The cursor stays out of it, so no keyboard comes up over the page. */
  settle(): void;
  /** Takes away whatever covers the page. */
  revealPage(): void;
  /** Bring Zirma's panel up: beside the page on a desktop, as a sheet on a phone. */
  showZirma(): void;
  toggleZirma(): void;
  closeZirma(): void;
  /** The ask bar is where words are written to Zirma: it comes up if the panel or the phone's tabs are in its place. */
  showBar(): void;
}

export function useArrangement(): Arrangement {
  const [layout, setLayout] = useLayout();
  const phone = useMedia(PHONE);
  const viewport = useViewportWidth();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [asking, setBar] = useState(false);
  const [cursor, setCursor] = useState(false);
  const panel = layout.zirma;
  // The whole conversation was opened from the bar: closed, it leaves the bar as beside any page, with no keyboard.
  if (sheet === "zirma" && cursor) setCursor(false);

  const setAsking = useCallback((next: boolean) => { setBar(next); setCursor(next); }, []);
  const settle = useCallback(() => { if (phone) { setBar(true); setCursor(false); } }, [phone]);
  const revealPage = useCallback(() => setSheet(null), []);
  const showZirma = useCallback(() => {
    if (phone) setSheet("zirma");
    else if (panel === "closed") setLayout({ zirma: "open" });
  }, [phone, panel, setLayout]);
  const toggleZirma = useCallback(() => {
    if (phone) setSheet((current) => current === "zirma" ? null : "zirma");
    else setLayout({ zirma: panel === "closed" ? "open" : "closed" });
  }, [phone, panel, setLayout]);
  const closeZirma = useCallback(() => {
    if (phone) setSheet(null);
    else setLayout({ zirma: "closed" });
  }, [phone, setLayout]);
  const showBar = useCallback(() => {
    if (phone) { setSheet(null); setAsking(true); }
    else if (panel !== "closed") setLayout({ zirma: "closed" });
  }, [phone, panel, setLayout, setAsking]);

  return { phone, viewport, layout, setLayout, sheet, setSheet, asking, setAsking, cursor, settle, revealPage, showZirma, toggleZirma, closeZirma, showBar };
}

/** What is drawn for the page on screen, given the arrangement. */
export interface Frame {
  /** A bare page draws its own top. */
  bare: boolean;
  /** A page that is itself a conversation (Code, Chats): it also takes the room Zirma's panel and ask bar would. */
  solo: boolean;
  panelMode: ZirmaMode;
  /** The sidebar as drawn: folded away when the window has no room for it beside Zirma. */
  navMode: NavMode;
  navVisible: boolean;
  /** The widths of the sidebar and Zirma's panel, in pixels. */
  size: { nav: number; alf: number };
  /** The ask bar is where Zirma is talked to: its panel is closed and the page leaves it room. */
  barHere: boolean;
  /** The page's own side column is where the pages list was (PageDef.side). */
  pageSide: boolean;
  /** Where a page with a side column draws it; null while that column is not the page's to draw in. */
  sideHost: HTMLElement | null;
  setSideHost(element: HTMLElement | null): void;
  /** On a phone, where the page puts its own buttons in its head (PageProps.head); null on a wider screen. */
  headSlots: PageHeadSlots | null;
  setHeadStart(element: HTMLElement | null): void;
  setHeadEnd(element: HTMLElement | null): void;
  /** The part of the top bar that is the page's (PageProps.bar), null on a phone; and whether the page holds it
   * (false: the bar shows the page's name). */
  bar: PageBar | null;
  held: boolean;
  /** The page's own ‹ › (PageBar.steps), gone through before the pages before it. */
  steps: PageSteps | null;
  setBarHost(element: HTMLElement | null): void;
  /** The user going back to the pages list while a page with a side column stays open. Opening another page ends it. */
  setNavPeek(peek: boolean): void;
  toggleNav(): void;
  /** The dividers: drag to resize; the sidebar folds away when dragged past its fold point (keeping the width it had). */
  navDrag(event: ReactPointerEvent<HTMLElement>): void;
  panelDrag(event: ReactPointerEvent<HTMLElement>): void;
  resetPanelWidth(): void;
}

export function useFrame(arrangement: Arrangement, current: PageDef | undefined): Frame {
  const { phone, viewport, layout, setLayout, sheet } = arrangement;
  // One that is itself a conversation also takes the room Zirma's panel and ask bar would; Notes keeps both. On a
  // phone the panel is a sheet anyway.
  const bare = !!current?.bare;
  const solo = bare && !current?.ask;
  const panelMode: ZirmaMode = phone ? (sheet === "zirma" ? "open" : "closed") : solo ? "closed" : layout.zirma;
  const size = widths(layout, viewport, panelMode === "open");
  const navMode: NavMode = size.navMode;
  const navVisible = phone ? sheet === "nav" : navMode === "full";

  const [sideHost, setSideHost] = useState<HTMLElement | null>(null);
  const [headStart, setHeadStart] = useState<HTMLElement | null>(null);
  const [headEnd, setHeadEnd] = useState<HTMLElement | null>(null);
  const headSlots = useMemo(() => phone && headStart && headEnd ? { start: headStart, end: headEnd } : null, [phone, headStart, headEnd]);
  const [barHost, setBarHost] = useState<HTMLElement | null>(null);
  // Given back by the page that held it when it goes (its own cleanup), so another page never finds it held.
  const [held, setHeld] = useState(false);
  const [steps, setSteps] = useState<PageSteps | null>(null);
  const bar = useMemo<PageBar | null>(() => !phone && barHost ? { host: barHost, hold: setHeld, steps: setSteps } : null, [phone, barHost]);
  const [navPeek, setNavPeek] = useState(false);
  useEffect(() => setNavPeek(false), [current?.key]);
  const pageSide = !!current?.side && navVisible && !phone && !navPeek;

  const toggleNav = useCallback(() => {
    // Folded for want of room: showing it puts Zirma away, which is what makes the room.
    if (layout.nav === "full" && navMode === "hidden") setLayout({ zirma: "closed" });
    else setLayout({ nav: layout.nav === "full" ? "hidden" : "full" });
  }, [layout.nav, navMode, setLayout]);

  const navStart = useRef(layout.navW);
  const dragNav = dragHandle(size.nav, "right", (width) => {
    if (width < NAV.foldAt) setLayout({ nav: "hidden", navW: navStart.current });
    else setLayout({ nav: "full", navW: Math.min(NAV.max, Math.max(NAV.min, width)) });
  });
  const navDrag = (event: ReactPointerEvent<HTMLElement>) => { navStart.current = layout.navW; dragNav(event); };
  const panelDrag = dragHandle(size.alf, "left", (width) => setLayout({ alfW: Math.min(ALF.max, Math.max(ALF.min, width)) }));
  const resetPanelWidth = () => setLayout({ alfW: ALF.def });

  return {
    bare, solo, panelMode, navMode, navVisible, size, barHere: !phone && !solo && panelMode === "closed",
    pageSide, sideHost: current?.side && navVisible && !phone ? sideHost : null, setSideHost,
    headSlots, setHeadStart, setHeadEnd, setNavPeek, bar, held: !!bar && held, steps: bar ? steps : null, setBarHost,
    toggleNav, navDrag, panelDrag, resetPanelWidth,
  };
}
