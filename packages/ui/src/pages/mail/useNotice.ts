/** What the page says back after something was done to a message or a draft: a line at the foot of the window that
 * goes away by itself (shell/Tell.tsx), and one on the page for what went wrong, which stays until the next thing is
 * tried. */
import { useCallback, useState } from "react";
import { useTell } from "../../shell/Tell.tsx";

export interface Notice {
  error: string | null;
  say(words: string): void;
  fail(words: string | null): void;
  /** Before trying something new: the line about what went wrong is not about it. */
  clear(): void;
}

export function useNotice(): Notice {
  const tell = useTell();
  const [error, fail] = useState<string | null>(null);
  const say = useCallback((words: string) => tell.say({ text: words }), [tell]);
  const clear = useCallback(() => fail(null), []);
  return { error, say, fail, clear };
}
