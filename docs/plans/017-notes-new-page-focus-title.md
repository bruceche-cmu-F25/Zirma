# 017 — 笔记新建页后，光标直接在标题里

- **Status**: DONE
- **Commit**: d807af3
- **Severity**: LOW
- **Category**: 交互 bug
- **Estimated scope**: 1 个文件，约 12 行

## Problem

在笔记页点新建页面的按钮（`Notes.tsx:818`、`:826`、`:898`、`:932` 都调 `newPage(null)`，文字是 `t("notes.new")`）后：

1. 焦点还停在那个按钮上。直接打字没有任何反应；这时按回车，等于又点了一次按钮，会再建一页（评审时实测建出了 "Untitled 2"）。
2. 新页面的标题是真实的文字 "Untitled"（中文是「无标题」），不是占位提示，想改名得先把它删掉。

标题是文件名，所以必须有一个名字（`modules/notes/src/tidy.ts:232-236`：没人起过名的页面叫「无标题」/ "Untitled"，后面可以带编号，整理时 Zirma 会给它们起名）。这一点不改。要改的是：新页面打开时，**光标放在标题里，并且标题文字是选中状态**，直接打字就替换掉它。

```ts
/* packages/ui/src/pages/note/Notes.tsx:441-451 — current */
const newPage = act(async (parent: string | null, text?: string, name?: string) => {
  await editor.current?.flush();
  const made = await op("note.create", { parent, title: name ?? t("notes.untitled") });
  if (!made.id) { tell.failed(refusal(made)); return; }
  if (!text) madeHere.current.add(made.id);
  if (text) {
    const found = await api.query<PageDetail>("note.page", { id: made.id });
    await notes.save({ library: found.library, id: made.id, base: found.fp, text });
  }
  if (parent) setOpen((was) => new Set(was).add(parent));
  openNew(made.id);
});
```

`madeHere`（也就是第 241 行的 `made`）记着"这个窗口刚建、还空着的页面"。离开时如果没动过，它会被丢掉（第 305–308 行）。

```tsx
/* Notes.tsx:952-954 — current：标题输入框 */
: <input className="nt-title" value={title} aria-label={t("notes.title")} placeholder={t("notes.untitled")} maxLength={120}
  onChange={(event) => { touched.current.add(detail.id); setTitle(event.target.value); }} onBlur={() => void rename()}
  onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); (event.target as HTMLInputElement).blur(); } }} />}
```

## Target

- 页面打开时，如果它在 `made` 里（这个窗口刚建的空页面）而且还没被动过：标题输入框获得焦点，文字全选。
- 只对空白新页面这样做。粘贴文字建出来的页面（`text` 有值）不加进 `made`，所以不受影响，焦点照旧。
- 标题里按回车：照旧失焦并保存名字（不改这一点）。

## Repo conventions to follow

- DOM 引用用 `useRef`，这个文件里已经有很多，比如第 238 行的 `const editor = useRef<EditorHandle>(null);`。
- "页面打开后做某事"用以 `detail?.id` 为依赖的 `useEffect`，照着第 301–303 行的写法。

## Steps

1. 在 `Notes.tsx` 第 242 行 `const touched = useRef(new Set<string>());` 后面加：
   ```ts
   const titleField = useRef<HTMLInputElement>(null);
   ```
2. 给标题输入框（第 952 行的 `<input className="nt-title" …`）加上 `ref={titleField}`。
3. 在第 301–303 行那个 `useEffect` 后面加：
   ```ts
   // A blank page just made here opens with its name selected, so typing names it (the name is the file's: it
   // cannot be empty, and "Untitled" is only until then).
   useEffect(() => {
     const id = detail?.id;
     if (!id || !made.current.has(id) || touched.current.has(id)) return;
     const field = titleField.current;
     if (field) { field.focus(); field.select(); }
   }, [detail?.id]);
   ```
   （`detail` 在第 199 行声明，这里已经可以用。）

## Boundaries

- 不要改新页面的默认名字，也不要把标题改成可以为空。
- 不要改 `newPage`、`pasteNew`、`openNew`。
- 不要改编辑器（`NoteEditor.tsx`）。
- 如果代码和上面贴的不一样，STOP 并报告。

## Verification

- **Mechanical**: `npm run typecheck` 和 `npm test` 都通过。
- **Feel check**: `npm run trial` 加 `npm run dev:ui`，打开「笔记」：
  - 点「新页面」：光标在标题里，"Untitled"（中文「无标题」）是选中状态。直接打"读书笔记"，标题就变成"读书笔记"。按回车，名字保存下来，侧栏的树里也更新了。
  - 点「新页面」后什么都不做，直接按回车：不会再建一页（焦点已经不在按钮上了）。
  - 在侧栏某页的菜单里用新建子页面那一项（`Notes.tsx:860`，`t("notes.newSub")`）：同样光标在标题里。
  - 打开一个已有的页面：焦点不跳到标题。
  - 在「最近」上粘贴一段文字建页：行为和以前一样。
  - 中文、英文各试一次；中文输入法打标题时，组字过程中按回车不会提前保存。
- **Done when**: 新建的空白页面直接可以打名字，不会因为按回车多建一页。
