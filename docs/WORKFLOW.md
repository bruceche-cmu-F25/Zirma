# 开发流程

v0.6，2026-12-19（v0.5 是 2026-11-28）。v0.6：§1 加了长期分支 `feat/goals`，目标模式在那里做。v0.5：加了 §2 第 8 步，合完检查本地的工作目录和分支删了没有。写给每一个改这个仓库的人和编码代理，不管用的是什么工具。这里只用到 git、npm，以及 GitHub 上的 pull request（网页或 `gh` 都可以）。`AGENTS.md` 里的规矩照旧（不碰生产、验证、隐私扫描、引用别人的代码），这里只管：分支、提交、合并、版本、发布。

## 1. 分支

| 分支 | 是什么 | 怎么往里写 |
|---|---|---|
| `zirma` | 开发主线，也是 GitHub 上的默认分支。所有功能最后都合到这里。它永远能跑，测试全过。生产只从它上面的版本 tag 装。 | 只经 PR 合并，不直接在上面做功能 |
| `feat/<主题>` | 一个新功能 | 从最新的 `zirma` 切出来，做完开 PR 合回去 |
| `fix/<主题>` | 修一个 bug | 同上 |
| `docs/<主题>` | 只改文档（设计文档、说明） | 同上 |
| `chore/<主题>` | 工具、脚本、依赖、整理 | 同上 |
| `feat/goals` | 目标模式的长期分支（2026-12-19 起）。目标模式在这里做完，再整个合回 `zirma`，见 [goals-branch.md](design/goals-branch.md) | 目标模式的改动从它切 `feat/goals-<主题>`（`fix/goals-…`、`docs/goals-…`），PR 合回它；每周把 `zirma` 合进来一次 |
| `main` | 最早的原型，受保护，不再更新 | — |
| `alfred-harness` | 以前的主线，2026-11-24 起由 `zirma` 接替，留着当历史 | — |

- **一件事一条分支。** 做到一半发现是两件事，就拆成两条分支、两个 PR。
- **一条分支一个工作目录。** 同一时间可能有好几个人或代理在改这个仓库，所以每条分支用自己的 `git worktree`，不在别人正在用的文件夹里切分支、改文件。
- **主文件夹 `~/Alfred` 一直停在 `zirma`。** 本机开发版主节点（`zirma.home-node.dev`）跑的就是这个文件夹里的源码，它在哪条分支，开发版就跑哪条。在这个文件夹里不做功能；它自己跟着 `origin/zirma` 走（§2 第 9 步）。
- **开发版就是 `zirma` 的最新样子。** 合进 `zirma` 的东西，几分钟后就在开发版里；还在分支上的，在它自己的工作目录里用 `npm run trial` 看。所以做好一块就合一块，不要把做完的东西压在分支上或者工作目录里。
- **产品叫 Zirma。** 主文件夹还叫 `~/Alfred` 只是历史原因（开发版主节点、各个工具的会话都指着这个路径，先不改）。新的工作目录、脚本、文档里一律用 Zirma：工作目录是 `~/Zirma-<主题>`，不是 `~/Alfred-<主题>`。
- 主题用英文短词，连字符分隔，比如 `feat/notes-library`、`fix/google-retry`、`docs/workflow`。
- 分支活得越短越好。超过一周还没合的，要么拆小先合一部分，要么先把最新的 `zirma` 合进来。`feat/goals` 是唯一的例外：它活到目标模式做完为止，每周合一次 `zirma`（goals-branch.md §4.1）。

## 2. 做一件事的步骤

0. **大功能和架构，先写设计文档。** 放在 `docs/design/`，批准了才写代码。设计文档可以单独用一条 `docs/` 分支、一个 PR。还没批准的草稿也要提交到它自己的分支上，不要只放在工作目录里：工作目录一删，没提交的东西就没了。
1. **开分支和工作目录。**
   ```bash
   cd ~/Alfred && git fetch origin
   git worktree add ../Zirma-<主题> -b feat/<主题> origin/zirma
   cd ../Zirma-<主题> && npm install
   ```
2. **小步提交。** 一个提交只做一件说得清的事，提交之后测试仍然能过。
3. **本地验证。** `npm test` 和 `npm run typecheck` 全过。界面改动按 `AGENTS.md` 去浏览器里看：中英文、窄屏、文字不重叠。没验证到的，写进 PR。
4. **推之前扫一遍。** `origin` 是公开的。看一遍 `git log -p origin/zirma..HEAD`，里面不能有名字、主机、地址、密钥，也不能有别家产品的截图。然后 `git push -u origin feat/<主题>`。
5. **开 PR，目标分支选 `zirma`。** 标题就是合并后的那条提交信息（§3）。正文写四件事：做了什么、为什么、怎么验证的、还没验证什么。有设计文档就链上。
6. **按大小审。** 小修（一个 bug、几行、不碰数据库结构）测试和 CI 过了就合，只扫一眼有没有不该进仓库的东西。大功能、改数据库结构或迁移数据的改动，才从头到尾读一遍 diff：有没有 bug、有没有漏测，能找别的人或代理来审更好。发现真问题就在这条分支上改，再推。
   - **加了迁移就要贴 `reviewed` 标签。** 新迁移要用 `npm run migrations:lock` 记进根目录的 `migrations.lock.json`（不记，`npm test` 不过）。PR 改了这个文件，CI 的 `check` 就不通过，直到 PR 带上 `reviewed` 标签。标签只在从头到尾读完 diff 之后贴，贴上后 CI 自己再跑一次。AI 评审（`/code-review`，或 Copilot）是帮你读，不能代替这一步；它没审成（比如额度用完）也不会挡住合并。
   - **合进去的迁移不能改，也不能删。** 要改表就加一条新迁移。`npm test` 会对照 `migrations.lock.json` 检查；那个文件里已有的行，`npm run migrations:lock` 也不会改。
7. **CI 绿了再合，交给 GitHub 去合。** 仓库开了自动合并（2026-11-26）：开完 PR 就 `gh pr merge <号> --auto --squash`（网页上是「Enable auto-merge」），CI 一绿它自己合，不用等人点。要从头到尾审的 PR（第 6 步）审完再开。 只改 `docs/`、`prototype/` 或根目录 Markdown 文件的 PR，CI 会跳过测试（§6），开完就能合。用 **squash merge**：`zirma` 上一个 PR 只留一条提交，以后回退也只要退一条。合完删掉远端分支，再删掉本地的工作目录和分支（第 8 步）。
8. **合完，检查本地删干净了。** 每个工作目录都有自己的一份 `node_modules`（三百多 MB），不删就一直占着；2026-11-28 积了二十个，磁盘满到新的工作目录都建不出来。所以 PR 一合就删自己的，再看一眼有没有别的落下的：
   ```bash
   cd ~/Alfred && git fetch --prune origin
   git worktree remove ../Zirma-<主题> && git branch -D <分支>   # 自己刚合的这条
   git branch -vv | grep ': gone]'                              # 还有哪些没删
   ```
   - 最后一条命令列出远端分支已经没了的本地分支，也就是 PR 合并或关掉了的。**应该什么都不列出来。**
   - 行首带 `+` 的还留着工作目录，括号里是路径。先看 `git -C <路径> status --short`：没有输出才删（`git worktree remove <路径>`，再 `git branch -D <分支>`）；有没提交的改动就不动，告诉做这件事的人。
   - 行首不带 `+` 的只剩分支，`git branch -D <分支>` 删掉。
   - 不用 `--force`：`git worktree remove` 自己会拒绝还有改动的目录。别人还开着 PR 的工作目录不在这张单子里，不要碰。
   - **开新的工作目录之前也跑一次最后那条命令**，把以前落下的先清掉。
9. **开发版自己跟上。** 在主文件夹里装一次：`cd ~/Alfred && npm run dev:follow -- --install`。之后每两分钟看一次 `origin/zirma`，有新提交就：
   - 快进 `~/Alfred`；
   - `npm install`（每次都装：`node_modules` 落后了就会一直落后；包没变时很快）；
   - 构建界面，重启开发版主节点，等它答应。

   起不来就退回原来那个提交、重新装包、构建、起来，坏的那个提交等更新的来了才再试。已经在最新提交上时，它问开发版一声；不答应就在这个提交上装包、构建、重启一次，还起不来，状态里写 `down`，这个提交不再试。主文件夹里有人改了没提交的文件、有本地提交、或者不在 `zirma` 上时，什么都不动。正式版（7480、`Zirma.app`）它不碰。看它做了什么：`npm run dev:follow -- --status`，日志在 `~/Library/Logs/Zirma/follow-zirma.log`；不要了：`npm run dev:follow -- --uninstall`。

## 3. 提交信息

- 用英文写一句完整的话，说这次改动让什么变了，祈使句开头，末尾不加句号，比如 `Try a Google read again within seconds when the network dropped`。
- 正文可选，用来说为什么，以及不显然的取舍。
- 不加 AI 署名行（`Co-Authored-By`、"Generated with" 之类）。
- 不加 `feat:` 之类的前缀，分支名已经说了是哪一类。

## 4. 版本号

版本号的格式是 `主.次.修`，例如 `0.1.0`。**现在每发一次版，只加第三位**，不管这次是修 bug 还是加了新功能：`0.1.1` → `0.1.2` → `0.1.3`……第三位可以一直往上加，`0.1.10`、`0.1.11` 都可以。

| 位置 | 什么时候改 |
|---|---|
| 修（第三位） | 每次发版都加一 |
| 次（第二位） | 先不动。要动的时候由维护的人决定，不按"有没有新功能"自动跳 |
| 主（第一位） | 第一次正式给别人用时变成 `1` |

- 主位是 `0`，表示还在早期，还没正式给别人用，什么都可能改。
- **版本号就是 git tag。** 发一个版本，就在 `zirma` 的那条提交上打 tag：`v0.1.0`、`v0.1.1`……打包脚本从 tag 读版本号（`v0.1.1` → `0.1.1`），App 的版本和安装包名里显示的就是它。tag 把「生产上跑的是哪份代码」钉死，要回退，装上一个 tag 就行。
- 不在 tag 上的提交打出来的包，版本号带着离上一个 tag 多远，比如 `0.1.0-6-gf9a6c5a`（`v0.1.0` 之后第 6 条提交）。
- 2026-11-26 打过一个 `v0.2.0`，后来改名成 `v0.1.2`，还是同一条提交（`05d9ed0`）。装过它的 App 在重装之前还会显示 `0.2.0`。
- 根目录 `package.json` 里的 `version` 不再跟着改，只在一个 tag 都没有的时候（比如别人 fork 以后第一次打包）用。

## 5. 发布到生产（这台 Mac）

发版不用开分支、开 PR，只打一个 tag：

1. 在 `zirma` 最新的那条提交上打 tag，再推上去（版本号是上一个 tag 的第三位加一，见 §4）：
   ```bash
   cd ~/Alfred && git pull
   git tag v0.1.<n> && git push origin v0.1.<n>
   ```
2. 安装：`npm run install:mac -- v0.1.<n>`。它会在一个干净的目录里 `npm ci`、跑测试、打包，再替换 `/Applications/Zirma.app`。
3. 看 `~/Library/Logs/Zirma/zirma.home-node.log` 的最新一行，提交号要对得上。
4. 不在生产上改文件，也不装没合进 `zirma` 的东西。

**数据备份。** `install:mac` 每次换 App 之前，都会把生产的数据库备份到 `~/Library/Application Support/Zirma/backups/`，文件名是 `world-<时间>-<提交号>.sqlite`。提交号是当时在跑的那个版本，所以文件里就是「这个版本最后留下的数据」。只保留最近 10 份。

**回退：代码和数据一起退。** 只装回旧 tag 是不够的：新版本可能已经改过数据库的结构，旧代码不一定读得了。回到 `v0.1.<旧>` 的步骤：

1. 在菜单栏退出 Zirma，停掉生产主节点：
   ```bash
   launchctl bootout gui/$(id -u)/zirma.home-node
   ```
2. 找到旧版本留下的那份备份：先 `git rev-parse --short v0.1.<旧>` 拿到它的提交号，再到 `backups/` 里挑文件名带这个提交号的最新一份。
3. 把现在的数据挪到一边（不删），换上那份备份：
   ```bash
   cd ~/Library/Application\ Support/Zirma
   mkdir -p rolled-back && mv world.sqlite* rolled-back/
   cp backups/world-<时间>-<提交号>.sqlite world.sqlite
   ```
4. 装旧版本：`npm run install:mac -- v0.1.<旧>`。它会打开 App，App 会重新拉起主节点。

装新版本之后才写进去的数据（新邮件可以重新同步下来，但手写的待办、笔记这类）会退掉，还留在 `rolled-back/` 里。在装这个功能之前装的版本没有备份，那种只能装回代码。

**急救例外。** 生产坏了、等不及合并时，可以先 `npm run install:mac -- fix/<主题>` 装上。但当天要把这条分支按 §2 合回 `zirma`，再按本节发一个修位版本重装，让生产重新回到 tag 上。

## 6. 自动检查（CI）

`.github/workflows/ci.yml`：每个目标是 `zirma` 的 PR、每次推到 `zirma`、每天夜里一次（UTC 10:00），都在 macOS 上同时跑两样（推到 `zirma` 时跑哪些见下）：`test` 跑 `npm ci`、`npm run typecheck`、`npm test`；`browser` 分成四份，四台 runner 各跑四分之一的 `packages/ui/e2e/*.e2e.mjs`（`scripts/e2e-part.ts`），每台在无头 Chrome 里一个文件一个文件地跑（runner 只有三核，同时开几个 Chrome，看动画、等排版的测试会随机失败）。这样还是偶尔会有一个文件无故失败，所以失败的文件自动再跑一次：第二次过了算过，但在这次运行上留一条 warning「Unsteady browser test」，说明那条测试该修稳；两次都失败才算失败。最后一步 `check` 汇总：两样都过了它才过，分支保护只认它。拆成四份以前浏览器测试一次要约 16 分钟，拆开后约 4 分钟；测试变多以后，2026-12 中每份约 7–8 分钟，12 月底约 10 分钟，`feat/goals` 上最长近 15 分钟；一份跑满 25 分钟就停掉，算没过。浏览器测试每个都起自己的临时 home node 或假的 `/api` 回答，不要模型 key，不开 Electron；runner 自带 Google Chrome。本地照样跑：`npm run build:ui` 后 `npm run test:e2e`。

PR 只有碰到界面的组成部分才跑 `browser`：`packages/ui/`（浏览器测试在它的 `e2e/` 里）、`packages/words/`、`package.json` / `package-lock.json`、`.github/workflows/ci.yml` 或 `scripts/e2e-part.ts`。只改后端（`packages/core`、`packages/server`、`modules/` 等）或 Mac App 外壳（`packages/desktop`，没有浏览器测试加载它）的 PR 只跑 `test`，`check` 把跳过的 `browser` 算作通过。浏览器测试也会起一个临时 home node，所以后端改动有可能弄坏它们；这种情况在合并后推到 `zirma` 的那次运行里才看得到（它补跑 PR 跳过的 `browser`），看到了就马上修。

只改了 `docs/`、`prototype/` 或根目录 Markdown 文件的 PR 什么都不跑：前面一步 `changes` 先看改了哪些文件，只有文档就让 `check` 跳过。GitHub 把跳过的必需检查算作通过，所以这种 PR 不用等。

推到 `zirma`（PR 合并进来）时，只跑它的 PR 没跑过的：`changes` 看这次推送比上一个 tip 改了哪些文件，只有文档就什么都不跑；碰了界面的只跑 `test`（PR 上已经跑过 `browser`）；只改后端的再补跑 `browser`。macOS runner 同时最多 5 台，一次运行正好占满，以前每次合并后都全量再跑一遍，PR 就得排在它后面。两个 PR 前后脚合进来、合在一起才坏的情况，交给每天夜里在 `zirma` 上的全量运行，也可以在 Actions 里对 CI 点「Run workflow」手动全量跑一次。推到 `zirma` 的运行和夜里的运行每次都跑完，不会被下一次推送取消（不然补跑的 `browser` 可能被取消掉，再也没人跑）；PR 上的新推送照旧取消它自己的旧运行。

改了 `migrations.lock.json`（加了迁移）的 PR，`test` 第一步就看有没有 `reviewed` 标签，没有就失败，`check` 也就不过（§2 第 6 步）。贴上或撕掉标签都会让 CI 重跑一次。

目标模式的长期分支 `feat/goals`（[goals-branch.md](design/goals-branch.md)）也一样：合进它的 PR、推到它，都照上面跑。夜里那次只跑 `zirma`。

GitHub 上 `zirma` 应该这样保护：
- 必须经 PR 合并，必须 CI 通过，管理员也一样。
- 不要求别人批准（一个人开发时没人能批）。
- 只允许 squash merge；合并后自动删掉分支；禁止强推，禁止删除这个分支。

## 7. 从以前的做法切换过来（2026-11-24）

以前大家都直接往 `alfred-harness` 上提交，GitHub 的默认分支还是早已过时的 `main`。现在：

1. 从 `alfred-harness` 的最后一条提交切出 `zirma`，设为 GitHub 的默认分支。已完成。
2. `~/Alfred` 切到 `zirma`。已完成。
3. 这份文档、`AGENTS.md` 和 CI 都改指 `zirma`，这一步本身就走 §2 的 PR。
4. 按 §6 给 `zirma` 开保护。开之前，「只经 PR 合并」靠自觉。
5. 在 `zirma` 上打 `v0.1.0`（`package.json` 已经是 `0.1.0`），用它重装一次生产，确认 §5 走得通。
