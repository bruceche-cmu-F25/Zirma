# 016 — 待办添加行：回车后立刻清空，接着打下一条不会丢字

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: MEDIUM（会丢用户打的字）
- **Category**: 交互 bug
- **Estimated scope**: 1 个文件，约 15 行

## Problem

在待办页的添加行打一条、回车，再马上打下一条：服务器返回第一条之后，输入框会被清空，**你已经打了一半的第二条也一起被清掉**。评审时实测丢过一条。

```ts
/* packages/ui/src/pages/todo/Todos.tsx:803-804 — current：等服务器成功后才清空 */
const add = () => run("todo.add", { title: title.trim(), ...(due ? { due } : {}), ...(due && at ? { at } : {}), ...(newArea ? { area: newArea } : {}) },
  () => { setTitle(""); setDue(""); setAt(""); });
```

另一种情况：第一条还没返回时就按第二次回车，第二次会被**悄悄忽略**，因为添加行在等待期间是 busy：

```ts
/* Todos.tsx:748 — current */
const { busy: adding, run } = useRun(setError);
/* Todos.tsx:844 — current */
<AddBar value={title} onChange={setTitle} onSubmit={add} ready={!!title.trim()} busy={adding} maxLength={500}
/* packages/ui/src/shell/AddBar.tsx:10 — current */
const submit = (event: FormEvent) => { event.preventDefault(); if (ready && !busy) onSubmit(); };
```

`useRun` 只在成功时回调，失败时只报错：

```ts
/* Todos.tsx:184-196 — current */
function useRun(onError: OnError) {
  const api = useClient();
  const [busy, setBusy] = useState(false);
  const run = (op: TodoOp, input: unknown, then?: () => void) => {
    setBusy(true);
    onError(null);
    api.op(op, input).then((response) => {
      const result = response.result as { error?: string; code?: string } | null;
      if (result && typeof result.error === "string") onError(refusal(result)); else then?.();
    }).catch((reason: unknown) => onError(reason)).finally(() => setBusy(false));
  };
  return { busy, run };
}
```

## Target

- 回车时先把要发的内容记下来，**马上清空**输入框、日期和时间，再发请求。
- 添加行不再因为上一条还在路上而拒绝回车，每次回车各发各的。
- 请求失败时，错误照常显示在页面底部。如果输入框这时是空的，把那条的文字、日期、时间放回去，方便重试；如果已经在打下一条，就不动，不覆盖新打的字。
- 新待办的领域（`newArea`）本来就不清空，保持不变。

## Repo conventions to follow

- 注释用英文，写"为什么"，照着这个文件里已有的注释风格（比如 `Todos.tsx:798-799` 那段关于领域的注释）。
- 错误走 `setError`（`useProblem`），不要另起 toast。

## Steps

1. `useRun`（`Todos.tsx:184-196`）加一个可选的失败回调：
   ```ts
   const run = (op: TodoOp, input: unknown, then?: () => void, failed?: () => void) => {
     setBusy(true);
     onError(null);
     api.op(op, input).then((response) => {
       const result = response.result as { error?: string; code?: string } | null;
       if (result && typeof result.error === "string") { onError(refusal(result)); failed?.(); } else then?.();
     }).catch((reason: unknown) => { onError(reason); failed?.(); }).finally(() => setBusy(false));
   };
   ```
2. `Todos.tsx:748`：`const { busy: adding, run } = useRun(setError);` 改成 `const { run } = useRun(setError);`。
3. 在 `Todos` 组件里、`const add = …` 之前加一个 ref，用来在失败时读到输入框的最新内容：
   ```ts
   // What is in the add bar now, read when an add fails: its words go back only into an empty bar.
   const typing = useRef(title);
   typing.current = title;
   ```
   （`useRef` 已经在文件顶部的 import 里。）
4. 把 `Todos.tsx:803-804` 的 `add` 换成：
   ```ts
   // The bar is cleared as the todo is sent, so the next one can be typed straight away.
   const add = () => {
     const sent = { title: title.trim(), due, at };
     setTitle(""); setDue(""); setAt("");
     run("todo.add", { title: sent.title, ...(sent.due ? { due: sent.due } : {}), ...(sent.due && sent.at ? { at: sent.at } : {}), ...(newArea ? { area: newArea } : {}) },
       undefined,
       () => { if (!typing.current.trim()) { setTitle(sent.title); setDue(sent.due); setAt(sent.at); } });
   };
   ```
5. `Todos.tsx:844`：去掉 `busy={adding}`。

## Boundaries

- 不要改 `AddBar.tsx`，别的页面以后也可能用 `busy`。
- 不要做"假装已添加"的乐观行（列表里提前出现一条），本方案只管输入框。
- 不要改其他 `run(...)` 的调用。新参数是可选的，它们不受影响。
- 如果代码和上面贴的不一样，STOP 并报告。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过。
- **Feel check**: `npm run trial` 加 `npm run dev:ui`，在待办页：
  - 快速连续打"一"、回车、"二"、回车、"三"、回车，中间不停：三条都加上了，输入框最后是空的，没有丢字。
  - 在 DevTools 的 Network 里把网速设成 Slow 3G，再快速连加两条：两条都加上了，第二次回车没有被忽略。
  - 把 Network 设成 Offline，加一条：底部出现错误，输入框里的文字回来了，日期也回来了。
  - Offline 状态下加一条，失败之前就开始打下一条：错误出现，但正在打的字不被覆盖。
- **Done when**: 连续快速添加不丢字、不丢回车，失败时能找回刚才那条。
