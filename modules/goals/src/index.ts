/** The goals module (docs/design/goals.md): a long-term goal the user defines, in one place. G1: a goal is a folder
 * in the notes with three pages (the goal, its big picture, its route); the pages are read by their headings, and
 * written by hand in the notes' own editor. A goal's work is things the user already has (todos, automations) put
 * on it by their refs, and read back by whose hands each is in (hands.ts, docs/design/one-place.md §2). The folder's
 * cover is its workbench (docs/design/workbench.md §4; W1): one more page of the notes, 工作台, whose `zirma` blocks
 * the notes' editor draws as components. One thing here asks a model: the short note kept in each goal's folder,
 * written again after the goal has been left alone (tidy.ts, docs/design/one-place.md §4.1).
 *
 * The module holds no goal of its own: every goal, its words, its deadline and its steps are the user's. */
import { defineModule, defineOp, defineQuery, defineTool, PartError, Type, userLocale, type World, type ZirmaModule } from "@zirma/module-kit";
import type { Library } from "@zirma/module-notes";
import { createGoal, ensurePage, goalDetail, GoalError, indexGoals, LibraryError, listGoals, MIGRATIONS, removeGoal, restoreGoal, setStep, updateGoal, type Lang } from "./domain.ts";
import { attachPart, detachPart, findGoal, formatHands, handsOf, type GoalTodos } from "./hands.ts";
import { askTidy, tidyDue, tidyInstructions, tidyTools, type TidyDeps } from "./tidy.ts";
import type { GoalsSnapshot } from "./types.ts";

export * from "./types.ts";
export * from "./format.ts";
export { createGoal, goalDetail, indexGoals, listGoals, nameFrom, removeGoal, restoreGoal, setStep, starterBench, updateGoal, GoalError } from "./domain.ts";
export { attachPart, detachPart, findGoal, handsOf, type GoalTodos, type TodoLike } from "./hands.ts";
export { askTidy, composeNote, noteProblems, pickNext, tidyBooks, tidyDue, tidyInstructions, TIDY_QUIET_MS, TIDIES_A_DAY, type NoteInput, type TidyBooks, type TidyDeps } from "./tidy.ts";

export interface GoalsOptions {
  /** The notes, where the goals' folders are: the library as it is now. */
  notes: { library(world: World): { library: Library; id: string } };
  /** A goal's folder was renamed: the home node lets what points at its pages follow. */
  onMoved?(world: World, from: string, to: string): void;
  /** The todo list as it stands, finished todos included, to say whose hands a goal's work is in (hands.ts).
   * Without it a goal has no todos on it. */
  todos?: GoalTodos;
  /** How long a goal is left alone after something was recorded about it before its desk is tidied (tidy.ts);
   * five minutes unless said. */
  tidyQuietMs?: number;
}

const GoalId = Type.String({ minLength: 1, maxLength: 64 });

/** What a device learns when a rule refuses something. */
function refused(error: unknown): { error: string; code: string } {
  if (error instanceof GoalError || error instanceof LibraryError) return { error: error.message, code: error.code };
  if (error instanceof PartError) return { error: error.message, code: "bad_input" };
  throw error;
}
/** The same, as a tool answers a model. */
const said = (action: () => string): string => {
  try { return action(); } catch (error) { return refused(error).error; }
};
const PartRef = Type.String({ minLength: 3, maxLength: 200, pattern: "^(todo|automation):.+$" });

export function createGoalsModule(options: GoalsOptions): ZirmaModule {
  const lang = (world: World): Lang => userLocale(world);
  const notes = (world: World) => options.notes.library(world);
  const snapshot = (world: World): GoalsSnapshot => ({ goals: listGoals(world) });
  const tidy = (world: World): TidyDeps => ({ library: notes(world).library, todos: options.todos, lang: lang(world), quietMs: options.tidyQuietMs });

  return defineModule({
    id: "goal",
    title: "Goals",
    migrations: MIGRATIONS,
    views: [{ id: "home", title: "Goals" }],
    ops: [
      defineOp({
        name: "goal.create",
        input: Type.Object({ sentence: Type.String({ minLength: 1, maxLength: 500 }), name: Type.Optional(Type.String({ maxLength: 120 })) }),
        run: (world, input) => {
          try { return createGoal(world, notes(world).library, lang(world), input); } catch (error) { return refused(error); }
        },
      }),
      defineOp({
        name: "goal.update",
        input: Type.Object({
          id: GoalId,
          name: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
          sentence: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
          why: Type.Optional(Type.String({ maxLength: 4000 })),
          deadline: Type.Optional(Type.Union([Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }), Type.Null()])),
          pace: Type.Optional(Type.Union([Type.Integer({ minimum: 1, maximum: 7 }), Type.Null()])),
        }),
        run: (world, input) => {
          const { library, id } = notes(world);
          const { id: goal, ...patch } = input;
          try { return updateGoal(world, library, id, lang(world), goal, patch, (from, to) => options.onMoved?.(world, from, to)); } catch (error) { return refused(error); }
        },
      }),
      defineOp({
        // "This step is done", or not after all: the user's word.
        name: "goal.step",
        input: Type.Object({ id: GoalId, step: Type.String({ minLength: 1, maxLength: 64 }), done: Type.Boolean() }),
        run: (world, input) => {
          const { library, id } = notes(world);
          try { return setStep(world, library, id, input.id, input.step, input.done); } catch (error) { return refused(error); }
        },
      }),
      defineOp({
        // The page to write the big picture or the route in, or the folder's cover (its workbench), made if the
        // goal's folder does not have it.
        name: "goal.page",
        input: Type.Object({ id: GoalId, which: Type.Union([Type.Literal("picture"), Type.Literal("route"), Type.Literal("bench")]) }),
        run: (world, input) => {
          try { return ensurePage(world, notes(world).library, lang(world), input.id, input.which); } catch (error) { return refused(error); }
        },
      }),
      defineOp({
        // The goal's folder goes to the notes' trash; `goal.restore` with the entry it answers puts it back.
        name: "goal.remove",
        input: Type.Object({ id: GoalId }),
        run: (world, input) => {
          try { return removeGoal(world, notes(world).library, input.id); } catch (error) { return refused(error); }
        },
      }),
      defineOp({
        name: "goal.restore",
        input: Type.Object({ entry: Type.String({ minLength: 1, maxLength: 64 }) }),
        run: (world, input) => {
          try { return restoreGoal(world, notes(world).library, input.entry); } catch (error) { return refused(error); }
        },
      }),
      defineOp({
        // One of the user's things (a todo, an automation) is for this goal. A thing is on one goal at a time.
        name: "goal.attach",
        input: Type.Object({ id: GoalId, part: PartRef }),
        run: (world, input) => {
          try { return attachPart(world, options.todos, input.id, input.part); } catch (error) { return refused(error); }
        },
      }),
      defineOp({
        // "Tidy this goal's desk now": the note is written again within the minute (tidy.ts).
        name: "goal.tidy",
        input: Type.Object({ id: GoalId }),
        run: (world, input) => {
          try { return askTidy(world, input.id); } catch (error) { return refused(error); }
        },
      }),
      defineOp({
        name: "goal.detach",
        input: Type.Object({ part: PartRef }),
        run: (world, input) => {
          try { return { part: input.part, was: detachPart(world, input.part) }; } catch (error) { return refused(error); }
        },
      }),
    ],
    queries: [
      defineQuery({
        name: "goal.detail",
        input: Type.Object({ id: GoalId }),
        run: (world, input) => {
          try { return goalDetail(world, notes(world).library, input.id); } catch (error) { return refused(error); }
        },
      }),
      defineQuery({
        // A goal's work by whose hands it is in now: the user's, someone else's, Zirma's.
        name: "goal.hands",
        input: Type.Object({ id: GoalId }),
        run: (world, input) => {
          try { return handsOf(world, options.todos, input.id); } catch (error) { return refused(error); }
        },
      }),
    ],
    guidance: [
      "Goals are the user's long-term things (learning something, finding a job). Each has its own todos and automations: the pieces of its work.",
      "When the user says a todo or an automation is for one of their goals, make it as usual, then put it on the goal with goal_attach, so it is found under that goal.",
      "goal_hands says whose hands a goal's work is in now: the user's, someone they wait on, or yours (automations).",
      "Each goal's folder has a short note you keep (近况 / Now): where they left off, what happened since, what is next. It is written again by itself after the goal has been left alone for a few minutes; goal_tidy asks for it now, when the user wants it brought up to date.",
    ].join(" "),
    tools: [
      defineTool({
        name: "goal_list", label: "List goals", level: "read",
        description: "List the user's goals with their ids, which the other goal tools accept, and each goal in the user's own sentence.",
        parameters: Type.Object({}),
        execute: (world) => listGoals(world).map((goal) => `${goal.id}  ${goal.name}: ${goal.sentence}${goal.deadline ? ` (by ${goal.deadline})` : ""}`).join("\n") || "No goals.",
      }),
      defineTool({
        name: "goal_hands", label: "Read a goal's work", level: "read",
        description: "Say whose hands a goal's work is in now: the user's open todos on it, the ones waiting on someone else and for how long, and the automations you run for it.",
        parameters: Type.Object({ goal: Type.String({ description: "The goal's id, or a distinctive part of its name" }) }),
        describe: (world, params) => said(() => findGoal(world, params.goal).name),
        execute: (world, params) => said(() => formatHands(findGoal(world, params.goal), handsOf(world, options.todos, params.goal))),
      }),
      defineTool({
        name: "goal_attach", label: "Put on a goal", level: "local",
        description: "Put one of the user's todos or automations on a goal, when they say it is for that goal. It is on one goal at a time: putting it on another moves it.",
        parameters: Type.Object({
          goal: Type.String({ description: "The goal's id, or a distinctive part of its name" }),
          part: Type.String({ description: "The thing, as `todo:<id>` or `automation:<id>`" }),
        }),
        describe: (world, params) => said(() => findGoal(world, params.goal).name),
        execute: (world, params) => said(() => {
          const put = attachPart(world, options.todos, params.goal, params.part);
          return `Put ${put.part} on ${findGoal(world, put.goal).name}.`;
        }),
      }),
      defineTool({
        name: "goal_tidy", label: "Tidy a goal's desk", level: "local",
        description: "Have the goal's note (where the user left off, what happened since, what is next) written again now. It is done in the background within a minute; do not write the note yourself.",
        parameters: Type.Object({ goal: Type.String({ description: "The goal's id, or a distinctive part of its name" }) }),
        describe: (world, params) => said(() => findGoal(world, params.goal).name),
        execute: (world, params) => said(() => { const asked = askTidy(world, params.goal); return `Asked: the note of ${findGoal(world, asked.goal).name} is being written again.`; }),
      }),
      defineTool({
        name: "goal_detach", label: "Take off a goal", level: "local",
        description: "Take a todo or an automation off the goal it is on, when the user says it is not for that goal after all. The thing itself stays.",
        parameters: Type.Object({ part: Type.String({ description: "The thing, as `todo:<id>` or `automation:<id>`" }) }),
        execute: (world, params) => said(() => (detachPart(world, params.part) ? `Took ${params.part} off its goal.` : `${params.part} is on no goal.`)),
      }),
    ],
    jobs: {
      // Keeping each goal's desk ready (docs/design/one-place.md §4.1): the home node asks `due` every half minute.
      tidy: {
        instructions: (world) => tidyInstructions(lang(world)),
        tools: tidyTools(tidy),
        due: (world, clock) => tidyDue(world, clock, tidy(world)),
      },
    },
    snapshot,
    // A goal's pages are notes.
    snapshotAfter: ["note."],
    sync: {
      // The folders are read again a moment after a page of the notes is saved, made, renamed or deleted here, or
      // read in after another app changed it (a goal's pages are pages of the notes); and now and then besides.
      everyMs: 5 * 60_000,
      onEvents: ["note.saved", "note.edited", "note.indexed", "note.created", "note.renamed", "note.deleted", "note.undone", "note.redone"],
      run: async (world) => { indexGoals(world, notes(world).library); },
    },
  });
}
