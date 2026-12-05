# 013 — 手机底栏：只有"等你处理"的数字才用琥珀色

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: LOW
- **Category**: 视觉语义
- **Estimated scope**: 5 个文件，约 10 行

## Problem

琥珀色在整套颜色里只有一个意思：「需要你」（`tokens.css:123` 的注释：`needs you`；`docs/design/style.md:35`：琥珀只表示「等你」）。但手机底栏上，所有页面的数字都是琥珀色的：

```css
/* packages/ui/src/styles.css:670 — current */
.dock .count { position: absolute; top: 2px; left: calc(50% + 7px); min-width: 16px; height: 16px; padding: 0 4px; display: grid; place-items: center; border-radius: 8px; background: var(--warm); color: var(--raise); font-size: .625rem; }
```

各页的数字分别是什么：

| 页 | 数字 | 是不是在等你 |
|---|---|---|
| 通知 `shell/pages.tsx:51` | `waitingCount(state)`：Zirma 等你决定的事 | 是 |
| 对话 `shell/pages.tsx:92` | 日常对话里等你回的 | 是 |
| 开发 `shell/pages.tsx:99` | 开发会话里等你回的 | 是 |
| 底栏的菜单按钮 `shell/Dock.tsx:58` | 其余等你回的会话 | 是 |
| 待办 `pages/todo/page.tsx:24` | 没做完的待办总数 | 否，只是个数 |
| 邮件 `pages/mail/page.tsx:19` | 主收件箱未读数 | 否，只是个数 |
| 笔记 `pages/note/page.tsx:14` | 还在排队讲解的文件 | 否，只是个数 |

于是待办的"3"看起来和"有 3 件事等你决定"一样急，琥珀色"等你"的意思就被冲淡了。桌面侧栏里同样的数字是灰色的（`styles.css:45` `.count { color: var(--muted) }`）。

## Target

页面定义里加一个可选标记，说明"这个数字是在等你"：

```ts
/* packages/ui/src/shell/page.ts，紧跟在 badge?(…) 那一行后面 */
/** The badge counts things waiting on you (amber on the phone's dock); without it, it is only how many there are. */
badgeWaits?: boolean;
```

底栏按标记上色：

```css
/* styles.css:670 — target：默认是中性色 */
.dock .count { …（其余不变）…; background: var(--muted); color: var(--raise); … }
.dock .count[data-waits] { background: var(--warm); }
```

## Repo conventions to follow

- 页面的可选能力都写在 `shell/page.ts` 的 `PageDef` 接口里，每项一行英文注释，照着 `side?: boolean;`（第 63 行）和 `badge?(…)`（第 65 行）写。
- 颜色只用变量：`--warm`、`--muted`、`--raise`。

## Steps

1. `packages/ui/src/shell/page.ts`：在第 65 行 `badge?(snapshot: S, state: StateResponse): number | undefined;` 后面加上 Target 里的两行（注释加字段）。
2. `packages/ui/src/shell/pages.tsx`：给 `core.inbox`（第 50 行附近，有 `badge: (_, state) => waitingCount(state),` 的那个对象）、`core.chat`（有 `dailyConversations(state)…` 的那个）、`core.dev`（有 `sessionsOf(state)…` 的那个）各加一项 `badgeWaits: true,`，放在 `badge:` 那一行的下一行。
3. `packages/ui/src/shell/Dock.tsx:49`：`{count ? <span className="count">{count}</span> : null}` 改成 `{count ? <span className="count" data-waits={item.badgeWaits || undefined}>{count}</span> : null}`。
4. `Dock.tsx:58`（菜单按钮）：`<span className="count">{waiting}</span>` 改成 `<span className="count" data-waits>{waiting}</span>`。
5. `packages/ui/src/styles.css:670`：把 `background: var(--warm);` 改成 `background: var(--muted);`，再在下一行加 `.dock .count[data-waits] { background: var(--warm); }`。这条规则在同一个 `@media` 块里（第 670 行所在的块），加在块内。

## Boundaries

- 不要改桌面侧栏的数字（`.nav-item .count`），它们保持灰色。
- 不要改哪页有数字、数字怎么算。
- 不要改 `badge` 的签名。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过。
- **Feel check**: `npm run trial` 加 `npm run dev:ui`，窗口设成 375×812（手机）：
  - 加两条待办：底栏待办图标上的数字是灰色。
  - 让 Zirma 留一件等你决定的事（或者用一个会提议的 eval 场景）：通知图标上的数字是琥珀色。
  - 浅色和深色模式下，灰色数字都清楚可读（灰底配纸色字）。
- **Done when**: 底栏上只有"等你处理"的数字是琥珀色，其余是中性灰。
