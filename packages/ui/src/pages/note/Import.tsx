/** "Import" (docs/design/notes-study.md 4.2): files and web addresses to explain, and where their pages go, in a card
 * over the blurred page. "Next" puts them in the notes and shows the list (Batch.tsx); nothing goes to a model before
 * the list's start. */
import { useRef, useState } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { Select } from "../../shell/Select.tsx";
import { count } from "./Tidy.tsx";

export function ImportCard({ pages, at, onNext, onClose }: {
  /** The user's pages, to choose where the new pages go. */
  pages: readonly NotePage[];
  /** The open page, the first choice of where. */
  at: string | null;
  onNext(input: { parent: string; files: File[]; urls: string[] }): void;
  onClose(): void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [urls, setUrls] = useState("");
  const yours = pages.filter((page) => !page.zirma && page.file !== false);
  const [parent, setParent] = useState(at && yours.some((page) => page.id === at) ? at : "");
  const pick = useRef<HTMLInputElement>(null);
  const addresses = urls.split(/\s+/).filter((one) => /^https?:\/\/\S+$/i.test(one));
  const options = [{ value: "", label: t("notes.import.top") }, ...yours.map((page) => ({ value: page.id, label: page.id.split("/").join(" / ") }))];
  return (
    <Pop onClose={onClose}>
      <div className="ev-edit nt-import" role="dialog" aria-label={t("notes.import.title")}>
        <div className="nt-slide-head">
          <b>{t("notes.import.title")}</b>
          <button type="button" className="nt-ib" onClick={onClose} aria-label={t("common.cancel")}><Icon name="close" /></button>
        </div>
        <label className="nt-import-lab">{t("notes.import.files")}</label>
        <div className="nt-import-files">
          {files.map((file) => <span key={file.name}><Icon name="clip" />{file.name}</span>)}
          <button type="button" className="nt-btn" onClick={() => pick.current?.click()}>{files.length ? t("notes.import.chosen", { n: count(files.length) }) : t("notes.import.choose")}</button>
          <input ref={pick} type="file" multiple hidden onChange={(event) => { setFiles([...(event.target.files ?? [])]); event.target.value = ""; }} />
        </div>
        <label className="nt-import-lab" htmlFor="nt-import-urls">{t("notes.import.urls")}</label>
        <textarea id="nt-import-urls" className="nt-import-urls" rows={3} value={urls} placeholder="https://" spellCheck={false} onChange={(event) => setUrls(event.target.value)} />
        <label className="nt-import-lab">{t("notes.import.under")}</label>
        <Select label={t("notes.import.under")} value={parent} options={options} onChange={setParent} className="nt-import-where"
          search={{ placeholder: t("notes.import.find"), none: t("notes.import.findNone") }} />
        <div className="nt-batch-foot">
          <span>{t("notes.import.note")}</span>
          <button type="button" className="nt-btn" onClick={onClose}>{t("common.cancel")}</button>
          <button type="button" className="nt-btn nt-pri" disabled={!files.length && !addresses.length} onClick={() => onNext({ parent, files, urls: addresses })}>{t("notes.import.next")}</button>
        </div>
      </div>
    </Pop>
  );
}
