import { ASSISTANT_ACTOR, areaName, askedWith, describeAreas, lastChangesOf, listAreas, localDate, Refused, userLocale, type World, defineModule, defineOp, defineTool, Type } from "@zirma/module-kit";
import {
  acceptTodo, addFromNote, addTodo, sameTodo, todosForProposedEvents, completeTodo, deleteTodo, formatTodo, getTodoSettings, listTodos, mailRef, MIGRATIONS, moveTodosOutOfArea, resolveTodo, setTodoSettings, suggestTodo, todoRevision,
  takeBackTodo, updateTodo, type Todo, MAX_WAITING_ON,
} from "./domain.ts";
import { isDayOff, type TodoSnapshot } from "./types.ts";

export * from "./domain.ts";
export { calendarTodoBridge, noteTodoBridge, type CalendarView, type NoteTasks } from "./bridges.ts";
export type { TodoSnapshot } from "./types.ts";
export { calendarKey, isDayOff, offMatcher, SAMPLE_OFF_WORDS } from "./types.ts";

const Ref = {
  id: Type.Optional(Type.String({ description: "Todo id from todo_list" })),
  title: Type.Optional(Type.String({ description: "A distinctive part of the todo's current title, if the id is unknown" })),
};
const DateField = (description: string) => Type.Optional(Type.String({ description }));
const AtField = (description: string) => Type.Optional(Type.String({ description }));
const Status = Type.Union([Type.Literal("todo"), Type.Literal("doing"), Type.Literal("done")]);

/** What the user reads about a todo change (a proposal's step, a permission question), in their language. */
const SAY = {
  zh: {
    add: (title: string, due?: string) => `添加待办「${title}」${due ? `，截止 ${due}` : ""}`,
    rename: (title: string) => `改名为「${title}」`,
    due: (date: string) => (date ? `截止日改为 ${date}` : "去掉截止日"),
    at: (at: string) => (at ? `截止时间改为 ${at}` : "去掉截止时间"),
    start: (date: string) => (date ? `开始日改为 ${date}` : "去掉开始日"),
    area: (name: string) => (name ? `领域改为${name}` : "去掉领域"),
    status: (status: string) => (status === "doing" ? "标成进行中" : "标回未开始"),
    link: (url: string) => (url ? "换链接" : "去掉链接"),
    waiting: (who: string) => (who ? `记成在等${who}` : "不再等别人"),
    update: (title: string, said: string[]) => `把「${title}」${said.join("、")}`,
    complete: (title: string) => `完成待办「${title}」`,
    remove: (title: string) => `永久删除待办「${title}」`,
    confirmRemove: (title: string) => `永久删除待办「${title}」？删除后不能恢复。`,
  },
  en: {
    add: (title: string, due?: string) => `Add the todo “${title}”${due ? `, due ${due}` : ""}`,
    rename: (title: string) => `rename it “${title}”`,
    due: (date: string) => (date ? `move its due date to ${date}` : "remove its due date"),
    at: (at: string) => (at ? `make it due by ${at}` : "remove its hour"),
    start: (date: string) => (date ? `move its start to ${date}` : "remove its start date"),
    area: (name: string) => (name ? `put it under ${name}` : "take it out of its area"),
    status: (status: string) => (status === "doing" ? "mark it in progress" : "mark it not started"),
    link: (url: string) => (url ? "change its link" : "remove its link"),
    waiting: (who: string) => (who ? `note that you are waiting on ${who}` : "stop waiting on anyone"),
    update: (title: string, said: string[]) => `For “${title}”: ${said.join(", ")}`,
    complete: (title: string) => `Complete the todo “${title}”`,
    remove: (title: string) => `Delete the todo “${title}” for good`,
    confirmRemove: (title: string) => `Delete the todo “${title}” for good? This can't be undone.`,
  },
};
const say = (world: World) => SAY[userLocale(world)];

const WaitingField = Type.Optional(Type.String({
  maxLength: MAX_WAITING_ON,
  description: "Who the user is waiting on for this, as they named them (\"D's recruiter\"), when the next move is someone else's. An empty string once they no longer wait.",
}));
const AreaField = Type.Optional(Type.String({
  description: "The id of one of the user's areas (the parts of life their todos belong to; your instructions list them). An empty string removes it.",
}));

function snapshot(world: World): TodoSnapshot {
  // Provenance from the log: Zirma's own latest change to a todo is shown as such.
  const todos = listTodos(world, { includeDone: true });
  const changes = lastChangesOf(world, todos.map((todo) => `todo:${todo.id}`));
  return {
    today: localDate(),
    settings: getTodoSettings(world),
    todos: todos.map((todo) => {
      const last = changes.get(`todo:${todo.id}`);
      return { ...todo, revision: todoRevision(todo), ...(last?.actor === ASSISTANT_ACTOR ? { changedBy: { actor: ASSISTANT_ACTOR, kind: last.kind, at: last.at } } : {}) };
    }),
  };
}

/** The todo a tool call names, for steps and confirmations. */
function named(world: World, params: { id?: string; title?: string }): string {
  const todo = params.id ? listTodos(world, { includeDone: true, includeArchived: true }).find((candidate) => candidate.id === params.id) : undefined;
  return todo?.title ?? params.title ?? params.id ?? "";
}

/** For proposals: the todo a call names, pinned by id and revision, as the subject it touches. Refused when the call
 * names none, or more than one. */
function pinned(world: World, params: { id?: string; title?: string }, make: (todo: Todo, revision: string) => { op: string; input: unknown; preview: string }) {
  const todo = resolveTodo(world, params);
  return { ...make(todo, todoRevision(todo)), subjects: [`todo:${todo.id}`] };
}

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

/** The todo the acting run's message was put down as, word for word, before the run began (one-line.md 2.2). */
function landedTodo(world: World): string | undefined {
  const picked = askedWith(world)?.selection;
  return picked?.action === "landed" && picked.id.startsWith("todo:") ? picked.id.slice("todo:".length) : undefined;
}

/** The open todos due by `today` as a run's record of what it read keeps them (the brief's groups): overdue or due
 * today, with the hour they are due by and their area as it is now. Zirma's own suggestions are not the user's yet. */
function dueBy(world: World, todos: readonly Todo[], today: string) {
  const areas = new Map(listAreas(world).map((area) => [area.id, area]));
  return todos.filter((todo) => !todo.done && !todo.suggested && todo.due && todo.due <= today).map((todo) => {
    const area = todo.area ? areas.get(todo.area) : undefined;
    return {
      id: todo.id, title: todo.title.slice(0, 300), due: todo.due!, overdue: todo.due! < today,
      ...(todo.at ? { at: todo.at } : {}), ...(area ? { area: { ...area } } : {}),
    };
  });
}

export const todoModule = defineModule({
  id: "todo",
  title: "Todos",
  migrations: MIGRATIONS,
  snapshot,
  // Its todos, to be told about before they are due; and which all-day events are days off, by the user's words.
  reminders: {
    read: (world) => ({
      todos: snapshot(world).todos.map((item) => ({
        id: item.id, title: item.title, done: item.done, due: item.due, at: item.at, archivedAt: item.archivedAt, suggested: item.suggested,
        fromCalendar: item.source?.kind === "calendar", area: item.area,
      })),
    }),
    dayOff: (world, event) => isDayOff(event, getTodoSettings(world).offWords),
  },
  views: [{ id: "list", title: "Todos" }],
  guidance: (world) => [
    "Todos: when the user mentions something they intend to do later, record it with todo_add instead of only acknowledging it.",
    "A todo has a due date, and `at` when the user names the hour it must be done by (\"before 9pm\"). When they name no day it is due today; leave due out only for something they say is for some time later (\"有空再\", \"不急\", \"someday\"). Something to be done before a day (\"周五前\", \"by Friday\") is due that day, not the day before.",
    "Something that happens at a time, with someone or somewhere (a meeting, a meal, an appointment, a flight), goes in the calendar and on the todo list both. With a calendar connected, propose the event: proposing it puts its todo on the list by itself (the propose result says so), so do not add one with todo_add. With none connected, add a todo with its title, due its day, with `at` its start time when it has one.",
    "Add a todo for something to do beforehand only when the user names it (\"remind me to prepare slides\"); do not think of preparations for them.",
    "Resolve relative dates (\"Friday\", \"tomorrow\") against the local date you were given.",
    "For a task spanning several days, set startDate to its first day and due to its last day: one ranged todo, not one per day.",
    "Before editing or completing a todo you have not seen in this run, call todo_list to find its id.",
    "todo_suggest is for something you found yourself, in a mail, that the user did not ask you to add: it waits on the Todos page as a suggestion for them to keep or drop. When the user asks for a todo, use todo_add.",
    "Todos marked \"from the calendar\" follow the user's calendar by themselves; do not add a todo for an event already in the calendar.",
    `Set a todo's area when it is clear which part of life it belongs to; leave it out when unsure. The user's areas (id and name): ${describeAreas(world)}.`,
    "Words put down as typed: a message may say it was already put down word for word as a todo, and give that todo's id. The todo is there, due today, its title the whole sentence; use the id as given, without listing todos to find it. Make it right in one todo_update: newTitle is only the thing to do, a few words, with no day, no hour, nothing in brackets and no \"要\", \"得\", \"记得\"; due is the day the words name (none named: leave it today; said to be for some time later: an empty due); at its hour; and its area. When the words name several things to do, this todo keeps the first alone and each other thing gets its own todo_add (or its own event). When the thing belongs in the calendar, propose the event and leave this todo's title and day as they are: it becomes the event's todo by itself, titled as the event. Give it only its area, in the same step as proposing (todo_update with area alone). When the words are not something to do (a question, a change to another todo, something reported done), call todo_take_back with that id before anything else.",
  ].join("\n"),
  areaRemoved: (world, id, moveTo) => { moveTodosOutOfArea(world, id, moveTo); },
  proposed: (world, proposal) => todosForProposedEvents(world, proposal.steps, proposal.replaced, landedTodo(world), proposal.id).join("\n") || undefined,

  ops: [
    defineOp({
      name: "todo.add",
      input: Type.Object({
        title: Type.String({ minLength: 1, maxLength: 500 }),
        // The sentence it is put down from, when it lands as typed for Zirma to make right (one-line.md 2.2).
        said: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
        due: Type.Optional(Type.String()), at: Type.Optional(Type.String()), startDate: Type.Optional(Type.String()),
        plannedOn: Type.Optional(Type.String()), url: Type.Optional(Type.String()), area: Type.Optional(Type.String()),
        waitingOn: Type.Optional(Type.String({ maxLength: MAX_WAITING_ON })),
        // A to-do from one of the user's notes, put on the list from the note (never twice).
        source: Type.Optional(Type.Object({ kind: Type.Literal("note"), ref: Type.String({ minLength: 1, maxLength: 1200 }), label: Type.String({ maxLength: 300 }) }, { additionalProperties: false })),
      }),
      // With its revision, as a snapshot gives it: whoever put it down can change it later only if it is still this.
      run: (world, { source, ...input }) => {
        const todo = source ? addFromNote(world, { title: input.title, source }).todo : addTodo(world, input).todo;
        return { ...todo, revision: todoRevision(todo) };
      },
    }),
    defineOp({
      name: "todo.update",
      input: Type.Object({
        id: Type.String(), revision: Type.Optional(Type.String()),
        patch: Type.Object({
          title: Type.Optional(Type.String()), done: Type.Optional(Type.Boolean()), status: Type.Optional(Status),
          due: Type.Optional(Type.String()), at: Type.Optional(Type.String()), startDate: Type.Optional(Type.String()),
          plannedOn: Type.Optional(Type.String()), url: Type.Optional(Type.String()), area: Type.Optional(Type.String()),
          waitingOn: Type.Optional(Type.String({ maxLength: MAX_WAITING_ON })),
        }, { additionalProperties: false }),
      }),
      run: (world, input) => updateTodo(world, { id: input.id, revision: input.revision }, input.patch),
    }),
    defineOp({
      name: "todo.complete",
      input: Type.Object({ id: Type.String(), revision: Type.Optional(Type.String()) }),
      run: (world, input) => completeTodo(world, input),
    }),
    defineOp({
      // The user keeps one of Zirma's suggestions.
      name: "todo.accept",
      input: Type.Object({ id: Type.String(), revision: Type.Optional(Type.String()) }),
      run: (world, input) => acceptTodo(world, input),
    }),
    defineOp({
      // What becomes a todo by itself: which calendar events, and which of them are days off instead.
      name: "todo.sources",
      input: Type.Object({
        fromCalendar: Type.Optional(Type.Union([Type.Literal("off"), Type.Literal("allday"), Type.Literal("all")])),
        // The words a day off is named by.
        offWords: Type.Optional(Type.Array(Type.String({ maxLength: 40 }), { maxItems: 50 })),
        // The calendars (account|calendar id) whose events never become todos.
        skipCalendars: Type.Optional(Type.Array(Type.String({ maxLength: 500 }), { maxItems: 100 })),
      }),
      run: (world, input) => setTodoSettings(world, input),
    }),
    defineOp({
      // Permanent. A device's explicit delete is the user's own decision; a run must ask first, every time (todo_delete).
      name: "todo.delete",
      input: Type.Object({ id: Type.String(), revision: Type.Optional(Type.String()) }),
      run: (world, input) => deleteTodo(world, input),
    }),
  ],

  tools: [
    defineTool({
      name: "todo_list", label: "List todos", level: "read",
      description: "List the user's todos with their ids, which the other todo tools accept. States the user's local date.",
      parameters: Type.Object({
        includeDone: Type.Optional(Type.Boolean({ description: "Include completed todos (default false)" })),
      }),
      execute(world, params) {
        const today = localDate();
        const todos = listTodos(world, { includeDone: params.includeDone });
        const header = `Today is ${today} (user's local date).`;
        const text = todos.length ? `${header}\n${todos.map((todo) => formatTodo(todo, today)).join("\n")}` : `${header}\nNo ${params.includeDone ? "" : "open "}todos.`;
        return { text, sources: { todos: dueBy(world, todos, today) } };
      },
    }),
    defineTool({
      name: "todo_add", label: "Add todo", level: "local",
      description: "Add a task to the user's personal todo list.",
      parameters: Type.Object({
        title: Type.String({ description: "Short description of the task" }),
        due: DateField("Due date, or last day of a multi-day task, as YYYY-MM-DD in the user's local timezone"),
        at: AtField("The hour it is due by on its due day, as HH:MM (24-hour, local), when the user names one (\"by 9pm\" → 21:00). Only with due; keep it out of the title."),
        startDate: DateField("First day of a multi-day task as YYYY-MM-DD. Only with due."),
        url: Type.Optional(Type.String({ description: "Link to where the task is actually done (http, https or mailto)" })),
        area: AreaField,
        waitingOn: WaitingField,
        again: Type.Optional(Type.Boolean({ description: "true only when the user wants a second todo like one already on the list" })),
      }),
      describe: (_world, params) => params.title,
      pin: (world, { again, ...params }) => {
        // The same check as adding at once: a proposal accepted adds exactly its steps, so what the list has is caught here.
        const twin = again ? undefined : sameTodo(world, params);
        if (twin) throw new Refused("exists", `Not proposed: the list already has ${formatTodo(twin)}. Tell the user it is there (todo_update changes it). Only if they want a second one, propose todo_add again with again: true.`);
        return { op: "todo.add", input: params, preview: say(world).add(params.title, params.due) };
      },
      execute(world, { again, ...params }) {
        try {
          // A model that did not look at the list first would add what is there already ("月底前把房租交了").
          const twin = again ? undefined : sameTodo(world, params);
          if (twin) return `Not added: the list already has ${formatTodo(twin)}. Tell the user it is there (todo_update changes it). Only if they want a second one, call todo_add again with again: true.`;
          const { todo, open } = addTodo(world, params);
          return `Added ${formatTodo(todo)}\n${open} open todo(s).`;
        } catch (error) {
          return message(error);
        }
      },
    }),
    defineTool({
      name: "todo_suggest", label: "Suggest todo", level: "local",
      description: [
        "Suggest a todo you picked out of one of the user's mails: something that mail asks the user to do, or a deadline it sets for them.",
        "It appears on the Todos page marked as your suggestion, with the mail it came from, and becomes a todo only if the user keeps it.",
        "One suggestion per mail and thing to do; a mail already suggested from, or one the user said no to, is refused.",
      ].join(" "),
      parameters: Type.Object({
        title: Type.String({ maxLength: 200, description: "What the user has to do, as a short todo in their language (not the mail's subject)" }),
        due: DateField("The date it has to be done by, as YYYY-MM-DD in the user's local timezone, when the mail gives one"),
        area: AreaField,
        mailId: Type.String({ minLength: 1, maxLength: 64, pattern: "^[A-Za-z0-9_-]+$", description: "The message's id, from mail_list" }),
        mailbox: Type.Optional(Type.String({ maxLength: 320, pattern: "^[^\\s@<>:]+@[^\\s@<>:]+$", description: "With more than one mailbox: the address of the one the message is in, from mail_list's first line" })),
        subject: Type.String({ maxLength: 200, description: "The message's subject, as mail_list gave it" }),
      }),
      describe: (_world, params) => params.title,
      execute(world, params) {
        try {
          const result = suggestTodo(world, {
            title: params.title, due: params.due, area: params.area,
            source: { kind: "mail", ref: mailRef(params.mailId, params.mailbox), label: params.subject || params.title },
          });
          return `Suggested ${formatTodo(result)}`;
        } catch (error) {
          return message(error);
        }
      },
    }),
    defineTool({
      name: "todo_update", label: "Update todo", level: "local",
      description: "Edit a todo's title, dates or link, or set it in progress. Identify it by id or by a distinctive part of its title.",
      parameters: Type.Object({
        ...Ref,
        newTitle: Type.Optional(Type.String({ description: "Replacement title" })),
        due: DateField("Replacement due date as YYYY-MM-DD, or an empty string to remove it"),
        at: AtField("Replacement hour it is due by, as HH:MM, or an empty string to remove it"),
        startDate: DateField("Replacement first day as YYYY-MM-DD, or an empty string to remove it"),
        url: Type.Optional(Type.String({ description: "Replacement link, or an empty string to remove it" })),
        area: AreaField,
        waitingOn: WaitingField,
        status: Type.Optional(Type.Union([Type.Literal("todo"), Type.Literal("doing")], { description: "todo or doing (in progress). Use todo_complete to finish." })),
      }),
      describe: (world, params) => named(world, params),
      pin: (world, params) => {
        const { id, title, newTitle, ...rest } = params;
        const patch = Object.fromEntries(Object.entries({ ...rest, ...(newTitle !== undefined ? { title: newTitle } : {}) }).filter(([, value]) => value !== undefined));
        if (!Object.keys(patch).length) throw new Refused("invalid", "Nothing to change.");
        const text = say(world), locale = userLocale(world), said: string[] = [];
        if (patch.title !== undefined) said.push(text.rename(String(patch.title)));
        if (patch.due !== undefined) said.push(text.due(String(patch.due)));
        if (patch.at !== undefined) said.push(text.at(String(patch.at)));
        if (patch.startDate !== undefined) said.push(text.start(String(patch.startDate)));
        if (patch.area !== undefined) said.push(text.area(patch.area ? areaName(world, String(patch.area), locale) ?? String(patch.area) : ""));
        if (patch.status !== undefined) said.push(text.status(String(patch.status)));
        if (patch.url !== undefined) said.push(text.link(String(patch.url)));
        if (patch.waitingOn !== undefined) said.push(text.waiting(String(patch.waitingOn).trim()));
        return pinned(world, { id, title }, (todo, revision) => ({ op: "todo.update", input: { id: todo.id, revision, patch }, preview: text.update(todo.title, said) }));
      },
      execute(world, params) {
        const { id, title, newTitle, ...rest } = params;
        if (newTitle === undefined && Object.values(rest).every((value) => value === undefined)) return "Provide a newTitle, due, at, startDate, url, area, waitingOn or status to update.";
        try {
          const result = updateTodo(world, { id, title }, { ...rest, ...(newTitle !== undefined ? { title: newTitle } : {}) });
          return `Updated ${formatTodo(result)}`;
        } catch (error) {
          return message(error);
        }
      },
    }),
    defineTool({
      name: "todo_take_back", label: "Take back todo", level: "local",
      description: "Take back the todo a message was put down as word for word, when those words turn out not to be something to do (a question, a change to another todo, something already done). Only for the todo the message names as just put down; any other todo is removed with todo_delete, which asks the user.",
      parameters: Type.Object({ id: Type.String({ description: "The id the message names (todo:<id>, without the prefix)" }) }),
      describe: (world, params) => named(world, { id: params.id.replace(/^todo:/, "") }),
      execute(world, params) {
        const id = params.id.replace(/^todo:/, "");
        // Which todo may go without asking is not the model's to say: only the one this run's message was put down as.
        if (id !== landedTodo(world)) return `"${named(world, { id })}" is not the todo this message was put down as, so it cannot be taken back. Deleting a todo needs the user's yes (todo_delete).`;
        const result = takeBackTodo(world, id);
        // Taking it back is not what was asked: the words still are.
        return `Taken back "${result.title}": it is no longer on the list. Nothing the words ask has been done yet: do it now (something reported done: find its todo with todo_list and finish it with todo_complete; a change: make it; a question: answer).`;
      },
    }),
    defineTool({
      name: "todo_complete", label: "Complete todo", level: "local",
      description: "Mark a todo as done. Identify it by id or by a distinctive part of its title.",
      parameters: Type.Object(Ref),
      describe: (world, params) => named(world, params),
      pin: (world, params) => pinned(world, params, (todo, revision) => ({ op: "todo.complete", input: { id: todo.id, revision }, preview: say(world).complete(todo.title) })),
      execute(world, params) {
        const result = completeTodo(world, params);
        return `${result.alreadyDone ? "Already done" : "Completed"} ${formatTodo(result.todo)}`;
      },
    }),
    defineTool({
      name: "todo_delete", label: "Delete todo", level: "irreversible",
      description: "Permanently delete a todo. The user is asked to allow each deletion; only use it when they asked to delete or remove it, not to complete it.",
      parameters: Type.Object(Ref),
      describe: (world, params) => named(world, params),
      confirm: (world, params) => say(world).confirmRemove(named(world, params)),
      pin: (world, params) => pinned(world, params, (todo, revision) => ({ op: "todo.delete", input: { id: todo.id, revision }, preview: say(world).remove(todo.title) })),
      execute(world, params) {
        const result = deleteTodo(world, params);
        return `Deleted "${result.title}".`;
      },
    }),
  ],
});
