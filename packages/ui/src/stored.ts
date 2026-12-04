/** What this device keeps for itself in localStorage: a width, a view, the projects unfolded, the last address. Each
 * is a convenience. localStorage may be unavailable (site data blocked, some private windows): then nothing is kept,
 * every read is empty, and the page works the same, remembering only until it closes. */

/** The text kept under `key`, or null. */
export function stored(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

/** Keeps `value` under `key`; null forgets it. */
export function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* not kept: it lasts until the page closes */ }
}

/** What `storeJson` kept under `key`, as it was read: the caller checks its shape. Undefined when there is nothing
 * or it is not JSON. */
export function storedJson(key: string): unknown {
  const text = stored(key);
  if (text === null) return undefined;
  try { return JSON.parse(text); } catch { return undefined; }
}

export function storeJson(key: string, value: unknown): void {
  store(key, JSON.stringify(value));
}

/** A list of names kept with `storeJson` (the projects unfolded, the calendars hidden); empty when there is none. */
export function storedNames(key: string): string[] {
  const value = storedJson(key);
  return Array.isArray(value) ? value.filter((name): name is string => typeof name === "string") : [];
}
