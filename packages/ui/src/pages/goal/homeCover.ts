/** What a long-term thing's Home reads from and writes to its cover (the folder's own page, workbench.md §16.4): its
 * links, the user's own, and the notes and links pinned on the Home (desk.md v0.5 §3.1, v0.7 §3.1). The cover is where
 * they are written so they go with the thing; Inside.tsx draws them. */
import { useEffect, useRef, useState } from "react";
import type { GoalOp, GoalSummary } from "@zirma/module-goals/types";
import type { Clip } from "@zirma/module-links/types";
import { normalizeUrl, parseLinkPaste } from "@zirma/module-links/url";
import { kindNow, linksOf, parsePage, widgetOf, withLink, withoutLink, withPin, withPinOrder, type DoorTo } from "@zirma/module-notes/markdown";
import type { PageDetail } from "@zirma/module-notes/types";
import { useClient } from "../../client.tsx";
import { opResult, quietly, refusal } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { useOpAnswer } from "../../shell/useOpAnswer.ts";
import { useNotesAddresses } from "../note/addresses.ts";
import { hostOf } from "../note/widgets/where.ts";
import type { HomeLink, PinBlock } from "./Home.tsx";

/** What the thing's cover holds for its Home (its `links` block: workbench.md §16.4, desk.md v0.7 §3.1): its web links,
 * the user's own, in their order, each said pinned or not; and the pages of the notes pinned there, by their path in the
 * folder, in their order. Read again when the cover changes. None while there is no cover, or while it cannot be read. */
export interface CoverHolds { links: readonly HomeLink[]; pages: readonly string[] }
const HOLDS_NONE: CoverHolds = { links: [], pages: [] };
export function useCoverHolds(cover: string | null, version: string): CoverHolds {
  const api = useClient();
  const [holds, setHolds] = useState<CoverHolds>(HOLDS_NONE);
  useEffect(() => {
    if (!cover) { setHolds(HOLDS_NONE); return; }
    let live = true;
    void quietly(api.query<PageDetail>("note.page", { id: cover }).then((found) => {
      if (!live) return;
      const links: HomeLink[] = [], pages: string[] = [];
      for (const { block } of parsePage(found.text).blocks) {
        const widget = widgetOf(block);
        if (!widget || kindNow(widget.kind) !== "links") continue;
        for (const { link } of linksOf(widget)) {
          if (link.found !== undefined) continue;
          if (link.to.kind === "web") links.push({ url: link.to.url, name: link.name || hostOf(link.to.url), ...(link.pin ? { pin: true } : {}) });
          else if (link.pin) pages.push(link.to.target.trim());
        }
      }
      setHolds({ links, pages });
    }), "best-effort"); // A view of the cover: unread, the blocks show what the notes and the Desk have.
    return () => { live = false; };
  }, [api, cover, version]);
  return holds;
}

/** One address and another, as Links keeps them (one form for two ways of writing the same page). An address Links
 * cannot read is kept as it was written: it is then only the same as itself, which is all a comparison needs. */
export const keptAddress = (url: string) => { try { return normalizeUrl(url); } catch { return url; } };
export const sameAddress = (a: string, b: string) => keptAddress(a) === keptAddress(b);

/** The thing's cover written: `change` applied to its text as just read and saved over that version; the folder's cover
 * made first where it has none and `make` says so. Answers the cover's id when it changed, false when the change had
 * nothing to do, null when the cover could not be made (said already). The Home writes its links and its pins here. */
function useCoverWrite(thing: string, cover: string | null, onWritten: () => void) {
  const api = useClient();
  const notes = useNotesAddresses();
  const goalOp = useOpAnswer<GoalOp, { error?: string; code?: string; page?: string }>();
  const tell = useTell();
  // A cover made here stands for the one the folder will list, until it does.
  const made = useRef<string | null>(null);
  return async (change: (text: string) => string | null, make = true): Promise<string | false | null> => {
    let page = cover ?? made.current;
    if (!page) {
      if (!make) return false;
      const answer = await goalOp("goal.page", { id: thing, which: "bench" });
      if (answer.error || !answer.page) { tell.failed(refusal(answer)); return null; }
      page = made.current = answer.page;
    }
    const read = await api.query<PageDetail>("note.page", { id: page });
    const text = change(read.text);
    if (text === null) return false;
    const saved = await notes.save({ library: read.library, id: page, base: read.fp, text });
    if (!saved.ok) throw new Error(saved.reason === "changed" ? t("goals.edit.changed") : t("goals.edit.notSaved"));
    onWritten();
    return page;
  };
}

/** The Home's way to add to the thing's links (desk.md v0.5 §3.1): the address is saved in Links (the same address again
 * is the same link there) and written at the end of the cover's links, as the cover's own 「存一条」 does (BenchLinks);
 * a folder with no cover yet gets one first. Taken back, the row goes, and the link in Links too when this press saved
 * it. Answers false for words that are no address. */
export function useAddLink(thing: string, cover: string | null, onWritten: () => void): (said: string) => Promise<boolean> {
  const api = useClient();
  const write = useCoverWrite(thing, cover, onWritten);
  const tell = useTell();
  const act = useAct();
  return async (said) => {
    const paste = parseLinkPaste(said);
    if (!paste) return false;
    await act(async () => {
      const { clip, existing } = opResult(await api.op("link.save", { url: paste.url, ...(paste.title ? { sharedTitle: paste.title } : {}), ...(paste.note ? { note: paste.note } : {}) })) as { clip: Clip; existing: boolean };
      const wrote = await write((text) => withLink(text, { name: "", to: { kind: "web", url: clip.url }, pin: false }, sameAddress));
      if (wrote === null) return;
      if (wrote === false) { tell.say({ text: t("bench.links.had") }); return; }
      tell.say({
        text: t(existing ? "bench.links.put" : "bench.links.saved"),
        undo: act(async () => { await write((text) => withoutLink(text, clip.url, sameAddress), false); if (!existing) opResult(await api.op("link.remove", { id: clip.id })); }),
      });
    })();
    return true;
  };
}

/** Pinning on the Home (desk.md v0.7 §3.1): a page of the folder (by its path in it) or a web page pinned or no longer,
 * and the pinned ones put in a new order, written in the cover's links (`| pin`), so they go with the thing. */
export function usePins(thing: GoalSummary, cover: string | null, onWritten: () => void) {
  const write = useCoverWrite(thing.id, cover, onWritten);
  const act = useAct();
  const toOf = (kind: PinBlock, one: string): DoorTo => (kind === "links" ? { kind: "web", url: one } : { kind: "page", target: one.slice(thing.folder.length + 1) });
  return {
    pin: (kind: PinBlock, one: string, pin: boolean) => act(async () => { await write((text) => withPin(text, toOf(kind, one), pin, sameAddress), pin); })(),
    order: (kind: PinBlock, ones: readonly string[]) => act(async () => { await write((text) => withPinOrder(text, ones.map((one) => toOf(kind, one)), sameAddress), false); })(),
  };
}
