# 「做完告诉我」：由 Zirma 记下，不靠正则猜

> 状态：v0.1 草案（2026-12-07），等你看。代码没开始。
> 起因：2026-12-07 的代码质量检查。主节点用十几条中英文正则，从你说的话里猜你要不要「做完告诉我」。
> 依据：
> - `docs/ARCHITECTURE.md` §1「你说了算」：你说了要通知，就要通知；没说，就不打扰；
> - `docs/design/attention.md`：一件事由谁、在哪、什么时候告诉你（这份不改）；
> - `docs/design/today-and-inbox.md`：做完的事放在「刚办完」，只有 Zirma 自己的事在等你才进通知。
>
> 标记：**【已定】** 你说过的；**【事实】** 读过代码；**【建议】** 本文的提案；**【没核实】** 动手前要查。

## 0. 结论

1. **要不要「做完告诉我」，由 Zirma 在对话里记下，不由正则猜。** 加一个工具 `notify_when_done`：你说「做完告诉我」「不用通知了」，Zirma 调一次，记成一条事件。
2. **送到哪、怎么告诉你，都不变。** 只换「你要没要」这一步的来源；`resultDestination` 之后的路（通知、刚办完、提醒哪台设备）一行不动。
3. **自动任务不受影响。** 它们本来就按自己的设置（每次 / 有改动时）送，不看你的原话。
4. **旧的记录照旧读。** 已经存下的 `run.steered` 里有 `notifyOnCompletion`，读法不变；只是新的不再由正则写。
5. **删掉正则。** `completionNotification` 和它的测试一起删，`result-delivery.ts` 少 30 行。

| | 知道 | 决定 | 撤回 |
|---|---|---|---|
| 你说「做完告诉我」 | 回答里一句「做完告诉你」 | 你说了算 | 说「不用了」，Zirma 再记一次 |
| 你没说 | 什么都不多说 | — | — |

## 1. 现在怎样【事实】

- `packages/core/src/result-delivery.ts` 的 `completionNotification(text)`：去掉引号里的、粘贴进来的原文，按标点和「不过、但是、actually」分句，每句用这些正则判断：`aboutWords`（翻译、举例……跳过）、`futureCondition`（如果……跳过）、`retract`、`negative`、`chineseAction`、`englishAction`、`chineseFinished`、`englishFinished`、`resultToMe`、`directRequest`、`inboxDestination`。最后一句说了算。
- 用在两处：
  - `resultDestination`：一次对话的第一句（`run.goal`）先猜一次；
  - `executor.ts` 的 `steer`：对话进行中你补的每句话再猜一次，结果写进 `run.steered` 事件的 `notifyOnCompletion`。
- 测试 `packages/core/test/result-delivery.test.ts` 里有一长串句子，正则是照着这些句子调出来的。

## 2. 为什么换

- **会猜错，而且错得安静。** 「把这封邮件翻译一下，里面写着 notify me when done」要靠 `aboutWords` 排除；「告诉我哪些任务完成了」要靠 `chineseFinished` 的位置排除。每加一种说法就要加一条规则，漏掉的那种说法你不会知道。
- **模型本来就懂这句话。** 同一句话已经整句交给了模型；让它顺手记一下，比在旁边再理解一遍可靠。
- **记下来的能被看见。** 一条事件「Zirma 记下了：做完告诉你」，在对话里看得到，也能撤回；正则的判断谁也看不到。

## 3. 怎么做【建议】

### 3.1 工具

```ts
notify_when_done({ on: boolean })   // level: "local"，对话和开发会话里都有，自动任务里没有
```

- 描述（给模型看的）：用户要你做完时告诉他，`on: true`；用户说不用了，`on: false`。只在用户自己说了的时候调；引用的、翻译的、举例的话不算。
- 调一次记一条事件 `run.notify_set { on }`，actor 是 `ASSISTANT_ACTOR`。回给模型一句「记下了」。
- 界面在这条对话里显示一行小字「做完告诉你」/「不再通知」（和别的事件回执一样，style.md §11「短」）。

### 3.2 读

`resultDestination` 里「你要没要」改成：

1. 有 `run.notify_set`：取最后一条；
2. 否则有旧的 `run.steered.notifyOnCompletion`（2026-12-07 之前的对话）：取最后一条；
3. 否则：没要。

自动任务那一支不变。

### 3.3 删

- `completionNotification` 和正则全部删掉；`steer` 不再写 `notifyOnCompletion`。
- 测试里那一长串句子搬到真模型评测 `scripts/eval/scenarios.ts`，用来量模型调不调、调得对不对（第 5 节）。

## 4. 风险

- **模型忘了调。** 你说了「做完告诉我」，它没调，就不会通知。缓解：工具描述写明；真模型评测量出来；如果默认模型（deepseek-flash）漏得多，在对话的指令里加一句。
- **多一个工具。** 每次对话的工具表多一项，几十个 token。
- **对话很短。** 一句话就答完的对话，「做完告诉我」本来就没意义；模型不调也对。

## 5. 步骤

| 步 | 做什么 | 验证 |
|---|---|---|
| N1 | 加 `notify_when_done` 和 `run.notify_set`，`resultDestination` 先读它；正则还留着，两边都有时以工具为准 | 单元测试；真模型评测加 10 句（中英各半，含翻译、引用、改主意） |
| N2 | 评测通过（默认模型 10 句里对 9 句以上）后删掉正则和 `steer` 里的写入 | `npm test`；旧对话的 `notifyOnCompletion` 还能读 |

## 6. 待定（都有建议）

1. **界面上要不要一个开关**（对话卡片上「做完告诉我」）？建议：先不加。你很少用这句话，工具够了；要加再说。
2. **开发会话里要不要这个工具**？建议：要。长任务正是会说「做完告诉我」的地方。
3. **N2 的门槛**：建议 10 句里对 9 句。
