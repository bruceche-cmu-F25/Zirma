/** A value that puts itself down a while after it was last set: a toast, a line that waits a moment for an answer.
 * `ms` may depend on the value (a tick is seen at once; words to act on need longer). */
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

export function useTransient<T>(ms: number | ((value: T) => number)): [T | null, Dispatch<SetStateAction<T | null>>] {
  const [value, setValue] = useState<T | null>(null);
  const wait = value === null ? 0 : typeof ms === "function" ? ms(value) : ms;
  useEffect(() => {
    if (value === null) return;
    const timer = window.setTimeout(() => setValue(null), wait);
    return () => window.clearTimeout(timer);
  }, [value, wait]);
  return [value, setValue];
}
