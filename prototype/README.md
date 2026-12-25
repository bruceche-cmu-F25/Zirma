# 原型和草图

`npm run prototype`，然后打开 http://127.0.0.1:4173/<文件名>。每个文件自己就能开，不依赖别的页面。

## 什么时候删

- **现在这套样子的视觉设计稿一直留着**：形象、字标、配色、底纹、版式的对比，记着样子是怎么定下来的，都在下面的「视觉」里。早期没选上的形象样稿（Sky、点阵球、领结、swarm 和没定的配色 `style-report.html`，原来在 `archive/design/`）不留，在标签 `archive/2026-12-19` 里。
- **功能原型跟着它的设计文档走**：文档还是草案，或者批准了还在做，原型就留着；文档做完、或者被取代的那个 PR，顺手把只为它画的原型删掉。
- 删掉不会丢，它还在 git 历史里。2026-12-19 删掉的那一批功能原型（19 份，比如 `notes.html`、`today.html`、`todos.html`、`inbox.html`）在标签 `archive/2026-12-19` 里。看其中一份：`git show archive/2026-12-19:prototype/<文件名> > /tmp/<文件名>`，再用浏览器打开。设计文档和代码注释里提到、这里已经没有的原型，都按原名在那个标签里。
- `tokens.css`、`figure.js`、`favicon*` 是指向 App 的链接，所以原型和 App 用的是同一份。

## 视觉

| 文件 | 画的是 | 定在哪 |
| --- | --- | --- |
| [tesseract.html](tesseract.html)、[tesseract-moves.html](tesseract-moves.html)（`index.html` 跳到前一个） | 超立方体形象的十种状态和动法 | [设计文档总览](../docs/design/README.md) 的「形象」 |
| [workspace.html](workspace.html) | 工作台整体，顶上能切配色和明暗，形象放进去的样子 | [workspace-architecture.md](../docs/design/workspace-architecture.md)、[visual-style.md](../docs/research/visual-style.md) |
| [page-colours.html](page-colours.html) | 页面颜色：蓝和 Zirma 的靛蓝分开 | [style.md](../docs/design/style.md) |
| [backgrounds.html](backgrounds.html) | 面板背景 | [style.md](../docs/design/style.md) |
| [corner-tools-sketch.html](corner-tools-sketch.html) | 设置在侧栏底部，右上角的「⋯」和旁边一栏；「之后」那一档（笔记、浏览器放在旁边）还没做 | [style.md](../docs/design/style.md) |
| [corner.html](corner.html) | 顶栏右上角，以前的那一个齿轮 | [style.md](../docs/design/style.md) |
| [serif.html](serif.html) | 字标用的 Geist Serif 对比 | [style.md](../docs/design/style.md) |
| [zirma.html](zirma.html)、[isocline.html](isocline.html) | Zirma 和更早的 Isocline 字标 | [rename-zirma.md](../docs/design/rename-zirma.md)、[rename-isocline.md](../docs/design/rename-isocline.md) |

`fonts/` 是这几份用的 Geist Serif（许可证在旁边）。

## 功能原型

| 文件 | 设计文档 |
| --- | --- |
| [one-line.html](one-line.html)、[one-line-place.html](one-line-place.html)（那一行放在哪、边打边标）、[one-line-door.html](one-line-door.html)（电脑上每页自己那一行最右边一个按钮，领到那一行或面板的框；手机上那一行自己就是门） | [one-line.md](../docs/design/one-line.md) |
| [notes-links-chats-sketch.html](notes-links-chats-sketch.html) | [notes-links-chats.md](../docs/design/notes-links-chats.md) |
| [today-tidy-sketch.html](today-tidy-sketch.html)、[today-messages-sketch.html](today-messages-sketch.html)、[plan.html](plan.html)（排一下今天） | [today-and-inbox.md](../docs/design/today-and-inbox.md) |
| [talk-views-sketch.html](talk-views-sketch.html)（图在 `talk-views/`） | [talk-views.md](../docs/design/talk-views.md) |
| [notes-agent.html](notes-agent.html)、[notes-margin.html](notes-margin.html) | [notes-agent.md](../docs/design/notes-agent.md) |
| [align.html](align.html) | [align.md](../docs/design/align.md) |
| [in-control.html](in-control.html) | [in-control.md](../docs/design/in-control.md) |
| [calendar-todos.html](calendar-todos.html) | [calendar-todos.md](../docs/design/calendar-todos.md) |

## 目标模式

下面这些是目标模式的草图。2026-12-19 起，目标模式在 `feat/goals` 分支上做（[goals-branch.md](../docs/design/goals-branch.md)）：这些草图只在那里改，主线上的留着、不再改。

### 现在照的：[desk.md](../docs/design/desk.md)

| 文件 | 画的是 |
| --- | --- |
| [goal-flow-sketch.html](goal-flow-sketch.html) | v0.11（第 17 节）：书架有侧栏，主题里是总览和主线，笔记和链接归主题，工作台只是「两样并排」的一个名字 |
| [home-pin-sketch.html](home-pin-sketch.html) | v0.7：主页上固定和拖动排序；「上次做到这里」进侧栏的「桌面」；没有对话时不出对话块 |
| [desk-beside-sketch.html](desk-beside-sketch.html) | v0.6：侧栏的页面树，拖到桌上；一页旁边的「放在旁边」（方案 B 是定下的那个） |
| [home-layout-sketch.html](home-layout-sketch.html) | 主页两栏，大小照应用里别的页面（选了 B） |
| [home-minimal-sketch.html](home-minimal-sketch.html) | v0.5：主页先固定几块 |
| [home-sketch.html](home-sketch.html)、[home-desk-sketch.html](home-desk-sketch.html) | v0.4 之前的主页和桌面，被上面几份收窄 |
| [open-from-home-sketch.html](open-from-home-sketch.html) | 从主页打开东西时桌面怎么变；还没写进文档 |

### 已被取代，留着备查

| 文件 | 原来属于 | 被谁取代 |
| --- | --- | --- |
| [goal-benches-sketch.html](goal-benches-sketch.html) | desk.md v0.10 | desk.md v0.11；网页和登录那几条还照它 |
| [one-thing-sketch.html](one-thing-sketch.html) | desk.md v0.1、v0.2 | desk.md v0.3 起的主页和桌面 |
| [desk-main-beside-sketch.html](desk-main-beside-sketch.html) | workbench.md 第 16.19 节（一主一旁） | desk.md |
| [desk-rethink-sketch.html](desk-rethink-sketch.html) | workbench.md 第 16.18 节（一个标签一个画面） | workbench.md 第 16.19 节，再到 desk.md |
| [desk-split-sketch.html](desk-split-sketch.html) | workbench.md 第 16.17 节（概览和工作台） | desk.md |
| [desk-ask-sketch.html](desk-ask-sketch.html) | workbench.md 第 16.17 节（边做边问） | desk.md |
| [desk-tabs-sketch.html](desk-tabs-sketch.html) | workbench.md 第 16.15 节（桌子是打开的文件夹） | desk.md |
| [goals-side-sketch.html](goals-side-sketch.html) | workbench.md 第 16.14 节（文件夹那一屏的侧栏） | 文件夹那一屏还照它；进文件夹以后照 desk.md |
| [workbench-desk-sketch.html](workbench-desk-sketch.html) | workbench.md 第 16 节（桌上摆着活本身） | desk.md |
| [workbench.html](workbench.html)、[workbench-sketch.html](workbench-sketch.html)、[bench-sketch.html](bench-sketch.html) | workbench.md 第 1 到 15 节（封面页和组件） | Mac 上照 desk.md；封面页和组件只有手机还用 |
| [desk.html](desk.html)、[one-place.html](one-place.html) | one-place.md 第 5 节（桌面） | workbench.md，再到 desk.md |
| [goals.html](goals.html) | goals.md（目标模式） | one-place.md，再到 desk.md |
