/** The Links page's side of 「收进链接」 (shell/keepLink.ts): whether an address is saved already, by the form the
 * links keep it in (normalizeUrl), and keeping one, said in the bottom line with a way to take it back. A new object
 * whenever the saved links change, so what shows the button draws again. */
import { useMemo } from "react";
import type { Clip, LinksSnapshot } from "@zirma/module-links/types";
import { normalizeUrl } from "@zirma/module-links/url";
import { useClient } from "../../client.tsx";
import { opResult } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import type { KeepLink } from "../../shell/keepLink.ts";
import { useTell } from "../../shell/Tell.tsx";

const keptForm = (url: string) => { try { return normalizeUrl(url); } catch { return null; } };

/** Says that a link was kept (`done`), with a way to take it back; or that it was there already. */
export function sayKept(api: ReturnType<typeof useClient>, tell: ReturnType<typeof useTell>, { clip, existing }: { clip: Clip; existing: boolean }, done: string): void {
  if (existing) { tell.say({ text: t("keep.already") }); return; }
  tell.say({
    text: done,
    undo: () => void api.op("link.remove", { id: clip.id }).then((answer) => { opResult(answer); tell.say({ text: t("keep.undone") }); }, (error: unknown) => tell.failed(error)),
  });
}

export function useKeepLinks(links: LinksSnapshot | undefined): KeepLink | null {
  const api = useClient();
  const tell = useTell();
  return useMemo(() => {
    if (!links) return null;
    const saved = new Set(links.clips.map((clip) => clip.url));
    const save = (url: string) => {
      void api.op("link.save", { url }).then((response) => {
        sayKept(api, tell, opResult(response) as { clip: Clip; existing: boolean }, t("keep.done"));
      }, (error: unknown) => tell.failed(error, { retry: () => save(url) }));
    };
    return { saved: (url) => { const form = keptForm(url); return form !== null && saved.has(form); }, save };
  }, [links, api, tell]);
}
