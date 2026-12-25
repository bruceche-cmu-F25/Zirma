/** The module contract. A module is one piece of the user's life (todos, a
 * calendar, a daily brief): its business rules as operations, the agent tools
 * that reach them, its tables, and what devices need to draw it.
 *
 * Modules are first-party code with full Node privileges; installing one means
 * trusting its code. Third parties extend Zirma through MCP and skills instead.
 */
import {
  ASSISTANT_ACTOR, coreContext, getProposal, getRun, openProposal, runCommand, sameProposal, sessionPermissions, withCoreContext, type Actor, type Migration, type ProposalStep, type RunTool, type ViewContext, type World,
  automationName, createAutomation, listAutomations, updateAutomation, userLocale, type AutomationView,
  addArea, deleteAreaRow, describeAreas, listAreas, type Area, type ToolAnswer,
  addPreference, listPreferences, removePreference, MAX_PREFERENCE,
  claimOutbound, finishOutbound, retryOutbound, type Outbound,
  type ReminderEvent, type ReminderTodo, type ReminderMail, type RefusalCode,
} from "@zirma/core";
import type { FileKind } from "@zirma/core";
import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";

export { Type, type Static, type TSchema };

/** What of the core a module may use: the world and its migrations, recording its own events, the shared areas of
 * life, the user's language, the outbound queue for changes outside Zirma, amending its own proposed steps,
 * what the user said themself in the conversation a run is working in, which run is calling a tool, where a run it
 * started stands, the conversations its things are in (refs.ts: recording what it wrote, following a rename), which
 * of the user's long-running things something is part of (parts.ts: a todo hung on a goal, by refs, so no module
 * needs to know another), the user's automations as their page lists them (which there are, when each
 * next runs) and turning one off and on again, what the log says happened to things by their refs since a point in it (events.ts `eventsAbout`: a
 * goal keeps up with its todos and pages this way) and the conversations a thing is in, how a tool says what it read
 * of the user's things (`ToolAnswer`, core run-sources.ts), and reading a page on the public web without reaching
 * this machine or a private network (core net.ts). Modules import these from here, never from @zirma/core, and never query the core's tables
 * (packages/server/test/module-types.test.ts holds them to both), so the core can change everything else, its
 * tables and run internals included, without touching a module. */
export {
  type World, type Migration, type Locale, type Outbound, type Proposal, type ProposalStep,
  recordDomainEvent, changedFields, lastChangesOf, withDefaultActor, newId, localDate, localTime, localStamp, pad2, ASSISTANT_ACTOR, type AssistantActor,
  isArea, unknownArea, areaName, describeAreas,
  userLocale, savedLocale, localeOf, localeTag, acceptLanguage,
  enqueueOutbound, listOutbound,
  getProposal, proposalsOf, amendProposal, withdrawProposals, sameProposal, refusedSteps, ProposalStateError,
  saidHere, userSaid, plainSaid, type SaidHere,
  carryTicket, closeTicket, doneTicket, getTicket, latestTicket, retryAt, ticketOf, TICKET_KEY, type JobTicket, type TicketEnding,
  actingRun, runScope, runIs, type RunGroup, type RunPhase, type RunState, conversationWords, SCOPE_PAGES, type Scope, assistantNameOf,
  actingTurn, followRefs, recordRef, type RefHow,
  setWhole, wholeOf, wholesOf, partsOf, dropParts, PartError, type Part,
  listAutomations, listAutomationRuns, automationName, switchAutomation, type AutomationView,
  eventsAbout, latestEventSeq, conversationsAbout, type CoreEvent, type ThingConversation,
  type Area, type ReminderEvent, type ReminderTodo, type ReminderMail, getSettings, mailRemindersOn,
  listAreas, SOURCE_LIMITS, type SourceEntry, type ToolAnswer, type ToolSources,
  REFUSAL_CODES, type RefusalCode,
} from "@zirma/core";
export { getPublic, readBody, decodeText, isPublicAddress, publicLookup, PageFetchError, type Lookup } from "@zirma/core/net";

/** How much consent an operation needs (ARCHITECTURE.md §5.2). `external` changes something outside Zirma (the
 * user's Google Calendar, an email sent from their Gmail): a run never does it directly, it can only propose it. */
export const PERMISSION_LEVELS = ["read", "local", "batch", "irreversible", "external"] as const;
export type PermissionLevel = (typeof PERMISSION_LEVELS)[number];
/** What an unattended run may do without asking. */
export const RUN_LEVELS: readonly PermissionLevel[] = ["read", "local"];

/** A module's background job (ZirmaModule.jobs). */
export interface ModuleJob {
  instructions: string | ((world: World) => string);
  tools: readonly ModuleTool[];
  /** Whether a run of this job is due now. The home node asks every half minute. The module keeps its own books
   * here (finishes a pass whose ticket is settled, does the part that needs no model) and answers the run to start,
   * or null. A job without it is started only by code that names it. */
  due?(world: World, clock: JobClock): JobRun | null;
  /** `given`: the job may also read the web addresses written in its own request (the one the home node started it
   * with), and no other. Left out, a job has nothing to do with the web. */
  web?: "given";
  /** A run of this job has done it once it completes: a pass that may rightly change nothing (the notes' weekly one).
   * Left out, a run has done it only when one of its tools said so (`doneTicket`); one that completes without is
   * ended `no_result`. */
  doneWhenCompleted?: boolean;
}

/** What a module gives a development session (`ZirmaModule.session`). */
export interface ModuleSession {
  /** Only `read` and `local` tools are bound; while the session is in plan mode, the `local` ones do nothing. */
  tools: readonly ModuleTool[];
  /** What the session is told about them: when they are meant and when the project is. Read again for each run. */
  guidance(world: World): string;
}

/** What a job is told when it is asked whether it is due. How a run it started stands is its ticket's to say
 * (`getTicket`, `latestTicket`), never the run's: the ticket is settled wherever the run stops. */
export interface JobClock {
  now: number;
}

/** One run of a job, as the module wants it started. Its conversation is archived from the start: it is not one of
 * the user's chats and never waits on them, but it is kept, so what was read and written can be looked at later.
 * The home node opens the run's job ticket with it (core job-tickets.ts, docs/design/job-runs.md): what the run's
 * tools ask before they write (`ticketOf`), ended by the home node however the run stops. */
export interface JobRun {
  /** Names this start: asked twice with the same one, the home node starts one run. */
  requestId: string;
  goal: string;
  /** The title of the run's conversation, in the user's language. */
  title: string;
  /** What the run is for (a page's id, a save's id); left out for a job about everything (a weekly pass). A newer run
   * of the job for the same thing closes the ticket of the one before. */
  subject?: string | null;
  /** Record the run id and its ticket's id synchronously in the transaction that queues it, with what the module
   * keeps for the run: a start that fails then leaves nothing behind. Throw to roll back all. */
  started(runId: string, ticket: string): void;
}

/** What the home node hands a module that has work of its own to do (ZirmaModule.start). */
export interface ModuleHost {
  world: World;
  /** For the operator's log. */
  log(message: string): void;
  /** Hears which kinds of events each commit recorded, as the commit lands. Note what there is to do and do it
   * afterwards (a timer, setImmediate): never write from inside the listener. Returns what stops listening. */
  onEvents(listener: (kinds: ReadonlySet<string>) => void): () => void;
  /** Reads the module's own mirror again now (its `sync`); resolves when that pass is done. */
  sync(): Promise<void>;
  /** The module's own work wrote something its snapshot says, and recorded no event for it (a file read in from
   * the folder): the snapshot the home node keeps is worked out again when next asked for. */
  changed(): void;
  /** Starts a run of one of the module's jobs now, as the clock would when `due` answers it (the next step of work
   * the module is driving, which should not wait for the clock). Answers the run's id. */
  startJob(job: string, run: JobRun): string;
}

/** What a bridge is handed: a module's host without a mirror of its own to read, or jobs of its own to start. */
export type BridgeHost = Omit<ModuleHost, "sync" | "changed" | "startJob">;

/** A small piece that joins modules (a to-do ticked in a note is finished on the todo list). It uses only what
 * those modules offer in the open and never reads their tables; the code that puts the home node together hands it
 * the modules it joins. The home node starts it only when every module it names is there. */
export interface ModuleBridge {
  /** The ids of the modules it joins. */
  between: readonly string[];
  /** Called once the home node is up; returns what stops it. */
  start(host: BridgeHost): () => void;
}
export const defineBridge = (bridge: ModuleBridge): ModuleBridge => bridge;

/** A domain operation a device invokes directly (a click, an edit). It has no permission level: a device's own
 * command is the user's decision. Levels say what a run may do, and belong to tools. */
export interface ModuleOp<P extends TSchema = TSchema> {
  /** `<module>.<verb>`, for example `todo.complete`. */
  name: string;
  input: P;
  /** Synchronous: it opens its own world transaction. Returns JSON. */
  run(world: World, input: Static<P>): unknown;
  /** The same target cannot be selected twice for this operation in one decision. */
  uniqueBy?(input: Static<P>): string;
  /** The steps of one yes that go in together (several lines or changes to one file: one write). They are grouped by
   * `key`, and each group is carried out by one `run` when its first step comes up; the rest of the group then have
   * nothing left to do. Without it, each step runs by itself. A proposal may mix it with other operations and keys,
   * and if any group fails, the whole yes rolls back. */
  together?: {
    key(input: Static<P>): string;
    run(world: World, inputs: Static<P>[]): unknown;
  };
}

/** An operation as an agent reaches it: described for a model, answered in text. */
export interface ModuleTool<P extends TSchema = TSchema> {
  /** `<module>_<verb>`, for example `todo_add`. */
  name: string;
  label: string;
  description: string;
  /** How much consent a call needs. Choosing it, ask too whether this is something only the user decides (`needsUser`). */
  level: PermissionLevel;
  /** Only for a run someone is there for: it changes what only the user decides (what Zirma remembers about them, say).
   * A run nobody is there for (an automation's) is never given it, under any name (core RunTool.needsUser). */
  needsUser?: true;
  parameters: P;
  /** Its answer; one that has to wait for something outside the world (the Mac app's browser pane) may come later.
   * A tool that reads the user's things also says what it read, as small records by kind (`ToolAnswer.sources`):
   * the home node keeps them for an automation's run, and its page draws from them, never from the text. */
  execute(world: World, params: Static<P>): string | ToolAnswer | Promise<string | ToolAnswer>;
  /** What one call is about, shown as a step ("Hand in report"). */
  describe?(world: World, params: Static<P>): string;
  /** For `irreversible` tools: the question that asks the user to allow this one call. */
  confirm?(world: World, params: Static<P>): string;
  /**
   * For tools a run may propose instead of doing: the device operation this call stands for, pinned to the exact
   * records it names now (ids and revisions, not a title to search later), and the subjects it touches
   * (`todo:<id>`), so the proposal goes stale if they change. Tools without it cannot be proposed. One that cannot be
   * pinned says why with `{ error }`, or throws `Refused`.
   */
  pin?(world: World, params: Static<P>): { op: string; input: unknown; subjects?: string[]; preview?: string; detail?: string } | { error: string };
}

/** A view a device can open for a module: a pane beside the conversation, or a page. */
export interface ModuleView {
  /** Unique within the module, e.g. `list`. */
  id: string;
  title: string;
}

export interface ZirmaModule {
  /** Lowercase; prefixes its ops, tools, event kinds and tables. */
  id: string;
  title: string;
  migrations: readonly Migration[];
  ops: readonly ModuleOp[];
  /** Reads a device makes that are too big for the snapshot (one mail's body). Not commands: nothing is recorded. */
  queries?: readonly ModuleQuery[];
  tools: readonly ModuleTool[];
  /** Views devices know how to draw from the snapshot. */
  views?: readonly ModuleView[];
  /** How a run should use this module's tools. Appended to the run's instructions. A function for words that depend
   * on the user's own data (their areas), read again for each run. */
  guidance?: string | ((world: World) => string);
  /** Words for a run in one conversation the module knows as its own (a long-term thing's main thread,
   * docs/design/desk.md §4.1 2): what the assistant is doing in that conversation, added after every module's
   * guidance. Null for any other conversation, which is most. Asked as each run in a conversation starts; the
   * assistant stays the one assistant, with the same tools. */
  talkGuidance?(world: World, conversationId: string): string | null;
  /** Work the module has a model do in the background, each under a profile of its own (`<module>-<job>`): what the
   * run is told it is, and the only tools it gets. Nobody is there (unattended), so only `read` and `local` tools are
   * bound; a job's tools are offered to no other run. Started by the home node when the job says it is due
   * (`ModuleJob.due`), never by the model. */
  jobs?: Readonly<Record<string, ModuleJob>>;
  /** The few of its tools a development session has too. A session is about its project, so a module gives it
   * nothing unless it says so here (docs/design/dev-mode.md §4.3): what the user would otherwise have to name a
   * path for, or carry over by hand. */
  session?: ModuleSession;
  /** Work of the module's own that goes on while the home node is up (watching its folder, following events).
   * Called once the node is up; returns what stops it. What it needs of the node comes in `host`. */
  start?(host: ModuleHost): () => void;
  /** The user removed an area: move what of this module's was in it to `moveTo`, or to no area. Runs in the same
   * transaction as the removal (`removeArea`). */
  areaRemoved?(world: World, id: string, moveTo: string | null): void;
  /** A run has just proposed these steps (any module's), replacing the steps of `replaced` if it corrects earlier
   * proposals. A module may act on them at once (a proposed meeting goes on the todo list) and say what it did in
   * a line the run reads. */
  proposed?(world: World, proposal: { id: string; steps: readonly ProposalStep[]; replaced: readonly (ProposalStep & { origin: { id: string; index: number } })[] }): string | void;
  /** Addresses the module answers itself (see `ModuleRoute`). */
  routes?: readonly ModuleRoute[];
  /** The other sites this module's pages may frame, as `https://host` each (a video's player in a note). The home
   * node names them in the interface's Content-Security-Policy; a site no module names cannot be framed. */
  frames?: readonly string[];
  /** What a device needs to draw this module right now. JSON. */
  snapshot?(world: World): unknown;
  /** Optional changes from the previous revision. Null asks the host to send the whole snapshot. */
  snapshotPatch?(before: unknown, after: unknown): unknown | null;
  /** What changes the snapshot besides this module's own events (`<id>.…`), as event kinds or their beginnings
   * (`"outbound."`, `"connection."`). The home node keeps a snapshot until one of them is recorded, or one of this
   * module's operations was carried out, or it has run a pass of this module, or the day has changed; so a snapshot
   * may read nothing whose change is none of these (a tool that writes records an event of the module's own).
   * In development a snapshot kept wrongly is logged with what was recorded meanwhile. */
  snapshotAfter?: readonly string[];
  /** The snapshot also says things by the clock alone (a line that goes away after a while, "again at 14:30"). A
   * kept one may then be a little behind, and development cannot tell that from a kind left out of `snapshotAfter`,
   * so it does not check this module's (the thirty seconds still bound it). */
  snapshotReadsClock?: boolean;
  /** What a finished run read of the user's things is kept as its tools gave it (`ToolAnswer.sources`, by kind:
   * `calendar`, `mail`, …; a kind not there was not read). A module may say where its own are today: an event's
   * colour now, the key of a message that is still in the mailbox. What it returns is laid over the record; something
   * that has gone gets nothing. `reply` is what the run said. */
  sourcesToday?(world: World, read: Readonly<Record<string, unknown>>, reply: string): Record<string, unknown>;
  /** What this module gives the reminders (docs/design/reminders.md): its things to be told about, as plain data. */
  reminders?: {
    read(world: World): { events?: ReminderEvent[]; todos?: ReminderTodo[]; mail?: ReminderMail[] };
    /** Whether an all-day event is a day off by this module's words (the todo list's): not a meeting to be told about. */
    dayOff?(world: World, event: { allDay: boolean; title: string; calendarId?: string }): boolean;
    /** What changes what `read` says, as event kinds or their beginnings; this module's own (`<id>.`) unless said. */
    after?: readonly string[];
    /** While its reminders are on, how often the home node has this module's outside service read (mail: every five
     * minutes); null: as usual. */
    syncEveryMs?(world: World): number | null;
  };
  /** For a module that mirrors an outside service (a calendar, a mailbox): the home node calls `run` now and then,
   * and when a device asks for fresh data. It reads through `services` and writes its own tables; a failure is the
   * module's to record (say, per account) so its page can say what went wrong. Never called concurrently. */
  sync?: {
    everyMs: number;
    /** Event kinds after which a pass should run soon, not at the next scheduled one (a link was saved: look its
     * page up now). The module's own events, usually. */
    onEvents?: readonly string[];
    /** Says `retrySoon` when a service could not be reached for some of it (a dropped network, Google down for a
     * moment): the home node then tries again within seconds, backing off, instead of leaving the error up until
     * the next scheduled pass. Not for a refusal that waits on the user (reconnect). */
    run(world: World, services: ModuleServices, signal: AbortSignal): Promise<void | { retrySoon?: boolean }>;
  };
  /** A small file the module keeps and a device shows (a site's icon): GET /api/modules/<id>/files/<name>. Only
   * images are served, as the bytes say they are; null when there is none by that name. */
  file?(world: World, name: string): { type: string; bytes: Uint8Array } | null;
  /** For a module that changes an outside service (adds an event, sends an email): how ONE accepted change is
   * delivered. The module only says how it went; the queue is not its business. The home node takes each change
   * waiting for the module (core outbound.ts), calls this, and records the ending (`deliverQueued`). It may throw a
   * ServiceError instead of answering. Never called concurrently for one module. */
  deliver?(world: World, outbound: Outbound, services: ModuleServices, signal: AbortSignal): Promise<Delivered>;
}

/** How one delivery went, as the module that made it knows. */
export type Delivered =
  | { state: "done"; result?: unknown }
  /** The service refused, or the user took the permission away: it did not happen, and trying again would not help. */
  | { state: "failed"; error: string }
  /** No clear answer: the service could not be reached, or answered with an error of its own. It may or may not
   * have happened. What that means is the queue's rule, not the module's: a change that is safe to deliver again
   * waits for the next pass; one that is not (an email) is marked unknown, and the user is asked to check. */
  | { state: "unclear"; error: string };

/** What a service's answer that is not a success says about a change, the same for every module: a refusal (4xx)
 * did not happen, and asking again would get the same no, so it `failed`. A server's error (5xx) may or may not have
 * happened: `unclear`. A 408 or 429 did not happen yet, the service asked to be asked later: a change that is safe to
 * deliver again (`idempotent`) is `unclear`, so the queue tries it in a later pass; one that is not (an email) `failed`,
 * and the user sends it again when they choose. */
export function deliveryState(status: number, idempotent: boolean): "failed" | "unclear" {
  if (status >= 500) return "unclear";
  if (status === 408 || status === 429) return idempotent ? "unclear" : "failed";
  return "failed";
}

/** The outside services the user has connected, as the home node hands them to modules' syncs. */
export interface ModuleServices {
  google?: GoogleService;
}

/** Google, for reading: the accounts the user connected (ones that need reconnecting are left out), and a session
 * per account that makes authorised GETs. One session per pass: getting it may refresh the account's token. */
export interface GoogleService {
  accounts(includeBroken?: boolean): Array<{ email: string; capabilities: readonly string[] }>;
  session(email: string): Promise<GoogleSession>;
}
export interface GoogleSession {
  /** A read; throws ServiceError unless Google answers 2xx. */
  get(url: string, signal?: AbortSignal): Promise<Record<string, unknown>>;
  /** A change. Answers whatever status Google gave (a 409 or 412 means something to the caller); throws ServiceError
   * only when Google could not be asked or refused the account (401). */
  send(method: "POST" | "PATCH" | "PUT" | "DELETE", url: string, body?: unknown, options?: { headers?: Record<string, string>; signal?: AbortSignal }): Promise<{ status: number; body: Record<string, unknown> }>;
}

/** Why an outside service could not be read: `reconnect` (the user must sign in again in Settings) or `unavailable`. */
export class ServiceError extends Error {
  override readonly name = "ServiceError";
  readonly code: "reconnect" | "unavailable";
  readonly status?: number;
  constructor(code: "reconnect" | "unavailable", message: string, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** The services as one pass sees them: an account's session is got once and shared by every change in the pass
 * (getting one may refresh the account's token). */
function forOnePass(services: ModuleServices): ModuleServices {
  const google = services.google;
  if (!google) return services;
  const sessions = new Map<string, Promise<GoogleSession>>();
  return {
    ...services,
    google: {
      accounts: (includeBroken) => google.accounts(includeBroken),
      session(email) {
        let session = sessions.get(email);
        if (!session) sessions.set(email, session = google.session(email));
        return session;
      },
    },
  };
}

/** One pass over the changes waiting for `module`: each is claimed, handed to the module's `deliver`, and ended as
 * the module says, oldest first, once per pass (one that must wait is tried again in a later pass, not this one).
 * A ServiceError thrown instead of an answer is read the same way for every module: `reconnect` means the account
 * no longer lets Zirma in, so it did not happen; anything else is unclear. Stops between changes when `signal`
 * says the home node is closing. Returns how many changes it handled. */
export async function deliverQueued(world: World, module: ZirmaModule, services: ModuleServices, signal: AbortSignal = new AbortController().signal): Promise<number> {
  if (!module.deliver) return 0;
  const pass = forOnePass(services);
  const tried = new Set<string>();
  for (;;) {
    if (signal.aborted) break;
    const outbound = claimOutbound(world, module.id, tried);
    if (!outbound) break;
    tried.add(outbound.id);
    let outcome: Delivered;
    try {
      outcome = await module.deliver(world, outbound, pass, signal);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      outcome = error instanceof ServiceError && error.code === "reconnect" ? { state: "failed", error: message } : { state: "unclear", error: message };
    }
    if (outcome.state === "unclear") retryOutbound(world, outbound.id, outcome.error);
    else finishOutbound(world, outbound.id, outcome);
  }
  return tried.size;
}

/** A refusal is thrown (`Refused`, docs/design/refusals.md 3.1), never answered: whoever reads an answer (a device,
 * a proposal, a test) takes it as done. Typed as one of these, an op's or query's answer does not compile
 * (`defineOp`, `defineQuery`); one that gets past the types fails where it is answered, as the module's mistake. */
type RefusalShape = { ok: false } | { error: unknown };
type NotRefusal<R> = [Extract<R, RefusalShape>] extends [never] ? unknown : { "throw Refused instead of answering a refusal": Extract<R, RefusalShape> };

/** A module answered a refusal instead of throwing one: its own mistake, so a fault (the server's 500), not a no. */
export class RefusalAnswered extends Error {
  override readonly name = "RefusalAnswered";
  constructor(what: string) { super(`${what} answered a refusal; it throws Refused instead (docs/design/refusals.md 3.1)`); }
}

/** An answer of an op, a query or a route, let through only as something done (above). */
export function answered<T>(what: string, answer: T): T {
  const shape = answer as { ok?: unknown; error?: unknown } | null;
  if (shape && typeof shape === "object" && (shape.ok === false || typeof shape.error === "string")) throw new RefusalAnswered(what);
  return answer;
}

/** A read a device makes on demand (POST /api/queries/<name>): `<module>.<noun>`, synchronous, changes nothing. */
export interface ModuleQuery<P extends TSchema = TSchema> {
  name: string;
  input: P;
  run(world: World, input: Static<P>): unknown;
}
export const defineQuery = <P extends TSchema, R>(query: Omit<ModuleQuery<P>, "run"> & { run(world: World, input: Static<P>): R & NotRefusal<R> }): ModuleQuery =>
  query as unknown as ModuleQuery;

/** Answers a device's query; the input is checked like an op's. */
export function runQuery(modules: readonly ZirmaModule[], world: World, name: string, input: unknown): unknown {
  const query = modules.flatMap((module) => module.queries ?? []).find((candidate) => candidate.name === name);
  if (!query) throw new UnknownOpError(name);
  return answered(query.name, query.run(world, checked(query.input, input ?? {}, `input for ${query.name}`)));
}

/** Keeps each op's and tool's parameter types while building a module. An op's answer that could be a refusal does
 * not compile (`answered`). */
export const defineOp = <P extends TSchema, R, G>(op: Omit<ModuleOp<P>, "run" | "together"> & {
  run(world: World, input: Static<P>): R & NotRefusal<R>;
  together?: { key(input: Static<P>): string; run(world: World, inputs: Static<P>[]): G & NotRefusal<G> };
}): ModuleOp => op as unknown as ModuleOp;
export const defineTool = <P extends TSchema>(tool: ModuleTool<P>): ModuleTool => tool as unknown as ModuleTool;

export function defineModule(module: ZirmaModule): ZirmaModule {
  if (!/^[a-z][a-z0-9]{0,31}$/.test(module.id)) throw new Error(`Invalid module id: ${module.id}`);
  for (const migration of module.migrations) {
    if (!migration.id.startsWith(`${module.id}:`)) throw new Error(`Migration ${migration.id} must be named ${module.id}:<n>`);
  }
  for (const op of module.ops) {
    if (!op.name.startsWith(`${module.id}.`)) throw new Error(`Op ${op.name} must be named ${module.id}.<verb>`);
  }
  for (const query of module.queries ?? []) {
    if (!query.name.startsWith(`${module.id}.`)) throw new Error(`Query ${query.name} must be named ${module.id}.<noun>`);
  }
  for (const tool of module.tools) {
    if (!tool.name.startsWith(`${module.id}_`)) throw new Error(`Tool ${tool.name} must be named ${module.id}_<verb>`);
  }
  return module;
}

export class OpInputError extends Error {
  override readonly name = "OpInputError";
}

function checked<P extends TSchema>(schema: P, input: unknown, what: string): Static<P> {
  if (Value.Check(schema, input)) return input as Static<P>;
  const first = [...Value.Errors(schema, input)][0];
  throw new OpInputError(`Invalid ${what}${first ? `: ${first.instancePath || "input"} ${first.message}` : ""}`);
}

/** A value checked against a schema, as an operation's input is: for a route's JSON body (the home node does it). */
export const checkedAgainst = checked;

// ---- addresses of a module's own -----------------------------------------------------------------------------------

/** Who may use an address: any paired device (and this machine); a device let into development sessions; or only
 * the machine the home node runs on. */
export type RouteAccess = "device" | "dev" | "local";

/** What a route is handed. */
export interface RouteRequest<B = unknown> {
  world: World;
  query: URLSearchParams;
  /** The body: the JSON, checked against `body.json`; or the bytes; undefined for a route that takes none. */
  body: B;
  /** What these bytes are, told from the bytes themselves; null for what the home node does not hand to a browser
   * as itself. */
  sniff(bytes: Uint8Array): { kind: FileKind; type: string } | null;
  /** The route wrote something its module's snapshot says and recorded no event for it (yet). */
  changed(): void;
  /** Starts a run of one of this module's jobs now, as the home node does for one that is due: under the job's own
   * profile, in a conversation of its own that is archived from the start. Answers the run's id. If it cannot be
   * started, `run.failed` is called and the error thrown on. */
  startJob(job: string, run: JobRun): string;
  /** Whether the user lets Zirma read the web. */
  web: { on: boolean };
  log(message: string): void;
}

/** What a route answers: JSON, or bytes with their headers (a HEAD of a GET route gets the headers alone), or a file
 * on the home node's disk. A file is sent as it is read, never held whole in memory, and when the device asks for a
 * part of it (`Range`, as a browser does to seek in a video) that part is sent alone; `headers` says what it is, its
 * length is the home node's to say. */
export type RouteAnswer =
  | { status: number; json: unknown }
  | { status: number; headers: Record<string, string | number>; bytes: Uint8Array }
  | { status: 200; headers: Record<string, string | number>; file: string };

/** An address the module answers itself, for what is not an operation (operations keep their input in the log: a
 * page's text saved every second, a file's bytes). The home node decides who may reach it from `access`, reads the
 * body within its limit and checks it, and only then calls `handle`. `path` is the whole address (`/api/notes/save`);
 * it may not be one of the home node's own, or another module's. */
export interface ModuleRoute<B = unknown> {
  /** GET also answers HEAD. */
  method: "GET" | "POST";
  path: string;
  access: RouteAccess;
  body?: { json: TSchema; maxBytes?: number } | { bytes: { max: number; tooBig: string; code?: string } };
  handle(request: RouteRequest<B>): RouteAnswer | Promise<RouteAnswer>;
}
/** Keeps a route's body type while building a module. */
export const defineRoute = <B = undefined>(route: ModuleRoute<B>): ModuleRoute => route as unknown as ModuleRoute;

/** Where a module says what went wrong when no host hands it a log (a snapshot, a run's instructions): the operator's
 * log, as the home node writes it (server/src/cli.ts). */
export const operatorLog = (message: string) => console.log(`[zirma] ${message}`);

const why = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A part that may fail without failing what it is part of (a snapshot drawn without its suggestions, one goal folder
 * that cannot be read): `fallback` when `read` throws, and why in the operator's log, never silently
 * (docs/design/errors.md). An expected miss (no such file) is not a failure: answer it without this. */
export function orElse<T>(what: string, read: () => T, fallback: T, log: (message: string) => void = operatorLog): T {
  try { return read(); } catch (error) { log(`${what}: ${why(error)}`); return fallback; }
}

/** The same for a promise: `.catch(logFailure("notes: read a file now", log))` gives null and says why. */
export const logFailure = (what: string, log: (message: string) => void = operatorLog) => (error: unknown): null => {
  log(`${what}: ${why(error)}`);
  return null;
};

/** How a module says no, from an operation, a query or one of its own addresses (docs/design/refusals.md): it throws
 * this, and nothing is changed. `code`: why, one of the reasons every module shares, which the interface says in the
 * user's language. `words`: a few English words for the log and the model, never what a page says. `detail`: what
 * the page needs to say more (the text as it is now, when a save met someone else's). `status`: only when the
 * code's own (server wire.ts) is not right, such as 501 for what this machine cannot do. */
export class Refused extends Error {
  override readonly name = "Refused";
  readonly code: RefusalCode;
  readonly detail?: Record<string, unknown>;
  readonly status?: number;
  constructor(code: RefusalCode, words: string, detail?: Record<string, unknown>, status?: number) {
    super(words);
    this.code = code;
    this.detail = detail;
    this.status = status;
  }
}

export class UnknownOpError extends Error {
  override readonly name = "UnknownOpError";
  constructor(name: string) { super(`No such operation: ${name}`); }
}

/** An operation's input as a device sent it, checked against the operation's schema. */
export function opInput<P extends TSchema>(op: Pick<ModuleOp<P>, "name" | "input">, input: unknown): Static<P> {
  return checked(op.input, input ?? {}, `input for ${op.name}`);
}

/** Runs one operation as a device's command, and this is the only way one is run: its input is checked, it happens
 * at most once per request id (core `runCommand`), and what it changes is recorded as the user's (or `actor`'s).
 * A module's operations and the harness's own (server commands.ts) both come through here. */
export function runOp(world: World, op: ModuleOp, request: { requestId: string; input: unknown; actor?: Actor }): { result: unknown; replayed: boolean } {
  const input = opInput(op, request.input);
  return withCoreContext({ actor: request.actor ?? "user" }, () =>
    runCommand(world, { requestId: request.requestId, command: op.name, input }, () => answered(op.name, op.run(world, input))));
}

/** A device's command to a module, by the operation's name. */
export function invokeOp(
  world: World,
  modules: readonly ZirmaModule[],
  request: { op: string; requestId: string; input: unknown; actor?: Actor },
): { result: unknown; replayed: boolean } {
  const op = modules.flatMap((module) => module.ops).find((candidate) => candidate.name === request.op);
  if (!op) throw new UnknownOpError(request.op);
  return runOp(world, op, request);
}

/** The tools a run may use, bound to the world. Code decides this, never the
 * model: `levels` run directly; `askFor` levels run only after the user allows
 * each call (the core asks). Everything else is not offered at all.
 */
export function runTools(
  world: World,
  modules: readonly ZirmaModule[],
  policy: { levels?: readonly PermissionLevel[]; askFor?: readonly PermissionLevel[] } = {},
): RunTool[] {
  const levels = policy.levels ?? RUN_LEVELS;
  const askFor = policy.askFor ?? ["irreversible"];
  return modules.flatMap((module) => module.tools).filter((tool) => levels.includes(tool.level) || askFor.includes(tool.level)).map((tool) => bindTool(world, tool, levels));
}

/** What the run acting now was asked with: the page it came from and what was picked there. Null anywhere but inside
 * one of a run's tool calls, and for a run asked from no page. */
export function askedWith(world: World): ViewContext | null {
  const run = coreContext()?.run;
  return run ? getRun(world, run.id).run.context : null;
}

/** The profiles of the modules' background jobs (ZirmaModule.jobs), by name (`<module>-<job>`). */
export function jobProfiles(world: World, modules: readonly ZirmaModule[]): Record<string, { instructions: string; tools: RunTool[]; unattended: true; web?: "given" }> {
  const out: Record<string, { instructions: string; tools: RunTool[]; unattended: true; web?: "given" }> = {};
  for (const module of modules) {
    for (const [name, job] of Object.entries(module.jobs ?? {})) {
      out[`${module.id}-${name}`] = {
        get instructions() { return typeof job.instructions === "function" ? job.instructions(world) : job.instructions; },
        tools: job.tools.filter((tool) => RUN_LEVELS.includes(tool.level)).map((tool) => bindTool(world, tool, RUN_LEVELS)),
        unattended: true,
        ...(job.web ? { web: job.web } : {}),
      };
    }
  }
  return out;
}

/** What a model reads when a tool's work said no: its words. Anything else thrown is a failure, and stays one. */
function refusedWords(error: unknown): string {
  if (error instanceof Refused) return error.message;
  throw error;
}

/** What a tool of a module that writes answers while its session is in plan mode. */
const PLANNING = "Not done: this session is in plan mode, where nothing is written. Say what you would write and where; the user can change the session's mode.";

/** The modules' tools a development session has (ZirmaModule.session). The mode is read at each call, as it can
 * change in the middle of a run. */
export function sessionTools(world: World, modules: readonly ZirmaModule[]): RunTool[] {
  const planning = (): boolean => {
    const run = coreContext()?.run;
    return !run || sessionPermissions(world, getRun(world, run.id).run.conversationId).mode === "plan";
  };
  return modules.flatMap((module) => module.session?.tools ?? []).filter((tool) => RUN_LEVELS.includes(tool.level)).map((tool) => {
    const bound = bindTool(world, tool, RUN_LEVELS);
    if (tool.level === "read") return bound;
    return { ...bound, execute: (params, signal, context) => (planning() ? PLANNING : bound.execute(params, signal, context)) };
  });
}

/** What a development session is told about those tools, as it is now. */
export function sessionGuidance(world: World, modules: readonly ZirmaModule[]): string {
  return modules.map((module) => module.session?.guidance(world)).filter(Boolean).join("\n\n");
}

function bindTool(world: World, tool: ModuleTool, levels: readonly PermissionLevel[]): RunTool {
  const parse = (params: Record<string, unknown>) => checked(tool.parameters, params, `parameters for ${tool.name}`);
  const safely = (text: () => string | undefined) => { try { return text(); } catch { return undefined; } };
  const runTool: RunTool = {
    name: tool.name,
    label: tool.label,
    description: tool.description,
    parameters: tool.parameters as unknown as Record<string, unknown>,
    // A refusal is the model's to read, in its words, as any answer is (docs/design/refusals.md §3.1).
    execute: (params) => {
      try {
        const answer = tool.execute(world, parse(params));
        return answer instanceof Promise ? answer.catch(refusedWords) : answer;
      } catch (error) {
        return refusedWords(error);
      }
    },
    ...(tool.describe ? { describe: (params) => safely(() => tool.describe!(world, parse(params))) ?? "" } : {}),
    ...(tool.needsUser ? { needsUser: true } : {}),
  };
  if (!levels.includes(tool.level)) {
    runTool.permission = (params) => safely(() => tool.confirm?.(world, parse(params))) ?? `${tool.label}？`;
  }
  return runTool;
}

/** Checks a whole selection before its first side effect, including proposals saved by an older version: every step
 * names an operation, its input passes that operation's checks, and no target is chosen twice where that is refused
 * (`uniqueBy`). */
function checkSelection(modules: readonly ZirmaModule[], steps: readonly ProposalStep[]): void {
  const ops = modules.flatMap((module) => module.ops);
  const used = new Map<string, Set<string>>();
  for (const step of steps) {
    const op = ops.find((candidate) => candidate.name === step.op);
    if (!op) throw new UnknownOpError(step.op);
    const input = checked(op.input, step.input, `input for ${op.name}`);
    if (!op.uniqueBy) continue;
    const key = op.uniqueBy(input);
    const seen = used.get(op.name) ?? new Set<string>();
    if (seen.has(key)) throw new Error(`Propose ${op.name} separately, at most once per item.`);
    used.set(op.name, seen.add(key));
  }
}

/** The steps of `steps` that go in together with `step` (`ModuleOp.together`): its operation's, under its key, in
 * their order. */
function groupOf(op: ModuleOp, together: NonNullable<ModuleOp["together"]>, steps: readonly ProposalStep[], step: ProposalStep): ProposalStep[] {
  const keyOf = (one: ProposalStep) => together.key(checked(op.input, one.input, `input for ${op.name}`));
  const key = keyOf(step);
  return steps.filter((one) => one.op === op.name && keyOf(one) === key);
}

/** The proposal whose accepted steps are being written, if any. A module with files can use getProposal
 * after a restart to tell whether the database committed those writes. */
export const acceptingProposal = (): string | undefined => coreContext()?.proposalId;

/** Runs one proposal step as the device operation it is, with the same input checks as a click. On a yes, the first
 * step checks the whole selection first, and steps that go in together (`ModuleOp.together`) run as one when the
 * first of them comes up. Throws on failure (a refusal is thrown, `Refused`), so the proposal's steps roll back
 * together. */
export function applyStep(world: World, modules: readonly ZirmaModule[], step: ProposalStep): unknown {
  const op = modules.flatMap((module) => module.ops).find((candidate) => candidate.name === step.op);
  if (!op) throw new UnknownOpError(step.op);
  const steps = coreContext()?.proposalSteps;
  if (steps && !steps.includes(step)) throw new Error("Step outside the accepted proposal");
  if (steps && step === steps[0]) checkSelection(modules, steps);
  let result: unknown;
  if (steps && op.together) {
    const group = groupOf(op, op.together, steps, step);
    // Carried out already, with the first of its group.
    if (group[0] !== step) return undefined;
    result = op.together.run(world, group.map((one) => checked(op.input, one.input, `input for ${op.name}`)));
  } else {
    result = op.run(world, checked(op.input, step.input, `input for ${op.name}`));
  }
  return answered(op.name, result);
}

/** Shared by interactive sessions. Asking a question requires no access to personal modules. */
export function askUserTool(): RunTool {
  return {
    name: "ask_user",
    label: "Ask",
    needsUser: true,
    description: "Ask the user a short question when you cannot go on without their choice. A last resort: use it only when there is nothing sensible to guess and a wrong guess could not be put right afterwards; otherwise act on your best guess and say what you assumed. Ask about one thing, and offer 2–4 short options that each answer the whole question. Returns their answer.",
    parameters: Type.Object({
      question: Type.String({ description: "One short question about one thing, in the language the user wrote in" }),
      options: Type.Optional(Type.Array(Type.String(), { maxItems: 6, description: "Suggested answers" })),
    }) as unknown as Record<string, unknown>,
    describe: (params) => String(params.question ?? "").slice(0, 120),
    async execute(params, _signal, context) {
      if (!context) throw new Error("ask_user needs a run");
      const answer = await context.ask({ question: String(params.question ?? ""), options: Array.isArray(params.options) ? params.options.map(String) : [] });
      return `The user answered: ${answer}`;
    },
  };
}

/** A module's guidance as a run reads it now. */
export function moduleGuidance(world: World, modules: readonly ZirmaModule[]): string {
  return modules.map((module) => (typeof module.guidance === "function" ? module.guidance(world) : module.guidance)).filter(Boolean).join("\n\n");
}

/** What the modules say about one conversation (`ZirmaModule.talkGuidance`): the words of each that knows it. A module
 * that fails to say is left out, and why goes to the operator's log: the run goes on without its words. */
export function moduleTalkGuidance(world: World, modules: readonly ZirmaModule[], conversationId: string, log: (message: string) => void = operatorLog): string {
  return modules.map((module) => (module.talkGuidance ? orElse(`${module.id}: words for a conversation`, () => module.talkGuidance!(world, conversationId), null, log) : null))
    .filter(Boolean).join("\n\n");
}

/** Removes one of the user's areas, and moves what every module had in it to `moveTo` or to no area, at once. */
export function removeArea(world: World, modules: readonly ZirmaModule[], id: string, moveTo: string | null = null): Area {
  return world.tx(() => {
    const removed = deleteAreaRow(world, id, moveTo);
    for (const module of modules) module.areaRemoved?.(world, id, moveTo);
    return removed;
  });
}

/** A change a module's own task proposes for the user's yes, without the everyday assistant's `propose` tool (the
 * notes' tidying, docs/design/notes-suggestions.md S2). The steps are the module's own, pinned by its own tools. One
 * with the same `key` already waiting, said no to or carried out is not made again; `quiet` makes no notice, so it
 * waits only where the module shows it. */
export function proposeChange(world: World, input: { title: string; summary: string; steps: ProposalStep[]; subjects?: string[]; key: string; ttlMs?: number; quiet?: boolean }):
  { ok: true; id: string } | { ok: false; why: "open" | "declined" | "executed" } {
  const before = sameProposal(world, input.key);
  if (before) return { ok: false, why: before };
  const run = coreContext()?.run;
  const conversationId = run ? getRun(world, run.id).run.conversationId : null;
  const { quiet, ...rest } = input;
  return { ok: true, id: openProposal(world, { ...rest, conversationId, notice: !quiet }).id };
}

/** The everyday assistant's tools for questions, proposals, automations and opening views. */
export function assistantTools(world: World, modules: readonly ZirmaModule[]): RunTool[] {
  const tools = [askUserTool()];
  const proposable = modules.flatMap((module) => module.tools).filter((tool) => tool.pin && tool.level !== "read");
  if (proposable.length) {
    tools.push({
      name: "propose",
      label: "Propose",
      description: [
        "Prepare changes for the user to approve later, instead of making them now. Use it for what only happens on the user's yes",
        "(anything in their calendar or mail), for deleting, for anything you are unsure they want, or when they asked you to suggest rather than do.",
        "What you may simply do (adding or changing a todo) you do directly, not in a proposal, even when the same request also has something to propose.",
        "The user sees your title and summary on their Today page and in this conversation, with the exact steps, and can accept, decline or ask for a change;",
        "accepting runs exactly these steps, once. Do not also make these changes yourself. After proposing you can finish and say what you proposed.",
        "When the user corrects something you proposed earlier in this conversation (another time, another title), propose the corrected whole with replaces: true; the earlier proposal is withdrawn.",
        `Each call names one of these tools with its parameters, as \`calls\` describes them: ${proposable.map((tool) => tool.name).join(", ")}.`,
      ].join(" "),
      parameters: Type.Object({
        title: Type.String({ maxLength: 120, description: "The decision as a short question, in the language the user wrote in (e.g. 删掉 3 条逾期很久的待办？ / Delete 3 long-overdue todos?)" }),
        summary: Type.String({ maxLength: 1200, description: "What will change and why, briefly, in the language the user wrote in" }),
        replaces: Type.Optional(Type.Boolean({ description: "true when this corrects a proposal you made earlier in this conversation; the earlier one is withdrawn" })),
        // One shape per tool, with that tool's own parameters and what it does: a run is never offered some of them
        // directly (anything `external`), so this is the only place it learns how to call them.
        calls: Type.Array(Type.Union(proposable.map((tool) => Type.Object({
          tool: Type.Literal(tool.name),
          params: tool.parameters,
        }, { description: tool.description }))), { minItems: 1, maxItems: 20 }),
      }) as unknown as Record<string, unknown>,
      describe: (params) => String(params.title ?? "").slice(0, 120),
      execute(params) {
        const calls = Array.isArray(params.calls) ? params.calls as Array<{ tool?: unknown; params?: unknown }> : [];
        if (!calls.length) return "Give at least one call to propose.";
        const steps: ProposalStep[] = [];
        const subjects: string[] = [];
        for (const [index, call] of calls.entries()) {
          const tool = proposable.find((candidate) => candidate.name === call.tool);
          if (!tool) return `Call ${index + 1}: ${String(call.tool)} cannot be proposed. Use one of: ${proposable.map((candidate) => candidate.name).join(", ")}.`;
          let parsed: unknown;
          try { parsed = checked(tool.parameters, call.params ?? {}, `parameters for ${tool.name}`); } catch (error) { return `Call ${index + 1}: ${(error as Error).message}`; }
          let pinned: ReturnType<NonNullable<ModuleTool["pin"]>>;
          try { pinned = tool.pin!(world, parsed as never); } catch (error) { return `Call ${index + 1}: ${refusedWords(error)}`; }
          if ("error" in pinned) return `Call ${index + 1}: ${pinned.error}`;
          const op = modules.flatMap((module) => module.ops).find((candidate) => candidate.name === pinned.op);
          if (!op) return `Call ${index + 1}: no operation ${pinned.op}.`;
          try { checked(op.input, pinned.input, `input for ${op.name}`); } catch (error) { return `Call ${index + 1}: ${(error as Error).message}`; }
          // What the user reads: the module's own words for the pinned step, else the tool and what it names.
          let preview = pinned.preview ?? tool.label;
          if (!pinned.preview) try { preview = tool.describe ? `${tool.label}：${tool.describe(world, parsed as never)}` : tool.label; } catch { /* keep the label */ }
          steps.push({ op: pinned.op, input: pinned.input, preview, ...(pinned.detail ? { detail: pinned.detail } : {}) });
          subjects.push(...(pinned.subjects ?? []));
        }
        try { checkSelection(modules, steps); } catch (error) { return (error as Error).message; }
        const run = coreContext()?.run;
        const conversationId = run ? getRun(world, run.id).run.conversationId : null;
        const proposal = openProposal(world, { title: String(params.title ?? ""), summary: String(params.summary ?? ""), steps, subjects, conversationId, replaces: params.replaces === true });
        const replaced = proposal.replaced?.length ? ` It replaces ${proposal.replaced.length} earlier proposal${proposal.replaced.length > 1 ? "s" : ""}, now withdrawn.` : "";
        // What modules did about it at once (a proposed meeting on the todo list). One that fails leaves the proposal be.
        // Keep each old step's identity even when several proposals are replaced together.
        const earlier = (proposal.replaced ?? []).flatMap((id) => getProposal(world, id).steps.map((step, index) => ({ ...step, origin: { id, index } })));
        const done = modules.flatMap((module) => {
          try { return [module.proposed?.(world, { id: proposal.id, steps, replaced: earlier })].filter((line): line is string => !!line); } catch { return []; }
        });
        // The steps as the user reads them: what they add (an overlap with another event, say) is for the reply too.
        return `Proposed "${proposal.title}" (${steps.length} step${steps.length > 1 ? "s" : ""}). It waits on the user's Today page for their decision; nothing has changed yet.${replaced}\nSteps: ${steps.map((step) => step.preview).join(" | ")}${done.length ? `\n${done.join("\n")}` : ""}`;
      },
    });
  }
  // The user's automations, so "every Monday morning, go over my todos" can be said, not only clicked.
  const days = Type.Optional(Type.Array(Type.Integer({ minimum: 1, maximum: 7 }), { minItems: 1, maxItems: 7, description: "Weekdays, 1 Monday to 7 Sunday; every day if left out" }));
  const at = Type.String({ pattern: "^([01]\\d|2[0-3]):[0-5]\\d$", description: "Time of day, HH:MM, 24-hour, the user's local time" });
  const options = {
    layout: Type.Optional(Type.Union([Type.Literal("text"), Type.Literal("sections")], { description: "sections: its results are shown like the morning brief, a lead then one block per heading, rows linked to what they are about; for a digest or review. text otherwise" })),
    keep: Type.Optional(Type.Union([Type.Literal("all"), Type.Literal("latest")], { description: "latest: only its newest result stays on the Today page; for something that replaces itself, like a daily digest" })),
    notify: Type.Optional(Type.Union([Type.Literal("always"), Type.Literal("changes")], { description: "changes: tell the user only when a run changed or proposed something; for a watcher that is usually quiet" })),
    continueLast: Type.Optional(Type.Boolean({ description: "true: each run is given the last run's result, for one that compares with last time (\"what changed since yesterday\"). Off, each run starts fresh, knowing nothing of earlier ones" })),
  };
  const chosen = (params: Record<string, unknown>) => Object.fromEntries((["layout", "keep", "notify", "continueLast"] as const).filter((key) => params[key] !== undefined).map((key) => [key, params[key]]));
  const sayAutomation = (automation: AutomationView) => [
    `${automation.id}: ${automationName(automation, userLocale(world))}`,
    `${automation.schedule.days.length === 7 ? "every day" : `weekdays ${automation.schedule.days.join(",")}`} at ${automation.schedule.at}`,
    automation.enabled ? `on, next ${automation.nextAt}` : "off",
    `results ${automation.layout === "sections" ? "in sections" : "as text"}, ${automation.keep === "latest" ? "only the latest kept" : "all kept"}, ${automation.notify === "changes" ? "told only on changes" : "told every time"}, ${automation.continueLast ? "given the last result" : "starts fresh"}`,
    ...(automation.goal ? [`does: ${automation.goal}`] : []),
  ].join(" | ");
  const attempt = (action: () => string) => { try { return action(); } catch (error) { return `Not done: ${(error as Error).message}`; } };
  tools.push({
    name: "automation_list",
    label: "Automations",
    description: "List the user's automations (what you do on your own on a schedule, like the morning brief): id, name, when, on or off, what each does.",
    parameters: Type.Object({}) as unknown as Record<string, unknown>,
    execute: () => listAutomations(world).map(sayAutomation).join("\n") || "No automations.",
  }, {
    name: "automation_add",
    label: "New automation",
    needsUser: true,
    description: [
      "Make an automation: something you will do on your own, on a schedule, when the user asks for something recurring (\"every Monday morning, go over my todos\").",
      "Its runs are unattended: they read and make reversible changes, and propose anything else. It starts switched on.",
    ].join(" "),
    parameters: Type.Object({
      name: Type.String({ maxLength: 60, description: "A short name, in the user's language" }),
      goal: Type.String({ maxLength: 2000, description: "What to do each time, as the instruction you will be given then, in the user's language" }),
      at, days, ...options,
    }) as unknown as Record<string, unknown>,
    describe: (params) => String(params.name ?? "").slice(0, 60),
    execute: (params) => attempt(() => {
      const made = createAutomation(world, {
        name: String(params.name ?? ""), goal: String(params.goal ?? ""),
        schedule: { at: params.at, days: Array.isArray(params.days) ? params.days : [1, 2, 3, 4, 5, 6, 7] }, ...chosen(params),
      });
      return `Made the automation "${made.name}" (${made.id}). It is on; the user can change or switch it off on the Automations page.`;
    }),
  }, {
    name: "automation_update",
    label: "Change automation",
    needsUser: true,
    description: "Change one of the user's automations: rename it, reword what it does, move its time or days, or switch it on or off. Get its id from automation_list.",
    parameters: Type.Object({
      id: Type.String(),
      name: Type.Optional(Type.String({ maxLength: 60 })),
      goal: Type.Optional(Type.String({ maxLength: 2000 })),
      at: Type.Optional(at), days,
      enabled: Type.Optional(Type.Boolean()), ...options,
    }) as unknown as Record<string, unknown>,
    describe: (params) => String(params.id ?? ""),
    execute: (params) => attempt(() => {
      const current = listAutomations(world).find((automation) => automation.id === params.id);
      if (!current) return `No automation ${String(params.id)}. Use automation_list.`;
      const changed = updateAutomation(world, current.id, {
        ...(params.name !== undefined ? { name: params.name } : {}),
        ...(params.goal !== undefined ? { goal: params.goal } : {}),
        ...(params.at !== undefined || params.days !== undefined ? { schedule: { at: params.at ?? current.schedule.at, days: params.days ?? current.schedule.days } } : {}),
        ...(params.enabled !== undefined ? { enabled: params.enabled } : {}), ...chosen(params),
      });
      return `Changed: ${sayAutomation({ ...current, ...changed })}.`;
    }),
  });
  // The user's areas: the parts of life todos and topics belong to. Making one is easy to undo, so it needs no question;
  // renaming and removing are the user's, in Settings.
  tools.push({
    name: "area_list",
    label: "Areas",
    description: "List the user's areas (the parts of life their todos and link topics belong to): id and name, in their order.",
    parameters: Type.Object({}) as unknown as Record<string, unknown>,
    execute: () => listAreas(world).map((area) => `${area.id}: ${area.name}`).join("\n") || "The user has no areas.",
  }, {
    name: "area_add",
    label: "New area",
    needsUser: true,
    description: "Make a new area when the user asks for one (\"add an area for my kids\"). Not for sorting a single thing: use an area the user already has, or none.",
    parameters: Type.Object({
      name: Type.String({ minLength: 1, maxLength: 40, description: "Its name, in the user's language" }),
    }) as unknown as Record<string, unknown>,
    describe: (params) => String(params.name ?? "").slice(0, 40),
    execute: (params) => attempt(() => {
      const made = addArea(world, { name: params.name });
      return `Made the area "${made.name}" (${made.id}). The user can rename, recolour or remove it in Settings. Areas now: ${describeAreas(world)}.`;
    }),
  }, {
    name: "preference_add",
    label: "Remember",
    needsUser: true,
    description: [
      "Write down something lasting the user has said about how they like things: how to answer, what to call things, habits and rules",
      "(\"keep answers short\", \"my week starts on Monday\", \"no meetings before 10\"). Only what they said or plainly asked you to remember,",
      "in their words and language, one thing each; not a one-off request, not a guess about them, never a secret.",
      "The user sees every one in Settings and can change or remove it. Say in your reply that you noted it.",
    ].join(" "),
    parameters: Type.Object({
      text: Type.String({ minLength: 1, maxLength: MAX_PREFERENCE, description: "The preference, one sentence, in the user's language" }),
    }) as unknown as Record<string, unknown>,
    describe: (params) => String(params.text ?? "").slice(0, 80),
    execute: (params) => attempt(() => {
      const kept = addPreference(world, { text: params.text, by: ASSISTANT_ACTOR });
      return `Noted (${kept.id}): ${kept.text}. The user can change or remove it in Settings.`;
    }),
  }, {
    name: "preference_remove",
    label: "Forget",
    needsUser: true,
    description: "Remove a preference when the user says it no longer holds or asks you to forget it. Ids are in the list at the start of your instructions.",
    parameters: Type.Object({
      id: Type.String({ minLength: 1, maxLength: 64 }),
    }) as unknown as Record<string, unknown>,
    describe: (params) => listPreferences(world).find((preference) => preference.id === params.id)?.text.slice(0, 80) ?? "",
    execute: (params) => attempt(() => {
      const gone = removePreference(world, String(params.id), ASSISTANT_ACTOR);
      return `Removed: ${gone.text}.`;
    }),
  });
  const views = modules.flatMap((module) => (module.views ?? []).map((view) => ({ key: `${module.id}.${view.id}`, module: module.id, view: view.id, title: view.title })));
  if (views.length) {
    tools.push({
      name: "show_view",
      label: "Show",
      // A link under the reply, never a switch of the page the user is on (docs/design/engine-seam.md §3.1.2, last point).
      description: `Put a link to one of the user's pages under your reply, when the answer is easier to see there than to read. It does not switch the page they are on; they open it if they want. Views: ${views.map((view) => `${view.key} (${view.title})`).join(", ")}.`,
      parameters: Type.Object({
        view: Type.Union(views.map((view) => Type.Literal(view.key))),
      }) as unknown as Record<string, unknown>,
      describe: (params) => views.find((view) => view.key === params.view)?.title ?? "",
      execute(params, _signal, context) {
        const view = views.find((candidate) => candidate.key === params.view);
        if (!view) return `Unknown view. Use one of: ${views.map((candidate) => candidate.key).join(", ")}`;
        context?.note("view", { module: view.module, view: view.view });
        return `Put a link to ${view.title} under your reply.`;
      },
    });
  }
  return tools;
}

export function moduleMigrations(modules: readonly ZirmaModule[]): Migration[] {
  return modules.flatMap((module) => module.migrations);
}
