# 没人在时的规矩：写在工具身上，默认关着

> 状态：v0.1（2026-12-22），**已批准**（2026-12-22，「都批准」：第 9 节四条都按建议）。U1（3.1–3.3）、U2（3.4）都已做。
> 起因：2026-12-20 的架构审查第 2 条，2026-12-22 复查时仍在。两条安全规矩在出错时是放行的：哪些工具自动任务不能用，靠一张按名字写的排除表；Zirma 自己的数据文件夹，靠组合根记得传进来。两处都是忘了、改了名，就悄悄放开，没有测试会失败。
> 依据：代码 `packages/server/src/{profiles,home}.ts`、`packages/module-kit/src/index.ts`、`packages/core/src/{executor,gate,stage,legacy}.ts`、`modules/notes/src/tools.ts`、`packages/server/test/memory.test.ts`，以 07e3b16d 为准。
> 标记：**【事实】** 读代码或跑过核实；**【建议】** 本文的提案。没有标记的段落是【建议】。

## 0. 结论

一条原则：**安全的规矩跟着它管的东西走，忘了写的时候是关着的。**

1. **工具自己说要不要你在。** 问你问题的、改只有你能定的事的（你的自动任务、范围、偏好、Zirma 记住的关于你的事），在定义的地方标 `needsUser: true`。按名字写的排除表删掉（3.1）。
2. **executor 一处把关。** 没人在的运行（自动任务、模块的后台任务），executor 交给引擎之前就拿掉标了 `needsUser` 的工具。哪个能力档忘了过滤，也拿不到（3.2）。
3. **自动任务能用哪些工具，钉成一张表。** 测试逐个列出名字。新加一个工具、改一个名字，测试就失败，加的人得看一眼再决定（3.3）。
4. **Zirma 的数据文件夹由核心自己知道。** 两个阶段的、早先名字的、`ZIRMA_DATA_DIR` 指的，核心都自己算出来，一律先问。组合根只能再加，不能少（3.4）。

用户看到的不变。不加迁移。

## 1. 现在到哪了

### 1.1 「这个运行能用什么」分四层，两层出错时放行

【事实】四层各答一个问题，不是重复：

| 层 | 在哪 | 答什么 | 出错时 |
|---|---|---|---|
| 工具的级别 | `module-kit/src/index.ts:54-57`，每个 `ModuleTool` 必填 `level` | 这件事要多少同意：只读、本地可逆、批量、不可逆、对外 | 关着：`level` 必填，类型不让漏 |
| 能力档 | `server/src/profiles.ts:265-281`、`module-kit` 的 `jobProfiles`（`:528`） | 哪一种运行拿到哪些工具 | **放行**：自动任务靠 `UNATTENDED_EXCLUDED` 按名字排除（1.2） |
| executor | `core/src/executor.ts:277` | 没人在时，运行想问你就直接失败 | 关着 |
| 门 | `core/src/gate.ts`，`Situation` | 引擎自带的工具（文件、命令、MCP）每次放不放 | **放行**：`protectedDirs` 可以不传，不传就是空（1.3） |

本文只改放行的两层，四层的分工不动。

### 1.2 按名字排除：改个名就放开了

【事实】`profiles.ts:29`：

```ts
const UNATTENDED_EXCLUDED = new Set(["ask_user", "automation_add", "automation_update", "area_add", "preference_add", "preference_remove", "note_forget"]);
```

自动任务的能力档（`:268`）拿到所有只读、本地可逆的工具，再去掉这七个名字。这七个工具定义在别处：`ask_user` 在 `module-kit:614`，`automation_*`、`area_add`、`preference_*` 在 `module-kit:751-832`，`note_forget` 在 `modules/notes/src/tools.ts:432`。写工具的人看不到这张表。

- 表里的名字不存在了，什么都不报。
- 用临时改名核实过（只在本地改，没提交）：把 `note_forget` 改成 `note_unlearn`，`memory.test.ts` 第 63 行「自动任务不能忘记」照样通过，它按旧名字去查，查到的是 `undefined`。失败的是第 66 行助手调用它的地方，改名的人会顺手把那一行改掉，排除表里的旧名字却没人提醒。这时自动任务就能删掉 Zirma 记住的关于你的事。
- 新加一个只有你能定的工具（比如以后的「取消订阅」），也得有人记得来这张表加名字。

### 1.3 Zirma 自己的文件夹：组合根不传就不保护

【事实】`gate.ts:119` 的 `protectedDirs?` 是可选的，`sensitivePath`（`:135`）不传就当空表。`executor.ts:217` 的选项也是可选的。现在只有 `home.ts:191` 传了：这次的数据文件夹、两个阶段的、早先两个名字（Isocline、Alfred）的。

- Mac 上两个阶段的默认位置另有一道：`gate.ts:129` 的敏感地点表写死了 `Library/Application Support/Zirma` 和 `Zirma Dev`。
- 没有那一道的：Linux、`ZIRMA_DATA_DIR` 指的地方（`npm run trial` 的临时世界就是这样）、早先名字的文件夹。哪天多一个组合根（一个命令行工具、一个测试用的主节点）忘了传，运行读这些地方就不再问你，那里面有世界的数据库和你的设置。

## 2. 通用语言

- **有人在的运行**：你在对话里让它做的。它能问你。
- **没人在的运行**：自动任务按时间表起的，模块的后台任务（整理、编译）。能力档标 `unattended`。它不能问，只能提议。
- **要你在的工具**（`needsUser`）：只给有人在的运行。两种：它要问你（`ask_user`）；它改的是只有你能定的事（你的自动任务、范围、偏好，Zirma 记住的关于你的事）。和级别无关：`note_forget` 是本地可逆的，照样要你在。
- **Zirma 的数据文件夹**：世界、设置、技能所在的文件夹。两个阶段各一个，早先的名字各一个，`ZIRMA_DATA_DIR` 可能再指一个。

## 3. 方案

### 3.1 工具自己说要不要你在

```ts
// core executor.ts，RunTool 加一项；module-kit 的 ModuleTool 加同一项，bindTool 原样带过去
/** Only for a run someone is there for: it asks the user, or it changes what only the user decides (their
 * automations, areas, preferences, what Zirma remembers about them). An unattended run is never given it. */
needsUser?: true;
```

- 七个工具在定义的地方加 `needsUser: true`：`askUserTool`、`automation_add`、`automation_update`、`area_add`、`preference_add`、`preference_remove`（都在 `module-kit`），`note_forget`（笔记模块）。
- `ModuleTool` 的文档里写一句：定 `level` 的时候想一下这件事是不是只有用户能定。
- `profiles.ts` 的 `UNATTENDED_EXCLUDED` 和那行 `filter` 删掉。

为什么是可选的一项，不是每个工具必填：现有工具里只有这七个要你在，必填的话几十个工具定义都要改，而 `level` 已经逼写工具的人想过「要多少同意」。漏标的兜底是 3.3 那张表。

### 3.2 executor 一处把关

`createRunDrain` 跑一个 `unattended` 的能力档时，交给引擎的工具先拿掉 `needsUser` 的：

```ts
const tools = profile.unattended ? profile.tools.filter((tool) => !tool.needsUser) : profile.tools;
```

- 自动任务和模块的后台任务都走这里。哪个能力档拼工具时忘了过滤，也拿不到。
- `:277` 那道（没人在时问你就失败）留着，是第二道。

### 3.3 自动任务能用哪些工具，钉成一张表

`server/test/profiles.test.ts` 新增：开一个带全部内置模块的主节点，取自动任务能力档在 executor 过滤之后的工具名，和测试里写的一张表逐个比。模块后台任务的每个能力档也一样。

- 新加一个工具，或者改了名字，这张表就对不上，测试失败。加的人得在表里加上它，就会看到「自动任务能用它」这件事，再决定要不要标 `needsUser`。
- 表里写一句注释说为什么有这张表，免得以后被当成多余的快照删掉。

### 3.4 Zirma 的数据文件夹由核心自己知道

```ts
// core stage.ts
/** Every folder Zirma keeps its data in, as far as this machine can tell: ZIRMA_DATA_DIR, both stages', and the
 * folders of the product's earlier names. A run always asks before reading any of them. */
export function zirmaDataDirs(env?: NodeJS.ProcessEnv, platform?: string, home?: string): string[];
```

- executor 算 `Situation.protectedDirs` 时，用 `zirmaDataDirs()` 加上选项里给的。选项的意思变成「再加几个」。
- `Situation.protectedDirs` 和 `sensitivePath` 的第三个参数改成必填。门是纯函数，executor 一定填它。
- `home.ts:191` 只传它自己的 `dataDir`（测试的主节点开在临时文件夹，不在环境变量里）。早先名字的那几行搬进 `zirmaDataDirs`。

### 3.5 不变的

- 四级权限、每种运行拿到的工具（除了上面七个本来就拿不到的）、门的那张表，都不变。
- 自动任务照样不能问、不能改你的规则，只是这件事不再靠名字。
- 运行读你的数据文件夹之前照样问；多保护的只是组合根以前可能漏传的那几个。

## 4. 用户看到的

没有变化。

## 5. 「人在控制」的三问

- **知道**：不变。
- **决定**：只有你能定的事（自动任务、范围、偏好、忘掉什么），以后改名、加新工具都不会悄悄交给没人看着的运行。
- **撤回**：不变。

用户能自己建什么、改什么：不涉及。

## 6. 测试

- `core` 的 `executor.test.ts`：一个 `unattended` 的能力档里放一个 `needsUser` 的工具，引擎拿到的工具里没有它；有人在的能力档里有。
- `server/test/profiles.test.ts`（3.3）：自动任务的工具表、模块后台任务的工具表；七个工具都标了 `needsUser`；助手的能力档里它们都在。
- `gate.test.ts`：`zirmaDataDirs` 在 Mac 和 Linux 上各算出什么；不给选项时 executor 照样保护 `ZIRMA_DATA_DIR` 和早先名字的文件夹。
- 1.2 的改名核实写成测试：把一个标了 `needsUser` 的工具换个名字放进自动任务的能力档，引擎照样拿不到。

每一步都跑 `npm test`、`npm run typecheck`、`npm run lint`。

## 7. 搭建顺序

| 步 | 内容 | 行为变化 |
|---|---|---|
| U1 | 3.1 到 3.3：`needsUser`、executor 过滤、删排除表、钉住的表 | 无 |
| U2 | 3.4：`zirmaDataDirs`，`protectedDirs` 必填 | 组合根没传的那几个文件夹也会先问 |

两步各一个 PR，单独能合。

## 8. 不在本文

- 四层权限合成一层。它们答的是不同的问题（1.1），合起来反而要在一处同时懂级别、能力档和引擎的工具。
- 有人在的能力档（助手、开发会话）的工具清单。
- 模块后台任务以后要是真需要一个 `needsUser` 的工具，那是它不该没人在时跑，要单写。
- 提议过期时通知关成什么（[core-state-rules.md](core-state-rules.md) 第 8 节）。

## 9. 本文替你定了的

1. `needsUser` 是可选的一项，不是必填（3.1 的理由），漏标靠 3.3 的表兜住。
2. 把关放在 executor，不放在每个能力档。
3. 3.3 的表是故意要人手改的：多一个工具，多一行。
4. 数据文件夹的表搬进核心，组合根只能加不能减。

## 10. 批准以后要跟着改的文档

- [ARCHITECTURE.md](../ARCHITECTURE.md) 5.2 节的权限表下面加一句：要你在的工具在定义处标 `needsUser`，没人在的运行由 executor 拿掉。
- [README.md](README.md)：「自动任务、联网、引擎和模块」一节加本文一行。
