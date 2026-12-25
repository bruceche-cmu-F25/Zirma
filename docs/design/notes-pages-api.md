# 笔记对别的模块开的门：目标只经这扇门写页

> 状态：v0.1，**2026-12-07 Bruce 批准了（「可以先做225 226，这两个同意」）**，待定的都按建议。代码已合并（#229）。用户看不到这份改动。
> 起因：2026-12-07 的代码质量检查。目标模块直接调用笔记模块内部的十几个函数，自己做笔记「存一页」的每一步。
> 依据：
> - `docs/design/module-host.md` §3：模块之间只用对方公开的东西，要用的模块在启动文件里递进去（构造注入），不读对方的表；
> - `docs/design/one-place.md`、`workbench.md`：一个目标是笔记里的一个文件夹，目标的页就是笔记的页。
>
> 标记：**【已定】** 你说过的；**【事实】** 读过代码；**【建议】** 本文的提案；**【没核实】** 动手前要查。

## 0. 结论

1. **笔记开一扇门 `NotesPages`**：建页、存页（带「谁写的、为什么」）、移动、删到废纸篓、恢复、列页、看历史。存页时的索引和历史记录在门里面做，调用的人不再管。
2. **目标只经这扇门。** 门由 `cli.ts` 递给 `createGoalsModule`（现在已经递了 `notes.library`，扩成整扇门）。目标不再从 `@zirma/module-notes` 导入函数；纯 Markdown 的帮手（`@zirma/module-notes/markdown`）照旧用，它不碰数据库和文件。
3. **笔记的出口收窄。** `index.ts` 里的 `export * from "./domain.ts"` 换成明确的清单；外面没人用的 39 个名字不再导出。
4. **一个测试守住它**：`modules/goals/src` 只许从 `@zirma/module-notes` 取类型和 `/markdown`。

## 1. 现在怎样【事实】

`createGoalsModule({ notes: notesModule, … })` 已经拿到了笔记模块，但只用它的 `library(world)`。其余的直接导入：

| 目标用的 | 从哪来 | 做什么 |
|---|---|---|
| `createPage` | `@zirma/module-notes`（domain.ts） | 新目标的四页、缺的页、「现在」那页 |
| `savePage` | 同上 | 改目标页、路线页 |
| `movePage`、`trashPage`、`listHistory`、`flipHistory` | 同上 | 改名、删目标、从废纸篓找回 |
| `listPages`、`fingerprint` | 同上 | 收拾时列出文件夹里的页 |
| `indexOne` + `recordEdit` | 同上 | **Zirma 改「现在」那页**：`tidy.ts` 先 `library.save`，再自己 `indexOne`、`recordEdit(…, "alfred", "收拾")` |
| `Library`、`LibraryError`、`safeName` | library.ts | 类型、错误、文件名 |
| `setProperty`、`benchText`、`newWidget`、`BENCH_NAMES` | `/markdown` | 纯文本处理 |

最后一行最要紧：「Zirma 改了一页」在笔记里有固定的几步（写文件、更新索引、记历史；记历史时 `recordEdit` 顺带标出 Zirma 改过的地方）。目标今天照着把这几步抄全了，行为是对的；但笔记哪天多一步，目标那边不会跟上，也不会报错。

## 2. 门【建议】

```ts
// modules/notes/src/pages-api.ts，由 createNotesModule 返回
export interface NotesPages {
  library(world: World): { library: Library; id: string };
  pages(world: World): NotePage[];
  search(world: World, words: string, most?: number): SearchHit[]; // 第三种模式的「找一次」用（desk.md §17.3）
  read(world: World, id: string): { text: string; fp: string } | null;
  create(world: World, input: { parent: string | null; title: string; text?: string; by?: "user" | AssistantActor; why?: string }): { id: string };
  /** 存一页：比对 base，写文件、更新索引、记历史；by 是 Zirma 时页上标出改过的地方。 */
  save(world: World, input: { id: string; base: string | null; text: string; by?: "user" | AssistantActor; why?: string }):
    { ok: true; fp: string } | { ok: false; reason: "changed" | "library" | "zirma" | "gone" };
  move(world: World, input: { id: string; title?: string; parent?: string | null }): { id: string };
  trash(world: World, id: string): { entry: string | null };
  restore(world: World, entry: string): { ok: boolean };
  history(world: World, id: string, limit?: number): HistoryEntry[];
}
```

- `save` 里做的，和今天编辑器存页、Zirma 写页走的是同一条路（`savePage` / `recordEdit`），不另写一份。
- `trash` 直接回历史里那一条，目标就不用再去 `listHistory` 里找。
- 门里不放 `indexOne`、`recordEdit` 这类「步骤」，只放「做一件事」。

## 3. 收窄出口【建议】

- `modules/notes/src/index.ts`：`export * from "./domain.ts"` 换成明确列出的名字；第 1 节那份检查里外面没人用的 39 个名字去掉（`closeBatch`、`tidyWrite`、`TRASH_DIR`……，动手时再核一遍）。
- 包的 `exports` 不变：`./types`、`./markdown`、`./media`、`./snapshot-patch` 照旧给设备用。

## 4. 步骤

| 步 | 做什么 | 验证 |
|---|---|---|
| G1 | 加 `NotesPages`，由 `createNotesModule` 返回；只是把现有函数包起来 | 笔记的单元测试；门的每个方法一条测试 |
| G2 | 目标改用门：`GoalsOptions.notes` 的类型换成 `NotesPages`；`tidy.ts` 的 `library.save + indexOne + recordEdit` 换成 `notes.save({ by: ASSISTANT_ACTOR, why })` | 目标的单元测试；工作台的浏览器测试 |
| G3 | 收窄笔记的出口；加守门测试 | `npm run typecheck`、`npm test` |

## 5. 待定（都有建议）

1. **门叫什么、放哪**：建议 `NotesPages`，在 `modules/notes/src/pages-api.ts`。
2. **以后别的模块（链接导入笔记、待办）也走这扇门吗？** 建议：是，但不在这份里改；它们今天走的是桥，没有抄笔记的步骤。
3. **G2 会不会改变你看到的东西？** 不会：目标今天的写法和门里的是同一串步骤，换过去只是不再自己抄一份。
