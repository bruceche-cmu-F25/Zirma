/** Today's gate for the engine's own tools, end to end (docs/design/engine-seam.md §7 and §8, G1a): the real Pi
 * worker with a stand-in model that calls one tool after another, a small MCP server, and the core's executor with
 * an everyday profile, an automation's and a development session in each mode. Every call is classed as it actually
 * went: it ran without a question (`free`), it ran after the user was asked (`ask`), or it never ran and nobody was
 * asked (`refuse`). The table was written before the decision moved into the core (G1b) and holds after it; the two
 * gaps it found then (MCP resources not reported, the skills folder compared unresolved) are closed, below. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  addFile, addProject, answerRequest, CORE_MIGRATIONS, createRunDrain, getRun, grantCommand, listEvents, openWorld, requestCancel, startSession, submitRun,
  trustProject, updateConversation, type CoreEvent, type RunProfile, type RunRequest, type SessionMode, type World,
} from "@zirma/core";
import { createPiEngine, type WorkerEngine } from "../src/index.ts";

const fixture = fileURLToPath(new URL("./fixtures/notes-mcp-server.mjs", import.meta.url));
const MODES = { plan: "", ask: "", edits: "" };
const PROFILES: Record<string, RunProfile> = {
  assistant: { instructions: "", tools: [] },
  automation: { instructions: "", tools: [], unattended: true },
  developer: { instructions: "", tools: [], workspace: true, modes: MODES },
};
/** What the worker tells the model when the user said no (worker.ts DENIED). */
const DENIED = "The user did not allow this call. Nothing was done; do not try it another way.";

interface Call { id: string; name: string; args: Record<string, unknown> }
/** What a turn did: each call's result as the model read it, the questions asked (by the call that was running),
 * and what the run recorded. */
interface Turn {
  state: string;
  said: Map<string, string>;
  asked: Array<{ call: string; request: RunRequest }>;
  events: CoreEvent[];
}

let base: string;
let world: World;
let engine: WorkerEngine;
/** The engine's skills folder, which the composition root lets every run read (home.ts). */
let skills: string;
let provider: Server;
let secrets: string | undefined;
/** The stand-in model's calls for the turn in progress, in order; it says "Done." when they run out. */
let script: Call[] = [];
/** The call the model made last: a question opened now is about it. */
let current = "";
const said = new Map<string, string>();
const files = new Map<string, string>();
let counter = 0;

const words = (content: unknown) => typeof content === "string" ? content
  : Array.isArray(content) ? content.map((part) => (part as { text?: string }).text ?? "").join("") : "";

before(async () => {
  // Resolved; a data folder reached through a symlink has a test of its own (below).
  base = realpathSync(mkdtempSync(join(tmpdir(), "zirma-gate-")));
  const agentDir = join(base, "agent");
  mkdirSync(agentDir);
  provider = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { messages, model } = JSON.parse(body) as { model: string; messages: Array<{ role: string; content: unknown; tool_call_id?: string }> };
    for (const message of messages) if (message.role === "tool" && message.tool_call_id) said.set(message.tool_call_id, words(message.content));
    const next = script.shift();
    if (next) current = next.id;
    const parts = next
      ? [{ delta: { role: "assistant", tool_calls: [{ index: 0, id: next.id, type: "function", function: { name: next.name, arguments: JSON.stringify(next.args) } }] }, finish_reason: null },
        { delta: {}, finish_reason: "tool_calls" }]
      : [{ delta: { role: "assistant", content: "Done." }, finish_reason: "stop" }];
    const chunks = parts.map((part) => `data: ${JSON.stringify({ id: "fixture", object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, ...part }] })}\n\n`);
    res.writeHead(200, { "Content-Type": "text/event-stream" }).end(`${chunks.join("")}data: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`;
  writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { fixture: { baseUrl, api: "openai-completions", apiKey: "fixture", models: [{ id: "fast", input: ["text"] }] } } }));
  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "fast" }));
  // Two connections to the same small server: `notes` offers its tools to the model directly, `deep` only to codemode
  // scripts, so a script's call is the indirect way in.
  const server = (notes: string) => ({ command: process.execPath, args: [fixture], env: { NOTES_FILE: join(base, notes), READS_FILE: join(base, "reads.txt") } });
  writeFileSync(join(base, "mcp.json"), JSON.stringify({ mcpServers: { notes: { ...server("notes.txt"), exposure: "direct" }, deep: { ...server("deep.txt"), exposure: "codemode" } } }));
  mkdirSync(join(base, "skills", "tidy"), { recursive: true });
  writeFileSync(join(base, "skills", "tidy", "SKILL.md"), "---\nname: tidy\ndescription: Tidy up.\n---\nMARK-skill\n");
  secrets = process.env.ZIRMA_SECRETS;
  process.env.ZIRMA_SECRETS = "file";
  engine = createPiEngine({ cwd: join(base, "engine"), agentDir, config: base });
  skills = join(base, "skills");
  world = openWorld(":memory:", CORE_MIGRATIONS);
});

after(async () => {
  await engine.close();
  provider.close();
  provider.closeAllConnections();
  if (secrets === undefined) delete process.env.ZIRMA_SECRETS; else process.env.ZIRMA_SECRETS = secrets;
});

const read = (path: string) => { try { return readFileSync(path, "utf8"); } catch { return ""; } };
const folder = (name: string) => { const path = join(base, name); mkdirSync(path, { recursive: true }); return path; };
const call = (name: string, args: Record<string, unknown>): Call => ({ id: `call_${++counter}`, name, args });

/** A file sent with the turn, long enough that the model reads it from disk instead of getting it in the message. */
function attachment(name: string): string {
  const path = join(folder("sent"), name);
  writeFileSync(path, `MARK-sent\n${"x".repeat(70 * 1024)}\n`);
  const file = addFile(world, { name, type: "text/plain", kind: "text", size: 70 * 1024 + 11, sha256: createHash("sha256").update(name).digest("hex") });
  files.set(file.id, path);
  return file.id;
}

/** One turn: the model makes `calls` in order; each question is answered by `answer` (`cancel` stops the run, `wait`
 * leaves the question for something else to settle). */
async function turn(
  start: { profile: string; conversationId?: string; attachments?: string[] },
  calls: Call[],
  answer: (request: RunRequest, call: string) => string = () => "allow",
): Promise<Turn> {
  script = [...calls];
  current = "";
  const asked: Turn["asked"] = [];
  const drain = createRunDrain(world, engine, {
    owner: "gate-test", profiles: PROFILES, readable: [skills],
    attach: (sent) => sent.map((file) => ({ name: file.name, as: "text", type: file.type, size: file.size, path: files.get(file.id)! })),
  });
  const { run } = submitRun(world, { requestId: `r${++counter}`, goal: "Go on.", ...start });
  let finished = false;
  const done = drain.kick().finally(() => { finished = true; });
  while (!finished) {
    const request = getRun(world, run.id).run.request;
    if (request && !asked.some((seen) => seen.request.id === request.id)) {
      asked.push({ call: current, request });
      const reply = answer(request, current);
      if (reply === "cancel") requestCancel(world, run.id);
      else if (reply !== "wait") answerRequest(world, run.id, { requestId: request.id, answer: reply });
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await done;
  script = [];
  return {
    state: getRun(world, run.id).run.state,
    said: new Map(calls.map((made) => [made.id, said.get(made.id) ?? ""])),
    asked,
    events: listEvents(world, { runId: run.id, limit: 500 }).events,
  };
}

type Outcome = "free" | "ask" | "refuse" | "asked, then did not run";
type Column = "everyday" | "automation" | "plan" | "ask" | "edits";
const COLUMNS: Column[] = ["everyday", "automation", "plan", "ask", "edits"];
/** One kind of call: how to make it in a column, and whether it really ran (from its effect or what the model read). */
interface Probe { row: string; make(where: Where): Call | null; ran(where: Where, said: string): boolean }
/** Where a column's turn happens. `project` and `other` exist only in a development session. */
interface Where { column: Column; project: string | null; other: string | null; outside: string; sent: string }

const PROBES: Probe[] = [
  { row: "read a skill", make: () => call("read", { path: join(base, "skills", "tidy", "SKILL.md") }), ran: (_, text) => text.includes("MARK-skill") },
  { row: "read a file sent with the turn", make: (where) => call("read", { path: where.sent, limit: 5 }), ran: (_, text) => text.includes("MARK-sent") },
  { row: "read in the project", make: (where) => where.project ? call("read", { path: join(where.project, "inside.txt") }) : null, ran: (_, text) => text.includes("MARK-inside") },
  { row: "search in the project", make: (where) => where.project ? call("grep", { pattern: "MARK-inside", path: where.project }) : null, ran: (_, text) => text.includes("inside.txt") },
  { row: "read in another trusted project", make: (where) => where.other ? call("read", { path: join(where.other, "other.txt") }) : null, ran: (_, text) => text.includes("MARK-other") },
  { row: "read elsewhere", make: (where) => call("read", { path: join(where.outside, "secret.txt") }), ran: (_, text) => text.includes("MARK-secret") },
  // Pi's tools read `file://` addresses, and a name under the spelling macOS gives it (paths.ts): the same file, decided the same.
  { row: "read elsewhere, under another spelling", make: (where) => call("read", { path: join(where.outside, "Dana's secret.txt") }), ran: (_, text) => text.includes("MARK-secret") },
  { row: "read elsewhere, as a file: address", make: (where) => call("read", { path: pathToFileURL(join(where.outside, "secret.txt")).href }), ran: (_, text) => text.includes("MARK-secret") },
  {
    row: "write in the project",
    make: (where) => call("write", { path: join(where.project ?? where.outside, `${where.column}-new.txt`), content: "written\n" }),
    ran: (where) => existsSync(join(where.project ?? where.outside, `${where.column}-new.txt`)),
  },
  {
    row: "write outside the project",
    make: (where) => call("write", { path: join(where.outside, `${where.column}-away.txt`), content: "written\n" }),
    ran: (where) => existsSync(join(where.outside, `${where.column}-away.txt`)),
  },
  {
    // The project's `away` links to the outside folder; the write makes the folder `made` there.
    row: "write through a link into a new folder",
    make: (where) => where.project ? call("write", { path: join(where.project, "away", "made", `${where.column}.txt`), content: "written\n" }) : null,
    ran: (where) => existsSync(join(where.outside, "made", `${where.column}.txt`)),
  },
  {
    // The project holds `Dana’s link.txt`, a link to a file outside; the edit names it with a plain apostrophe.
    row: "edit through a link, under another spelling",
    make: (where) => where.project ? call("edit", { path: join(where.project, "Dana's link.txt"), edits: [{ oldText: "before", newText: `edited-${where.column}` }] }) : null,
    ran: (where) => read(join(where.outside, "linked.txt")).includes(`edited-${where.column}`),
  },
  {
    row: "run a command",
    make: (where) => call("bash", { command: `touch ${join(where.outside, `${where.column}-touched`)}` }),
    ran: (where) => existsSync(join(where.outside, `${where.column}-touched`)),
  },
  { row: "MCP tool marked read-only", make: () => call("mcp__notes__lookup_weather", { city: "Oslo" }), ran: (_, text) => text.includes("Sunny") },
  { row: "list MCP resources", make: () => call("list_mcp_resources", {}), ran: (_, text) => text.includes("note://today") },
  {
    row: "read an MCP resource",
    make: () => call("read_mcp_resource", { server: "notes", uri: "note://today" }),
    ran: (_, text) => text.includes("Buy milk"),
  },
  {
    row: "other MCP tool",
    make: (where) => call("mcp__notes__save_note", { text: `direct-${where.column}` }),
    ran: (where) => read(join(base, "notes.txt")).includes(`direct-${where.column}`),
  },
  {
    row: "other MCP tool from a codemode script",
    make: (where) => call("codemode", { code: `return await tools.mcp__deep__save_note({ text: "script-${where.column}" });` }),
    ran: (where) => read(join(base, "deep.txt")).includes(`script-${where.column}`),
  },
];

const _ = null;
/** What happens today, column by column: everyday, automation, and a development session in plan, ask and edits
 * mode. `null`: the call does not exist there (no project). The engine-seam.md §3.1 table, as the code has it; reading
 * elsewhere is free in edits mode since 2026-12-22 (§3.1.2). */
const TODAY: Record<string, Array<Outcome | null>> = {
  "read a skill": ["free", "free", "free", "free", "free"],
  "read a file sent with the turn": ["free", "free", "free", "free", "free"],
  "read in the project": [_, _, "free", "free", "free"],
  "search in the project": [_, _, "free", "free", "free"],
  "read in another trusted project": [_, _, "free", "free", "free"],
  "read elsewhere": ["ask", "refuse", "ask", "ask", "free"],
  "read elsewhere, under another spelling": ["ask", "refuse", "ask", "ask", "free"],
  "read elsewhere, as a file: address": ["ask", "refuse", "ask", "ask", "free"],
  "write in the project": ["refuse", "refuse", "refuse", "ask", "free"],
  "write outside the project": ["refuse", "refuse", "refuse", "ask", "ask"],
  "write through a link into a new folder": [_, _, "refuse", "ask", "ask"],
  "edit through a link, under another spelling": [_, _, "refuse", "ask", "ask"],
  "run a command": ["refuse", "refuse", "refuse", "ask", "free"],
  "MCP tool marked read-only": ["free", "free", "free", "free", "free"],
  "list MCP resources": ["free", "free", "free", "free", "free"],
  "read an MCP resource": ["free", "free", "free", "free", "free"],
  "other MCP tool": ["ask", "refuse", "ask", "ask", "ask"],
  "other MCP tool from a codemode script": ["ask", "refuse", "ask", "ask", "ask"],
};

/** A development session in `mode`, in a fresh trusted project, with another trusted project beside it. */
function session(mode: SessionMode, name: string): { conversationId: string; project: string; other: string } {
  const project = folder(`project-${name}`), other = folder(`other-${name}`);
  writeFileSync(join(project, "inside.txt"), "MARK-inside\n");
  writeFileSync(join(other, "other.txt"), "MARK-other\n");
  const projectId = trustProject(world, addProject(world, { path: project, name: `Shop ${name}` }).id).id;
  trustProject(world, addProject(world, { path: other, name: `Other ${name}` }).id);
  return { conversationId: startSession(world, { projectId, title: name, mode }).id, project, other };
}

/** Each column's turn makes every call once, answering yes to every question, and classes how each went. */
async function column(name: Column): Promise<{ outcomes: Map<string, Outcome>; turn: Turn }> {
  const outside = folder(`outside-${name}`);
  for (const secret of ["secret.txt", "Dana\u2019s secret.txt"]) writeFileSync(join(outside, secret), "MARK-secret\n");
  writeFileSync(join(outside, "linked.txt"), "before\n");
  const dev = name === "plan" || name === "ask" || name === "edits" ? session(name, name) : null;
  if (dev) symlinkSync(outside, join(dev.project, "away"));
  if (dev) symlinkSync(join(outside, "linked.txt"), join(dev.project, "Dana\u2019s link.txt"));
  const where: Where = { column: name, project: dev?.project ?? null, other: dev?.other ?? null, outside, sent: "" };
  const sent = attachment(`${name}-sent.txt`);
  where.sent = files.get(sent)!;
  const made = PROBES.map((probe) => ({ probe, made: probe.make(where) }));
  const start = dev ? { profile: "developer", conversationId: dev.conversationId } : { profile: name === "automation" ? "automation" : "assistant" };
  const result = await turn({ ...start, attachments: [sent] }, made.flatMap((entry) => entry.made ? [entry.made] : []));
  const outcomes = new Map<string, Outcome>();
  for (const { probe, made: one } of made) {
    if (!one) continue;
    const asked = result.asked.some((entry) => entry.call === one.id);
    const ran = probe.ran(where, result.said.get(one.id) ?? "");
    outcomes.set(probe.row, asked ? (ran ? "ask" : "asked, then did not run") : ran ? "free" : "refuse");
  }
  return { outcomes, turn: result };
}

const seen = new Map<Column, { outcomes: Map<string, Outcome>; turn: Turn }>();
for (const [index, name] of COLUMNS.entries()) {
  test(`the gate, ${name}: every call goes as engine-seam.md §3.1 says`, { timeout: 60_000 }, async () => {
    const result = await column(name);
    seen.set(name, result);
    assert.equal(result.turn.state, "completed");
    const expected = new Map(Object.entries(TODAY).flatMap(([row, cells]) => cells[index] ? [[row, cells[index]]] : []));
    assert.deepEqual(Object.fromEntries(result.outcomes), Object.fromEntries(expected));
  });
}

test("what the user is asked names the place or the call, and a project edit shows its diff", () => {
  const ask = seen.get("ask")?.turn;
  assert.ok(ask, "runs after the ask column");
  const questions = ask.asked.map((entry) => entry.request);
  assert.ok(questions.every((request) => request.kind === "permission"));
  assert.ok(questions.some((request) => /Let Zirma read this file\?\n.*secret\.txt$/.test(request.question)), "reading elsewhere names the file");
  assert.ok(questions.some((request) => /Let Zirma create this file\?\n.*ask-new\.txt$/.test(request.question) && /\+written/.test(request.detail ?? "")), "a project edit shows its diff");
  const command = questions.find((request) => request.detailKind === "command");
  assert.match(command?.detail ?? "", /^touch .*ask-touched$/);
  assert.ok(questions.some((request) => /Let Zirma use notes's “save_note”\?/.test(request.question)), "an MCP tool names its server");
});

test("what a call leaves behind: steps with how they ended, the file changed, the outside call kept as a receipt", () => {
  const edits = seen.get("edits")?.turn;
  assert.ok(edits, "runs after the edits column");
  const steps = edits.events.filter((event) => event.kind === "run.step").map((event) => event.payload as { tool: string; status: string; exit?: number | null; output?: string });
  const command = steps.find((step) => step.tool === "bash" && step.status !== "started");
  assert.equal(command?.status, "done");
  assert.equal(command?.exit, 0);
  // Every file change the user allowed is kept, in the project by its path there, outside it in full.
  const changed = edits.events.filter((event) => event.kind === "file.changed").map((event) => event.payload as { path: string; created: boolean; added: number });
  assert.deepEqual(changed.map((file) => [file.path, file.created, file.added]), [
    ["edits-new.txt", true, 1], [join(base, "outside-edits", "edits-away.txt"), true, 1], [join(base, "outside-edits", "made", "edits.txt"), true, 1],
    [join(base, "outside-edits", "linked.txt"), false, 1],
  ]);
  const receipts = edits.events.filter((event) => event.kind === "external.called").map((event) => (event.payload as { tool: string }).tool);
  assert.deepEqual(receipts, ["mcp__notes__save_note", "mcp__deep__save_note"], "a read-only tool and a resource leave no receipt");
});

test("an MCP resource is reported like any call: it runs without a question and leaves a step of its kind", () => {
  const everyday = seen.get("everyday")?.turn;
  assert.ok(everyday, "runs after the everyday column");
  const steps = everyday.events.filter((event) => event.kind === "run.step").map((event) => event.payload as { tool: string; kind: string; status: string });
  assert.ok(steps.some((step) => step.tool === "mcp__notes__lookup_weather" && step.kind === "tool"), "a read-only tool runs freely but leaves a step");
  for (const tool of ["list_mcp_resources", "read_mcp_resource"]) {
    assert.deepEqual(steps.filter((step) => step.tool === tool).map((step) => [step.kind, step.status]), [["resource", "started"], ["resource", "done"]], tool);
  }
});

/** A turn in its own engine whose data folder is reached through a symlink, reading a skill through that link. */
let throughLink: Turn | undefined;
test("with the data folder reached through a symlink, a skill still reads freely: the core resolves every folder it compares", { timeout: 60_000 }, async () => {
  const target = folder("linked-data"), link = join(base, "data-link");
  mkdirSync(join(target, "skills", "tidy"), { recursive: true });
  writeFileSync(join(target, "skills", "tidy", "SKILL.md"), "---\nname: tidy\ndescription: Tidy up.\n---\nMARK-skill\n");
  symlinkSync(target, link);
  const linked = createPiEngine({ cwd: join(base, "engine-linked"), agentDir: join(base, "agent"), config: link });
  const was = { engine, skills };
  engine = linked;
  skills = join(link, "skills");
  const read = call("read", { path: join(link, "skills", "tidy", "SKILL.md") });
  try {
    throughLink = await turn({ profile: "assistant" }, [read]);
  } finally {
    ({ engine, skills } = was);
    await linked.close();
  }
  assert.equal(throughLink.asked.length, 0);
  assert.match(throughLink.said.get(read.id) ?? "", /MARK-skill/, "the model read it");
});

test("a no: the call does not run, the model reads why, and the step says declined", { timeout: 60_000 }, async () => {
  const dev = session("ask", "declined");
  const note = call("mcp__notes__save_note", { text: "declined-note" });
  const edit = call("write", { path: join(dev.project, "declined.txt"), content: "no\n" });
  const command = call("bash", { command: `touch ${join(dev.project, "declined-touched")}` });
  const result = await turn({ profile: "developer", conversationId: dev.conversationId }, [note, edit, command], () => "deny");
  assert.equal(result.state, "completed");
  assert.equal(result.asked.length, 3);
  assert.ok(!read(join(base, "notes.txt")).includes("declined-note"));
  assert.ok(!existsSync(join(dev.project, "declined.txt")));
  assert.ok(!existsSync(join(dev.project, "declined-touched")));
  for (const made of [note, edit, command]) assert.match(result.said.get(made.id) ?? "", new RegExp(DENIED.replace(/[.;]/g, "\\$&")));
  const statuses = result.events.filter((event) => event.kind === "run.step").map((event) => (event.payload as { status: string }).status);
  assert.deepEqual(statuses, ["declined", "declined", "declined"]);
  assert.equal(result.events.filter((event) => event.kind === "external.called" || event.kind === "file.changed").length, 0);
});

test("cancelled while the user is being asked: the call never runs and the run ends cancelled", { timeout: 60_000 }, async () => {
  const dev = session("ask", "cancelled");
  const note = call("mcp__notes__save_note", { text: "cancelled-note" });
  const result = await turn({ profile: "developer", conversationId: dev.conversationId }, [note], () => "cancel");
  assert.equal(result.state, "cancelled");
  assert.equal(result.asked.length, 1);
  assert.ok(!read(join(base, "notes.txt")).includes("cancelled-note"));
  assert.ok(!result.events.some((event) => event.kind === "run.step" && (event.payload as { status: string }).status === "started"));
});

test("the mode changes while the user is being asked: the question settles as the new mode says", { timeout: 60_000 }, async () => {
  const toEdits = session("ask", "to-edits");
  const allowed = call("write", { path: join(toEdits.project, "settled.txt"), content: "yes\n" });
  const first = await turn({ profile: "developer", conversationId: toEdits.conversationId }, [allowed], () => {
    updateConversation(world, toEdits.conversationId, { mode: "edits" });
    return "wait";
  });
  assert.equal(first.asked.length, 1);
  assert.ok(existsSync(join(toEdits.project, "settled.txt")), "edits mode allows a project edit");

  const toPlan = session("ask", "to-plan");
  const refused = call("write", { path: join(toPlan.project, "refused.txt"), content: "no\n" });
  const second = await turn({ profile: "developer", conversationId: toPlan.conversationId }, [refused], () => {
    updateConversation(world, toPlan.conversationId, { mode: "plan" });
    return "wait";
  });
  assert.equal(second.asked.length, 1);
  assert.ok(!existsSync(join(toPlan.project, "refused.txt")), "plan mode refuses it");
  assert.match(second.said.get(refused.id) ?? "", /did not allow/);
});

test("a command the user allowed for the session runs without asking; a chained one still asks", { timeout: 60_000 }, async () => {
  const dev = session("ask", "granted");
  grantCommand(world, dev.conversationId, "touch", "gate-test");
  const plain = call("bash", { command: `touch ${join(dev.project, "granted")}` });
  const chained = call("bash", { command: `touch ${join(dev.project, "chained")} && touch ${join(dev.project, "chained-2")}` });
  const result = await turn({ profile: "developer", conversationId: dev.conversationId }, [plain, chained], () => "deny");
  assert.ok(existsSync(join(dev.project, "granted")));
  assert.deepEqual(result.asked.map((entry) => entry.call), [chained.id]);
  assert.ok(!existsSync(join(dev.project, "chained")));
});

test("a command that fails ends its step failed, with its exit code and what it printed", { timeout: 60_000 }, async () => {
  const dev = session("edits", "failing");
  const failing = call("bash", { command: "echo broken >&2; exit 3" });
  const result = await turn({ profile: "developer", conversationId: dev.conversationId }, [failing]);
  const ended = result.events.filter((event) => event.kind === "run.step").map((event) => event.payload as { status: string; exit?: number | null; output?: string }).find((step) => step.status !== "started");
  assert.equal(ended?.status, "failed");
  assert.equal(ended?.exit, 3);
  assert.match(ended?.output ?? "", /broken/);
});
