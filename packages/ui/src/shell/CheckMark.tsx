/** What the round check holds (styles.css .check): the mark that draws itself as the ring fills, and six short rays
 * around the ring that fly out once when it is ticked here (the button's data-pop), not when a list comes up with
 * things already done. The rays lie outside the 20-unit box, so the svg must not clip them. */
export function CheckMark() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M5.5 10.5l3 3 6-7" />
      <g className="rays"><path d="M10-11v-5.5M28.2-.5l4.8-2.8M28.2 20.5l4.8 2.8M10 31v5.5M-8.2 20.5l-4.8 2.8M-8.2-.5l-4.8-2.8" /></g>
    </svg>
  );
}

/** Resolves once the answer of a check ticked now has played (styles.css: its rays are gone 630ms in). A list that
 * takes the ticked thing away as soon as the home node answers waits for this first, or the answer is never seen;
 * with reduced motion nothing plays, and there is nothing to wait for. */
export function checkSeen(): Promise<void> {
  return new Promise((resolve) => { window.setTimeout(resolve, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 640); });
}
