import { t } from "../i18n/index.ts";
import { useTransient } from "../transient.ts";
import { Icon } from "./icons.tsx";

export type Copied = "copied" | "manual";

/** Copies `text` to the clipboard: "copied", or "manual" where the browser refuses (permission denied, or a page not
 * served over HTTPS, which has no clipboard at all). */
export async function copyText(text: string): Promise<Copied> {
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "manual";
  }
}

/** What a copy says for a moment: copied (a tick, gone soon), or, where the browser refuses, to select the text by
 * hand (words to read, so longer). */
export const useCopyFeedback = () => useTransient<Copied>((done) => (done === "copied" ? 1600 : 4000));

/** Copies `text`; for a moment the icon is a tick and the label says it was copied (or, where the browser refuses,
 * to select the text by hand). */
export function CopyButton({ text, label, className, showLabel }: { text: () => string; label: string; className?: string; showLabel?: boolean }) {
  const [done, setDone] = useCopyFeedback();
  const said = done === "copied" ? t("conv.copied") : done === "manual" ? t("conv.copyManually") : label;
  return (
    <button type="button" className={`copy-btn${className ? ` ${className}` : ""}`} data-done={done ?? undefined} aria-label={said} title={said}
      onClick={(event) => {
        event.stopPropagation();
        void copyText(text()).then(setDone);
      }}>
      <Icon name={done === "copied" ? "check" : "copy"} />
      {showLabel
        ? <span role="status">{done === "copied" ? t("conv.copied") : label}</span>
        : <span className="sr-only" role="status">{done ? said : ""}</span>}
    </button>
  );
}
