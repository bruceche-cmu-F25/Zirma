/** `/api/skills/*`: Zirma's skills (see @zirma/protocol). Only this machine: skills are files here, and adding one
 * reads its other folders. Errors are thrown; the listener says a SkillError as its status (wire.ts). */
import type { SkillSearchResponse } from "@zirma/protocol";
import { HttpError } from "../wire.ts";
import { ANY_OBJECT, json, need, route, type RouteContext } from "./table.ts";

/** What was sent does not say which skill, or what to look for. */
const invalid = (message: string) => new HttpError(400, message, "skill_invalid");

const text = (body: Record<string, unknown>, key: string): string => {
  const value = body[key];
  if (typeof value !== "string" || !value || value.length > 2000) throw invalid(`${key} is required`);
  return value;
};

const skillsOf = (context: RouteContext<unknown>) => need(context.options.skills);
type Sent = RouteContext<Record<string, unknown>>;
const changing = (action: string, handle: (context: Sent) => Promise<unknown> | unknown) => route<Record<string, unknown>>({
  method: "POST", path: `/api/skills/${action}`, access: "local", body: { json: ANY_OBJECT },
  handle: async (context) => json(200, await handle(context)),
});

export const SKILL_ROUTES = [
  route({ method: "GET", path: "/api/skills", access: "local", handle: (context) => json(200, skillsOf(context).list()) }),
  route({
    method: "GET", path: "/api/skills/content", access: "local",
    handle(context) {
      const id = context.query.get("id");
      if (!id) throw invalid("id is required");
      return json(200, skillsOf(context).content(id));
    },
  }),
  changing("enable", (context) => skillsOf(context).setEnabled(text(context.body, "id"), true)),
  changing("disable", (context) => skillsOf(context).setEnabled(text(context.body, "id"), false)),
  changing("remove", (context) => { skillsOf(context).remove(text(context.body, "id")); return {}; }),
  changing("add", (context) => typeof context.body.package === "string" ? skillsOf(context).install(text(context.body, "package")) : skillsOf(context).addFound(text(context.body, "path"))),
  changing("search", async (context) => ({ results: await skillsOf(context).search(text(context.body, "query")) } satisfies SkillSearchResponse)),
  changing("updates", (context) => skillsOf(context).updates()),
  changing("update", (context) => skillsOf(context).update(text(context.body, "id"))),
];
