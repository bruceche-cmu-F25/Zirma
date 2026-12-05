# 014 — 蓝色和 Zirma 的靛蓝分开（先出原型，由维护者选）

- **Status**: 原型已做（`prototype/page-colours.html`），等维护者选定
- **Commit**: d807af3
- **Severity**: LOW
- **Category**: 视觉语义
- **Estimated scope**: 第一步是 1 个原型文件；选定后改 1–2 行代码，再更新文档

## Problem

页面识别色的用途是一眼认出是哪一页（`docs/design/style.md` §2.3）。可现在「今天」「对话」用的是 Zirma 色，「待办」用的是领域蓝，三者在侧栏和手机底栏里几乎是同一个颜色：

```css
/* packages/ui/src/tokens.css:18-21 — current：各主题里 Zirma 的色相 --ah */
:root, [data-theme] { --h: 75; --c: .009; --ah: 268; --ac: .15; }            /* 纸 paper (default) */
[data-theme="graphite"] { --h: 265; --c: .004; --ah: 286; --ac: .17; }        /* 石 graphite */
[data-theme="mist"] { --h: 245; --c: .007; --ah: 252; --ac: .18; }            /* 雾 mist */
[data-theme="night"] { --h: 268; --c: .014; --ah: 274; --ac: .13; }           /* 夜 night */
/* tokens.css:115 — current：领域蓝 */
[data-k="blue"]   { --k: 250; --k-sl: .60; --k-sd: .62; }
```

- 纸主题：蓝 250 和 Zirma 268 只差 18°，饱和度也接近。
- 雾主题：蓝 250 和 Zirma 252 只差 2°，基本就是同一个颜色。

后果：

1. 页面识别色在这几页失效了。
2. 「蓝 = 工作」领域的待办圆圈看起来像"Zirma 做的"，而 Zirma 色本来专门表示"Zirma 的东西"（`style.md` §1：「一个靛蓝的 Alfred」）。

顺带一个相关问题：「笔记」页的图标是琥珀色（`pages/note/page.tsx:12` `k: "warm"`），但 `style.md:35` 规定「琥珀只表示「等你」」。它也不在 `style.md` §2.3 的页面颜色表里。

`style.md` 里写的是已经定下的配色，改它需要维护者点头。所以本方案**先做原型让他选**，不直接改。

## Target

### 第一步：原型 `prototype/page-colours.html`

一个不需要构建的静态页面，链接 `tokens.css`，用假数据画出：

- 左边：桌面侧栏的页面列表（今天、通知、日程、待办、邮件、链接、笔记、自动任务、对话、开发、设置），图标按各页的 `k` 上色。
- 中间：手机底栏（菜单、今天、通知、日程、待办、对话、Zirma 圆钮）。
- 右边：待办列表里 5 个不同领域的圆圈（蓝、绿、紫、橙、青），外加一行 Zirma 色的"Zirma 做的"回执，以及日历一周里蓝块和紫块挨着的样子。

顶部一条切换栏：

- 蓝的色相：`250`（现在）/ `238` / `228`
- 笔记图标：`warm`（现在）/ `orange` / `teal` / `yellow`
- 主题：纸 / 石 / 雾 / 夜
- 浅色 / 深色

切换只改 CSS 变量：在根元素上覆盖 `[data-k="blue"] { --k: … }`，并给笔记行设 `data-k`。

页面底部用一个小表列出当前选择下，蓝与绿（142）、粉（355）、紫（300）、Zirma（当前主题的 `--ah`）之间的 OKLab 色差 ΔE×100（正常视力）。OKLCH 换算成 OKLab：`a = C·cos(h)`、`b = C·sin(h)`，ΔE 是 (L, a, b) 的欧氏距离，在页面脚本里直接算，不用加依赖。合格线沿用 `docs/research/visual-style.md` §3.5：相邻两色正常视力 ≥ 15，色弱模拟 ≥ 8。色弱模拟请在 Chrome DevTools → Rendering → Emulate vision deficiencies 里用 deuteranopia 和 protanopia 目测。

### 第二步：维护者选定以后

- `tokens.css:115`：把 `--k: 250` 改成选定的色相。
- 如果笔记的图标颜色也换了：`pages/note/page.tsx:12` 的 `k: "warm"` 改成选定的颜色。
- `docs/design/style.md` §2.3 的页面颜色表补上「今天」「对话」「笔记」三行。
- `docs/research/visual-style.md` §3.5 的校验表更新为新的数值。

## Repo conventions to follow

- 原型的写法照着 `prototype/brief.html`：文件开头一段英文注释，说明这是什么、有哪几个版本；`<html lang="zh-CN" data-theme="paper">`；不需要构建，用假数据，不发送任何东西；顶部一条切换栏。
- 原型链接 `prototype/tokens.css`，它会指向 `packages/ui/src/tokens.css`。
- 不用 emoji，图标用线条 SVG。

## Steps

1. 写 `prototype/page-colours.html`（见上）。
2. 用 `npm run prototype` 打开 http://127.0.0.1:4173/page-colours.html，在四个主题 × 浅深色下都看一遍，确认切换都生效、没有叠字。
3. **STOP**：把原型交给维护者，等维护者选好蓝的色相和笔记的颜色。
4. 收到选择后，按"第二步"改代码和文档。

## Boundaries

- 第 3 步之前不要改 `tokens.css`、`page.tsx` 和 `style.md`。
- 不要改 Zirma 色（`--ah`）。它是品牌色，已经定了。
- 不要改其他六个领域色，也不要改领域色的顺序。
- 不要加依赖。

## Verification

- **Mechanical**（第二步之后）：`npm run typecheck` 和 `npm test` 都通过。
- **Feel check**（第二步之后）：`npm run trial` 加 `npm run dev:ui`：
  - 侧栏：今天、对话（Zirma 色）和待办（新的蓝）一眼能分开，在纸和雾两个主题下都要看。
  - 手机底栏（375px）同样检查。
  - 日历的周视图：蓝块和紫块挨着时仍能分开（各自也写着名字）。
  - 深色模式再看一遍。
- **Done when**: 维护者选定；新的蓝在所有主题下都和 Zirma 色明显不同；文档里的颜色表和校验表都更新了。
