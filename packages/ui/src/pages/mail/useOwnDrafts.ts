/** The drafts the user wrote themselves (model.ts `OwnDraft`), kept in this browser. */
import { useCallback, useState } from "react";
import { newRequestId } from "../../api.ts";
import type { OwnDraft } from "./model.ts";
import { storedJson, storeJson } from "../../stored.ts";
const OWN_KEY = "zirma.mail.drafts";
function readOwn(): OwnDraft[] {
  const kept = storedJson(OWN_KEY);
  return Array.isArray(kept) ? kept.filter((draft): draft is OwnDraft => !!draft && typeof draft.key === "string" && Array.isArray(draft.input?.to) && typeof draft.input.body === "string") : [];
}
/** The user's own drafts, kept on this device so a reload or a failed send does not lose the words. */
export interface OwnDrafts {
  own: OwnDraft[];
  put(draft: OwnDraft): OwnDraft;
  drop(draft: OwnDraft): void;
}

export function useOwnDrafts(): OwnDrafts {
  const [own, setOwn] = useState(readOwn);
  const change = useCallback((next: (now: OwnDraft[]) => OwnDraft[]) => {
    // Merge into the latest saved list, but keep this editor on the version the user actually saw.
    storeJson(OWN_KEY, next(readOwn()));
    setOwn(next);
  }, []);
  const put = useCallback((draft: OwnDraft) => {
    const saved = { ...draft, requestId: draft.requestId ?? newRequestId() };
    change((now) => [...now.filter((other) => other.key !== draft.key), saved]);
    return saved;
  }, [change]);
  const drop = useCallback((draft: OwnDraft) => {
    // A response for an older version must never erase a newer edit from another window.
    change((now) => now.filter((other) => other.key !== draft.key || other.at !== draft.at || other.requestId !== draft.requestId));
  }, [change]);
  return { own, put, drop };
}
