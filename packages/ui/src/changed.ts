/** True in the render where `key` differs from the one before: state that belonged to the old value is reset right
 * there, so no frame draws it with the new one (react.dev, "Adjusting some state when a prop changes"). Call it on
 * every render, then reset what it guards: `if (useChanged(item.id)) setError(null);`. */
import { useState } from "react";

export function useChanged(key: unknown): boolean {
  const [seen, setSeen] = useState(key);
  if (Object.is(seen, key)) return false;
  setSeen(key);
  return true;
}
