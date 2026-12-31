import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Machine, type Snapshot } from "./emulator/machine";
import CpuPanel from "./components/CpuPanel";
import ConsolePanel from "./components/ConsolePanel";
import MemoryPanel from "./components/MemoryPanel";
import TracePanel from "./components/TracePanel";
import StackPanel from "./components/StackPanel";
import AluPanel from "./components/AluPanel";
import { ToolWindowTour } from "./components/Tour";
import { dismissSplash } from "./splash";
import { installSessionKeys, type SessionAction } from "./sessionKeys";
import { watchMinimized } from "./cpuMinimized";
import { CPU_TOOLS, EXECUTION_SPEEDS, savedSpeedIdx, TOOL_WINDOW_SIZE, WINDOW_BACKGROUND, type CpuToolName } from "./utils";

export type ToolWindowName = "CPU" | CpuToolName;
type LaunchableTool = CpuToolName;

export default function ToolWindow({ name, revealed }: { name: ToolWindowName; revealed: Promise<void> }) {
  const machineRef = useRef<Machine | null>(null);
  if (!machineRef.current) machineRef.current = new Machine();
  const machine = machineRef.current;
  const [snap, setSnap] = useState<Snapshot>(() => machine.snapshot());
  const [speedIdx, setSpeedIdx] = useState(() => {
    const given = new URLSearchParams(window.location.search).get("speedIdx");
    const value = given === null ? NaN : Number(given);
    return Number.isInteger(value) ? Math.min(EXECUTION_SPEEDS.length - 1, Math.max(0, value)) : savedSpeedIdx();
  });
  const [openTools, setOpenTools] = useState<LaunchableTool[]>([]);
  const [openingTool, setOpeningTool] = useState<LaunchableTool | null>(null);
  const sendCpuAction = (action: "run" | "pause" | "step" | "step-back" | "reset" | SessionAction) => {
    void emitTo("main", "cpu-tool-action", action)
      .catch((error: unknown) => console.error(`Unable to ${action} the emulator from the CPU window.`, error));
  };

  const refreshOpenTools = async () => {
    const windows = await Promise.all(CPU_TOOLS.map((tool) => WebviewWindow.getByLabel(`${tool.toLowerCase()}-tool`)));
    setOpenTools(CPU_TOOLS.filter((_, index) => windows[index]));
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
        const { width, height, minHeight, minWidth = width } = TOOL_WINDOW_SIZE[tool];
        const theme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
        const child = new WebviewWindow(label, {
          url: `/?toolWindow=${tool}&theme=${theme}`,
          title: tool,
          backgroundColor: WINDOW_BACKGROUND[theme],
          width,
          height,
          minWidth,
          minHeight,
          resizable: true,
          // It shows and focuses itself once in place.
          visible: false,
          focus: false,
        });
        void child.once("tauri://error", (event) => {
          console.error(`Unable to open the ${tool} window.`, event.payload);
        });
      }
      setOpenTools((currentTools) => currentTools.includes(tool) ? currentTools : [...currentTools, tool]);
      await refreshOpenTools();
    } catch (error) {
      console.error(`Unable to open the ${tool} window.`, error);
          } finally {
      setOpeningTool(null);
    }
  };

  useEffect(() => machine.subscribe(() => setSnap(machine.snapshot())), [machine]);

  useEffect(() => {
    if (!isTauri() || name !== "CPU") return;
    return watchMinimized();
  }, [name]);

  // The main window owns the session, so the keys are passed on to it.
  useEffect(() => installSessionKeys(sendCpuAction), []);

  // Speed changed by a key, here or in the main window.
  useEffect(() => {
    if (!isTauri() || name !== "CPU") return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<number>("speed-changed", (event) => setSpeedIdx(event.payload)).then((stop) => {
      if (active) unlisten = stop;
      else stop();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [name]);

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
      void emitTo("main", "tool-machine-update")
        .catch((error: unknown) => console.error("Unable to synchronize the tool window state.", error));
    });
  }, [machine]);

  useEffect(() => {
    void machine.refresh().finally(() => dismissSplash(500));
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
    <main className="tool-window-wrap flex h-full w-full flex-col bg-bg text-fg">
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
      ) : name === "Stack" ? (
        <StackPanel machine={machine} snap={snap} />
      ) : name === "ALU" ? (
        <AluPanel snap={snap} />
      ) : (
        <TracePanel machine={machine} />
      )}
      {isTauri() && <ToolWindowTour name={name} revealed={revealed} />}
    </main>
  );
}
