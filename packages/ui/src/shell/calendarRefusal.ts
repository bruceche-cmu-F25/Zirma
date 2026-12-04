/** A calendar op's refusal (`{ error }`), in the calendar's own words where it has some ("That event is gone"), else
 * said by its code like any other refusal (failure.ts), never as a dictionary key left on screen. */
import { Explained, refusal } from "../failure.ts";
import { t, type Key } from "../i18n/index.ts";

const SAID: Record<string, Key> = {
  no_write: "cal.err.no_write", gone: "cal.err.gone", not_yours: "cal.err.not_yours", bad_time: "cal.err.bad_time",
};

export function calendarRefusal(answer: { error?: string; code?: string }): Error {
  const said = answer.error ? SAID[answer.error] : undefined;
  return said ? new Explained(t(said)) : refusal(answer);
}
