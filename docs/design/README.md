# 设计文档

大功能和架构先在这里写一份设计文档，批准了才写代码（[WORKFLOW.md](../WORKFLOW.md) §2 第 0 步）。整体怎么搭见 [ARCHITECTURE.md](../ARCHITECTURE.md)。

- **新页面先看 [style.md](style.md)**：颜色、层次、文字、布局、交互、动效、形象、文案，已经定下的都在里面。
- **批没批、做到哪、被谁取代，只看每份文档开头的「状态」。** 这里只按领域列出有哪些文档、各讲什么，不抄状态，免得两处说的不一样。
- 一份文档做完或被取代的那个 PR，顺手删掉只为它画的功能原型；视觉和形象的设计稿（形象、字标、配色、底纹、版式的对比）一直留着（[prototype/README.md](../../prototype/README.md)）。
- 新文档在它的领域里加一行；一份文档占一行，两条分支各改各的文档时不会在这里冲突。
- **目标模式不在主线上做**（2026-12-19 起），见下面的[目标模式](#目标模式)。
- 求职不在这个仓库里：它是一个独立的 App，经 MCP 接进 Zirma（[ARCHITECTURE.md](../ARCHITECTURE.md) §5.8）。
- 2026-12-19 从主线删掉的早期形象样稿（原来的 `archive/design/`）、做完的动效修复方案（原来的 `docs/plans/`）、交接文档 `docs/SESSION-HANDOFF.md` 和一批功能原型，都在标签 `archive/2026-12-19` 里：`git show archive/2026-12-19:<路径>`，或者在 GitHub 上打开这个标签。文档里提到的、仓库里已经没有的这些路径，都按原名在那里。

## 整体和外观

| 文档 | 讲什么 |
| --- | --- |
| [style.md](style.md) | 已经定下、并且已经在 App 里的样子：颜色、层次、文字、布局、交互、动效、文案 |
| [workspace-architecture.md](workspace-architecture.md) | 工作台：侧栏、整页切换、右侧面板、⌘K、手机底栏 |
| [ui-folders.md](ui-folders.md) | 界面代码按「是什么」分文件夹（`shell/` 拆开，`views/` 并进 `pages/`）；Mac App 的 `main.ts` 拆成六个文件 |
| [user-defined.md](user-defined.md) | 去掉写死：领域、早报、放假词等都是你的数据 |
| [in-control.md](in-control.md) | 人始终在控制：产品、地图、决策 |
| [errors.md](errors.md) | 出错时界面怎么说 |
| [refusals.md](refusals.md) | 模块说「不行」只有一种方式：抛带 code 的 `Refused`，界面只有一条读法 |
| [writing-style.md](writing-style.md) | Zirma 怎么写页：先写一版，在这页上改 |

## 今天、待办、日历、提醒

| 文档 | 讲什么 |
| --- | --- |
| [today-and-inbox.md](today-and-inbox.md) | 「今天」页和通知页 |
| [status-and-speech.md](status-and-speech.md) | 状态和开口：通知页并进「今天」，形象平时做状态、只在有事卡在你这儿 / 提醒 / 欢迎回来 / 语音时开口；去掉「做完告诉我」 |
| [attention.md](attention.md) | 一件事由哪台设备、什么时候告诉你 |
| [reminders.md](reminders.md) | 日程、待办、邮件的提醒 |
| [one-line.md](one-line.md) | 一页只有一个输入框：待办页去掉自己的添加框，说的话先原样落在页面上，Zirma 再在原地改对；没说哪天是今天；说清楚时间的日程直接写，估的画虚线等你点 |
| [calendar-todos.md](calendar-todos.md) | 日历上的待办 |

## 笔记

| 文档 | 讲什么 |
| --- | --- |
| [notes.md](notes.md) | 笔记：一个 Markdown 文件夹，Obsidian 可选 |
| [notes-two-layers.md](notes-two-layers.md) | 笔记的两层：你的，和 Zirma 整理的 |
| [notes-zirma.md](notes-zirma.md) | 笔记页上的 Zirma：贴进来整理成一页，选中了问、解释、翻译 |
| [notes-study.md](notes-study.md) | 用文件整理一页，讲解材料，规整笔记 |
| [notes-agent.md](notes-agent.md) | 对话长在笔记上：一页挂着它的对话，一个输入框带附件和带上的几页，Zirma 写进页里但不乱改；讲解和规整并进来 |
| [notes-interaction.md](notes-interaction.md) | 笔记的交互：一页纸，一个加号，一个 Zirma |
| [notes-suggestions.md](notes-suggestions.md) | 笔记里 Zirma 想改的东西：两套合成一套 |
| [notes-pages-api.md](notes-pages-api.md) | 笔记开一扇门 `NotesPages`，别的模块只经它建页、存页，不再抄笔记内部的步骤 |
| [notes-links-chats.md](notes-links-chats.md) | 笔记、链接、对话打通：文字颜色、对话卡、Zirma 把符合的拿过来让你挑、互相知道用在哪；Zirma 的记号换成斜菱形 |
| [notes-seams.md](notes-seams.md) | 笔记的接缝，每条规矩只写在一处：地址、写文件、Markdown 写得出读得回（含中文标点旁的加粗）、一次同意、每层排序 |

## 链接

| 文档 | 讲什么 |
| --- | --- |
| [links.md](links.md) | 链接：你从网上收下来的东西，分在区里 |
| [links-autofile.md](links-autofile.md) | 链接收下就自动归类 |
| [links-notes.md](links-notes.md) | 链接和笔记打通：收下的链接、视频，放进笔记，变成笔记 |

## 对话、记忆、语音

| 文档 | 讲什么 |
| --- | --- |
| [chat.md](chat.md) | 对话页：对话也是一个模块，有自己的侧栏 |
| [talk-views.md](talk-views.md) | 对话只有一种样子：一眼、旁边、整页三种大小，同一个头、同一种一条条、只剩问话栏一个输入框 |
| [chat-regenerate.md](chat-regenerate.md) | 重新生成和编辑：一轮对话可以有几个版本 |
| [thinking.md](thinking.md) | 思考过程：收成一行「想了 12 秒」，点开能读；代码页夹在步骤中间，对话页一轮一行 |
| [attachments.md](attachments.md) | 跟一句话一起发文件 |
| [memory.md](memory.md) | 记忆：搜以前的对话，你亲口说的直接记、能撤回 |
| [align.md](align.md) | 推敲：动手前一次问一个问题，问完得到一份方案 |
| [voice.md](voice.md) | 快说，和 Zirma 开口 |

## 自动任务、联网、引擎和模块

| 文档 | 讲什么 |
| --- | --- |
| [automations.md](automations.md) | 自动任务：更多时间表、触发器、没做成再试、每期从头开始 |
| [web.md](web.md) | 联网：`web_search`、`web_fetch` 和可换的搜索服务 |
| [browser.md](browser.md) | Zirma 用你登录过的 Chrome |
| [engine-seam.md](engine-seam.md) | 引擎接缝：放不放行、运行读了什么、失败原因都回到核心，引擎只报事实，模块交出结构化来源 |
| [module-host.md](module-host.md) | 模块宿主：模块的后台、模块之间的桥、状态刷新、路由表 |
| [core-state-rules.md](core-state-rules.md) | 核心的状态规则只写在一处：运行的阶段在 `protocol`，通知只在 `notices.ts` 里结清或撤下，世界有自己的时钟 |
| [unattended-rules.md](unattended-rules.md) | 没人在时的规矩写在工具身上：要你在的工具自己标出来，executor 一处拿掉；Zirma 的数据文件夹由核心自己知道 |
| [job-runs.md](job-runs.md) | 后台差事只记一种账：核心的差事单，运行结束单子跟着结，许可只问一处，失败再试的规则写一遍 |
| [reads.md](reads.md) | 快照以外的读只写一遍：界面一个 `reads.ts` 记着所有读，跟着模块快照的版本号再读，晚到的回答丢掉，读不到照 errors.md 说 |
| [turn-prompt.md](turn-prompt.md) | 一次提问怎么说给模型：开场、前情、起标题的话都在服务端写好，适配器按顺序转交，不再每个引擎抄一份 |

## 设置、账号、开发

| 文档 | 讲什么 |
| --- | --- |
| [settings-and-connections.md](settings-and-connections.md) | 设置与连接：登录、模型、连接器 |
| [mail-accounts.md](mail-accounts.md) | 多个邮箱：先多个 Gmail，再接 IMAP 和 Outlook |
| [dev-mode.md](dev-mode.md) | 日常对话和开发会话分开：项目、权限模式、worktree、提交和 PR |
| [dev-terminal-browser.md](dev-terminal-browser.md) | 开发页的终端和浏览器 |
| [dev-sandbox.md](dev-sandbox.md) | 开发会话的命令放进 macOS 自带的沙箱 |
| [subagents.md](subagents.md) | 委派：开发会话把查找的事交给从空白开始的子会话，只带结论回来；把关不变，步骤里多一行 |

## 目标模式

2026-12-19 起，目标模式在 `feat/goals` 分支上做，做完再合回 `zirma`，见 [goals-branch.md](goals-branch.md)。它的设计文档、原型和研究（`docs/research/goals-trial/`）只在 `feat/goals` 上改；主线上的这几份留着，不再改。

| 文档 | 讲什么 |
| --- | --- |
| [goals-branch.md](goals-branch.md) | 目标模式移出主线：在 `feat/goals` 上做完再合回，主线上只留三条迁移；怎么同步、怎么合回、什么时候合回 |
| [goals.md](goals.md) | 第三种模式「目标」：一个长期目标一个地方 |
| [goal-talk.md](goal-talk.md) | 目标开头那场对话怎么搭 |
| [job-web.md](job-web.md) | 模块的后台任务能上网 |
| [one-place.md](one-place.md) | 一个地方：每件长期的事一张 Zirma 收拾好的桌子；最小的单位是一次交接 |
| [workbench.md](workbench.md) | 工作台：一件事一个文件夹，打开是它的工作台；封面页和组件 |
| [desk.md](desk.md) | 一件长期的事的主页和桌面，侧栏下面是它的页面树 |

## 改名

| 文档 | 讲什么 |
| --- | --- |
| [rename-isocline.md](rename-isocline.md) | 从 Alfred 改名为 Isocline（2026-11-23）；兼容旧名的代码还引着它 |
| [rename-zirma.md](rename-zirma.md) | 从 Isocline 改名为 Zirma（2026-11-24）；兼容旧名的代码还引着它 |

## 形象

形象是一个超立方体线框，没有脸或眼睛。换状态时，同一组线连续地重组成另一种几何体。来由见 [alfred-entity.md](../research/alfred-entity.md) §4.4。

[可交互的十种状态](../../prototype/tesseract.html) · [几种动法](../../prototype/tesseract-moves.html) · [浏览器截图](tesseract.png) · [放进工作台原型的样子](../../prototype/workspace.html)

- 代码只有一份：`packages/ui/src/entity/tesseract.js`，导出为 `@zirma/ui/figure`。`prototype/figure.js` 是指向它的链接，所以原型和 App 跑的是同一套动画。
- 颜色也只有一份：`packages/ui/src/tokens.css`。`prototype/tokens.css` 同样是链接。
- Mac 桌面上的常驻形象 2026-12-09 去掉了（[status-and-speech.md](status-and-speech.md) 第 3 节）。菜单栏图标是 18pt 单色的「方中方」。

早期的样稿（没定的配色 `style-report.html`；Sky、点阵球、领结，都不是现在的形象）原来在 `archive/design/prototype/`，现在在标签 `archive/2026-12-19` 的同一路径下。研究文档里旧的 `prototype/` 链接，也按原名在那里。字标、配色、底纹和版式的对比原型见 [prototype/README.md](../../prototype/README.md) 的「视觉」。
