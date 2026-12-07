# 界面代码的文件夹，和 Mac App 的主进程拆开

> 状态：v0.1，**2026-12-07 Bruce 批准了（「可以先做225 226，这两个同意」）**，待定的都按建议。代码没开始。用户看不到这份改动：只搬文件、拆文件，不改行为。
> 起因：2026-12-07 的代码质量检查。`packages/ui/src/shell/` 有 62 个文件，什么都往里放；`packages/desktop/src/main.ts` 一个文件管所有事。
> 依据：
> - `docs/design/workspace-architecture.md`：工作台、侧栏、整页、面板；
> - `docs/design/module-host.md`：模块各自的页面在 `pages/<模块>`。
>
> 标记：**【已定】** 你说过的；**【事实】** 读过代码；**【建议】** 本文的提案；**【没核实】** 动手前要查。

## 0. 结论

1. **一条规则：按「这是什么」放，不按「谁先写的」放。** 每一页一个文件夹，都在 `pages/` 下（`views/` 并进去）；问答栏一个文件夹；Zirma 的形象和面板一个文件夹；和 App 无关的小零件一个文件夹；窗口的框架（顶栏、侧栏、页表、路由）一个文件夹。
2. **只搬，不改。** 每一步只移动文件、改导入路径，`git mv` 保住历史；同一个 PR 里不顺手改逻辑。
3. **Mac App 的主进程拆成六个文件**，18 个散在模块顶上的 `let` 收进一个状态对象，按「窗口 / 形象 / 通知 / 托盘和菜单 / 主节点 / IPC」分开。
4. **挑时候做。** 搬文件和所有正在改界面的分支都会冲突；等手上的界面分支合完（第 5 节），一次搬完，当天合。

## 1. 现在怎样【事实】

### 1.1 界面

| 文件夹 | 放了什么 |
|---|---|
| `pages/<模块>` | 六个模块的页：calendar、goal、link、mail、note、todo |
| `views/` | 主节点自己的页：automations、chats、dev、inbox、settings、today |
| `workspace/` | 13 个 hook：对话、页、面板、快捷键…… |
| `shell/` | 62 个文件，混着五种东西（下表） |

`shell/` 里：

| 种类 | 文件 |
|---|---|
| 和 App 无关的零件 | `Select`、`matching`、`Pop`、`CopyButton`、`ChoicePicker`、`icons`、`Problem`、`ReadFailed`、`Crash`、`crashLine`、`lazyPage`、`useNow` |
| 问答栏 | `AskBar`、`ask`、`about`、`read`、`say`、`take`、`pasted`、`find`、`Palette`、`PagePicker`、`pagePick`、`putIn`、`calendarRefusal`、`ask.css`、`page-pick.css` |
| Zirma 的形象和面板 | `Says`、`Figure`、`ZirmaPanel`、`Welcome`、`turnHover`、`talkTime`、`pageTalks`、`welcome.css` |
| 某一页自己的 | `today.ts`（今天）、`inbox.ts`（通知）、`automationText.ts`（自动任务）、`FirstRun` + `first-run.ts` + `first-run.css`、`AsciiField`（开发页的背景） |
| 窗口的框架 | `Topbar`、`Nav`、`Dock`、`layout`、`pages.tsx`、`page.ts`、`useRoute`、`settingsTab`、`Tell`、`AddBar`、`SourceBar`、`ConversationStatus`、`BranchPicker`、`ModelPicker`、`useArchive`、`ArchiveNotice`、`useOpAnswer`、`useRun`、`side-tree.css`、`tell.css` |

找一样东西要先猜它在 `shell/`、`views/` 还是 `workspace/`。

### 1.2 Mac App

`packages/desktop/src/main.ts` 788 行，模块顶上 18 个 `let`（`main`、`pane`、`presence`、`tray`、`mode`、`settings`、`figurePlace`、`muted`、`refreshing`……）。一个文件里有：两个窗口和浏览器窗格、桌面上的形象（位置、拖动、菜单）、通知（弹出、朗读、角标）、托盘和菜单、主节点（接管、开关、重启、更新 App）、13 个 IPC 入口、启动顺序。别的文件（`browser.ts`、`client.ts`、`home-node.ts`、`update-app.ts`……）已经各管一件事。

## 2. 界面的新文件夹【建议】

```
packages/ui/src/
  pages/          每一页一个文件夹：六个模块的，加上 today、inbox、automations、chats、dev、settings、first-run
  ask/            问答栏：AskBar 和它读、放、找、贴的一切
  zirma/          形象、面板、Zirma 说的话、对话挂在页上
  kit/            和 App 无关的零件：Select、Pop、CopyButton、Problem、Crash、lazyPage、useNow……
  frame/          窗口的框架：顶栏、侧栏、页表、路由、底部提示、设置跳转
  workspace/      不动：工作台的 hook
  （其余顶层文件不动：api、client、i18n、markdown、conversation、entity……）
```

- 某一页自己的文件跟着那一页走：`shell/today.ts` → `pages/today/`，`shell/inbox.ts` → `pages/inbox/`（今天的页也读它，照样从那里导入），`automationText.ts` → `pages/automations/`，`AsciiField` → `pages/dev/`。
- `views/` 删掉，里面的六个文件夹搬进 `pages/`。
- `kit/` 里的东西不许导入 `api`、`client`、`modules`：一个测试守住，零件就一直是零件。

## 3. Mac App 的主进程【建议】

```
packages/desktop/src/
  main.ts        只剩启动顺序（app.whenReady 那一段）和组装
  state.ts       一个对象装今天的 18 个 let，每个字段一行注释
  windows.ts     主窗口、形象窗口、浏览器窗格：createMain、createPresence、showMain、toggleMain、serveDesk
  figure.ts      桌面上的形象：位置、拖动、菜单、锁屏时藏起来、向主节点报告
  notices.ts     通知：present、acknowledge、greet、speak、openNotice、handleNotices、角标、静音
  tray.ts        托盘和 App 菜单：statusLabel、updateTray、appMenu
  node.ts        主节点：takeOver、toggleHomeNode、restartZirma、updateInstalledApp、showStartError、offerToMove
  ipc.ts         wireIpc：13 个入口，各自转给上面的文件
```

- 各文件之间经 `state` 和函数参数说话，不互相读对方的 `let`。
- 拆完 `main.ts` 应该在 80 行以内。

## 4. 步骤

| 步 | 做什么 | 验证 |
|---|---|---|
| F1 | 界面：建 `kit/`、`ask/`、`zirma/`、`frame/`，`views/` 并进 `pages/`，某页自己的文件搬过去；只改导入路径；加 `kit/` 的守门测试 | `npm run typecheck`、`npm test`、全部浏览器测试；Mac App 里点一遍每一页 |
| F2 | Mac App：按第 3 节拆 `main.ts` | `npm run typecheck`、`npm run desktop` 起来；托盘、⌘J、形象拖动、通知弹出、重启主节点各试一次 |

两步互不相干，可以分开合。

## 5. 什么时候做

- F1 会和所有改 `packages/ui/src/shell/`、`views/` 的分支冲突。动手前看一眼还开着的界面分支（今天有 `feat/module-talks`、`fix/phone-notes`、`fix/panel-slide-phone`），它们合了再搬；搬完当天合，别让它挂着。
- F2 只碰 `packages/desktop/src/`，冲突少，随时可以做。

## 6. 待定（都有建议）

1. **文件夹的名字**：建议 `ask/`、`zirma/`、`kit/`、`frame/`。`zirma/` 也可以叫 `figure/`，但面板和说的话不只是形象。
2. **`workspace/` 要不要并进 `frame/`？** 建议：先不并。它是工作台的状态，`frame/` 是画出来的框架，分开还说得清。
3. **F1 一个 PR 还是按文件夹分几个？** 建议：一个。分开就要冲突好几次。
