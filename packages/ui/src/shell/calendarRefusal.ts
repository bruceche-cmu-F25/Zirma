/** A calendar refusal (module-kit `Refused`, as the ApiError it arrives as), in the calendar's own words where it has
 * some ("That event is gone"), else said by its reason like any other refusal (failure.ts). Anything else that was
 * thrown is handed back as it is. */
import { ApiError } from "../api.ts";
import { Explained } from "../failure.ts";
import { t, type Key } from "../i18n/index.ts";

function said(error: ApiError): Key | undefined {
  if (error.code === "missing") return "cal.err.gone";
  if (error.code === "no_permission") return error.detail?.organizer === false ? "cal.err.not_yours" : "cal.err.no_write";
  if (error.code === "invalid" && error.detail?.field === "when") return "cal.err.bad_time";
  return undefined;
}

export function calendarRefusal(error: unknown): unknown {
  const key = error instanceof ApiError ? said(error) : undefined;
  return key ? new Explained(t(key)) : error;
}

/** Refused because the event is no longer there: for a deletion, that is done already. */
export const alreadyGone = (error: unknown): boolean => error instanceof ApiError && error.code === "missing";
