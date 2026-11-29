import { useCallback, useEffect, useRef, useState } from "react";
import type { StateResponse } from "@zirma/protocol";
import { useClient } from "../client.tsx";
import { SHOW_FIRST_RUN } from "../firstRunEvent.ts";
import type { TourStop } from "../shell/FirstRun.tsx";
import type { NavMode } from "../shell/layout.ts";
import type { Arrangement } from "./useArrangement.ts";
import type { Route } from "./usePages.ts";

export interface Opening {
  /** What the user is called, as this window knows it now. */
  name: string | null;
  saveName(next: string): Promise<void>;
  /** The first run (shell/FirstRun.tsx) is on screen. */
  firstRun: boolean;
  /** The walk round at the end of the first run: bring each place onto the screen before the figure points at it. */
  showStop(stop: TourStop): void;
  endFirstRun(): void;
  /** A returning user is being greeted over the page they opened. */
  greet: boolean;
  endGreeting(): void;
}

/** What is put in front of the workspace when it opens: the first run for someone new, a greeting for someone
 * returning, and nothing for someone who came for one thing a notification pointed at. */
export function useOpening({ state, go, arrangement }: {
  state: StateResponse;
  go: Route["go"];
  arrangement: Pick<Arrangement, "phone" | "layout" | "setLayout" | "setSheet" | "setAsking">;
}): Opening {
  const api = useClient();
  const { phone, layout, setLayout, setSheet, setAsking } = arrangement;
  const savedName = state.settings?.preferredName ?? null;
  const [name, setName] = useState(savedName);
  useEffect(() => setName(savedName), [savedName]);
  // Use the confirmed response immediately, even before the settings event reaches this window.
  const saveName = async (next: string) => {
    const saved = await api.settings({ preferredName: next });
    setName(saved.preferredName);
  };

  // Opened on a thing a notification pointed at: nothing is put in front of it.
  const direct = useRef(!!new URLSearchParams(window.location.hash.slice(1)).get("item"));
  // The first run is owed until the home node says it was finished or skipped; and again, on this device, when
  // Settings asks for it.
  const [firstRunOver, setFirstRunOver] = useState(false);
  const [firstRunAgain, setFirstRunAgain] = useState(false);
  useEffect(() => {
    const show = () => { setFirstRunOver(false); setFirstRunAgain(true); };
    window.addEventListener(SHOW_FIRST_RUN, show);
    return () => window.removeEventListener(SHOW_FIRST_RUN, show);
  }, []);
  const firstRun = firstRunAgain || (!firstRunOver && state.settings?.firstRunAt === null && !direct.current);

  // Greet returning users over the page they opened. A name given later belongs to the first meeting.
  const [opening, setOpening] = useState(() => !direct.current);
  const knewName = useRef(!!savedName);
  const greet = opening && knewName.current && !!name && !firstRun;
  const endGreeting = useCallback(() => setOpening(false), []);

  // The sidebar goes back to how it was left when the walk is over.
  const navBefore = useRef<NavMode | null>(null);
  const showStop = useCallback((stop: TourStop) => {
    setSheet(null);
    setAsking(false);
    if (navBefore.current === null) navBefore.current = layout.nav;
    if (stop === "today") go({ page: "core.today", item: null });
    if (!phone) setLayout(stop === "inbox" || stop === "pages" ? { nav: "full", zirma: "closed" } : { zirma: "closed" });
  }, [phone, layout.nav, go, setLayout, setSheet, setAsking]);
  const endFirstRun = useCallback(() => {
    setFirstRunOver(true);
    setFirstRunAgain(false);
    setOpening(false);
    if (navBefore.current !== null) setLayout({ nav: navBefore.current });
    navBefore.current = null;
  }, [setLayout]);

  return { name, saveName, firstRun, showStop, endFirstRun, greet, endGreeting };
}
