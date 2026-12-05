/** A module's op run from a control that stays busy until the op answers (the todo and link pages). `onError` is
 * cleared as it starts; a refusal the op answers with (`{ error, code }`) and a request that fails both go to it
 * (errors.md §4.1), and `then` gets the op's result when it worked, `failed` nothing when it did not (to put back
 * what the control cleared as it sent). The promise `run` returns never fails. */
import { useState } from "react";
import { useClient } from "../client.tsx";
import { opResult } from "../failure.ts";
import type { OpName } from "../modules.ts";

export interface Runner<Op extends OpName> {
  busy: boolean;
  run(op: Op, input: unknown, then?: (result: unknown) => void, failed?: () => void): Promise<void>;
}

export function useRun<Op extends OpName>(onError: (problem: unknown) => void): Runner<Op> {
  const api = useClient();
  const [busy, setBusy] = useState(false);
  const run = (op: Op, input: unknown, then?: (result: unknown) => void, failed?: () => void) => {
    setBusy(true);
    onError(null);
    return api.op(op, input).then(opResult).then((result) => then?.(result))
      .catch((reason: unknown) => { onError(reason); failed?.(); }).finally(() => setBusy(false));
  };
  return { busy, run };
}
