# 008 — 下拉框打开时从触发处轻轻出来

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: LOW
- **Category**: 物理感和起点 / 一致性
- **Estimated scope**: 2 个文件，约 10 行

## Problem

浮在页面上的小菜单，有的有入场动画，有的没有：

- 右上角齿轮菜单：有。从右上角缩放出来，160ms（`styles.css:115-118`）。
- 日程的小卡：有。从触发处缩放出来，160ms（`pages/calendar/calendar.css:19-20`）。
- 我们自己的下拉框 `Select`（设置、待办领域、笔记排序等几十处）：**没有**，直接出现。

```css
/* packages/ui/src/styles.css:495-499 — current */
.choice-menu {
  position: fixed; z-index: 60; width: max-content; max-width: min(22rem, calc(100vw - 16px));
  overflow-y: auto; overscroll-behavior: contain; padding: 5px; border: 1px solid var(--line); border-radius: 13px;
  color: var(--copy); background: var(--raise); box-shadow: var(--shadow);
}
```

下拉框由 JS 放在触发按钮的下方或上方，哪边空间多放哪边：

```ts
/* packages/ui/src/shell/Select.tsx:77-80 — current */
const box = popup.getBoundingClientRect();
const roomBelow = below >= Math.min(box.height, 200);
popup.style.top = `${roomBelow || below >= above ? anchor.bottom + gap : anchor.top - gap - box.height}px`;
popup.style.left = `${Math.max(inset, Math.min(anchor.left, window.innerWidth - box.width - inset))}px`;
```

这里要注意一点：`getBoundingClientRect()` 量到的是变换**之后**的大小。加了缩放入场后，打开那一刻量到的高度会小 4%，放在上方时菜单会往下偏几像素、压到按钮上。所以量尺寸要改用不受 transform 影响的 `offsetWidth` / `offsetHeight`。

**选中文字后弹出的工具条**（`conversation/SelectionActions.tsx:142`、`conversation/selection-actions.css`）**有意不加**动画：它每选一次字就出现一次，还带 `key={excerpt.text}`，调整选区时会反复重新挂载。出现频率高的东西不动，和 ⌘K 不加动画是同一个道理。

## Target

```css
/* styles.css — .choice-menu 加两项，并加关键帧 */
.choice-menu {
  …（原有的不变）
  transform-origin: top left; animation: choice-in 150ms var(--ease);
}
.choice-menu[data-side="above"] { transform-origin: bottom left; }
@keyframes choice-in { from { opacity: 0; transform: scale(.97); } }
@media (prefers-reduced-motion: reduce) { .choice-menu { animation: none; } }
```

- 150ms，从 0.97 开始（下拉框 150–250ms，起始 0.9–0.97）。
- 起点在触发按钮那一边：放在下方时从左上角出来，放在上方时从左下角出来。
- 只做入场。关闭时直接消失，和齿轮菜单一样。

```ts
/* Select.tsx:77-80 — target */
const box = { width: popup.offsetWidth, height: popup.offsetHeight };
const roomBelow = below >= Math.min(box.height, 200);
const under = roomBelow || below >= above;
popup.dataset.side = under ? "below" : "above";
popup.style.top = `${under ? anchor.bottom + gap : anchor.top - gap - box.height}px`;
popup.style.left = `${Math.max(inset, Math.min(anchor.left, window.innerWidth - box.width - inset))}px`;
```

## Repo conventions to follow

- 照着齿轮菜单写：`styles.css:116-118`
  `transform-origin: top right; animation: top-menu-in .16s var(--ease); }`
  `@keyframes top-menu-in { from { opacity: 0; transform: scale(.96) translateY(-4px); } }`
  `@media (prefers-reduced-motion: reduce) { .top-menu-card { animation: none; } }`
- 关键帧只写 `from`，`to` 就是元素本来的样子。

## Steps

1. `packages/ui/src/styles.css`：在 `.choice-menu { … }` 规则（第 495–499 行）的最后一行 `color: var(--copy); background: var(--raise); box-shadow: var(--shadow);` 后面、`}` 前面加一行 `transform-origin: top left; animation: choice-in 150ms var(--ease);`。
2. 紧接着这条规则后面加三行：
   ```css
   .choice-menu[data-side="above"] { transform-origin: bottom left; }
   @keyframes choice-in { from { opacity: 0; transform: scale(.97); } }
   @media (prefers-reduced-motion: reduce) { .choice-menu { animation: none; } }
   ```
3. `packages/ui/src/shell/Select.tsx:77-80`：换成 Target 里的写法。
4. 不改 `SelectionActions`。

## Boundaries

- 不要给选中文字的工具条、⌘K、问答条下面的建议列表加动画。
- 不要改 Select 的键盘行为、搜索和定位逻辑，只改上面那几行。
- 如果代码和上面贴的不一样，STOP 并报告。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过。
- **Feel check**: `npm run trial` 加 `npm run dev:ui`：
  - 打开一个在窗口上半部分的下拉框（比如设置里的）：菜单在下方，从按钮的左上角轻轻出来。
  - 把窗口高度缩到 500px 左右，打开一个靠近窗口底部的下拉框，让菜单放到上方：它应该从左下角出来，**底边离按钮上沿正好 5px，不压住按钮**。这一条验证的是 `offsetHeight` 的改动。
  - Animations 面板调到 10%：起点对，没有从中心冒出来。
  - 用键盘打开（聚焦后按空格或回车）：动画一样，键盘选择不受影响。
  - 减少动态效果下直接出现。
- **Done when**: 所有下拉框都从触发处 150ms 出来，放在上方的菜单位置准确。
