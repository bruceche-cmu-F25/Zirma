import type { Node as PmNode } from "prosemirror-model";
import type { Decoration, EditorView, NodeView } from "prosemirror-view";
import { t } from "../../i18n/index.ts";
import { taskOf, type TaskMark } from "./embeds.ts";

/** A list item: its marker (a to-do's box), its words, and, on a to-do of a page being written, "to todos" or "on your
 * todos" (`tasksPlugin`) at the row's end, beside the words: they wrap before it, so it never drops onto a line of its
 * own or moves as they are typed. */
export class ItemView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private node: PmNode;
  private task: TaskMark | undefined;
  private taskEl: HTMLElement | null = null;
  constructor(node: PmNode, view: EditorView, getPos: () => number | undefined, editable: boolean, decorations: readonly Decoration[], private put: (ref: string, words: string) => void) {
    this.node = node;
    this.dom = document.createElement("div");
    const marker = document.createElement(node.attrs.list === "task" ? "button" : "span");
    marker.className = "nt-marker";
    marker.contentEditable = "false";
    if (node.attrs.list === "task") {
      const box = marker as HTMLButtonElement;
      box.type = "button";
      box.setAttribute("role", "checkbox");
      box.setAttribute("aria-label", t("notes.done"));
      box.disabled = !editable;
      box.addEventListener("mousedown", (event) => event.preventDefault());
      box.addEventListener("click", () => {
        const pos = getPos();
        if (pos === undefined) return;
        view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, checked: !this.node.attrs.checked }));
      });
    }
    this.contentDOM = document.createElement("div");
    this.contentDOM.className = "nt-item-text";
    this.dom.append(marker, this.contentDOM);
    this.paint();
    this.showTask(taskOf(decorations));
  }
  /** The classes paint() put on, the item's own: others on it are decorations' (a line from a file), kept. */
  private painted: string[] = [];
  private paint() {
    const { list, depth, checked, number } = this.node.attrs as { list: string; depth: number; checked: boolean; number: number };
    this.dom.classList.remove(...this.painted);
    this.painted = ["nt-item", `nt-${list}`, ...(checked ? ["nt-checked"] : [])];
    this.dom.classList.add(...this.painted);
    this.dom.style.setProperty("--depth", String(depth));
    const marker = this.dom.firstElementChild as HTMLElement;
    if (list === "task") marker.setAttribute("aria-checked", String(!!checked));
    else marker.textContent = list === "ordered" ? `${number}.` : "";
  }
  /** "To todos" (a button) or "on your todos"; nothing when the row is not a to-do with words, or the page is read. */
  private showTask(task: TaskMark | undefined) {
    const was = this.task;
    this.task = task;
    if (was?.taskThere === task?.taskThere && !!was === !!task) return;
    this.taskEl?.remove();
    this.taskEl = null;
    if (!task) return;
    const el = document.createElement(task.taskThere ? "span" : "button");
    el.className = task.taskThere ? "nt-in-todo" : "nt-to-todo";
    el.contentEditable = "false";
    el.textContent = task.taskThere ? t("notes.inTodo") : t("notes.toTodo");
    if (!task.taskThere) {
      (el as HTMLButtonElement).type = "button";
      el.addEventListener("mousedown", (event) => event.preventDefault());
      el.addEventListener("click", () => { if (this.task && !this.task.taskThere) this.put(this.task.taskRef, this.task.taskWords); });
    }
    this.taskEl = el;
    this.dom.append(el);
  }
  update(node: PmNode, decorations: readonly Decoration[]) {
    if (node.type !== this.node.type || node.attrs.list !== this.node.attrs.list) return false;
    this.node = node;
    this.paint();
    this.showTask(taskOf(decorations));
    return true;
  }
  /** A press on "to todos" is the button's, not the editor's (no cursor put there, no selection started). */
  stopEvent(event: Event) {
    return !!this.taskEl && this.taskEl.contains(event.target as Node);
  }
  ignoreMutation(mutation: MutationRecord | { type: "selection"; target: Node }) {
    return mutation.type !== "selection" && !this.contentDOM.contains(mutation.target as Node);
  }
}
