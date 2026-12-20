/** The drafts the user wrote themselves (model.ts `OwnDraft`), kept in this browser. */
import { useSyncExternalStore } from "react";
import { newRequestId } from "../../api.ts";
import type { SendInput } from "@zirma/module-mail/types";
import type { OwnDraft } from "./model.ts";
import { stored, storedJson, storeJson } from "../../stored.ts";
const OWN_KEY = "zirma.mail.drafts";
function readOwn(): OwnDraft[] {
  const kept = storedJson(OWN_KEY);
  return Array.isArray(kept) ? kept.filter((draft): draft is OwnDraft => !!draft && typeof draft.key === "string" && Array.isArray(draft.input?.to) && typeof draft.input.body === "string") : [];
}
/** The user's own drafts, kept on this device so a reload or a failed send does not lose the words. Every tab and
 * window of the device shows the same drafts: what one keeps, changes or sends, the others follow. */
export interface OwnDrafts {
  own: OwnDraft[];
  /** Keeps a draft as a new version, in place of any with its key. */
  put(draft: OwnDraft): OwnDraft;
  /** The user changed `shown`, the version on their screen, to `input`. A version another tab kept since, or sent,
   * is not overwritten: the edit is refused, and this tab shows the drafts as they are kept now. */
  edit(shown: OwnDraft, input: SendInput): void;
  drop(draft: OwnDraft): void;
}

const sameVersion = (one: OwnDraft, other: OwnDraft) => one.key === other.key && one.at === other.at && one.requestId === other.requestId;

/** The drafts as this tab knows them: as kept, and as changed here or in another tab or window since. */
let drafts = readOwn();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const emit = () => listeners.forEach((listener) => listener());
addEventListener("storage", (event) => {
  if (event.key !== OWN_KEY && event.key !== null) return;
  drafts = readOwn();
  emit();
});
/** Each change is made to the list as it is kept now, which can be newer than what this tab has heard of; to this
 * tab's own when nothing is kept (stored.ts: then the drafts last until the page closes). */
function change(next: (now: OwnDraft[]) => OwnDraft[]): void {
  drafts = next(stored(OWN_KEY) === null ? drafts : readOwn());
  storeJson(OWN_KEY, drafts);
  emit();
}

function put(draft: OwnDraft): OwnDraft {
  const saved = { ...draft, requestId: draft.requestId ?? newRequestId() };
  change((now) => [...now.filter((other) => other.key !== draft.key), saved]);
  return saved;
}
function edit(shown: OwnDraft, input: SendInput): void {
  change((now) => now.some((other) => sameVersion(other, shown))
    ? [...now.filter((other) => other.key !== shown.key), { key: shown.key, at: shown.at, input, requestId: newRequestId() }]
    : now);
}
function drop(draft: OwnDraft): void {
  // A response for an older version must never erase a newer edit from another window.
  change((now) => now.filter((other) => !sameVersion(other, draft)));
}

export function useOwnDrafts(): OwnDrafts {
  const own = useSyncExternalStore(subscribe, () => drafts);
  return { own, put, edit, drop };
}
