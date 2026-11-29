/** What a run read of the calendar, from what `calendar_list` said (the record of a run's sources, shown under a
 * brief). The format read here is this module's own (describeEvents). */
import type { ToolRead } from "@zirma/module-kit";

type ReadEvent = { id: string; title: string; allDay: boolean; start: string | null; end: string | null };

function dayEvents(text: string, date: string): ReadEvent[] | null {
  const events: ReadEvent[] = [];
  let day = "", matched = false, explicitlyEmpty = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("Could not read ")) return null;
    const header = /^(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{4}-\d{2}-\d{2})(?:: nothing)?$/.exec(line);
    if (header) {
      day = header[1];
      if (day === date) { matched = true; explicitlyEmpty = line.endsWith(": nothing"); }
      continue;
    }
    if (day !== date || !line.trim() || line.startsWith("(Read from Google at ")) continue;
    const row = /^  (all day|((?:[01]\d|2[0-3]):[0-5]\d|…)–((?:[01]\d|2[0-3]):[0-5]\d|…)) (.+) \[([^\[\]]+)\]$/.exec(line);
    if (!row) return null;
    // The calendar reader puts optional calendar, location and RSVP details after the title.
    // Preserve this displayed name intact: a title may itself end in parentheses.
    events.push({ id: row[5], title: row[4], allDay: row[1] === "all day", start: row[2] && row[2] !== "…" ? row[2] : null, end: row[3] && row[3] !== "…" ? row[3] : null });
  }
  return matched && (events.length > 0 || explicitlyEmpty) ? events : null;
}

export const calendarReads = {
  tools: ["calendar_list"],
  /** The events of the edition's day; null when no listing of that day could be read. */
  read(reads: readonly ToolRead[], { date }: { date: string }): { calendar: ReadEvent[] | null } {
    let calendar: ReadEvent[] | null = null;
    for (const { text } of reads) calendar = dayEvents(text, date) ?? calendar;
    return { calendar };
  },
};
