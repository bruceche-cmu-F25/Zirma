# 011 — 横向滚动的建议条，右边缘渐隐

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: LOW
- **Category**: 该动没动（视觉提示）
- **Estimated scope**: 2 个文件，2 行

## Problem

Zirma 面板里和问答条上方的"建议"是一排横向滚动的胶囊，滚动条是隐藏的。放不下时，最后一个胶囊在边缘被硬切成半个（实测：面板里「这周的待办按领域理…」被切掉一半）。看不出还能往右滑，被切的那个看起来也像排版出了错。

```css
/* packages/ui/src/styles.css:262 — current（面板里的对话） */
.conversation[data-slim] .suggestions { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
```

```css
/* packages/ui/src/shell/ask.css:33 — current（问答条上方） */
.ask-chips { display: flex; gap: 6px; padding: 2px; overflow-x: auto; scrollbar-width: none; }
```

## Target

右边留出 28px 渐隐，并且在末尾加同样宽的内边距。这样内容放不下时，右边是淡出而不是硬切；滚到最后时，最后一个胶囊完全落在渐隐区左边，不会被淡掉：

```css
/* styles.css:262 — target */
.conversation[data-slim] .suggestions { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; padding-right: 28px; -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent); mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent); }
```

```css
/* ask.css:33 — target */
.ask-chips { display: flex; gap: 6px; padding: 2px 28px 2px 2px; overflow-x: auto; scrollbar-width: none; -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent); mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent); }
```

`mask-image` 作用在滚动容器自己的盒子上，不随内容滚动，所以渐隐始终在右边缘。遮罩里的 `#000` 只表示"完全可见"，不是颜色，不违反"不写死颜色"的规矩。

## Repo conventions to follow

- 问答条本身已经用渐变让页面在条上方淡出（`ask.css:7` `.ask::before`），这是同一种做法。

## Steps

1. 把 `packages/ui/src/styles.css:262` 整行换成 Target 里的那行。
2. 把 `packages/ui/src/shell/ask.css:33` 整行换成 Target 里的那行（`padding: 2px` 改成 `padding: 2px 28px 2px 2px`，再加两项 mask）。

## Boundaries

- 不要改胶囊本身（`.suggestion`）的样式。
- 不要加左边缘的渐隐（那需要 JS 判断是否已经滚动过，本方案不做）。
- 不要改面板之外会换行的 `.suggestions`（`styles.css:450`）。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过。
- **Feel check**: `npm run trial` 加 `npm run dev:ui`，把窗口缩到 960px 宽并打开 Zirma 面板：
  - 建议条放不下时，右边缘是淡出，不是硬切。
  - 用触控板往右滑到底：最后一个胶囊完整清楚，没有被淡掉。
  - 建议很少、放得下时，看起来和以前一样。
  - 点问答条让建议出现，同样检查。
  - 中文和英文各看一次，再看一次 375px 手机宽度。
- **Done when**: 两处横向建议条右边缘都是渐隐，滚到底时最后一个完整可见。
