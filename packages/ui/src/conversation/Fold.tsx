/** Something long folded under its head (what a command printed, a turn's many steps): a press on the head opens and
 * shuts it. Open, the head stays at the top of the turns while what is under it scrolls by (styles.css `.fold`), so it
 * can be shut from anywhere in it. Shut from there, the head comes back into view instead of being left above. */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** `open`: how it stands until the reader chooses (a turn's steps are open while it works); what they chose stays. */
export function Fold({ className, head, open: given = false, children }: { className?: string; head: ReactNode; open?: boolean; children: ReactNode }) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? given;
  const box = useRef<HTMLDetailsElement>(null);
  // Only a shut the reader asked for moves the list: one that comes by itself leaves them where they read.
  const shutByHand = useRef(false);
  useLayoutEffect(() => {
    if (!shutByHand.current) return;
    shutByHand.current = false;
    box.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  return (
    <details ref={box} className={className ? `fold ${className}` : "fold"} open={open}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a summary is a control by itself; its press is taken here so that shutting moves the list in the same frame */}
      <summary onClick={(event) => { event.preventDefault(); shutByHand.current = open; setChosen(!open); }}>{head}</summary>
      {open && children}
    </details>
  );
}
