/** A page's id is its path, so what is kept by that path follows the page when it moves (docs/design/notes-agent.md
 * 3.10 #2): one function for every way a page moves, and every table of the module listed with how it follows or why
 * it does not. Every library is a temporary folder of made-up pages. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conversationsAbout, CORE_MIGRATIONS, openWorld, submitRun, type World } from "@zirma/core";
import { invokeOp } from "@zirma/module-kit";
import { createNotesModule, indexLibrary } from "../src/index.ts";
import { movePage } from "../src/domain.ts";
import { followPage, movedPath, NOTE_TABLES } from "../src/follow.ts";
import { pagePrints } from "../src/marks.ts";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "zirma-follow-test-"));
  const module = createNotesModule({ defaultRoot: root });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  const { library } = module.library(world);
  const write = (id: string, text: string) => { writeFileSync(join(root, `${id}.md`), text); indexLibrary(world, library); };
  return { root, world, library, write };
}

const AT = "2026-12-03T10:00:00Z";
const PAGE = "课程/第 17 讲", UNDER = "课程/第 17 讲/附录", NEIGHBOUR = "课程/第 17 讲义", OTHER = "其他";

/** One row kept by each of these paths, in every table that keeps pages by path. */
function keep(world: World, pages: readonly string[]) {
  pages.forEach((page, i) => {
    world.db.prepare("INSERT INTO note_history (id, page, at, actor, kind) VALUES (?, ?, ?, 'user', 'edit')").run(`h${i}`, page, AT);
    world.db.prepare("INSERT INTO note_order (id, rank) VALUES (?, ?)").run(page, i);
    world.db.prepare("INSERT INTO note_orders (device, level, sort) VALUES (?, ?, 'name')").run(`d${i}`, page);
    world.db.prepare("INSERT INTO note_added (id, at) VALUES (?, ?)").run(page, i);
    world.db.prepare("INSERT INTO note_marks (page, fp, entry, at) VALUES (?, 'aaaabbbbccccdddd', ?, ?)").run(page, `h${i}`, AT);
    world.db.prepare("INSERT INTO core_job_tickets (id, module, job, subject, run_id, state, at, settled_at) VALUES (?, 'note', 'tidy', ?, 'r', 'done', ?, ?)")
      .run(`jt${i}`, page, AT, AT);
    world.db.prepare("INSERT INTO note_tidy (id, ticket, page, fp, named, body, at) VALUES (?, ?, ?, 'fp', 0, 'held words', ?)").run(`t${i}`, `jt${i}`, page, AT);
    world.db.prepare("INSERT INTO note_rejects (page, words, at) VALUES (?, 'words', ?)").run(page, AT);
    world.db.prepare("INSERT INTO note_suggestions (id, page, kind, under, reason, sources, key, at) VALUES (?, ?, 'move', ?, 'why', ?, ?, ?)")
      .run(`s${i}`, page, page, JSON.stringify([{ page, label: "it" }, { page: null, label: "a reply" }]), `k${i}`, AT);
    world.db.prepare("INSERT INTO note_batch (id, parent, state, items, at) VALUES (?, ?, 'done', ?, ?)")
      .run(`b${i}`, page, JSON.stringify([{ path: "a.pdf", title: "a", into: page, page: `${page}/a`, permit: null, status: "done" }]), AT);
    world.db.prepare("INSERT INTO core_job_tickets (id, module, job, subject, run_id, state, at, settled_at) VALUES (?, 'note', 'connect', ?, 'r', 'done', ?, ?)")
      .run(`j${i}`, `c${i}`, AT, AT);
    world.db.prepare("INSERT INTO note_connect (id, ticket, conversation, pages, title, parent, locale, page, at) VALUES (?, ?, 'c1', ?, 'saved', ?, 'zh', ?, ?)")
      .run(`c${i}`, `j${i}`, JSON.stringify([page, OTHER]), page, `${page}/saved`, AT);
  });
}

/** Where each table keeps row `i` now. */
function where(world: World, i: number) {
  const one = (sql: string, ...args: unknown[]) => world.db.prepare(sql).get(...(args as string[]));
  const suggestion = one("SELECT page, under, sources FROM note_suggestions WHERE id = ?", `s${i}`)!;
  const batch = one("SELECT parent, items FROM note_batch WHERE id = ?", `b${i}`)!;
  const items = JSON.parse(batch.items as string) as Array<{ page: string; into: string }>;
  const connect = one("SELECT parent, page, pages FROM note_connect WHERE id = ?", `c${i}`)!;
  return {
    history: one("SELECT page FROM note_history WHERE id = ?", `h${i}`)!.page,
    order: (one("SELECT id FROM note_order WHERE rank = ?", i)?.id ?? null),
    levels: one("SELECT level FROM note_orders WHERE device = ?", `d${i}`)!.level,
    added: one("SELECT id FROM note_added WHERE at = ?", i)!.id,
    marks: one("SELECT page FROM note_marks WHERE entry = ?", `h${i}`)!.page,
    tidy: one("SELECT page FROM note_tidy WHERE id = ?", `t${i}`)!.page,
    reject: one("SELECT page FROM note_rejects WHERE rowid = ?", i + 1)!.page,
    suggestion: [suggestion.page, suggestion.under, (JSON.parse(suggestion.sources as string) as Array<{ page: string | null }>).map((source) => source.page)],
    batch: [batch.parent, items[0].into, items[0].page],
    connect: [connect.parent, connect.page, JSON.parse(connect.pages as string)],
  };
}

/** Every row about `page` at `page`; `below`: where the pages under it are (they stay when only the page moved). */
const everywhere = (page: string, order: string | null = page, below = page) => ({
  history: page, order, levels: page, added: page, marks: page, tidy: page, reject: page,
  suggestion: [page, page, [page, null]],
  batch: [page, page, `${below}/a`],
  connect: [page, `${below}/saved`, [page, OTHER]],
});

test("every table of the notes module says how it follows a page that moved, or why it does not", () => {
  const { world } = setup();
  const rows = world.db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name LIKE 'note\\_%' ESCAPE '\\'").all();
  // A full-text table keeps its words in tables of its own (note_text_data …), which go with it.
  const virtual = rows.filter((row) => /^CREATE VIRTUAL TABLE/i.test(row.sql as string)).map((row) => row.name as string);
  const own = (name: string) => virtual.some((table) => name !== table && name.startsWith(`${table}_`) && /_(data|idx|content|docsize|config)$/.test(name));
  const tables = rows.map((row) => row.name as string).filter((name) => !own(name)).sort();
  assert.deepEqual(tables, Object.keys(NOTE_TABLES).sort(), "a table missing here needs a line in NOTE_TABLES (follow.ts)");
  for (const [table, follow] of Object.entries(NOTE_TABLES)) {
    if (typeof follow === "string") assert.ok(follow.length > 10, `${table} says why it does not follow`);
  }
});

test("a page renamed in Zirma takes what is kept by its path, and the pages under it theirs; a page whose name only starts the same stays", () => {
  const { world } = setup();
  keep(world, [PAGE, UNDER, NEIGHBOUR, OTHER]);
  world.tx(() => followPage(world, { from: PAGE, to: "课程/Combiner", under: true }));
  // Seen again when the folder is read right after: nothing more moves, nothing is lost.
  world.tx(() => followPage(world, { from: PAGE, to: "课程/Combiner", under: false }));
  world.tx(() => followPage(world, { from: UNDER, to: "课程/Combiner/附录", under: false }));
  assert.deepEqual(where(world, 0), everywhere("课程/Combiner"));
  assert.deepEqual(where(world, 1), everywhere("课程/Combiner/附录"));
  assert.deepEqual(where(world, 2), everywhere(NEIGHBOUR));
  assert.deepEqual(where(world, 3), { ...everywhere(OTHER), connect: [OTHER, `${OTHER}/saved`, [OTHER, OTHER]] });
});

test("a page renamed in only the case of its name takes what is kept by its path, and the pages under it theirs", () => {
  for (const [from, to] of [["trip", "Trip"], ["Trip", "trip"], ["Work/été 1_0%", "Work/ÉTÉ 1_0%"], ["Work/plan b", "Work/Plan B"]]) {
    const { world } = setup();
    keep(world, [from, `${from}/Day`, `${from}/Day/Map`, `${from}s`]);
    for (const [table, follow] of Object.entries(NOTE_TABLES)) {
      if (typeof follow === "function") assert.ok(world.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n, `${table} follows, so this test keeps rows in it`);
    }
    world.tx(() => followPage(world, { from, to, under: true }));
    // Seen again when the folder is read right after: nothing more moves, nothing is lost.
    world.tx(() => followPage(world, { from, to, under: false }));
    world.tx(() => followPage(world, { from: `${from}/Day`, to: `${to}/Day`, under: false }));
    assert.deepEqual(where(world, 0), everywhere(to), `${from} → ${to}`);
    assert.deepEqual(where(world, 1), everywhere(`${to}/Day`));
    assert.deepEqual(where(world, 2), everywhere(`${to}/Day/Map`));
    assert.deepEqual(where(world, 3), everywhere(`${from}s`));
  }
});

test("a page whose path differs only in case is another page: it keeps what is its own, at the old name and at the new one", () => {
  const { world } = setup();
  // Where the disk tells the two names apart, both can be there.
  const others = ["TRIP", "TRIP/Day", "VOYAGE", "VOYAGE/Day"];
  keep(world, ["trip", "trip/Day", ...others]);
  world.tx(() => followPage(world, { from: "trip", to: "Voyage", under: true }));
  assert.deepEqual(where(world, 0), everywhere("Voyage"));
  assert.deepEqual(where(world, 1), everywhere("Voyage/Day"));
  others.forEach((page, i) => { assert.deepEqual(where(world, i + 2), everywhere(page)); });
  // A page with nothing kept by its path moves nothing of the one it resembles, and drops nothing at the new name.
  world.tx(() => followPage(world, { from: "voyage", to: "Trip", under: true }));
  world.tx(() => followPage(world, { from: "tRIP", to: "Voyage", under: true }));
  assert.deepEqual(where(world, 1), everywhere("Voyage/Day"));
  others.forEach((page, i) => { assert.deepEqual(where(world, i + 2), everywhere(page)); });
});

test("what an earlier page left at the new path is dropped, and only that", () => {
  const { world } = setup();
  const left = ["Trip", "Trip/Day", "Trip/Eve"], stay = ["TRIP/Day", "Trips"];
  keep(world, ["trip", "trip/Day", ...left, ...stay]);
  world.tx(() => followPage(world, { from: "trip", to: "Trip", under: true }));
  for (const [table, column, value] of [["note_order", "id", "rank"], ["note_added", "id", "at"], ["note_orders", "level", "device"], ["note_marks", "page", "entry"]]) {
    const rows = world.db.prepare(`SELECT ${column} AS page, ${value} AS value FROM ${table}`).all().map((row) => [row.page, Number(String(row.value).replace(/\D/g, ""))]);
    assert.deepEqual(rows.sort((a, b) => (a[1] as number) - (b[1] as number)), [["Trip", 0], ["Trip/Day", 1], ["TRIP/Day", 5], ["Trips", 6]], table);
  }
});

test("renaming only the case of a page's name in Zirma, and taking it back: the pages under it keep their order, dates, marks and conversations", () => {
  const { root, world, library, op, lastRename } = told();
  mkdirSync(join(root, "trip"));
  for (const [id, text] of [["trip", "# trip\n"], ["trip/Day", "We got there.\n"], ["trip/Eve", "We packed.\n"]]) writeFileSync(join(root, `${id}.md`), text);
  indexLibrary(world, library);
  op("note.order", { parent: "trip", ids: ["trip/Eve", "trip/Day"] });
  world.db.prepare("UPDATE note_added SET at = 1").run();
  world.db.prepare("INSERT INTO note_orders (device, level, sort) VALUES ('phone', 'trip', 'name'), ('phone', 'trip/Day', 'added')").run();
  world.db.prepare("INSERT INTO note_marks (page, fp, entry, at) VALUES ('trip/Day', ?, 'h', ?)").run(pagePrints("We got there.\n")[0], AT);
  const talk = submitRun(world, { requestId: "talk", goal: "When did we get there?", profile: "assistant", context: { view: "note.list", open: { id: "trip/Day" } } }).run.conversationId;
  const column = (sql: string) => world.db.prepare(sql).all().map((row) => row.page);
  const kept = (page: string) => {
    assert.deepEqual(column("SELECT id AS page FROM note_pages ORDER BY id"), [page, `${page}/Day`, `${page}/Eve`]);
    assert.deepEqual(column("SELECT id AS page FROM note_order ORDER BY rank"), [`${page}/Eve`, `${page}/Day`]);
    assert.deepEqual(column("SELECT id AS page FROM note_added WHERE at = 1 ORDER BY id"), [page, `${page}/Day`, `${page}/Eve`]);
    assert.deepEqual(column("SELECT level AS page FROM note_orders ORDER BY level"), [page, `${page}/Day`]);
    assert.deepEqual(column("SELECT page FROM note_marks"), [`${page}/Day`]);
    assert.deepEqual(conversationsAbout(world, "note", `${page}/Day`).map((one) => one.id), [talk]);
  };
  kept("trip");
  op("note.move", { id: "trip", title: "Trip" });
  kept("Trip");
  op("note.undo", { entry: lastRename("Trip") });
  kept("trip");
});

test("moved under another page, it goes after the pages there, while the pages under it keep their places", () => {
  const { world } = setup();
  keep(world, [PAGE, UNDER]);
  world.tx(() => followPage(world, { from: PAGE, to: "归档/第 17 讲", under: true }));
  assert.deepEqual(where(world, 0), everywhere("归档/第 17 讲", null));
  assert.deepEqual(where(world, 1), everywhere("归档/第 17 讲/附录"));
});

test("a page seen moved in the folder takes only what is its own: the pages under it are matched as they are seen", () => {
  const { world } = setup();
  keep(world, [PAGE, UNDER]);
  world.tx(() => followPage(world, { from: PAGE, to: "课程/Combiner", under: false }));
  assert.deepEqual(where(world, 0), everywhere("课程/Combiner", "课程/Combiner", PAGE));
  assert.deepEqual(where(world, 1), everywhere(UNDER));
  assert.equal(movedPath(UNDER, { from: PAGE, to: "x", under: false }), null);
  assert.equal(movedPath(UNDER, { from: PAGE, to: "x", under: true }), "x/附录");
});

test("a name with an emoji, or any character JavaScript counts as two, moves what is kept under it to the right path", () => {
  // SQLite counts an emoji as one character and JavaScript as two: a cut measured in one and made in the other
  // loses the slash, or takes one too many.
  for (const [from, to] of [["🚀 旅行", "旅行"], ["旅行", "🚀 旅行"], ["🚀 旅行", "🏝️🚀 旅行"], ["归档/𠮷野家 👩‍💻", "👩‍💻/店"]]) {
    const { world } = setup();
    // The page beside it starts the same and is not under it.
    keep(world, [from, `${from}/第一天 🌧`, `${from}/第一天 🌧/票`, `${from}记`]);
    for (const [table, follow] of Object.entries(NOTE_TABLES)) {
      if (typeof follow === "function") assert.ok(world.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n, `${table} follows, so this test keeps rows in it`);
    }
    world.tx(() => followPage(world, { from, to, under: true }));
    assert.deepEqual(where(world, 0), everywhere(to, from.includes("/") ? null : to), `${from} → ${to}`);
    assert.deepEqual(where(world, 1), everywhere(`${to}/第一天 🌧`));
    assert.deepEqual(where(world, 2), everywhere(`${to}/第一天 🌧/票`));
    assert.deepEqual(where(world, 3), everywhere(`${from}记`));
  }
});

test("a page with an emoji seen moved in the folder takes what is its own, and the pages under it theirs as each is seen", () => {
  const { world } = setup();
  const from = "🚀 旅行", to = "旅行";
  keep(world, [from, `${from}/第一天`]);
  world.tx(() => followPage(world, { from, to, under: false }));
  assert.deepEqual(where(world, 0), everywhere(to, to, from));
  assert.deepEqual(where(world, 1), everywhere(`${from}/第一天`));
  world.tx(() => followPage(world, { from: `${from}/第一天`, to: `${to}/第一天`, under: false }));
  assert.deepEqual(where(world, 1), everywhere(`${to}/第一天`, null, `${from}/第一天`));
});

test("renaming a page with an emoji in Zirma, then its folder in another app: the pages under it keep their history, order and conversations", () => {
  const { root, world, library, write } = setup();
  mkdirSync(join(root, "🚀 旅行"));
  write("🚀 旅行", "# 旅行\n");
  write("🚀 旅行/第一天", "到了。\n");
  write("🚀 旅行/第二天", "爬山。\n");
  const days = (parent: string) => [`${parent}/第一天`, `${parent}/第二天`];
  days("🚀 旅行").forEach((id, i) => {
    world.db.prepare("INSERT INTO note_order (id, rank) VALUES (?, ?)").run(id, 1 - i);
    world.db.prepare("INSERT INTO note_history (id, page, at, actor, kind) VALUES (?, ?, ?, 'user', 'edit')").run(`h${i}`, id, AT);
  });
  const talk = submitRun(world, { requestId: "r1", goal: "几点到的？", profile: "assistant", context: { view: "note.list", open: { id: "🚀 旅行/第一天" } } }).run.conversationId;
  const kept = () => ({
    order: world.db.prepare("SELECT id FROM note_order ORDER BY rank DESC").all().map((row) => row.id),
    history: world.db.prepare("SELECT page FROM note_history WHERE kind = 'edit' ORDER BY id").all().map((row) => row.page),
    added: world.db.prepare("SELECT id FROM note_added WHERE id LIKE '%天' ORDER BY id").all().map((row) => row.id),
  });
  for (const title of ["旅行", "🏝️ 旅行"]) {
    movePage(world, library, { id: title === "旅行" ? "🚀 旅行" : "旅行", title });
    assert.deepEqual(kept(), { order: days(title), history: days(title), added: days(title) }, title);
    assert.deepEqual(conversationsAbout(world, "note", `${title}/第一天`).map((one) => one.id), [talk]);
  }
  // The files moved in another app: each page is matched as it is seen.
  renameSync(join(root, "🏝️ 旅行.md"), join(root, "归来.md"));
  renameSync(join(root, "🏝️ 旅行"), join(root, "归来"));
  indexLibrary(world, library);
  assert.deepEqual(kept().history, days("归来"));
  assert.deepEqual(kept().added, days("归来"));
  assert.deepEqual(conversationsAbout(world, "note", "归来/第一天").map((one) => one.id), [talk]);
});

test("a file moved in another app keeps its place and Zirma's open suggestion for it, not only its history", () => {
  const { root, world, library, write } = setup();
  write("草稿", "# 草稿\n\n第一段。\n");
  write("另一页", "# 另一页\n");
  world.db.prepare("INSERT INTO note_order (id, rank) VALUES ('另一页', 0), ('草稿', 1)").run();
  world.db.prepare("INSERT INTO note_suggestions (id, page, kind, find, replace, reason, key, at) VALUES ('s', '草稿', 'edit', '第一段', '第一段。', 'why', 'k', ?)").run(AT);
  renameSync(join(root, "草稿.md"), join(root, "定稿.md"));
  indexLibrary(world, library);
  assert.equal(world.db.prepare("SELECT id FROM note_order WHERE rank = 1").get()?.id, "定稿");
  assert.equal(world.db.prepare("SELECT page FROM note_suggestions WHERE id = 's'").get()?.page, "定稿");
});

test("renaming a page in Zirma carries Zirma's open suggestion for it too", () => {
  const { world, library, write } = setup();
  write("草稿", "# 草稿\n\n第一段。\n");
  world.db.prepare("INSERT INTO note_suggestions (id, page, kind, find, replace, reason, key, at) VALUES ('s', '草稿', 'edit', '第一段', '第一段。', 'why', 'k', ?)").run(AT);
  const moved = movePage(world, library, { id: "草稿", title: "定稿" });
  assert.equal(moved.id, "定稿");
  assert.equal(world.db.prepare("SELECT page FROM note_suggestions WHERE id = 's'").get()?.page, "定稿");
});

test("the conversations about a page go with it, renamed in Zirma or moved in another app", () => {
  const { root, world, library, write } = setup();
  write("草稿", "# 草稿\n\n第一段。\n");
  const ask = (id: string, page: string) => submitRun(world, { requestId: id, goal: "这一段是什么意思？", profile: "assistant", context: { view: "note.list", open: { id: page } } }).run.conversationId;
  const talk = ask("r1", "草稿");
  movePage(world, library, { id: "草稿", title: "定稿" });
  assert.deepEqual(conversationsAbout(world, "note", "定稿").map((one) => one.id), [talk]);
  assert.deepEqual(conversationsAbout(world, "note", "草稿"), []);
  renameSync(join(root, "定稿.md"), join(root, "终稿.md"));
  indexLibrary(world, library);
  assert.deepEqual(conversationsAbout(world, "note", "终稿").map((one) => one.id), [talk]);
});

/** A notes module whose `onMoved` writes down each move it is told, once (one made in Zirma is told again when the
 * folder is read right after); `fail`: it writes a row, then throws. */
function told(fail = false) {
  const root = mkdtempSync(join(tmpdir(), "zirma-follow-test-"));
  const moves: string[] = [];
  const module = createNotesModule({
    defaultRoot: root,
    onMoved: (world, { from, to }) => {
      if (fail) {
        world.db.prepare("INSERT INTO note_rejects (page, words, at) VALUES (?, 'a row of the follower', ?)").run(to, AT);
        throw new Error("the todo list is unreachable");
      }
      if (!moves.includes(`${from}>${to}`)) moves.push(`${from}>${to}`);
    },
  });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  const { library } = module.library(world);
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [module], { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const lastRename = (page: string) => module.history(world, page).find((entry) => entry.kind === "rename" && !entry.undone)!.id;
  return { root, world, module, library, moves, op, lastRename };
}

test("every way a page moves reaches the module's onMoved, so what is kept by its path outside the notes follows", () => {
  const { root, world, module, library, moves, op, lastRename } = told();
  mkdirSync(join(root, "项目"));
  writeFileSync(join(root, "项目", "计划.md"), "- [ ] 写周报\n");
  indexLibrary(world, library);
  // Renamed in Zirma, and the rename taken back.
  op("note.move", { id: "项目/计划", title: "新计划" });
  op("note.undo", { entry: lastRename("项目/新计划") });
  // Through the door other modules use (a goal keeps its pages in a folder), and put back through it.
  module.move(world, { id: "项目/计划", title: "周计划" });
  module.restore(world, lastRename("项目/周计划"));
  // The folder renamed in another app, seen when the folder is read.
  renameSync(join(root, "项目"), join(root, "工作"));
  indexLibrary(world, library);
  assert.deepEqual(moves, ["项目/计划>项目/新计划", "项目/新计划>项目/计划", "项目/计划>项目/周计划", "项目/周计划>项目/计划", "项目/计划>工作/计划"]);
});

test("a page still moves when what follows it outside the notes fails: only that is taken back, and the log says so", (t) => {
  const logged = t.mock.method(console, "log", () => {});
  const { root, world, library, op } = told(true);
  writeFileSync(join(root, "草稿.md"), "# 草稿\n");
  indexLibrary(world, library);
  assert.equal(op("note.move", { id: "草稿", title: "定稿" }).id, "定稿");
  assert.ok(existsSync(join(root, "定稿.md")) && !existsSync(join(root, "草稿.md")));
  assert.equal(world.db.prepare("SELECT count(*) AS n FROM note_rejects").get()!.n, 0);
  assert.match(logged.mock.calls.map((call) => String(call.arguments[0])).join("\n"), /could not follow it to \[\[定稿\]\]: the todo list is unreachable/);
});
