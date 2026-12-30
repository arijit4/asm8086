import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import ToolWindow, { type ToolWindowName } from "./ToolWindow";
import ReferenceWindow from "./ReferenceWindow";
import { installContextMenu } from "./contextMenu";
import { dismissSplash } from "./splash";
import { CPU_TOOLS, REFERENCE_TOOLS, type ReferenceToolName } from "./utils";

const validToolNames: ToolWindowName[] = ["CPU", ...CPU_TOOLS];
const requestedToolName = new URLSearchParams(window.location.search).get("toolWindow");
const toolName = validToolNames.find((name) => name === requestedToolName);
const referenceName = REFERENCE_TOOLS.find((name) => name === requestedToolName) as ReferenceToolName | undefined;
installContextMenu();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {referenceName ? <ReferenceWindow name={referenceName} /> : toolName ? <ToolWindow name={toolName} /> : <App />}
  </StrictMode>
);
// Tool windows dismiss theirs once they have data to show.
if (!toolName && !referenceName) dismissSplash();
