# 015 — 待办页时间轴：「现在」红线不压住整点数字

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: LOW（但违反"任何大小都不许叠字"那条规矩，而且每个小时都会出现）
- **Category**: 视觉 / 叠字
- **Estimated scope**: 1 个文件，2 行

## Problem

待办页右侧「今天剩下的」时间轴上，表示"现在"的红线从左边的整点数字下面横穿过去，压在数字上，比如压住"01:00"。

时间轴总是**从当前这个整点开始画**：

```ts
/* packages/ui/src/pages/todo/Todos.tsx:576-579 — current */
const nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes();
const from = Math.max(0, Math.floor(nowMin / 60) * 60), to = 24 * 60;
const height = Math.max(160, Math.min(320, (to - from) / 3));
const y = (minute: number) => ((minute - from) / (to - from)) * height;
```

所以第一个整点标签永远在最上面（y = 0），红线就在它下面几像素的地方。整天下来，一分钟只占 0.2–0.9px，所以**每个小时的前十几到三十几分钟，红线都压在第一个标签上**。这不是偶尔才有的情况。

```css
/* packages/ui/src/pages/todo/todos.css:89-91 — current：标签在左边 38px 宽的一栏里 */
.todo-tl { position: relative; margin-left: 38px; }
.todo-tl .hr { position: absolute; left: -38px; right: 0; border-top: 1px solid var(--line-soft); }
.todo-tl .hr span { position: absolute; left: 0; top: -8px; padding-right: 4px; background: var(--raise); color: var(--muted); font-size: .625rem; font-variant-numeric: tabular-nums; }
/* todos.css:96-97 — current：红线从 -42px 开始，横穿标签那一栏 */
.todo-tl .now-line { position: absolute; left: -42px; right: 0; border-top: 1.5px solid var(--now); }
.todo-tl .now-line::before { content: ""; position: absolute; left: 34px; top: -4px; width: 7px; height: 7px; border-radius: 50%; background: var(--now); }
```

## Target

红线只画在时间轴本身那一栏（从 -4px 开始，和截止线 `.dl` 一样），不进入标签那一栏。红点放在线的起点：

```css
/* todos.css:96-97 — target */
.todo-tl .now-line { position: absolute; left: -4px; right: 0; border-top: 1.5px solid var(--now); }
.todo-tl .now-line::before { content: ""; position: absolute; left: 0; top: -4.25px; width: 7px; height: 7px; border-radius: 50%; background: var(--now); }
```

红点盖住线的起点，竖直方向居中在 1.5px 的线上。数字那一栏（时间轴左边 38px）完全不被压到。

## Repo conventions to follow

- 截止线 `.dl` 就是这样画的：`todos.css:94` `.todo-tl .dl { position: absolute; left: -4px; right: 0; … }`。
- 日历周视图里的"现在"点也是放在线的起点：`pages/calendar/calendar.css:83` `.wk-now::before { … left: -4px; top: -3px; width: 8px; height: 8px; … }`。

## Steps

1. `packages/ui/src/pages/todo/todos.css:96`：`left: -42px` 改成 `left: -4px`。
2. `todos.css:97`：`left: 34px; top: -4px;` 改成 `left: 0; top: -4.25px;`。

## Boundaries

- 不要改时间轴的起点（从当前整点开始）和比例，那是另一个设计问题。
- 不要改标签和截止线的样式。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过。
- **Feel check**: `npm run trial` 加 `npm run dev:ui`，在宽窗口打开待办页（右边有「今天剩下的」）：
  - 刚过整点不久时（或在 DevTools 里把 `.now-line` 的 `top` 临时改成 2px 来模拟），第一个整点数字完整清楚，红线从它右边开始。
  - 有一个今天带时间的截止待办时，红线和截止线的起点对齐。
  - 中文、英文都看；再把窗口缩到时间轴刚好还显示的宽度看一次。
- **Done when**: 任何时刻红线都不压住整点数字。
