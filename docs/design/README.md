# 设计文档

大功能和架构先在这里写一份设计文档，批准了才写代码（[WORKFLOW.md](../WORKFLOW.md) §2 第 0 步）。整体怎么搭见 [ARCHITECTURE.md](../ARCHITECTURE.md)。

- **新页面先看 [style.md](style.md)**：颜色、层次、文字、布局、交互、动效、形象、文案，已经定下的都在里面。
- 这张表是总览。一份文档到底批没批、做到哪，以它开头的「状态」为准；改了状态的 PR 顺手改这里的那一行。
- 一份文档占一行，这样两条分支各改各的文档时不会在这里冲突。
- 表里的进度核对到 2026-12-03 的 `zirma`。
- **目标模式不在主线上做**（2026-12-19 起）：goals.md、goal-talk.md、one-place.md、workbench.md、desk.md 这五份和它的代码，在 `feat/goals` 分支上做完再合回，见 [goals-branch.md](goals-branch.md)。主线上的这五份不再改。
- 求职不在这个仓库里：它是一个独立的 App，经 MCP 接进 Zirma（[ARCHITECTURE.md](../ARCHITECTURE.md) §5.8）。

## 批准了，做完了

| 文档 | 讲什么 | 状态 |
| --- | --- | --- |
| [workspace-architecture.md](workspace-architecture.md) | 工作台：侧栏、整页切换、右侧面板、⌘K、手机底栏 | 批准；W1–W7 做完 |
| [dev-mode.md](dev-mode.md) | 日常对话和开发会话分开：项目、权限模式、worktree、提交和 PR | 2026-11-18 批准；D1–D5 做完 |
| [attention.md](attention.md) | 一件事由哪台设备、什么时候告诉你 | 2026-11-19 批准；A1–A6 做完 |
| [links.md](links.md) | 链接：你从网上收下来的东西，分在区里 | 2026-11-19 批准；L1 做完，L2（读正文、写总结）先不做 |
| [links-autofile.md](links-autofile.md) | 链接收下就自动归类 | 2026-11-27 批准；做完（#42） |
| [user-defined.md](user-defined.md) | 去掉写死：领域、早报、放假词等都是你的数据 | 2026-11-22 批准；做完 |
| [notes.md](notes.md) | 笔记：一个 Markdown 文件夹，Obsidian 可选 | 2026-11-20 批准；N1–N4 做完 |
| [notes-two-layers.md](notes-two-layers.md) | 笔记的两层：你的，和 Zirma 整理的 | 2026-11-26 批准；第一版做完，缺的见文内第 6 节 |
| [notes-zirma.md](notes-zirma.md) | 笔记页上的 Zirma：贴进来整理成一页，选中了问、解释、翻译 | 批准；Z1–Z4 做完 |
| [notes-study.md](notes-study.md) | 用文件整理一页，讲解材料，规整笔记 | 2026-11-30 批准 v0.8；S1–S4 做完（#140），之后的修正 #141–#143 |
| [chat.md](chat.md) | 对话页：对话也是一个模块，有自己的侧栏 | 2026-11-27 批准；C1–C3 做完 |
| [talk-views.md](talk-views.md) | 对话只有一种样子：一眼、旁边、整页三种大小，同一个头（写开它的地方）、同一种一条条、只剩问话栏一个输入框（模型是栏里一行浅字）；底纹是现在面板那张网格，各处一样；在一页上问答案直接出在旁边，放进这一页先看落在哪 | v0.4 批准，先做 V1；原型 [草图](../../prototype/talk-views-sketch.html) |
| [chat-regenerate.md](chat-regenerate.md) | 重新生成和编辑：一轮对话可以有几个版本 | 2026-11-28 批准；R1–R3 做完 |
| [reminders.md](reminders.md) | 日程、待办、邮件的提醒 | 2026-11-26 批准；做完（#33） |
| [web.md](web.md) | 联网：`web_search`、`web_fetch` 和可换的搜索服务 | 2026-11-27 批准；W1–W5 做完 |
| [memory.md](memory.md) | 记忆：搜以前的对话，你亲口说的直接记、能撤回 | 2026-11-28 批准；M1、M2 做完（#75、#82），没在真的 App 里用过 |
| [errors.md](errors.md) | 出错时界面怎么说 | 2026-11-29 批准；E1–E5 做完 |
| [module-host.md](module-host.md) | 模块宿主：模块的后台、模块之间的桥、状态刷新、路由表 | 批准；H1–H6 做完（H6 是 #156） |
| [voice.md](voice.md) | 快说，和 Zirma 开口 | 按建议直接做；V1–V5 做完，默认值是猜的 |
| [attachments.md](attachments.md) | 跟一句话一起发文件 | 没走评审，按对话做了第一版 |
| [dev-terminal-browser.md](dev-terminal-browser.md) | 开发页的终端和浏览器 | 没走评审，按对话做了第一版 |

## 批准了，还在做

| 文档 | 讲什么 | 状态 |
| --- | --- | --- |
| [status-and-speech.md](status-and-speech.md) | 状态和开口：通知页并进「今天」，形象平时做状态、只在有事卡在你这儿 / 提醒 / 欢迎回来 / 语音时开口；去掉「做完告诉我」 | 2026-12-07 批准；S1–S4 做完 |
| [notes-pages-api.md](notes-pages-api.md) | 笔记开一扇门 `NotesPages`，目标只经它建页、存页，不再抄笔记内部的步骤 | 2026-12-07 批准；代码没开始 |
| [ui-folders.md](ui-folders.md) | 界面代码按「是什么」分文件夹（`shell/` 拆开，`views/` 并进 `pages/`）；Mac App 的 `main.ts` 拆成六个文件 | 2026-12-07 批准；代码没开始 |
| [automations.md](automations.md) | 自动任务：更多时间表、触发器、没做成再试、每期从头开始 | 2026-11-27 批准；A1、A2 做完，A4 做了一半，A3、A5 没开始 |
| [goals.md](goals.md) | 第三种模式「目标」：一个长期目标一个地方 | v0.10 批准，G1 做完（#68）；v0.12 的开头（先聊清楚）2026-12-03 批准；2026-12-05 页面结构由 [one-place.md](one-place.md) 取代，G4 以后不照这份做；留下的见它的第 11 节 |
| [one-place.md](one-place.md) | 一个地方：每件长期的事一张 Zirma 收拾好的桌子；最小的单位是一次交接（一件活在谁手上）；先验证「收拾」这个回路，再做很薄的桌面；取代目标模式的页面和通知页 | 2026-12-05 批准 v0.3；先做 R1、R2 和两周试验；R1、R2 做了，是 PR #198、#199，还没合；2026-12-06 桌面（第 5 节）由 [workbench.md](workbench.md) 取代，2026-12-17 起照 [desk.md](desk.md) |
| [workbench.md](workbench.md) | 工作台：架子上一件事一个文件夹，打开是它的工作台；工作台是文件夹的封面页，页里的块是组件（接着、传送门、速记、清单、时间线、表、计数、Zirma 的活）；一个主件、三个位置，不做自由画布；模板是可删的样例；世界观和计划不拦路 | 2026-12-06 批准 v0.3（第 14 节十三条都按建议定）；有[原型](../../prototype/workbench.html)（中英文）；取代 one-place.md 第 5 节；W1、W2 和第 16 节的几刀都合并了（#211–#279）；2026-12-17 进文件夹以后的界面（第 16 节）由 [desk.md](desk.md) 取代，封面页和组件只有手机还用 |
| [desk.md](desk.md) | 一件长期的事有两个去处，在侧栏切换，侧栏下面是它的页面树：主页三块（笔记、链接、对话），笔记和链接可以固定、拖动排序，固定写在封面里；桌面一页或两页并排，从侧栏拖页面上去，侧栏的「桌面」写着桌上是哪两页。主线按需，交出去、交回来后续验证 | 2026-12-16 v0.3 批准，之后 v0.4 到 v0.7 都照你看过的草图定；取代 workbench.md 第 16 节；文件夹那一屏留着，进文件夹以后重写（第 14 节），代码在 `feat/desk-home-r1`；还没做：回到读到的位置 |
| [goal-talk.md](goal-talk.md) | 目标开头那场对话怎么搭 | 2026-12-03 批准；T1 在做，还没合 |
| [today-and-inbox.md](today-and-inbox.md) | 「今天」页和通知页 | 方向逐条对过，文档本身你没看过；T1、T5 做完，T2–T4 没开始；2026-12-05 通知页（第 4 节）和 T2、T4 由 [one-place.md](one-place.md) 取代 |
| [one-line.md](one-line.md) | 一页只有一个输入框：待办页去掉自己的添加框，说的话先原样落在页面上，Zirma 再在原地改对；没说哪天是今天；说清楚时间的日程直接写，估的画虚线等你点 | 2026-12-18 批准，有[原型](../../prototype/one-line.html)；L0（评测的尺子）、L1（待办页只剩底下那一行）、L2（说清楚的日程直接进日历）做了，没在 Mac 应用里试过；L3 没开始 |
| [notes-links-chats.md](notes-links-chats.md) | 笔记、链接、对话打通：文字颜色、对话卡、Zirma 把符合的拿过来让你挑、互相知道用在哪；Zirma 的记号换成斜菱形 | 2026-12-18 v0.2 批准，有[草图](../../prototype/notes-links-chats-sketch.html)；K1 记号已合（#303），K2–K5 没开始 |
| [engine-seam.md](engine-seam.md) | 引擎接缝：放不放行、运行读了什么、失败原因都回到核心，引擎只报事实，模块交出结构化来源 | 2026-12-19 批准（v0.3）；代码没开始，从 G1a 开始 |
| [goals-branch.md](goals-branch.md) | 目标模式移出主线：在 `feat/goals` 上做完再合回，主线上只留三条迁移；怎么同步、怎么合回、什么时候合回 | 2026-12-19 批准；进度见文内第 6 节 |

## 草案，等你看

| 文档 | 讲什么 | 状态 |
| --- | --- | --- |
| [notes-agent.md](notes-agent.md) | 对话长在笔记上：一页挂着它的对话，一个输入框带附件和带上的几页，Zirma 写进页里但不乱改；讲解和规整并进来 | v0.4 大部分已批，待定剩两条；原型 [面板](../../prototype/notes-agent.html)（选了这个）和 [页边](../../prototype/notes-margin.html)；N0 已合并（#159），N1 是 #160，其余代码没开始 |
| [align.md](align.md) | 推敲：动手前一次问一个问题，问完得到一份方案 | v0.3 草案；代码没开始 |
| [in-control.md](in-control.md) | 人始终在控制：产品、地图、决策 | v0.3 草案；代码没开始 |
| [calendar-todos.md](calendar-todos.md) | 日历上的待办 | v0.1 草案，有[原型](../../prototype/calendar-todos.html)；代码没开始 |
| [mail-accounts.md](mail-accounts.md) | 多个邮箱：先多个 Gmail，再接 IMAP 和 Outlook | v0.1 草案；代码没开始 |
| [dev-sandbox.md](dev-sandbox.md) | 开发会话的命令放进 macOS 自带的沙箱 | v0.1 草案，你还在想；代码没开始 |
| [settings-and-connections.md](settings-and-connections.md) | 设置与连接 | v0.1 草案，没批准；设置页后来按对话另做了，这份没跟上 |

## 先放着，或被取代

| 文档 | 讲什么 | 状态 |
| --- | --- | --- |
| [browser.md](browser.md) | Zirma 用你登录过的 Chrome | 2026-11-19 你说先存着；没做 |
| [job-web.md](job-web.md) | 模块的后台任务能上网 | 被 [goal-talk.md](goal-talk.md) 取代，留着备查 |

## 历史

| 文档 | 讲什么 |
| --- | --- |
| [rename-isocline.md](rename-isocline.md) | 从 Alfred 改名为 Isocline（2026-11-23） |
| [rename-zirma.md](rename-zirma.md) | 从 Isocline 改名为 Zirma（2026-11-24，已完成） |

## 形象

形象是一个超立方体线框，没有脸或眼睛。换状态时，同一组线连续地重组成另一种几何体。来由见 [alfred-entity.md](../research/alfred-entity.md) §4.4。

[可交互的十种状态](../../prototype/tesseract.html) · [浏览器截图](tesseract.png) · [放进工作台原型的样子](../../prototype/workspace.html)

- 代码只有一份：`packages/ui/src/entity/tesseract.js`，导出为 `@zirma/ui/figure`。`prototype/figure.js` 是指向它的链接，所以原型和 App 跑的是同一套动画。
- 颜色也只有一份：`packages/ui/src/tokens.css`。`prototype/tokens.css` 同样是链接。
- Mac 常驻形象：你回来时打招呼，有事等你时变成琥珀色四面体，办事时本体慢慢双旋，其余时间是平静的本体。菜单栏图标是 18pt 单色的「方中方」。

[历史样稿](../../archive/design/prototype/)留着备查：`style-report.html` 是没定的配色；Sky、点阵球、领结都不是现在的形象。研究文档里旧的 `prototype/` 链接，可以在这个归档里按原名找到。
