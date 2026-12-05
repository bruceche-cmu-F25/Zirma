/** A module's op answered with its result alone (`{}` when it has none), for a page that reads the answer's own fields
 * (`ok`, `reason`, `id`, `entry`) and says a refusal its own way (the notes and goals pages). A request that fails
 * throws, for the caller's `useAct` to tell. A control that only needs busy and a line for what went wrong takes
 * `useRun` instead. */
import { useClient } from "../client.tsx";
import type { OpName } from "../modules.ts";

export function useOpAnswer<Op extends OpName, Answer extends object>(): (op: Op, input: unknown) => Promise<Answer> {
  const api = useClient();
  return async (op, input) => ((await api.op(op, input)).result ?? {}) as Answer;
}
