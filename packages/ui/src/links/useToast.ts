/** The line at the foot of the page that says what was just done, with a way to take it back; it leaves by itself. */
import { useEffect, useState } from "react";

const TOAST_MS = 6000;

export interface Said { text: string; undo?: () => void }

export function useToast(): { said: Said | null; say(said: Said | null): void } {
  const [said, say] = useState<Said | null>(null);
  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => say(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [said]);
  return { said, say };
}
