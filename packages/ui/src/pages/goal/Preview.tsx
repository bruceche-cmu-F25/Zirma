/** A read-only look at a material. Never navigate the one native browser pane for a preview. */
import { useEffect, useState } from "react";
import { parsePage } from "@zirma/module-notes/markdown";
import type { PageDetail } from "@zirma/module-notes/types";
import { useClient } from "../../client.tsx";
import { t } from "../../i18n/index.ts";
import { Markdown } from "../../markdown/Markdown.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { Icon } from "../../shell/icons.tsx";
import { canReplace, halfOf, isPage, isWeb, sidesOf, type Half, type OnDesk } from "./onDesk.ts";

export function Preview({ desk, target, name, titleOf, dismiss, place }: {
  desk: OnDesk; target: string; name: string; titleOf(page: string): string;
  dismiss(): void; place(to: Half | "add" | "new"): void;
}) {
  const api = useClient();
  const [body, setBody] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!isPage(target)) return;
    let live = true;
    void api.query<PageDetail>("note.page", { id: target }).then(page => {
      if (!live) return;
      if (typeof page.text !== "string") { setFailed(true); return; }
      const parsed = parsePage(page.text);
      setBody(parsed.body.slice(parsed.front?.end ?? 0));
    }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [api, target]);
  const add = (!desk.main || !desk.beside) && (isPage(target) || !!desk.main);
  return (
    <Pop onClose={dismiss}>
      <section className="ev-edit gl-card gl-preview" role="dialog" aria-modal="true" aria-label={titleOf(target)}>
        <div className="gl-preview-head"><b>{titleOf(target)}</b><button type="button" className="nt-ib" onClick={dismiss} aria-label={t("common.cancel")}><Icon name="close" /></button></div>
        <div className="gl-preview-body">
          {failed ? <p role="alert">{t("notes.failed")}</p> : isWeb(target) ? target : body !== null ? <Markdown text={body} reading /> : "…"}
        </div>
        {!failed && <div className="gl-choices">
          <small>{name}</small>
          {sidesOf(desk).map(one => {
            if (!one) return null;
            const half = halfOf(desk, one.page)!;
            return canReplace(desk, half, target) && <button type="button" key={half} className="nt-btn" data-half={half} onClick={() => place(half)}>{t("desks.replace", { name: titleOf(one.page) })}</button>;
          })}
          {add && <button type="button" className="nt-btn" data-add="" onClick={() => place("add")}>{t("desk.beside")}</button>}
          <button type="button" className="nt-btn" data-new="" onClick={() => place("new")}>{t("desks.separate")}</button>
        </div>}
      </section>
    </Pop>
  );
}
