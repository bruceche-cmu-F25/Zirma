# 001 — 进通知页时不再整页上浮

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: MEDIUM
- **Category**: 用途和频率
- **Estimated scope**: 1 个文件，删 7 行

## Problem

每次切到「通知」页，列表、阅读区、筛选条和空状态都会上浮 6px 并淡入，用时 460ms。别的页面切换时都不动，只有这一页每次都动。通知页一天要进很多次，这个动画没有说明任何事，只会让人每次多等半秒。460ms 也超过了界面动画 300ms 的上限。

```css
/* packages/ui/src/styles.css:584 — current */
@keyframes inbox-appear {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}
@media (prefers-reduced-motion: no-preference) {
  .inbox-entry-center, .inbox-entry-body, .inbox > .chips, .inbox > .split { animation: inbox-appear 460ms ease-out both; }
}
```

这些元素在 `packages/ui/src/views/inbox/Inbox.tsx:244-266` 渲染。整个 `<section className="inbox">` 每次进页面都会重新挂载，所以动画每次都会从头播放。

## Target

通知页和别的页一样，切进来时直接出现，没有入场动画：

```css
/* target：上面 7 行整段删掉，什么都不加 */
```

## Repo conventions to follow

- `docs/design/style.md` §9 规定：换页不动。面板也只在当前页打开时才有动画。
- 别的页面（待办 `pages/todo/todos.css`、日历 `pages/calendar/calendar.css`）的根元素都没有入场动画，照着它们做。

## Steps

1. 打开 `packages/ui/src/styles.css`，删掉第 584–590 行，也就是上面贴出的 `@keyframes inbox-appear { … }` 和它下面的 `@media (prefers-reduced-motion: no-preference) { … }`，一共 7 行。
2. 在 `packages/ui/src` 下搜 `inbox-appear`，确认没有别的地方再用它。如果还有，STOP 并报告。

## Boundaries

- 不要动 `Inbox.tsx` 的结构。
- 不要动通知页里别的过渡效果，比如列表项悬停时的颜色变化。
- 不要给别的页面加入场动画。
- 如果第 584 行附近的代码和上面贴的不一样（代码在这个提交之后变过），STOP 并报告，不要自己发挥。

## Verification

- **Mechanical**: 在仓库根目录跑 `npm run typecheck` 和 `npm test`，都要通过。`grep -rn "inbox-appear" packages/ui/src` 应该什么都不输出。
- **Feel check**: `npm run trial` 加 `npm run dev:ui`，打开 http://127.0.0.1:5173：
  - 从「今天」切到「通知」，再切回去，来回几次。通知页的内容应该和别的页一样直接出现，没有往上漂。
  - 通知为空（显示形象和"没有等你的事"）和有通知两种情况都要看。
- **Done when**: 进通知页时没有任何位移或淡入，测试和类型检查都通过。
