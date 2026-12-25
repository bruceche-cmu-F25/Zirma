/** Filing links on their own (docs/design/links-autofile.md): the switch on the Links page, which links wait to be
 * filed, and the user's corrections kept as examples. The pass that files them reads these; it is not here yet (§8 A2).
 *
 * Who filed a link is kept on it (`filed_by`): the user (a click, a bookmark folder) or Zirma (in a chat, or on its
 * own). A link with no category and no one who filed it is one nobody has decided about; one with no category that
 * the user filed is one they want left there. Only the first kind is ever filed on its own. Who chose the area a
 * category sits in is kept the same way (`area_by`, links-autofile.md §3.1).
 */
import { carryTicket, listAreas, localDate, recordDomainEvent, TICKET_KEY, type Migration, type World } from "@zirma/module-kit";
import { LINK_MODULE, type AutoFileState } from "./types.ts";

export type FiledBy = "user" | "zirma";

/** Links filed on their own in a day, at most (§2). Asking for it on the page does not count. */
export const AUTO_FILE_PER_DAY = 50;
/** The user's corrections kept as examples (§3). */
export const MAX_FIXES = 30;

export const AUTO_FILE_MIGRATION: Migration = {
  id: "link:9",
  sql: `
ALTER TABLE link_items ADD COLUMN filed_by TEXT CHECK (filed_by IS NULL OR filed_by IN ('user', 'zirma'));
ALTER TABLE link_items ADD COLUMN file_queue INTEGER NOT NULL DEFAULT 0 CHECK (file_queue IN (0, 1));
UPDATE link_items SET filed_by = 'user' WHERE topic_id IS NOT NULL;
CREATE INDEX link_items_file_queue ON link_items(saved_at) WHERE file_queue = 1;
ALTER TABLE link_topics ADD COLUMN created_by TEXT NOT NULL DEFAULT 'user' CHECK (created_by IN ('user', 'zirma'));
ALTER TABLE link_topics ADD COLUMN touched INTEGER NOT NULL DEFAULT 1 CHECK (touched IN (0, 1));
CREATE TABLE link_fixes (
  seq INTEGER PRIMARY KEY,
  item_id TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  site TEXT NOT NULL DEFAULT '',
  from_path TEXT,
  to_path TEXT,
  at TEXT NOT NULL
) STRICT;
CREATE TABLE link_autofile (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  day TEXT,
  count INTEGER NOT NULL DEFAULT 0,
  run TEXT
) STRICT;
INSERT INTO link_autofile (one) VALUES (1);
`,
};

export function autoFileOn(world: World): boolean {
  return world.db.prepare("SELECT enabled FROM link_autofile WHERE one = 1").get()?.enabled === 1;
}

export function autoFileState(world: World, now: Date = new Date()): AutoFileState {
  const row = world.db.prepare("SELECT enabled, day, count FROM link_autofile WHERE one = 1").get();
  return { enabled: row?.enabled === 1, today: row?.day === localDate(now) ? row.count as number : 0, perDay: AUTO_FILE_PER_DAY };
}

/** Turns filing on its own on or off. The switch only says whether rounds run: which links wait does not change with
 * it, so what was kept while it was off is filed once it is on. (The page's switch also goes through Unfiled at once
 * when it is turned on, with what Zirma left there before: `turnAutoFile` in filing.ts.) */
export function setAutoFile(world: World, enabled: boolean): AutoFileState {
  return world.tx((db) => {
    if (autoFileOn(world) !== enabled) {
      db.prepare("UPDATE link_autofile SET enabled = ? WHERE one = 1").run(enabled ? 1 : 0);
      recordDomainEvent(world, { kind: "link.autofile_set", subject: "link:autofile", payload: { enabled } });
    }
    return autoFileState(world);
  });
}

/** Links waiting to be filed on their own, oldest first, however they came (saved, shared, imported without a
 * folder) and whether or not it was on then: no category, filed by no one, not tried yet (`file_queue`), and (a saved
 * thing) its page looked up, or given up on, so its title and description are there to go by. `savedBefore`: only
 * those kept before this moment. */
export function waitingToFile(world: World, limit = 20, savedBefore = Infinity): Array<{ id: string; kind: "place" | "clip" }> {
  if (!autoFileOn(world)) return [];
  return world.db.prepare(`SELECT id, kind FROM link_items WHERE file_queue = 1 AND topic_id IS NULL AND filed_by IS NULL
    AND (kind = 'place' OR fetch != 'pending') AND (? IS NULL OR saved_at < ?) ORDER BY saved_at, rowid LIMIT ?`).all(...before(savedBefore), limit)
    .map((row) => ({ id: row.id as string, kind: row.kind as "place" | "clip" }));
}

/** Categories at the top with no area that nobody has decided about (links-autofile.md §3.1), oldest first: not one
 * the user put in no area, nor one Zirma looked at and left. None when the user has no areas to put them in. */
export function waitingForArea(world: World, limit = 20, madeBefore = Infinity): string[] {
  if (!autoFileOn(world) || !listAreas(world).length) return [];
  return world.db.prepare(`SELECT id FROM link_topics WHERE parent_id IS NULL AND area IS NULL AND area_by IS NULL
    AND (? IS NULL OR created_at < ?) ORDER BY created_at, rowid LIMIT ?`).all(...before(madeBefore), limit).map((row) => row.id as string);
}
/** A moment as the two parameters of `(? IS NULL OR at < ?)`: none for "any time". */
const before = (at: number): [string | null, string | null] => {
  const iso = Number.isFinite(at) ? new Date(at).toISOString() : null;
  return [iso, iso];
};

/** How many links are waiting, their pages looked up or not. */
export function waitingCount(world: World): number {
  return world.db.prepare("SELECT count(*) AS n FROM link_items WHERE file_queue = 1 AND topic_id IS NULL AND filed_by IS NULL").get()!.n as number;
}

export interface Fix { title: string; site: string; from?: string; to?: string; at: string }

/** The user moved a link Zirma had filed: kept as an example for the next time (only the latest MAX_FIXES). */
export function recordFix(world: World, fix: { itemId: string; title: string; site: string; from?: string; to?: string }): void {
  const db = world.db;
  db.prepare("INSERT INTO link_fixes (item_id, title, site, from_path, to_path, at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(fix.itemId, fix.title.slice(0, 300) || "?", fix.site.slice(0, 120), fix.from ?? null, fix.to ?? null, new Date().toISOString());
  db.prepare("DELETE FROM link_fixes WHERE seq NOT IN (SELECT seq FROM link_fixes ORDER BY seq DESC LIMIT ?)").run(MAX_FIXES);
}

/** Newest first. */
export function listFixes(world: World): Fix[] {
  return world.db.prepare("SELECT * FROM link_fixes ORDER BY seq DESC").all().map((row) => ({
    title: row.title as string, site: row.site as string, at: row.at as string,
    ...(row.from_path ? { from: row.from_path as string } : {}), ...(row.to_path ? { to: row.to_path as string } : {}),
  }));
}

/** Zirma's passes through them (filing.ts): what each filed and made, so it can be undone; and the Unfiled button's sweep. */
export const FILE_PASS_MIGRATION: Migration = {
  id: "link:10",
  sql: `
CREATE TABLE link_file_passes (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) BETWEEN 1 AND 64),
  run_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('auto', 'sweep')),
  sweep TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  item_ids TEXT NOT NULL DEFAULT '[]',
  filed TEXT NOT NULL DEFAULT '[]',
  made TEXT NOT NULL DEFAULT '[]',
  deferred TEXT NOT NULL DEFAULT '[]',
  undone INTEGER NOT NULL DEFAULT 0 CHECK (undone IN (0, 1)),
  seen INTEGER NOT NULL DEFAULT 0 CHECK (seen IN (0, 1))
) STRICT;
CREATE INDEX link_file_passes_ended ON link_file_passes(ended_at);
ALTER TABLE link_autofile ADD COLUMN sweep TEXT;
`,
};

/** A pass whose run did not end well (no model, a refused key, a used-up quota, a crash): its links keep waiting, and
 * the page says so (filing.ts, `finishFilePass`). */
export const FILE_FAIL_MIGRATION: Migration = {
  id: "link:11",
  sql: "ALTER TABLE link_file_passes ADD COLUMN failed INTEGER NOT NULL DEFAULT 0 CHECK (failed IN (0, 1));",
};

/** Zirma's filing passes, as job tickets know them (docs/design/job-runs.md): one job, about all the links at once. */
export const FILE_JOB = { module: LINK_MODULE, job: "file" } as const;

/** Each pass is kept on its run's job ticket (job-runs.md J5): whether its run is going on, came off or not, is the
 * ticket's to say, and the pass goes with the ticket once that is long settled. Its run's id and the one slot for the
 * pass going on (`link_autofile.run`) go; that at most one pass is not finished yet is kept by an index instead. A
 * pass carried over is settled as it was; the one going on, as its run stands now; one left unfinished by a crash,
 * as one whose run failed. */
export const FILE_TICKET_MIGRATION: Migration = {
  id: "link:12",
  sql: `
CREATE TABLE link_file_passes_new (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) BETWEEN 1 AND 64),
  ticket TEXT NOT NULL UNIQUE ${TICKET_KEY},
  kind TEXT NOT NULL CHECK (kind IN ('auto', 'sweep')),
  sweep TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  item_ids TEXT NOT NULL DEFAULT '[]',
  filed TEXT NOT NULL DEFAULT '[]',
  made TEXT NOT NULL DEFAULT '[]',
  deferred TEXT NOT NULL DEFAULT '[]',
  undone INTEGER NOT NULL DEFAULT 0 CHECK (undone IN (0, 1)),
  seen INTEGER NOT NULL DEFAULT 0 CHECK (seen IN (0, 1)),
  failed INTEGER NOT NULL DEFAULT 0 CHECK (failed IN (0, 1))
) STRICT;
`,
  apply(db) {
    const current = db.prepare("SELECT run FROM link_autofile WHERE one = 1").get()?.run as string | null | undefined;
    const put = db.prepare(`INSERT INTO link_file_passes_new (id, ticket, kind, sweep, started_at, ended_at, item_ids, filed, made, deferred, undone, seen, failed)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const row of db.prepare("SELECT * FROM link_file_passes ORDER BY started_at, rowid").all()) {
      const going = !row.ended_at && row.id === current;
      const endedAt = (row.ended_at as string | null) ?? (going ? null : row.started_at as string);
      const failed = going ? 0 : row.ended_at ? row.failed as number : 1;
      const ticket = carryTicket(db, {
        ...FILE_JOB, subject: null, run: (row.run_id as string | null) ?? null, was: going ? "open" : failed ? "failed" : "done",
        at: endedAt ?? row.started_at as string, completes: true,
      });
      put.run(row.id as string, ticket, row.kind as string, row.sweep as string | null, row.started_at as string, endedAt, row.item_ids as string,
        row.filed as string, row.made as string, row.deferred as string, row.undone as number, row.seen as number, failed);
    }
    db.exec(`DROP TABLE link_file_passes;
ALTER TABLE link_file_passes_new RENAME TO link_file_passes;
CREATE INDEX link_file_passes_ended ON link_file_passes(ended_at);
CREATE UNIQUE INDEX link_file_passes_going ON link_file_passes(ended_at IS NULL) WHERE ended_at IS NULL;
ALTER TABLE link_autofile DROP COLUMN run;`);
  },
};

/** Filed once an hour, whatever was kept before (links-autofile.md §2, §3.1, 【改 2026-12-24】). `file_queue` now says
 * that nobody filed the link and Zirma has not tried it, whether or not the switch was on when it was kept; the ones
 * already here that this is true of start waiting. A category keeps who chose its area (`area_by`; none: nobody yet, or
 * for one with no area, that Zirma may), and a pass the categories without one it was shown (`topic_ids`) and where it
 * put them (`placed`). */
export const FILE_HOURLY_MIGRATION: Migration = {
  id: "link:13",
  sql: `
ALTER TABLE link_topics ADD COLUMN area_by TEXT CHECK (area_by IS NULL OR area_by IN ('user', 'zirma'));
UPDATE link_topics SET area_by = created_by WHERE area IS NOT NULL;
ALTER TABLE link_file_passes ADD COLUMN topic_ids TEXT NOT NULL DEFAULT '[]';
ALTER TABLE link_file_passes ADD COLUMN placed TEXT NOT NULL DEFAULT '[]';
UPDATE link_items SET file_queue = 1 WHERE topic_id IS NULL AND filed_by IS NULL AND id NOT IN (
  SELECT j.value FROM link_file_passes p, json_each(p.item_ids) j WHERE p.ended_at IS NOT NULL AND p.failed = 0
    AND j.value NOT IN (SELECT d.value FROM json_each(p.deferred) d));
`,
};
