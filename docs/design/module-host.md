# 模块宿主：模块自己的后台、模块之间的桥、状态怎么刷、路由怎么写

> 状态：v0.5（2026-12-03）。第 9 节 **Bruce 已批准**（2026-12-03：「批准，做 H6」）。第 2、3 节 **Bruce 已批准**（2026-11-28：审计之后说「做第一和第二个」，第 7 节三条按建议），H1 已做。第 4、5、5.5 节：Bruce 2026-11-28 说「做这几个还没做的」，点名了「模块宿主的界面那一半、状态刷新和路由表」，我把这当成**按建议批准**（他当时没读第 5.5 节，这是我的理解，不对就改回来）；H1–H4 和 H4b 都已做，见第 8 节。
> v0.5 的改动：加第 9 节，模块不再直接查核心的表（2026-12-03 代码审查找到的）。
> v0.4 的改动：第 5 节按做出来的样子重写（主节点自己的地址也进了同一张表，H4b）；第 4 节记下开发环境不再核对随时钟变的快照。
> v0.3 的改动：第 5.5 节按做出来的样子改了两处（页面定义放进模块自己的文件夹，不放在文件夹旁边；`sources` 钩子叫 `sourcesToday`），第 8 节更新。
> v0.2 的改动：第 2、3 节按代码里真正需要的样子收窄了契约（没有单独的 `reactions`，改成 `start(host)` 里用 `host.onEvents`；`due` 自己交回「起了以后记什么」），原因写在各节里；加了第 5.5 节和第 8 节。
> 起因：2026-11-26 对最近几个 PR（#14–#26）的架构检查，发现第 1 节这几处。
> 依据：`docs/ARCHITECTURE.md` §5.8（模块契约）、§9.1（不写死）；`packages/module-kit/src/index.ts`；`packages/server/src/{cli,home,http,passes,notes,note-compile,note-todos,todo-sources}.ts`（这份文档动手之前的样子；其中 `notes`、`note-compile`、`todo-sources` 后来按这份文档并进了模块和 `module-host.ts`）。
>
> 标记：**【事实】** 读过代码；**【建议】** 本文的提案；**【待定】** 第 7 节。

## 0. 结论

1. 模块契约（`ZirmaModule`）现在只管「被叫到时做什么」：操作、工具、快照、同步、投递。模块**自己要一直做的事**（看文件夹、定时跑任务、跟着别的模块的事件动）没有地方放，于是都写进了 `packages/server`，并且靠 `id === "note"` 加 `as unknown as` 找到模块。
2. 契约加两样，都由主节点统一调度，模块只说「做什么」（v0.2，已做）：
   - `start(host) → stop`：模块自己的后台（看文件夹、跟着事件动）。事件用注入进来的 `host.onEvents` 订阅。
   - `jobs[*].due(world, clock)`：后台任务什么时候该跑；主节点每 30 秒问一遍，到了就按任务自己的能力档起一个 run。
3. 两个模块之间的事（笔记和待办、日历和待办）写成**桥**：一个小文件，声明它连哪两个模块，只用两边公开的函数，由主节点装上（v0.2，已做）。server 除了组装点不再按名字找模块；还剩的几处见第 8 节。
4. 【建议】`/api/state` 只在模块的快照**真的变了**时才重算：每个模块记一个版本号，它自己的事件来了才加一。
5. 【建议】HTTP 路由改成一张表，每条写明谁能调（本机、配对设备、要开发权限）和请求体的 schema；检查由表统一做，不再每条路由手写。

做完以后，私有模块（§5.8 说的求职、外联……）能用和自带模块一模一样的方式接进来。

## 1. 现状

【事实】

| 地方 | 做的事 | 问题 |
|---|---|---|
| `server/src/note-compile.ts` | 每 30 秒看笔记的整理该不该跑，起 run | 只认 `note` 模块和它的 `jobs.compile`；`ZirmaModule.jobs` 的注释说「由宿主代码启动」，等于每个 job 都要在 server 里手写一个调度器 |
| `server/src/notes.ts` | 看笔记文件夹的变化、保存页面的专用地址 | 文件监听是笔记模块的事，写在 server 里 |
| `server/src/note-todos.ts` | 笔记和待办互相勾 | 两个模块之间的事，server 同时 import 两个模块 |
| `server/src/todo-sources.ts` | 日历事件变成待办 | 同上 |
| `server/src/cli.ts` | 列出五个模块；`onMoved` 回调把笔记改名告诉待办 | 模块列表和模块之间的接线都写死在启动文件里 |
| `server/src/http.ts` `state()` | 每次请求把**所有**模块的快照算一遍，再 `JSON.stringify` 加 sha1，只为了判断要不要发 | 设备每收到一个事件 120ms 后就来拉一次（`ui/src/useZirma.ts`）；写笔记时每 2 秒一个 `note.saved`，每台开着的设备都让日历、邮件、链接、笔记的快照全部重算 |
| `server/src/http.ts` `route()` | 约 300 行 if 加正则，58 处判断；23 处 `needDev` / `peer.local` 内联检查 | 新加一条路由时很容易漏掉权限检查；请求体手写校验，TypeBox 已经在依赖里 |

`packages/server/package.json` 依赖全部五个模块；`as unknown as` 在 module-kit 里有 14 处，server 里找模块的地方各有一处。

## 2. 模块自己的后台

【已批准，H1 已做】`ZirmaModule` 加两样（`packages/module-kit/src/index.ts`）：

```ts
/** 主节点起来以后调一次；返回的函数在关闭时调。只做模块自己的事：看它的文件夹、开它的定时器。 */
start?(host: ModuleHost): () => void;

interface ModuleJob {
  instructions: ...; tools: ...;
  /** 这个任务现在该不该跑。主节点每 30 秒问一次（被叫醒时马上问）。模块在这里记自己的账
   *（上一趟的单子结了就收尾、不用模型的活直接干掉），该跑就交回这一趟要起的 run。 */
  due?(world: World, clock: JobClock): JobRun | null;
}

interface JobClock {
  now: number;
  // 【J5 起】没有 runState 了：上一趟怎样了，问它的差事单（getTicket、latestTicket）。
}

interface JobRun {
  requestId: string;   // 这一趟的唯一名字：同一趟不会起两个 run
  goal: string;
  title: string;       // 这个 run 的对话标题；对话一开始就归档，不算用户的对话，但留着可查
  subject?: string | null;        // 为了哪一样东西（一页、一次存页）；同一样东西的新一趟让旧的单子作废
  started(runId: string, ticket: string): void;   // run 起了，连同它的差事单，模块在同一个事务里记下
  // 【J5 起】没有 failed 了：run 没起成，模块在 started 里记下的也一起回滚，不用收尾。
}

interface ModuleHost {
  world: World;
  log(message: string): void;
  /** 每次提交记下了哪些事件，提交落地时就告诉你：记下要做什么，过后再做（定时器、setImmediate），不在里面写。 */
  onEvents(listener: (kinds: ReadonlySet<string>) => void): () => void;
  /** 马上把这个模块自己的镜像读一遍（它的 `sync`）。 */
  sync(): Promise<void>;
}
```

- 主节点统一负责（`packages/server/src/module-host.ts`）：定时、按任务自己的能力档（`<模块>-<任务>`）起 run、对话标题和归档、出错写日志。
- `note-compile.ts` 的判断（安静 5 分钟、每天一次、被叫到）进了笔记模块的 `jobs.compile.due`；`link-file.ts` 的进了链接模块的 `jobs.file.due`。server 里这两个文件删了。
- `notes.ts` 里的文件监听进了笔记模块的 `start`。
- 每一趟 run 起的时候，主节点在同一个事务里给它开一张差事单（[job-runs.md](job-runs.md)）。run 怎么停的，单子就怎么结；run 里的工具要写东西，先问 `ticketOf`；到点自己跑的任务没做成以后什么时候再试，问 `retryAt`。模块的表要记一张单子，用 `TICKET_KEY` 引用它（单子清掉，这一行跟着删），不写核心的表名；从前自己记的账，在迁移里用 `carryTicket` 接过来。一种差事的运行顺利结束就算做完（可以什么都不改的一趟），在 `ModuleJob` 上写 `doneWhenCompleted`。
- 保存页面的专用地址还在 `server/src/notes.ts`，等第 5 节的路由表做了再挪成模块声明的 `routes`。

和 v0.1 不一样的两处，以及为什么：

1. **没有单独的 `reactions`。** v0.1 想让主节点在事件之后统一调一个无状态的 `run(world, kinds)`。真正要搬的两处都做不成这样：笔记和待办的那一处要记着每条待办上次是不是勾着；日历和待办的那一处要在提交落地的当下判断「这是不是我自己刚写的」，晚一拍就会多跑一遍。所以只留一个生命周期钩子 `start(host)`，订阅事件用注入进来的 `host.onEvents`，语义和 core 的 `onEvents` 完全一样。契约更小，行为不变。
2. **`due` 自己交回 `started` / `failed`。**【J5 起只有 `started`：模块记的账和 run、差事单在同一个事务里，没起成就什么都不留。】 v0.1 是模块上另放一个 `started(world, runId)`。两个任务记账的方式不同（笔记记一趟的种类，链接记一趟的 id），让 `due` 把「起了以后记什么」连同目标一起交回来，主节点就不用知道任何一种。

## 3. 模块之间的桥

【已批准，H1 已做】

```ts
/** 连着几个模块的一小段：只用它们公开的函数，不读它们的表。 */
interface ModuleBridge {
  between: readonly string[];              // 少一个，主节点就不装它，不报错
  start(host: BridgeHost): () => void;     // BridgeHost = ModuleHost 去掉 sync
}
```

- 桥是工厂函数造出来的，要用的模块在**启动文件里递进去**（构造注入），不按 id 去找，也不强转：`noteTodoBridge(notesModule)`、`calendarTodoBridge(calendarModule)`。
- 两座桥都放在 `modules/todo/src/bridges.ts`（第 7 节第 1 条的建议：放进依赖的那一方）。
- `note-todos.ts`、`todo-sources.ts` 从 server 里删了。保存页面时「方框勾了，待办跟着勾」原来是 server 的保存地址直接调待办模块；现在笔记模块有 `onSaved`，桥订阅它，保存地址只告诉笔记模块「存好了」。
- `cli.ts` 是唯一的组装点：列出模块和桥，把它们递给主节点。目标模块要的 `onMoved` 还是在这里递（它本来就是构造注入）。server 的其他文件不再按名字找模块。

## 4. 状态刷新（已做，H3）

【量过的】一个很大的世界（600 条待办、600 个日历事件、2500 条链接、800 页笔记）上，每次 `/api/state` 把各模块的快照都重算一遍约 20 毫秒，链接占 12 毫秒。收益不大但确实有；代价是失效条件漏一条，页面就会显示旧数据。所以做了，并且加了两道保险。

【做成的样子】`packages/server/src/snapshots.ts`。主节点把每个模块的快照连同它的版本号（内容的 sha1）留着，直到出现下面任何一种：

- 记了它自己的事件（`<id>.…`），或它在 `snapshotAfter` 里点名的事件（可以是开头，如 `"outbound."`）。
- 它的某个操作执行过（`<id>.…`，从 `core_commands` 看）。操作可能改了页面上的东西却不记事件，比如关掉「归类没成功」那一行。
- 主节点跑完了它的一趟同步或投递（这些写入不一定记事件，比如「几点读过」）。
- 模块自己说变了：`host.changed()`（笔记的文件监听读进一个文件），或 server 里代它说 `home.changed(id)`（笔记的保存：事件最多晚两秒才记）。
- 换了一天（快照里有「今天」）。
- 留了 30 秒。这是兜底：漏掉的条件最多让页面晚 30 秒。

各模块声明的 `snapshotAfter`：日历和邮件 `outbound.`、`connection.`；笔记和链接 `run.`；目标 `note.`；待办没有。链接另外标了 `snapshotReadsClock`（它的快照里有只随时钟变的东西）：开发环境不核对这样的模块，因为分不清「只是时间到了」和「漏写了一类事件」；它只靠 30 秒上限。（第一版在「这段时间记过别的事件」时仍会报，真 App 的测试跑出了误报：链接的快照随时钟变了，同时恰好记了一条 `presence.away`。H4b 里改掉了。）

【两道保险】

1. 从源码运行时（开发节点、测试、e2e）每次读都重算一遍（标了 `snapshotReadsClock` 的模块除外），和留着的比；不一样就记一行日志，写明这段时间记过哪些事件，漏掉的那一类一眼能看出来。只有装好的 App 才直接信留着的。
2. 上面说的 30 秒上限。

【和提案的不同】提案只有「事件」一种失效条件。做的时候把全部测试和 e2e 在「直接信留着的」模式下跑了一遍，发现三种事件覆盖不到的情况（不记事件的操作、晚记事件的保存、随时钟变的字段），所以加了后面几条。提案里「版本号是计数器、sha1 留作兜底」也简化了：版本号就是 sha1，只是不再每次重算。

【约定】模块的工具（Zirma 调用的那些）如果写了数据，要记一条自己的事件。现有的都记了；新写的漏了，开发环境的日志会报。

## 5. 路由表（已做，H4 和 H4b）

【提案原话】一张路由表，每条写明方法、地址、谁能用、body 的样子；进 handler 之前统一做权限、`readJson` 加大小上限、schema 校验；模块也能声明自己的地址；一次挪一组，不一次重写。

【做成的样子】主节点的每个地址都是 `packages/server/src/routes/` 里的一条路由，主节点自己的和模块的在同一张表里。

- **一条路由**（`routes/table.ts` 的 `Route`）写明：`method`、`path`（完整地址；`:name` 是一段字母数字 `_` `-`，`:name(正则)` 是一段自定义的）、`access`（`device` / `dev` / `local`）、`body`（一个 JSON schema 加大小上限，或原始字节加上限），还有两个很少用的开关：`unpaired`（没配对的设备也能用，只有配对本身）、`whileLocked`（浏览器上锁时也能用，只有锁自己的三个地址）。
- **分发**（`http.ts` 的 `dispatch`）对每个地址做同样几步，路由的代码之后才跑：找到路由 → 别的设备要已配对、浏览器没上锁（除非路由开了上面的开关）→ 按表里的级别判权限 → 地址存在但方法不对是 405 → 按上限读 body、按 schema 校验 → 调路由。
- **权限只从表里读**：`access.ts` 里那张单独的正则表删了，`checkAccess` 问的是表。所以「新地址忘了写级别」不可能发生：不写级别就写不成路由，不是路由就是 404。一个地址存在、但没有路由收这个方法时，级别算 `local`：只有这台 Mac 会被告知有哪些方法。
- **按地址认的级别是下限**。有些地址要看它指的东西：一次运行、一个文件、一个对话如果属于开发会话，要 `dev`。这一步在路由代码里，用 `needDev(是不是会话)`。
- **分组**：`routes/world.ts`（状态、事件流、模型、谁在看）、`runs.ts`、`files.ts`、`conversations.ts`（对话、项目、Mac App 的通道）、`sessions.ts`（终端、改动、提交、后台进程）、`modules.ts`（操作、查询、模块的小图、同步）、`user.ts`（设置、领域、偏好、自动任务、提议、通知）、`devices.ts`（配对、远程、设备、推送、网页锁）、`voice.ts`、`connections.ts`、`skills.ts`、`web.ts`。原来的 `connections-http.ts`、`skills-http.ts`、`web-http.ts` 就是后三个。
- **模块的地址**（H4）：模块的 `routes`（`ModuleRoute`）在打开主节点时被 `module-routes.ts` 转成同样的路由放进表里。模块声明的地址不能是主节点自己的、不能和别的模块重复、必须在 `/api/<名字>/` 下面，否则主节点在打开任何东西之前就报错。笔记的五个地址在笔记模块的 `routes.ts`；整理要现在就启动笔记的 `tidy` 任务，所以模块的路由能拿到 `startJob`，和定时启动任务是同一段代码。
- **流式的回答**（事件流、终端、按块发送的文件）由路由自己写 `res`，返回 `STREAMING`。
- **模块怎么拒绝**（[refusals.md](refusals.md)）：操作、查询、模块自己的地址，说「不行」都抛 module-kit 的 `Refused(code, words, detail?, status?)`。code 只能是 `protocol` 的 `REFUSAL_CODES` 里的一个；状态码按 code 定（`wire.ts` 的 `REFUSED_STATUS`），给了 `status` 就用它。操作抛出时整个命令回滚，`core_commands` 里没有它，同一个请求再来会重新判断。回答里只放做成了的结果：回答的类型可能是 `{ ok: false }` 或带 `error` 的，`defineOp`、`defineQuery` 编译不过；绕过类型的，在回答的地方被 `answered` 拦下，算模块的错。

【和提案的不同】body 用 schema 检查以后，形状不对时的错误信息从手写的（「requestId and goal are required」）变成了 schema 的（「Invalid body: /goal …」），状态码都还是 400。设备的界面不会发错形状的东西，测试也只看状态码和代码。schema 说不了的检查（这个文件夹信不信任、运行还在不在跑）留在路由代码里。

【结果】`http.ts` 从 943 行变成约 200 行，只剩两个监听、主机检查、界面文件和分发。主节点自己的路由有 135 条。

## 5.5 界面这一半（已做，H2）

【事实，做之前】`packages/ui/src/shell/pages.tsx` 已经是一张登记表（`modulePage(...)`），但六个模块的页面定义都写在这一个文件里，页面组件散在 `packages/ui/src/` 顶层。加一个模块要改这个文件。

【做成的样子】

- 一个模块的界面在一个文件夹里：`packages/ui/src/pages/<模块 id>/`（`calendar`、`todo`、`mail`、`link`、`note`、`goal`）。页面组件、它的 hook 和零件、它的样式都在里面。
- 文件夹里的 `page.tsx` 导出这个模块的页面定义（`calendarPages` ……），对着 `shell/page.ts` 里的契约写（`PageDef`、`PageProps`、`modulePage`）。
  - 和 v0.2 的提案有一处不同：提案是 `pages/<模块>.tsx` 放在文件夹旁边，做的时候放进了文件夹里，这样「一个模块的界面在一处」不打折扣。
- `shell/pages.tsx` 只剩两件事：壳自己的页面（今天、通知、自动任务、对话、开发、设置），和把各模块的页面收成一张表。加一个模块的界面等于加一个文件夹，再在表里加一行。
- server 这边：`/api/runs/:id/sources` 不再认识 `"calendar"`、`"mail"`。模块契约加了 `sourcesToday(world, read, reply)`：一次运行读过的东西按原样留着，每个模块说它自己的东西今天在哪（日历：事件现在的颜色；邮件：回复里点到的、还在邮箱里的信在 Mail 页上的键），主节点把各模块交回来的盖上去。已经不在的东西什么也不加。
- 第一版**不做**运行时加载：私有模块的界面还是和 Zirma 一起构建。要不要做成不重新构建也能加，等真有私有模块再定。

【后来做的】一次运行读过什么，也由各模块自己读：模块的 `sourcesRead` 说它的哪些工具算「读了用户的东西」，以及怎么把那些工具当时的输出读成记录（格式本来就是它自己的）。`run-sources.ts` 只负责从会话记录里找出这些工具的结果，交给各自的模块（H5）。

## 6. 用户能自己建什么、改什么

这份是内部结构，用户看不到。和用户有关的只有一条：私有模块（自己写的）能用同样的契约接进来，包括后台任务和桥；契约以外不需要改 Zirma 的代码。

## 7. 待定

三条都按建议定了（Bruce 2026-11-28）：

1. 桥放在哪：放进依赖的那一方（`modules/todo/src/bridges.ts`），等桥多了再单独放。
2. 事件之后的动作出错：只写日志；需要「一定送到」的照旧走对外队列。
3. 顺序：先第 2、3 节（去掉 server 里的模块特例），再第 4 节（性能），最后第 5 节（路由）。

还没定的：第 5.5 节（界面）整节。第 9 节按建议批准了（2026-12-03）。

## 8. 落地

| 步 | 内容 | 状态 |
|---|---|---|
| H1 | 契约加 `start`、`jobs.due`、桥；主节点的 `module-host.ts`；笔记的文件监听和整理、链接的自动归类、两座桥搬出 server；`cli.ts` 不再按名字找模块 | 已做，已合（#91） |
| H2 | 第 5.5 节：界面每个模块一个文件夹（`pages/<模块>/`，各有 `page.tsx`）；`sourcesToday` 钩子 | 已做，已合（#98） |
| H3 | 第 4 节：快照留到可能变了为止（`snapshots.ts`、`snapshotAfter`、`host.changed()`） | 已做，已合（#99） |
| H4 | 第 5 节：模块声明自己的地址（`routes`、`module-routes.ts`），笔记的五个地址搬进笔记模块 | 已做，已合（#100） |
| H4b | 第 5 节后半：主节点自己的地址也挪进同一张表（`routes/`），权限只从表里读 | 已做（2026-11-29），已合（#102） |
| H5 | 一次运行的来源和提醒也由模块自己交出（`sourcesRead`、`reminders`），server 不再按名字认模块 | 已做（2026-11-29），已合（#106） |
| H6 | 第 9 节：模块不直接查核心的表（`runState`、`savedLocale`、`listOutbound` 加 `action`，测试锁住） | 已批准（2026-12-03），已做，已合（#156） |

现在 server 里还按名字认模块的，只有两处组装用的清单：`cli.ts`（把模块和桥装起来）和 `migration-lock.ts`（列出随 Zirma 发的所有模块的迁移）。提醒也不认了（H5）：模块的 `reminders` 交出自己要提醒的东西、什么算休息日（待办，按用户的词）、提醒开着时多久读一次外面的服务（邮件，五分钟），`reminders.ts` 只负责收拢、排时间、发出去。

## 9. 模块不直接查核心的表（已批准，H6）

【事实】ARCHITECTURE §5.8 说模块只从 `@zirma/module-kit` 拿核心的东西，`module-types.test.ts` 锁住的是 import。可 SQL 绕过了这条线：模块和核心在同一个 SQLite 里，几个模块直接查了核心的表。2026-12-03 读代码找到的（不算测试）：

| 地方 | 查的是 | 想知道的 |
|---|---|---|
| `modules/notes/src/tidy.ts`（`tidyStates`）、`batch.ts`（`settle`）、`index.ts`（整理还在跑吗）、`connect.ts`（`settleConnects`） | `core_runs.state`，四处 | 我起的那一趟到哪了：还在跑，还是怎么结束的（用户停的不显示） |
| `modules/notes/src/index.ts`（`aboutWhenLocale`） | `core_settings` 里 `locale` 那一行 | 用户的语言存下来了没有（还没存时不建「关于你」那页） |
| `modules/mail/src/archive.ts`（`VISIBLE_MAIL`） | `core_outbound` 里还没送到的归档 | 哪些信已经归档、只是还没送到 Gmail（先从收件箱里藏起来） |
| `modules/calendar/src/write.ts`（`calendar.delete`） | `core_outbound` 里这个事件的「新建」 | 撤回一个还没送到的新建时，删除要排在它后面 |
| `modules/calendar/src/index.ts` 迁移 `calendar:6` | 改 `core_outbound` | 一次性的修数据，已经发出去了 |

问题：核心改一个表的列名或状态名（比如 run 多一个状态），这几处不会编译出错，只会悄悄算错；模块契约说「核心别的都可以改」，这里其实改不了。

【建议】核心的表只由核心读写，模块要知道的事从 `module-kit` 问，规则也用测试锁住：

1. **run 到哪了**：`module-kit` 加 `runState(world, runId): RunState | null`（没有这趟就是 null）。笔记的四处改成先读自己的表，再逐条问。这几张表都很小（开着的整理、批次、连接），不需要在 SQL 里 join。【2026-12-22 起不再给模块：一种差事怎样了，读它的差事单（[job-runs.md](job-runs.md)）；`module-types.test.ts` 锁住模块不再问运行、表里不再记运行的 id。】
2. **用户的语言存了没有**：`module-kit` 加 `savedLocale(world): Locale | null`，和 `userLocale` 放在一起；`userLocale` 照旧在没存时给英文。
3. **对外队列**：`module-kit` 导出已有的 `listOutbound`，加一个 `action` 条件。
   - 日历：用 `listOutbound(world, { module: "calendar", action: "add", states: ["queued", "sending", "done"] })`，在代码里按 payload 找这个事件最后一次新建。
   - 邮件：先用 `listOutbound` 拿到还没送到的归档，把 `账号:信的 id` 当一个 JSON 数组参数传进原来的查询（`NOT IN (SELECT value FROM json_each(?))`），排序和分页照旧在 SQL 里做。`VISIBLE_MAIL` 从一段 SQL 变成一个给出 SQL 和参数的函数，用它的三处跟着改。
4. **已经发出去的迁移不改**：`calendar:6` 是历史，改了会让已经跑过它的世界和新世界不一样。它留在白名单里，是唯一的例外。
5. **锁住**：`module-types.test.ts` 加一条：`modules/*/src` 里不许出现 `core_` 开头的表名，白名单只有 `calendar:6`。以后再有人这么写，测试就不过。

为什么不用别的做法：

- **核心出一个只读视图**（比如 `kit_runs(id, state)`），模块照旧在 SQL 里 join。省事，但视图本身就成了第二份要守的契约，列名改了照样不会编译出错。
- **模块自己记一份**（邮件给信加一列「正在归档」）。最干净，但「送不到」的最终结果（失败、不确定）是核心定的，模块要另外有个钩子才知道什么时候把信放回收件箱，契约反而变大。

用户看不到这次改动：行为不变，只是核心以后能放心改自己的表。
