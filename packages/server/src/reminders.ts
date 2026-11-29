/** Reminders on the home node (docs/design/reminders.md §4): it gathers what each module gives the reminders (its
 * `reminders`: the calendar's events, the todos, the mail), asks the core's `planReminders` what to tell now, and
 * makes the notices; attention then takes them to wherever the user is (a window, the Mac's figure, the phone).
 *
 * It knows no module by name. Each module hands in its own things as plain data; whether an all-day event is a day
 * off is whichever module says so (the todo list, by the user's words).
 *
 * It looks again every minute, at the moment the next thing comes up, and soon after anything it depends on changes.
 * A module whose reminders want its outside service read more often (mail, while mail reminders are on) has it read
 * as often as it says.
 */
import { getSettings, onEvents, planReminders, remindersTold, tellReminders, type ReminderEvent, type ReminderMail, type ReminderTodo, type World } from "@zirma/core";
import type { ZirmaModule } from "@zirma/module-kit";

const EVERY_MS = 60_000;
/** How often it checks whether a module's outside service is due to be read for its reminders. */
const SYNC_TICK_MS = 30_000;

export interface ReminderHome {
  world: World;
  modules: readonly ZirmaModule[];
  /** Has a module read its outside service now (passes.ts). */
  syncModule(id: string): Promise<void>;
}

/** The data `planReminders` needs, from every module that gives the reminders something. */
export function reminderData(world: World, modules: readonly ZirmaModule[]): { events: ReminderEvent[]; todos: ReminderTodo[]; mail: ReminderMail[] } {
  const events: ReminderEvent[] = [], todos: ReminderTodo[] = [], mail: ReminderMail[] = [];
  const dayOff: Array<(event: ReminderEvent) => boolean> = [];
  for (const { reminders } of modules) {
    if (!reminders) continue;
    const given = reminders.read(world);
    events.push(...given.events ?? []);
    todos.push(...given.todos ?? []);
    mail.push(...given.mail ?? []);
    if (reminders.dayOff) dayOff.push((event) => reminders.dayOff!(world, event));
  }
  return {
    // The calendar an event is in is asked about (a holiday calendar's events are days off), then left out of the plan.
    events: events.map(({ calendarId, ...event }) => ({ ...event, dayOff: event.dayOff || dayOff.some((off) => off({ ...event, calendarId })) })),
    todos, mail,
  };
}

/** What the reminders depend on: each module's own events (or what it names), and the settings. Their own
 * `reminder.due` is not among them. */
function newsOf(modules: readonly ZirmaModule[]): string[] {
  return ["settings.changed", ...modules.flatMap((module) => (module.reminders ? module.reminders.after ?? [`${module.id}.`] : []))];
}

/** How long until the look for the next thing, or null when the minute's look comes first. Never a wait longer than
 * a minute: `setTimeout` cannot wait more than about 24 days (longer fires at once), and the calendar reaches months
 * ahead. */
export function nextLookIn(next: number | null, now: number): number | null {
  if (next === null) return null;
  const wait = Math.max(next - now, 0);
  return wait < EVERY_MS ? wait : null;
}

/** One look: tells what is due, takes back what went out of date, and says when to look next. */
export function remindNow(world: World, modules: readonly ZirmaModule[], now: number = Date.now()): { told: number; withdrawn: number; next: number | null } {
  const plan = planReminders({ now, settings: getSettings(world).reminders, ...reminderData(world, modules), told: remindersTold(world, now) });
  return { ...tellReminders(world, plan.batches, plan.current, now), next: plan.next };
}

export function watchReminders(home: ReminderHome, log?: (message: string) => void): () => void {
  const { world } = home;
  let timer: NodeJS.Timeout | null = null;
  let at: number | null = null;
  let looking = false;
  const look = () => {
    timer = null;
    at = null;
    if (!world.db.isOpen) return;
    looking = true;
    try {
      const done = remindNow(world, home.modules);
      if (done.told || done.withdrawn) log?.(`reminders: ${done.told} told${done.withdrawn ? `, ${done.withdrawn} out of date` : ""}`);
      // The next thing's moment, unless the minute's look comes first.
      const wait = nextLookIn(done.next, Date.now());
      if (wait !== null) soon(wait);
    } catch (error) {
      log?.(`reminders: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      looking = false;
    }
  };
  function soon(ms: number) {
    const when = Date.now() + ms;
    if (timer && at !== null && at <= when) return;
    if (timer) clearTimeout(timer);
    at = when;
    timer = setTimeout(look, ms);
    timer.unref();
  }
  // What this look writes itself is not news to it.
  const news = newsOf(home.modules);
  const off = onEvents(world, (kinds) => { if (!looking && [...kinds].some((kind) => news.some((one) => kind.startsWith(one)))) soon(500); });
  soon(5000);
  const every = setInterval(() => soon(0), EVERY_MS);
  every.unref();
  // A module's outside service, read as often as its reminders want while they are on.
  const started = Date.now();
  const readAt = new Map<string, number>();
  const reading = setInterval(() => {
    if (!world.db.isOpen) return;
    const now = Date.now();
    for (const module of home.modules) {
      try {
        const every = module.reminders?.syncEveryMs?.(world);
        if (!every || now - (readAt.get(module.id) ?? started) < every) continue;
        readAt.set(module.id, now);
        home.syncModule(module.id).catch((error) => log?.(`reminders: reading ${module.id}: ${error instanceof Error ? error.message : String(error)}`));
      } catch { /* closing */ }
    }
  }, SYNC_TICK_MS);
  reading.unref();
  return () => { off(); clearInterval(every); clearInterval(reading); if (timer) clearTimeout(timer); };
}
