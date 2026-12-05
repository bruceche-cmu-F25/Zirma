# 002 — 答案卡长出来的幅度和时长减小

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: MEDIUM
- **Category**: 缓动和时长
- **Estimated scope**: 1 个文件，改 2 行

## Problem

「答案卡」是在页面底部的问答条（⌘J 或 `/`）里问 Zirma 一句话后，浮在问答条上方、小尾巴指着形象的那张卡片。卡片顶上一行灰字是你问的话，下面是回答、它做了什么（✓ 开头的几行）、要你决定的按钮，以及取消和"打开 ↗"。代码在 `packages/ui/src/shell/AskBar.tsx:119`（`AskCard`）。

每问一次，它都从 60% 的大小长到 100%，用时 380ms。这是一天会出现几十次的东西，幅度和时长都太大，每次都像在"表演"。另外，卡片用了 `key={run.id}`（`AskBar.tsx:486`），所以每问一个新问题都会重播一次，这一点本身没问题，因为新问题就是新内容。

```css
/* packages/ui/src/shell/ask.css:68 — current（只看末尾两项） */
.ask-card { … transform-origin: 26px calc(100% + 24px); animation: ask-unfurl 380ms var(--ease) both; }
/* packages/ui/src/shell/ask.css:72 — current */
@keyframes ask-unfurl { from { opacity: 0; transform: scale(.6); } }
```

从尾巴的位置（`transform-origin` 指向形象）长出来的方向是对的，要保留。

## Target

```css
/* ask.css:68 — 只改 animation 的时长 */
.ask-card { … transform-origin: 26px calc(100% + 24px); animation: ask-unfurl 220ms var(--ease) both; }
/* ask.css:72 */
@keyframes ask-unfurl { from { opacity: 0; transform: scale(.95); } }
```

- 起始大小 `.95`（规则：从 0.9–0.97 开始，绝不从 0 开始）。
- 时长 220ms（规则：界面动画不超过 300ms，弹出卡片 200–250ms）。
- 缓动沿用 `--ease` = `cubic-bezier(.23, 1, .32, 1)`，快起慢停。

## Repo conventions to follow

- 缓动用 `var(--ease)`，在 `packages/ui/src/styles.css:18` 定义，不要手写 cubic-bezier。
- 照着做的例子：日程的小卡 `packages/ui/src/pages/calendar/calendar.css:19-20`，`transform-origin` 指向触发点，`animation: cal-card 160ms var(--ease) both`，`@keyframes cal-card { from { opacity: 0; transform: scale(.96); } }`。

## Steps

1. `packages/ui/src/shell/ask.css:68`：把 `animation: ask-unfurl 380ms var(--ease) both;` 改成 `animation: ask-unfurl 220ms var(--ease) both;`。这一行别的内容都不动。
2. `packages/ui/src/shell/ask.css:72`：把 `transform: scale(.6)` 改成 `transform: scale(.95)`。
3. 手机上的 `transform-origin`（`ask.css:107`）不用改。

## Boundaries

- 只改这两个值。不要动 `transform-origin`、尾巴（`.ask-card::after`）、卡片里的内容和 `AskBar.tsx`。
- 不要给卡片加关闭动画（现在关闭时直接消失，这个不在本方案里）。
- 如果代码和上面贴的不一样，STOP 并报告。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过。
- **Feel check**: 需要一个能回答的节点（trial 世界里配好模型，或者用 `scripts/eval` 的假模型）。在问答条里连续问三句：
  - 卡片应该是轻轻"冒"出来，而不是从一个小点弹大。
  - 用 DevTools 的 Animations 面板把速度调到 10%，确认缩放的中心在左下角尾巴那里，不在卡片中心。
  - 手机宽度（375px）下看一次，尾巴在右下，卡片从右下角长出来。
  - 打开「减少动态效果」（Rendering 面板），卡片直接出现。
- **Done when**: 卡片入场是 220ms、从 0.95 开始，方向不变，测试通过。
