/** Real-model checks of the everyday Zirma: one throwaway home node per scenario (its own data directory, a fake
 * writable calendar account, a few todos and events), the user's real model sign-in from the keychain, no Google
 * connection (nothing is delivered anywhere). A scenario says one thing to Zirma and checks what landed: todos,
 * proposals, questions asked, the reply.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  addProject, answerRequest, claimNextRun, finishRun, getRun, listOpenProposals, startSession, submitRun, trustProject, updateSettings, withCoreContext, type ViewContext, type World,
} from "@zirma/core";
import { createPiEngine } from "@zirma/engine-pi";
import { todoModule, addTodo, listTodos, type Todo } from "@zirma/module-todo";
import { calendarModule } from "@zirma/module-calendar";
import { mailModule } from "@zirma/module-mail";
import { linksModule } from "@zirma/module-links";
import { aboutId, createNotesModule, openSuggestions, readKept, rememberSaid } from "@zirma/module-notes";
import { invokeOp, type GoogleService } from "@zirma/module-kit";
import type { HandOff } from "@zirma/protocol";
import { openHome } from "../../packages/server/src/home.ts";
import { readPdfPages } from "../../packages/server/src/pdf.ts";

export const ACCOUNT = "test@example.com";

export interface Seed {
  todos?: Array<{ title: string; due?: string; at?: string; startDate?: string }>;
  /** Local times "YYYY-MM-DD HH:MM", or `date` for whole days. */
  events?: Array<{ title: string; start?: string; end?: string; date?: string; mine?: boolean; attendees?: number; invite?: boolean; location?: string }>;
  /** Conversations held before this one, each a list of [what the user said, what was answered], `daysAgo` days back.
   * `session`: a development session, in a project of its own (docs/design/memory.md 4.2). */
  chats?: Array<{ daysAgo: number; turns: Array<[string, string]>; session?: boolean }>;
  /** Projects the user has, by name: empty folders, trusted. */
  projects?: string[];
  /** Pages of the notes, by path ("手冲/V60 参数"), as Markdown. With any, the node has the notes module. */
  notes?: Array<{ page: string; text: string }>;
  /** Facts already on the notes' page about the user, one line each. With this (even empty), the node has the notes
   * module too. */
  about?: string[];
  /** Files put in the notes (`Attachments/第20讲.pdf`): a PDF, its pages given as lines of plain ASCII text (made
   * here as a real PDF and read with the app's own reader), or a text file. With any, the node has the notes module. */
  files?: Array<{ path: string; pdf?: string[][]; text?: string }>;
}

/** A real PDF, one page per entry, each line of a page under the one before, in Helvetica (ASCII only). */
export function simplePdf(pages: string[][]): Buffer {
  const objects: string[] = [];
  const add = (object: string) => { objects.push(object); return objects.length; };
  const catalog = add(""), tree = add(""), font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const escape = (line: string) => line.replace(/[\\()]/g, "\\$&");
  const kids = pages.map((lines) => {
    const stream = `BT /F1 12 Tf 15 TL 30 560 Td ${lines.map((line) => `(${escape(line)}) Tj T*`).join(" ")} ET`;
    const contents = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    return add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 800 600] /Contents ${contents} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`);
  });
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
  objects[tree - 1] = `<< /Type /Pages /Kids [${kids.map((kid) => `${kid} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => { const at = body.length; body += `${index + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

export interface CalendarStep { op: string; title: string; start?: string; end?: string; date?: string; endDate?: string; location?: string; notes?: string; event?: string; response?: string; repeat?: { every: string; until?: string }; preview: string }
export interface Result {
  id: string;
  goal: string;
  state: string;
  error?: string;
  reply: string;
  tools: string[];
  asks: Array<{ question: string; options: string[]; answer: string }>;
  proposals: Array<{ title: string; summary: string; steps: Array<{ op: string; preview: string; input: unknown }> }>;
  /** Work handed to a development session, for the user to open and send (docs/design/dev-mode.md §4.6). */
  handed: HandOff[];
  calendar: CalendarStep[];
  todosAdded: Todo[];
  todosChanged: Array<{ before: Todo; after: Todo }>;
  todosGone: Todo[];
  /** What the notes' page about the user says afterwards, line by line (docs/design/memory.md 4.3). */
  about: string[];
  /** Facts waiting for the user's yes: read somewhere, not said by them. */
  aboutAsked: string[];
  /** The user's pages in the notes afterwards, by path, as Markdown (Zirma's own pages are left out). */
  pages: Record<string, string>;
  ms: number;
  /** From the first words said to the last run ending: what the user waits, without the node starting up. */
  saidMs: number;
  model?: string;
}

export interface Scenario {
  id: string;
  /** What the user says. A list is one conversation, said in turn. */
  say: string | string[];
  seed?: Seed;
  /** The words were put down as a todo for today as they stand, and said to Zirma with that todo named, as the Todos
   * page does on Enter (docs/design/one-line.md 2.2). The todo counts among those added, if it is still there after. */
  landed?: boolean;
  /** Said in a development session (always allow) of an empty project, not in an everyday conversation. */
  session?: boolean;
  /** After the first thing said, the user presses Undo on the line about the last fact noted. */
  takeBack?: boolean;
  /** What to answer if Zirma asks; otherwise its first option, or "你看着办". */
  answer?: string;
  /** The page it is said from, and what is open on it. A list: one for each thing said, in turn (a click's first
   * question, then the follow-ups written in the bar). */
  context?: ViewContext | ViewContext[];
  /** Problems found, as short lines; empty when it went right. */
  check(result: Result, h: Helpers): string[];
}

export interface Helpers {
  /** Local "YYYY-MM-DD HH:MM" of an instant. */
  local(iso: string): string;
  adds(result: Result): CalendarStep[];
}

const pad = (n: number) => String(n).padStart(2, "0");
export function local(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const at = (value: string) => {
  const [date, time] = value.split(" ");
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  return new Date(y, m - 1, d, h, min).getTime();
};

/** 组会 is tomorrow, whatever day the eval runs: the 明天 scenarios clash with it. */
const TOMORROW = (() => { const at = new Date(); at.setDate(at.getDate() + 1); return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`; })();
export const BASE_SEED: Seed = {
  todos: [
    { title: "买牛奶" },
    { title: "14848 作业 5", due: "2026-11-25" },
    { title: "交房租", due: "2026-11-30" },
  ],
  events: [
    { title: "组会", start: `${TOMORROW} 10:00`, end: `${TOMORROW} 11:00`, mine: true, attendees: 5 },
    { title: "牙医", start: "2026-11-25 15:00", end: "2026-11-25 16:00", mine: true },
    { title: "和张伟同步", start: "2026-11-27 14:00", end: "2026-11-27 15:00", mine: true, attendees: 2 },
    { title: "Thanksgiving", date: "2026-11-26" },
    { title: "Design review", start: "2026-11-24 16:00", end: "2026-11-24 17:00", invite: true, attendees: 6 },
  ],
};

/** A Google that only reads: the seed's calendar, as the calendar sync asks for it. Writing throws (nothing here is
 * accepted, so nothing is delivered). */
export function fakeGoogle(s: Seed): GoogleService {
  const iso = (value: string) => new Date(at(value)).toISOString();
  const items = (s.events ?? []).map((event, i) => ({
    id: `seed${i}`, status: "confirmed", summary: event.title, etag: "e1",
    ...(event.location ? { location: event.location } : {}),
    ...(event.date
      ? { start: { date: event.date }, end: { date: new Date(Date.parse(`${event.date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10) }, organizer: { email: "holidays@example.com" } }
      : { start: { dateTime: iso(event.start!) }, end: { dateTime: iso(event.end!) } }),
    ...(event.invite
      ? { organizer: { email: "boss@example.com" }, attendees: [{ email: ACCOUNT, self: true, responseStatus: "needsAction" }, ...Array.from({ length: (event.attendees ?? 2) - 1 }, (_, k) => ({ email: `p${k}@example.com`, responseStatus: "accepted" }))] }
      : event.mine ? { organizer: { email: ACCOUNT, self: true }, ...(event.attendees && event.attendees > 1 ? { attendees: [{ email: ACCOUNT, self: true, organizer: true, responseStatus: "accepted" }, ...Array.from({ length: event.attendees - 1 }, (_, k) => ({ email: `p${k}@example.com`, responseStatus: "accepted" }))] } : {}) } : {}),
  }));
  return {
    accounts: () => [{ email: ACCOUNT, capabilities: ["calRead", "calWrite"] }],
    session: async () => ({
      async get(url: string) {
        if (url.includes("/calendarList")) return { items: [{ id: ACCOUNT, summary: ACCOUNT, primary: true, accessRole: "owner" }] };
        const { searchParams } = new URL(url);
        const min = Date.parse(searchParams.get("timeMin")!), max = Date.parse(searchParams.get("timeMax")!);
        return { items: items.filter((item) => { const t = Date.parse(item.start.dateTime ?? `${item.start.date}T12:00:00`); return t >= min && t < max; }) };
      },
      async send() { throw new Error("The eval never writes to Google"); },
    }),
  };
}

function seedTodos(world: World, s: Seed): void {
  withCoreContext({ actor: "user" }, () => { for (const todo of s.todos ?? []) addTodo(world, todo); });
}

/** Earlier conversations, written straight into the world as finished turns: no model is called for them. */
function seedChats(world: World, s: Seed, dataDir: string): void {
  let count = 0;
  for (const chat of s.chats ?? []) {
    let conversationId: string | undefined;
    if (chat.session) {
      const path = join(dataDir, `project-${count}`);
      mkdirSync(path, { recursive: true });
      const project = addProject(world, { path });
      trustProject(world, project.id);
      conversationId = startSession(world, { projectId: project.id, title: chat.turns[0][0] }).id;
    }
    let now = Date.now() - chat.daysAgo * 86_400_000;
    for (const [said, reply] of chat.turns) {
      const { run } = withCoreContext({ actor: "user" }, () => submitRun(world, { requestId: `seed-chat-${++count}`, goal: said, profile: chat.session ? "developer" : "assistant", conversationId, now }));
      conversationId = run.conversationId;
      claimNextRun(world, "seed", { now });
      finishRun(world, run.id, "seed", { status: "completed", reply }, { now });
      now += 60_000;
    }
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runScenario(scenario: Scenario, options: { root: string; model?: string; thinking?: string; locale?: string; timeoutMs?: number }): Promise<Result> {
  const dataDir = join(options.root, scenario.id);
  rmSync(dataDir, { recursive: true, force: true });
  mkdirSync(dataDir, { recursive: true });
  const engine = createPiEngine({ cwd: join(dataDir, "engine"), config: dataDir, log: () => {} });
  const google = fakeGoogle(scenario.seed ?? BASE_SEED);
  const pages = (scenario.seed ?? BASE_SEED).notes ?? [];
  const notesRoot = join(dataDir, "Notes");
  for (const { page, text } of pages) {
    mkdirSync(dirname(join(notesRoot, page)), { recursive: true });
    writeFileSync(join(notesRoot, `${page}.md`), text);
  }
  const files = (scenario.seed ?? BASE_SEED).files ?? [];
  for (const file of files) {
    mkdirSync(dirname(join(notesRoot, file.path)), { recursive: true });
    writeFileSync(join(notesRoot, file.path), file.pdf ? simplePdf(file.pdf) : file.text ?? "");
  }
  // The notes are a folder of this throwaway node: nothing of anyone's real notes.
  const notes = pages.length || files.length || (scenario.seed ?? BASE_SEED).about ? createNotesModule({ defaultRoot: notesRoot, readPdf: readPdfPages }) : null;
  const modules = [todoModule, calendarModule, mailModule, linksModule, ...(notes ? [notes] : [])];
  const home = openHome({ dataDir, engine, modules, log: () => {}, services: () => ({ google }) });
  const world = home.world;
  const started = Date.now();
  const result: Result = { id: scenario.id, goal: [scenario.say].flat().join(" ⏎ "), state: "", reply: "", tools: [], asks: [], proposals: [], handed: [], calendar: [], todosAdded: [], todosChanged: [], todosGone: [], about: [], aboutAsked: [], pages: {}, ms: 0, saidMs: 0 };
  try {
    withCoreContext({ actor: "user" }, () => updateSettings(world, {
      locale: options.locale ?? "zh", preferredName: "Sam", model: options.model ?? null, thinking: options.thinking ?? null,
    }));
    seedTodos(world, scenario.seed ?? BASE_SEED);
    seedChats(world, scenario.seed ?? BASE_SEED, dataDir);
    for (const name of (scenario.seed ?? BASE_SEED).projects ?? []) {
      const path = join(dataDir, name);
      mkdirSync(path, { recursive: true });
      trustProject(world, addProject(world, { path, name }).id);
    }
    const locale = (options.locale ?? "zh") === "zh" ? "zh" : "en";
    const library = notes?.library(world).library;
    // Written as if the user had said each one, by the same code a conversation uses.
    const seededAt = new Date(0).toISOString();
    if (library) for (const fact of (scenario.seed ?? BASE_SEED).about ?? []) rememberSaid(world, library, { fact, quote: `我${fact}`, both_true: true }, { runId: "seed", conversationId: "seed", asked: true, at: seededAt, words: [{ text: `我${fact}`, at: seededAt }] }, locale);
    await home.syncModule("calendar");
    if (pages.length || files.length) await home.syncModule("note");
    const before = new Map(listTodos(world, { includeDone: true, includeArchived: true }).map((todo) => [todo.id, todo]));
    let conversationId: string | undefined;
    if (scenario.session) {
      const path = join(dataDir, "project");
      mkdirSync(path, { recursive: true });
      const projectId = trustProject(world, addProject(world, { path }).id).id;
      conversationId = startSession(world, { projectId, title: [scenario.say].flat()[0]!.slice(0, 80), mode: "edits" }).id;
    }
    const replies: string[] = [];
    const said = Date.now();
    for (const [turn, goal] of [scenario.say].flat().entries()) {
      let context = Array.isArray(scenario.context) ? scenario.context[turn] : scenario.context;
      if (scenario.landed && turn === 0) {
        const { todo } = withCoreContext({ actor: "user" }, () => addTodo(world, { title: goal, said: goal, due: local(new Date().toISOString()).slice(0, 10) }));
        context = { ...(context ?? { view: "todo.list" }), selection: { id: `todo:${todo.id}`, title: goal.slice(0, 200), action: "landed" } };
      }
      const { run } = withCoreContext({ actor: "user" }, () => submitRun(world, { requestId: `${scenario.id}-${turn}`, goal, profile: scenario.session ? "developer" : "assistant", conversationId, ...(context ? { context } : {}) }));
      conversationId = run.conversationId;
      home.kick();
      const deadline = Date.now() + (options.timeoutMs ?? 180_000);
      for (;;) {
        await sleep(400);
        const { run: now } = getRun(world, run.id);
        if (now.state === "waiting_input" && now.request) {
          const answer = scenario.answer ?? now.request.options[0] ?? "你看着办，按最可能的来";
          result.asks.push({ question: now.request.question, options: now.request.options, answer });
          withCoreContext({ actor: "user" }, () => answerRequest(world, run.id, { requestId: now.request!.id, answer }));
          home.kick();
          continue;
        }
        if (now.state === "waiting_permission" && now.request) {
          result.asks.push({ question: `[permission] ${now.request.question}`, options: now.request.options, answer: "allow" });
          withCoreContext({ actor: "user" }, () => answerRequest(world, run.id, { requestId: now.request!.id, answer: "allow" }));
          home.kick();
          continue;
        }
        if (["completed", "failed", "cancelled", "interrupted"].includes(now.state)) {
          result.state = now.state;
          if (now.outcome?.error) result.error = now.outcome.error;
          replies.push(now.outcome?.reply ?? "");
          const { events } = getRun(world, run.id);
          for (const event of events) {
            const payload = event.payload as Record<string, unknown>;
            if (event.kind === "run.step" && payload.status === "started") result.tools.push(`${payload.tool}${payload.about ? `(${String(payload.about).slice(0, 60)})` : ""}`);
            if (event.kind === "run.handoff") result.handed.push(payload as unknown as HandOff);
            if (event.kind === "run.usage") result.model = String(payload.model);
          }
          break;
        }
        if (Date.now() > deadline) { result.state = "timeout"; break; }
      }
      if (result.state !== "completed") break;
      if (scenario.takeBack && turn === 0 && notes) {
        const noted = getRun(world, run.id).events.findLast((event) => event.kind === "note.remembered");
        if (noted) withCoreContext({ actor: "user" }, () => invokeOp(world, [notes], { op: "note.undo", requestId: `${scenario.id}-undo`, input: { entry: noted.payload.entry } }));
      }
    }
    result.saidMs = Date.now() - said;
    result.reply = replies.join("\n---\n");
    for (const proposal of listOpenProposals(world)) {
      result.proposals.push({ title: proposal.title, summary: proposal.summary, steps: proposal.steps.map((step) => ({ op: step.op, preview: step.preview, input: step.input })) });
      for (const step of proposal.steps) {
        const input = step.input as Record<string, any>;
        if (!step.op.startsWith("calendar.")) continue;
        const when = input.when as { start?: string; end?: string; date?: string; endDate?: string } | undefined;
        result.calendar.push({
          op: step.op, title: input.title ?? "", preview: step.preview,
          ...(when?.start ? { start: local(when.start), end: local(when.end!) } : {}),
          ...(when?.date ? { date: when.date, endDate: when.endDate } : {}),
          ...(input.location ? { location: input.location } : {}), ...(input.notes ? { notes: input.notes } : {}),
          ...(input.eventId ? { event: input.eventId } : {}), ...(input.response ? { response: input.response } : {}),
          ...(input.repeat ? { repeat: input.repeat } : {}),
        });
      }
    }
    const after = listTodos(world, { includeDone: true, includeArchived: true });
    for (const todo of after) {
      const old = before.get(todo.id);
      if (!old) result.todosAdded.push(todo);
      else if (JSON.stringify(old) !== JSON.stringify(todo)) result.todosChanged.push({ before: old, after: todo });
      before.delete(todo.id);
    }
    result.todosGone = [...before.values()];
    const about = library?.read(aboutId(locale));
    result.about = about ? readKept(about.text).lines.map((line) => line.text) : [];
    if (library) for (const page of library.list()) if (page.file && !page.zirma) result.pages[page.id] = library.read(page.id)?.text ?? "";
    result.aboutAsked = library ? openSuggestions(world, library, aboutId(locale)).filter((one) => one.kind === "remember").map((one) => one.replace ?? "") : [];
  } catch (error) {
    result.state = "harness_error";
    result.error = error instanceof Error ? error.message : String(error);
  } finally {
    result.ms = Date.now() - started;
    await engine.close();
    home.close();
  }
  return result;
}

export const helpers: Helpers = { local, adds: (result) => result.calendar.filter((step) => step.op === "calendar.add") };
