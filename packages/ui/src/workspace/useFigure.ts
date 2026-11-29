import { useEffect, useState } from "react";
import type { StateResponse } from "@zirma/protocol";
import type { FigureState } from "../entity/tesseract.js";
import { useWriting } from "../live.ts";
import { figureState } from "../shell/ZirmaPanel.tsx";
import type { QuickTalkState } from "../voice/useQuickTalk.ts";

/** How long the figure says hello when the workspace opens. */
const GREETING_MS = 2600;

/** The value once it has held still for `ms`: a state that lasts a moment (a reply ends a beat before its run
 * does) should not make the figure morph there and back. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** Zirma's look in the workspace: telling the user something comes first, then listening to them, then what the
 * open conversation is doing. `setSpeaking` is for whoever is saying something (shell/Says.tsx). */
export function useFigure(state: StateResponse, selected: string | null, quick: QuickTalkState): { figure: FigureState; setSpeaking(look: FigureState | null): void } {
  const writing = useWriting();
  const [greeting, setGreeting] = useState(true);
  useEffect(() => { const timer = window.setTimeout(() => setGreeting(false), GREETING_MS); return () => window.clearTimeout(timer); }, []);
  const settled = useSettled(figureState(state, selected, writing, greeting), 250);
  const [speaking, setSpeaking] = useState<FigureState | null>(null);
  const listening: FigureState | null = quick === "recording" || quick === "starting" ? "listen"
    : quick === "transcribing" || quick === "sending" || quick === "waiting" ? "think" : null;
  return { figure: speaking ?? listening ?? settled, setSpeaking };
}
