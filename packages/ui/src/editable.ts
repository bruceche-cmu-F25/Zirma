/** Whether a key pressed there is being typed (a field, a text box, a list to pick from, an editor): then a page's
 * single-key shortcuts leave it alone. */
export function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}
