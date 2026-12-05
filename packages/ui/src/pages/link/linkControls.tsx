import { useState, type ReactNode } from "react";

export function linkFileUrl(key?: string) {
  return key ? "/api/modules/link/files/" + encodeURIComponent(key) : undefined;
}

/** A site's own icon, kept and served by the home node (never asked of the site from here); `fallback` until it
 * loads, and for good when there is none. */
export function SiteIcon({ icon, fallback }: { icon: string | undefined; fallback: ReactNode }) {
  const [broken, setBroken] = useState(false);
  const src = linkFileUrl(icon);
  if (!icon || broken) return <>{fallback}</>;
  return <img className="lk-icon" src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />;
}
