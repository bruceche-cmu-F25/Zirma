# 005 — 缓动曲线只定义一次

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: LOW
- **Category**: 一致性和变量
- **Estimated scope**: 7 个文件，约 25 处替换，行为不变

## Problem

项目只定义了一条缓动 `--ease`（`docs/design/style.md` §9：「一条缓动」），但同一条曲线又在 9 个地方手抄了一遍。`presence.css` 还给它另起了一个名字 `--out`。另外两条曲线也是到处手抄：一条"先慢后快"，用在形象往下沉（像受重力）；一条"回弹"，用在形象的弹跳。以后要调整曲线，得改十几处，很容易漏改。

```css
/* packages/ui/src/styles.css:18 — current：唯一的定义，但只有主窗口能用 */
--ease: cubic-bezier(.23, 1, .32, 1);
/* packages/ui/src/presence/presence.css:10 — current：同一条曲线的别名 */
--out: cubic-bezier(.23, 1, .32, 1);
/* packages/ui/src/speech/speech.css:6 — current：回弹的局部变量 */
--spring: cubic-bezier(.34, 1.56, .64, 1);
```

`--ease` 定义在 `styles.css` 里，可 Mac App 的形象窗口（`presence.html` → `presence/presence.css`）不加载 `styles.css`，只加载 `tokens.css`，所以那边才另起了 `--out`。

所有手抄的位置：

| 文件:行 | 现在写的 | 是什么 |
|---|---|---|
| `styles.css:155` | `cubic-bezier(.23, 1, .32, 1)` | 侧栏切换 |
| `styles.css:1099` | `cubic-bezier(.23, 1, .32, 1)` | 角落小 Zirma 升起 |
| `styles.css:1101` | `cubic-bezier(.55, 0, .75, .2)` | 角落小 Zirma 沉下去（角色动作，保留这条曲线） |
| `styles.css:1106` | `cubic-bezier(.55, 0, .75, .2)` | 小 Zirma 回到问答条上方（角色动作） |
| `shell/side-tree.css:7` | `cubic-bezier(.23, 1, .32, 1)` | 树的小箭头 |
| `markdown/morning-brief.css:116` | `cubic-bezier(.23, 1, .32, 1)` | 早报邮件行底色 |
| `pages/note/notes.css:278` | `cubic-bezier(.23, 1, .32, 1)` | 笔记里跳到的那段闪一下 |
| `presence/presence.css:26` | `cubic-bezier(.34, 1.56, .64, 1)` | 形象被拖动、放下 |
| `presence/presence.css:31,32,39,42,49,75` | `var(--out)` | 形象落地、悬停、升起、提示 |
| `presence/presence.css:42` | `cubic-bezier(.34, 1.56, .64, 1)` | 形象说话时变大 |
| `presence/presence.css:50` | `cubic-bezier(.55, 0, .75, .2)` | 形象沉到屏幕外 |
| `speech/speech.css:11` | `var(--spring)` | 说话卡长出来 |
| `speech/speech.css:73` | `cubic-bezier(.34, 1.56, .64, 1)` | 说话时形象变大 |
| `speech/speech.css:77-79` | `cubic-bezier(.23, 1, .32, 1)` | 形象跳一下、点头 |

## Target

三条曲线放进 `tokens.css`。主窗口、形象窗口和原型都加载这个文件：

```css
/* packages/ui/src/tokens.css — 新加，放在 "── Inputs ──" 那一节前面 */
/* ── Motion ── docs/design/style.md §9. One curve for the UI; the other two are the figure's, a body with weight. */
:root {
  --ease: cubic-bezier(.23, 1, .32, 1);          /* fast out, slow stop: everything that enters, leaves or changes */
  --ease-fall: cubic-bezier(.55, 0, .75, .2);    /* the figure sinking away, as if by weight; never on UI */
  --ease-spring: cubic-bezier(.34, 1.56, .64, 1); /* the figure's bounce: a hop, a grow; never on UI */
}
```

然后把上表里每一处都换成对应的 `var(--ease)`、`var(--ease-fall)`、`var(--ease-spring)`。替换后动画的样子和现在完全一样。

**不替换的**（是有意为之的不同曲线）：
- `wave.css:12` `--wave-ease: cubic-bezier(.16, .84, .3, 1)`：换明暗时的波纹，很少发生，有自己的曲线。
- `pages/mail/mail.css:163` `cubic-bezier(.4, 0, .2, 1)`：草稿占位线的无限循环，循环用两头都缓的曲线是对的。
- `speech/speech.css:22` 说话卡收起：由方案 007 单独改，本方案不碰这一行。

**时长不做成变量。** `style.md` §9 已经给了时长的分档（悬停和按下 150–200ms、弹出卡片 160ms、形象 400–600ms）。时长散在几十个地方，统一替换的改动很大，却不会改变任何行为，不值得。

## Repo conventions to follow

- `tokens.css` 顶部的注释用英文说明每组变量是什么，照着 `── Inputs ──` 那节的写法。
- 注释开头那句 `Zirma colour tokens:` 改成 `Zirma tokens (colour and motion):`。

## Steps

1. `packages/ui/src/tokens.css`：在 `/* ── Inputs ── */` 那一行前面加上 Target 里的 `── Motion ──` 一节。把第 2 行注释里的 `Zirma colour tokens:` 改成 `Zirma tokens (colour and motion):`。
2. `packages/ui/src/styles.css:18`：删掉 `--ease: cubic-bezier(.23, 1, .32, 1);` 这一行。`styles.css:5` 已经 `@import "./tokens.css"`，所以 `--ease` 仍然可用。
3. 按上表把 `styles.css`、`shell/side-tree.css`、`markdown/morning-brief.css`、`pages/note/notes.css` 里的手抄曲线换成变量：`.23, 1, .32, 1` 换成 `var(--ease)`，`.55, 0, .75, .2` 换成 `var(--ease-fall)`。
4. `packages/ui/src/presence/presence.css`：删掉第 10 行 `--out: …;`。把文件里所有 `var(--out)` 换成 `var(--ease)`，`cubic-bezier(.34, 1.56, .64, 1)` 换成 `var(--ease-spring)`，`cubic-bezier(.55, 0, .75, .2)` 换成 `var(--ease-fall)`。
5. `packages/ui/src/speech/speech.css`：删掉第 6 行 `--spring: …;`。第 11 行 `var(--spring)` 换成 `var(--ease-spring)`，第 73 行的回弹曲线换成 `var(--ease-spring)`，第 77–79 行的 `cubic-bezier(.23, 1, .32, 1)` 换成 `var(--ease)`。第 22 行不动。
6. 检查：`grep -rn "cubic-bezier" packages/ui/src --include='*.css'` 应该只剩 `tokens.css` 里的三条、`wave.css:12`、`mail.css:163`，以及 `speech.css:22`（如果方案 007 还没做）。

## Boundaries

- 只替换曲线，不改任何时长、关键帧、`transform-origin`。
- 不动 `wave.css` 和 `mail.css:163`。
- 不动 `prototype/` 下的文件，原型通过 `prototype/tokens.css` 链接到 `tokens.css`，会自动拿到新变量。
- 如果某一行和上表对不上，STOP 并报告。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过。跑一遍第 6 步的 grep。
- **Feel check**: 这是纯重构，动画应该和以前一模一样：
  - 打开、离开笔记页（侧栏切换），展开、收起树节点：和以前一样。
  - Mac 形象窗口：跑 `npm run dev:ui` 后打开 http://127.0.0.1:5173/presence.html?demo，拖动形象再松手，应该有落地的弹跳。在 DevTools 里检查 `.figure` 的 computed `transition-timing-function`，应该是具体的 cubic-bezier 数值，不是空的。如果变量没解析出来，这里会退回成 `ease`，那就说明 `tokens.css` 没加载到。
- **Done when**: 全仓库的 CSS 里，这三条曲线只在 `tokens.css` 定义各一次，动画行为不变。
