/** The goals module's tables, as merged migrations: never changed, never removed (docs/WORKFLOW.md §2 step 6). Goal mode
 * itself is built on the branch feat/goals until it is merged back (docs/design/goals-branch.md); `zirma` keeps only
 * these, so a world that ran them stays the same as one that will. The text of each is the text it was merged with:
 * migrations.lock.json holds its fingerprint. */
import type { Migration } from "@zirma/module-kit";

export const MIGRATIONS: Migration[] = [{
  // A goal, its folder of the notes and the pages it keeps; the steps it has done.
  id: "goal:1",
  sql: `
CREATE TABLE goal_goals (
  id TEXT PRIMARY KEY NOT NULL,
  folder TEXT NOT NULL,
  name TEXT NOT NULL,
  sentence TEXT NOT NULL,
  deadline TEXT,
  pace INTEGER,
  goal_page TEXT NOT NULL,
  picture_page TEXT,
  route_page TEXT,
  parts INTEGER NOT NULL DEFAULT 0,
  topics INTEGER NOT NULL DEFAULT 0,
  stages TEXT NOT NULL DEFAULT '[]',
  created TEXT
) STRICT;
CREATE TABLE goal_steps (
  goal TEXT NOT NULL,
  step TEXT NOT NULL,
  done_at TEXT NOT NULL,
  PRIMARY KEY (goal, step)
) STRICT;`,
}, {
  // The books of tidying a goal's desk.
  id: "goal:2",
  sql: `
CREATE TABLE goal_tidy (
  goal TEXT PRIMARY KEY NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,
  at TEXT,
  day TEXT,
  runs INTEGER NOT NULL DEFAULT 0,
  run TEXT,
  run_seq INTEGER,
  run_at TEXT,
  failed TEXT,
  asked TEXT,
  note_fp TEXT,
  offered TEXT,
  noted TEXT
) STRICT;`,
}, {
  // The user's templates; where each folder stands and in which colour; the order the user put the folders in.
  id: "goal:3",
  sql: `
CREATE TABLE goal_templates (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  list TEXT,
  at TEXT
) STRICT;
ALTER TABLE goal_goals ADD COLUMN state TEXT;
ALTER TABLE goal_goals ADD COLUMN hue TEXT;
CREATE TABLE goal_places (
  id TEXT PRIMARY KEY NOT NULL,
  place INTEGER NOT NULL
) STRICT;`,
}];
