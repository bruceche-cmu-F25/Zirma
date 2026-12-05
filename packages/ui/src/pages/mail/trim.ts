/** What of a mail's text is folded away when it opens: the earlier mail it quotes, and the sender's signature, as
 * mail programs fold them. Pure: text in, text out. */

/** The text shown at once, what is folded under it, and what that is. */
export interface Trimmed { shown: string; rest: string; kind: "quote" | "signature" }

/** "On Tue, Dec 2, 2026 at 10:14 AM Leo <leo@…> wrote:", "在 2026年12月2日周二 10:14，Leo <leo@…> 写道：". A line that
 * says someone wrote is only taken for one when it carries a date or time (a digit). */
const WROTE = /(?:\bwrote|写道|寫道|schrieb|a écrit|escribió|が書きました)\s*[:：]\s*$/i;
/** Outlook's line over an answered mail. */
const ORIGINAL = /^\s*-{2,}\s*(?:original message|原始邮件|原始郵件)\s*-{2,}\s*$/i;
/** The line over a forwarded mail. What is forwarded is what the mail is for, so nothing in it is folded. */
const FORWARDED = /^\s*-{2,}\s*(?:forwarded message|begin forwarded message|转发的邮件|轉寄的郵件|已转发邮件)\s*-{2,}\s*$|^\s*begin forwarded message\s*:\s*$/i;
/** "Fwd: …", "FW: …", "转发：…": a forwarded mail, whatever its text looks like. */
const FORWARD_SUBJECT = /^\s*(?:fwd?|转发|轉寄|轉發)\s*[:：]/i;
const FROM = /^\s*\*?(?:from|发件人|寄件者|寄件人)\s*\*?\s*[:：]/i;
const SENT = /^\s*\*?(?:sent|date|发送时间|时间|日期|寄件日期)\s*\*?\s*[:：]/i;
const QUOTED = /^\s*>/;

function quoteStart(lines: string[]): number {
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (WROTE.test(line)) {
      if (/\d/.test(line)) return index;
      // The line saying who wrote, broken in two by the mail program that wrapped it.
      const before = lines[index - 1] ?? "";
      if (before.trim() && /\d/.test(before)) return index - 1;
    }
    if (ORIGINAL.test(line) || /^\s*_{10,}\s*$/.test(line) && FROM.test(lines[index + 1] ?? "")) return index;
    if (FROM.test(line) && lines.slice(index + 1, index + 4).some((next) => SENT.test(next))) return index;
    // Quoted lines that run to the end, as the last part of an answer.
    if (QUOTED.test(line) && lines.slice(index).every((rest) => QUOTED.test(rest) || !rest.trim())) return index;
  }
  return -1;
}

/** Where the signature starts: the `-- ` line mail programs put above it. */
const signatureStart = (lines: string[]) => lines.findIndex((line) => line.trimEnd() === "--");

/** The text with its quoted mail and signature folded, or null when nothing would be left to fold or to show. A
 * forwarded mail is never folded: its forwarded part, and any signature above it, would be hidden with the rest. */
export function trimMail(text: string, subject = ""): Trimmed | null {
  const lines = text.split("\n");
  if (FORWARD_SUBJECT.test(subject) || lines.some((line) => FORWARDED.test(line))) return null;
  const quote = quoteStart(lines), signature = signatureStart(lines);
  const cuts = [quote, signature].filter((cut) => cut > 0);
  if (!cuts.length) return null;
  const cut = Math.min(...cuts);
  const shown = lines.slice(0, cut).join("\n").trimEnd(), rest = lines.slice(cut).join("\n").trim();
  if (!shown.trim() || !rest) return null;
  return { shown, rest, kind: quote >= cut ? "quote" : "signature" };
}
