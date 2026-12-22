# 拒绝只有一种样子

> 状态：v0.1（2026-12-22），**已批准**（2026-12-22，「都批准」：第 9 节各条都按建议）。R1–R5 都已做完。
> 起因：2026-12-20 的架构审查第 3 条，2026-12-22 复查时仍在。模块说「不行」有七种样子，界面为每一种各写一套读法。有几处读错了：拒绝被当成成功，或者理由丢了，用户看到的是什么都没发生，或者只有一句「没做成」（1.3）。
> 依据：代码 `modules/{notes,calendar,mail,todo,links}/src`、`packages/module-kit/src/index.ts`、`packages/server/src/{wire,http}.ts`、`packages/server/src/routes/modules.ts`、`packages/core/src/commands.ts`、`packages/protocol/src/index.ts`、`packages/ui/src/{failure,api}.ts`、`packages/ui/src/shell/{calendarRefusal,useOpAnswer,useRun}.ts`、`packages/ui/src/pages/note/*`，以 de4cbaa6 为准。七种样子和界面的读法由一个只读的子代理逐个盘点；1.3 列的问题我自己读代码核实过。
> 标记：**【事实】** 读代码核实过；**【建议】** 本文的提案。没有标记的段落是【建议】。

## 0. 结论

一条原则：**说「不行」只有一种方式：抛出一个带 code 的拒绝。** 回答只装做成了的结果。

1. **模块抛 `Refused`。** module-kit 现有的 `RouteRefusal`（模块的地址已经在用）改名为 `Refused`，op、查询、地址都用它。code 必填，只能是 `protocol` 里 `RefusalCode` 列的那些（3.1）。
2. **服务器照旧翻成 4xx。** `{ error, code, detail? }`，状态码由 code 定（3.2）。
3. **界面只有一条读法。** 一切拒绝都是 `ApiError`，`failure.ts` 按 code 说话。`WHY` 的类型是 `Record<RefusalCode, Key>`：加了 code 没写话，类型检查不过（3.3）。
4. **拒绝不再被当成做完的命令记下来。** 抛出时事务回滚，同一个请求 id 再来会重新判断（3.4）。

用户看到的变化：现在被吞掉或只说「没做成」的几处，会说出原因（第 4 节）。不加迁移。

## 1. 现在到哪了

### 1.1 七种样子

【事实】op 的回答原样放进 `200 { result, replayed }`（`server/routes/modules.ts:12-18`），`runOp` 不看它（`module-kit:500-515`），所以拒绝也是 200。查询同样。

| 样子 | 谁在用 | 有没有给机器读的 code |
|---|---|---|
| A. 抛出，变成 4xx `{ error, code? }` | 邮件的标签、待办的冲突、笔记的地址（`RouteRefusal`）、服务器的 `HttpError` | 有时有 |
| B. 200 `{ error: "<code>" }` | 日历的 retime/create/edit/delete、`calendar.event` 和 `mail.message` 查询 | code 放在 `error` 里 |
| C. 200 `{ error: "<英文>" }` | 日历的 add/move/respond、`mail.send`、待办的 update/complete/delete/accept、所有 `link.*` | 没有 |
| D. 200 `{ error, code }` | 笔记的 `refusing` 包着的十几个 op 和几个查询 | 有 |
| E. 200 `{ ok: false, reason }` | 笔记的撤销、丢弃、层、整理、放进页 | reason 就是 code |
| F. 200 `{ ok: false }` | 笔记的批量停、继续、重试、撤销 | 没有 |
| G. 409 `{ ok: false, reason }` | 笔记的保存、记一笔、整理、规整、批量、网页 | reason |

同一个 op 可能两种都回：被 `refusing` 包着、里面又回 E 的（撤销、丢弃、收下、交还、建议、整理），领域规则拒绝时是 D，别的拒绝是 E。

### 1.2 界面的读法

【事实】`failure.ts` 有 `refusal()` 和 `opResult()`（读 A、C、D），`calendarRefusal.ts` 读 B，`useOpAnswer.ts` 原样转型（D 或 E），`Notes.tsx` 里按 `!answer.id`、`answer.ok === false`、`answer.code === "exists"`、`answer.error` 分别判断的有二十来处，另有十来个页面各自转型。`protocol` 有 `ErrorResponse`（`:776`），只有服务器在用，界面的 `api.ts:57` 自己转型。没有 op 拒绝的类型。

### 1.3 已经读错的地方

【事实】下面几处我逐个读代码核实过：

1. **撤销被拒绝时什么都不说。** `note.undo` 被 `refusing` 包着（`ops.ts`），修改记录不在了、改回去会撞名，都回 D：`{ error, code }`。`Notes.tsx:740` 只看 `answer.ok === false`，所以这时不提示，页面刷新一下，撤销没做成。盘点里同样只看 `ok` 的还有 `Notes.tsx:309、420、689、779、897、910`、`PutChat.tsx:40`、`KeptReceipt.tsx:50`。
2. **交还的理由丢了。** `note.return` 拒绝时回 E（`{ ok: false, reason }`），`Notes.tsx:927` 交给 `refusal()`，它只认 `error` 和 `code`，用户只看到「没做成」。
3. **日历的 code 有一个没有话。** `calendar.create` 标题为空时回 `{ error: "nothing" }`（`write.ts:193`），`calendarRefusal` 的表里没有 `nothing`，`Today.tsx:470` 只能说「没做成」。
4. **`not_found` 被切成 `found`。** `failure.ts` 的 `whyOf` 找不到整个 code 时，去掉第一个下划线前的部分再找，笔记的 `not_found` 就成了 `found`，也找不到。
5. **拒绝被当成做完的命令。** `runCommand` 把 op 的回答原样记进 `core_commands`（`commands.ts:40-43`），拒绝也记。同一个请求 id 再来，回放的是当时的拒绝，哪怕情况已经变了。

盘点还列了几处，我没逐个核实，搭建时每一步先核实再改：`note.icon` 的回答没人读、`note.page` 的拒绝变成普通的 `Error`（于是说「出错了」而不是原因）、`note.file_page` 的拒绝没检查、`PUT_WHY` 缺 `zirma` 和 `other_page`、提议执行时 `applyStep` 把 code 丢了（`module-kit:620`）。

## 2. 通用语言

- **拒绝（Refused）**：一件事这次不做，原因说得出来（不存在、撞名、已经变了、没有权限……）。什么都没改。
- **code**：拒绝的原因，给机器读，一个词：`missing`、`exists`、`changed`。界面按它说话，用户的语言。
- **words**：拒绝附带的英文一句，给日志和模型看，界面不拿它当正文（`failure.ts` 现在就是这样：放进提示的小字）。
- **detail**：少数拒绝要带的东西，比如保存撞上别人改过时的当前文本。

## 3. 方案

### 3.1 模块抛 `Refused`

```ts
// protocol：一份 code 表，模块和界面共用
export const REFUSAL_CODES = ["missing", "exists", "invalid", "changed", "conflict", "state", "busy", "no_permission", "reconnect", /* …按盘点补齐 */] as const;
export type RefusalCode = (typeof REFUSAL_CODES)[number];

// module-kit：RouteRefusal 改名，变宽
export class Refused extends Error {
  override readonly name = "Refused";
  constructor(readonly code: RefusalCode, words: string, readonly detail?: Record<string, unknown>, readonly status?: number) { super(words); }
}
```

- op、查询、地址拒绝时都 `throw new Refused(...)`。回答里不再有 `error`、`ok: false`、`reason`。
- code 是共用的一小组词，不加模块前缀。现有的码按意思归进去：`not_found` 和日历的 `gone` 归 `missing`，`no_write` 和 `not_yours` 归 `no_permission`，`bad_time` 和 `nothing` 归 `invalid`。哪个模块真需要一个新的词，就加进 `REFUSAL_CODES`，3.3 会逼着同时写话。
- 笔记的 `LibraryError`、待办的 `TodoConflictError`、邮件的 `MailLabelError` 在模块边界换成 `Refused`，模块里面照用。
- 工具：领域函数抛出的 `Refused` 到了工具那层，照现在的样子变成给模型读的一句（英文 words）。模型看到的不变。

### 3.2 服务器照旧翻成 4xx

`wire.ts` 的 `statusOf` 认 `Refused`，和现在认 `RouteRefusal` 一样：

- 状态码：给了就用；没给按 code 定：`missing` 404，`exists`、`changed`、`conflict`、`state`、`busy` 409，`no_permission` 403，其余 400。
- body：`ErrorResponse` 加一个 `detail?`，`code` 的类型收紧成 `RefusalCode`（服务器自己的 `HttpError` 见第 8 节）。
- 提议执行一步时抛的 `Refused`，`applyStep` 不再转成普通的 `Error`，code 留在提议的结果里。

【R1 做成的样子】`ErrorResponse.code` 留作 `string`，没有收紧成 `RefusalCode`：核心和服务的拒绝（第 8 节）也用这一项，它们的 code 有自己的词和前缀。前缀列成 `protocol` 的 `REFUSAL_PREFIXES`，`wire.ts` 的 `REFUSALS` 表只能用这几个，界面也只认这几个（3.3）。

【R2 做成的样子】日历页面要分开说的几种拒绝，靠 `detail` 分：`no_permission` 带 `{ organizer: false }` 是别人组织的日程，不带是这个日历不能改；`invalid` 带 `{ field: "when" }` 是时间不对。`calendar.edit` 什么都没改时不算拒绝，回 `{ queued: null }`。界面的 `ApiError` 带上了 `detail`。

【R3 做成的样子】
- 笔记的每个 op 和查询在 `ops.ts` 的末尾统一过一道 `refusing`（`context.ts`）：库的 `LibraryError` 在这里换成 `Refused`，地址（`routes.ts`）用的也是它。
- 撤销、Zirma 页上的几个动作（删一行、收下、交还）、整理的收下和撤回、丢弃空页、批量的停、继续、重试、撤回、层级的排序：领域函数自己抛 `Refused`。整理的撤回现在要么全撤回，要么什么都不动。
- 「放进页面」（`put.ts` 的 `PutAnswer`）留作模块自己的结果：工具和规整要按原因给模型说不同的话。`ops.ts` 在 op 这一层把它换成 `Refused`：`own_words` 归 `conflict`，`repeated` 归 `exists`，`zirma` 归 `no_permission`，`other_page` 归 `state`，挡住的那几句放在 `detail.words`。`note.edit`、`note.icon` 用的 `savePage` 的回答也在 op 这一层换。
- 两处原来是先写了东西再拒绝（3.4）：
  - 建议已经不合适时，按下「好」会把它收起来，所以现在算做成了，回 `{ stale: true }`。
  - 批量撤回只撤回了一部分时，回做成的部分和 `conflicts`。
- 界面：页面要用自己的话说的（撤销、放进页面），用 `failure.ts` 的 `refusedCode` 取 code，`UNDO_WHY`、`PUT_WHY` 按 code 查。撤回一次「好」时，被拒绝的那一条记下原因，前面的照样撤回；连不上或出错才停下。
- 给别的模块用的 `NotesPages.restore` 拒绝时也是抛出。

【R4 做成的样子】
- 笔记的地址（`routes.ts`）不再回 409 加 `{ ok: false, reason }`：保存、速记、整理、批量、网页、连接，拒绝时都抛 `Refused`。
- 笔记自己的原因放在 `detail.reason`：同是 `state` 或 `invalid`，页面要分开说的（网页关着、文件读不了、一次太多）靠它分。保存撞车时，文件现在的样子放在 `detail.current`，编辑器把它并进来。
- `savePage`、`startTidy` 这些仍回模块自己的结果，在地址这一层由 `done()` 换成 `Refused`。
- 界面：`addresses.ts` 的 `notesReason`、`changedPage` 取这两样。自动保存和关页后的补存被拒绝时停下，交给用户；只有连不上或出错才稍后再试。

【R5 做成的样子】
- 守护挪到了接口上，没有照第 6 节把按字样数的名单清空。名单里剩下的多是模块里面自己的结果，比如 `put.ts` 给工具和规整的原因（R3 定了留着），它们不是回答，数它们没有意义。现在：
  - module-kit 的 `defineOp`、`defineQuery`：回答的类型可能是 `{ ok: false }` 或带 `error` 的，编译不过。
  - 绕过类型的（写成 `unknown` 的），在回答的地方由 `answered` 拦下：`runOp`、`runQuery`、`applyStep`、服务器的模块地址。这算模块写错了（`RefusalAnswered`，500），不会被当成做成了。
  - 按字样数的 `module-refusals.test.ts` 删了，换成 `module-kit/test/answers.test.ts`。
- 界面的 `refusal()`、`opResult()`、`useOpAnswer` 删了，页面直接读 op 的 `result`。
- 提议：一步被模块拒绝时，失败的提议在 `outcome.code` 记下原因，界面说「未能执行这条提议：它已经变了。」。

### 3.3 界面只有一条读法

- 一切拒绝都是 `ApiError`（`api.ts` 已经这样处理 4xx），`code`、`detail` 从 `ErrorResponse` 读，不再转型。
- `failure.ts`：`WHY` 改成 `Record<RefusalCode, Key>`，中英文都要有。去掉「切掉前缀再找」：只跳过 `REFUSAL_PREFIXES` 里的前缀（`google_reconnect` 照样是 reconnect），别的 code 不切。
- `refusal()`、`opResult()`、`calendarRefusal.ts`、`useOpAnswer.ts` 和页面里那二十来处判断都删掉：页面 `catch` 到的就是拒绝，交给底下那一行说（[errors.md](errors.md) 的 `useTell`、`useProblem`）。
- 页面要说得更具体的（日历的「这个日程已经不在了」、笔记的撤销），按 code 选自己的话，选不到就用 `WHY`。

### 3.4 拒绝不再被记成做完的命令

op 抛出时，`runCommand` 的事务回滚，`core_commands` 里没有这一条。同一个请求 id 再来，会重新判断一次。拒绝之前什么都没写，所以回滚不丢东西；每一步的测试核对这一点：有没有哪个 op 先写了东西再拒绝。

### 3.5 不变的

- 做成了的回答，样子都不变。
- 工具给模型的话不变。
- 服务器对核心和服务自己的错误（`REFUSALS` 表）怎么翻，不变。

## 4. 用户看到的

- 撤销、交还、收下这些在笔记页被拒绝时，会说出原因（「这一处已经又改过了」「这个名字已经有了」），不再悄悄不做或者只说「没做成」。
- 日历、待办、链接被拒绝时，说的是原因，不是「没做成」。
- 别的不变。

## 5. 「人在控制」的三问

- **知道**：被拒绝时知道为什么，这是本文主要的改变。
- **决定、撤回**：不变。撤销被拒绝时现在会说，你才知道它没撤回去。

用户能自己建什么、改什么：不涉及。

## 6. 测试

- `protocol`：`REFUSAL_CODES` 里每个 code，界面的 `WHY` 都有中英文的话（类型已经保证，再加一个运行时的检查，免得有人用 `as` 绕过去）。
- 守护测试：`modules/*/src` 里，op、查询和地址的回答不再出现 `error:`、`ok: false`、`reason:` 这几种拒绝的写法。允许名单每一步缩短，最后一步清空。
- 每个模块：每种拒绝各一个测试，它变成带 code 的 4xx，什么都没写，`core_commands` 里没有它。
- 1.3 的五处各一个回归测试，改之前失败。
- 界面：笔记页的撤销被拒绝时，底下那一行说出原因。用浏览器测试，中英文，窄屏。

每一步都跑 `npm test`、`npm run typecheck`、`npm run lint`，动了界面的再跑用到那几页的浏览器测试。

## 7. 搭建顺序

| 步 | 内容 | 用户看到的 |
|---|---|---|
| R1 | `REFUSAL_CODES`、`Refused`（`RouteRefusal` 改名）、`wire.ts`、`ErrorResponse.detail`、`failure.ts` 的 `WHY`、守护测试（允许名单是现在的全部） | 无 |
| R2 | 日历、邮件、待办、链接的 op 和查询改抛 `Refused`，界面对应的读法删掉（`calendarRefusal`、`opResult` 的几处） | 日历、待办、链接说出原因 |
| R3 | 笔记的 op 和查询（D、E、F），`Notes.tsx` 和笔记的各页改成 `catch` | 笔记页说出原因 |
| R4 | 笔记的地址（G），保存撞车带 `detail` | 无（保存撞车现在就说对了） |
| R5 | 删掉 `refusal()`、`opResult()`、`useOpAnswer`，允许名单清空；提议保留 code | 提议执行失败时说出原因 |

每步一个 PR，单独能合。

## 8. 不在本文

- 服务器自己的 `HttpError` 有二十几个没有 code（盘点），它们说的多是请求本身不对（缺参数），不是模块的拒绝。以后单独补。
- `REFUSALS` 表里核心和服务的错误加前缀（`google_`、`git_`）的做法。它们不是模块的拒绝，界面已经按前缀读，不动。
- 每个模块的回答写成类型（`protocol` 里还没有 op 回答的类型）。拒绝统一以后，回答只剩做成了的样子，再写类型容易得多。

## 9. 本文替你定了的

1. 拒绝是抛出，不是回答里的一个字段。和服务器、HTTP、界面现在处理别的错误的方式一样，也让拒绝不被当成做完的命令记下（3.4）。
2. code 是共用的一小组词，放在 `protocol`，不按模块分。界面说话按的是原因，不是哪个模块。
3. `RouteRefusal` 改名为 `Refused`，不另起一个。
4. 模型看到的不变：工具照旧给它英文的一句。

## 10. 批准以后要跟着改的文档

- [errors.md](errors.md)：「拒绝」一节写明模块只用 `Refused`，code 表在 `protocol`。
- [module-host.md](module-host.md)：模块的 op、查询、地址怎么拒绝。
- [README.md](README.md)：加本文一行。
