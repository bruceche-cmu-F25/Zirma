/** What the page says back after something was done to a message or a draft: one line that goes away by itself,
 * and one for what went wrong, which stays until the next thing is tried. */
import { useCallback, useEffect, useState } from "react";

/** How long a line that says something went well stays. */
const SAID_MS = 5000;

export interface Notice {
  said: string | null;
  error: string | null;
  say(words: string | null): void;
  fail(words: string | null): void;
  /** Before trying something new: neither line is about it. */
  clear(): void;
}

export function useNotice(): Notice {
  const [said, say] = useState<string | null>(null);
  const [error, fail] = useState<string | null>(null);
  useEffect(() => {
    if (!said) return;
    const timer = window.setTimeout(() => say(null), SAID_MS);
    return () => window.clearTimeout(timer);
  }, [said]);
  const clear = useCallback(() => { say(null); fail(null); }, []);
  return { said, error, say, fail, clear };
}
