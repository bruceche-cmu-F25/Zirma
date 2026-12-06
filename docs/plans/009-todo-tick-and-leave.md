# 009 — 勾掉待办：先画出对勾，再把这一行收起来

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: MEDIUM（缺失的动效，同时修一个误点问题）
- **Category**: 该动没动
- **Estimated scope**: 3 个文件，约 45 行

## Problem

勾掉一条待办，是待办应用里最该让人觉得"做完了"的一刻。现在点下圆圈后，服务器一返回，这一行就从列表里**瞬间消失**，下面一行立刻跳上来，正好落到鼠标或手指下面。连点两下就会误勾下一条。

原因是列表只显示没做完的：

```ts
/* packages/ui/src/pages/todo/Todos.tsx:775 — current */
const open = todos.filter((todo) => !todo.done && !todo.suggested);
```

```ts
/* Todos.tsx:785 — current：做完的列表（「已完成」） */
const done = todos.filter((todo) => todo.done && shown(todo)).sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "")).slice(0, 30);
```

圆圈本身也没有任何过渡，从空心直接跳到实心：

```tsx
/* Todos.tsx:198-211 — current */
function Check({ todo, today, onError }: { todo: Item; today: string; onError: OnError }) {
  const { busy, run } = useRun(onError);
  const later = notYet(todo, today);
  const toggle = () => todo.done
    ? run("todo.update", { id: todo.id, revision: todo.revision, patch: { done: false } })
    : run("todo.complete", { id: todo.id, revision: todo.revision });
  return (
    <button type="button" className="check" role="checkbox" aria-checked={todo.done} disabled={busy || later} data-later={later || undefined}
      onClick={(event) => { event.stopPropagation(); toggle(); }}
      aria-label={t(todo.done ? "todo.uncheck" : "todo.check", { title: todo.title })} title={later ? t("todo.notYet", { date: dueLabel(todo, today) ?? "" }) : undefined}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 10.5l3 3 6-7" /></svg>
    </button>
  );
}
```

```tsx
/* Todos.tsx:224-226 — current */
/** A check, or the empty ring of what is only suggested. */
const Lead = ({ todo, today, onError }: { todo: Item; today: string; onError: OnError }) =>
  todo.suggested ? <span className="check" data-suggested aria-hidden="true" /> : <Check todo={todo} today={today} onError={onError} />;
```

```css
/* packages/ui/src/styles.css:531-534 — current */
.check { flex: none; width: 20px; height: 20px; display: grid; place-items: center; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--k-solid, var(--line)); color: transparent; }
.check:hover { background: var(--k-fill, var(--wash)); }
.check svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
.check[aria-checked="true"] { background: var(--k-solid, var(--alf)); box-shadow: none; color: #fff; opacity: .55; }
```

## Target

点下圆圈后的时间线（总共 480ms）：

| 时刻 | 发生什么 |
|---|---|
| 0ms | 圆圈立刻变成"已勾"（不等服务器）：底色 150ms 填满，同时请求发出去 |
| 60–260ms | 对勾用 200ms 从左到右画出来 |
| 260–480ms | 这一行用 220ms 收起：高度到 0，同时淡出。下面的行跟着平滑上移，不是一下跳上来 |
| 480ms | 这一行从列表里拿掉 |

整个过程中这一行不响应点击（`pointer-events: none`），不会被误点。

- 缓动全部用 `var(--ease)` = `cubic-bezier(.23, 1, .32, 1)`。
- 减少动态效果下：圆圈和对勾照样变（是颜色变化，不是位移），不收起，260ms 后直接拿掉。
- 请求失败：圆圈回到空心，这一行留着，错误照常显示在页面底部那一行。
- 只有列表的行和看板的卡片会收起。待办详情卡（`Todos.tsx:262`）、每周视图（`Todos.tsx:632`）、「已完成」列表（`Todos.tsx:879`）里的圆圈只有对勾动画，不收起。

## Repo conventions to follow

- 收起的做法照着邮件行左滑归档：`packages/ui/src/pages/mail/mail.css:63-66`，先滑走、再收起高度，收起时这一行不再响应。
- 颜色、缓动都用变量：`var(--ease)`、`--k-solid`。
- 时长写成一个带英文注释的常量，说明它和 CSS 对应，照着 `speech/useSpeech.ts:12` 的 `FOLD_MS`。
- 页面自己的样式放在 `pages/todo/todos.css`，共用的圆圈留在 `styles.css`。

## Steps

1. **圆圈的过渡**（`packages/ui/src/styles.css`）：
   - 第 531 行 `.check { … }` 末尾加：`transition: background-color 150ms var(--ease), box-shadow 150ms var(--ease), opacity 150ms var(--ease);`
   - 第 534 行后面加两行：
     ```css
     .check svg path { stroke-dasharray: 14; stroke-dashoffset: 14; transition: stroke-dashoffset 200ms var(--ease) 60ms; }
     .check[aria-checked="true"] svg path { stroke-dashoffset: 0; }
     ```
     （对勾路径长约 13.5，所以用 14。页面一打开就已勾的圆圈没有过渡，直接是画好的。）
2. **Check 先勾上，再发请求**（`Todos.tsx:198-211`）：换成
   ```tsx
   function Check({ todo, today, onError, onLeave }: { todo: Item; today: string; onError: OnError; onLeave?(id: string): void }) {
     // Ticked here before the home node answers, so the check draws at once; put back if it did not go through.
     const [ticked, setTicked] = useState(false);
     const { busy, run } = useRun((reason) => { if (reason) setTicked(false); onError(reason); });
     const later = notYet(todo, today);
     const toggle = (row: HTMLElement | null) => {
       if (todo.done) {
         setTicked(false);
         run("todo.update", { id: todo.id, revision: todo.revision, patch: { done: false } });
         return;
       }
       setTicked(true);
       if (onLeave) { row?.style.setProperty("--h", `${row.offsetHeight}px`); onLeave(todo.id); }
       run("todo.complete", { id: todo.id, revision: todo.revision });
     };
     const checked = todo.done || ticked;
     return (
       <button type="button" className="check" role="checkbox" aria-checked={checked} disabled={busy || later} data-later={later || undefined}
         onClick={(event) => { event.stopPropagation(); toggle(event.currentTarget.closest("li")); }}
         aria-label={t(checked ? "todo.uncheck" : "todo.check", { title: todo.title })} title={later ? t("todo.notYet", { date: dueLabel(todo, today) ?? "" }) : undefined}>
         <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 10.5l3 3 6-7" /></svg>
       </button>
     );
   }
   ```
3. **Lead 把 onLeave 传下去**（`Todos.tsx:224-226`）：
   ```tsx
   const Lead = ({ todo, today, onError, onLeave }: { todo: Item; today: string; onError: OnError; onLeave?(id: string): void }) =>
     todo.suggested ? <span className="check" data-suggested aria-hidden="true" /> : <Check todo={todo} today={today} onError={onError} onLeave={onLeave} />;
   ```
4. **ViewProps 加两项**（`Todos.tsx:351-365`），放在 `fresh` 后面：
   ```ts
   /** Todos just ticked off, kept in the list while they fold away (LEAVE_MS). */
   leaving: ReadonlySet<string>;
   onLeave(id: string): void;
   ```
5. **ByDay 的行**（函数签名在 `Todos.tsx:377`，行在第 398–402 行）：签名的解构里加 `leaving, onLeave`。`<li key={todo.id} className="todo" …>` 加属性 `data-leaving={leaving.has(todo.id) || undefined}`。`<Lead todo={todo} today={today} onError={onError} />` 改成 `<Lead todo={todo} today={today} onError={onError} onLeave={onLeave} />`。
6. **Board 的卡片**（函数签名在 `Todos.tsx:465`，卡片在第 535–538 行）：同样在解构里加 `leaving, onLeave`，`<li … className="todo-tile" …>` 加 `data-leaving={leaving.has(todo.id) || undefined}`，卡片里的 `<Lead …/>` 加 `onLeave={onLeave}`。
7. **Todos 页面持有"正在离开"的集合**（`Todos.tsx`）：
   - 文件顶部的 `import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";` 加上 `useCallback`。
   - 在 `function useRun` 前面（第 182 行 `/* ── Doing things ── */` 下面）加：
     ```ts
     /** How long a ticked todo stays in the list: its check draws, then the row folds away (todos.css `todo-leave`:
      * 220ms after 260ms). With reduced motion it does not fold: it goes once the check is seen. */
     const LEAVE_MS = 480;
     const LEAVE_REDUCED_MS = 260;
     ```
   - 在 `Todos` 组件里、第 775 行 `const open = …` 之前加：
     ```ts
     const [leaving, setLeaving] = useState<ReadonlySet<string>>(() => new Set());
     const leave = useCallback((id: string) => {
       setLeaving((was) => new Set(was).add(id));
       const wait = matchMedia("(prefers-reduced-motion: reduce)").matches ? LEAVE_REDUCED_MS : LEAVE_MS;
       window.setTimeout(() => setLeaving((was) => { const next = new Set(was); next.delete(id); return next; }), wait);
     }, []);
     ```
   - 第 775 行改成：`const open = todos.filter((todo) => (!todo.done || leaving.has(todo.id)) && !todo.suggested);`
   - 第 785 行 `todos.filter((todo) => todo.done && shown(todo))` 改成 `todos.filter((todo) => todo.done && !leaving.has(todo.id) && shown(todo))`，免得同一条在收起的那半秒里也出现在「已完成」里。
   - 第 806–807 行的 `props` 里，`fresh,` 后面加 `leaving, onLeave: leave,`。
8. **收起的样式**（`packages/ui/src/pages/todo/todos.css`，第 21 行 `.todo[data-fresh] …` 下面）：
   ```css
   /* Ticked off: the check draws (styles.css .check), then the row folds away and goes (Todos.tsx LEAVE_MS). --h is
      the row's height as it was ticked; nothing under it can be clicked by mistake as it moves up. */
   .todo[data-leaving], .todo-tile[data-leaving] { overflow: hidden; pointer-events: none; animation: todo-leave 220ms var(--ease) 260ms both; }
   @keyframes todo-leave { from { height: var(--h); } to { height: 0; min-height: 0; padding-top: 0; padding-bottom: 0; opacity: 0; } }
   ```

## Boundaries

- 不要改 `useRun`、`todo.complete` 的请求内容，也不要改服务器端。
- 不要给"取消勾选"（把已完成的拿回来）加收起或展开动画。
- 不要动详情卡、每周视图、「已完成」列表的布局。它们会自动得到对勾动画，这是预期的。
- 不要加依赖，不要用 JS 逐帧动画。
- 如果代码和上面贴的不一样，STOP 并报告。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过。
- **Feel check**: `npm run trial` 加 `npm run dev:ui`，在待办页加 5 条待办：
  - 勾掉中间一条：圆圈马上填色，对勾从左往右画出来，然后这一行收起，下面的行平滑上移，不是一下跳上来。
  - 快速连点同一个位置两次：第二下不会勾到下一条（收起期间这一行不响应点击，下一条要 480ms 后才移到这个位置）。
  - 快速依次勾掉三条：每条各自收起，互不影响。
  - DevTools 的 Animations 面板调到 10%，确认先画对勾、后收起，收起时没有内容溢出到下一行上。
  - 切到看板视图勾一张卡：一样的效果（卡片之间的间距会在最后一下跳掉，可以接受）。
  - 打开「已完成」，把一条取消勾选：它回到列表，没有收起动画，圆圈变回空心。
  - 让请求失败（比如在 DevTools 的 Network 里设为 Offline）再勾：圆圈变回空心，这一行留着，底部显示错误。
  - 减少动态效果下：圆圈填色、对勾出现，260ms 后这一行直接消失，没有收起。
  - 手机宽度（375px）下勾一次。
- **Done when**: 勾掉待办有"画对勾 → 收起"两步，连点不会误勾下一条，失败时能恢复。
