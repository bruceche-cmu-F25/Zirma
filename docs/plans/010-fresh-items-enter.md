# 010 — Zirma 刚加的东西轻轻进来；待办行悬停不再慢半拍

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: LOW
- **Category**: 该动没动 / 缓动和时长
- **Estimated scope**: 3 个文件，约 12 行

## Problem

**一、新加的东西没有"从哪来"。** Zirma 刚加或刚改的待办、链接会被标上 `data-fresh`（`shell/page.ts:19-20`：「Subjects Zirma changed in the last few seconds」），背景染上一层 Zirma 的淡色，几秒后褪掉。新加的那一行是直接冒出来的，没有入场。

```css
/* packages/ui/src/pages/todo/todos.css:19-21 — current */
.todo { display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 8px 8px 8px 10px; border-radius: 10px; cursor: default; transition: background-color 600ms var(--ease); }
.todo:hover { background: var(--wash); }
.todo[data-fresh], .todo-tile[data-fresh] { background: var(--alf-soft); }
```

```css
/* packages/ui/src/pages/link/links-tree.css:76 — current */
.lr-row[data-fresh] { background: var(--alf-soft); }
/* links-tree.css:198 — current */
.lg-tile[data-fresh] { background: var(--alf-soft); }
/* packages/ui/src/pages/link/links-page.css:52 — current */
.lk-card[data-fresh] { background: var(--alf-soft); }
```

**二、待办行的悬停慢半拍。** 上面 `.todo` 的 `transition: background-color 600ms` 本来是为了让"刚改过"的淡色慢慢褪掉。但鼠标移上去时的悬停底色用的也是它，要 600ms 才显出来。悬停一天要发生几十上百次，应该在 150ms 内有反应。

## Target

**入场**：`data-fresh` 的元素第一次出现时，从透明、往上 4px 的位置，用 200ms 落到原位，再慢慢褪掉淡色。只有新出现的元素才有入场：已经在列表里、后来才被 Zirma 改了的那一行，只会染色，不会动。这是 `@starting-style` 本来的行为，它只在元素第一次被渲染时生效。减少动态效果下只淡入，不移动。

用 `translate` 属性，不用 `transform`，避免盖掉这些元素可能已有的 `transform`。

**悬停**：移上去 150ms，移开仍是 600ms。过渡时长由"变化之后"的那条样式决定：`:hover` 里写 150ms，移上去就快；移开时回到基础样式，用它的 600ms，同时"刚改过"淡色的慢慢褪去也保留了。

```css
/* todos.css — target */
.todo:hover { background: var(--wash); transition-duration: 150ms; }
/* What Zirma just added comes in, a short fade and drop; then its tint fades with the row's own 600ms. */
.todo[data-fresh], .todo-tile[data-fresh] { background: var(--alf-soft); transition: opacity 200ms var(--ease), translate 200ms var(--ease), background-color 600ms var(--ease); }
@starting-style { .todo[data-fresh], .todo-tile[data-fresh] { opacity: 0; } }
@media (prefers-reduced-motion: no-preference) { @starting-style { .todo[data-fresh], .todo-tile[data-fresh] { translate: 0 -4px; } } }
```

## Repo conventions to follow

- 缓动用 `var(--ease)`。
- 减少动态效果时去掉位移、保留透明度。
- `@starting-style` 在 Electron 45（Chromium）和 iOS Safari 17.5 以上都支持。更老的浏览器会忽略它，元素直接出现，这样也可以。

## Steps

1. `packages/ui/src/pages/todo/todos.css:20`：`.todo:hover { background: var(--wash); }` 改成 `.todo:hover { background: var(--wash); transition-duration: 150ms; }`。
2. `todos.css:21`：换成 Target 里的三行：`[data-fresh]` 规则加上 `transition`，再加两条 `@starting-style`。
3. `packages/ui/src/pages/link/links-tree.css:76` 和 `:198`、`packages/ui/src/pages/link/links-page.css:52`：对 `.lr-row[data-fresh]`、`.lg-tile[data-fresh]`、`.lk-card[data-fresh]` 做同样的事。在原规则里加 `transition: opacity 200ms var(--ease), translate 200ms var(--ease), background-color 600ms var(--ease);`，并在各自文件里、原规则下面加：
   ```css
   @starting-style { .lr-row[data-fresh], .lg-tile[data-fresh] { opacity: 0; } }
   @media (prefers-reduced-motion: no-preference) { @starting-style { .lr-row[data-fresh], .lg-tile[data-fresh] { translate: 0 -4px; } } }
   ```
   （`links-page.css` 里只写 `.lk-card[data-fresh]`。）

## Boundaries

- 不要给没有 `data-fresh` 的行加入场。否则每次进页面所有行都会动，正是方案 001 要去掉的那种问题。
- 不要改 `fresh` 的来源和持续时间。
- 不要改看板卡片和链接卡片的悬停（它们用的是边框，没有过渡，本来就是即时的）。
- 如果代码和上面贴的不一样，STOP 并报告。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过。
- **Feel check**: 需要让 Zirma 加一条待办或链接（trial 节点配好模型，在问答条说"明天下午三点交报告"）：
  - 待办页开着时，新的那一行从上方轻轻落下、淡入，几秒后淡色慢慢褪掉。
  - 已经在的那一行被 Zirma 改了（比如"把报告改到四点"）：只染色，不动。
  - 鼠标在待办列表上上下扫过：底色马上跟上，移开后留一小段慢慢褪去的尾巴。
  - 减少动态效果下：新行只淡入，不移动。
- **Done when**: 新出现的 fresh 元素有 200ms 入场，旧元素没有；待办行悬停在 150ms 内有反应。
