import assert from "node:assert/strict";
import { test } from "node:test";
import {
  acceptProposal, CORE_MIGRATIONS, declineProposal, expireProposals, getProposal, listEvents, listNotices, listOpenProposals, openProposal, openWorld,
  ProposalStateError, PROPOSAL_TTL_MS, recordDomainEvent, refusedSteps, runCommand, supersedeProposal, withCoreContext, withdrawProposals, type ProposalStep, type World,
  claimNextRun, createAutomation, finishRun, markRevising, reportPresence, runAutomationNow, submitRun, type AwayDigest,
  getSettings, SettingsError, updateSettings, userLocale,
} from "../src/index.ts";

const TOY = { id: "toy:1", sql: "CREATE TABLE toys (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL) STRICT;" };
const world = (): World => openWorld(":memory:", [...CORE_MIGRATIONS, TOY]);

function addToy(w: World, name: string): void {
  w.tx((db) => {
    db.prepare("INSERT INTO toys (id, name) VALUES (?, ?)").run(name, name);
    recordDomainEvent(w, { kind: "toy.added", subject: `toy:${name}`, payload: { name } });
  });
}
/** A stand-in for module-kit's applyStep: the step names a toy to remove. */
const removeToy = (w: World) => (step: ProposalStep) => w.tx((db) => {
  const name = (step.input as { name: string }).name;
  if (!db.prepare("DELETE FROM toys WHERE id = ?").run(name).changes) throw new Error(`no toy ${name}`);
  recordDomainEvent(w, { kind: "toy.removed", subject: `toy:${name}`, payload: { name } });
});
const toys = (w: World) => w.db.prepare("SELECT id FROM toys ORDER BY id").all().map((row) => row.id);
const propose = (w: World, names: string[]) => withCoreContext({ actor: "alfred" }, () => openProposal(w, {
  title: `Remove ${names.join(", ")}?`, summary: "Nobody plays with them.",
  steps: names.map((name) => ({ op: "toy.remove", input: { name }, preview: `Remove ${name}` })), subjects: names.map((name) => `toy:${name}`),
}));

test("a yes may leave steps out: they are kept, marked, never run, and read back as refused", () => {
  const w = world();
  addToy(w, "ball"); addToy(w, "kite"); addToy(w, "yoyo");
  const keyed = (names: string[], key: string) => withCoreContext({ actor: "alfred" }, () => openProposal(w, {
    title: "Remove?", summary: "", key, steps: names.map((name) => ({ op: "toy.remove", input: { name }, preview: `Remove ${name}` })),
  }));
  const some = keyed(["ball", "kite", "yoyo"], "toys:shelf:1");
  // Leaving all of them out is a no, said with decline; an index that is not a step is refused; neither runs anything.
  assert.throws(() => acceptProposal(w, some.id, removeToy(w), { drop: [0, 1, 2] }), /decline/);
  assert.throws(() => acceptProposal(w, some.id, removeToy(w), { drop: [3] }), /No such step/);
  // A run never decides which steps run.
  assert.throws(() => withCoreContext({ actor: "alfred", run: { id: "r1", conversationId: "c1" } } as never, () => acceptProposal(w, some.id, removeToy(w), { drop: [1] })), /Only the user/);
  assert.equal(getProposal(w, some.id).state, "open");

  const done = acceptProposal(w, some.id, removeToy(w), { drop: [1] });
  assert.equal(done.state, "executed");
  assert.deepEqual(toys(w), ["kite"], "only the ticked steps ran");
  assert.deepEqual(done.steps.map((step) => !!step.dropped), [false, true, false]);
  assert.equal(done.outcome?.receipts?.length, 2);
  const decided = listEvents(w).events.find((event) => event.kind === "proposal.decided");
  assert.deepEqual(decided?.payload.dropped, [1]);

  // A no to a whole one refuses every step; one that expired or was taken back refused nothing.
  const declined = keyed(["kite"], "toys:shelf:2");
  declineProposal(w, declined.id);
  keyed(["kite"], "toys:shelf:3");
  withdrawProposals(w, "toys:shelf:3", ["toy.remove"]);
  keyed(["kite"], "toys:other:1");
  declineProposal(w, listOpenProposals(w)[0].id);
  assert.deepEqual(refusedSteps(w, "toys:shelf:").map((step) => step.preview), ["Remove kite", "Remove kite"]);
  assert.deepEqual(refusedSteps(w, "toys:shelf:1").map((step) => step.preview), ["Remove kite"]);
  assert.deepEqual(refusedSteps(w, "toys_shelf"), [], "the prefix is taken as it is written");
});

test("accepting runs exactly the previewed steps, once, and records what they wrote", () => {
  const w = world();
  addToy(w, "ball"); addToy(w, "kite"); addToy(w, "yoyo");
  const proposal = propose(w, ["ball", "kite"]);
  assert.equal(listOpenProposals(w).length, 1);
  assert.deepEqual(listNotices(w).map((notice) => notice.kind), ["proposal"]);

  const accept = () => withCoreContext({ actor: "user" }, () =>
    runCommand(w, { requestId: "d1", command: "proposal.accept", input: { id: proposal.id } }, () => acceptProposal(w, proposal.id, removeToy(w))));
  const first = accept();
  assert.equal(first.result.state, "executed");
  assert.equal(first.result.outcome?.receipts?.length, 2);
  assert.equal(first.result.outcome?.deliveryQueued, false, "both changes have already been applied locally");
  assert.deepEqual(toys(w), ["yoyo"]);
  // The same click again replays; nothing runs twice.
  assert.equal(accept().replayed, true);
  assert.deepEqual(toys(w), ["yoyo"]);
  assert.throws(() => acceptProposal(w, proposal.id, removeToy(w)), ProposalStateError);

  const kinds = listEvents(w).events.map((event) => `${event.kind}:${event.actor}`);
  assert.deepEqual(kinds.slice(-4), ["proposal.decided:user", "toy.removed:user", "toy.removed:user", "proposal.executed:user"]);
  assert.equal(listOpenProposals(w).length, 0);
  assert.equal(listNotices(w).length, 0, "its notice is closed once decided");
});

test("a proposal whose records changed since goes stale and runs nothing", () => {
  const w = world();
  addToy(w, "ball");
  const proposal = propose(w, ["ball"]);
  w.tx(() => recordDomainEvent(w, { kind: "toy.renamed", subject: "toy:ball", payload: {} }));
  assert.equal(listOpenProposals(w)[0].stale, true);
  assert.equal(acceptProposal(w, proposal.id, removeToy(w)).state, "stale");
  assert.deepEqual(toys(w), ["ball"]);
});

test("a step that fails rolls every step back", () => {
  const w = world();
  addToy(w, "ball");
  const proposal = propose(w, ["ball", "ghost"]);
  const result = acceptProposal(w, proposal.id, removeToy(w));
  assert.equal(result.state, "failed");
  assert.match(result.outcome?.error ?? "", /no toy ghost/);
  assert.deepEqual(toys(w), ["ball"], "the first step was undone with the second");
});

test("declined, superseded and expired proposals leave the inbox", () => {
  const w = world();
  addToy(w, "ball");
  const a = propose(w, ["ball"]), b = propose(w, ["ball"]), c = propose(w, ["ball"]);
  assert.equal(declineProposal(w, a.id).state, "declined");
  assert.equal(supersedeProposal(w, b.id, "only the red one").state, "superseded");
  assert.throws(() => declineProposal(w, a.id), ProposalStateError);
  const later = Date.parse(c.createdAt) + PROPOSAL_TTL_MS + 1;
  assert.equal(listOpenProposals(w, later).length, 0);
  assert.equal(acceptProposal(w, c.id, removeToy(w), { now: later }).state, "expired");
  assert.deepEqual(toys(w), ["ball"]);
  assert.equal(getProposal(w, b.id).decidedAt !== null, true);
});

test("asked for a change, a proposal stays in the inbox, marked, until the revising run's proposal takes its place", () => {
  const w = world();
  addToy(w, "ball"); addToy(w, "kite");
  const old = propose(w, ["ball"]);
  const { run } = submitRun(w, { requestId: "rev-1", goal: "only the kite", profile: "assistant" });
  markRevising(w, old.id, "only the kite", run.id);
  const [waiting] = listOpenProposals(w);
  assert.deepEqual([waiting.id, waiting.revising], [old.id, { runId: run.id, request: "only the kite" }], "still there, said to be changing");
  assert.ok(listNotices(w).some((notice) => notice.kind === "proposal" && notice.payload.proposalId === old.id), "its notice stays too");

  const claimed = claimNextRun(w, "home")!;
  // Without replaces: the run was asked to revise this one, so its proposal replaces it all the same.
  const next = withCoreContext({ actor: "alfred", run: { id: claimed.id, owner: "home" } }, () => openProposal(w, {
    title: "Remove kite?", summary: "", steps: [{ op: "toy.remove", input: { name: "kite" }, preview: "Remove kite" }], subjects: ["toy:kite"],
  }));
  assert.deepEqual(next.replaced, [old.id]);
  assert.equal(getProposal(w, old.id).state, "superseded");
  assert.deepEqual(listOpenProposals(w).map((proposal) => proposal.id), [next.id]);
});

test("a revising run that ends without proposing leaves the proposal as it was", () => {
  const w = world();
  addToy(w, "ball");
  const old = propose(w, ["ball"]);
  const { run } = submitRun(w, { requestId: "rev-2", goal: "hmm", profile: "assistant" });
  markRevising(w, old.id, "hmm", run.id);
  claimNextRun(w, "home");
  finishRun(w, run.id, "home", { status: "completed", reply: "Which one did you mean?" });
  const [still] = listOpenProposals(w);
  assert.deepEqual([still.id, still.state, still.revising], [old.id, "open", undefined]);
  assert.equal(acceptProposal(w, old.id, removeToy(w)).state, "executed");
  assert.throws(() => markRevising(w, old.id, "late", run.id), ProposalStateError);
});

test("a corrected proposal replaces what earlier runs in the same conversation left open, and nothing else", () => {
  const w = world();
  const open = (conversationId: string, replaces?: boolean) => withCoreContext({ actor: "alfred" }, () => openProposal(w, {
    title: "Hold Thursday?", summary: "", steps: [{ op: "toy.remove", input: { name: "x" }, preview: "x" }], conversationId, replaces,
  }));
  const first = open("c1"), elsewhere = open("c2");
  const second = open("c1", true);
  assert.deepEqual(second.replaced, [first.id]);
  assert.equal(getProposal(w, first.id).state, "superseded");
  assert.deepEqual(listOpenProposals(w).map((proposal) => proposal.id).sort(), [elsewhere.id, second.id].sort());
  // Without the flag (another thing, said in the same conversation), both stay.
  const third = open("c1");
  assert.equal(third.replaced, undefined);
  assert.equal(listOpenProposals(w).length, 3);
});

test("a proposal nobody decided in a week expires by itself, and its notice goes with it", () => {
  const w = world();
  addToy(w, "ball");
  const proposal = propose(w, ["ball"]);
  const made = Date.parse(proposal.createdAt);
  assert.equal(expireProposals(w, made + PROPOSAL_TTL_MS - 1), 0);
  assert.ok(listNotices(w).some((notice) => notice.kind === "proposal"));
  assert.equal(expireProposals(w, made + PROPOSAL_TTL_MS + 1), 1);
  assert.equal(getProposal(w, proposal.id).state, "expired");
  assert.equal(listNotices(w).some((notice) => notice.kind === "proposal"), false);
  const expired = listEvents(w).events.find((event) => event.kind === "proposal.expired")!;
  assert.equal(expired.actor, "system");
  assert.equal(expireProposals(w, made + PROPOSAL_TTL_MS + 2), 0, "once");
  assert.deepEqual(toys(w), ["ball"]);
});

/** The voice settings a node starts with. */
const REMINDERS = { events: { on: true, beforeMin: 10 }, todos: { on: true, beforeMin: 60 }, mail: { senders: [], important: false, since: null } };
const VOICE = { muted: false, voice: null, rate: 1, words: [] };
const MAILBOXES = { names: {}, defaultFrom: null };

test("settings: the language is set once, audited, and checked", () => {
  const w = world();
  assert.deepEqual(getSettings(w), { locale: null, preferredName: null, model: null, thinking: null, firstRunAt: null, pages: null, voice: VOICE, assistantName: null, reminders: REMINDERS, mailboxes: MAILBOXES });
  assert.equal(userLocale(w), "en");
  assert.deepEqual(updateSettings(w, { locale: "zh" }), { locale: "zh", preferredName: null, model: null, thinking: null, firstRunAt: null, pages: null, voice: VOICE, assistantName: null, reminders: REMINDERS, mailboxes: MAILBOXES });
  updateSettings(w, { locale: "zh" });
  assert.equal(listEvents(w).events.filter((event) => event.kind === "settings.changed").length, 1, "an unchanged value records nothing");
  assert.equal(userLocale(w), "zh");
  assert.throws(() => updateSettings(w, { locale: "fr" }), SettingsError);
  assert.throws(() => updateSettings(w, { theme: "dark" }), /Unknown setting/);
});

test("settings: Zirma remembers the user's chosen name across reads", () => {
  const w = world();
  assert.equal(updateSettings(w, { preferredName: "  小 林  " }).preferredName, "小 林");
  updateSettings(w, { preferredName: "小 林" });
  assert.equal(listEvents(w).events.filter((event) => event.kind === "settings.changed").length, 1);
  for (const invalid of ["", "  ", 123, "小\n林", "小林\u0085", "🦊".repeat(41)]) {
    assert.throws(() => updateSettings(w, { preferredName: invalid }), SettingsError);
  }
  assert.equal(getSettings(w).preferredName, "小 林");
  assert.equal(updateSettings(w, { preferredName: "🦊".repeat(40) }).preferredName?.length, 80);
  assert.equal(updateSettings(w, { preferredName: null }).preferredName, null);
});

test("settings: the first-run walkthrough is owed until it is finished or skipped", () => {
  const w = world();
  assert.equal(getSettings(w).firstRunAt, null);
  assert.equal(updateSettings(w, { firstRunAt: "2026-11-20T21:30:00+08:00" }).firstRunAt, "2026-11-20T13:30:00.000Z");
  for (const invalid of ["", "soon", 5, true]) assert.throws(() => updateSettings(w, { firstRunAt: invalid }), SettingsError);
  assert.equal(updateSettings(w, { firstRunAt: null }).firstRunAt, null, "asked to see it again");
});

test("settings: the default model and thinking level are checked", () => {
  const w = world();
  assert.deepEqual(updateSettings(w, { model: "anthropic/claude-opus-5-5", thinking: "high" }), { locale: null, preferredName: null, model: "anthropic/claude-opus-5-5", thinking: "high", firstRunAt: null, pages: null, voice: VOICE, assistantName: null, reminders: REMINDERS, mailboxes: MAILBOXES });
  assert.throws(() => updateSettings(w, { model: "no-slash" }), SettingsError);
  assert.throws(() => updateSettings(w, { model: 3 }), SettingsError);
  assert.throws(() => updateSettings(w, { thinking: "huge" }), SettingsError);
  assert.deepEqual(updateSettings(w, { model: null, thinking: null }), { locale: null, preferredName: null, model: null, thinking: null, firstRunAt: null, pages: null, voice: VOICE, assistantName: null, reminders: REMINDERS, mailboxes: MAILBOXES });
});


test("a module takes back its own waiting proposals by key and step: they end expired, and their notices close", () => {
  const w = world();
  addToy(w, "ball"); addToy(w, "kite"); addToy(w, "yoyo");
  const keyed = (key: string, op: string, name: string) => withCoreContext({ actor: "alfred" }, () => openProposal(w, {
    title: `Change ${name}?`, summary: "s", key, steps: [{ op, input: { name }, preview: name }], subjects: [`toy:${name}`],
  }));
  const mine = keyed("toy_a", "toy.remove", "ball");
  const otherStep = keyed("toy_b", "toy.paint", "kite");
  const otherKey = keyed("toyxc", "toy.remove", "yoyo");
  assert.equal(withdrawProposals(w, "toy_", ["toy.remove"]), 1);
  assert.equal(getProposal(w, mine.id).state, "expired", "not a no from the user");
  assert.deepEqual(listOpenProposals(w).map((one) => one.id).sort(), [otherStep.id, otherKey.id].sort(), "\"_\" in a key is not a wildcard");
  assert.ok(!listNotices(w).some((notice) => notice.payload.proposalId === mine.id && notice.state !== "acknowledged"));
  assert.equal(withdrawProposals(w, "toy_", ["toy.remove"]), 0, "once is enough");
});

test("an automation's result the welcome counted is no longer counted once the proposal it made is declined (core-state-rules.md §1.2)", () => {
  let now = Date.parse("2026-12-01T09:00:00Z");
  const w = openWorld(":memory:", [...CORE_MIGRATIONS, TOY], { clock: () => now });
  addToy(w, "ball");
  const rule = createAutomation(w, { name: "Tidy toys", goal: "Which toys can go?", schedule: { at: "07:30", days: [1, 2, 3, 4, 5, 6, 7] } });
  reportPresence(w, { clientId: "mac", kind: "active" });
  now += 60_000;
  // While the user is away, the automation proposes something and ends: its result is told in the Inbox.
  const run = runAutomationNow(w, rule.id, "one", { profile: "automation" });
  assert.equal(claimNextRun(w, "home")?.id, run.id);
  const proposal = withCoreContext({ actor: "alfred", run: { id: run.id, owner: "home" } }, () => openProposal(w, {
    title: "Remove ball?", summary: "", steps: [{ op: "toy.remove", input: { name: "ball" }, preview: "Remove ball" }], subjects: ["toy:ball"],
  }));
  finishRun(w, run.id, "home", { status: "completed", reply: "I proposed removing the ball." });
  now += 3_600_000;
  const welcome = reportPresence(w, { clientId: "mac", kind: "active" }).notice!;
  const counted = () => (listNotices(w, { states: ["pending", "claimed", "presented"], includeNeedsYou: true }).find((one) => one.id === welcome.id)!.payload as unknown as AwayDigest).runs.completed;
  assert.equal(counted(), 1);
  declineProposal(w, proposal.id);
  assert.equal(counted(), 0, "the result said \"I proposed this\", and it is decided");
});
