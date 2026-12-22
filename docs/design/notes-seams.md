# 笔记的接缝：每条规矩只写在一处

> 状态：v0.1（2026-12-19），**已批准**（2026-12-19，「As recommended」：第 9 节四条都按建议，其余各节的建议一并照做）。M1（#347）、W1（#359）、P1（#368）、A1（#379）、O1（#383）、M2（#389）已做，菜单那一步（C1）#354 做了（第 7 节）；C2 已做：`domain.ts`（#399）、`index.ts`（#405）、`NoteEditor.tsx`（#403）、`Notes.tsx`（#404）各拆了一个 PR。各步都做完了。
> 起因：2026-12-19 的笔记审查。找出的八个 bug 已经在 #337 修了；其中第 3、4、7 条的根源是同一条规矩在几处各写了一份，写到后来互相对不上。这份文档讲怎么把这些规矩收到一处，让同类的 bug 不再出现。复核时又找到两处：链接页、「用在哪」、网页卡片三处各认各的「同一个网址」；句中给带中文引号或括号的词加粗，整页存不下。
> 依据：代码 `modules/notes/src/{refs,cards,offer,tidy,layer,connect,domain,put,file-changes,library,follow,index}.ts`、`modules/notes/src/markdown/{model,parse,serialize,compose}.ts`、`modules/links/src/url.ts`、`packages/protocol/src/index.ts`（`chatOf` 一族）、`packages/server/src/recall.ts`、`packages/module-kit/src/index.ts`（`ModuleOp.batch`、`uniqueBy`、`applyStep`）、`packages/core/src/proposals.ts`（`acceptedSteps`、`refusedSteps`）、`packages/ui/src/pages/note/{order,Notes,NoteEditor,schema,blocks}.tsx?`、`packages/ui/src/shell/{useMenu,PagePicker}.ts?`、`packages/words/src/markdown.ts`；以 #337 合并后的样子为准。设计 [notes.md](notes.md) 4.4 第 1 条，[notes-links-chats.md](notes-links-chats.md) 第 6 节，[style.md](style.md) §8。
> 标记：**【事实】** 读代码或跑脚本核实过；**【建议】** 本文的提案；**【已定】** 第 9 节。没有标记的段落是【建议】。

## 0. 结论

一条原则：**一条规矩只写在一处，别处都来问它。** 问的地方写错了，类型检查或测试会发现；规矩本身改了，只改一处。

1. **地址。** 「两个写法是不是同一个网址、同一段对话、同一页」收进一个地址模块：网址和对话地址在 `protocol`，页名在笔记的 Markdown 层。链接页、「用在哪」、网页卡片、「拿过来」、给模型的工具都用它（3.1）。
2. **写文件。** 笔记里所有写文件的操作都经过一个写入器，在世界事务里写，事务回滚时文件也回去。别的 app 恰好同时写时只有一种处理（3.2，第 9 节第 1 条）。
3. **Markdown。** 写出去之前先变成「写得出来的样子」，回读检查连格式一起比。中文标点旁的加粗，写得出、也读得对（3.3，第 9 节第 2、3 条）。
4. **一次同意。** 一次同意里写同一页的几步，现在有两套机制，只留一套。之后一个提议可以同时改几页（3.4）。
5. **每层排序。** 每层排序不再按路径存在浏览器里，改存进 Zirma 的世界，每台设备仍各一份，跟着每次移动走，不管是谁移的（3.5，第 9 节第 4 条）。
6. **收尾。** 菜单照 style.md §8 改用 `useMenu` / `usePressAway`。四个大文件按上面几处新边界拆开，不改行为（3.6）。

用户看得到的变化列在第 4 节。

## 1. 现在到哪了

【事实】

### 1.1 「同一个地址」有好几套

**网址的写法，三处三个答案。** 同一个网址交给三处，得到的「唯一写法」各不一样：

| 写进去的 | 链接页存的（`links/url.ts` `normalizeUrl`） | 「用在哪」比的（`refs.ts` `refKey`） | 网页卡片按它存（`cards.ts` `cardAddress`） |
|---|---|---|---|
| `https://youtu.be/dQw4w9WgXcQ?si=abc` | `https://www.youtube.com/watch?v=dQw4w9WgXcQ` | 原样 | 原样 |
| `https://Example.com/Docs/?utm_source=x#top` | `https://example.com/Docs/` | `https://example.com/Docs?utm_source=x` | `https://example.com/Docs/?utm_source=x` |
| `https://example.com/a/` | 末尾 `/` 留着 | 末尾 `/` 去掉 | 末尾 `/` 留着 |

后果：一条收进链接的视频，笔记里贴的是分享出来的原地址，链接页上它的「用在」就是空的。同一个网页，卡片按写法不同各抓一次。在 #337 之前，`offer.ts` 还有第四套（整串转小写），已经改成用 `refKey`。

**对话地址。** `protocol` 里 `chatOf` 一族的注释写着「Written here once」，但 `refs.ts` 自己又写了一个正则（`CHAT`）。#337 去掉了 `offer.ts` 里的那份。

**页名。** 模型给的页名可能带 `[[ ]]`、`![[ ]]`、`|别名`、`#标题`、`^块`、`.md`、开头的 `/`。去掉这些的写法有十来处，各去各的：

- `index.ts` 有五处只去 `[[ ]]`：`note_put`、`note_offer`、`note_edit`，`note_move` 里两处；
- `index.ts` 的 `note_read` 还会去 `!`；
- `layer.ts:47` 全都去；
- `connect.ts:106` 去 `#`、`|` 和开头的 `/`；
- `offer.ts` 有它自己的。

所以 `note_edit` 收到 `[[计划#目标]]` 时找不到「计划」，`note_move` 收到 `[[计划|别名]]` 也一样。页名解析到哪一页，#337 之前只有建索引时用过（`resolveLinks`）；#337 把它提成了 `pageResolver`，「拿过来」也在用它。

**网址的正则。** `tidy.ts:128` 认「这一行是不是一个网址」用的是自己的正则，碰到 `)` 就截断，和 #337 修掉的那处一样。

### 1.2 写文件有三种处理，一半不在事务里

#333 定了「写文件跟着世界事务走」，修完 #337 以后是这样：

| 写法 | 谁在用 | 在事务里？ | 别的 app 恰好同时写了 |
|---|---|---|---|
| `saveInTransaction` | 带方框的待办勾选、撤回改动、一次同意里的改动和拿过来（`domain.ts`、`put.ts` 的 `writeChecked`） | 是，回滚时放回去 | 把别的 app 的放回去，这次算没写 |
| `savePage` 里自己调 `library.save` | 编辑器保存 | 是 | 留下我们的，别的 app 的挪进 `.trash/.versions/`，报「别处改过」 |
| `library.save` 之后再开事务 | `appendToPage`（`put.ts:120`）、整理写回（`tidy.ts:245`） | 否 | 留下我们的，别的 app 的挪走，当作写成了 |
| `saveOrLeave`，不在事务里 | Zirma 那一层（`layer.ts` 四处） | 否 | 把别的 app 的放回去 |
| `library.create` / `trash` / `restore` / `move` 直接调 | 建页（`createPage`）、删页、撤回里的建、删、移（`flipHistory`）、Zirma 层的建和删 | 只有 `moveInTransaction` 在 | 不适用；事务回滚时文件留在那里 |

后果：一件事做到一半失败时，文件和历史、索引可能对不上；同样碰上别的 app 恰好同时写，有的地方别的 app 赢，有的地方我们赢。#337 修的「写进去了却报没存上」就出在这里。`Library.save` 的结果是一个类型，用 `ok`、`written`、`current` 三个字段的组合表示四种情况，每个调用的地方都要自己会读。

### 1.3 Markdown 的格式规则散在几处，回读不比格式

- **回读只比字。** `compose.ts` 存之前把写出的文字再读一遍，用 `comparable(signature(block))` 比：只看块的种类和纯文字。加粗、颜色、链接丢了，回读照样算通过。这次审查的随机测试里，加粗紧挨标点的段落有一部分就是这样悄悄丢了加粗。
- **中文标点旁的加粗。** 下面是用仓库里的读写跑出来的结果：

  | 编辑器里 | 写成 | 读回来 | 能存吗 |
  |---|---|---|---|
  | 这是**“重点”**吗 | `这是**“重点”**吗` | 没有加粗，字里多了 `**` | 不能 |
  | 他说**（注意）**然后 | `他说**（注意）**然后` | 同上 | 不能 |
  | 数据**很重要**，所以 | `数据**很重要**，所以` | 加粗 | 能 |

  原因是 Markdown 的规定：`**` 一边挨着字、另一边挨着标点时，不算开头或结尾。同一段 `这是**“重点”**吗`，对话里显示成粗体（`@zirma/words` 的读法），笔记里显示成字面的星号。Zirma 往页里写中文时很容易写出这种。
- **同一份知识抄了几份。** 颜色名单：`model.ts` 的 `TEXT_COLORS` 一份，`guide.ts` 中英文各手抄一份。标记的顺序：`schema.ts` 的 `MARK_ORDER` 是 `MARKS` 的手抄。待办方框的写法：`domain.ts` 的 `setTaskChecked` 自己拼 `[x]` / `[ ]`。

### 1.4 一次同意里的几步，有两套机制

两套都只有笔记在用，同一天由两个会话各做了一套：

- **`ModuleOp.batch`**（#324，`note.edit` 在用）：module-kit 在 `applyStep` 里，第一步就把整次同意的步骤交给 `batch.run`，后面几步跳过。要求所有步骤是同一个操作、同一个 key，否则拒绝（「Propose note.edit separately」）。
- **`acceptedSteps(world)`**（#320，`note.bring` 在用）：核心导出的函数，在执行时读「这次同意了哪几步」。由操作自己判断：自己是不是第一步，是就把同页的几步一起写。

两套做的是同一件事：一次同意里写同一个文件的几步，只写一次。#324 要求「一次只改一页」，是因为那时文件没法回滚；#333 之后改动和拿过来写文件都在事务里，失败时会回滚。同样只有一个调用方的还有 `uniqueBy`（`note.move`）和 `refusedSteps`（`note_offer`），但这两个各管一件别人也会用的事，可以留着。

### 1.5 每层排序按路径存在浏览器里

`order.ts` 用 `localStorage` 存每一层用哪种排序，key 是这一层上面那一页的路径。每台设备各一份，这是你定的。#296 合进来时只有在这个窗口里改名、移动，排序才跟着走（`movedOrders`）。之后的情况：

- Zirma 移的、整理时改的名、别的设备上改的、在文件夹里直接改的（同步认出是移动）：排序悄悄回到默认。
- 删掉的那一层，它的 key 一直留着。以后在同一个路径上新建一页，会继承旧的排序。

服务端有 `follow.ts`：凡是按页路径存的表，都在这里写明移动时怎么跟；漏一张表，测试会失败。每层排序不在服务端，所以它管不到。

### 1.6 菜单的规矩没人照着做；文件太大

- **菜单。** style.md §8 写的是：点外面、按 Esc 就关，代码用 `shell/useMenu.ts`，不另写一套。现在只有 `TalksMenu`、`PageMenu`、`Cover` 三处在用。笔记里另写了一套的有：
  - #308 的调色板（`blocks.tsx`，注释里还引用了 §8）；
  - #318 的 `PagePicker`；
  - `NoteTree`、`SquareMenu`、`CheatSheet`、对话页。

  这几处有的听 `mousedown`，有的听 `pointerdown`，在手机上表现不一样。
- **大文件。** 四个文件都在一千行上下，职责混在一起：

  | 文件 | 行数 | 里面有什么 |
  |---|---|---|
  | `modules/notes/src/index.ts` | 1087 | 16 个工具和它们给模型的说明，约 40 个 op 和 query，三个后台任务 |
  | `modules/notes/src/domain.ts` | 1120 | 索引、搜索、历史和撤回、待办 |
  | `packages/ui/src/pages/note/Notes.tsx` | 1265 | 24 个 `useState`，9 个 `useEffect` |
  | `packages/ui/src/pages/note/NoteEditor.tsx` | 962 | 37 个 props；保存、斜杠菜单、选择器、工作台模式 |

## 2. 通用语言

| 词 | 意思 | 不是什么 |
|---|---|---|
| 地址 | 一个网址（http、https），或一段对话的 `zirma://chat/<id>` | 不是页名 |
| 地址的唯一写法 | 一个地址化成的那一种写法：两种写法化成同一个，就是同一个东西 | 不是展示给人看的写法；页上照样写原文 |
| 页名 | 页里或模型嘴里指一页的写法：`[[路径#标题\|别名]]`、`![[…]]`、路径 | 不是页的 id；页名要先解析，才知道是哪一页 |
| 写入器 | 笔记里唯一能改文件的地方：存、建、删、放回、移，都在世界事务里，回滚时文件跟着回去 | 不是 `Library`，`Library` 只剩读和底层的换文件 |
| 挤掉 | 我们换文件的那一瞬间，别的 app 也写了这个文件 | 不是「别处改过」（那是我们读了以后、写之前就改了） |
| 写得出来的样子 | 一段文字的格式里，Markdown 在那个位置写得出、也读得回的部分 | 不是编辑器里看到的全部；写不出的那一点在写出去之前就收掉 |
| 一次同意 | 用户对一个提议点「同意」，里面没被去掉的几步在同一个事务里做完 | 不是一步 |

## 3. 方案

### 3.1 一个地址模块

**接口。** 一共三个函数。网址和对话地址两个函数放进 `protocol`，挨着 `chatOf`，因为链接模块、笔记模块和界面都要用，而模块之间只能共用 `protocol`。页名一个函数放进笔记的 Markdown 层，因为它属于笔记的写法，界面和服务端本来就共用这一层。

```ts
// packages/protocol/src/address.ts
/** 一个网址的唯一写法：只要 http、https，主机名小写，不要 #，去掉分享跟踪参数，同一个视频只有一种写法。
 * 链接页存的就是它。不是网址就给 null。 */
export function webAddress(text: string): string | null;
/** 一个网址或一段对话地址的唯一写法，别的给 null。对话的 id 大小写照旧。 */
export function addressKey(text: string): string | null;

// modules/notes/src/markdown/address.ts
/** 一个页名拆开：页的路径，以及 # 后面的标题、^ 后面的块、| 后面的别名。不是页名就给 null。
 * `[[a/b#c|d]]`、`![[a/b]]`、`a/b.md`、`/a/b` 都认。 */
export function pageRef(text: string): { path: string; heading?: string; block?: string; alias?: string } | null;
```

**规则怎么定。** 网址的唯一写法用链接页现在存的那一种（`normalizeUrl` 的规则，末尾 `/` 照旧留着）。原因：收进来的链接已经按它存了，这是你的数据，跟着它就不用改链接的表。链接模块的 `normalizeUrl` 只留下自己的四句报错（「不是网址」「只收 http 和 https」等），检查过后交给 `webAddress`。

**谁改用它：**

- `refs.ts` 的 `refKey` 换成 `addressKey`。`note_refs` 里存的是旧的写法，要加一条迁移让每一页重读一遍。照 `REFS_MIGRATIONS` 的办法，把指纹清空，下次同步时重读。迁移要加 `reviewed` 标签。
- `cards.ts` 的 `cardAddress` 换成 `webAddress`，另外照旧拒绝带用户名、密码的地址。旧卡片不迁移，下次打开页时按新写法补抓。
- `offer.ts`、`tidy.ts`、`recall.ts` 里认网址、认对话的地方改用这两个函数。`refs.ts` 删掉自己的 `CHAT` 正则。
- 工具收到的页名统一走一个 `pageIn(world, text)`：先 `pageRef`，再 `pageResolver` 解析成页的 id。`index.ts` 的五处、`layer.ts`、`connect.ts`、`offer.ts` 都改用它。这样 `note_edit` 收到 `[[计划#目标]]` 也找得到「计划」。

### 3.2 一个写入器

**接口。** 写入器只能在世界事务里拿到，拿到以后每一种写法回滚时都知道怎么放回去。

```ts
// modules/notes/src/writes.ts
export interface PageWrites {
  /** 文件还是 base 那一版（null：还没有文件）才写。写成了给新的指纹；没写给文件现在的样子（null：没有文件）。
   * 别的 app 刚好在这一瞬间写了，照第 9 节第 1 条处理，结果也是「没写」。 */
  save(page: string, base: string | null, text: string): { written: string } | { left: { text: string; fp: string } | null };
  /** 建一个新文件。回滚时，文件还是我们写的那样才删掉。 */
  create(page: string, text: string): void;
  /** 挪进垃圾桶，给出放在哪。回滚时放回来。 */
  trash(page: string, options?: { pageOnly?: boolean }): string;
  /** 从垃圾桶放回来。回滚时再挪回去。 */
  restore(page: string, place: string): void;
  /** 改路径（现在的 `moveInTransaction`）。 */
  move(from: string, to: string): void;
}
/** 只在 `world.tx` 里调用，否则抛错。 */
export function pageWrites(world: World, library: Library): PageWrites;
```

**`Library` 只剩读和底层换文件。** `Library.save` 的结果从四种字段组合改成三种明说的结果：`written`、`refused`（读了以后、写之前就改了）、`displaced`（挤掉）。三种结果只在 `writes.ts` 里读。`Library` 交给其余代码时只给读的那一面（`read`、`list`、`files`…）。写的方法不在那个类型上，类型检查会拦住在写入器外面写文件。

**提议写到一半时重启。** 对已存在的笔记正文，一次确认里的每次替换都会先在数据库旁的 `world.sqlite.note-writes/` 写一条记录，记下提议、笔记库、页面和新正文的指纹。旧文件暂存在笔记同目录下以 `.zirma-original` 结尾的隐藏文件里，直到最外层事务提交。编辑器的日常自动保存沿用原有流程。

重新打开笔记库时按写入的逆序处理。数据库已记为 `executed` 的只清理临时文件。未提交的恢复原文并刷新索引。同一页被其他应用改过或删除时，保留外部操作，并把原始文件的位置写入主节点日志。这个机制覆盖 `note.edit` 和 `note.bring` 的正文替换，普通创建、改名和移入回收站仍按原有规则处理。

**谁改用它：**

- `savePage`、`appendToPage`、整理写回、建页、删页、撤回里的建删移、Zirma 层的四处写和建删，都改成在事务里用 `pageWrites`。
- `saveInTransaction`、`saveOrLeave`、`restoreOnRollback` 并进 `writes.ts`，不再导出。

**挤掉时只有一种处理（【已定】，第 9 节第 1 条）：别的 app 写的那一份留在文件里，我们这次算没写。**

- 编辑器收到「别处改过」和文件现在的样子，照 notes.md 4.4 第 1 条按块合并，再存一次，底部一行「别处的改动已合进来」。你的字一直在编辑器里，不会丢。
- Zirma 的写（拿过来、整理、Zirma 层）收到「没写」，像别处改过一样处理：整理的结果等着，拿过来的那一步失败、整次同意回滚。
- 这样无论哪种写，文件里都不会悄悄少了别的 app 刚写的字。

### 3.3 Markdown：写得出来的才写，回读连格式一起比

**写得出来的样子。** 在 `serialize.ts` 里，写出去之前先把每一段的格式收成写得出来的样子，只在一个函数里做。#337 已经做了第一条：

1. 只有空白的一小段，格式只在左右两边都有时才留。（#337，已合）
2. 加粗、斜体、删除线、高亮的一段，开头或结尾挨着标点、在那里写不出时，把这一段收到标点里面：引号、括号本身不带这个格式。整段都是标点的，去掉格式。（【已定】，第 9 节第 2 条）
3. 颜色和链接照旧，它们用 `<span>` 和 `[ ](…)` 写，不受这条规定限制。

**回读连格式一起比。** `compose.ts` 的回读改成比较两样东西：编辑器里的块经过「写得出来的样子」以后的结果，和写出去再读回来的块。字、格式、颜色、链接地址都要一样。对不上时，照旧先把旁边几块也重写一遍，还对不上就不存。有了上面的第 1、2 条，正常编辑都写得出来，这一步只用来抓以后漏改的地方：漏了就是存不下、会报出来，而不是悄悄丢格式。

**读：中文标点旁的加粗（【已定】，第 9 节第 3 条）。** 读的时候放宽这条规定，让 `这是**“重点”**吗` 在笔记里也显示成粗体，和对话里一样。

- 这样你在别处写的、Zirma 写进页里的，都按本意显示。
- 写的时候仍然按 1、2 写成哪里都读得对的样子。
- 做法：加 `micromark-extension-cjk-friendly`（MIT，2.0.3），它就做这一件事，接在现有的 `micromark` 读法上。按 [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md) 登记。M2 拿 1.3 那张表试过：三行都读成粗体，`**今天：**内容` 也是；斜体跟着一起放宽。删除线不归它管，`~~“重点”~~` 照旧显示成字面的 `~~`，字不丢。
- 加依赖之前查过：仓库里没有给 `micromark` 用的同类包。`node_modules` 里有一个 `marked-cjk-friendly`，是 Pi 的终端界面带进来的，给另一种读法用，用不上。

**同一份知识只留一份。**

- `guide.ts` 里的颜色名单由 `TEXT_COLORS` 拼出来，不再手抄。
- `MARK_ORDER` 换成 `MARKS`。
- 待办方框的写法收成 `taskBox(checked)`，`setTaskChecked` 和写出都用它。

### 3.4 一次同意：只留一套

**接口。** 在 `ModuleOp` 上留一个声明，替掉 `batch` 和核心的 `acceptedSteps`：

```ts
export interface ModuleOp<P extends TSchema = TSchema> {
  // …
  /** 一次同意里，这个操作的几步按 key 分组，每组只做一次（写同一个文件的几步，写一次）。
   * 没有它，每一步各做各的。 */
  together?: { key(input: Static<P>): string; run(world: World, inputs: Static<P>[]): unknown };
}
```

**module-kit 怎么做。** `applyStep` 在一次同意的第一步把所有步骤按（操作，key）分组，按组第一次出现的先后，每组调一次 `together.run`；其余的步骤各自 `run`。同一个提议里可以有几种操作、几页。哪一组失败，整次同意回滚：文件在写入器里跟着回滚（3.2）。

**谁改用它：**

- `note.edit` 的 `batch` 改名 `together`，去掉「一次只改一页」的检查。
- `note.bring` 不再读 `acceptedSteps`，改成声明 `together: { key: (input) => input.id, … }`。
- `acceptedSteps` 从核心和 module-kit 的导出里去掉。
- `uniqueBy` 和 `refusedSteps` 不变。

### 3.5 每层排序跟着页走

**【已定】（第 9 节第 4 条）：** 每层排序存进笔记模块的一张表 `note_orders（设备，层，排序）`。每台设备仍各一份，用界面已经有的 `deviceId` 区分。`follow.ts` 加上这张表，于是凡是移动，排序都跟着走：这个窗口移的、Zirma 移的、整理时改名的、别的设备上移的、同步认出来的都算。

- **删了的层。** 删页时，它那一层的排序跟着删。
- **快照。** 界面从快照里读本设备的那几行，不再读 `localStorage`。
- **旧数据。** 头一次打开时，`localStorage` 里旧的那份搬进表里，然后删掉。
- **所有层的排序。** 旧的那份里还有一个「没单独选过的层都用它」的排序，存成层为 `*` 的一行。
- **迁移。** 要一条迁移，加 `reviewed` 标签。

### 3.6 收尾：菜单和大文件

**菜单。** 调色板、`PagePicker`、`NoteTree`、`SquareMenu`、`CheatSheet`、对话页的菜单改用 `useMenu` / `usePressAway`，都听 `pointerdown`。这条 style.md §8 已经定了，照着改，不用再定。

**大文件。** 等上面几步合了，按新边界拆，每个文件一个 PR，不改行为：

- `index.ts`：拆成工具（给模型的说明和答话）、op 和 query、后台任务三个文件。
  - 拆的时候：工具和给模型的说明是 `tools.ts`，op 和 query 是 `ops.ts`，后台任务、看文件夹、同步是 `jobs.ts`；三者共用的打开哪个库（`open`、`ready`）、选项和 `refused` 放在 `context.ts`。`index.ts` 只把它们拼成模块，再加快照和路由。十几处 `try … catch → refused` 收成一个 `refusing`。
- `domain.ts`：拆成索引和搜索、历史和撤回、待办三个文件。写文件的部分已经在 `writes.ts` 里。
  - 拆的时候：索引是 `page-index.ts`（连同按页名找页、从索引里读页），搜索单独成 `search.ts`（它也搜材料的表），历史和撤回是 `history.ts`，待办是 `tasks.ts`；`domain.ts` 只留打开哪个库和改页。
- `Notes.tsx`：整理那一行拆成自己的组件，替掉十几个分支的嵌套三元式。打开、移动、跟随（`openMoved`、`followed`）收成一个 hook。
  - 拆的时候：页顶那一行该说哪一种，是 `tidying.ts` 里的 `topLine`，一条不带 React 的规则，有测试；`Notes.tsx` 照它的结果平铺着画（一个 `switch`），因为每一种的按钮用的都是页面自己的动作，单拆一个组件只会把二十来个回调原样传过去。打开、移动、跟随是 `usePageMoves.ts`。
- `NoteEditor.tsx`：保存、斜杠菜单、几个选择器各拆成自己的 hook 或组件。props 按这几块分组传进来。
  - 拆的时候：保存（站在哪一版、防抖、合进别处的改动、关页时托住没存的字）是 `usePageSave.ts`，斜杠菜单是 `useSlashMenu.ts`，从链接里选、从对话里选和三个选文件的入口是 `Pickers.tsx`；按键和边打边转的 Markdown 是 `editorKeys.ts`，列表项是 `itemView.ts`。props 分成 `save`、`links`、`menu`、`input`、`ask`、`zirma`、`opening` 几组。两个强制刷新的计数器合成一个。

**顺手清掉审查里列的小毛病：**

- `return by === 1 ? false : false`；
- 重复的 import；
- 两个强制刷新计数器；
- `index.ts` 里静默吞错的 `.catch(() => 0)`（违反 errors.md）；
- 抄了 16 遍的 `catch (error) { return refused(error); }`；
- 和代码分了家的几段注释；
- `explainNew` 里的 `go`。

### 3.7 不变的

- **页上的写法。** 页上写的还是原文，地址的唯一写法只拿来比较。
- **合并规则。** 编辑器的按块合并（`merge.ts`）不变。
- **链接页去重。** 链接页存的写法不变，所以链接的表不用迁移。
- **对外的接口。** 笔记模块的 op、query、给模型的工具名不变；工具收到页名时比以前认得多。
- **每台设备各一份排序。** 这一点不变。

## 4. 用户看到的

- **加粗能存。** 句中给带引号、括号的词加粗，能存了。文件里粗体在引号里面（第 9 节第 2 条）。
- **粗体显示对了。** 别处写的、Zirma 写的 `这是**“重点”**吗`，笔记里显示成粗体（第 3 条）。
- **「用在哪」认得更全。** 链接页上一条链接的「用在」，会把笔记里贴的分享地址、带跟踪参数的写法、视频的短地址都算进来。
- **同时写时别的 app 的留下。** 两个 app 恰好同一瞬间写一页，文件里留下的是别的 app 的那份。编辑器照旧合并，底部一行「别处的改动已合进来」（第 1 条）。
- **一个提议改几页。** Zirma 可以在一个提议里同时改几页，你一次同意或去掉其中几步。
- **排序跟着走。** 每层排序跟着页走，不管是谁、在哪台设备上改的名（第 4 条）。
- **菜单一样了。** 笔记里的几个菜单在手机上和电脑上关的方式一样。

## 5. 「人在控制」的三问

- **知道。** 没存上的时候一定说：别的 app 同时写、格式写不出，都不再悄悄发生。回读连格式一起比，丢格式会被报出来，而不是存进去。
- **决定。** 一个提议改几页时，每一步照旧列给你看，你可以去掉其中几步。
- **撤回。** 一次同意改几页，历史里每页一条，各自能撤回。#333 的「撤回跟着事务」不变。

## 6. 测试

- **地址。** 一张表列出同一个网址、同一段对话、同一页的各种写法，断言链接页、「用在哪」、卡片、「拿过来」都认成同一个；不是地址的都给 null。迁移后，旧的 `note_refs` 里每个地址都换成新的写法。
- **写入器。**
  - 每种写法（存、建、删、放回、移）各跑三种情况：读了以后别处改了、换文件那一瞬间被挤掉、写完以后事务回滚。断言文件、历史、索引一致，挤掉时别的 app 的那份在文件里。
  - 另有一条断言：类型上 `Library` 交给 domain 的那一面没有写的方法。
- **Markdown。**
  - 随机编辑测试加上格式：加粗、斜体、高亮、颜色、链接，以及中文标点、空格，固定种子跑 2000 段。存不下的、悄悄丢了格式的都要是零。
  - 上面那张表的三行各一条。
  - 读：手写的 `这是**“重点”**吗` 读成粗体；不改这一块时原样保留。
- **一次同意。**
  - 一个提议改两页，同意后两页各写一次。
  - 第二页失败时，第一页的文件和历史都回到原样。
  - 拿过来和改动混在一个提议里。
- **排序。**
  - Zirma 移了一页、同步认出一次移动，排序都跟着走。
  - 删掉一层，它的排序跟着删。
  - 旧的 `localStorage` 只搬一次。
  - `follow.ts` 的测试会因为新表没登记而先失败。
- **菜单。** 每个改了的菜单：点外面、按 Esc、再点按钮都关。中英文、窄屏下各看一次。

## 7. 搭建顺序

| 步 | 做什么 | 完成的标准 |
|---|---|---|
| M1 | 写得出来的样子（3.3 第 2 条）、回读连格式一起比、带格式的随机测试 | 随机测试零失败；中英文下给带引号的词加粗、存、重开，看过 |
| W1 | 写入器：`PageWrites`、`Library.save` 的三种结果、只读的 `Library` 一面、所有写的地方改过去、挤掉时的处理 | 第 6 节写入器的测试；现有测试迁移后全过 |
| A1 | 地址模块：`webAddress`、`addressKey`、`pageRef`、`pageIn`，各处改用，`note_refs` 迁移 | 第 6 节地址的测试；PR 带 `reviewed` 标签 |
| P1 | 一次同意只留 `together`，去掉「一次只改一页」 | 第 6 节一次同意的测试；中英文下同意一个改两页的提议，看过 |
| O1 | 每层排序进 `note_orders`，跟着 `follow.ts` 走 | 第 6 节排序的测试；PR 带 `reviewed` 标签 |
| M2 | 读的时候放宽中文标点旁的加粗；颜色名单、标记顺序、待办方框各只留一份 | 先用 1.3 那张表试过依赖；第 6 节读的测试；依赖登记 |
| C1 | 菜单改用 `useMenu` / `usePressAway` | 第 6 节菜单的测试 |
| C2 | 四个大文件各拆一个 PR，顺手清小毛病 | 行为不变，现有测试全过 |

**顺序的理由：**

- M1 最先：中文里给引号里的词加粗，今天就会让整页存不下。
- W1 其次：P1 要靠它保证几页一起回滚。
- A1、O1、M2、C1 互不依赖，谁先都行。
- C2 最后：等边界都定了再拆。

一步一个 PR。M1 和 M2 也可以并成一个 PR。

## 8. 不在本文

- **目标模块怎么写笔记的页。** 那是 [notes-pages-api.md](notes-pages-api.md)（`NotesPages`，#229 已合）。目标模式已经搬到 `feat/goals` 分支上做，这边不改它。
- **链接页去重的规则本身。** 比如该不该把 `www.` 和没有 `www.` 当成同一个。本文只让各处用同一套规则，不改规则。
- **编辑器的合并算法。**
- **两层（你的和 Zirma 整理的）的规矩。** 写入器只换写法，不改规矩。
- **对话页、链接页自己的大文件。** 本文只管笔记。

## 9. 已定的

2026-12-19 四条都按建议定（「As recommended」）。

| # | 问题 | 定的 | 没选的 |
|---|---|---|---|
| 1 | 你在编辑器里存、或 Zirma 写页的那一瞬间，别的 app 也写了同一个文件。文件里留谁的？ | 留别的 app 的。我们这次算没写：编辑器照旧按块合并、再存，你的字一直在编辑器里；Zirma 的写算失败，整理的结果等着。只有这一种处理 | 留我们的，别的 app 的挪进 `.trash/.versions/`。现在编辑器保存、整理、追加是这样；但 Zirma 写的时候没有编辑器来合并，别的 app 的字就悄悄进了 `.versions` |
| 2 | 句中加粗一个带引号、括号的词，写进文件时怎么写？ | 把加粗收到标点里面：`这是“**重点**”吗`。引号括号本身不加粗，看起来几乎一样，文件还是普通的 Markdown | 写成 `这是<strong>“重点”</strong>吗`：哪里都读得对、引号也加粗，但文件里多了 HTML |
| 3 | 别处写的、Zirma 写的 `这是**“重点”**吗`，笔记里显示成粗体吗？ | 显示，和对话里一样。要加一个小依赖（MIT），只放宽中文标点旁的这一条 | 不显示，照严格的规定显示成星号。Zirma 往页里写中文时会常碰到 |
| 4 | 每层排序存在哪？ | 存进 Zirma 的世界，每台设备仍各一份；谁移的页、在哪台设备上移的，排序都跟着走；删页时一起删 | 仍放在浏览器里，打开笔记时把已经不在的路径清掉。改动小，但 Zirma、整理、别的设备改名时排序还是会丢 |

## 10. 批准以后要跟着改的文档

各在对应的那一步里改，和代码一起合：

- [notes.md](notes.md) 4.4 第 1 条（W1）：最后一句「被换下的那份先挪进 `.trash/.versions/` 再比一次」，改成第 9 节第 1 条定的样子。
- [notes-links-chats.md](notes-links-chats.md) 第 6 节「用在哪」（A1）：照画卡片的规则读出地址，改成「按地址模块的唯一写法」。
- [style.md](style.md) §8：不用改，C1 照它做。
