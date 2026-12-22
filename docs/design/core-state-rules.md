# 核心的状态规则：每条只写在一处

> 状态：v0.1（2026-12-20），**已批准**（2026-12-22，Bruce：「都可以，合并后继续下一个」）。按第 7 节一步一个 PR 做。
> 起因：2026-12-20 的架构审查，第 1 条。运行（Run）和通知（Notice）各有一个写得不错的主文件，可它们的规则以 SQL 字符串的形式漏到了别的文件里：运行状态的分组有 11 种说法、散在十几处，通知的关闭和撤回散在 5 个文件里，已经有一处写到后来对不上了（1.2）。测试推动时间只能直接改表（1.3）。
> 依据：代码 `packages/core/src/{runs,notices,executor,events,conversations,proposals,result-delivery,reminder-notices,presence,automation-retries,schema,world}.ts`、`packages/server/src/{archives,module-host}.ts`、`packages/protocol/src/index.ts`、`packages/ui/src/{shell/today,shell/ask,pages/note/Notes,pages/note/answer,pages/mail/model,conversation/turnFacts,views/automations/Automations,voice/useQuickTalk}.ts(x)`，以 fbdf365c 为准（初稿依据 89c7f08，中间 core 只改了 executor 和 gate，行号已对过）。三种接口各由一个子代理按不同的约束独立设计（最小接口、最大灵活、照顾最常见的调用），本文取它们的长处合成一份（附录）。
> 标记：**【事实】** 读代码或跑脚本核实过；**【建议】** 本文的提案。没有标记的段落是【建议】。

## 0. 结论

一条原则，和 [notes-seams.md](notes-seams.md) 一样：**一条规矩只写在一处，别处都来问它。**

1. **运行的阶段。** 九个运行状态各归入五个阶段之一：排队、在做、在等你、中断、结束。阶段和几个由阶段拼成的分组（「在进行」「没结束」「要你处理」……）写在 `protocol` 里，主节点和界面都问它。别处不再列状态的集合（3.1）。
2. **通知只在 `notices.ts` 里变。** 通知离开「还开着」只有两条路：**结清**（那件事定了，记为 acknowledged）和**撤下**（那件事不再成立，记为 expired）。哪条路能关哪些通知由类型决定。一条结果通知不管从哪条路关掉，「欢迎回来」的汇总都在同一个事务里跟着重算（3.2）。这顺带修好了 1.2 那处不一致。
3. **世界有自己的时钟。** `openWorld` 可以传一个时钟，核心里的「现在」都问 `world.now()`。测试推进时钟，不再改表（3.3）。
4. **executor 只经 `runs.ts` 读运行。** 「我还握着它吗、要不要停」只有心跳一个答案（3.4）。

用户看得到的变化只有一处（第 4 节）。不加迁移。

## 1. 现在到哪了

【事实】

### 1.1 运行状态的分组，11 种说法

协议只有九个状态（`protocol/src/index.ts:86` `RUN_STATES`），没有分组。`runs.ts:135-143` 有四个分组，但都是私有的；`schema.ts:13` 另有一个 `UNFINISHED_RUN_STATES`。别处各写各的：

| 意思 | 写成的状态 | 写在哪 |
|---|---|---|
| 结束了（有结果） | completed, failed, cancelled | `runs.ts:135` `TERMINAL`；`runs.ts:771` 又写一遍 |
| 在等你 | waiting_input, waiting_permission | `runs.ts:136`；`executor.ts:502` |
| 被执行者握着 | running, cancelling, waiting_* | `runs.ts:138` `LEASED` |
| 租约到时会丢 | running, cancelling | `runs.ts:143` `LAPSING_SQL`；`executor.ts:502` |
| 现在能写世界 | running, cancelling（加上租约没过期） | `events.ts:53`，和 `runs.ts:374` 的 `owned()` 是两条规则 |
| 没结束 | queued, running, waiting_*, cancelling | `schema.ts:13` |
| 在进行 | queued, running, cancelling | `conversations.ts:66`；界面 `today.ts:106`、`Notes.tsx:71`、`answer.tsx:25`、`mail/model.ts:41`、`turnFacts.ts:7`、`ask.ts:28`、`Automations.tsx:21` |
| 要你处理 | waiting_*, interrupted | `conversations.ts:67` |
| 停了 | completed, failed, cancelled, interrupted | `proposals.ts:49`；界面 `useQuickTalk.ts:18` |
| 还能取消 | queued, running, waiting_*, interrupted | `server/archives.ts:30`、`:79` |
| 给模块的三态 | 没结束 / completed / 其余算 failed | `server/module-host.ts:22-28` |

加一个状态，或者把一个状态挪到另一组，要在 core、server 和界面里找这些字符串，编译器一个也查不出来。

### 1.2 通知：一半的生命周期在 `notices.ts` 外面

`notices.ts` 管建、交给出口、认领、放回、呈现、用户关掉、按期限过期。可另一半散在别处：

- **直接改通知表的状态**：`runs.ts:184-188`（问题答了，关掉这个运行的问题和中断通知）、`proposals.ts:71-78`（提议定了，关掉提议通知和提出它的运行的结果通知）、`result-delivery.ts:59-79`（换下旧的一期；`retirePreviousEditions` 和 `retireFailedEditions` 只差一个状态字符串）、`reminder-notices.ts:33`（撤回过时的提醒）、`presence.ts:119`（作废没人看过的旧欢迎）。
- **直接读通知表**：`runs.ts:239`、`result-delivery.ts:37`、`:82`、`:130`、`presence.ts:51`、`reminder-notices.ts:19`、`:28`。
- 「还开着」这组状态 `('pending','claimed','presented')` 或 `('pending','claimed')` 在 `notices.ts` 外面写了 13 遍。
- payload 里有一套没写下来的结构，六个文件用 `json_extract` 去读：`$.runId`、`$.proposalId`、`$.automationId`、`$.delivery`、`$.status`、`$.keys`。

**已经对不上的一处。** 用户关掉一条结果通知时（`notices.ts:184-195`），如果它是自动任务送进来的（`delivery = inbox`），「欢迎回来」的汇总会重算，因为汇总只数还开着的结果。`proposals.ts:71-78` 在提议定下时也会关掉同一条结果通知，却不重算。

用一个临时测试核实过（只在内存库里跑，不进仓库）：自动任务的运行提了一个提议、跑完，用户一小时后回来，欢迎汇总数到 1 条结果。

- 直接关掉那条结果通知，汇总变成 0；
- 改为拒绝那个提议，结果通知同样被关掉，汇总却还是 1。

### 1.3 时钟：测试只能改表

`runs.ts`、`notices.ts` 的函数都接受 `now`，可 executor（`drive`、`createRunDrain`）和它调用的路径用的是 `Date.now()`。核心里一共有 83 处 `Date.now()`。

所以测试要「让时间过去」，只能直接改表：

- `core.test.ts:124`、`:147`、`threads.test.ts:273`、`:279`、`:294` 把 `lease_until` 改到过去；
- `versions.test.ts:125`、`run-sources.test.ts:109` 直接改运行的状态和执行者；
- 笔记模块有 8 个测试文件用 `UPDATE core_runs SET state = 'running', lease_owner = 'test'` 伪造「一个运行正在进行」（`modules/notes/test/{merge,explain,connect,draft,tidy,marks,offer,put}.test.ts`），`tidy.test.ts:268-269` 直接把运行改成结束。模块不许读核心的表，它的测试却在写。

没有 `notices.test.ts`、`runs.test.ts`、`executor.test.ts`。

executor 还自己读运行表（`executor.ts:295`、`:437`、`:502`、`:540`）。其中 `:437` 的「是不是在取消」和心跳（`:255-263`）问的是同一件事，答案各算各的。

## 2. 通用语言

| 词 | 意思 | 不是什么 |
|---|---|---|
| 阶段（RunPhase） | 一个运行站在哪：排队（queued）、在做（working：running, cancelling）、在等你（waiting：waiting_input, waiting_permission）、中断（interrupted）、结束（ended：completed, failed, cancelled）。每个状态正好属于一个阶段 | 不是状态本身；单个状态照样可以直接比较 |
| 分组（RunGroup） | 几个阶段合起来、有名字的说法：在进行（going）、没结束（unfinished）、被握着（leased）、要你处理（needsYou）、停了（stopped） | 不是新状态 |
| 还开着（live） | 通知在 pending、claimed、presented 之一 | 不是 `isOpen`：那个指「现在没人握着它」 |
| 结清（settle） | 通知说的那件事被决定了：问题答了、中断的接着做或取消了、提议定了。通知记为 acknowledged | 不是用户关掉（那是 `acknowledgeNotice`，会记 `notice.acknowledged`） |
| 撤下（retire） | 通知说的那件事不再成立：换下的旧一期、过时的提醒、没人看过的旧欢迎。通知记为 expired | 不是到期过期（期限到了由 `notices.ts` 自己处理） |
| 世界的时钟 | `world.now()`：核心里「现在」的唯一来源 | 不管定时器什么时候跑；定时器照常用真实时间 |

## 3. 方案

### 3.1 运行的阶段

写在 `protocol` 里，界面、主节点、模块都从这里拿：

```ts
export type RunPhase = "queued" | "working" | "waiting" | "interrupted" | "ended";
/** 加一个状态，这一行编译不过，直到给它定一个阶段。 */
export const RUN_PHASE = {
  queued: "queued", running: "working", cancelling: "working",
  waiting_input: "waiting", waiting_permission: "waiting",
  interrupted: "interrupted", completed: "ended", failed: "ended", cancelled: "ended",
} as const satisfies Record<RunState, RunPhase>;
/** 由阶段拼成，所以它们之间不会互相矛盾。 */
export const RUN_GROUPS = {
  going: ["queued", "working"],
  unfinished: ["queued", "working", "waiting"],
  leased: ["working", "waiting"],
  needsYou: ["waiting", "interrupted"],
  stopped: ["interrupted", "ended"],
} as const satisfies Record<string, readonly RunPhase[]>;
export type RunGroup = keyof typeof RUN_GROUPS;
export function runIs(state: string | null | undefined, ...where: readonly (RunPhase | RunGroup)[]): boolean; // 不认识的状态答 false
```

核心里一个不引用别的文件的小文件 `run-phase.ts` 把它们写成 SQL：`inPhase("r.state", "going")` 得到 `r.state IN ('queued', 'running', 'cancelling')`。字符串由常量拼出，不带任何输入，所以语句缓存照常一条查询一条语句。

各处改成问它：

- `runs.ts` 的四个私有分组、`schema.ts:13` 的 `UNFINISHED_RUN_STATES`、`runs.ts:771`、`events.ts:53`（「现在能写世界」= 在做，加上租约没过期）、`executor.ts:502`、`conversations.ts:66-67`、`proposals.ts:49`。
- `server/archives.ts`：「还能取消」就是「没结束或中断」，即除了结束都算。cancelling 也算进去无妨，`requestCancel` 对它本来就什么也不做（`runs.ts:425`）。
- `server/module-host.ts` 的 `clockAt`：`runState` 加上 `runIs`。
- 界面的八处换成 `runIs(run.state, "going")` 等。
- module-kit 照旧给模块 `isRunUnfinished`，内部改为问 `runIs`；另外转出 `runIs`。

不收进来的：`result-delivery.ts:39` 的汇总规则（结果数 completed 和 failed，中断另算）和自动任务的「没办成」（failed 或 interrupted）。它们各是一条具体的业务规则，不是阶段，留在原处，只比较单个状态。

### 3.2 通知：结清和撤下

`notices.ts`，加上从 `result-delivery.ts` 搬出来的只读的汇总计算 `away.ts`（`awayResults`、`awayChanges`），是唯一写通知表、读通知 payload 的地方。新增的接口：

```ts
/** 那件事定了。通知记为 acknowledged。 */
export type Settled =
  | { waitingOn: string }                                 // 这个运行的问题和中断通知
  | { proposal: { id: string; runId: string | null } };   // 提议的通知，和提出它的运行的结果通知
/** 那件事不再成立。通知记为 expired。 */
export type Retired =
  | { editionsOf: string; status: "completed" | "failed"; except: string } // 一个自动任务换下的旧一期
  | { remindersNotIn: ReadonlySet<string> }                                // 说的东西都已不在的提醒
  | { unshownWelcomes: true };                                             // 没人看过的旧欢迎
export function settleNotices(db: DatabaseSync, about: Settled, options?: { now?: number }): number;
export function retireNotices(db: DatabaseSync, about: Retired, options?: { now?: number; recaps?: boolean }): number;
/** 读：这个运行告诉过用户没有（runs.ts:239）；等着用户的有几条（欢迎的汇总）；最近提醒过哪些东西。 */
export function toldAboutRun(db: DatabaseSync, runId: string): boolean;
export function waitingOnYou(db: DatabaseSync, now: number): number;
export function remindersToldSince(db: DatabaseSync, since: number): Set<string>;
```

已有的建、交给、认领、放回、呈现、`acknowledgeNotice`、`tellInWelcome`、列出，签名都不变。

**规矩**（写在 `notices.ts` 开头，`notices.test.ts` 逐条测）：

1. 只能在世界事务里调。不在事务里就抛错。
2. 已经 acknowledged 或 expired 的通知不再改状态。唯一的例外照现在的行为：换下的旧一期，不管什么状态，`delivery` 都改成 `history`。
3. 关掉时清掉握着它的出口和期限，写 `updated_at`。
4. **一条送进收件箱的结果通知，不管从哪条路离开「还开着」（用户关掉、结清、撤下），覆盖它的「欢迎回来」汇总都在同一个事务里重算。** `recaps: false` 只留给锁住的迁移 core:20，保持它现在的行为。
5. 返回离开「还开着」的条数。没碰到任何通知时返回 0，不抛错。
6. 先结清，再建替代它的通知。`interrupt()` 现在就是这个顺序：先关问题，再建中断通知。

结清和撤下分成两个函数，是为了让「问题被撤下」「旧一期被结清」这种错写不出来：类型里根本没有这两种组合。

**系统关通知不记事件。** 现在就不记，本文不改：

- 每一次系统关通知，都和造成它的那个事件在同一个事务里：`run.answered`、`run.completed`、`run.resumed`、`proposal.*`、`presence.returned`……设备一看到那个事件就会刷新，通知的 `runId`、`proposalId` 也说明了为什么关。
- `notice.acknowledged` 的意思是「用户关掉的」（actor 是 user），`attention.test.ts` 就是这么测的。系统关的也记成它，事件日志就说错了。

有一个小缺口【事实】：设备只在有新事件时刷新（`server/routes/world.ts:97-112`），而提醒那一趟如果只撤回、不新提醒，整个事务里没有事件。被撤回的提醒只可能是还没呈现的（pending 或 claimed），所以影响只是一个出口可能晚一点才把它拿掉。本文记下，不修。

**锁住的迁移。** core:20 的 `migrateResultDelivery` 按函数名调用 `resultDestination`、`retirePreviousEditions(db, id, runId, false)`、`awayChanges`、`awayResults`，它的源码有指纹，不能改。所以：

- `retirePreviousEditions` 留着原来的名字和签名，变成一行：`retireNotices(db, { editionsOf, status: "completed", except }, { recaps: updateWelcomes })`。`retireFailedEditions` 删掉，`runs.ts` 直接调 `retireNotices`。
- `migrateResultDelivery` 原样搬进一个只放锁住的迁移的文件，那个文件从各处 import 它要的四个名字，源码一个字不变，指纹不变。这样 `result-delivery.ts` 里就没有通知表的 SQL 了。
- 新写的 SQL 只用 core:1 就有的列，在旧世界上照样能跑。

**索引照旧用得上。** 按运行找结果通知的语句写成 `kind = 'run_result' AND json_extract(payload, '$.runId') = ?`，走 `core_notices_run_result`。提议那一条原来是一个 `OR`，拆成两条语句，各走各的索引。其余按状态的走 `core_notices_state`。

**守护测试。** `packages/*/src` 和 `modules/*/src` 里，只有 `notices.ts`、`away.ts`、`schema.ts` 和放锁住的迁移的那个文件可以出现 `core_notices`。

### 3.3 世界的时钟

```ts
export function openWorld(path: string, migrations: readonly Migration[], options?: { clock?: () => number }): World;
export interface World { /* 原有的 */ now(): number }  // 不传时钟就是 Date.now
```

- 核心里的 `options.now ?? Date.now()` 和 `now = Date.now()` 改成 `world.now()`。默认参数可以引用前面的 `world`。只拿到 `db` 的函数（`appendEvent`、`createNotice`、3.2 的几个）经一个内部的 `nowOf(db)` 去问：`openWorld` 登记的一张 WeakMap，没登记过就用 `Date.now`。
- `drive` 和 `createRunDrain` 不再自己取时间：心跳、`finishRun`、租约检查（`assertRunStillOwned`）、告诉引擎的今天和此刻，都问 `world.now()`。
- `options.now` 留着：调用的人照样可以指定一个时刻，和仓库现在的写法一致。
- 定时器照常用真实时间。时钟只回答「现在几点」，不决定代码什么时候跑。
- `homedir()`、`existsSync` 不做接缝：测试本来就用临时文件夹。

测试里这样用，不需要新的导出：

```ts
let skew = 0;
const w = openWorld(":memory:", CORE_MIGRATIONS, { clock: () => Date.now() + skew });
// ……
skew += 3_600_000;   // 合上盖子一小时
sweepRuns(w);
```

**测试里「一个正在进行的运行」走正式的路**：`submitRun` 再 `claimNextRun(world, "test")`，就是 executor 自己接活的那一步。笔记模块的 8 个测试改成这样，不再写核心的表。模块的 `package.json` 里 `@zirma/core` 本来就是测试用的依赖。

### 3.4 executor 只经 `runs.ts` 读运行

- `:437` 的 `abortIfCancelled` 删掉。心跳已经在问「我还握着它吗、要不要停」（`heartbeatRun` 返回 `cancelRequested`，握不住就抛错）。收到 `run.cancel_requested` 事件时、开始跑之前，各打一次心跳就行。行为上的差别：这两个时刻会多续一次租约，丢了租约会更早发现；运行最后落到的状态不变。
- `:502` 数名额：用 3.1 的 `inPhase("state", "working")` 和 `inPhase("state", "waiting")`。
- `:295`（是不是还在等这个权限问题）和 `:540`（插话只在 running 时收）：由 `runs.ts` 给一个读函数 `waitingRequest(world, runId)`，答这个运行正在等的问题或者 null；插话用 `runState`。

### 3.5 不变的

- 运行的状态机、租约、心跳、取消、重启后中断，规则都不变。
- 通知的状态、谁拿到、什么时候送达，都不变。哪些关成 acknowledged、哪些关成 expired，都照现在。
- 不加迁移，不加列，不需要 `reviewed` 标签。
- 协议的线上格式不变：只是多导出几个常量和一个函数，较老的设备不受影响。

## 4. 用户看到的

- 自动任务提了一个提议，你在离开时它跑完了；你回来以后，在别处接受或拒绝了这个提议，「欢迎回来」不再把那条结果算作还没处理的。
- 除此之外，看到的、听到的都不变。

## 5. 「人在控制」的三问

- **知道。** 「欢迎回来」说的数字和实际一致了（第 4 节）。别的都不变。
- **决定、撤回。** 不变。

用户能自己建什么、改什么：不涉及。这是内部的整理，不增加也不减少用户能建、能改的东西。

## 6. 测试

新增：

- `protocol` 旁的 `run-phase.test.ts`：每个状态正好属于一个阶段；每个分组和 1.1 表里原来的那组状态一样（先把现在的行为钉住，再换写法）。
- 守护测试：源码里除了 `protocol`，不许把两个以上的运行状态列在一起（数组、Set 或 SQL 的 `IN`）。只比较一个状态可以。`core_notices` 只许出现在 3.2 列的那几个文件里。
- `notices.test.ts`：3.2 的六条规矩，每条一个测试；结清和撤下各种对象各一个；旧世界上经 `retirePreviousEditions` 跑的那条路。
- `executor.test.ts`：推进时钟让租约过期、等你回答时合上盖子、取消，都不改表。
- 回归测试（第 7 步）：自动任务的运行提了提议，用户回来，欢迎汇总数到 1；拒绝提议以后变成 0。就是 1.2 那个临时测试，在改之前会失败。

改掉的直接写表：1.3 列的 `lease_until` 五处、`versions.test.ts:125`、`run-sources.test.ts:109`、笔记的 8 个文件和 `tidy.test.ts:268-269`。留下的只有搭旧世界的几处：`threads.test.ts:89`（core:21 以前，`finishRun` 写不了 `unread_reply_id`）、`result-delivery.test.ts:86`、`:152`、`core.test.ts:424-425`。

每一步都跑 `npm test`、`npm run typecheck`、`npm run lint`。第 2 步碰了界面，再跑用到这些页的浏览器测试。

## 7. 搭建顺序

每一步一个 PR，单独能合，合完测试全绿。

| 步 | 内容 | 行为变化 |
|---|---|---|
| S1 | 3.1：`protocol` 的阶段和分组、`run-phase.ts`、core 和 server 改成问它、`run-phase.test.ts` | 无 |
| S2 | 3.1：界面的八处、module-kit 转出 `runIs` | 无 |
| S3 | 3.3 和 3.4：世界的时钟、executor 只经 `runs.ts` 读运行、`executor.test.ts`、改掉 `lease_until` 那几处 | 3.4 的多续一次租约 |
| S4 | 3.3：测试里的运行走 `claimNextRun`（笔记 8 个文件、`tidy`、`versions`、`run-sources`） | 无（只改测试） |
| S5 | 3.2：结清、撤下、三个读函数、`away.ts`、搬锁住的迁移、`notices.test.ts`、守护测试；改 runs、result-delivery、reminder-notices、presence | 换下的旧一期会写 `updated_at`；服务器和界面都不读它 |
| S6 | 3.2：`proposals.ts` 改用 `settleNotices({ proposal })`，加回归测试 | 第 4 节那一处 |

S6 单独一步，是为了让修 bug 的那一处在一个 PR 里看得清楚。

## 8. 不在本文

- 自动任务的规则散在 `runs.ts`、`result-delivery.ts`、`automation-retries.ts`、`automations.ts`：重试、连续失败、换下旧一期、给运行起名字，以及用请求 id 传意思（`auto:<id>:<slot>:r<n>`、`.revise`）。这是审查的另一条，之后单写。
- 运行能做什么的权限，散在四处（审查第 2 条）。
- 运行状态的转移表和非法转移的检查。现在没有非法转移，先不加。
- 给每种通知的 payload 写类型，和给通知加一张「说的是什么」的表（要迁移）。等真有模块要发自己的通知时再说。
- 提议过期或被模块撤回时，它的通知关成 expired 而不是 acknowledged。这是行为变化，`acknowledgeNotice` 对已过期的通知会抛错，要单独想。
- 上面 3.2 记下的提醒刷新的小缺口。

## 9. 本文替你定了的

都按「先照现在的行为，改动要说出来」定的。不同意哪条，说一声就改：

1. 阶段放在 `protocol`，界面和主节点共用一份。界面里八处一样的集合，正是因为没有这一份。
2. 只给五个分组起名字（在进行、没结束、被握着、要你处理、停了），都由阶段拼成。别的组合在调用处直接列阶段。
3. 系统关通知不记事件（3.2 的理由）。
4. 测试用的时钟不单独导出，测试自己写一个带偏移的闭包；测试里的运行走正式的 `claimNextRun`，不加测试专用的入口。
5. executor 的取消检查并进心跳（3.4），接受「多续一次租约」这点行为变化。

## 10. 批准以后要跟着改的文档

- [ARCHITECTURE.md](../ARCHITECTURE.md) 5.2 节：状态机下面加一句，阶段和分组在 `protocol`；5.3 节：通知离开「还开着」只有结清、撤下、用户关掉、到期四条路，都在 `notices.ts`。
- [README.md](README.md)：「自动任务、联网、引擎和模块」一节加本文一行。

## 附录：三种设计怎么取舍的

三个子代理拿到同一份材料，各按一条约束设计：

- **最小接口**：五个阶段，一个关通知的函数（参数里选 acknowledged 还是 expired），带偏移的测试时钟，心跳兼管取消，守护测试。
  - 本文取了：阶段、欢迎汇总那条规矩、守护测试、心跳、不加测试导出。
  - 没取：一个函数加一个参数，能写出「把问题撤下」这种错误组合。
- **最大灵活**：每个状态列出它属于哪些组，再加一张转移表；通知用一套查询条件（种类、对象、排除、按字段匹配、自定义过滤），每种通知可以挂反应函数；系统关通知也记事件；可选一张「说的是什么」的表。
  - 本文取了：查到的那个小缺口（3.2）。
  - 没取：查询条件让调用的人重新写 payload 的字段名，那套隐藏的结构又漏回去了；反应函数只有一个用处，是假想的接缝；转移表现在没有要防的错。
- **照顾最常见的调用**：十个有名字的分组，结清和撤下两个函数，测试专用的导出（时钟、`startRun`）。
  - 本文取了：结清和撤下，core:20 的 `recaps` 照原样保留。
  - 没取：十个互相独立的分组，要靠一组定律测试才能保持一致，由阶段拼出来就不需要；测试专用的导出，因为正式的 `claimNextRun` 已经够用。
