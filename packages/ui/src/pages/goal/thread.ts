/** What a theme's main thread is drawn with (docs/design/desk.md §17.3): which conversation it is, what stands in it before
 * anything is said, what each of its turns draws under it and what the user said in one. Inside.tsx makes it, TalkSheet.tsx
 * hands it to the conversation that is the thread; any other conversation draws none of this. */
import { createContext, type ReactNode } from "react";
import type { TurnShown } from "../../conversation/Conversation.tsx";

export interface Thread {
  /** Null while nothing has been said in it. */
  id: string | null;
  blank: ReactNode;
  under(turn: TurnShown): ReactNode;
  said(runId: string): string | undefined;
}
export const ThreadContext = createContext<Thread | null>(null);
