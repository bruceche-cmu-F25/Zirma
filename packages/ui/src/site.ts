/** A web address as a person reads it: its site, without "www." ("github.com"); null when it is not an address. */
export function siteOf(url: string): string | null {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return null; }
}
