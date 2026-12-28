import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Machine, type Snapshot } from "./emulator/machine";
import CpuPanel from "./components/CpuPanel";
import ConsolePanel from "./components/ConsolePanel";
import MemoryPanel from "./components/MemoryPanel";
import TracePanel from "./components/TracePanel";
import { EXECUTION_SPEEDS } from "./utils";

export type ToolWindowName = "CPU" | "Console" | "Memory" | "Trace";
type LaunchableTool = Exclude<ToolWindowName, "CPU">;

const LAUNCHABLE_TOOL_SIZE: Record<LaunchableTool, { width: number; height: number }> = {
  Console: { width: 640, height: 500 },
  Memory: { width: 720, height: 250 },
  Trace: { width: 1000, height: 520 },
};

export default function ToolWindow({ name }: { name: ToolWindowName }) {
  const machineRef = useRef<Machine | null>(null);
  if (!machineRef.current) machineRef.current = new Machine();
  const machine = machineRef.current;
  const [snap, setSnap] = useState<Snapshot>(() => machine.snapshot());
  const [speedIdx, setSpeedIdx] = useState(() => {
    const value = Number(new URLSearchParams(window.location.search).get("speedIdx"));
    return Number.isInteger(value) ? Math.min(EXECUTION_SPEEDS.length - 1, Math.max(0, value)) : 3;
  });
  const [openTools, setOpenTools] = useState<LaunchableTool[]>([]);
  const [openingTool, setOpeningTool] = useState<LaunchableTool | null>(null);
  const sendCpuAction = (action: "run" | "pause" | "step" | "step-back" | "reset") => {
    void emitTo("main", "cpu-tool-action", action)
      .catch((error: unknown) => console.error(`Unable to ${action} the emulator from the CPU window.`, error));
  };

  const refreshOpenTools = async () => {
    const [consoleWindow, memoryWindow, traceWindow] = await Promise.all([
      WebviewWindow.getByLabel("console-tool"),
      WebviewWindow.getByLabel("memory-tool"),
      WebviewWindow.getByLabel("trace-tool"),
    ]);
    setOpenTools([
      ...(consoleWindow ? ["Console" as const] : []),
      ...(memoryWindow ? ["Memory" as const] : []),
      ...(traceWindow ? ["Trace" as const] : []),
    ]);
  };

  const launchTool = async (tool: LaunchableTool) => {
    if (openTools.includes(tool) || openingTool) return;
    setOpeningTool(tool);
    try {
      const label = `${tool.toLowerCase()}-tool`;
      const existing = await WebviewWindow.getByLabel(label);
      if (existing) {
        await existing.setFocus();
      } else {
        const { width, height } = LAUNCHABLE_TOOL_SIZE[tool];
        const theme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
        const child = new WebviewWindow(label, {
          url: `/?toolWindow=${tool}&theme=${theme}`,
          title: tool,
          width,
          height,
          minWidth: width,
          minHeight: height,
          resizable: true,
        });
        void child.once("tauri://error", (event) => {
          console.error(`Unable to open the ${tool} window.`, event.payload);
        });
      }
      setOpenTools((currentTools) => currentTools.includes(tool) ? currentTools : [...currentTools, tool]);
      await refreshOpenTools();
    } catch (error) {
      console.error(`Unable to open the ${tool} window.`, error);
      window.alert(`Unable to open the ${tool} window.`);
    } finally {
      setOpeningTool(null);
    }
  };

  useEffect(() => machine.subscribe(() => setSnap(machine.snapshot())), [machine]);

  useEffect(() => {
    if (!isTauri() || name !== "CPU") return;
    let active = true;
    const refresh = () => {
      if (active) void refreshOpenTools().catch((error: unknown) => console.error("Unable to check open tool windows.", error));
    };
    refresh();
    const timer = window.setInterval(refresh, 500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [name]);

  useEffect(() => {
    if (!isTauri() || name !== "CPU") return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void getCurrentWindow().onCloseRequested(() => {
      void emitTo("main", "cpu-tool-closed")
        .catch((error: unknown) => console.error("Unable to end the run session after closing the CPU window.", error));
    }).then((stopListening) => {
      if (active) unlisten = stopListening;
      else stopListening();
    }).catch((error: unknown) => console.error("Unable to listen for CPU window close requests.", error));
    return () => {
      active = false;
      unlisten?.();
    };
  }, [name]);

  useEffect(() => {
    if (!isTauri()) return;
    return machine.subscribe(() => {
      void emitTo("main", "tool-machine-update", machine.snapshot())
        .catch((error: unknown) => console.error("Unable to synchronize the tool window state.", error));
    });
  }, [machine]);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (active) void machine.refresh();
    };
    refresh();
    const timer = window.setInterval(refresh, 150);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [machine]);

  useEffect(() => {
    const theme = new URLSearchParams(window.location.search).get("theme");
    if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  }, []);

  return (
    <main className="tool-window-wrap flex h-full w-full flex-col">
      {name === "CPU" ? (
        <CpuPanel
          snap={snap}
          speeds={EXECUTION_SPEEDS}
          speedIdx={speedIdx}
          onSpeedIdx={(index) => {
            setSpeedIdx(index);
            if (isTauri()) {
              void emitTo("main", "cpu-tool-speed", index)
                .catch((error: unknown) => console.error("Unable to update execution speed from the CPU window.", error));
            }
          }}
          onRun={() => sendCpuAction("run")}
          onPause={() => sendCpuAction("pause")}
          onStep={() => sendCpuAction("step")}
          onStepBack={() => sendCpuAction("step-back")}
          onReset={() => sendCpuAction("reset")}
          openTools={openTools}
          launchingTool={openingTool}
          onLaunchTool={launchTool}
        />
      ) : name === "Console" ? (
        <ConsolePanel machine={machine} snap={snap} />
      ) : name === "Memory" ? (
        <MemoryPanel machine={machine} snap={snap} />
      ) : (
        <TracePanel machine={machine} />
      )}
    </main>
  );
}
