import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import ToolWindow, { type ToolWindowName } from "./ToolWindow";
import { dismissSplash } from "./splash";

const validToolNames: ToolWindowName[] = ["CPU", "Console", "Memory", "Trace"];
const requestedToolName = new URLSearchParams(window.location.search).get("toolWindow");
const toolName = validToolNames.find((name) => name === requestedToolName);
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {toolName ? <ToolWindow name={toolName} /> : <App />}
  </StrictMode>
);
// Tool windows dismiss theirs once they have data to show.
if (!toolName) dismissSplash();
