import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AreaError, AutomationError, ConversationError, DeviceError, FileError, NoticeStateError, PreferenceError, ProjectError, ProposalStateError, RunError,
  SettingsError,
} from "@zirma/core";
import { McpConnectorError, ModelSignInError, SkillError } from "@zirma/engine-pi";
import { OpInputError, ServiceError, UnknownOpError } from "@zirma/module-kit";
import { MailLabelError } from "@zirma/module-mail";
import { UploadError } from "../src/files.ts";
import { GoogleError } from "../src/google.ts";
import { TerminalError, VoiceError } from "../src/index.ts";
import { ProcessError } from "../src/processes.ts";
import { PushError } from "../src/push.ts";
import { PairingError, RemoteError } from "../src/remote.ts";
import { WorkspaceError } from "../src/workspace.ts";
import { Fault, HttpError, parseObject, statusOf } from "../src/wire.ts";

test("a refusal is said as a status by its name and code, whichever address it came from", () => {
  const said = (error: unknown) => { const { status, body } = statusOf(error); return [status, body.code]; };
  // About the request itself.
  assert.deepEqual(statusOf(new HttpError(403, "Only here", "local_only")), { status: 403, body: { error: "Only here", code: "local_only" } });
  assert.deepEqual(statusOf(new HttpError(415, "Send JSON")), { status: 415, body: { error: "Send JSON" } });
  // A worktree that holds more than its branch: how many files are not committed, and what Git ignores there, by name.
  assert.deepEqual(statusOf(new WorkspaceError("dirty", "x", 0, ["node_modules/", ".env"])), { status: 409, body: { error: "x", code: "git_dirty", count: 0, ignored: ["node_modules/", ".env"] } });
  // Core's: missing is 404, a wrong state 409, a wrong command 400.
  assert.deepEqual(said(new ConversationError("missing")), [404, "missing"]);
  assert.deepEqual(said(new ConversationError("invalid")), [400, "invalid"]);
  assert.deepEqual(said(new RunError("state", "It is not running")), [409, "state"]);
  assert.deepEqual(said(new ProjectError("untrusted")), [409, "untrusted"]);
  assert.deepEqual(said(new ProposalStateError("expired")), [409, "expired"]);
  assert.deepEqual(said(new ProposalStateError("missing")), [404, "missing"]);
  // Operations.
  assert.deepEqual(said(new UnknownOpError("todo.nope")), [404, undefined]);
  assert.deepEqual(said(new OpInputError("title is required")), [400, undefined]);
  assert.deepEqual(said(Object.assign(new Error("It changed"), { name: "CommandConflictError" })), [409, "conflict"]);
  // The home node's services and the engine's, each code spelled its own way.
  assert.deepEqual(said(new TerminalError("unavailable", "No shell")), [503, "terminal_unavailable"]);
  assert.deepEqual(said(new VoiceError("busy", "One at a time")), [429, "voice_busy"]);
  assert.deepEqual(said(new SkillError("not_found", "No such skill")), [404, "skill_not_found"]);
  assert.deepEqual(said(new SkillError("unreachable", "skills.sh is away")), [502, "skill_unreachable"]);
  assert.deepEqual(said(new ModelSignInError("unknown_provider", "No such provider")), [404, "unknown_provider"]);
  assert.deepEqual(said(new ModelSignInError("state", "Not waiting for that")), [409, "state"]);
  assert.deepEqual(said(new McpConnectorError("exists", "Already there")), [409, "exists"]);
  assert.deepEqual(said(new McpConnectorError("invalid", "A url or a command")), [400, "invalid"]);
});

test("every refusal the home node's parts throw is said as one, never as a fault", () => {
  // One of each class in the table, as its own code throws it: the table's keys are checked against the classes'
  // names by the typecheck, and here against what they really are when thrown.
  const thrown: Error[] = [
    new SettingsError("x"), new AutomationError("missing"), new AreaError("missing", "x"), new PreferenceError("missing", "x"),
    new DeviceError("missing", "x"), new ProjectError("missing"), new FileError("missing", "x"), new RunError("missing"),
    new NoticeStateError("missing"), new ConversationError("missing"), new UnknownOpError("x"), new OpInputError("x"),
    new PairingError("invalid", "x"), new RemoteError("x"), new PushError("x"), new UploadError("too_big", "x"),
    new WorkspaceError("not_git", "x"), new ProcessError("missing", "x"), new TerminalError("missing", "x"), new VoiceError("busy", "x"),
    new MailLabelError("missing", "x"), new ServiceError("reconnect", "x"), new GoogleError("busy", "x"), new SkillError("not_found", "x"),
    new ModelSignInError("missing", "x"), new McpConnectorError("missing", "x"),
  ];
  assert.equal(new Set(thrown.map((error) => error.name)).size, thrown.length, "one of each");
  for (const error of thrown) assert.notEqual(statusOf(error).status, 500, error.name);
});

test("what core says without a name is about what it was given; anything else is a fault, and says nothing", () => {
  assert.deepEqual(statusOf(new Error("A title is 1\u2013200 characters")), { status: 400, body: { error: "A title is 1\u2013200 characters" } });
  assert.deepEqual(statusOf(new TypeError("x is not a function")), { status: 500, body: { error: "Internal error" } });
  assert.deepEqual(statusOf(new Fault(new Error("credentials are busy"))), { status: 500, body: { error: "Internal error" } });
  assert.deepEqual(statusOf("boom"), { status: 500, body: { error: "Internal error" } });
});

test("a body is a JSON object or it is refused", () => {
  assert.deepEqual(parseObject(""), {});
  assert.deepEqual(parseObject('{"a":1}'), { a: 1 });
  for (const text of ["[1]", "null", '"x"', "{"]) assert.throws(() => parseObject(text), (error) => error instanceof HttpError && error.status === 400);
});
