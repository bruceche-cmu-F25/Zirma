/** A value that puts itself down a while after it was last set: a toast, a line that waits a moment for an answer. */
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

export function useTransient<T>(ms: number): [T | null, Dispatch<SetStateAction<T | null>>] {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    if (value === null) return;
    const timer = window.setTimeout(() => setValue(null), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return [value, setValue];
}
