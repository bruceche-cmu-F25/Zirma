/** 「收进链接」 beside a web address alone on a line of a reply (shell/keepLink.ts): small and quiet, after the link;
 * gone once the address is among the saved links, and where there are none to keep it in. */
import { t } from "../i18n/index.ts";
import { Icon } from "./icons.tsx";
import { useKeepLink } from "./keepLink.ts";
import "./keep-link.css";

export function KeepLinkButton({ url }: { url: string }) {
  const keep = useKeepLink();
  if (!keep || keep.saved(url)) return null;
  return (
    <button type="button" className="keep-link" title={t("keep.title")} onClick={() => keep.save(url)}>
      <Icon name="plus" /><span>{t("keep.button")}</span>
    </button>
  );
}
