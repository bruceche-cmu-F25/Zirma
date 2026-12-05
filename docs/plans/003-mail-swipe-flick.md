# 003 — 手机上快速一甩也能归档邮件

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: MEDIUM
- **Category**: 可打断性（手势）
- **Estimated scope**: 3 个文件，约 40 行（含测试）

## Problem

手机上左滑一行邮件可以归档。现在松手时只看滑了多远：要滑过行宽的 40% 才归档。人在手机上习惯快速一甩，一甩往往只滑 60–100px（行宽约 350px，不到 40%），结果邮件弹了回去，得再滑一次。

```ts
/* packages/ui/src/swipe.ts:14-15 — current */
/** How much of a row's width a swipe has to cover before letting go archives it. */
export const ROW_SHARE = 0.4;
```

```ts
/* packages/ui/src/swipe.ts:150 — current：拖动时记下的东西，没有时间 */
const drag = useRef<{ id: number; x: number; y: number; width: number; axis: "x" | "y" | null } | null>(null);
```

```ts
/* packages/ui/src/swipe.ts:163-184 — current */
onPointerMove(event) {
  const now = drag.current;
  if (!now || now.id !== event.pointerId) return;
  const dx = event.clientX - now.x, dy = event.clientY - now.y;
  now.axis ??= axisOf(dx, dy);
  if (now.axis === "y") { drag.current = null; setOffset(0); return; }
  if (now.axis !== "x") return;
  if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
  swiped.current = true;
  // Rightwards it only gives a little, to show it does not go that way.
  setOffset(dx < 0 ? dx : dx / 6);
},
onPointerUp(event) {
  const now = drag.current;
  drag.current = null;
  if (!now || now.id !== event.pointerId || now.axis !== "x") { setOffset(0); return; }
  if (now.x - event.clientX >= now.width * ROW_SHARE) {
    setGone(true);
    setOffset(-now.width);
    act();
  } else setOffset(0);
},
```

松手后行的回弹和滑走用的是浏览器自带的 `ease`，偏软：

```css
/* packages/ui/src/pages/mail/mail.css:64 — current（末尾） */
.mail-list-entry[data-swipe] > .mail-list-face { … transition: transform .2s ease; }
```

## Target

松手时满足下面任意一条就归档：

1. 滑过行宽的 40%（和现在一样）；或者
2. 已经往左滑了至少 48px，**并且**松手前最后 100ms 里往左的速度不低于 0.5 px/ms。

第 2 条只看松手前那一小段的速度，不看整个手势的平均速度。所以慢慢拖了 100px 又停住再松手，不会被当成一甩。

关于取值：常见的抽屉手势用"整段平均速度 > 0.11 px/ms"就关闭。但归档邮件比关抽屉代价高，慢慢拖一段也可能只是想看看，所以这里用**松手前的瞬时速度**加上 48px 的最小距离。0.5 px/ms 大约等于 100ms 甩出 50px，是一次明确的甩动。这两个数要在真机上感受一下，见 Verification。

松手后的过渡改用项目的缓动：`transition: transform 200ms var(--ease)`。

## Repo conventions to follow

- 手势的常量和纯函数都放在 `swipe.ts` 顶部，带一行英文注释说明它是什么（照着 `EDGE`、`SLOP`、`TURN`、`ROW_SHARE` 写）。
- 纯函数单独导出，在 `packages/ui/test/swipe.test.ts` 里用 `node:test` 和 `assert/strict` 测，照着里面的 `axisOf` 测试写。
- 缓动用 `var(--ease)`，在 `packages/ui/src/styles.css:18` 定义。

## Steps

1. 在 `packages/ui/src/swipe.ts` 里 `ROW_SHARE` 下面加：
   ```ts
   /** A quicker way to archive: a flick at least FLICK_MIN pixels long, moving leftwards at FLICK_SPEED pixels a
    * millisecond or more over its last FLICK_WINDOW milliseconds, archives short of ROW_SHARE. */
   export const FLICK_MIN = 48;
   export const FLICK_SPEED = 0.5;
   export const FLICK_WINDOW = 100;

   /** Whether letting go of a row swiped `distance` pixels leftwards, on a row `width` wide, moving leftwards at
    * `speed` pixels a millisecond as it was let go, acts on it. */
   export function releases(distance: number, width: number, speed: number): boolean {
     return distance >= width * ROW_SHARE || (distance >= FLICK_MIN && speed >= FLICK_SPEED);
   }
   ```
2. 在 `useRowSwipe` 里，把 `drag` 的类型加一个 `trail: Array<{ x: number; t: number }>`（第 150 行）。`onPointerDown`（第 161 行）建 `drag.current` 时加 `trail: [{ x: event.clientX, t: event.timeStamp }]`。
3. 在 `onPointerMove` 里，`setOffset(...)` 那一行之前加：
   ```ts
   now.trail.push({ x: event.clientX, t: event.timeStamp });
   while (now.trail.length > 2 && event.timeStamp - now.trail[0].t > FLICK_WINDOW) now.trail.shift();
   ```
4. 把 `onPointerUp` 里的判断（第 179 行）
   ```ts
   if (now.x - event.clientX >= now.width * ROW_SHARE) {
   ```
   改成
   ```ts
   const first = now.trail[0];
   const speed = first ? (first.x - event.clientX) / Math.max(1, event.timeStamp - first.t) : 0;
   if (releases(now.x - event.clientX, now.width, speed)) {
   ```
   `if` 里面的内容不动。
5. 第 155 行的 `armed`（滑够了，底色变深）保持只看距离，不要改，它只是拖动时的提示。
6. `packages/ui/src/pages/mail/mail.css:64`：把 `transition: transform .2s ease;` 改成 `transition: transform 200ms var(--ease);`。
7. 在 `packages/ui/test/swipe.test.ts` 加一条测试，`import` 里加上 `releases`：
   ```ts
   test("a row is archived when swiped far enough, or flicked: short of that, a quick flick counts and a slow drag does not", () => {
     assert.equal(releases(140, 350, 0), true, "40% of the row");
     assert.equal(releases(80, 350, 0.9), true, "a flick");
     assert.equal(releases(80, 350, 0.2), false, "dragged slowly and let go");
     assert.equal(releases(30, 350, 2), false, "too short to be meant");
   });
   ```

## Boundaries

- 不要改页面边缘滑动翻页（`useEdgeSwipe`、`TURN`）。
- 不要改向右滑时那点阻尼（`dx / 6`）。
- 不要改 `.mail-list-entry` 收起的 `grid-template-rows` 过渡（第 63 行）。
- 不要加依赖。
- 如果代码和上面贴的不一样，STOP 并报告。

## Verification

- **Mechanical**: `npm test`（包括新加的 `swipe.test.ts` 测试）和 `npm run typecheck` 都通过。
- **Feel check**: 这个只能在真机上判断，鼠标和桌面模拟都不算数。按 `docs/research/remote-access.md` 的方法用 iPhone 打开 trial 节点的邮件页（要有几封测试邮件），然后：
  - 快速往左一甩，大约滑出一个指头宽：应该归档，行继续往左滑走，然后收起。
  - 慢慢拖到三分之一左右再松手：应该弹回来。
  - 拖到一半停住，停一下再松手：应该归档（距离够了）。
  - 上下滚动列表时，不应该误触发归档。
  - 如果甩了还是弹回，或者轻轻一碰就归档了，把 `FLICK_SPEED` 和 `FLICK_MIN` 的实际感受写进 PR，不要自己去调别的值。
- **Done when**: 测试通过，真机上快速一甩能归档，慢拖松手会弹回。
