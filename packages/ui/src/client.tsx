/** The home node's client, handed down the tree. A component or a hook takes it with `useClient()`; a plain function
 * is handed it by whoever calls it. So what talks to the home node says so where it is made, and can be given
 * another client (a test's, another node's) without touching the module it lives in. */
import { createContext, useContext, type ReactNode } from "react";
import type { Client } from "./api.ts";

const ClientContext = createContext<Client | null>(null);

export function ClientProvider({ client, children }: { client: Client; children: ReactNode }) {
  return <ClientContext.Provider value={client}>{children}</ClientContext.Provider>;
}

export function useClient(): Client {
  const client = useContext(ClientContext);
  if (!client) throw new Error("No home node client here: render inside <ClientProvider>.");
  return client;
}
