/** The world: one SQLite file that holds every state change and the event
 * describing it. The home node is its only writer and keeps one connection.
 *
 * Transactions are synchronous. Do network or model work before opening one;
 * a domain change, its core event and anything derived from it (a receipt, a
 * notice, a command result) commit together or not at all.
 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";

export interface Migration {
  /** `<owner>:<n>`, for example `core:1` or `todo:1`. Applied once, in the order given. */
  id: string;
  sql: string;
  /** Data upgrades that reuse domain rules, in the same transaction as the SQL. */
  apply?(db: DatabaseSync): void;
}

export interface World {
  readonly path: string;
  /** Only for use inside `tx` or for reads that need no consistency across statements. */
  readonly db: DatabaseSync;
  /** Runs `action` in a transaction; nested calls become savepoints. Writers reserve before reading. */
  tx<T>(action: (db: DatabaseSync) => T): T;
  inTx(): boolean;
  /** Called after each outermost commit. Returns an unsubscribe function. */
  onCommit(listener: () => void): () => void;
  /** Inside `tx` only: `undo` is called if that transaction, or one around it, is rolled back instead of committed.
   * For what a transaction changes outside the database (a file written as part of it): it goes back when the rest
   * does. The last registered is called first, after the rollback; once the outermost commits, none are. */
  onRollback(undo: () => void): void;
  /** What time it is, in milliseconds since the epoch: the only "now" in the core (docs/design/core-state-rules.md
   * §3.3). The real clock unless the world was opened with another, as a test does to let time pass. Timers still
   * run on real time: this says what time it is, not when code runs. */
  now(): number;
  close(): void;
}

export interface WorldOptions {
  /** The world's clock; `Date.now` when left out. */
  clock?: () => number;
}

/** Each open database's world clock, for the few functions that are handed only the database (`appendEvent`,
 * `createNotice`). A database opened elsewhere tells the real time. */
const clocks = new WeakMap<DatabaseSync, () => number>();

/** What time it is for the world this database belongs to (World.now). */
export function nowOf(db: DatabaseSync): number {
  return (clocks.get(db) ?? Date.now)();
}

const MIGRATION_ID = /^[a-z][a-z0-9_-]*:\d+$/;

function synchronous<T>(value: T): T {
  if (value && typeof (value as { then?: unknown }).then === "function") {
    throw new Error("World transactions must be synchronous; do network work before opening one");
  }
  return value;
}

/** How many prepared statements a world keeps. Its SQL is a few hundred fixed texts; the bound is for the few that
 * are built (a list of placeholders), which would otherwise be kept in every length ever asked for. */
const STATEMENTS_KEPT = 512;

/** Makes `db.prepare` hand back the statement it made the last time for the same SQL. Everything here prepares where
 * it runs (`db.prepare(sql).get(…)`), which compiled the SQL again on every call: reading the state is some forty of
 * them. A statement is run to its end before anything else runs (`get`, `all` and `run` are synchronous, and nothing
 * iterates one), so one statement per SQL text is enough. */
function keepStatements(db: DatabaseSync): void {
  const prepare = db.prepare.bind(db);
  const kept = new Map<string, StatementSync>();
  db.prepare = (sql: string) => {
    let statement = kept.get(sql);
    if (!statement) {
      statement = prepare(sql);
      kept.set(sql, statement);
      // The oldest goes; whoever still holds it can go on using it.
      if (kept.size > STATEMENTS_KEPT) kept.delete(kept.keys().next().value!);
    }
    return statement;
  };
}

export function openWorld(path: string, migrations: readonly Migration[], options: WorldOptions = {}): World {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  keepStatements(db);
  const clock = options.clock ?? Date.now;
  clocks.set(db, clock);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
  let depth = 0;
  let savepoints = 0;
  const listeners = new Set<() => void>();
  /** What to undo outside the database if a transaction does not commit: one list per transaction open now, the
   * outermost first. A savepoint released hands its list to the transaction around it, which may still roll back. */
  const undoing: Array<Array<() => void>> = [];
  const undo = (all: ReadonlyArray<() => void>) => {
    for (const one of [...all].reverse()) {
      try { one(); } catch { /* one that fails must not hide why the transaction did, nor stop the others */ }
    }
  };

  const world: World = {
    path,
    db,
    tx(action) {
      if (depth > 0) {
        const name = `sp_${++savepoints}`;
        db.exec(`SAVEPOINT ${name}`);
        depth++;
        const mine: Array<() => void> = [];
        undoing.push(mine);
        try {
          const result = synchronous(action(db));
          db.exec(`RELEASE ${name}`);
          undoing[undoing.length - 2].push(...mine);
          return result;
        } catch (error) {
          try { db.exec(`ROLLBACK TO ${name}; RELEASE ${name}`); } finally { undo(mine); }
          throw error;
        } finally {
          undoing.pop();
          depth--;
        }
      }
      db.exec("BEGIN IMMEDIATE");
      depth = 1;
      const mine: Array<() => void> = [];
      undoing.push(mine);
      let committed = false;
      try {
        const result = synchronous(action(db));
        db.exec("COMMIT");
        committed = true;
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      } finally {
        depth = 0;
        undoing.length = 0;
        if (committed) for (const listener of listeners) {
          try { listener(); } catch { /* a listener must not undo a commit */ }
        }
        else undo(mine);
      }
    },
    inTx: () => depth > 0,
    onCommit(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onRollback(action) {
      if (!undoing.length) throw new Error("onRollback is for inside a transaction");
      undoing[undoing.length - 1].push(action);
    },
    now: () => clock(),
    close() {
      listeners.clear();
      db.close();
    },
  };

  migrate(world, migrations);
  return world;
}

function migrate(world: World, migrations: readonly Migration[]): void {
  const seen = new Set<string>();
  for (const migration of migrations) {
    if (!MIGRATION_ID.test(migration.id)) throw new Error(`Invalid migration id: ${migration.id}`);
    if (seen.has(migration.id)) throw new Error(`Duplicate migration id: ${migration.id}`);
    seen.add(migration.id);
  }
  world.db.exec(`CREATE TABLE IF NOT EXISTS world_migrations (
    id TEXT PRIMARY KEY NOT NULL,
    applied_at TEXT NOT NULL
  ) STRICT`);
  const applied = new Set(world.db.prepare("SELECT id FROM world_migrations").all().map((row) => row.id as string));
  for (const migration of migrations) {
    if (applied.has(migration.id)) continue;
    world.tx((db) => {
      db.exec(migration.sql);
      migration.apply?.(db);
      db.prepare("INSERT INTO world_migrations (id, applied_at) VALUES (?, ?)").run(migration.id, new Date().toISOString());
    });
  }
}
