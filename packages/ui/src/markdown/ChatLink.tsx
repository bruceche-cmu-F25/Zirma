import { createContext, useContext, type ReactNode } from "react";
import "./links.css";

/** Opens one of the user's conversations where it lives, an everyday one or a development session
 * (workspace/useConversations.ts `openLinked`). */
export const OpenChatContext = createContext<((id: string) => void) | null>(null);

/** A conversation named in a reply, `[its title](zirma://chat/<id>)`: a link that opens it here, in this window. Where
 * nothing opens conversations it is its words. */
export function ChatLink({ id, children }: { id: string; children: ReactNode }) {
  const open = useContext(OpenChatContext);
  if (!open) return <>{children}</>;
  return (
    <a className="text-link" href={`#${new URLSearchParams({ p: "core.chat", c: id })}`}
      onClick={(event) => {
        event.stopPropagation();
        // With a modifier key it is the browser's: another tab or window.
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        open(id);
      }}>
      {children}
    </a>
  );
}
