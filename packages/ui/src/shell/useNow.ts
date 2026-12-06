/** The time, told again every `everyMs` while `on`, and at once when the window is seen again (a timer sleeps with a
 * hidden window): what moves by itself, "in 1h 50m", the line marking now, how long a reply has been working. */
import { useEffect, useState } from "react";

export function useNow(everyMs: number, on = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    const seen = () => { if (!document.hidden) setNow(Date.now()); };
    document.addEventListener("visibilitychange", seen);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", seen); };
  }, [everyMs, on]);
  return now;
}
