import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "./api.ts";
import { App } from "./App.tsx";
import { ClientProvider } from "./client.tsx";
import { CrashGuard } from "./shell/Crash.tsx";
import { TellProvider } from "./shell/Tell.tsx";
import { WebLockGate } from "./access/WebLockGate.tsx";
import "./styles.css";
import { followVisualViewport } from "./viewport.ts";

followVisualViewport();

// The one place the page's client of the home node is made; everything under it is handed this one (client.tsx).
const client = createClient();

createRoot(document.getElementById("root")!).render(
  <StrictMode><CrashGuard whole><ClientProvider client={client}><WebLockGate><TellProvider><App /></TellProvider></WebLockGate></ClientProvider></CrashGuard></StrictMode>,
);
