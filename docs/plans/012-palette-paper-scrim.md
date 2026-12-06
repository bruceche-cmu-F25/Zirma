# 012 — ⌘K 背后用纸色加模糊，不压一层黑

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: LOW
- **Category**: 视觉一致性
- **Estimated scope**: 1 个文件，2 行

## Problem

所有弹出卡片背后都是"页面本身的颜色 + 模糊"，纸面感保留了下来（`docs/design/style.md`：弹出卡片盖在模糊的页面上）。只有 ⌘K 背后压了一层 25% 的黑，暖白的纸被压成脏灰，深色模式下又几乎看不出来。这还是一个写死的颜色。

```css
/* packages/ui/src/styles.css:266-267 — current */
.palette { position: fixed; inset: 0; z-index: 40; display: flex; align-items: flex-start; justify-content: center; padding-top: 14vh; background: #00000040; }
.pal { width: min(580px, 92vw); overflow: hidden; border-radius: 16px; background: var(--raise); box-shadow: 0 20px 60px #00000040, inset 0 0 0 1px var(--line-soft); }
```

## Target

和事件卡（`.ev-pop`）用同一套背景，卡片阴影也和事件卡一致：

```css
/* styles.css:266-267 — target */
.palette { position: fixed; inset: 0; z-index: 40; display: flex; align-items: flex-start; justify-content: center; padding-top: 14vh; background: var(--scrim); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
.pal { width: min(580px, 92vw); overflow: hidden; border-radius: 16px; background: var(--raise); box-shadow: 0 20px 60px oklch(0 0 0 / .18), inset 0 0 0 1px var(--line-soft); }
```

⌘K **依然不加动画**。它一天要按几十上百次，打开就该立刻出现。

## Repo conventions to follow

- 照着 `styles.css:1045` 的 `.ev-pop`：`background: var(--scrim); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px);`。
- 照着 `styles.css:1046` 的 `.ev-edit`：`box-shadow: 0 20px 60px oklch(0 0 0 / .18), inset 0 0 0 1px var(--line-soft);`。
- `--scrim` 在 `tokens.css:53` 定义：`color-mix(in oklch, var(--bg) 40%, transparent)`。

## Steps

1. `packages/ui/src/styles.css:266`：把 `background: #00000040;` 换成 `background: var(--scrim); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px);`。
2. `styles.css:267`：把 `box-shadow: 0 20px 60px #00000040, …` 里的 `#00000040` 换成 `oklch(0 0 0 / .18)`。

## Boundaries

- 不要给 `.palette` 或 `.pal` 加 `animation` 或 `transition`。
- 不要改 ⌘K 的位置、大小、内容。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过。
- **Feel check**: `npm run trial` 加 `npm run dev:ui`：
  - 在待办页按 ⌘K：背后的页面应该是变淡、变模糊的纸色，和点开一条待办时的背景一样，不是发灰。
  - 深色模式下再按一次：背后是变暗、变模糊的深色页面。
  - 连按 ⌘K 开关几次：每次都是立刻出现、立刻消失，没有过渡。
- **Done when**: ⌘K 的背景和弹出卡片一致，仍然没有动画。
