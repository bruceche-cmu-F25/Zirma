# 006 — 开关只留一套样式

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: LOW
- **Category**: 一致性和变量
- **Estimated scope**: 9 个文件，约 15 行（多数是改 className）

## Problem

同一个开关控件有两份几乎一样的样式，只有缓动不同，打开时底色都是瞬间跳过去的：

```css
/* packages/ui/src/styles.css:741-744 — current（自动任务、待办、首次使用、设置里的"页面"） */
.switch { position: relative; flex: none; width: 38px; height: 22px; border-radius: 11px; background: var(--line); }
.switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px #0003; transition: transform 200ms var(--ease); }
.switch[aria-checked="true"] { background: var(--ok); }
.switch[aria-checked="true"]::after { transform: translateX(16px); }
```

```css
/* packages/ui/src/views/settings/settings.css:83-87 — current（设置的其余各页、笔记文件夹） */
.set-switch { position: relative; flex: none; width: 38px; height: 22px; border-radius: 11px; background: var(--line); }
.set-switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px #0003; transition: transform 200ms ease; }
.set-switch[aria-checked="true"] { background: var(--ok); }
.set-switch[aria-checked="true"]::after { transform: translateX(16px); }
.set-switch:disabled { opacity: .45; cursor: default; }
```

```css
/* packages/ui/src/views/settings/settings.css:215 — current */
.skill-item .set-switch { transform: scale(.85); transform-origin: right center; }
```

`.set-switch` 的使用位置：`views/settings/WebSettings.tsx:318`、`Connectors.tsx:177`、`Devices.tsx:63`、`Devices.tsx:143`、`Devices.tsx:249`、`Accounts.tsx:166`、`WebLockSetting.tsx:48`、`Skills.tsx:149`、`pages/note/NotesFolder.tsx:78`。

还有第三种 `.nt-switch`（`pages/note/tidy.css:34-40`）：它更小（26×16），带文字标签，开的时候是 Zirma 的颜色，用在笔记的工具条里，是一个"只看我的"之类的筛选开关。它和设置开关用途不同，**保留**。

## Target

只留一个 `.switch`。底色的变化也加上过渡，和圆点同步：

```css
/* styles.css:741-744 — target */
.switch { position: relative; flex: none; width: 38px; height: 22px; border-radius: 11px; background: var(--line); transition: background-color 200ms var(--ease); }
.switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px #0003; transition: transform 200ms var(--ease); }
.switch[aria-checked="true"] { background: var(--ok); }
.switch[aria-checked="true"]::after { transform: translateX(16px); }
.switch:disabled { opacity: .45; cursor: default; }
```

`settings.css` 里的 `.set-switch` 四条规则删掉。第 215 行改成 `.skill-item .switch { … }`。9 处 `className="set-switch"` 改成 `className="switch"`。

## Repo conventions to follow

- 多个页面共用的控件放在 `styles.css`（`pages/todo/todos.css` 开头的注释写了这个规矩：共用的留在 `styles.css`）。
- 缓动用 `var(--ease)`。
- 如果方案 004 已经做了，`styles.css` 里 `.switch` 下面会有一行 `@media (prefers-reduced-motion: reduce) { .switch::after { transition: none; } }`，保留它。

## Steps

1. `packages/ui/src/styles.css:741`：在 `.switch { … }` 末尾加上 `transition: background-color 200ms var(--ease);`。
2. 在 `.switch[aria-checked="true"]::after` 那条下面加 `.switch:disabled { opacity: .45; cursor: default; }`。
3. `packages/ui/src/views/settings/settings.css`：删掉第 83–87 行的五条 `.set-switch…` 规则。如果方案 004 在后面加过 `.set-switch` 的减少动态规则，也一起删掉。
4. `settings.css:215`：`.skill-item .set-switch` 改成 `.skill-item .switch`。
5. 在上面列出的 9 个位置，把 `className="set-switch"` 改成 `className="switch"`。改完后 `grep -rn "set-switch" packages/ui/src` 应该什么都不输出。

## Boundaries

- 不要动 `.nt-switch`。
- 不要改开关的尺寸、颜色、`role="switch"` 和 `aria-*`。
- 不要把开关做成 React 组件，本方案只合并样式。
- 如果某个位置对不上，STOP 并报告。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过，`grep -rn "set-switch" packages/ui/src` 无输出。
- **Feel check**: `npm run trial` 加 `npm run dev:ui`：
  - 设置 → 联网、连接器、设备、账户、技能，以及自动任务页：每个开关点一下，圆点滑过去的同时底色渐变成绿色，200ms，两者同步。
  - 技能页的开关依然是缩小的（0.85）。
  - 禁用状态的开关是半透明的。
  - 深色模式下看一次。
- **Done when**: 只有一个 `.switch`，所有开关看起来、动起来都一样。
