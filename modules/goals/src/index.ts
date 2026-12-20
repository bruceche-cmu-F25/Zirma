/** The goals module on `zirma`: its three migrations and nothing else. Goal mode, a long-term thing's folder with its
 * Home, Desk and workbench, is built on the branch feat/goals and merged back as a whole when it is done
 * (docs/design/goals-branch.md). Until then this keeps the module's tables the same in every world: a merged
 * migration is never removed. It has no views, operations, tools or jobs. */
import { defineModule } from "@zirma/module-kit";
import { MIGRATIONS } from "./migrations.ts";

export const goalsModule = defineModule({ id: "goal", title: "Goals", migrations: MIGRATIONS, ops: [], tools: [] });
