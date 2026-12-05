# 004 — 「减少动态效果」下保留淡入淡出，只去掉移动

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: MEDIUM
- **Category**: 无障碍
- **Estimated scope**: 3 个文件，约 10 行

## Problem

系统打开「减少动态效果」时，`styles.css` 末尾有一条全局规则，强制关掉所有元素的所有动画和过渡：

```css
/* packages/ui/src/styles.css:687-689 — current */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; }
}
```

后果有三个：

1. 侧栏切换（笔记页的目录滑进来、页面列表滑出去）专门给这种情况写了 120ms 的淡入淡出。它被上面的 `!important` 盖掉了，永远不会生效：
   ```css
   /* packages/ui/src/styles.css:167-170 — current，被全局规则盖掉的那段 */
   @media (prefers-reduced-motion: reduce) {
     .side-view, .side-views[data-swap] .side-nav, .side-page { transform: none; transition: opacity 120ms ease, visibility 0s linear 120ms; }
     .side-views[data-swap] .side-page, .side-views:not([data-swap]) .side-nav { transition: opacity 120ms ease, visibility 0s linear 0s; }
   }
   ```
2. 悬停、选中时的颜色渐变也一起没了。颜色变化不是"动态"，减少动态效果的用户不需要去掉它。
3. 以后任何组件想给这类用户留一个淡入，都做不到，因为全局规则带着 `!important`。

「减少动态效果」的意思是动得更少、更轻，不是完全不动：去掉位移，保留透明度和颜色的变化。

## Target

全局规则只停 `animation`（关键帧动画：循环、入场、弹跳，大多带位移，和 `docs/design/style.md` §9「所有循环和打字动画停掉」一致），不再碰 `transition`：

```css
/* styles.css:687 — target */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; }
}
```

全仓库用 `transition` 做位移的地方只有下面这些（`presence/`、`speech/` 和面板已经各自处理过）。逐个给它们补上自己的规则：

| 位置 | 动的是什么 | 减少动态时 |
|---|---|---|
| `styles.css:742` `.switch::after` | 开关圆点滑 16px | 不滑，直接到位 |
| `views/settings/settings.css:84` `.set-switch::after` | 同上 | 不滑 |
| `pages/note/tidy.css:37` `.nt-switch i::after` | 同上 | 已经处理过（`tidy.css:40`），不用动 |
| `pages/mail/mail.css:63-64` 邮件行滑走、收起 | 行滑出、高度收起 | 不滑，直接收起 |
| `styles.css:768`、`styles.css:1306`、`views/today/today.css:82`、`shell/side-tree.css:7` | 12–14px 的小箭头转 90°/180° | 保留，原地小角度旋转不算位移 |
| `styles.css:153-170` 侧栏切换 | 已有专门写的规则 | 现在终于能生效，不用动 |

## Repo conventions to follow

- 每个组件在自己的样式旁边写自己的 `@media (prefers-reduced-motion: reduce)`，照着 `pages/note/tidy.css:40` 写：
  `@media (prefers-reduced-motion: reduce) { .nt-switch i, .nt-switch i::after { transition: none; } }`

## Steps

1. `packages/ui/src/styles.css:688`：把
   `*, *::before, *::after { animation: none !important; transition: none !important; }`
   改成
   `*, *::before, *::after { animation: none !important; }`
2. `packages/ui/src/styles.css`：在 `.switch[aria-checked="true"]::after { … }`（第 744 行）下面加一行：
   `@media (prefers-reduced-motion: reduce) { .switch::after { transition: none; } }`
3. `packages/ui/src/views/settings/settings.css`：在 `.set-switch:disabled { … }`（第 87 行）下面加一行：
   `@media (prefers-reduced-motion: reduce) { .set-switch::after { transition: none; } }`
   如果方案 006（合并开关）已经做了，`.set-switch` 已经不存在，跳过这一步。
4. `packages/ui/src/pages/mail/mail.css`：在 `.mail-list-entry[data-gone] { … }`（第 66 行）下面加：
   `@media (prefers-reduced-motion: reduce) { .mail-list-entry[data-swipe], .mail-list-entry[data-swipe] > .mail-list-face { transition: none; } }`

## Boundaries

- 不要动 `presence/presence.css:66-68`、`speech/speech.css:91-93`、`styles.css:1111`，它们管的是形象，已经各自处理好了。
- 不要动面板的 `.workspace[data-moving]` 规则（`styles.css:83-86`），它也已经处理好了。
- 不要把 `animation: none !important` 去掉或改弱：关键帧动画在这种情况下就该全停。
- 如果代码和上面贴的不一样，STOP 并报告。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过。用 `grep -n "transition: none !important" packages/ui/src/styles.css` 检查，应该什么都不输出。
- **Feel check**: 在 DevTools 的 Rendering 面板里把 `prefers-reduced-motion` 设成 `reduce`：
  - 打开「笔记」页再离开：侧栏的两个列表应该是 120ms 的淡入淡出，不滑动。
  - 悬停侧栏条目、按钮：背景色应该有渐变（不再是一下子跳过去）。
  - 点设置里的开关：圆点直接到位，不滑。
  - 打开 Zirma 面板：直接出现，不滑（这个原来就是这样，确认没被改坏）。
  - 把设置改回 `no-preference`，以上都恢复原来的动画。
- **Done when**: 减少动态效果下没有任何东西在位移，但淡入淡出和颜色渐变还在；测试通过。
