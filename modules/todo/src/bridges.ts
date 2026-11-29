/** The todo list's bridges to the modules it takes todos from (docs/design/module-host.md §3). A bridge uses only
 * what the other module offers in the open, described here as the little the todo list needs of it (`CalendarView`,
 * `NoteTasks`); the code that puts the home node together hands the module in. Neither side reads the other's
 * tables, and this module imports nothing of theirs.
 */
import { defineBridge, withDefaultActor, type ModuleBridge, type World } from "@zirma/module-kit";
import { getTodoSettings, mirrorCalendar, noteTodos, setNoteTodoDone, type SourceEvent } from "./domain.ts";

/** The calendar as the todo list reads it: what a device would be shown. */
export interface CalendarView {
  today: string;
  events: readonly SourceEvent[];
  sources: ReadonlyArray<{ account: string; error?: string | null; syncedAt?: string | null }>;
}

/** How often the mirror is made again with nothing new: the two weeks it looks ahead move with the day. */
const MIRROR_EVERY_MS = 60 * 60_000;
/** What the mirror depends on: the calendar as read, the user's choice of events, and a todo finished or changed
 * (if it was one time of what repeats weekly, the next time takes its place). */
const MIRROR_NEWS = ["calendar.synced", "todo.sources_set", "todo.completed", "todo.updated"];

/** Keeps the todo list in step with the calendar (`mirrorCalendar`): after the calendar has been read and something
 * in it changed, after the user changes which events become todos, after a todo is finished, at start, and now and
 * then. */
export function calendarTodoBridge(calendar: (world: World) => CalendarView): ModuleBridge {
  return defineBridge({
    between: ["calendar", "todo"],
    start({ world, log, onEvents }) {
      let timer: NodeJS.Timeout | null = null;
      let mirroring = false;
      const mirror = () => {
        timer = null;
        if (!world.db.isOpen) return;
        mirroring = true;
        try {
          const mode = getTodoSettings(world).fromCalendar;
          if (mode === "off") return;
          const view = calendar(world);
          const healthy = new Set(view.sources.filter((source) => !source.error && source.syncedAt).map((source) => source.account));
          const done = mirrorCalendar(world, view.events, { today: view.today, healthy, mode });
          if (done.added || done.updated || done.removed) log(`todos from the calendar: ${done.added} added, ${done.updated} changed, ${done.removed} removed`);
        } catch (error) {
          log(`todos from the calendar: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
          mirroring = false;
        }
      };
      const soon = (ms: number) => { if (!timer) { timer = setTimeout(mirror, ms); timer.unref(); } };
      // What the mirror changes itself is not news to it; nor is anything while it is already about to look.
      const off = onEvents((kinds) => { if (!timer && !mirroring && MIRROR_NEWS.some((kind) => kinds.has(kind))) soon(300); });
      soon(3000);
      const every = setInterval(() => soon(0), MIRROR_EVERY_MS);
      every.unref();
      return () => { off(); clearInterval(every); if (timer) clearTimeout(timer); };
    },
  });
}

/** The to-dos in notes, as the notes offer them (the notes module's `tasks` fits). */
export interface NoteTasks {
  /** The user ticked or unticked to-dos in a page, in the editor. Returns what stops listening. */
  onTicked(listener: (world: World, page: string, changes: ReadonlyArray<{ ref: string; checked: boolean }>) => void): () => void;
  /** Ticks or unticks one to-do's box in its page. */
  setChecked(world: World, ref: string, checked: boolean): boolean;
}

/** To-dos in notes and the todo list, both ways (docs/research/notes-editor.md 3.5): a to-do the user put on the
 * list is finished there when they tick it in the note, and its box in the note is ticked when they finish it on
 * the list (unticked when reopened). Only what the user did is mirrored; nothing is ticked by itself. */
export function noteTodoBridge(notes: NoteTasks): ModuleBridge {
  return defineBridge({
    between: ["note", "todo"],
    start({ world, log, onEvents }) {
      // Ticked in the note: its todo follows, as the user's own doing.
      const offTicked = notes.onTicked((_world, page, changes) => {
        for (const change of changes) {
          // A todo that went meanwhile answers false; a throw is something else, and the list now disagrees with the note.
          try { withDefaultActor("user", () => setNoteTodoDone(world, change.ref, change.checked)); } catch (error) {
            log(`notes: a to-do ticked in "${page}" could not follow on the todo list: ${(error as Error).message}`);
          }
        }
      });
      // Finished or reopened on the list: its box in the note follows.
      const known = new Map(noteTodos(world).map((todo) => [todo.id, todo.done]));
      const offEvents = onEvents((kinds) => {
        if (!kinds.has("todo.completed") && !kinds.has("todo.updated") && !kinds.has("todo.added")) return;
        // After the commit that told of it, not inside it.
        setImmediate(() => {
          if (!world.db.isOpen) return;
          for (const todo of noteTodos(world)) {
            const was = known.get(todo.id);
            known.set(todo.id, todo.done);
            if (was === undefined || was === todo.done) continue;
            try { notes.setChecked(world, todo.ref, todo.done); } catch (error) {
              log(`notes: could not tick a to-do: ${(error as Error).message}`);
            }
          }
        });
      });
      return () => { offTicked(); offEvents(); };
    },
  });
}
