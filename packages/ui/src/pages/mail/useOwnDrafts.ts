/** The drafts the user wrote themselves (model.ts `OwnDraft`), kept in this browser. */
import { useCallback, useState } from "react";
import type { OwnDraft } from "./model.ts";
const OWN_KEY = "zirma.mail.drafts";
function readOwn(): OwnDraft[] {
  try {
    const kept = JSON.parse(localStorage.getItem(OWN_KEY) ?? "[]") as unknown;
    return Array.isArray(kept) ? kept.filter((draft): draft is OwnDraft => !!draft && typeof draft.key === "string" && Array.isArray(draft.input?.to) && typeof draft.input.body === "string") : [];
  } catch { return []; }
}
/** The user's own drafts, kept on this device so a reload or a failed send does not lose the words. */
export interface OwnDrafts { own: OwnDraft[]; put(draft: OwnDraft): void; drop(key: string): void }

export function useOwnDrafts(): OwnDrafts {
  const [own, setOwn] = useState<OwnDraft[]>(readOwn);
  const change = useCallback((next: (now: OwnDraft[]) => OwnDraft[]) => setOwn((now) => {
    const made = next(now);
    try { localStorage.setItem(OWN_KEY, JSON.stringify(made)); } catch { /* private mode: kept while the page is open */ }
    return made;
  }), []);
  const put = useCallback((draft: OwnDraft) => change((now) => [...now.filter((other) => other.key !== draft.key), draft]), [change]);
  const drop = useCallback((key: string) => change((now) => now.filter((other) => other.key !== key)), [change]);
  return { own, put, drop };
}
