# 目标模式移出主线，在 `feat/goals` 上做完再合回

> 状态：**v0.1 · 2026-12-19 · 批准**（你的话：「可以，现在开始做吗？」）。起因是你说：「主线上先不做goal模式，专门开一个branch做他，到时候做好了再统一合进来，现在主要有很多slop，还有很多没做好的地方」。
> 拆分做到哪一步，以第 6 节的进度表为准。

## 给其他会话和 agent：先读这一段

- **目标模式**是第三种模式「目标」：一件长期的事一个文件夹，里面有主页（Home）、桌面（Desk）、工作台、主线对话和收拾。代码在 `modules/goals`、`packages/ui/src/pages/goal`，另有 7 个 `packages/ui/e2e/workbench-*.e2e.mjs`。设计是 [goals.md](goals.md)、[goal-talk.md](goal-talk.md)、[one-place.md](one-place.md)、[workbench.md](workbench.md)、[desk.md](desk.md)，现在以 desk.md 为准。
- **2026-12-19 起它不在 `zirma` 上做。** 新的工作从 `origin/feat/goals` 切 `feat/goals-<主题>`（修 bug 用 `fix/goals-<主题>`，只改文档用 `docs/goals-<主题>`），PR 的目标分支选 `feat/goals`。
- **不要在 `zirma` 上改或打磨目标模式。** 拆分 PR 合进去以前，主线上还有旧代码，不要碰它。合进去以后，主线上只剩一个只装三条迁移的空壳（第 3 节）。
- **共用的东西分开改。** 笔记编辑器、壳、问话栏、对话头这些别的页面也在用的东西，要是需要改，那一部分单独开 PR 合进 `zirma`，每周同步时会带进 `feat/goals`。只有目标模式用得到的部分，留在 `feat/goals` 上改。
- **试目标模式，就在 `feat/goals` 的工作目录里跑 `npm run trial`。** 开发版主节点（`~/Alfred`）跟着 `zirma` 走，拆分以后里面没有目标模式。
- **合回 `zirma` 要满足第 5 节的条件，还要你点头。**

## 1. 为什么移出来

工作台没有做完。2026-12-19 对过一遍：

- [desk.md](desk.md) 第 12 节的开发顺序，第 0–4 步都还没有验收。
- 主页和桌面的代码（#287、#288、#289）已经合进主线，但没在 Mac 应用里用过，也没用真实模型试过。
- 主线对话的 #285 CI 一直没过，重做的 #325 也还没合。
- 已经定下的改名（主页、桌面）和拿掉进度卡，都还没做。

留在主线上有三个代价：

- 每发一次版，都带着一个没做好的模式。
- 主线上别的改动，都要照顾它的 7 个浏览器测试，以及它在笔记、壳、问话栏里留下的接口。
- 开发版和正式版里都能看到这个半成品。

只把它藏起来（加一个开关），改动最小，合回也最省事。但代码和测试都还在主线上，你说的那些 slop 也还在。所以这一项放在第 7 节，作为备选。

## 2. 拆完以后，东西各在哪

| | `zirma` | `feat/goals` |
| --- | --- | --- |
| 目标模式的界面和模块 | 没有 | 全部都在 |
| 迁移 `goal:1`–`goal:3` | 由空壳模块装着，原文一字不改 | 原样留在模块里 |
| 五份设计文档 | 留着，开头写明改到 `feat/goals` 上去改，主线上不再改 | 在这里改 |
| 目标的原型和研究（`prototype/` 里目标模式的那些草图，`docs/research/goals-trial/`） | 留着，不再改 | 在这里改 |
| 别的页面和模块的改动 | 照常进来 | 每周把 `zirma` 合进来一次 |
| CI | 照旧 | 合进它的 PR 也跑（第 4 节第 2 步改 `ci.yml`） |
| 开发版和正式版 | 都没有目标模式 | 只在 `npm run trial` 里有 |
| 你已有的目标文件夹 | 在笔记里显示成普通文件夹，内容一点不丢 | 照旧是目标 |

## 3. 主线上拿掉什么、留下什么

**原则：删掉目标模式自己的文件夹；共用文件里只删指向它的那几行，不借这次重构共用代码。** 共用文件动得越少，以后把 `zirma` 合进 `feat/goals` 时冲突就越少。

**删掉：**

- `packages/ui/src/pages/goal/` 整个删掉，`shell/pages.tsx` 里登记它的那一行也删掉。它带的 `todos`、`links` 两种组件随之不再登记。
- `modules/goals/` 里迁移以外的全部：工具（`goal_desk` 等）、收拾（`tidy`，主节点每半分钟问它一次该不该跑）、模板、测试。
- `packages/server/src/cli.ts` 里给目标模块的参数（`notes`、`todos`、`browser`、`links`）。`Desk` 这条通道留下，开发会话的浏览器工具（`profiles.ts`）也在用它。
- 测试：
  - 7 个 `workbench-*.e2e.mjs`；
  - `packages/ui/test` 里的 `thing-pages`、`bench-where`、`on-desk`、`split`；
  - `module-types.test.ts` 里和目标有关的几行；
  - `errors-read`、`reset-on-change` 两个浏览器测试里建目标模块的那一段；
  - `scripts/eval/goal-tidy.ts`。
- 只指向已删代码的地方：
  - `modules.ts` 里「一件事的页」那一组函数（`thingPages`、`thingAt`、`thingPlace`、`thingOf`、`coverPages`），以及它从 `module-goals` 引的类型；
  - `App.tsx`、`Palette.tsx`、`pages/note/page.tsx`、`usePages.ts`、`useRoute.ts` 里用到它们的那几行；
  - `Topbar` 的 `goals` 模式。这个模式本来就是有这一组页面才出现，页面删了它自己就不出现，类型里的那一项一并删掉。
- 文案：`packages/words` 里只给目标模式用的键，中文那边约 140 个（`goals.*`、`bench.*` 等）。i18n 测试会查两种语言的键是否一样多。

**留下：**

- **空壳 `modules/goals`。** 模块 id 还是 `goal`，只装 `goal:1`–`goal:3` 三条迁移，原文不动。现在它们分在 `domain.ts` 和 `templates.ts` 里，搬进同一个文件。`migration-lock.ts` 和 `cli.ts` 照样登记这个空壳。理由是：合进去的迁移不能删（[WORKFLOW.md](../WORKFLOW.md) §2 第 6 步）。`goal:1`、`goal:2` 已经随 v0.1.16 进了正式版的世界；`goal:3`（#266）还没发布过，但已经合进主线，开发版的世界跑过。
- **核心的 parts**（一件工作归在哪件事下面）：核心不知道「事」是什么，留着不碍事。没有目标模块，就没有谁往里挂东西。
- **笔记模块里的块（widget）、速记和 `BENCH_NAMES`**：这些是笔记自己的。旧目标文件夹里的「工作台」页，还要能在笔记里打开。**2026-12-25 改了：界面上画旧工作台的那部分删掉了**（`pages/note/widgets/`，编辑器的 `mode="bench"`）。#486 以后两条分支都没有地方再用它；「工作台」页照样能打开，块照文件里写的字显示。模块里读写块的代码（`markdown/widget.ts`）没动，`feat/goals` 的目标模块还在用。
- **笔记页「只看一个文件夹」的参数**（`Notes.tsx` 的 `scope`、`part` 等）：拆分时留着，等合回时再看。**2026-12-25 改了：主线上删掉了。** 主线没有任何地方传它们，`feat/goals` 那边的 `Notes.tsx` 也已经改成另一个样子，主线带着的是一份跑不到的旧版。现在笔记页拆成了几块（[notes-seams.md](notes-seams.md) 3.8），目标模式同步以后直接拼这几块，见 4.2。树、页菜单、编辑器里只有目标模式用得到的部分（`NoteTree` 的 `scope`、`desk`，`PageMenu` 的「放进一件事」，`useKeptPlace.ts` 和 `place.ts`）同一天也删掉了（你说「先清其余残留」），同步时哪些要在那边留住，见 4.2 的表。

**拆分 PR 要验收的三件事：**

1. 旧的目标文件夹在笔记里正常列出，「工作台」页能打开。主线上没有谁把它当工作台来画，所以页里的块照文件里写的字显示（`widget: todos` 这样的几行），不是空框，也不报错；主线上不为它另加代码。（这一条原来写的是「显示成一行安静的字」，做的时候看到原样显示更直接，就改了。）
2. 存着的地址是 `goal.home`，或者上次停在「目标」模式时，打开应用回到「今天」，不报错。
3. 跑过这几条迁移的世界，装上没有目标模式的版本也能照常启动。在 trial 里分别用 v0.1.16（只跑过 `goal:1`、`goal:2`）和拆分前的主线（三条都跑过）各建一个临时世界，再用拆分后的代码打开。不用生产或开发版的数据。

## 4. 步骤

| # | 做什么 | 分支 |
| --- | --- | --- |
| 1 | 把这份文档和给 agent 的指引合进 `zirma` | `docs/goals-branch` |
| 2 | `ci.yml` 的 `pull_request` 和 `push` 都加上 `feat/goals`，WORKFLOW §6 跟着改。可以和第 1 步同时做，都合进 `zirma`，这样 `feat/goals` 一切出来，合进它的 PR 就有 CI | `chore/ci-goals` |
| 3 | 第 1、2 步都合进去以后，从当时的 `origin/zirma` 切出 `feat/goals` 并推上去。在 GitHub 上禁止强推和删除这条分支，不要求必须经 PR（同步要直接推合并提交，见 4.1）。在这一步试一下：一个在 PR 上跑过 CI 的提交，直接推上去能不能过保护 | `feat/goals` |
| 4 | 把 #325 的目标分支改成 `feat/goals`（`gh pr edit 325 --base feat/goals`）。#325 是 #285 的重做，所以关掉 #285。还没提交的目标改动（比如问话栏提示的那一处），请它所在的会话改到 `feat/goals` 上做 | — |
| 5 | 拆分 PR：照第 3 节，从 `zirma` 切分支来做。**这个 PR 里只放拆分**，别的修正另开 PR（第 6 步会让 `feat/goals` 跳过这个提交里的全部内容）。用 squash 合进 `zirma`，记下合进去的那个提交，下面叫它 R | `chore/goals-out` |
| 6 | 在 `feat/goals` 上把 R 记成「合过，但不照做」（见 4.1） | `feat/goals` |
| 7 | 要不要马上发一个版本，你定。发了以后，正式版里就没有目标模式了 | — |

### 4.1 合并怎么做

- **`feat/goals` 上做功能：** 照常一件事一条分支，用 squash PR 合进 `feat/goals`。
- **每周把 `zirma` 合进来一次：** 在 `feat/goals` 的工作目录里 `git merge origin/zirma`，跑过测试后推到 `chore/goals-sync-<日期>`，开一个合进 `feat/goals` 的 PR 让 CI 跑。CI 绿了，就快进推上去：`git push origin chore/goals-sync-<日期>:feat/goals`，GitHub 会自己把那个 PR 标成已合并。**一定要等 CI 绿了再推：** 保护规则拦不住没跑完 CI 的直接推送（2026-12-19 第 6 步时试过，要求过 `check`，推送照样过了），这一条只能靠照着做。这里不用 squash，因为 squash 会丢掉合并关系，下次同步又要解同样的冲突。仓库只允许 squash，所以这一步直接推，不用 PR 上的合并按钮。
- **拆分那一次要特别处理。** 如果直接把 `zirma` 合进来，R 里的删除也会一起进来，`feat/goals` 上的目标模式就没了。所以分两步，最后的推送照上一条那样走：
  ```bash
  git merge <R>^                   # R 之前的提交照常合进来
  git merge -s ours <R> -m "Record taking goal mode off zirma as merged, without taking it"
  ```
  之后的同步照常 `git merge origin/zirma`。R 改过的共用文件（`modules.ts`、`pages.tsx`、`Topbar.tsx` 等），主线以后再改它们时，同步可能会冲突。解的时候留下 `feat/goals` 里目标模式的那部分，再加上主线的新改动。
- **合回：** 从 `feat/goals` 开一个 PR 进 `zirma`，用 squash 合。因为 R 已经算合过了，这个 PR 的 diff 就是把目标模式整个加回来，空壳也换回完整的模块。合之前，先删掉五份设计文档开头那句「改到 `feat/goals` 上去改」，再把这份文档的状态改成「做完了」。合完删掉 `feat/goals`。

### 4.2 笔记页拆开以后的那一次同步

主线的 `Notes.tsx` 不再有 `scope`、`part`、`top`、`hidden`、`covers`、`thingOf`、`things` 这些参数，`usePageMoves` 也不再有 `part` 和 `followed`。把这次改动合进 `feat/goals` 时，`Notes.tsx`、`usePageMoves.ts` 会冲突，不能照「两边都留」来解：

- `Notes.tsx` 取主线的（只做拼装）。目标模式原来靠角色参数做的三件事，改成在 `pages/goal` 里自己拼：侧栏直接用 `NotesSide`（`NoteTree.tsx`），工作台里的一张纸用 `useOpenPage` + `useNoteSheet` + `NoteSheet.tsx` 的几个视图，各自要的不同之处（链接在旁边打开、不画上一页下一页、记住读到哪）在目标模式自己的那层做。
- 笔记自己那一页要知道目标文件夹的地方（哪些页不列出来、「在某件事里」那一行、「放进一件事」）在 `feat/goals` 上加回去，现在落在 `Notes.tsx`（列哪些页）、`NoteSheet.tsx`（页头那一行）和 `usePageActs.ts`（放进一件事）。
- 这是 `feat/goals` 上 `goals-before-merge.md`（#497）第 2 节的第 4 步。

**同一次同步里还有「清残留」。** 主线删掉了只有目标模式够得到的几样。其中几处 `feat/goals` 没改过，合并时 git 不报冲突，会照主线悄悄删掉，要照下表留住那边自己的那份。合并以后先跑 `npm run typecheck`：表里「留住」「加回去」的每一处漏了都会报错，只有样式那一行不会。

| 主线上删了 | `feat/goals` 上 | 合并时 |
| --- | --- | --- |
| 旧工作台的界面：`widgets/` 的 `view.ts`、`Widget.tsx`、`QuickNote.tsx`、`kinds.ts`、`bench.css`，编辑器的 `mode`、`arranging` | 也没人用，浏览器测试还断言它不出现 | 照主线删。`kinds.ts` 那边改过两行，会报「一边改、一边删」，选删 |
| `widgets/where.ts`、`widgets/world.ts` | 在用：`hostOf`、`WidgetWorldContext`、`useWidgetWorld`，和测试 `bench-where.test.ts` | 会被悄悄删掉。留住，搬进 `pages/goal`（它们本来就不是笔记的） |
| `place.ts`、`useKeptPlace.ts`，编辑器的 `placeIn`、`goTo` | 工作台里的纸靠它们记住读到哪 | 两个文件留住，搬进 `pages/goal`；编辑器的两个方法加回去 |
| `NoteTree.tsx` 的 `scope`、`desk` | 那边的文件已经不同（有自己的 `FolderTree`，不用 `desk`） | 会冲突。`desk` 照主线删；手机上那条路要的 `scope`（从哪个文件夹起、上面放什么）留那边的 |
| `PageMenu.tsx` 的「放进一件事」 | 在用 | 会被悄悄删掉，加回去 |
| 文案 34 个键 | 9 个在用（`desk.beside`、`thing.home`、`notes.backDesk`、`notes.desk.*`、`notes.thing.*`） | 加回这 9 个 |
| 样式 `.nt-desk-of`（三行） | 「在某件事里」那一行在用 | **没有检查会点出来。** 跟那一行一起加回去 |
| 样式 `.nt-by`，`shell/pagePick.ts` 的 `DRAG_SHEET` | 那边已经没有了 | 照主线删 |

## 5. 什么时候合回（建议，待你定）

- desk.md 第 12 节的第 0–2 步，在 trial 的 Mac 应用里验收过：你用一件真事走一遍，离开，回来还能接上。
- 合回的时候，`feat/goals` 上 `npm test`、`npm run typecheck`、`npm run lint` 和全部浏览器测试都通过，它和最新的 `zirma` 之间只差目标模式。
- 你说可以合了。

## 6. 进度

这份文档在 `zirma` 上改，不在 `feat/goals` 上改。第 2、5 步的 PR 顺手改这张表。第 3、4、6、7 步没有自己的 PR，做完的人开一个 `docs/` 小 PR 来改。

| 步 | 状态 |
| --- | --- |
| 1 文档和指引 | 做完（#338） |
| 2 CI 也跑 `feat/goals` | 做完（#339） |
| 3 切出 `feat/goals` | 做完：2026-12-19 从 `784d0c3` 切出；保护是要过 `check`、禁止强推和删除、不要求经 PR，管理员也一样。试的结果：直接推时 `check` 那条不起作用（见 4.1 每周同步） |
| 4 #325 改目标分支，关掉 #285 | 做完：#325 合进 `feat/goals`（等它的会话变基）；#285 关了，被 #325 取代 |
| 5 拆分 PR | 做完：#341，R 是 `9793c83` |
| 6 在 `feat/goals` 上记下 R | 做完：#348，`feat/goals` 在 `f45ead9`（快进到 R 的前一个提交，再 `-s ours` 记下 R）；试合了一次主线后来的 #345、#346，没有冲突，目标代码都在 |
| 7 发版 | 没做，你定 |

## 7. 没有选的做法

- **只关掉，不删：** 在 `zirma` 上让目标模式不出现，比如只在开发版里出现，或者藏在一个设置后面，代码和测试都留在主线上。改动最小，合回时也不用处理迁移和同步。可是 slop 还在主线上，每个 PR 也还要照顾它的测试。你要的是主线干净，所以不选。拆分做不下去时（比如同步冲突太多），可以退回这个做法。
- **`feat/goals` 不同步，做完再一次合回：** 越晚合，冲突越多。笔记、对话头、问话栏这些共用的东西一直在变。
- **搬到一个单独的仓库，像求职那样经 MCP 接进来：** 目标模式很深地依赖笔记编辑器和壳，搬不出去。

## 8. 风险

- **同步冲突。** 笔记、壳和问话栏改得勤，所以每周同步一次，趁冲突还小就解掉。
- **正式版里没有目标模式。** 从拆分后的第一个版本起，目标文件夹只能在笔记里看到它们的页，主页、桌面和收拾都没有了，要等合回才回来。
- **设计文档、原型和研究都有两份。** 主线上的冻结不改，只在 `feat/goals` 上改。合回时直接换成 `feat/goals` 上的版本。
